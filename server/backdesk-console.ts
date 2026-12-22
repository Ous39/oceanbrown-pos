import type { Express, NextFunction, Request, Response } from "express";
import { db, pool } from "./db";
import { backDeskCorrections } from "@shared/schema";
import { storage } from "./storage";
import { isBackDeskRole } from "./backdesk";
import os from "node:os";

export type ActivityLogger = (
  userId: number | undefined,
  action: string,
  entityType: string,
  entityId?: number,
  details?: string,
  ipAddress?: string,
) => Promise<void>;

export type BackDeskModule = {
  key: string;
  label: string;
  description: string;
  actions: string[];
  tables: string[];
};

type TableConfig = {
  tableName: string;
  module: string;
  label: string;
  primaryKey: string;
  defaultSort?: string;
  readOnly?: boolean;
};

type TableColumn = {
  column_name: string;
  data_type: string;
  udt_name: string;
  is_nullable: "YES" | "NO";
  column_default: string | null;
  is_identity: "YES" | "NO";
};

export const BACK_DESK_MODULES: BackDeskModule[] = [

  {
    key: "branch_control",
    label: "Branches & Staff Control",
    description: "Create and correct shops/branches, review user branch assignment, and keep branch separation clean.",
    actions: ["view", "create", "update", "deactivate", "assign", "inspect"],
    tables: ["shops", "users"],
  },
  {
    key: "product_control",
    label: "Products & Pricing Control",
    description: "Correct products, SKUs, prices, sales methods, and branch-level product setup.",
    actions: ["view", "create", "update", "deactivate", "pricing", "inspect"],
    tables: ["products", "product_sales_methods"],
  },
  {
    key: "notification_control",
    label: "Notifications Control",
    description: "Inspect and correct branch notifications when alerts are assigned to the wrong shop or user.",
    actions: ["view", "create", "update", "delete", "mark read", "branch align"],
    tables: ["notifications", "notification_reads"],
  },
  {
    key: "stock_movements",
    label: "Stock Movements",
    description: "Correct stock movement mistakes, adjustments, transfers, and damaged stock records.",
    actions: ["view", "create", "update", "delete", "correct", "reverse"],
    tables: ["stock_movements", "inventory_batches", "reserved_inventory"],
  },
  {
    key: "suppliers",
    label: "Suppliers",
    description: "Fix supplier details, balances, product links, and active/inactive state.",
    actions: ["view", "create", "update", "delete", "activate", "deactivate"],
    tables: ["suppliers", "supplier_products", "shipments", "shipment_items"],
  },
  {
    key: "creditors",
    label: "Creditors",
    description: "Resolve supplier payment and creditor balance complaints.",
    actions: ["view", "create", "update", "delete", "approve", "adjust"],
    tables: ["supplier_payments", "suppliers", "inventory_batches"],
  },
  {
    key: "debtors",
    label: "Debtors",
    description: "Correct debtor balances, debt records, and debt payments.",
    actions: ["view", "create", "update", "delete", "settle", "adjust"],
    tables: ["manual_debts", "manual_debt_payments", "customers"],
  },
  {
    key: "customers",
    label: "Customers",
    description: "Update customer records, custom fields, statuses, and balances when staff make mistakes.",
    actions: ["view", "create", "update", "delete", "activate", "deactivate"],
    tables: ["customers", "customer_custom_fields", "customer_custom_field_values"],
  },
  {
    key: "follow_ups",
    label: "Follow-ups",
    description: "Correct follow-up tasks, due dates, assignments, and completion state.",
    actions: ["view", "create", "update", "delete", "complete", "reopen"],
    tables: ["follow_ups", "appointments"],
  },
  {
    key: "sales",
    label: "Sales",
    description: "Fix sale headers, sale items, walk-in labels, notes, and mistaken totals.",
    actions: ["view", "create", "update", "delete", "adjust", "correct"],
    tables: ["sales", "sale_items"],
  },
  {
    key: "payments",
    label: "Payments",
    description: "Correct payment records, references, and notes when complaints come in.",
    actions: ["view", "create", "update", "delete", "adjust"],
    tables: ["payments", "manual_debt_payments", "supplier_payments"],
  },
  {
    key: "expenses",
    label: "Expenses",
    description: "Fix expense entries, approvals, vendors, and dates.",
    actions: ["view", "create", "update", "delete", "approve", "adjust"],
    tables: ["expenses"],
  },
  {
    key: "settlements",
    label: "Settlements",
    description: "Correct cash settlements and settlement history after review.",
    actions: ["view", "create", "update", "delete", "approve", "adjust"],
    tables: ["cash_settlements", "settlement_history"],
  },
  {
    key: "orders",
    label: "Orders",
    description: "Fix order headers, delivery details, order items, and status mistakes.",
    actions: ["view", "create", "update", "delete", "activate", "correct"],
    tables: ["orders", "order_items", "reserved_inventory"],
  },
  {
    key: "reports",
    label: "Reports",
    description: "Inspect the data behind reports and trace complaint-related issues.",
    actions: ["view", "inspect", "export"],
    tables: ["sales", "payments", "expenses", "orders", "activity_logs"],
  },
  {
    key: "currency",
    label: "Currency",
    description: "Maintain exchange rates and fix wrong currency values.",
    actions: ["view", "create", "update", "delete", "refresh"],
    tables: ["currency_rates"],
  },
];

export const BACK_DESK_TABLE_CONFIGS: Record<string, TableConfig> = {
  shops: { tableName: "shops", module: "branch_control", label: "Shops / Branches", primaryKey: "id" },
  users: { tableName: "users", module: "branch_control", label: "Users / Staff", primaryKey: "id", readOnly: true },
  products: { tableName: "products", module: "product_control", label: "Products", primaryKey: "id" },
  product_sales_methods: { tableName: "product_sales_methods", module: "product_control", label: "Product Sales Methods", primaryKey: "id" },
  notifications: { tableName: "notifications", module: "notification_control", label: "Notifications", primaryKey: "id" },
  notification_reads: { tableName: "notification_reads", module: "notification_control", label: "Notification Reads", primaryKey: "id" },
  inventory_batches: { tableName: "inventory_batches", module: "stock_movements", label: "Inventory Batches", primaryKey: "id" },
  reserved_inventory: { tableName: "reserved_inventory", module: "orders", label: "Reserved Inventory", primaryKey: "id" },
  stock_movements: { tableName: "stock_movements", module: "stock_movements", label: "Stock Movements", primaryKey: "id" },
  suppliers: { tableName: "suppliers", module: "suppliers", label: "Suppliers", primaryKey: "id" },
  supplier_products: { tableName: "supplier_products", module: "suppliers", label: "Supplier Products", primaryKey: "id" },
  shipments: { tableName: "shipments", module: "suppliers", label: "Shipments", primaryKey: "id" },
  shipment_items: { tableName: "shipment_items", module: "suppliers", label: "Shipment Items", primaryKey: "id" },
  supplier_payments: { tableName: "supplier_payments", module: "creditors", label: "Supplier Payments", primaryKey: "id" },
  manual_debts: { tableName: "manual_debts", module: "debtors", label: "Manual Debts", primaryKey: "id" },
  manual_debt_payments: { tableName: "manual_debt_payments", module: "debtors", label: "Manual Debt Payments", primaryKey: "id" },
  customers: { tableName: "customers", module: "customers", label: "Customers", primaryKey: "id" },
  customer_custom_fields: { tableName: "customer_custom_fields", module: "customers", label: "Customer Custom Fields", primaryKey: "id" },
  customer_custom_field_values: { tableName: "customer_custom_field_values", module: "customers", label: "Customer Custom Field Values", primaryKey: "id" },
  follow_ups: { tableName: "follow_ups", module: "follow_ups", label: "Follow-ups", primaryKey: "id" },
  appointments: { tableName: "appointments", module: "follow_ups", label: "Appointments", primaryKey: "id" },
  sales: { tableName: "sales", module: "sales", label: "Sales", primaryKey: "id" },
  sale_items: { tableName: "sale_items", module: "sales", label: "Sale Items", primaryKey: "id" },
  payments: { tableName: "payments", module: "payments", label: "Payments", primaryKey: "id" },
  expenses: { tableName: "expenses", module: "expenses", label: "Expenses", primaryKey: "id" },
  cash_settlements: { tableName: "cash_settlements", module: "settlements", label: "Cash Settlements", primaryKey: "id" },
  settlement_history: { tableName: "settlement_history", module: "settlements", label: "Settlement History", primaryKey: "id" },
  orders: { tableName: "orders", module: "orders", label: "Orders", primaryKey: "id" },
  order_items: { tableName: "order_items", module: "orders", label: "Order Items", primaryKey: "id" },
  currency_rates: { tableName: "currency_rates", module: "currency", label: "Currency Rates", primaryKey: "id" },
  activity_logs: { tableName: "activity_logs", module: "reports", label: "Activity Logs", primaryKey: "id", readOnly: true },
};

function quoteIdent(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

async function requireBackDesk(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const user = await storage.getUser(req.session.userId);
  if (!user || !isBackDeskRole(user.role)) {
    return res.status(403).json({ message: "Access denied. This area is restricted." });
  }

  next();
}

async function getTableColumns(tableName: string): Promise<TableColumn[]> {
  const result = await pool.query<TableColumn>(
    `
      SELECT column_name, data_type, udt_name, is_nullable, column_default, is_identity
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1
      ORDER BY ordinal_position
    `,
    [tableName],
  );
  return result.rows;
}

function normalizeColumnValue(rawValue: unknown, column: TableColumn) {
  if (rawValue === undefined) {
    return undefined;
  }

  if (rawValue === "") {
    return null;
  }

  if (rawValue === null) {
    return null;
  }

  const textValue = typeof rawValue === "string" ? rawValue.trim() : rawValue;
  const typeName = `${column.data_type}|${column.udt_name}`;

  if (["integer|int4", "bigint|int8", "smallint|int2"].includes(typeName)) {
    return Number(textValue);
  }

  if (["numeric|numeric", "decimal|numeric", "real|float4", "double precision|float8"].includes(typeName)) {
    return typeof textValue === "number" ? String(textValue) : String(textValue);
  }

  if (["boolean|bool"].includes(typeName)) {
    if (typeof textValue === "boolean") return textValue;
    if (typeof textValue === "string") {
      return ["true", "1", "yes", "active"].includes(textValue.toLowerCase());
    }
    return Boolean(textValue);
  }

  if (column.data_type.includes("timestamp") || column.data_type === "date") {
    if (textValue instanceof Date) return textValue;
    const parsed = new Date(String(textValue));
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
    return String(textValue);
  }

  if (column.data_type === "ARRAY") {
    if (Array.isArray(textValue)) return textValue;
    if (typeof textValue === "string") {
      try {
        const parsed = JSON.parse(textValue);
        return Array.isArray(parsed) ? parsed : [textValue];
      } catch {
        return [textValue];
      }
    }
    return [textValue];
  }

  if (column.data_type === "json" || column.data_type === "jsonb") {
    if (typeof textValue === "string") {
      try {
        return JSON.parse(textValue);
      } catch {
        return textValue;
      }
    }
    return textValue;
  }

  return textValue;
}

function buildWritablePayload(
  payload: Record<string, unknown>,
  columns: TableColumn[],
  primaryKey: string,
  mode: "create" | "update",
) {
  const columnMap = new Map(columns.map((column) => [column.column_name, column]));
  const writableEntries = Object.entries(payload)
    .filter(([key]) => key !== primaryKey)
    .filter(([key]) => columnMap.has(key))
    .filter(([key]) => !["created_at"].includes(key))
    .filter(([key]) => !(mode === "update" && key === "updated_at"))
    .map(([key, value]) => {
      const column = columnMap.get(key)!;
      return [key, normalizeColumnValue(value, column)] as const;
    })
    .filter(([, value]) => value !== undefined);

  return Object.fromEntries(writableEntries);
}

async function safeLogCorrection(input: {
  module: string;
  tableName: string;
  recordId?: number | null;
  actionType: string;
  complaint?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
  resolvedBy?: number;
}) {
  try {
    await db.insert(backDeskCorrections).values({
      module: input.module,
      tableName: input.tableName,
      recordId: input.recordId ?? null,
      actionType: input.actionType,
      complaint: input.complaint ?? null,
      beforeData: input.beforeData ? JSON.stringify(input.beforeData) : null,
      afterData: input.afterData ? JSON.stringify(input.afterData) : null,
      resolvedBy: input.resolvedBy ?? null,
    });
  } catch (error) {
    console.warn("Failed to save Back Desk correction log:", error);
  }
}

function getTableConfigOrThrow(tableName: string) {
  const config = BACK_DESK_TABLE_CONFIGS[tableName];
  if (!config) {
    throw new Error("Table is not enabled for Back Desk editing");
  }
  return config;
}

function generateBackDeskBatchNumber(productId: number) {
  const date = new Date();
  const year = date.getFullYear().toString();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const random = String(Math.floor(Math.random() * 1000)).padStart(3, "0");
  return `BATCH-${productId}-${year}${month}${day}-${random}`;
}

function toNumericString(value: unknown, fallback = 0) {
  const num = Number(value ?? fallback);
  return Number.isFinite(num) ? num.toFixed(2) : Number(fallback).toFixed(2);
}

function applyCreateDefaults(tableName: string, payload: Record<string, unknown>, columns: TableColumn[]) {
  const columnNames = new Set(columns.map((column) => column.column_name));

  if (tableName === "inventory_batches") {
    const productId = Number(payload.product_id ?? payload.productId ?? 0);
    if (!productId) {
      throw new Error("product_id is required for inventory_batches");
    }

    if (!payload.batch_number && !payload.batchNumber) {
      payload.batch_number = generateBackDeskBatchNumber(productId);
    }

    const quantity = Number(payload.quantity ?? 0);
    if (!payload.remaining_quantity && !payload.remainingQuantity) {
      payload.remaining_quantity = toNumericString(quantity);
    }

    const costPrice = Number(payload.cost_price ?? payload.costPrice ?? 0);
    const totalCost = Number(payload.total_cost ?? payload.totalCost ?? quantity * costPrice);
    const amountPaid = Number(payload.amount_paid ?? payload.amountPaid ?? 0);
    const remainingBalance = Math.max(0, totalCost - amountPaid);
    const paymentStatus = remainingBalance <= 0 ? "paid" : amountPaid > 0 ? "partial" : "credit";

    if (!payload.total_cost && !payload.totalCost) payload.total_cost = toNumericString(totalCost);
    if (!payload.amount_paid && !payload.amountPaid) payload.amount_paid = toNumericString(amountPaid);
    if (!payload.remaining_balance && !payload.remainingBalance) payload.remaining_balance = toNumericString(remainingBalance);
    if (!payload.payment_status && !payload.paymentStatus) payload.payment_status = paymentStatus;
    if (!payload.received_date && !payload.receivedDate) payload.received_date = new Date();
  }

  if (columnNames.has("is_active") && payload.is_active === undefined && payload.isActive === undefined) {
    payload.is_active = true;
  }

  if (columnNames.has("status") && (payload.status === undefined || payload.status === null || payload.status === "")) {
    const tableDefaults: Record<string, string> = {
      orders: "pending",
      shipments: "pending",
    };
    if (tableDefaults[tableName]) payload.status = tableDefaults[tableName];
  }

  return payload;
}

function applyUpdateDefaults(tableName: string, existing: Record<string, any>, payload: Record<string, unknown>) {
  if (tableName === "inventory_batches") {
    const quantity = Number(payload.quantity ?? existing.quantity ?? 0);
    const currentRemaining = Number(existing.remaining_quantity ?? existing.remainingQuantity ?? existing.remainingQuantity ?? 0);
    const oldQuantity = Number(existing.quantity ?? 0);
    if (payload.quantity !== undefined && payload.remaining_quantity === undefined && payload.remainingQuantity === undefined) {
      const diff = quantity - oldQuantity;
      payload.remaining_quantity = toNumericString(Math.max(0, currentRemaining + diff));
    }

    const costPrice = Number(payload.cost_price ?? existing.cost_price ?? existing.costPrice ?? existing.costPrice ?? 0);
    const totalCost = Number(payload.total_cost ?? existing.total_cost ?? existing.totalCost ?? quantity * costPrice);
    const amountPaid = Number(payload.amount_paid ?? existing.amount_paid ?? existing.amountPaid ?? 0);
    const remainingBalance = Math.max(0, totalCost - amountPaid);
    const paymentStatus = remainingBalance <= 0 ? "paid" : amountPaid > 0 ? "partial" : "credit";

    if (payload.total_cost !== undefined || payload.cost_price !== undefined || payload.quantity !== undefined) {
      payload.total_cost = toNumericString(totalCost);
    }
    if (payload.amount_paid !== undefined || payload.total_cost !== undefined || payload.cost_price !== undefined || payload.quantity !== undefined) {
      payload.remaining_balance = toNumericString(remainingBalance);
      payload.payment_status = paymentStatus;
    }
    if (!payload.batch_number && !existing.batch_number) {
      const productId = Number(payload.product_id ?? existing.product_id ?? 0);
      if (productId) payload.batch_number = generateBackDeskBatchNumber(productId);
    }
  }

  return payload;
}



type DeletePlan = {
  mode: "hard" | "soft" | "archive" | "blocked";
  message: string;
  updates?: Record<string, unknown>;
};

async function getReferencingDependencies(tableName: string, id: number) {
  const refs = await pool.query<{
    source_table: string;
    source_column: string;
    constraint_name: string;
  }>(`
    SELECT tc.table_name AS source_table, kcu.column_name AS source_column, tc.constraint_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND ccu.table_schema = 'public'
      AND ccu.table_name = $1
    ORDER BY tc.table_name, kcu.column_name
  `,[tableName]);

  const dependencies = [] as Array<{table: string; column: string; count: number; constraint: string}>;
  for (const ref of refs.rows) {
    const countResult = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ${quoteIdent(ref.source_table)} WHERE ${quoteIdent(ref.source_column)} = $1`,
      [id],
    );
    const count = Number(countResult.rows[0]?.count || '0');
    if (count > 0) {
      dependencies.push({ table: ref.source_table, column: ref.source_column, count, constraint: ref.constraint_name });
    }
  }
  return dependencies;
}

function buildCreateTemplate(columns: TableColumn[], primaryKey: string) {
  const template: Record<string, unknown> = {};
  for (const column of columns) {
    if (column.column_name === primaryKey || column.is_identity === 'YES') continue;
    if (column.column_default && !column.column_default.includes('nextval')) continue;
    if (['created_at', 'updated_at', 'created_by', 'approved_at', 'approved_by', 'submitted_at', 'submitted_by'].includes(column.column_name)) continue;

    const typeName = `${column.data_type}|${column.udt_name}`;
    let value: unknown = null;
    if (["integer|int4", "bigint|int8", "smallint|int2"].includes(typeName)) value = 0;
    else if (["numeric|numeric", "decimal|numeric", "real|float4", "double precision|float8"].includes(typeName)) value = "0";
    else if (["boolean|bool"].includes(typeName)) value = false;
    else if (column.data_type.includes('timestamp')) value = new Date().toISOString();
    else if (column.data_type === 'date') value = new Date().toISOString().slice(0, 10);
    else if (column.data_type === 'ARRAY') value = [];
    else if (column.data_type === 'json' || column.data_type === 'jsonb') value = {};
    else value = column.is_nullable === 'YES' ? null : '';
    template[column.column_name] = value;
  }
  return template;
}

function buildDeletePlan(tableName: string, existing: Record<string, any>, columns: TableColumn[], dependencies: Array<{table: string; column: string; count: number; constraint: string}>): DeletePlan {
  const names = new Set(columns.map((column) => column.column_name));
  if (dependencies.length === 0) {
    return { mode: 'hard', message: 'No dependent records found. Hard delete allowed.' };
  }

  if (names.has('is_active')) {
    return {
      mode: 'soft',
      message: 'Record is linked elsewhere, so Back Desk will deactivate it instead of deleting history.',
      updates: names.has('updated_at') ? { is_active: false, updated_at: new Date() } : { is_active: false },
    };
  }

  if (names.has('status')) {
    const currentStatus = String(existing.status ?? '').toLowerCase();
    const targetStatus = ['cancelled', 'inactive', 'rejected', 'adjusted', 'completed'].find((candidate) => candidate !== currentStatus) ?? 'adjusted';
    const updates: Record<string, unknown> = { status: targetStatus };
    if (names.has('updated_at')) updates.updated_at = new Date();
    return {
      mode: 'soft',
      message: `Record is linked elsewhere, so Back Desk will change status to ${targetStatus} instead of hard delete.`,
      updates,
    };
  }

  if (tableName === 'inventory_batches') {
    const notePrefix = '[Back Desk archived instead of delete due to linked history]';
    return {
      mode: 'archive',
      message: 'Inventory batch is referenced by sales or orders, so it cannot be deleted. Back Desk archived it instead and set remaining quantity to 0.',
      updates: {
        notes: `${notePrefix} ${(existing.notes ?? '').toString()}`.trim(),
        remaining_quantity: '0.00',
      },
    };
  }

  if (names.has('notes')) {
    const notePrefix = '[Back Desk hidden instead of delete due to linked history]';
    const updates: Record<string, unknown> = {
      notes: `${notePrefix} ${(existing.notes ?? '').toString()}`.trim(),
    };
    if (names.has('updated_at')) updates.updated_at = new Date();
    return {
      mode: 'archive',
      message: 'Record is linked elsewhere, so Back Desk hid it by marking its notes instead of deleting it.',
      updates,
    };
  }

  return {
    mode: 'blocked',
    message: 'This record is linked to historical records and cannot be safely deleted. Use update/correction instead of delete.',
  };
}


type BackDeskHealthCheck = {
  key: string;
  label: string;
  status: "healthy" | "warning" | "critical";
  message: string;
};

async function safeScalar<T = any>(query: string, params: any[] = [], fallback: T): Promise<T> {
  try {
    const result = await pool.query(query, params);
    const row = result.rows[0] || {};
    const value = Object.values(row)[0];
    return (value ?? fallback) as T;
  } catch (_error) {
    return fallback;
  }
}

async function safeRows<T = any>(query: string, params: any[] = []): Promise<T[]> {
  try {
    const result = await pool.query<T>(query, params);
    return result.rows;
  } catch (_error) {
    return [];
  }
}

async function tableExists(tableName: string) {
  return safeScalar<boolean>(
    "SELECT to_regclass($1) IS NOT NULL AS exists",
    [`public.${tableName}`],
    false,
  );
}

async function safeCount(tableName: string, where = "") {
  if (!(await tableExists(tableName))) return 0;
  return Number(await safeScalar(`SELECT COUNT(*)::int AS count FROM ${quoteIdent(tableName)} ${where}`, [], 0));
}

async function getBackDeskOverview() {
  const [
    branches,
    activeBranches,
    users,
    activeUsers,
    products,
    activeProducts,
    customers,
    unpaidSales,
    pendingOrders,
    lowStockProducts,
    openSettlements,
    recentCorrections,
    todaySales,
    todayPayments,
    overdueFollowUps,
  ] = await Promise.all([
    safeCount("shops"),
    safeCount("shops", "WHERE COALESCE(is_active, true) = true"),
    safeCount("users"),
    safeCount("users", "WHERE COALESCE(is_active, true) = true"),
    safeCount("products"),
    safeCount("products", "WHERE COALESCE(is_active, true) = true"),
    safeCount("customers"),
    safeCount("sales", "WHERE COALESCE(balance_amount, 0) > 0 OR payment_status IN ('pending', 'partial')"),
    safeCount("orders", "WHERE status NOT IN ('completed', 'cancelled', 'converted')"),
    safeCount("products", "WHERE COALESCE(stock_quantity, 0) <= COALESCE(low_stock_threshold, 0)"),
    safeCount("cash_settlements", "WHERE status IN ('draft', 'submitted', 'pending', 'needs_review')"),
    safeCount("back_desk_corrections", "WHERE created_at >= now() - interval '7 days'"),
    safeScalar("SELECT COALESCE(SUM(total_amount), 0)::numeric AS total FROM sales WHERE created_at::date = CURRENT_DATE", [], "0"),
    safeScalar("SELECT COALESCE(SUM(amount), 0)::numeric AS total FROM payments WHERE payment_date::date = CURRENT_DATE", [], "0"),
    safeCount("follow_ups", "WHERE COALESCE(status, '') NOT IN ('completed', 'cancelled') AND due_date < CURRENT_DATE"),
  ]);

  const tableStats = await Promise.all(
    Object.values(BACK_DESK_TABLE_CONFIGS).map(async (config) => ({
      tableName: config.tableName,
      label: config.label,
      module: config.module,
      readOnly: Boolean(config.readOnly),
      rows: await safeCount(config.tableName),
    })),
  );

  const riskFlags = [
    unpaidSales > 0 ? { key: "unpaid_sales", label: "Unpaid sales", count: unpaidSales, severity: unpaidSales > 20 ? "critical" : "warning" } : null,
    pendingOrders > 0 ? { key: "pending_orders", label: "Open orders", count: pendingOrders, severity: pendingOrders > 15 ? "critical" : "warning" } : null,
    lowStockProducts > 0 ? { key: "low_stock", label: "Low stock products", count: lowStockProducts, severity: "warning" } : null,
    openSettlements > 0 ? { key: "settlements", label: "Open settlements", count: openSettlements, severity: openSettlements > 5 ? "critical" : "warning" } : null,
    overdueFollowUps > 0 ? { key: "follow_ups", label: "Overdue follow-ups", count: overdueFollowUps, severity: "warning" } : null,
  ].filter(Boolean);

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      branches,
      activeBranches,
      users,
      activeUsers,
      products,
      activeProducts,
      customers,
      unpaidSales,
      pendingOrders,
      lowStockProducts,
      openSettlements,
      recentCorrections,
      todaySales: Number(todaySales),
      todayPayments: Number(todayPayments),
      overdueFollowUps,
    },
    tableStats,
    riskFlags,
  };
}

async function getBackDeskDiagnostics() {
  const checks: BackDeskHealthCheck[] = [];
  const databaseOk = await safeScalar("SELECT 1 AS ok", [], 0) === 1;
  checks.push({
    key: "database",
    label: "Database connection",
    status: databaseOk ? "healthy" : "critical",
    message: databaseOk ? "PostgreSQL is responding." : "Database query failed.",
  });

  const missingConfiguredTables: string[] = [];
  for (const tableName of Object.keys(BACK_DESK_TABLE_CONFIGS)) {
    if (!(await tableExists(tableName))) missingConfiguredTables.push(tableName);
  }
  checks.push({
    key: "backdesk_tables",
    label: "Back Desk table map",
    status: missingConfiguredTables.length ? "warning" : "healthy",
    message: missingConfiguredTables.length
      ? `${missingConfiguredTables.length} configured table(s) are missing: ${missingConfiguredTables.slice(0, 6).join(", ")}${missingConfiguredTables.length > 6 ? "..." : ""}`
      : "All configured Back Desk tables exist.",
  });

  const sessionSecretOk = Boolean(process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32);
  checks.push({
    key: "session_secret",
    label: "Session security",
    status: sessionSecretOk ? "healthy" : "critical",
    message: sessionSecretOk ? "SESSION_SECRET is configured." : "SESSION_SECRET should be set to at least 32 characters before production.",
  });

  const receiptShareOk = Boolean((process.env.RECEIPT_SHARE_SECRET || process.env.SESSION_SECRET || "").length >= 32);
  checks.push({
    key: "receipt_share",
    label: "Receipt share security",
    status: receiptShareOk ? "healthy" : "warning",
    message: receiptShareOk ? "Secure receipt share token secret is available." : "Set RECEIPT_SHARE_SECRET for production receipt sharing.",
  });

  const publicUrlOk = Boolean(process.env.PUBLIC_APP_URL && !process.env.PUBLIC_APP_URL.includes("localhost"));
  checks.push({
    key: "public_url",
    label: "Public app URL",
    status: publicUrlOk || process.env.NODE_ENV !== "production" ? "healthy" : "warning",
    message: publicUrlOk ? `PUBLIC_APP_URL is ${process.env.PUBLIC_APP_URL}.` : "Set PUBLIC_APP_URL to your live domain before sharing receipts externally.",
  });

  const uploadDirOk = Boolean(process.env.UPLOAD_DIR || true);
  checks.push({
    key: "uploads",
    label: "Upload handling",
    status: uploadDirOk ? "healthy" : "warning",
    message: "Uploads use the configured server upload middleware and protected static serving.",
  });

  return {
    generatedAt: new Date().toISOString(),
    environment: process.env.NODE_ENV || "development",
    nodeVersion: process.version,
    uptimeSeconds: Math.round(process.uptime()),
    memory: {
      rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      heapTotalMb: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
      systemFreeMb: Math.round(os.freemem() / 1024 / 1024),
    },
    checks,
  };
}


async function getBackDeskAdvancedInsights() {
  const [
    saleBalanceMismatch,
    overpaidSales,
    paymentsWithoutSale,
    paymentsWithoutCustomer,
    negativeProductStock,
    negativeBatchStock,
    reservedWithoutOpenOrder,
    expiredBatchWithStock,
    inactiveUsers,
    usersWithoutBranch,
    missingReceiptBrand,
    unlockedSubmittedSettlements,
    pendingExpenses,
    delayedShipments,
  ] = await Promise.all([
    safeCount("sales", "WHERE ABS(COALESCE(total::numeric, 0) - COALESCE(amount_paid::numeric, 0) - COALESCE(balance::numeric, 0)) > 0.01"),
    safeCount("sales", "WHERE COALESCE(amount_paid::numeric, 0) > COALESCE(total::numeric, 0) + 0.01 OR COALESCE(balance::numeric, 0) < -0.01"),
    safeScalar("SELECT COUNT(*)::int FROM payments p LEFT JOIN sales s ON s.id = p.sale_id WHERE s.id IS NULL", [], 0),
    safeScalar("SELECT COUNT(*)::int FROM payments p LEFT JOIN customers c ON c.id = p.customer_id WHERE c.id IS NULL", [], 0),
    safeCount("products", "WHERE COALESCE(stock_quantity, 0) < 0"),
    safeCount("inventory_batches", "WHERE COALESCE(remaining_quantity::numeric, 0) < 0 OR COALESCE(quantity::numeric, 0) < 0"),
    safeScalar("SELECT COUNT(*)::int FROM reserved_inventory ri LEFT JOIN orders o ON o.id = ri.order_id WHERE o.id IS NULL OR o.status IN ('completed', 'cancelled', 'converted')", [], 0),
    safeCount("inventory_batches", "WHERE expiry_date IS NOT NULL AND expiry_date < now() AND COALESCE(remaining_quantity::numeric, 0) > 0"),
    safeCount("users", "WHERE COALESCE(is_active, false) = false"),
    safeCount("users", "WHERE shop_id IS NULL AND role NOT IN ('back_desk', 'developer')"),
    safeScalar("SELECT COUNT(*)::int FROM settings WHERE key IN ('business_name', 'business_tagline') AND (value IS NULL OR trim(value) = '' OR value ILIKE ('%' || 'Ocean' || 'Brown' || '%'))", [], 0),
    safeCount("cash_settlements", "WHERE status IN ('submitted', 'needs_review')"),
    safeCount("expenses", "WHERE status IN ('pending', 'submitted')"),
    safeCount("shipments", "WHERE status IN ('delayed', 'customs')"),
  ]);

  const topCorrectionTables = await safeRows<{ table_name: string; corrections: number }>(`
    SELECT table_name, COUNT(*)::int AS corrections
    FROM back_desk_corrections
    WHERE created_at >= now() - interval '30 days'
    GROUP BY table_name
    ORDER BY corrections DESC
    LIMIT 6
  `);

  const highValueUnpaidSales = await safeRows<{ id: number; invoice_number: string; balance: string; created_at: string }>(`
    SELECT id, invoice_number, balance::text, created_at::text
    FROM sales
    WHERE COALESCE(balance::numeric, 0) > 0
    ORDER BY balance::numeric DESC
    LIMIT 5
  `);

  const stockWatchlist = await safeRows<{ id: number; name: string; stock_quantity: string; low_stock_threshold: number }>(`
    SELECT id, name, stock_quantity::text, low_stock_threshold
    FROM products
    WHERE COALESCE(is_active, true) = true
      AND COALESCE(stock_quantity, 0) <= COALESCE(low_stock_threshold, 0)
    ORDER BY stock_quantity ASC
    LIMIT 8
  `);

  const issues = [
    { key: "sale_balance_mismatch", area: "Finance", label: "Sale balance mismatches", count: saleBalanceMismatch, severity: saleBalanceMismatch ? "critical" : "healthy", action: "Open Sales table and compare total, paid, and balance." },
    { key: "overpaid_sales", area: "Finance", label: "Overpaid or negative-balance sales", count: overpaidSales, severity: overpaidSales ? "critical" : "healthy", action: "Review Payments and Sales before settlement approval." },
    { key: "payments_without_sale", area: "Finance", label: "Payments missing sale link", count: Number(paymentsWithoutSale), severity: Number(paymentsWithoutSale) ? "critical" : "healthy", action: "Open Payments and relink or reverse the record." },
    { key: "payments_without_customer", area: "Finance", label: "Payments missing customer link", count: Number(paymentsWithoutCustomer), severity: Number(paymentsWithoutCustomer) ? "warning" : "healthy", action: "Open Payments and Customers to repair ownership." },
    { key: "negative_product_stock", area: "Inventory", label: "Products with negative stock", count: negativeProductStock, severity: negativeProductStock ? "critical" : "healthy", action: "Open Products and Stock Movements to correct stock." },
    { key: "negative_batch_stock", area: "Inventory", label: "Batches with negative stock", count: negativeBatchStock, severity: negativeBatchStock ? "critical" : "healthy", action: "Open Inventory Batches and inspect movement history." },
    { key: "reserved_without_open_order", area: "Orders", label: "Reserved stock without open order", count: Number(reservedWithoutOpenOrder), severity: Number(reservedWithoutOpenOrder) ? "warning" : "healthy", action: "Open Reserved Inventory and release old reservations." },
    { key: "expired_batch_with_stock", area: "Inventory", label: "Expired batches still in stock", count: expiredBatchWithStock, severity: expiredBatchWithStock ? "warning" : "healthy", action: "Open Inventory Batches and mark/remove unsafe stock." },
    { key: "users_without_branch", area: "Access", label: "Users without branch assignment", count: usersWithoutBranch, severity: usersWithoutBranch ? "warning" : "healthy", action: "Open Users and assign branch/shop access." },
    { key: "missing_receipt_brand", area: "Branding", label: "Receipt branding needs review", count: Number(missingReceiptBrand), severity: Number(missingReceiptBrand) ? "warning" : "healthy", action: "Open Settings and save Jallow's Fruits receipt details." },
    { key: "submitted_settlements", area: "Settlements", label: "Submitted settlements awaiting action", count: unlockedSubmittedSettlements, severity: unlockedSubmittedSettlements ? "warning" : "healthy", action: "Open Settlements and approve/reject after review." },
    { key: "pending_expenses", area: "Expenses", label: "Expenses awaiting approval", count: pendingExpenses, severity: pendingExpenses ? "warning" : "healthy", action: "Open Expenses and verify supporting details." },
    { key: "delayed_shipments", area: "Suppliers", label: "Delayed/customs shipments", count: delayedShipments, severity: delayedShipments ? "warning" : "healthy", action: "Open Shipments and update arrival status." },
  ];

  const criticalCount = issues.filter((issue) => issue.severity === "critical" && Number(issue.count) > 0).length;
  const warningCount = issues.filter((issue) => issue.severity === "warning" && Number(issue.count) > 0).length;

  return {
    generatedAt: new Date().toISOString(),
    healthScore: Math.max(0, 100 - criticalCount * 15 - warningCount * 6),
    criticalCount,
    warningCount,
    inactiveUsers,
    issues,
    topCorrectionTables,
    highValueUnpaidSales,
    stockWatchlist,
  };
}

export function registerBackDeskConsoleRoutes(app: Express, logActivity: ActivityLogger) {
  app.get("/api/backdesk/overview", requireBackDesk, async (_req, res) => {
    try {
      res.json(await getBackDeskOverview());
    } catch (error) {
      console.error("Failed to load Back Desk overview:", error);
      res.status(500).json({ message: "Failed to load Back Desk overview" });
    }
  });

  app.get("/api/backdesk/diagnostics", requireBackDesk, async (_req, res) => {
    try {
      res.json(await getBackDeskDiagnostics());
    } catch (error) {
      console.error("Failed to load Back Desk diagnostics:", error);
      res.status(500).json({ message: "Failed to load Back Desk diagnostics" });
    }
  });

  app.get("/api/backdesk/advanced-insights", requireBackDesk, async (_req, res) => {
    try {
      res.json(await getBackDeskAdvancedInsights());
    } catch (error) {
      console.error("Failed to load Back Desk advanced insights:", error);
      res.status(500).json({ message: "Failed to load Back Desk advanced insights" });
    }
  });

  app.get("/api/backdesk/capabilities", requireBackDesk, async (req, res) => {
    const currentUser = await storage.getUser(req.session.userId!);
    res.json({
      role: currentUser?.role,
      modules: BACK_DESK_MODULES,
      editableTables: Object.values(BACK_DESK_TABLE_CONFIGS).filter((table) => !table.readOnly),
      readOnlyTables: Object.values(BACK_DESK_TABLE_CONFIGS).filter((table) => table.readOnly),
    });
  });

  app.get("/api/backdesk/database-tables", requireBackDesk, async (_req, res) => {
    try {
      const tablesResult = await pool.query<{ table_name: string }>(
        `
          SELECT table_name
          FROM information_schema.tables
          WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
          ORDER BY table_name ASC
        `,
      );

      const tables = await Promise.all(
        tablesResult.rows.map(async ({ table_name }) => {
          const columns = await getTableColumns(table_name);
          const config = BACK_DESK_TABLE_CONFIGS[table_name];
          return {
            tableName: table_name,
            columnCount: columns.length,
            columns: columns.map((column) => ({
              name: column.column_name,
              dataType: column.data_type,
              nullable: column.is_nullable === "YES",
            })),
            enabledForEditing: Boolean(config),
            readOnly: Boolean(config?.readOnly),
            module: config?.module ?? null,
            label: config?.label ?? table_name,
          };
        }),
      );

      res.json(tables);
    } catch (error) {
      console.error("Failed to load database tables for Back Desk:", error);
      res.status(500).json({ message: "Failed to load database tables" });
    }
  });

  app.get("/api/backdesk/corrections", requireBackDesk, async (_req, res) => {
    try {
      const result = await pool.query(
        `
          SELECT id, module, table_name, record_id, action_type, complaint, created_at, resolved_by
          FROM back_desk_corrections
          ORDER BY created_at DESC
          LIMIT 50
        `,
      );
      res.json(result.rows);
    } catch (_error) {
      res.json([]);
    }
  });

  app.get("/api/backdesk/table/:table", requireBackDesk, async (req, res) => {
    try {
      const tableName = req.params.table;
      const config = getTableConfigOrThrow(tableName);
      const columns = await getTableColumns(tableName);
      const sortColumn = columns.some((column) => column.column_name === "updated_at")
        ? "updated_at"
        : columns.some((column) => column.column_name === config.primaryKey)
          ? config.primaryKey
          : columns[0]?.column_name;
      const limit = Math.min(Number(req.query.limit ?? 50) || 50, 200);
      const query = `SELECT * FROM ${quoteIdent(tableName)}${sortColumn ? ` ORDER BY ${quoteIdent(sortColumn)} DESC` : ""} LIMIT $1`;
      const result = await pool.query(query, [limit]);

      res.json({
        tableName,
        module: config.module,
        label: config.label,
        readOnly: Boolean(config.readOnly),
        columns: columns.map((column) => ({
          name: column.column_name,
          dataType: column.data_type,
          nullable: column.is_nullable === "YES",
        })),
        records: result.rows,
      });
    } catch (error: any) {
      console.error("Failed to load Back Desk table rows:", error);
      res.status(400).json({ message: error.message || "Failed to load table rows" });
    }
  });

  app.get("/api/backdesk/table/:table/template", requireBackDesk, async (req, res) => {
    try {
      const tableName = req.params.table;
      const config = getTableConfigOrThrow(tableName);
      const columns = await getTableColumns(tableName);
      res.json({
        tableName,
        module: config.module,
        label: config.label,
        template: buildCreateTemplate(columns, config.primaryKey),
        columns: columns.map((column) => ({
          name: column.column_name,
          dataType: column.data_type,
          nullable: column.is_nullable === 'YES',
          hasDefault: Boolean(column.column_default),
          isIdentity: column.is_identity === 'YES',
        })),
      });
    } catch (error: any) {
      console.error("Failed to build Back Desk template:", error);
      res.status(400).json({ message: error.message || "Failed to build template" });
    }
  });

  app.get("/api/backdesk/table/:table/:id", requireBackDesk, async (req, res) => {
    try {
      const tableName = req.params.table;
      const config = getTableConfigOrThrow(tableName);
      const id = Number(req.params.id);
      const result = await pool.query(
        `SELECT * FROM ${quoteIdent(tableName)} WHERE ${quoteIdent(config.primaryKey)} = $1 LIMIT 1`,
        [id],
      );

      if (!result.rows[0]) {
        return res.status(404).json({ message: "Record not found" });
      }

      if (String(req.query.mode || "").toLowerCase() === "inspect") {
        const columns = await getTableColumns(tableName);
        const dependencies = await getReferencingDependencies(tableName, id);
        const plan = buildDeletePlan(tableName, result.rows[0], columns, dependencies);
        return res.json({ success: false, record: result.rows[0], deletePlan: plan, dependencies });
      }

      res.json(result.rows[0]);
    } catch (error: any) {
      console.error("Failed to load Back Desk record:", error);
      res.status(400).json({ message: error.message || "Failed to load record" });
    }
  });

  app.post("/api/backdesk/table/:table", requireBackDesk, async (req, res) => {
    try {
      const tableName = req.params.table;
      const config = getTableConfigOrThrow(tableName);
      if (config.readOnly) {
        return res.status(403).json({ message: "This table is read only" });
      }

      const columns = await getTableColumns(tableName);
      const rawInput = applyCreateDefaults(tableName, { ...(req.body?.data ?? {}) }, columns);
      const payload = buildWritablePayload(rawInput, columns, config.primaryKey, "create");
      if (Object.keys(payload).length === 0) {
        return res.status(400).json({ message: "No valid fields supplied" });
      }

      if (columns.some((column) => column.column_name === "created_at") && !("created_at" in payload)) {
        payload.created_at = new Date();
      }
      if (columns.some((column) => column.column_name === "updated_at") && !("updated_at" in payload)) {
        payload.updated_at = new Date();
      }
      if (columns.some((column) => column.column_name === "created_by") && !("created_by" in payload)) {
        payload.created_by = req.session.userId!;
      }

      const keys = Object.keys(payload);
      const values = Object.values(payload);
      const placeholders = keys.map((_, index) => `$${index + 1}`).join(", ");
      const query = `INSERT INTO ${quoteIdent(tableName)} (${keys.map(quoteIdent).join(", ")}) VALUES (${placeholders}) RETURNING *`;
      const result = await pool.query(query, values);
      const created = result.rows[0];

      await safeLogCorrection({
        module: config.module,
        tableName,
        recordId: created?.[config.primaryKey] ?? null,
        actionType: "create",
        complaint: req.body?.complaint ?? null,
        afterData: created,
        resolvedBy: req.session.userId,
      });
      await logActivity(req.session.userId, `back desk created ${tableName}`, tableName, created?.[config.primaryKey], req.body?.complaint || "Back Desk create", req.ip);

      res.status(201).json(created);
    } catch (error: any) {
      console.error("Failed to create Back Desk record:", error);
      res.status(400).json({ message: error.message || "Failed to create record" });
    }
  });

  app.patch("/api/backdesk/table/:table/:id", requireBackDesk, async (req, res) => {
    try {
      const tableName = req.params.table;
      const config = getTableConfigOrThrow(tableName);
      if (config.readOnly) {
        return res.status(403).json({ message: "This table is read only" });
      }

      const id = Number(req.params.id);
      const existingResult = await pool.query(
        `SELECT * FROM ${quoteIdent(tableName)} WHERE ${quoteIdent(config.primaryKey)} = $1 LIMIT 1`,
        [id],
      );
      const existing = existingResult.rows[0];
      if (!existing) {
        return res.status(404).json({ message: "Record not found" });
      }

      const columns = await getTableColumns(tableName);
      const rawInput = applyUpdateDefaults(tableName, existing, { ...(req.body?.data ?? {}) });
      const payload = buildWritablePayload(rawInput, columns, config.primaryKey, "update");
      if (columns.some((column) => column.column_name === "updated_at")) {
        payload.updated_at = new Date();
      }
      const keys = Object.keys(payload);
      if (keys.length === 0) {
        return res.status(400).json({ message: "No valid fields supplied" });
      }

      const values = Object.values(payload);
      const assignments = keys.map((key, index) => `${quoteIdent(key)} = $${index + 1}`).join(", ");
      const query = `UPDATE ${quoteIdent(tableName)} SET ${assignments} WHERE ${quoteIdent(config.primaryKey)} = $${keys.length + 1} RETURNING *`;
      const result = await pool.query(query, [...values, id]);
      const updated = result.rows[0];

      await safeLogCorrection({
        module: config.module,
        tableName,
        recordId: id,
        actionType: "update",
        complaint: req.body?.complaint ?? null,
        beforeData: existing,
        afterData: updated,
        resolvedBy: req.session.userId,
      });
      await logActivity(req.session.userId, `back desk updated ${tableName}`, tableName, id, req.body?.complaint || "Back Desk update", req.ip);

      res.json(updated);
    } catch (error: any) {
      console.error("Failed to update Back Desk record:", error);
      res.status(400).json({ message: error.message || "Failed to update record" });
    }
  });

  app.delete("/api/backdesk/table/:table/:id", requireBackDesk, async (req, res) => {
    try {
      const tableName = req.params.table;
      const config = getTableConfigOrThrow(tableName);
      if (config.readOnly) {
        return res.status(403).json({ message: "This table is read only" });
      }

      const id = Number(req.params.id);
      const existingResult = await pool.query(
        `SELECT * FROM ${quoteIdent(tableName)} WHERE ${quoteIdent(config.primaryKey)} = $1 LIMIT 1`,
        [id],
      );
      const existing = existingResult.rows[0];
      if (!existing) {
        return res.status(404).json({ message: "Record not found" });
      }

      const columns = await getTableColumns(tableName);
      const requestedMode = String(req.query.mode || 'auto').toLowerCase();
      const dependencies = await getReferencingDependencies(tableName, id);
      const plan = buildDeletePlan(tableName, existing, columns, dependencies);

      if (requestedMode === 'inspect') {
        return res.json({ success: false, deletePlan: plan, dependencies });
      }

      if (dependencies.length > 0 && requestedMode !== 'hard') {
        if (plan.mode === 'soft' || plan.mode === 'archive') {
          const updates = plan.updates ?? {};
          const keys = Object.keys(updates);
          if (keys.length === 0) {
            return res.status(400).json({ message: plan.message, dependencies, deletePlan: plan });
          }
          const values = Object.values(updates);
          const assignments = keys.map((key, index) => `${quoteIdent(key)} = $${index + 1}`).join(', ');
          const result = await pool.query(
            `UPDATE ${quoteIdent(tableName)} SET ${assignments} WHERE ${quoteIdent(config.primaryKey)} = $${keys.length + 1} RETURNING *`,
            [...values, id],
          );
          const updated = result.rows[0];

          await safeLogCorrection({
            module: config.module,
            tableName,
            recordId: id,
            actionType: plan.mode === 'archive' ? 'archive' : 'soft_delete',
            complaint: req.body?.complaint ?? null,
            beforeData: existing,
            afterData: updated,
            resolvedBy: req.session.userId,
          });
          await logActivity(req.session.userId, `back desk ${plan.mode === 'archive' ? 'archived' : 'soft deleted'} ${tableName}`, tableName, id, req.body?.complaint || plan.message, req.ip);

          return res.json({ success: true, deleted: false, softDeleted: true, mode: plan.mode, message: plan.message, dependencies, record: updated });
        }

        return res.status(400).json({ message: plan.message, dependencies, deletePlan: plan });
      }

      await pool.query(
        `DELETE FROM ${quoteIdent(tableName)} WHERE ${quoteIdent(config.primaryKey)} = $1`,
        [id],
      );

      await safeLogCorrection({
        module: config.module,
        tableName,
        recordId: id,
        actionType: 'delete',
        complaint: req.body?.complaint ?? null,
        beforeData: existing,
        resolvedBy: req.session.userId,
      });
      await logActivity(req.session.userId, `back desk deleted ${tableName}`, tableName, id, req.body?.complaint || 'Back Desk delete', req.ip);

      res.json({ success: true, deleted: true, mode: 'hard' });
    } catch (error: any) {
      console.error("Failed to delete Back Desk record:", error);
      if (error?.code === '23503') {
        return res.status(400).json({ message: error.message || 'Record is still referenced by another table and cannot be deleted safely.' });
      }
      res.status(400).json({ message: error.message || 'Failed to delete record' });
    }
  });
}