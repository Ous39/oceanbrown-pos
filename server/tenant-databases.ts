import pg from "pg";
import fs from "fs";
import path from "path";
import { sql } from "drizzle-orm";
import { db } from "./db";

const { Pool } = pg;

export type TenantIsolationMode = "shared_database" | "database_per_business";

export interface TenantDatabaseConfig {
  id: number;
  client_business_id: number;
  isolation_mode: TenantIsolationMode;
  database_name: string | null;
  database_url_env_key: string | null;
  provisioning_status: "not_started" | "ready" | "failed" | "provisioning";
  last_migration_at: string | null;
  last_error: string | null;
}

function sanitizeDbName(value: string): string {
  const cleaned = String(value || "tenant")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 42);
  return `jf_${cleaned || "tenant"}`;
}

function quoteIdentifier(identifier: string): string {
  return '"' + identifier.replace(/"/g, '""') + '"';
}

function rootAdminUrl(): string | undefined {
  return process.env.ADMIN_DATABASE_URL || process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
}

export async function getTenantDatabaseConfig(clientBusinessId: number): Promise<TenantDatabaseConfig | null> {
  const result = await db.execute(sql`
    SELECT * FROM client_database_configs
    WHERE client_business_id = ${clientBusinessId}
    ORDER BY created_at DESC
    LIMIT 1
  `);
  return ((result as any).rows?.[0] ?? null) as TenantDatabaseConfig | null;
}

export async function ensureTenantDatabaseConfig(clientBusinessId: number, businessCode: string, mode: TenantIsolationMode = "shared_database") {
  const existing = await getTenantDatabaseConfig(clientBusinessId);
  if (existing) return existing;

  const databaseName = sanitizeDbName(businessCode || `client_${clientBusinessId}`);
  const inserted = await db.execute(sql`
    INSERT INTO client_database_configs (
      client_business_id,
      isolation_mode,
      database_name,
      database_url_env_key,
      provisioning_status
    ) VALUES (
      ${clientBusinessId},
      ${mode},
      ${mode === "database_per_business" ? databaseName : null},
      ${mode === "database_per_business" ? `TENANT_DATABASE_URL_${clientBusinessId}` : null},
      ${mode === "database_per_business" ? "not_started" : "ready"}
    )
    RETURNING *
  `);
  return (inserted as any).rows?.[0] as TenantDatabaseConfig;
}

export function buildTenantDatabaseUrl(databaseName: string): string {
  const adminUrl = rootAdminUrl();
  if (!adminUrl) throw new Error("DATABASE_URL or ADMIN_DATABASE_URL is required for tenant provisioning.");
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

async function runSqlFile(pool: pg.Pool, filePath: string) {
  const sqlText = fs.readFileSync(filePath, "utf8").trim();
  if (!sqlText) return;
  await pool.query(sqlText);
}

export async function provisionTenantDatabase(clientBusinessId: number) {
  const clientResult = await db.execute(sql`
    SELECT id, business_name, business_code FROM client_businesses WHERE id = ${clientBusinessId} LIMIT 1
  `);
  const client = (clientResult as any).rows?.[0];
  if (!client) throw new Error("Client business not found.");

  const config = await ensureTenantDatabaseConfig(clientBusinessId, client.business_code, "database_per_business");
  const databaseName = config.database_name || sanitizeDbName(client.business_code || client.business_name);

  await db.execute(sql`
    UPDATE client_database_configs
    SET isolation_mode = 'database_per_business', database_name = ${databaseName}, database_url_env_key = ${`TENANT_DATABASE_URL_${clientBusinessId}`}, provisioning_status = 'provisioning', last_error = NULL, updated_at = now()
    WHERE client_business_id = ${clientBusinessId}
  `);

  const adminPool = new Pool({ connectionString: rootAdminUrl() });
  try {
    const exists = await adminPool.query("SELECT 1 FROM pg_database WHERE datname = $1", [databaseName]);
    if (exists.rowCount === 0) {
      await adminPool.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
    }
  } finally {
    await adminPool.end().catch(() => undefined);
  }

  const tenantUrl = buildTenantDatabaseUrl(databaseName);
  const tenantPool = new Pool({ connectionString: tenantUrl });
  try {
    const migrationsDir = path.resolve(process.cwd(), "migrations");
    const migrations = fs
      .readdirSync(migrationsDir)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    await tenantPool.query(`CREATE TABLE IF NOT EXISTS _tenant_migrations (name text PRIMARY KEY, applied_at timestamp NOT NULL DEFAULT now())`);
    for (const migration of migrations) {
      const already = await tenantPool.query("SELECT 1 FROM _tenant_migrations WHERE name = $1", [migration]);
      if (already.rowCount) continue;
      await runSqlFile(tenantPool, path.join(migrationsDir, migration));
      await tenantPool.query("INSERT INTO _tenant_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING", [migration]);
    }

    await tenantPool.query(
      `INSERT INTO client_businesses (id, business_name, business_code, status, notes, isolation_mode, database_provisioned)
       VALUES ($1, $2, $3, 'active', 'Tenant database owner record', 'database_per_business', true)
       ON CONFLICT (id) DO UPDATE SET business_name = EXCLUDED.business_name, business_code = EXCLUDED.business_code, isolation_mode = 'database_per_business', database_provisioned = true`,
      [client.id, client.business_name, client.business_code],
    );

    await tenantPool.query(
      `INSERT INTO shops (client_business_id, name, code, is_default, is_active, notes)
       VALUES ($1, 'General / Main Shop', left($2 || '-MAIN', 40), true, true, 'Auto-created default branch for tenant database')
       ON CONFLICT (code) DO NOTHING`,
      [client.id, client.business_code],
    );

    await tenantPool.query(
      `INSERT INTO client_subscriptions (client_business_id, plan_id, status, starts_at, expires_at, payment_status, allowed_branches, allowed_users, allowed_admins, enabled_modules, notes)
       SELECT $1, sp.id, 'trial', now(), now() + interval '14 days', 'pending', sp.max_branches, sp.max_users, sp.max_admins, sp.modules, 'Auto-created trial subscription'
       FROM subscription_plans sp
       WHERE sp.code = 'starter'
       LIMIT 1`,
      [client.id],
    );

    await db.execute(sql`
      UPDATE client_database_configs
      SET provisioning_status = 'ready', last_migration_at = now(), last_error = NULL, updated_at = now()
      WHERE client_business_id = ${clientBusinessId}
    `);
  } catch (error: any) {
    await db.execute(sql`
      UPDATE client_database_configs
      SET provisioning_status = 'failed', last_error = ${error?.message || "Tenant provisioning failed"}, updated_at = now()
      WHERE client_business_id = ${clientBusinessId}
    `);
    throw error;
  } finally {
    await tenantPool.end().catch(() => undefined);
  }

  return getTenantDatabaseConfig(clientBusinessId);
}
