import express, { type Express, type Request, type Response, type NextFunction } from "express";
import { createServer, type Server } from "http";
import session from "express-session";
import pgSession from "connect-pg-simple";
import pg from "pg";
import { storage } from "./storage";
import { db } from "./db";
import bcrypt from "bcrypt";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import crypto from "crypto";
import { z } from "zod";
import { sql, eq, and, gt, gte, lte, desc } from "drizzle-orm";
import {
  insertProductSchema, insertCustomerSchema, insertSupplierSchema,
  insertPaymentSchema, insertNotificationSchema, reservedInventory,
  insertExpenseSchema, insertFollowUpSchema, insertAppointmentSchema,
  insertCustomPageSchema, loginSchema,
  inventoryBatches, orderItems, shops, users, sales, payments, expenses, orders, supplierPayments, cashSettlements
} from "@shared/schema";
import fs from "fs";
import path from "path";
import { generateSettlementsPDF, generateReportsPDF } from "./services/pdfGenerator";
import { generateReceiptImage, renderReceiptHTML } from "./services/receiptRenderer";
import { sendWhatsAppReceipt } from "./services/whatsapp";
import { resolveMethodFactorFromProduct } from "@shared/unit-config";
import { isAdminLikeRole, isBackDeskRole, isDeveloperRole, canRoleAssignTarget, canUserManageTarget, filterVisibleUsersForRole, getBackDeskAccessibleModules } from "./backdesk";
import { registerBackDeskConsoleRoutes } from "./backdesk-console";

declare module "express-session" {
  interface SessionData {
    userId: number;
    user?: {
      id: number;
      role: string;
    };
    pendingTwoFactor?: {
      userId: number;
      email: string;
    };
  }
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  next();
}

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  const user = await storage.getUser(req.session.userId);
  if (!user || !isAdminLikeRole(user.role)) {
    return res.status(403).json({ message: "Access denied. You do not have permission to open this area." });
  }
  next();
}


function isSafeUploadFileName(fileName: string): boolean {
  return /^[a-f0-9-]{36}\.(png|jpe?g|webp|gif)$/i.test(fileName);
}

function extensionFromMimeType(contentType: unknown): string {
  const mime = String(contentType || "").toLowerCase().split(";")[0].trim();
  switch (mime) {
    case "image/jpeg": return "jpg";
    case "image/png": return "png";
    case "image/webp": return "webp";
    case "image/gif": return "gif";
    default: return "png";
  }
}

async function logActivity(userId: number | undefined, action: string, entityType: string, entityId?: number, details?: string, ipAddress?: string) {
  try {
    await storage.createActivityLog({
      userId: userId || null,
      action,
      entityType,
      entityId: entityId || null,
      details: details || null,
      ipAddress: ipAddress || null,
    });
  } catch (error) {
    console.error("Failed to log activity:", error);
  }
}


const PAGE_PERMISSION_PATHS = new Set([
  "/dashboard", "/products", "/inventory", "/warehouse", "/suppliers", "/customers",
  "/follow-ups", "/orders", "/sales", "/payments", "/expenses", "/settlements",
  "/creditors", "/debtors", "/reports", "/currency", "/appointments", "/notifications",
  "/help", "/profile", "/users", "/branches", "/page-permissions", "/activity-log",
  "/settings", "/custom-pages", "/backdesk-console", "/developer-studio"
]);

const EMPLOYEE_BLOCKED_PERMISSION_PATHS = new Set([
  "/suppliers", "/creditors", "/users", "/branches", "/page-permissions",
  "/activity-log", "/settings", "/custom-pages", "/backdesk-console", "/developer-studio"
]);

const ALWAYS_ALLOWED_PERMISSION_PATHS = new Set(["/dashboard", "/profile", "/help"]);

const ACTION_PERMISSION_KEYS = new Set([
  "sales.create", "sales.edit", "sales.undo",
  "payments.create", "payments.edit", "payments.undo",
  "orders.create", "orders.edit", "orders.convert", "orders.cancel",
  "stock.create_movement", "stock.adjust", "stock.undo",
  "products.edit", "suppliers.manage",
  "expenses.create", "expenses.edit", "expenses.delete", "expenses.approve",
  "settlements.create", "settlements.approve",
  "reports.export", "reports.finance",
  "system.audit",
]);

// Important: employee business actions are deny-by-default.
// Admin/Back Desk must explicitly grant each action from Page Permissions.
// This avoids the old problem where turning an action off in the UI could still allow
// the employee to perform the backend operation because it was treated as a default.
const DEFAULT_EMPLOYEE_ACTION_KEYS = new Set<string>();

async function ensureActionPermissionsInfrastructure() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS action_permissions (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      action_key text NOT NULL,
      can_access boolean NOT NULL DEFAULT false,
      granted_by integer REFERENCES users(id),
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS action_permissions_user_action_idx
    ON action_permissions(user_id, action_key)
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS action_permissions_user_id_idx
    ON action_permissions(user_id)
  `);
}

function normalizeActionPermissionEntries(permissions: unknown): { actionKey: string; canAccess: boolean }[] {
  if (!Array.isArray(permissions)) {
    throw new Error("Action permissions must be an array");
  }

  const permissionSchema = z.object({
    actionKey: z.string().min(1),
    canAccess: z.boolean(),
  });

  const seen = new Map<string, boolean>();
  for (const permission of permissions) {
    const result = permissionSchema.safeParse(permission);
    if (!result.success) {
      throw new Error(`Invalid action permission entry: ${result.error.message}`);
    }
    const actionKey = result.data.actionKey.trim();
    if (!ACTION_PERMISSION_KEYS.has(actionKey)) {
      throw new Error(`Unknown action permission key: ${actionKey}`);
    }
    seen.set(actionKey, result.data.canAccess);
  }

  return Array.from(seen.entries()).map(([actionKey, canAccess]) => ({ actionKey, canAccess }));
}

async function requireActionPermission(req: Request, res: Response, actionKey: string): Promise<boolean> {
  const currentUser = await storage.getUser(req.session.userId!);
  if (!currentUser) {
    res.status(401).json({ message: "Unauthorized" });
    return false;
  }
  if (!ACTION_PERMISSION_KEYS.has(actionKey)) {
    res.status(500).json({ message: `Unknown server action permission '${actionKey}'.` });
    return false;
  }
  if (currentUser.role === "admin" || currentUser.role === "back_desk") return true;
  if (currentUser.role === "developer") {
    res.status(403).json({ message: "Developer accounts cannot perform business data actions." });
    return false;
  }
  await ensureActionPermissionsInfrastructure();
  const explicitAccess = await storage.getUserActionPermissionValue(currentUser.id, actionKey);
  const allowed = explicitAccess ?? DEFAULT_EMPLOYEE_ACTION_KEYS.has(actionKey);
  if (!allowed) {
    res.status(403).json({
      message: `Action denied. Ask Admin or Back Desk to grant '${actionKey}' access.`,
      code: "ACTION_PERMISSION_DENIED",
      actionKey,
    });
    return false;
  }
  return true;
}

const EMPLOYEE_DEFAULT_PAGE_ACCESS = new Map<string, boolean>([
  ["/dashboard", true], ["/products", true], ["/inventory", true], ["/warehouse", true],
  ["/suppliers", false], ["/customers", true], ["/follow-ups", true], ["/orders", true],
  ["/sales", true], ["/payments", true], ["/expenses", true], ["/settlements", true],
  ["/creditors", false], ["/debtors", true], ["/reports", true], ["/currency", true],
  ["/notifications", true], ["/help", true], ["/profile", true],
  ["/users", false], ["/branches", false], ["/page-permissions", false], ["/activity-log", false],
  ["/settings", false], ["/custom-pages", false], ["/backdesk-console", false], ["/developer-studio", false],
]);

async function requirePageAccessForApi(req: Request, res: Response, pagePath: string): Promise<boolean> {
  const currentUser = await storage.getUser(req.session.userId!);
  if (!currentUser) {
    res.status(401).json({ message: "Unauthorized" });
    return false;
  }

  if (currentUser.role === "back_desk") return true;
  if (currentUser.role === "admin") {
    const blockedForAdmin = pagePath === "/backdesk-console" || pagePath === "/developer-studio";
    if (!blockedForAdmin) return true;
  }
  if (currentUser.role === "developer") {
    res.status(403).json({ message: "Developer accounts cannot access business operation APIs.", code: "PAGE_PERMISSION_DENIED", pagePath });
    return false;
  }

  if (ALWAYS_ALLOWED_PERMISSION_PATHS.has(pagePath)) return true;
  const permissions = await storage.getUserPagePermissions(currentUser.id);
  const explicit = permissions.find((permission) => permission.pagePath === pagePath)?.canAccess;
  const allowed = explicit ?? EMPLOYEE_DEFAULT_PAGE_ACCESS.get(pagePath) ?? false;
  if (!allowed) {
    res.status(403).json({
      message: `Page access denied. Ask Admin or Back Desk to grant '${pagePath}' page access.`,
      code: "PAGE_PERMISSION_DENIED",
      pagePath,
    });
    return false;
  }
  return true;
}

function requireApiPageAccess(pagePath: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!(await requirePageAccessForApi(req, res, pagePath))) return;
    next();
  };
}

function normalizeReportPeriod(req: Request): string {
  const startDate = String(req.query.startDate || "").trim();
  const endDate = String(req.query.endDate || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return `range:${startDate}:${endDate}`;
  }
  return String(req.query.period || "this_month");
}

function normalizePagePermissionEntries(permissions: unknown): { pagePath: string; canAccess: boolean }[] {
  if (!Array.isArray(permissions)) {
    throw new Error("Permissions must be an array");
  }

  const permissionSchema = z.object({
    pagePath: z.string().min(1),
    canAccess: z.boolean(),
  });

  const seen = new Map<string, boolean>();
  for (const permission of permissions) {
    const result = permissionSchema.safeParse(permission);
    if (!result.success) {
      throw new Error(`Invalid permission entry: ${result.error.message}`);
    }

    const pagePath = result.data.pagePath.trim();
    if (!PAGE_PERMISSION_PATHS.has(pagePath)) {
      throw new Error(`Unknown page permission path: ${pagePath}`);
    }

    const safeCanAccess = ALWAYS_ALLOWED_PERMISSION_PATHS.has(pagePath) ? true : EMPLOYEE_BLOCKED_PERMISSION_PATHS.has(pagePath) ? false : result.data.canAccess;
    seen.set(pagePath, safeCanAccess);
  }

  return Array.from(seen.entries()).map(([pagePath, canAccess]) => ({ pagePath, canAccess }));
}

function generateInvoiceNumber(): string {
  const date = new Date();
  const year = date.getFullYear().toString().slice(-2);
  const month = (date.getMonth() + 1).toString().padStart(2, "0");
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, "0");
  return `INV-${year}${month}-${random}`;
}

function generateOrderNumber(): string {
  const date = new Date();
  const year = date.getFullYear().toString().slice(-2);
  const month = (date.getMonth() + 1).toString().padStart(2, "0");
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, "0");
  return `ORD-${year}${month}-${random}`;
}

// Helper function to remove sensitive fields from user objects
function sanitizeUser(user: any) {
  const { password, twoFactorSecret, twoFactorBackupCodes, ...sanitized } = user;
  return sanitized;
}

// Helper function to calculate payment status
function calculatePaymentStatus(
  total: number,
  amountPaid: number,
  balance: number
): "pending" | "partial" | "paid" {
  if (balance <= 0) {
    return "paid"; // Fully paid (or overpaid)
  } else if (amountPaid > 0) {
    return "partial"; // Partially paid
  }
  return "pending"; // No payment made
}

// Helper function to create notifications - ADDED THIS FUNCTION
async function createNotification(type: string, title: string, message: string, userId?: number, shopId?: number | null, data?: unknown) {
  try {
    await storage.createNotification({
      type: type as any,
      title,
      message,
      userId: userId || null,
      shopId: shopId ?? null,
      data: data ? JSON.stringify(data) : null,
    } as any);
  } catch (error) {
    console.error("Failed to create notification:", error);
  }
}

// Helper function get stock quantity from sales method
function getStockQuantityFromFactor(
  factor: number,
  saleQuantity: number
): number {
  if (!saleQuantity || saleQuantity <= 0) return 0;
  if (!factor || factor <= 0) return 0;
  return saleQuantity * factor;
}

function normalizeMethodLabel(method?: string): string {
  return (method || "unit").trim();
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeMoney(value: unknown): number {
  const parsed = Number.parseFloat(String(value ?? "0"));
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

function formatMoney(value: unknown): string {
  return safeMoney(value).toFixed(2);
}

// Helper function to generate professional batch number
function generateBatchNumber(productId: number): string {
  const date = new Date();
  const year = date.getFullYear().toString();
  const month = (date.getMonth() + 1).toString().padStart(2, "0");
  const day = date.getDate().toString().padStart(2, "0");

  // Get random sequence (3 digits)
  const random = Math.floor(Math.random() * 1000).toString().padStart(3, "0");

  // Format: BATCH-PRODID-YYYYMMDD-XXX (e.g., BATCH-123-20250202-042)
  return `BATCH-${productId}-${year}${month}${day}-${random}`;
}

// Helper function to reserve inventory for an order
async function reserveOrderInventory(orderId: number, items: any[]) {

  for (const item of items) {
    const productId = item.productId;
    const quantity = parseFloat(item.quantity);

    // Check available inventory
    const stock = await storage.getProductStock(productId);
    if (stock < quantity) {
      throw new Error(`Insufficient stock for product ${productId}. Need ${quantity}, have ${stock}`);
    }

    // If batchId is specified, reserve from that batch
    if (item.batchId) {
      const batch = await storage.getBatch(item.batchId);
      if (!batch) {
        throw new Error(`Batch ${item.batchId} not found`);
      }

      const batchQuantity = parseFloat(batch.remainingQuantity);
      if (batchQuantity < quantity) {
        throw new Error(`Insufficient quantity in batch ${batch.batchNumber}. Need ${quantity}, have ${batchQuantity}`);
      }

      // Reserve from specified batch
      await db.update(inventoryBatches)
        .set({ 
          remainingQuantity: sql`${inventoryBatches.remainingQuantity} - ${quantity}::decimal`,
          updatedAt: new Date()
        })
        .where(eq(inventoryBatches.id, item.batchId));

      // Create reservation record
      await db.insert(reservedInventory).values({
        orderId,
        batchId: item.batchId,
        productId,
        quantity: quantity.toString(),
        reservedAt: new Date(),
      });

    } else {
      // Reserve from available batches (FIFO by expiry date)
      const batches = await db
        .select()
        .from(inventoryBatches)
        .where(
          and(
            eq(inventoryBatches.productId, productId),
            gt(inventoryBatches.remainingQuantity, "0")
          )
        )
        .orderBy(sql`${inventoryBatches.expiryDate} ASC NULLS LAST, ${inventoryBatches.receivedDate} ASC`);

      let remainingToReserve = quantity;
      for (const batch of batches) {
        const batchAvailable = parseFloat(batch.remainingQuantity);
        const toReserve = Math.min(remainingToReserve, batchAvailable);

        if (toReserve > 0) {
          // Update batch with reserved quantity
          await db.update(inventoryBatches)
            .set({ 
              remainingQuantity: sql`${inventoryBatches.remainingQuantity} - ${toReserve}::decimal`,
              updatedAt: new Date()
            })
            .where(eq(inventoryBatches.id, batch.id));

          // Create reservation record
          await db.insert(reservedInventory).values({
            orderId,
            batchId: batch.id,
            productId,
            quantity: toReserve.toString(),
            reservedAt: new Date(),
          });

          remainingToReserve -= toReserve;
        }

        if (remainingToReserve <= 0) break;
      }

      if (remainingToReserve > 0) {
        throw new Error(`Failed to reserve complete quantity for product ${productId}`);
      }
    }
  }

}

// Helper function to release inventory for an order
async function releaseOrderInventory(orderId: number) {

  const reservations = await db
    .select()
    .from(reservedInventory)
    .where(eq(reservedInventory.orderId, orderId));

  for (const reservation of reservations) {
    // Return reserved quantity to batch
    await db.update(inventoryBatches)
      .set({
        remainingQuantity: sql`${inventoryBatches.remainingQuantity} + ${reservation.quantity}::decimal`,
        updatedAt: new Date()
      })
      .where(eq(inventoryBatches.id, reservation.batchId));

    // Remove reservation
    await db.delete(reservedInventory)
      .where(eq(reservedInventory.id, reservation.id));

  }

}


const SALES_METHOD_LABELS: Record<string, string> = {
  kg: "Kg",
  half_kg: "Half Kg",
  box: "Box",
  half_box: "Half Box",
  bag:"Bag",
  half: "Half Bag",
  crate: "Crate",
  half_crate: "Half Crate",
  dozen: "Dozen",
  half_dozen: "Half Dozen",
  unit: "Unit",
};

function getAllowedSalesMethods(productUnit?: string): string[] {
  switch ((productUnit || "").toLowerCase()) {
    case "kg":
      return ["kg", "half_kg"];
    case "box":
      return ["box", "half_box"];
       case "bag":
      return ["bag", "half_bag"];
    case "crate":
      return ["crate", "half_crate"];
    case "dozen":
      return ["dozen", "half_dozen", "unit"];
    case "piece":
      return ["unit"];
    default:
      return ["unit"];
  }
}

function getStockQuantityFromSalesMethod(
  productUnit: string,
  salesMethod: string,
  saleQuantity: number
): number {
  if (!saleQuantity || saleQuantity <= 0) return 0;

  // Special case: product stored in dozens but sold in units
  if (productUnit === "dozen" && salesMethod === "unit") {
    return saleQuantity / 12;
  }

  const factorMap: Record<string, number> = {
    kg: 1,
    half_kg: 0.5,
    box: 1,
    half_box: 0.5,
    bags:1,
    half_bag:0.5,
    crate: 1,
    half_crate: 0.5,
    dozen: 1,
    half_dozen: 0.5,
    unit: 1,
  };

  const factor = factorMap[salesMethod];
  if (!factor) {
    throw new Error(`Unsupported sales method: ${salesMethod}`);
  }

  return saleQuantity * factor;
}

// Helper function to reduce inventory for sale items
async function reduceInventoryForSale(items: any[]) {
  for (const item of items) {
    const productId = parseInt(item.productId);
    const quantity = parseFloat(item.quantity);

    const product = await storage.getProduct(productId);
    if (!product) {
      throw new Error(`Product with ID ${productId} not found`);
    }

    const currentStock = await storage.getProductStock(productId);
    if (currentStock < quantity) {
      throw new Error(`Insufficient stock for ${product.name}. Available: ${currentStock}, Requested: ${quantity}`);
    }

  }
}

// Helper function to update order items
async function updateOrderItems(orderId: number, items: any[]) {

  // Delete existing items
  await db.delete(orderItems).where(eq(orderItems.orderId, orderId));

  // Insert new items
  for (const item of items) {
    await db.insert(orderItems).values({
      orderId,
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      totalPrice: item.totalPrice,
      batchId: item.batchId || null,
    });
  }
}


function normalizeShopCode(value: string) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
}

async function getDefaultShopId(): Promise<number | null> {
  const existing = await db.select().from(shops).where(eq(shops.isDefault, true)).limit(1);
  if (existing[0]) return existing[0].id;

  const [created] = await db.insert(shops).values({
    name: "Main Shop",
    code: "MAIN",
    location: "Default branch",
    isDefault: true,
    isActive: true,
    notes: "Automatically created default branch for old records.",
  }).returning();
  return created?.id ?? null;
}


async function getSettingValue(key: string, fallback: string): Promise<string> {
  const setting = await storage.getSetting(key);
  return setting?.value ?? fallback;
}

async function getBranchControlState(currentRole?: string | null) {
  await getDefaultShopId();
  const nonDefaultRows = await db.select({ id: shops.id }).from(shops).where(eq(shops.isDefault, false));
  const branchesCreated = nonDefaultRows.length;
  const rawEnabled = await getSettingValue("branch_management_enabled_for_admin", "false");
  const enabledByBackDesk = rawEnabled === "true";
  return {
    branchesCreated,
    enabledByBackDesk,
    enabledForAdmin: isBackDeskRole(currentRole) || (enabledByBackDesk && branchesCreated > 0),
  };
}

async function getAdminUserCreationLimit(): Promise<number> {
  const raw = await getSettingValue("admin_user_creation_limit", "5");
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 5;
  return Math.max(0, Math.floor(parsed));
}

async function getAdminCanCreateAdmins(): Promise<boolean> {
  const raw = await getSettingValue("admin_can_create_admins", "false");
  return raw === "true";
}

async function getAdminAdminCreationLimit(): Promise<number> {
  const raw = await getSettingValue("admin_admin_creation_limit", "0");
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.floor(parsed));
}

async function countAdminAccountsCreatedByAdmin(adminId: number): Promise<number> {
  const result = await db.execute(sql`select count(*)::int as count from users where created_by = ${adminId} and role = 'admin'`);
  return Number((result as any).rows?.[0]?.count ?? 0);
}

async function countUsersCreatedByAdmin(adminId: number): Promise<number> {
  const result = await db.execute(sql`select count(*)::int as count from users where created_by = ${adminId} and role <> 'back_desk'`);
  return Number((result as any).rows?.[0]?.count ?? 0);
}

function parseRequestedShopId(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === "" || raw === "all") return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

async function getActiveShopOrNull(shopId: number | undefined): Promise<number | undefined> {
  if (!shopId) return undefined;
  const [shop] = await db
    .select({ id: shops.id })
    .from(shops)
    .where(and(eq(shops.id, shopId), eq(shops.isActive, true)))
    .limit(1);
  return shop?.id;
}

async function resolveRequestedShopId(req: Request, currentUser: any): Promise<number | undefined> {
  const raw = (req.query.shopId ?? req.body?.shopId) as string | number | undefined;
  if (isAdminLikeRole(currentUser.role)) {
    const control = await getBranchControlState(currentUser.role);
    if (!control.enabledForAdmin) return undefined;
    return await getActiveShopOrNull(parseRequestedShopId(raw));
  }
  return await getActiveShopOrNull(currentUser.shopId ?? undefined);
}

async function attachUserShopId(currentUser: any, requestedShopId?: number | null): Promise<number | null> {
  if (isAdminLikeRole(currentUser.role)) return requestedShopId ?? null;
  return (await getActiveShopOrNull(currentUser.shopId ?? undefined)) ?? await getDefaultShopId();
}

async function resolveWriteShopId(req: Request, currentUser: any): Promise<number | null> {
  const raw = (req.body?.shopId ?? req.query.shopId) as string | number | undefined;
  if (isAdminLikeRole(currentUser.role)) {
    const control = await getBranchControlState(currentUser.role);
    if (!control.enabledForAdmin) return await getDefaultShopId();
  }
  return attachUserShopId(currentUser, await getActiveShopOrNull(parseRequestedShopId(raw)));
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  const isProduction = process.env.NODE_ENV === "production";

  // Ensure default customers exist before starting the server
  await storage.ensureDefaultCustomersExist();

  // Validate required environment variables
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL environment variable is required");
  }

  if (isProduction) {
    if (!process.env.SESSION_SECRET) {
      throw new Error("SESSION_SECRET environment variable is required in production");
    }
  }

  // Session secret with fallback only for development
  const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
  if (!isProduction && !process.env.SESSION_SECRET) {
    console.warn("SESSION_SECRET is not set. Using an in-memory development secret; set SESSION_SECRET to keep sessions across restarts.");
  }

  // Validate and parse sameSite policy
  const validSameSiteValues = ["lax", "strict", "none"] as const;
  const rawSameSite = process.env.SESSION_SAMESITE || "lax";
  if (!validSameSiteValues.includes(rawSameSite as typeof validSameSiteValues[number])) {
    console.warn(`Invalid SESSION_SAMESITE value "${rawSameSite}", using "lax" as default`);
  }
  const sameSitePolicy: "lax" | "strict" | "none" = validSameSiteValues.includes(rawSameSite as typeof validSameSiteValues[number]) 
    ? (rawSameSite as "lax" | "strict" | "none") 
    : "lax";

  // PostgreSQL session store with dedicated pg.Pool (compatible with connect-pg-simple)
  const PgStore = pgSession(session);
  
  // Create a dedicated node-pg pool for session storage (separate from Neon serverless)
  const sessionPool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
  });

  // Handle pool errors gracefully
  sessionPool.on("error", (err) => {
    console.error("Session store pool error:", err);
  });

  const trustProxy = process.env.TRUST_PROXY === "true" || isProduction;
  const cookieSecure = process.env.COOKIE_SECURE === "true";
  const resolvedSameSitePolicy: "lax" | "strict" | "none" = cookieSecure ? "none" : sameSitePolicy === "none" ? "lax" : sameSitePolicy;

  if (trustProxy) {
    app.set("trust proxy", 1);
  }

  // Session middleware with PostgreSQL store.
  // COOKIE_SECURE controls HTTPS-only cookies so local server checks on http://127.0.0.1:5000 can still persist sessions.
  app.use(
    session({
      name: "jallows.sid",
      store: new PgStore({
        pool: sessionPool,
        tableName: "session",
        createTableIfMissing: true,
      }),
      secret: sessionSecret,
      resave: false,
      saveUninitialized: false,
      proxy: trustProxy,
      cookie: {
        secure: cookieSecure,
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000,
        sameSite: resolvedSameSitePolicy,
      },
    })
  );

  async function saveSession(req: Request): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      req.session.save((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  async function invalidateOtherSessionsForUser(userId: number, currentSessionId: string): Promise<void> {
    try {
      await sessionPool.query(
        `DELETE FROM "session"
         WHERE sid <> $1
           AND (
             (sess->>'userId')::int = $2
             OR (sess->'user'->>'id')::int = $2
           )`,
        [currentSessionId, userId],
      );
    } catch (error) {
      console.error("Failed to invalidate old user sessions:", error);
    }
  }

  async function activateSingleDeviceSession(req: Request, user: any, actionLabel = "logged in") {
    await new Promise<void>((resolve, reject) => {
      req.session.regenerate((err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    req.session.userId = user.id;
    req.session.user = sanitizeUser(user);
    await saveSession(req);
    await invalidateOtherSessionsForUser(user.id, req.sessionID);
    await storage.updateUser(user.id, { lastLogin: new Date() } as any);
    await logActivity(user.id, actionLabel, "auth", undefined, "Single-device session activated", req.ip);
  }

  // Auth Routes
  app.post("/api/auth/login", async (req, res) => {
    try {
      const result = loginSchema.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({ message: "Invalid credentials" });
      }

      const { email, password } = result.data;
      const user = await storage.getUserByEmail(email);

      if (!user) {
        return res.status(401).json({ message: "Invalid email or password" });
      }

      const passwordMatch = await bcrypt.compare(password, user.password);
      if (!passwordMatch) {
        return res.status(401).json({ message: "Invalid email or password" });
      }

      if (!user.isActive) {
        return res.status(403).json({ message: "Account is disabled" });
      }

      // Check if 2FA is enabled
      if (user.twoFactorEnabled && user.twoFactorSecret) {
        // Set pending 2FA session
        req.session.pendingTwoFactor = {
          userId: user.id,
          email: user.email,
        };
        return res.json({ 
          requiresTwoFactor: true,
          message: "Two-factor authentication required" 
        });
      }

      await activateSingleDeviceSession(req, user, "logged in");

      res.json({
        ...sanitizeUser(user),
        sessionPolicy: "single_device",
        message: "Login successful. Any previous session for this account has been signed out.",
      });
    } catch (error) {
      console.error("Login error:", error);
      res.status(500).json({ message: "Login failed" });
    }
  });

  // Verify 2FA code during login
  app.post("/api/auth/verify-2fa", async (req, res) => {
    try {
      const { code } = req.body;

      if (!req.session.pendingTwoFactor) {
        return res.status(400).json({ message: "No pending two-factor authentication" });
      }

      const user = await storage.getUser(req.session.pendingTwoFactor.userId);
      if (!user || !user.twoFactorSecret) {
        return res.status(400).json({ message: "Invalid session" });
      }

      // Check if it's a TOTP code
      let isValid = authenticator.check(code, user.twoFactorSecret);

      // Check backup codes if TOTP failed
      if (!isValid && user.twoFactorBackupCodes) {
        const backupCodes = user.twoFactorBackupCodes;
        const codeIndex = backupCodes.indexOf(code);
        if (codeIndex !== -1) {
          isValid = true;
          // Remove used backup code
          const updatedCodes = backupCodes.filter((_, i) => i !== codeIndex);
          await storage.updateUser(user.id, { twoFactorBackupCodes: updatedCodes } as any);
        }
      }

      if (!isValid) {
        return res.status(401).json({ message: "Invalid verification code" });
      }

      // Clear pending 2FA and activate a single-device session.
      delete req.session.pendingTwoFactor;
      await activateSingleDeviceSession(req, user, "logged in with 2FA");

      res.json({
        ...sanitizeUser(user),
        sessionPolicy: "single_device",
        message: "Login successful. Any previous session for this account has been signed out.",
      });
    } catch (error) {
      console.error("2FA verify error:", error);
      res.status(500).json({ message: "Verification failed" });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    const userId = req.session.userId;
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({ message: "Logout failed" });
      }
      if (userId) {
        logActivity(userId, "logged out", "auth", undefined, undefined, req.ip);
      }
      res.json({ message: "Logged out" });
    });
  });

  app.get("/api/auth/me", requireAuth, async (req, res) => {
    try {
      const user = await storage.getUser(req.session.userId!);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      res.json(sanitizeUser(user));
    } catch (error) {
      res.status(500).json({ message: "Failed to get user" });
    }
  });

  app.patch("/api/auth/profile", requireAuth, async (req, res) => {
    try {
      const { firstName, lastName, email, phone } = req.body;
      const user = await storage.updateUser(req.session.userId!, {
        firstName,
        lastName,
        email,
        phone,
      });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      res.json(sanitizeUser(user));
    } catch (error) {
      res.status(500).json({ message: "Failed to update profile" });
    }
  });

  app.patch("/api/auth/password", requireAuth, async (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body;
      const user = await storage.getUser(req.session.userId!);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const passwordMatch = await bcrypt.compare(currentPassword, user.password);
      if (!passwordMatch) {
        return res.status(400).json({ message: "Current password is incorrect" });
      }

      await storage.updateUser(user.id, { password: newPassword });
      res.json({ message: "Password updated" });
    } catch (error) {
      res.status(500).json({ message: "Failed to update password" });
    }
  });

  // Two-Factor Authentication Setup
  app.post("/api/auth/2fa/setup", requireAuth, async (req, res) => {
    try {
      const user = await storage.getUser(req.session.userId!);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      if (user.twoFactorEnabled) {
        return res.status(400).json({ message: "Two-factor authentication is already enabled" });
      }

      // Generate secret
      const secret = authenticator.generateSecret();

      // Generate QR code URI
      const otpauth = authenticator.keyuri(user.email, "Jallow's Fruits", secret);

      // Generate QR code as data URL
      const qrCodeUrl = await QRCode.toDataURL(otpauth);

      // Generate backup codes
      const backupCodes = Array.from({ length: 8 }, () => 
        crypto.randomBytes(4).toString("hex").toUpperCase()
      );

      // Temporarily store the secret (not enabled yet)
      await storage.updateUser(user.id, { 
        twoFactorSecret: secret,
        twoFactorBackupCodes: backupCodes,
      } as any);

      res.json({
        secret,
        qrCodeUrl,
        backupCodes,
      });
    } catch (error) {
      console.error("2FA setup error:", error);
      res.status(500).json({ message: "Failed to setup two-factor authentication" });
    }
  });

  // Verify and enable 2FA
  app.post("/api/auth/2fa/verify", requireAuth, async (req, res) => {
    try {
      const { code } = req.body;
      const user = await storage.getUser(req.session.userId!);

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      if (!user.twoFactorSecret) {
        return res.status(400).json({ message: "Two-factor authentication setup not started" });
      }

      if (user.twoFactorEnabled) {
        return res.status(400).json({ message: "Two-factor authentication is already enabled" });
      }

      // Verify the code
      const isValid = authenticator.check(code, user.twoFactorSecret);
      if (!isValid) {
        return res.status(400).json({ message: "Invalid verification code" });
      }

      // Enable 2FA
      await storage.updateUser(user.id, { twoFactorEnabled: true } as any);
      await logActivity(user.id, "enabled two-factor authentication", "auth", undefined, undefined, req.ip);

      res.json({ message: "Two-factor authentication enabled successfully" });
    } catch (error) {
      console.error("2FA verify error:", error);
      res.status(500).json({ message: "Failed to verify code" });
    }
  });

  // Disable 2FA
  app.post("/api/auth/2fa/disable", requireAuth, async (req, res) => {
    try {
      const { password, code } = req.body;
      const user = await storage.getUser(req.session.userId!);

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      if (!user.twoFactorEnabled) {
        return res.status(400).json({ message: "Two-factor authentication is not enabled" });
      }

      // Verify password
      const passwordMatch = await bcrypt.compare(password, user.password);
      if (!passwordMatch) {
        return res.status(400).json({ message: "Password is incorrect" });
      }

      // Verify 2FA code
      if (user.twoFactorSecret) {
        const isValid = authenticator.check(code, user.twoFactorSecret);
        if (!isValid) {
          return res.status(400).json({ message: "Invalid verification code" });
        }
      }

      // Disable 2FA
      await storage.updateUser(user.id, { 
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorBackupCodes: null,
      } as any);
      await logActivity(user.id, "disabled two-factor authentication", "auth", undefined, undefined, req.ip);

      res.json({ message: "Two-factor authentication disabled successfully" });
    } catch (error) {
      console.error("2FA disable error:", error);
      res.status(500).json({ message: "Failed to disable two-factor authentication" });
    }
  });

  // Get 2FA status
  app.get("/api/auth/2fa/status", requireAuth, async (req, res) => {
    try {
      const user = await storage.getUser(req.session.userId!);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      res.json({
        enabled: user.twoFactorEnabled,
        hasBackupCodes: Boolean(user.twoFactorBackupCodes && user.twoFactorBackupCodes.length > 0),
        backupCodesRemaining: user.twoFactorBackupCodes?.length || 0,
      });
    } catch (error) {
      res.status(500).json({ message: "Failed to get 2FA status" });
    }
  });

  // Regenerate backup codes
  app.post("/api/auth/2fa/backup-codes", requireAuth, async (req, res) => {
    try {
      const { password } = req.body;
      const user = await storage.getUser(req.session.userId!);

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      if (!user.twoFactorEnabled) {
        return res.status(400).json({ message: "Two-factor authentication is not enabled" });
      }

      // Verify password
      const passwordMatch = await bcrypt.compare(password, user.password);
      if (!passwordMatch) {
        return res.status(400).json({ message: "Password is incorrect" });
      }

      // Generate new backup codes
      const backupCodes = Array.from({ length: 8 }, () => 
        crypto.randomBytes(4).toString("hex").toUpperCase()
      );

      await storage.updateUser(user.id, { twoFactorBackupCodes: backupCodes } as any);
      await logActivity(user.id, "regenerated 2FA backup codes", "auth", undefined, undefined, req.ip);

      res.json({ backupCodes });
    } catch (error) {
      console.error("Backup codes error:", error);
      res.status(500).json({ message: "Failed to regenerate backup codes" });
    }
  });

  // Dashboard
  app.get("/api/dashboard/stats", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const stats = await storage.getDashboardStats({ shopId: shopScope });
      res.json(stats);
    } catch (error) {
      console.error("Dashboard stats error:", error);
      res.status(500).json({ message: "Failed to get dashboard stats" });
    }
  });


  // Shops / Branches - Back Desk owns branch setup. Admin only sees it after Back Desk enables it and creates branches.
  app.get("/api/shops", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const control = await getBranchControlState(currentUser?.role);
      const rows = await db.select().from(shops).orderBy(desc(shops.isDefault), shops.name);
      if (!isBackDeskRole(currentUser?.role) && !control.enabledForAdmin) {
        return res.json(rows.filter((shop) => shop.isDefault));
      }
      res.json(rows);
    } catch (error) {
      console.error("Shops list error:", error);
      res.status(500).json({ message: "Failed to load shops/branches" });
    }
  });

  app.get("/api/shops/access-control", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const control = await getBranchControlState(currentUser?.role);
      const adminLimit = await getAdminUserCreationLimit();
      const adminCreatedUsers = currentUser ? await countUsersCreatedByAdmin(currentUser.id) : 0;
      res.json({
        ...control,
        isBackDesk: isBackDeskRole(currentUser?.role),
        adminUserCreationLimit: adminLimit,
        adminCreatedUsers,
        adminRemainingUserSlots: isBackDeskRole(currentUser?.role) ? null : Math.max(0, adminLimit - adminCreatedUsers),
      });
    } catch (error) {
      console.error("Branch access control error:", error);
      res.status(500).json({ message: "Failed to load branch access control" });
    }
  });

  app.post("/api/shops", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      if (!currentUser || !isBackDeskRole(currentUser.role)) {
        return res.status(403).json({ message: "Access denied. This account cannot create shops/branches." });
      }

      const name = String(req.body.name || "").trim();
      if (!name) return res.status(400).json({ message: "Branch name is required" });

      const code = normalizeShopCode(req.body.code || name);
      if (!code) return res.status(400).json({ message: "Branch code is required" });

      const openingFloat = Number(req.body.openingFloat || 0);
      if (!Number.isFinite(openingFloat) || openingFloat < 0) {
        return res.status(400).json({ message: "Opening float must be a valid positive amount" });
      }

      const [shop] = await db.insert(shops).values({
        name,
        code,
        location: String(req.body.location || "").trim() || null,
        phone: String(req.body.phone || "").trim() || null,
        managerName: String(req.body.managerName || "").trim() || null,
        openingFloat: String(openingFloat),
        isDefault: false,
        isActive: req.body.isActive !== false,
        notes: String(req.body.notes || "").trim() || null,
        createdBy: req.session.userId!,
      }).returning();

      await logActivity(req.session.userId!, "created branch", "shop", shop.id, `${shop.name} (${shop.code})`, req.ip);
      res.status(201).json(shop);
    } catch (error: any) {
      console.error("Create shop error:", error);
      if (error?.code === "23505") return res.status(400).json({ message: "Branch code already exists" });
      res.status(500).json({ message: "Failed to create branch" });
    }
  });

  app.patch("/api/shops/:id", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      if (!currentUser || !isBackDeskRole(currentUser.role)) {
        return res.status(403).json({ message: "Access denied. This account cannot update shops/branches." });
      }

      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ message: "Invalid branch id" });

      const existing = await db.select().from(shops).where(eq(shops.id, id)).limit(1);
      if (!existing[0]) return res.status(404).json({ message: "Branch not found" });

      const updateData: any = { updatedAt: new Date() };
      if (req.body.name !== undefined) {
        const name = String(req.body.name || "").trim();
        if (!name) return res.status(400).json({ message: "Branch name is required" });
        updateData.name = name;
      }
      for (const field of ["location", "phone", "managerName", "notes"]) {
        if (req.body[field] !== undefined) updateData[field] = String(req.body[field] || "").trim() || null;
      }
      if (req.body.code !== undefined) {
        const code = normalizeShopCode(req.body.code);
        if (!code) return res.status(400).json({ message: "Branch code is required" });
        updateData.code = code;
      }
      if (req.body.openingFloat !== undefined) {
        const openingFloat = Number(req.body.openingFloat || 0);
        if (!Number.isFinite(openingFloat) || openingFloat < 0) {
          return res.status(400).json({ message: "Opening float must be a valid positive amount" });
        }
        updateData.openingFloat = String(openingFloat);
      }
      if (req.body.isActive !== undefined) {
        if (existing[0].isDefault && req.body.isActive === false) {
          return res.status(400).json({ message: "The default branch cannot be deactivated" });
        }
        updateData.isActive = !!req.body.isActive;
      }

      const [shop] = await db.update(shops).set(updateData).where(eq(shops.id, id)).returning();
      if (!shop) return res.status(404).json({ message: "Branch not found" });
      await logActivity(req.session.userId!, "updated branch", "shop", shop.id, shop.name, req.ip);
      res.json(shop);
    } catch (error: any) {
      console.error("Update shop error:", error);
      if (error?.code === "23505") return res.status(400).json({ message: "Branch code already exists" });
      res.status(500).json({ message: "Failed to update branch" });
    }
  });

  app.get("/api/shops/performance", requireAdmin, async (req, res) => {
    try {
      await getDefaultShopId();
      const from = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const to = req.query.to ? new Date(String(req.query.to)) : new Date();
      from.setHours(0, 0, 0, 0);
      to.setHours(23, 59, 59, 999);

      const result: any = await db.execute(sql`
        WITH sale_rollup AS (
          SELECT COALESCE(s.shop_id, u.shop_id) AS shop_id,
                 COUNT(s.id)::int AS sales_count,
                 COALESCE(SUM(s.total::decimal), 0) AS revenue,
                 COALESCE(SUM(s.amount_paid::decimal), 0) AS collected,
                 COALESCE(SUM(s.balance::decimal), 0) AS outstanding
          FROM sales s
          LEFT JOIN users u ON u.id = s.created_by
          WHERE s.created_at BETWEEN ${from} AND ${to}
          GROUP BY COALESCE(s.shop_id, u.shop_id)
        ), expense_rollup AS (
          SELECT COALESCE(e.shop_id, u.shop_id) AS shop_id,
                 COUNT(e.id)::int AS expense_count,
                 COALESCE(SUM(e.amount::decimal), 0) AS expenses
          FROM expenses e
          LEFT JOIN users u ON u.id = e.created_by
          WHERE e.created_at BETWEEN ${from} AND ${to}
          GROUP BY COALESCE(e.shop_id, u.shop_id)
        ), order_rollup AS (
          SELECT COALESCE(o.shop_id, u.shop_id) AS shop_id,
                 COUNT(o.id)::int AS order_count,
                 COALESCE(SUM(o.total_amount::decimal), 0) AS order_value
          FROM orders o
          LEFT JOIN users u ON u.id = o.created_by
          WHERE o.created_at BETWEEN ${from} AND ${to}
          GROUP BY COALESCE(o.shop_id, u.shop_id)
        ), user_rollup AS (
          SELECT shop_id, COUNT(id)::int AS user_count
          FROM users
          WHERE is_active = true
          GROUP BY shop_id
        ), product_rollup AS (
          SELECT shop_id, COUNT(id)::int AS product_count
          FROM products
          GROUP BY shop_id
        ), customer_rollup AS (
          SELECT shop_id, COUNT(id)::int AS customer_count
          FROM customers
          GROUP BY shop_id
        ), supplier_rollup AS (
          SELECT shop_id, COUNT(id)::int AS supplier_count
          FROM suppliers
          GROUP BY shop_id
        ), notification_rollup AS (
          SELECT shop_id, COUNT(id)::int AS notification_count
          FROM notifications
          WHERE created_at BETWEEN ${from} AND ${to}
          GROUP BY shop_id
        ), inventory_rollup AS (
          SELECT COALESCE(ib.shop_id, p.shop_id) AS shop_id,
                 COALESCE(SUM(ib.remaining_quantity::decimal * ib.cost_price::decimal), 0) AS inventory_value
          FROM inventory_batches ib
          LEFT JOIN products p ON p.id = ib.product_id
          GROUP BY COALESCE(ib.shop_id, p.shop_id)
        )
        SELECT sh.id, sh.name, sh.code, sh.location, sh.phone, sh.manager_name AS "managerName", sh.opening_float AS "openingFloat", sh.is_default AS "isDefault", sh.is_active AS "isActive", sh.notes, sh.created_at AS "createdAt", sh.updated_at AS "updatedAt",
               COALESCE(sr.sales_count, 0) AS "salesCount",
               COALESCE(sr.revenue, 0) AS revenue,
               COALESCE(sr.collected, 0) AS collected,
               COALESCE(sr.outstanding, 0) AS outstanding,
               COALESCE(er.expense_count, 0) AS "expenseCount",
               COALESCE(er.expenses, 0) AS expenses,
               COALESCE(orx.order_count, 0) AS "orderCount",
               COALESCE(orx.order_value, 0) AS "orderValue",
               COALESCE(ur.user_count, 0) AS "userCount",
               COALESCE(pr.product_count, 0) AS "productCount",
               COALESCE(cr.customer_count, 0) AS "customerCount",
               COALESCE(supr.supplier_count, 0) AS "supplierCount",
               COALESCE(nr.notification_count, 0) AS "notificationCount",
               COALESCE(ir.inventory_value, 0) AS "inventoryValue",
               COALESCE(sr.revenue, 0) - COALESCE(er.expenses, 0) AS profit
        FROM shops sh
        LEFT JOIN sale_rollup sr ON sr.shop_id = sh.id
        LEFT JOIN expense_rollup er ON er.shop_id = sh.id
        LEFT JOIN order_rollup orx ON orx.shop_id = sh.id
        LEFT JOIN user_rollup ur ON ur.shop_id = sh.id
        LEFT JOIN product_rollup pr ON pr.shop_id = sh.id
        LEFT JOIN customer_rollup cr ON cr.shop_id = sh.id
        LEFT JOIN supplier_rollup supr ON supr.shop_id = sh.id
        LEFT JOIN notification_rollup nr ON nr.shop_id = sh.id
        LEFT JOIN inventory_rollup ir ON ir.shop_id = sh.id
        ORDER BY profit DESC, sh.name ASC
      `);
      res.json({ from, to, branches: result.rows || result });
    } catch (error) {
      console.error("Branch performance error:", error);
      res.status(500).json({ message: "Failed to load branch performance" });
    }
  });

  // Server-side page permission protection for API modules.
  // UI hiding is not enough: employees must also be blocked if they call the API directly.
  app.use("/api/products", requireAuth, requireApiPageAccess("/products"));
  app.use("/api/inventory", requireAuth, requireApiPageAccess("/inventory"));
  app.use("/api/stock-movements", requireAuth, requireApiPageAccess("/warehouse"));
  app.use("/api/suppliers", requireAuth, requireApiPageAccess("/suppliers"));
  app.use("/api/customers", requireAuth, requireApiPageAccess("/customers"));
  app.use("/api/orders", requireAuth, requireApiPageAccess("/orders"));
  app.use("/api/sales", requireAuth, requireApiPageAccess("/sales"));
  app.use("/api/payments", requireAuth, requireApiPageAccess("/payments"));
  app.use("/api/expenses", requireAuth, requireApiPageAccess("/expenses"));
  app.use("/api/settlements", requireAuth, requireApiPageAccess("/settlements"));
  app.use("/api/reports", requireAuth, requireApiPageAccess("/reports"));
  app.use("/api/creditors", requireAuth, requireApiPageAccess("/creditors"));
  app.use("/api/debtors", requireAuth, requireApiPageAccess("/debtors"));
  app.use("/api/supplier-payments", requireAuth, requireApiPageAccess("/creditors"));
  app.use("/api/customer-payments", requireAuth, requireApiPageAccess("/debtors"));
  app.use("/api/manual-debt-payments", requireAuth, requireApiPageAccess("/debtors"));

  // Products
  app.get("/api/products", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const products = await storage.getAllProducts(shopScope);
      res.json(products);
    } catch (error) {
      res.status(500).json({ message: "Failed to get products" });
    }
  });

  app.get("/api/products/:id", requireAuth, async (req, res) => {
    try {
      const product = await storage.getProduct(parseInt(req.params.id));
      if (!product) {
        return res.status(404).json({ message: "Product not found" });
      }
      res.json(product);
    } catch (error) {
      res.status(500).json({ message: "Failed to get product" });
    }
  });

  app.post("/api/products", requireAuth, async (req, res) => {
    try {
      if (!(await requireActionPermission(req, res, "products.edit"))) return;
      const result = insertProductSchema.safeParse({
        ...req.body,
        createdBy: req.session.userId,
      });
      if (!result.success) {
        return res.status(400).json({ message: "Invalid product data", errors: result.error.errors });
      }
      const currentUser = await storage.getUser(req.session.userId!);
      const product = await storage.createProduct({ ...result.data, shopId: await resolveWriteShopId(req, currentUser) } as any);
      await logActivity(req.session.userId, "created", "product", product.id, product.name, req.ip);
      
      // Create notification for new product
      await createNotification(
        "system",
        "New Product Added",
        `New product added: ${product.name} (${product.sku})`,
        undefined,
        (product as any).shopId ?? null,
        { entity: "product", id: product.id }
      );
      
      res.status(201).json(product);
    } catch (error: any) {
      if (error.code === "23505") {
        return res.status(400).json({ message: "SKU already exists" });
      }
      res.status(500).json({ message: "Failed to create product" });
    }
  });

  app.patch("/api/products/:id", requireAuth, async (req, res) => {
    try {
      if (!(await requireActionPermission(req, res, "products.edit"))) return;
      const product = await storage.updateProduct(parseInt(req.params.id), req.body);
      if (!product) {
        return res.status(404).json({ message: "Product not found" });
      }
      await logActivity(req.session.userId, "updated", "product", product.id, product.name, req.ip);
      res.json(product);
    } catch (error) {
      res.status(500).json({ message: "Failed to update product" });
    }
  });

  app.delete("/api/products/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteProduct(parseInt(req.params.id));
      await logActivity(req.session.userId, "deleted", "product", parseInt(req.params.id), undefined, req.ip);
      res.json({ message: "Product deleted" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete product" });
    }
  });

  app.get("/api/products/:id/sales-methods", requireAuth, async (req, res) => {
  try {
    const productId = parseInt(req.params.id);
    const methods = await storage.getProductSalesMethods(productId);
    res.json(methods);
  } catch (error) {
    console.error("Get product sales methods error:", error);
    res.status(500).json({ message: "Failed to fetch product sales methods" });
  }
});

app.put("/api/products/:id/sales-methods", requireAuth, async (req, res) => {
  try {
    if (!(await requireActionPermission(req, res, "products.edit"))) return;
    const productId = parseInt(req.params.id);
    const { methods } = req.body;

    const product = await storage.getProduct(productId);
    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    if (!Array.isArray(methods) || methods.length === 0) {
      return res.status(400).json({ message: "At least one pricing method is required" });
    }

    const normalizedMethods = methods.map((method: any) => {
      if (!method.methodName || !String(method.methodName).trim()) {
        throw new Error("Method name is required");
      }

      const resolvedFactor = resolveMethodFactorFromProduct(product, method.methodName, method.factor);
      if (!resolvedFactor || isNaN(resolvedFactor) || resolvedFactor <= 0) {
        throw new Error(`Invalid factor for ${method.methodName}`);
      }

      return {
        ...method,
        methodName: String(method.methodName).trim(),
        factor: resolvedFactor.toFixed(4).replace(/\.?0+$/, ''),
      };
    });

    const saved = await storage.replaceProductSalesMethods(productId, normalizedMethods);

    await logActivity(
      req.session.userId,
      "updated",
      "product_sales_methods",
      productId,
      `Updated pricing methods for ${product.name}`,
      req.ip
    );

    res.json(saved);
  } catch (error) {
    console.error("Update product sales methods error:", error);
    const message = error instanceof Error ? error.message : "Failed to update product sales methods";
    res.status(500).json({ message });
  }
});

  // Inventory Batches
  app.get("/api/inventory/batches", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const batches = await storage.getAllBatches(shopScope);
      res.json(batches);
    } catch (error) {
      res.status(500).json({ message: "Failed to get inventory" });
    }
  });

  app.post("/api/inventory/batches", requireAuth, async (req, res) => {
  try {
    if (!(await requireActionPermission(req, res, "stock.create_movement"))) return;
    const productId = parseInt(req.body.productId);
    const supplierId = req.body.supplierId ? parseInt(req.body.supplierId) : null;

    const quantity = parseFloat(req.body.quantity || "0");
    const remainingQuantity = parseFloat(req.body.remainingQuantity || req.body.quantity || "0");
    const costPrice = parseFloat(req.body.costPrice || "0");

    const totalCost =
      req.body.totalCost !== undefined && req.body.totalCost !== null && req.body.totalCost !== ""
        ? parseFloat(req.body.totalCost)
        : quantity * costPrice;

    const amountPaid =
      req.body.amountPaid !== undefined && req.body.amountPaid !== null && req.body.amountPaid !== ""
        ? parseFloat(req.body.amountPaid)
        : 0;

    if (!productId || isNaN(productId)) {
      return res.status(400).json({ message: "Valid product is required" });
    }

    if (!quantity || isNaN(quantity) || quantity <= 0) {
      return res.status(400).json({ message: "Quantity must be greater than 0" });
    }

    if (isNaN(costPrice) || costPrice < 0) {
      return res.status(400).json({ message: "Cost price must be a valid number" });
    }

    if (isNaN(totalCost) || totalCost < 0) {
      return res.status(400).json({ message: "Total cost must be a valid number" });
    }

    if (isNaN(amountPaid) || amountPaid < 0) {
      return res.status(400).json({ message: "Amount paid must be a valid number" });
    }

    if (amountPaid > totalCost) {
      return res.status(400).json({ message: "Amount paid cannot exceed total cost" });
    }

    const remainingBalance = Math.max(0, totalCost - amountPaid);

    const paymentStatus =
      remainingBalance <= 0
        ? "paid"
        : amountPaid > 0
        ? "partial"
        : "credit";

    const batchData = {
      productId,
      supplierId,
      batchNumber: req.body.batchNumber,
      quantity: quantity.toString(),
      remainingQuantity: remainingQuantity.toString(),
      costPrice: costPrice.toString(),
      totalCost: totalCost.toString(),
      amountPaid: amountPaid.toString(),
      remainingBalance: remainingBalance.toString(),
      paymentStatus,
      expiryDate: req.body.expiryDate ? new Date(req.body.expiryDate) : undefined,
      notes: req.body.notes || undefined,
      createdBy: req.session.userId,
      shopId: await resolveWriteShopId(req, await storage.getUser(req.session.userId!)),
    } as any;

    const batch = await storage.createBatch(batchData);

    await logActivity(
      req.session.userId,
      "added stock",
      "inventory",
      batch.id,
      `Batch ${batch.batchNumber}`,
      req.ip
    );

    const product = await storage.getProduct(batch.productId);

    await createNotification(
      "inventory",
      "New Stock Added",
      `New stock batch added for ${product?.name || "Product"}: ${batch.quantity} ${product?.unit || "units"}`,
      undefined,
      (batch as any).shopId ?? null,
      { entity: "inventory_batch", id: batch.id, productId: batch.productId }
    );

    res.status(201).json(batch);
  } catch (error) {
    console.error("Create batch error:", error);
    res.status(500).json({ message: "Failed to add inventory" });
  }
});

app.patch("/api/inventory/batches/:id", requireAuth, async (req, res) => {
  try {
    if (!(await requireActionPermission(req, res, "stock.adjust"))) return;
    const batchId = parseInt(req.params.id);

    const batch = await storage.getBatch(batchId);
    if (!batch) {
      return res.status(404).json({ message: "Batch not found" });
    }

    const totalCost = parseFloat(req.body.totalCost || batch.totalCost || "0");
    const amountPaid = parseFloat(req.body.amountPaid || batch.amountPaid || "0");

    if (amountPaid > totalCost) {
      return res.status(400).json({
        message: "Amount paid cannot exceed total cost"
      });
    }

    const remainingBalance = totalCost - amountPaid;

    const paymentStatus =
      remainingBalance <= 0
        ? "paid"
        : amountPaid > 0
        ? "partial"
        : "credit";

    const updatedBatch = await storage.updateBatch(batchId, {
      supplierId: req.body.supplierId || batch.supplierId,
      costPrice: req.body.costPrice || batch.costPrice,
      totalCost: totalCost.toString(),
      amountPaid: amountPaid.toString(),
      remainingBalance: remainingBalance.toString(),
      paymentStatus,
      notes: req.body.notes || batch.notes,
    });

    await logActivity(
      req.session.userId,
      "updated",
      "inventory_batch",
      batchId,
      `Updated batch ${batch.batchNumber}`,
      req.ip
    );

    res.json(updatedBatch);

  } catch (error) {
    console.error("Update batch error:", error);
    res.status(500).json({ message: "Failed to update batch" });
  }
});

  // Suppliers
  app.get("/api/suppliers", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const suppliers = await storage.getAllSuppliers(shopScope);
      res.json(suppliers);
    } catch (error) {
      res.status(500).json({ message: "Failed to get suppliers" });
    }
  });

  app.post("/api/suppliers", requireAdmin, async (req, res) => {
    try {
      const result = insertSupplierSchema.safeParse({
        ...req.body,
        createdBy: req.session.userId,
      });
      if (!result.success) {
        return res.status(400).json({ message: "Invalid supplier data" });
      }
      const currentUser = await storage.getUser(req.session.userId!);
      const supplier = await storage.createSupplier({ ...result.data, shopId: await resolveWriteShopId(req, currentUser) } as any);
      await logActivity(req.session.userId, "created", "supplier", supplier.id, supplier.name, req.ip);
      res.status(201).json(supplier);
    } catch (error) {
      res.status(500).json({ message: "Failed to create supplier" });
    }
  });

  app.patch("/api/suppliers/:id", requireAdmin, async (req, res) => {
    try {
      const supplierId = parseInt(req.params.id, 10);
      const existing = await storage.getSupplier(supplierId);
      if (!existing) {
        return res.status(404).json({ message: "Supplier not found" });
      }
      const currentUser = await storage.getUser(req.session.userId!);
      const writeShopId = await resolveWriteShopId(req, currentUser);
      if (existing.shopId && writeShopId && existing.shopId !== writeShopId && !isBackDeskRole(currentUser?.role)) {
        return res.status(403).json({ message: "You cannot update a supplier from another shop" });
      }

      const result = insertSupplierSchema.partial().safeParse({ ...req.body, shopId: existing.shopId || writeShopId });
      if (!result.success) {
        return res.status(400).json({ message: "Invalid supplier data" });
      }

      const supplier = await storage.updateSupplier(supplierId, result.data as any);
      if (!supplier) {
        return res.status(404).json({ message: "Supplier not found" });
      }
      await logActivity(req.session.userId, "updated", "supplier", supplier.id, supplier.name, req.ip);
      res.json(supplier);
    } catch (error) {
      console.error("Supplier update error:", error);
      res.status(500).json({ message: "Failed to update supplier" });
    }
  });

  app.delete("/api/suppliers/:id", requireAdmin, async (req, res) => {
    try {
      const supplierId = parseInt(req.params.id, 10);
      const supplier = await storage.getSupplier(supplierId);
      if (!supplier) {
        return res.status(404).json({ message: "Supplier not found" });
      }
      if (Number(supplier.currentBalance || 0) > 0) {
        return res.status(409).json({ message: "Supplier has an outstanding balance. Clear creditor balance before deleting." });
      }
      await storage.deleteSupplier(supplierId);
      await logActivity(req.session.userId, "deleted", "supplier", supplierId, supplier.name, req.ip);
      res.json({ message: "Supplier deleted" });
    } catch (error) {
      console.error("Supplier delete error:", error);
      res.status(500).json({ message: "Failed to delete supplier" });
    }
  });

  // Supplier Products
  app.get("/api/suppliers/:id/products", requireAuth, async (req, res) => {
    try {
      const products = await storage.getSupplierProducts(parseInt(req.params.id));
      res.json(products);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch supplier products" });
    }
  });

  app.put("/api/suppliers/:id/products", requireAdmin, async (req, res) => {
    try {
      const productIds = Array.isArray(req.body.productIds)
        ? req.body.productIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isInteger(id) && id > 0)
        : [];
      await storage.setSupplierProducts(parseInt(req.params.id), Array.from(new Set(productIds)));
      await logActivity(req.session.userId, "updated supplier products", "supplier", parseInt(req.params.id), `${productIds.length} products`, req.ip);
      res.json({ message: "Supplier products updated" });
    } catch (error) {
      res.status(500).json({ message: "Failed to update supplier products" });
    }
  });

  // Customers
  app.get("/api/customers", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const customers = await storage.getAllCustomers(shopScope);
      res.json(customers);
    } catch (error) {
      res.status(500).json({ message: "Failed to get customers" });
    }
  });

  app.get("/api/customers/:id", requireAuth, async (req, res) => {
    try {
      const customer = await storage.getCustomer(parseInt(req.params.id));
      if (!customer) {
        return res.status(404).json({ message: "Customer not found" });
      }
      res.json(customer);
    } catch (error) {
      res.status(500).json({ message: "Failed to get customer" });
    }
  });

  app.post("/api/customers", requireAuth, async (req, res) => {
    try {
      const result = insertCustomerSchema.safeParse({
        ...req.body,
        createdBy: req.session.userId,
      });
      if (!result.success) {
        return res.status(400).json({ message: "Invalid customer data", errors: result.error.errors });
      }
      const currentUser = await storage.getUser(req.session.userId!);
      const customer = await storage.createCustomer({ ...result.data, shopId: await resolveWriteShopId(req, currentUser) } as any);
      await logActivity(req.session.userId, "created", "customer", customer.id, customer.name, req.ip);
      
      // Create notification for new customer
      await createNotification(
        "customer",
        "New Customer Added",
        `New customer added: ${customer.name}`,
        undefined,
        (customer as any).shopId ?? null,
        { entity: "customer", id: customer.id }
      );
      
      res.status(201).json(customer);
    } catch (error) {
      res.status(500).json({ message: "Failed to create customer" });
    }
  });

  app.patch("/api/customers/:id", requireAuth, async (req, res) => {
    try {
      const customer = await storage.updateCustomer(parseInt(req.params.id), req.body);
      if (!customer) {
        return res.status(404).json({ message: "Customer not found" });
      }
      await logActivity(req.session.userId, "updated", "customer", customer.id, customer.name, req.ip);
      res.json(customer);
    } catch (error) {
      res.status(500).json({ message: "Failed to update customer" });
    }
  });

  app.delete("/api/customers/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteCustomer(parseInt(req.params.id));
      await logActivity(req.session.userId, "deleted", "customer", parseInt(req.params.id), undefined, req.ip);
      res.json({ message: "Customer deleted" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete customer" });
    }
  });

  // Sales
  app.get("/api/sales", requireAuth, async (req, res) => {
    try {
      if (req.query.unpaid) {
        const currentUser = await storage.getUser(req.session.userId!);
        const shopScope = await resolveRequestedShopId(req, currentUser);
        const sales = await storage.getUnpaidSales(shopScope);
        return res.json(sales);
      }
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const sales = await storage.getAllSales(shopScope);
      res.json(sales);
    } catch (error) {
      res.status(500).json({ message: "Failed to get sales" });
    }
  });

  // Dedicated unpaid sales endpoint (must be before /api/sales/:id)
  app.get("/api/sales/unpaid", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const sales = await storage.getUnpaidSales(shopScope);
      res.json(sales);
    } catch (error) {
      res.status(500).json({ message: "Failed to get unpaid sales" });
    }
  });

  app.get("/api/sales/:id", requireAuth, async (req, res) => {
    try {
      const sale = await storage.getSale(parseInt(req.params.id));
      if (!sale) {
        return res.status(404).json({ message: "Sale not found" });
      }
      res.json(sale);
    } catch (error) {
      res.status(500).json({ message: "Failed to get sale" });
    }
  });

 // Printable Invoice
app.get("/api/sales/:id/invoice", requireAuth, async (req, res) => {
  try {
    const sale = await storage.getSale(parseInt(req.params.id));
    if (!sale) {
      return res.status(404).json({ message: "Sale not found" });
    }

    const customer = await storage.getCustomer(sale.customerId);
    const saleItems = await storage.getSaleItems(sale.id);

    let employeeName = "";
    if (sale.createdBy) {
      const user = await storage.getUser(sale.createdBy);
      if (user) {
        employeeName = `${user.firstName} ${user.lastName}`.trim();
      }
    }

    const formatMethodLabel = (method?: string) => {
      if (!method) return "Unit";
      return method
        .replace(/_/g, " ")
        .replace(/\b\w/g, (char) => char.toUpperCase());
    };

    const itemsWithProducts = await Promise.all(
      saleItems.map(async (item) => {
        const product = await storage.getProduct(item.productId);

        const saleQty = parseFloat((item as any).saleQuantity || item.quantity || "0");
        const stockQty = parseFloat(item.quantity || "0");
        const salesMethodName = (item as any).salesMethodName || "unit";
        const salesMethodFactor = parseFloat((item as any).salesMethodFactor || "1");

        return {
          ...item,
          productName: product?.name || "Unknown Product",
          productSku: product?.sku || "",
          displaySaleQuantity: saleQty,
          displayStockQuantity: stockQty,
          displaySalesMethod: salesMethodName,
          displaySalesMethodLabel: formatMethodLabel(salesMethodName),
          displaySalesMethodFactor: salesMethodFactor,
        };
      })
    );

    const invoiceDate = new Date(sale.createdAt).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Invoice ${sale.invoiceNumber} - Jallow's Fruits</title>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body {
            font-family: 'Segoe UI', Arial, sans-serif;
            padding: 20px;
            max-width: 900px;
            margin: 0 auto;
            color: #333;
            line-height: 1.5;
          }
          .header {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            margin-bottom: 30px;
            padding-bottom: 20px;
            border-bottom: 2px solid #22c55e;
          }
          .company-info h1 {
            color: #22c55e;
            font-size: 28px;
            margin-bottom: 5px;
          }
          .company-info p {
            color: #666;
            font-size: 14px;
          }
          .invoice-info { text-align: right; }
          .invoice-info h2 {
            font-size: 24px;
            color: #333;
            margin-bottom: 10px;
          }
          .invoice-info p {
            font-size: 14px;
            color: #666;
          }
          .invoice-number {
            font-weight: bold;
            color: #22c55e;
            font-size: 16px;
          }
          .addresses {
            display: flex;
            justify-content: space-between;
            margin-bottom: 30px;
            gap: 40px;
          }
          .address { flex: 1; }
          .address h3 {
            font-size: 12px;
            color: #999;
            text-transform: uppercase;
            letter-spacing: 1px;
            margin-bottom: 10px;
          }
          .address p {
            font-size: 14px;
            line-height: 1.6;
          }
          .address .name {
            font-weight: bold;
            font-size: 16px;
            color: #333;
          }
          .items-table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 20px;
          }
          .items-table th {
            background: #f8f9fa;
            padding: 12px;
            text-align: left;
            font-size: 12px;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #666;
            border-bottom: 2px solid #eee;
          }
          .items-table td {
            padding: 12px;
            border-bottom: 1px solid #eee;
            font-size: 14px;
            vertical-align: top;
          }
          .items-table .sku {
            color: #999;
            font-size: 12px;
          }
          .items-table .meta {
            color: #666;
            font-size: 12px;
            margin-top: 4px;
          }
          .items-table .amount {
            text-align: right;
            font-weight: 500;
            white-space: nowrap;
          }
          .items-table .qty {
            text-align: center;
            white-space: nowrap;
          }
          .totals {
            margin-left: auto;
            width: 320px;
            margin-top: 20px;
          }
          .totals-row {
            display: flex;
            justify-content: space-between;
            padding: 8px 0;
            font-size: 14px;
          }
          .totals-row.subtotal {
            border-bottom: 1px solid #eee;
          }
          .totals-row.total {
            font-size: 18px;
            font-weight: bold;
            border-top: 2px solid #333;
            padding-top: 15px;
            margin-top: 10px;
          }
          .totals-row.total .value {
            color: #22c55e;
          }
          .payment-status {
            margin-top: 30px;
            padding: 15px;
            border-radius: 8px;
            text-align: center;
            font-weight: 600;
          }
          .payment-status.paid {
            background: #dcfce7;
            color: #166534;
          }
          .payment-status.partial {
            background: #fef3c7;
            color: #92400e;
          }
          .payment-status.pending,
          .payment-status.overdue {
            background: #fee2e2;
            color: #991b1b;
          }
          .footer {
            margin-top: 40px;
            padding-top: 20px;
            border-top: 1px solid #eee;
            text-align: center;
            color: #999;
            font-size: 12px;
          }
          .notes {
            margin-top: 20px;
            padding: 15px;
            background: #f8f9fa;
            border-radius: 8px;
            font-size: 14px;
          }
          .notes h4 {
            font-size: 12px;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #666;
            margin-bottom: 8px;
          }
          @media print {
            body { padding: 0; }
            .no-print { display: none; }
          }
          .print-button {
            position: fixed;
            top: 20px;
            right: 20px;
            background: #22c55e;
            color: white;
            border: none;
            padding: 12px 24px;
            border-radius: 8px;
            font-size: 14px;
            cursor: pointer;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
          }
          .print-button:hover {
            background: #16a34a;
          }
        </style>
      </head>
      <body>
        <button class="print-button no-print" onclick="window.print()">Print Invoice</button>

        <div class="header">
          <div class="company-info">
            <h1>Jallow's Fruits</h1>
            <p>Quality Fresh Produce</p>
            <p>Banjul, The Gambia</p>
            <p>Tel: +220 2636118 / 7053641</p>
          </div>
          <div class="invoice-info">
            <h2>INVOICE</h2>
            <p class="invoice-number">${sale.invoiceNumber}</p>
            <p>Date: ${invoiceDate}</p>
            ${employeeName ? `<p style="font-style: italic; margin-top: 8px;">Served by: ${employeeName}</p>` : ""}
          </div>
        </div>

        <div class="addresses">
          <div class="address">
            <h3>Bill To</h3>
            <p class="name">${customer?.name || "Customer"}</p>
            ${customer?.address ? `<p>${customer.address}</p>` : ""}
            ${customer?.phone ? `<p>Tel: ${customer.phone}</p>` : ""}
            ${customer?.email ? `<p>${customer.email}</p>` : ""}
            <p style="margin-top: 8px; color: #666;">Customer Type: ${customer?.type || "retail"}</p>
          </div>
        </div>

        <table class="items-table">
          <thead>
            <tr>
              <th style="width: 46%">Item</th>
              <th class="qty">Sold</th>
              <th class="amount">Unit Price</th>
              <th class="amount">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${itemsWithProducts
              .map(
                (item) => `
              <tr>
                <td>
                  <div>${item.productName}</div>
                  <div class="sku">${item.productSku}</div>
                  <div class="meta">
                    Method: ${item.displaySalesMethodLabel}
                    ${
                      item.displaySaleQuantity !== item.displayStockQuantity
                        ? `<br>Stock Deduction: ${item.displayStockQuantity}`
                        : ""
                    }
                  </div>
                </td>
                <td class="qty">${item.displaySaleQuantity} ${item.displaySalesMethodLabel}</td>
                <td class="amount">GMD ${parseFloat(item.unitPrice).toFixed(2)}</td>
                <td class="amount">GMD ${parseFloat(item.totalPrice).toFixed(2)}</td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>

        <div class="totals">
          <div class="totals-row subtotal">
            <span>Subtotal</span>
            <span>GMD ${parseFloat(sale.subtotal).toFixed(2)}</span>
          </div>
          ${
            parseFloat(sale.discount || "0") > 0
              ? `
          <div class="totals-row">
            <span>Discount</span>
            <span>-GMD ${parseFloat(sale.discount || "0").toFixed(2)}</span>
          </div>
          `
              : ""
          }
          <div class="totals-row">
            <span>Total</span>
            <span>GMD ${parseFloat(sale.total).toFixed(2)}</span>
          </div>
          <div class="totals-row">
            <span>Amount Paid</span>
            <span>GMD ${parseFloat(sale.amountPaid).toFixed(2)}</span>
          </div>
          <div class="totals-row total">
            <span>Balance Due</span>
            <span class="value">GMD ${parseFloat(sale.balance).toFixed(2)}</span>
          </div>
        </div>

        <div class="payment-status ${sale.paymentStatus}">
          ${
            sale.paymentStatus === "paid"
              ? "PAID IN FULL - Thank you!"
              : sale.paymentStatus === "partial"
              ? `PARTIAL PAYMENT - Balance: GMD ${parseFloat(sale.balance).toFixed(2)}`
              : sale.paymentStatus === "overdue"
              ? `OVERDUE - Balance: GMD ${parseFloat(sale.balance).toFixed(2)}`
              : `PAYMENT PENDING - Total Due: GMD ${parseFloat(sale.balance).toFixed(2)}`
          }
        </div>

        ${
          sale.notes
            ? `
        <div class="notes">
          <h4>Notes</h4>
          <p>${sale.notes}</p>
        </div>
        `
            : ""
        }

        <div class="footer">
          <p>Thank you for your business!</p>
          <p>Jallow's Fruits - Fresh Produce Importers & Distributors</p>
        </div>
      </body>
      </html>
    `;

    res.setHeader("Content-Type", "text/html");
    res.send(html);
  } catch (error) {
    console.error("Invoice generation error:", error);
    res.status(500).json({ message: "Failed to generate invoice" });
  }
});


const RECEIPT_SHARE_TOKEN_TTL_DAYS = Number.parseInt(process.env.RECEIPT_SHARE_TOKEN_TTL_DAYS || "30", 10);
const RECEIPT_SHARE_TOKEN_TTL_MS = Math.max(1, RECEIPT_SHARE_TOKEN_TTL_DAYS) * 24 * 60 * 60 * 1000;

function getReceiptShareSecret(): string {
  const secret = process.env.RECEIPT_SHARE_SECRET || process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("RECEIPT_SHARE_SECRET or SESSION_SECRET must be set to at least 32 characters for public receipt sharing.");
  }
  return secret;
}

function base64UrlEncode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function base64UrlDecode(value: string): string {
  return Buffer.from(value, "base64url").toString("utf8");
}

function signReceiptTokenPayload(encodedPayload: string): string {
  return crypto.createHmac("sha256", getReceiptShareSecret()).update(encodedPayload).digest("base64url");
}

function createReceiptShareToken(saleId: number): string {
  const payload = base64UrlEncode(JSON.stringify({ s: saleId, e: Date.now() + RECEIPT_SHARE_TOKEN_TTL_MS }));
  const signature = signReceiptTokenPayload(payload);
  return `${payload}.${signature}`;
}

function verifyReceiptShareToken(token: string): { saleId: number } | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;

  const expected = signReceiptTokenPayload(payload);
  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);
  if (expectedBuffer.length !== signatureBuffer.length || !crypto.timingSafeEqual(expectedBuffer, signatureBuffer)) {
    return null;
  }

  const parsed = JSON.parse(base64UrlDecode(payload)) as { s?: unknown; e?: unknown };
  const saleId = Number(parsed.s);
  const expiresAt = Number(parsed.e);
  if (!Number.isInteger(saleId) || saleId <= 0 || !Number.isFinite(expiresAt) || expiresAt < Date.now()) {
    return null;
  }

  return { saleId };
}

function getPublicBaseUrl(req: Request): string {
  const configured = process.env.PUBLIC_APP_URL?.replace(/\/$/, "");
  if (configured) return configured;

  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  const protocol = forwardedProto || req.protocol;
  return `${protocol}://${req.get("host")}`;
}

function buildPublicReceiptUrl(req: Request, saleId: number): string {
  return `${getPublicBaseUrl(req)}/receipt/share/${createReceiptShareToken(saleId)}`;
}

function cleanLegacyReceiptSetting(value: string | undefined, fallback: string, legacyPattern = /oceanbrown/i) {
  const normalized = (value || "").trim();
  if (!normalized || legacyPattern.test(normalized)) return fallback;
  return normalized;
}

function buildReceiptBusinessProfile(settings: Array<{ key: string; value: string }>) {
  const map = new Map(settings.map((item) => [item.key, item.value]));
  return {
    name: cleanLegacyReceiptSetting(map.get("business_name"), "Jallow's Fruits"),
    phone: cleanLegacyReceiptSetting(map.get("business_phone"), "+220 2636118", /^$/),
    phoneSecondary: cleanLegacyReceiptSetting(map.get("business_phone_secondary"), "7053641", /^$/),
    email: cleanLegacyReceiptSetting(map.get("business_email"), "", /^$/),
    address: cleanLegacyReceiptSetting(map.get("business_address"), "Serekunda, The Gambia", /^$/),
    tagline: cleanLegacyReceiptSetting(map.get("business_tagline"), "Quality Fresh Produce"),
    footerLine1: cleanLegacyReceiptSetting(map.get("receipt_footer_line1"), "Thank you for your business!"),
    footerLine2: cleanLegacyReceiptSetting(map.get("receipt_footer_line2"), "Fresh Produce Importers & Distributors"),
  };
}

function normalizeReceiptRouteSaleId(rawId: string): number | null {
  const saleId = Number.parseInt(rawId, 10);
  return Number.isInteger(saleId) && saleId > 0 ? saleId : null;
}

function formatReceiptUserName(user: { firstName?: string | null; lastName?: string | null; email?: string | null; id?: number } | null | undefined): string | null {
  if (!user) return null;
  const fullName = `${user.firstName || ""} ${user.lastName || ""}`.trim();
  return fullName || user.email || (user.id ? `User #${user.id}` : null);
}

async function resolveReceiptEmployee(sale: any): Promise<{ name: string } | null> {
  const candidateUserIds: number[] = [];

  const addCandidate = (value: unknown) => {
    const id = Number(value);
    if (Number.isInteger(id) && id > 0 && !candidateUserIds.includes(id)) {
      candidateUserIds.push(id);
    }
  };

  // Normal POS sales store the cashier/server on sales.created_by.
  addCandidate(sale.createdBy);

  // Some older/converted sales may not have created_by, but their payment does.
  // Use the first recorded payment receiver as a safe fallback so receipts still show "Served by".
  const salePayments = await db
    .select({ receivedBy: payments.receivedBy })
    .from(payments)
    .where(eq(payments.saleId, sale.id))
    .orderBy(payments.createdAt)
    .limit(3);

  for (const payment of salePayments) {
    addCandidate(payment.receivedBy);
  }

  for (const userId of candidateUserIds) {
    const user = await storage.getUser(userId);
    const name = formatReceiptUserName(user);
    if (name) return { name };
  }

  return null;
}

async function buildReceiptPayload(saleId: number) {
  const sale = await storage.getSale(saleId);
  if (!sale) {
    return null;
  }

  const [customer, saleItems, settings, employee] = await Promise.all([
    storage.getCustomer(sale.customerId),
    storage.getSaleItems(sale.id),
    storage.getAllSettings(),
    resolveReceiptEmployee(sale),
  ]);

  const items = await Promise.all(
    saleItems.map(async (item) => {
      const product = await storage.getProduct(item.productId);
      const saleQty = Number.parseFloat(String((item as any).saleQuantity ?? item.quantity ?? "0"));
      const stockQty = Number.parseFloat(String(item.quantity ?? "0"));
      const salesMethodName = String((item as any).salesMethodName || "unit");

      return {
        ...item,
        productName: product?.name || "Unknown Product",
        productSku: product?.sku || "",
        displaySaleQuantity: Number.isFinite(saleQty) ? saleQty : 0,
        displayStockQuantity: Number.isFinite(stockQty) ? stockQty : 0,
        displaySalesMethod: salesMethodName,
        displaySalesMethodLabel: salesMethodName
          .replace(/_/g, " ")
          .replace(/\b\w/g, (char) => char.toUpperCase()),
        displaySalesMethodFactor: Number.parseFloat(String((item as any).salesMethodFactor ?? "1")) || 1,
      };
    })
  );

  return {
    sale,
    customer: customer || null,
    items,
    employee,
    businessProfile: buildReceiptBusinessProfile(settings),
  };
}

// ================= RECEIPT ROUTES (CLEAN VERSION) =================

// Authenticated print preview. This route is for logged-in staff only; do not share it with customers.
app.get("/api/sales/:id/receipt/print", requireAuth, async (req, res) => {
  try {
    const saleId = normalizeReceiptRouteSaleId(req.params.id);
    if (!saleId) return res.status(400).json({ message: "Invalid sale ID" });

    const payload = await buildReceiptPayload(saleId);
    if (!payload) return res.status(404).json({ message: "Sale not found" });

    const html = renderReceiptHTML(payload, {
      autoPrint: req.query.autoprint === "1",
      paperWidth: req.query.paper === "88mm" ? "88mm" : "standard",
    });

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.send(html);
  } catch (error) {
    console.error("Receipt print error:", error);
    res.status(500).json({ message: "Failed to generate receipt" });
  }
});

// Secure public token receipt. This is the only receipt URL that should be shared externally.
app.get("/receipt/share/:token", async (req, res) => {
  try {
    const verified = verifyReceiptShareToken(req.params.token);
    if (!verified) {
      return res.status(404).send("Receipt link is invalid or expired.");
    }

    const payload = await buildReceiptPayload(verified.saleId);
    if (!payload) return res.status(404).send("Receipt not found.");

    const html = renderReceiptHTML(payload, {
      autoPrint: req.query.autoprint === "1",
      paperWidth: req.query.paper === "88mm" ? "88mm" : "standard",
    });

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.send(html);
  } catch (error) {
    console.error("Public receipt error:", error);
    res.status(500).send("Failed to open receipt.");
  }
});

// DOWNLOAD HTML - logged-in staff only.
app.get("/api/sales/:id/receipt/download", requireAuth, async (req, res) => {
  try {
    const saleId = normalizeReceiptRouteSaleId(req.params.id);
    if (!saleId) return res.status(400).json({ message: "Invalid sale ID" });

    const payload = await buildReceiptPayload(saleId);
    if (!payload) return res.status(404).json({ message: "Sale not found" });

    const html = renderReceiptHTML(payload);

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Content-Disposition", `attachment; filename=receipt-${payload.sale.invoiceNumber || saleId}.html`);

    res.send(html);
  } catch (error) {
    console.error("Receipt download error:", error);
    res.status(500).json({ message: "Download failed" });
  }
});

// Generate a secure public receipt link. Requires login so sale IDs are never exposed to customers.
app.post("/api/sales/:id/receipt/share-link", requireAuth, async (req, res) => {
  try {
    const saleId = normalizeReceiptRouteSaleId(req.params.id);
    if (!saleId) return res.status(400).json({ message: "Invalid sale ID" });

    const sale = await storage.getSale(saleId);
    if (!sale) return res.status(404).json({ message: "Sale not found" });

    const link = buildPublicReceiptUrl(req, saleId);
    res.json({ link, expiresInDays: RECEIPT_SHARE_TOKEN_TTL_DAYS });
  } catch (error: any) {
    console.error("Receipt share link error:", error);
    res.status(500).json({ message: error?.message || "Failed to create secure receipt link" });
  }
});

// WHATSAPP SHARE
// If the WhatsApp Business Cloud API is configured, this route sends the receipt image as real media.
// If it is not configured, it returns a safe wa.me fallback URL because normal browser links cannot auto-attach files.
app.post("/api/sales/:id/share/whatsapp", requireAuth, async (req, res) => {
  try {
    const saleId = Number(req.params.id);
    if (!Number.isFinite(saleId) || saleId <= 0) {
      return res.status(400).json({ message: "Invalid sale ID" });
    }

    const payload = await buildReceiptPayload(saleId);
    if (!payload) {
      return res.status(404).json({ message: "Sale not found" });
    }

    const rawPhone = typeof req.body?.to === "string" ? req.body.to : "";
    const phone = rawPhone.replace(/\D/g, "");
    const link = buildPublicReceiptUrl(req, saleId);
    const rawMessage = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    const text = `${rawMessage || `?? Receipt ${payload.sale.invoiceNumber}`}\n${link}`;

    const hasCloudApiConfig = Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
    );

    if (phone && hasCloudApiConfig) {
      const imageBuffer = await generateReceiptImage(payload);
      const result = await sendWhatsAppReceipt({
        to: phone,
        invoiceNumber: payload.sale.invoiceNumber,
        message: text,
        mediaType: "image",
        fileBuffer: imageBuffer,
      });

      return res.json({
        sent: true,
        attached: true,
        mode: "whatsapp_cloud_api",
        link,
        text,
        result,
      });
    }

    const whatsappUrl = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;

    res.json({
      sent: false,
      attached: false,
      mode: "browser_fallback",
      url: whatsappUrl,
      link,
      text,
      reason: phone
        ? "WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID are not configured, so the browser fallback cannot auto-attach the image."
        : "No WhatsApp number was provided.",
    });
  } catch (error: any) {
    console.error("WhatsApp error:", error);
    res.status(500).json({ message: error?.message || "WhatsApp share failed" });
  }
});

  // Share receipt via email
  app.post("/api/sales/:id/share/email", requireAuth, async (req, res) => {
    try {
      const { to } = req.body;
      if (!to || typeof to !== "string") {
        return res.status(400).json({ message: "Email address is required" });
      }

      const sale = await storage.getSale(parseInt(req.params.id));
      if (!sale) {
        return res.status(404).json({ message: "Sale not found" });
      }

      // Check if email integration is configured
      const resendApiKey = process.env.RESEND_API_KEY;
      if (!resendApiKey) {
        return res.status(503).json({ 
          message: "Email service not configured. Please set up the Resend integration to enable email sharing." 
        });
      }

      // Email would be sent here using Resend
      // For now, return a message indicating the integration needs to be set up
      return res.status(503).json({ 
        message: "Email integration is available but not yet implemented. Contact administrator." 
      });
    } catch (error) {
      console.error("Email share error:", error);
      res.status(500).json({ message: "Failed to send email" });
    }
  });

  // Share receipt via SMS
  app.post("/api/sales/:id/share/sms", requireAuth, async (req, res) => {
    try {
      const { to } = req.body;
      if (!to || typeof to !== "string") {
        return res.status(400).json({ message: "Phone number is required" });
      }

      const sale = await storage.getSale(parseInt(req.params.id));
      if (!sale) {
        return res.status(404).json({ message: "Sale not found" });
      }

      // Check if SMS integration is configured
      const twilioAccountSid = process.env.TWILIO_ACCOUNT_SID;
      const twilioAuthToken = process.env.TWILIO_AUTH_TOKEN;
      if (!twilioAccountSid || !twilioAuthToken) {
        return res.status(503).json({ 
          message: "SMS service not configured. Please set up the Twilio integration to enable SMS sharing." 
        });
      }

      // SMS would be sent here using Twilio
      // For now, return a message indicating the integration needs to be set up
      return res.status(503).json({ 
        message: "SMS integration is available but not yet implemented. Contact administrator." 
      });
    } catch (error) {
      console.error("SMS share error:", error);
      res.status(500).json({ message: "Failed to send SMS" });
    }
  });

 app.post("/api/sales", requireAuth, async (req, res) => {
  try {
    if (!(await requireActionPermission(req, res, "sales.create"))) return;
    const payload = { ...req.body };
    const { discount, items, payment } = payload;
    const currentUser = await storage.getUser(req.session.userId!);
    if (!currentUser) return res.status(401).json({ message: "User not found" });
    const saleShopId = await resolveWriteShopId(req, currentUser);

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "At least one sale item is required" });
    }

    const rawSaleType =
      payload.saleType ||
      payload.customerType ||
      payload.pricingType ||
      "retail";

    const saleType: "retail" | "wholesale" =
      rawSaleType === "wholesale" ? "wholesale" : "retail";

    const hasCustomer =
      payload.customerId !== undefined &&
      payload.customerId !== null &&
      payload.customerId !== "" &&
      !Number.isNaN(Number(payload.customerId));

    if (!hasCustomer) {
      const defaultCustomer = await storage.getDefaultCustomerByType(saleType);

      const productIds = Array.isArray(payload.items)
        ? payload.items
            .map((item: any) => Number(item.productId))
            .filter((id: number) => !Number.isNaN(id))
        : [];

      const saleProducts = await storage.getProductsByIds(productIds);

      payload.customerId = defaultCustomer.id;
      payload.walkInLabel = storage.generateWalkInSaleLabel(
        saleProducts.map((p: any) => p.name),
        saleType,
        new Date()
      );

      if (!payload.notes) {
        payload.notes = `Unnamed ${saleType} walk-in sale`;
      }
    } else {
      payload.customerId = Number(payload.customerId);
      payload.walkInLabel = null;
    }

    // Validate customer AFTER assigning default if needed
    const customer = await storage.getCustomer(payload.customerId);
    if (!customer) {
      return res.status(404).json({ message: "Customer not found" });
    }

    const creditLimit = parseFloat(customer.creditLimit || "0") || 0;
    const currentBalance = parseFloat(customer.currentBalance || "0") || 0;

    let subtotal = 0;
    const saleItems = [];

    for (const item of items) {
      const productId = parseInt(item.productId);
      const saleQuantity = parseFloat(item.saleQuantity);
      const salesMethodId = parseInt(item.salesMethodId);

      if (!productId || isNaN(productId)) {
        return res.status(400).json({ message: "Invalid productId in sale items" });
      }

      if (!salesMethodId || isNaN(salesMethodId)) {
        return res.status(400).json({ message: `Invalid sales method for product ${productId}` });
      }

      if (!saleQuantity || isNaN(saleQuantity) || saleQuantity <= 0) {
        return res.status(400).json({
          message: `Invalid sale quantity for product ${productId}`,
        });
      }

      const product = await storage.getProduct(productId);
      if (!product) {
        return res.status(404).json({
          message: `Product with ID ${productId} not found`,
        });
      }

      const salesMethod = await storage.getProductSalesMethodById(salesMethodId);
      if (!salesMethod || salesMethod.productId !== productId) {
        return res.status(400).json({
          message: `Invalid pricing method for ${product.name}`,
        });
      }

      if (salesMethod.isActive === false) {
        return res.status(400).json({
          message: `Selected pricing method for ${product.name} is inactive`,
        });
      }

      const factor = resolveMethodFactorFromProduct(product, salesMethod.methodName, salesMethod.factor);
      if (!factor || isNaN(factor) || factor <= 0) {
        return res.status(400).json({
          message: `Invalid factor for pricing method ${salesMethod.methodName}`,
        });
      }

      const quantity = saleQuantity * factor;

      if (!quantity || isNaN(quantity) || quantity <= 0) {
        return res.status(400).json({
          message: `Invalid converted stock quantity for ${product.name}`,
        });
      }

      const currentStock = await storage.getProductStock(productId);
      if (currentStock < quantity) {
        return res.status(400).json({
          message: `Insufficient stock for ${product.name}. Available: ${currentStock} ${product.unit}, Requested: ${quantity} ${product.unit}`,
        });
      }

      // IMPORTANT: use selected customer type after fallback/default assignment
      const unitPrice = ["wholesale", "restaurant", "hotel"].includes(customer.type)
        ? parseFloat(salesMethod.wholesalePrice || "0")
        : parseFloat(salesMethod.retailPrice || "0");

      if (isNaN(unitPrice) || unitPrice < 0) {
        return res.status(400).json({
          message: `Invalid price for ${product.name} (${salesMethod.methodName})`,
        });
      }

      const lineTotal = saleQuantity * unitPrice;
      subtotal += lineTotal;

      saleItems.push({
        productId,
        quantity: quantity.toString(),
        saleQuantity: saleQuantity.toString(),
        salesMethodId: salesMethod.id,
        salesMethodName: salesMethod.methodName,
        salesMethodFactor: factor.toString(),
        unitPrice: unitPrice.toString(),
        totalPrice: lineTotal.toString(),
        batchId: item.batchId ? parseInt(item.batchId) : null,
      });
    }

    const discountAmount = safeMoney(discount || "0");
    const total = safeMoney(subtotal - discountAmount);

    if (total < 0) {
      return res.status(400).json({ message: "Total cannot be negative" });
    }

    let amountPaid = 0;
    if (payment) {
      const rawPaymentAmount = payment.amount === undefined || payment.amount === null
        ? ""
        : String(payment.amount).trim();

      // Empty payment amount means full payment, matching the Sales form helper text.
      amountPaid = rawPaymentAmount === "" ? total : safeMoney(rawPaymentAmount);

      if (!Number.isFinite(amountPaid) || amountPaid <= 0) {
        return res.status(400).json({
          message: "Payment amount must be greater than zero, or leave it empty for full payment.",
        });
      }

      if (amountPaid - total > 0.005) {
        return res.status(400).json({ message: "Payment cannot be greater than sale total" });
      }
      amountPaid = Math.min(total, amountPaid);
    }

    const balance = safeMoney(total - amountPaid);

    if (balance > 0 && creditLimit > 0 && currentBalance + balance > creditLimit) {
      return res.status(400).json({
        message: `Credit limit exceeded. Limit: ${creditLimit}, Current Balance: ${currentBalance}, New Balance: ${currentBalance + balance}`,
      });
    }

    const paymentStatus =
      balance <= 0 ? "paid" : amountPaid > 0 ? "partial" : "pending";

    const sale = await storage.createSale(
      {
        invoiceNumber: generateInvoiceNumber(),
        customerId: payload.customerId,
        walkInLabel: payload.walkInLabel || null,
        subtotal: subtotal.toString(),
        discount: discountAmount.toString(),
        total: total.toString(),
        amountPaid: amountPaid.toString(),
        balance: balance.toString(),
        paymentStatus,
        notes: payload.notes || null,
        createdBy: req.session.userId,
        shopId: saleShopId,
      },
      saleItems
    );

    if (payment && amountPaid > 0) {
      const paymentRecord = await storage.createPayment({
        saleId: sale.id,
        customerId: payload.customerId,
        amount: amountPaid.toFixed(2),
        paymentMethod: payment.paymentMethod || "cash",
        referenceNumber: payment.referenceNumber || null,
        notes: payment.notes || `Initial payment with sale ${sale.invoiceNumber}`,
        receivedBy: req.session.userId,
        shopId: saleShopId,
      }, { skipSaleUpdate: true, skipBalanceUpdate: true });

      await logActivity(
        req.session.userId,
        "recorded",
        "payment",
        paymentRecord.id,
        `Payment for ${sale.invoiceNumber}`,
        req.ip
      );

      // await storage.updateCustomerBalance(payload.customerId, `-${amountPaid}`);
    }

    // if (balance > 0) {
    //   await storage.updateCustomerBalance(payload.customerId, balance.toString());
    if (balance > 0) {
      await storage.updateCustomerBalance(payload.customerId, balance.toFixed(2));
    }

    await logActivity(
      req.session.userId,
      "created",
      "sale",
      sale.id,
      sale.invoiceNumber,
      req.ip
    );

    await storage.createNotification({
      type: "sale",
      title: "New Sale Created",
      message: `Invoice ${sale.invoiceNumber} created for ${payload.walkInLabel || customer.name || "customer"}`,
      userId: null,
      shopId: (sale as any).shopId ?? saleShopId ?? null,
      data: JSON.stringify({ entity: "sale", id: sale.id }),
    } as any);

    res.status(201).json(sale);
  } catch (error) {
    console.error("Create sale error:", error);
    res.status(500).json({ message: "Failed to create sale" });
  }
});

  // Get single sale with items
  app.get("/api/sales/:id/details", requireAuth, async (req, res) => {
    try {
      const sale = await storage.getSale(parseInt(req.params.id));
      if (!sale) {
        return res.status(404).json({ message: "Sale not found" });
      }
      const items = await storage.getSaleItems(sale.id);
      const customer = await storage.getCustomer(sale.customerId);
      res.json({ 
        ...sale, 
        items,
        customerName: sale.walkInLabel || customer?.name || "",
        actualCustomerName: customer?.name || "",
        customerType: customer?.type || ""
      });
    } catch (error) {
      res.status(500).json({ message: "Failed to get sale details" });
    }
  });

  // Update sale
app.put("/api/sales/:id", requireAuth, async (req, res) => {
  try {
    if (!(await requireActionPermission(req, res, "sales.edit"))) return;
    const saleId = parseInt(req.params.id);
    const { customerId, discount, notes, items } = req.body;

    const existingSale = await storage.getSale(saleId);
    if (!existingSale) {
      return res.status(404).json({ message: "Sale not found" });
    }

    const currentUser = await storage.getUser(req.session.userId!);
    if (!currentUser) return res.status(401).json({ message: "User not found" });
    const orderShopId = await resolveWriteShopId(req, currentUser);

    const customer = await storage.getCustomer(customerId);
    if (!customer) {
      return res.status(404).json({ message: "Customer not found" });
    }

    const oldBalance = parseFloat(existingSale.balance || "0") || 0;
    const oldAmountPaid = parseFloat(existingSale.amountPaid || "0") || 0;

    // Calculate totals
    let subtotal = 0;
    const saleItems = [];

    for (const item of items) {
      const productId = parseInt(item.productId);
      const saleQuantity = parseFloat(item.saleQuantity);
      const salesMethodId = parseInt(item.salesMethodId);

      if (!productId || isNaN(productId)) {
        return res.status(400).json({ message: "Invalid productId in sale items" });
      }

      if (!salesMethodId || isNaN(salesMethodId)) {
        return res.status(400).json({
          message: `Invalid sales method for product ${productId}`,
        });
      }

      if (!saleQuantity || isNaN(saleQuantity) || saleQuantity <= 0) {
        return res.status(400).json({
          message: `Invalid sale quantity for product ${productId}`,
        });
      }

      const product = await storage.getProduct(productId);
      if (!product) {
        return res.status(404).json({
          message: `Product with ID ${productId} not found`,
        });
      }

      const salesMethod = await storage.getProductSalesMethodById(salesMethodId);
      if (!salesMethod || salesMethod.productId !== productId) {
        return res.status(400).json({
          message: `Invalid pricing method for ${product.name}`,
        });
      }

      if (salesMethod.isActive === false) {
        return res.status(400).json({
          message: `Selected pricing method for ${product.name} is inactive`,
        });
      }

      const factor = parseFloat(salesMethod.factor || "0");
      if (!factor || isNaN(factor) || factor <= 0) {
        return res.status(400).json({
          message: `Invalid factor for pricing method ${salesMethod.methodName}`,
        });
      }

      // Convert sold quantity to actual deducted base stock quantity
      const quantity = saleQuantity * factor;

      if (!quantity || isNaN(quantity) || quantity <= 0) {
        return res.status(400).json({
          message: `Invalid converted stock quantity for ${product.name}`,
        });
      }

      // Price comes directly from selected pricing method
      const unitPrice = ["wholesale", "restaurant", "hotel"].includes(customer.type)
        ? parseFloat(salesMethod.wholesalePrice || "0")
        : parseFloat(salesMethod.retailPrice || "0");

      if (isNaN(unitPrice) || unitPrice < 0) {
        return res.status(400).json({
          message: `Invalid price for ${product.name} (${salesMethod.methodName})`,
        });
      }

      const lineTotal = saleQuantity * unitPrice;
      subtotal += lineTotal;

      saleItems.push({
        productId,
        quantity: quantity.toString(), // actual deducted base stock quantity
        saleQuantity: saleQuantity.toString(), // cashier-entered quantity
        salesMethodId: salesMethod.id,
        salesMethodName: salesMethod.methodName,
        salesMethodFactor: factor.toString(),
        unitPrice: unitPrice.toString(),
        totalPrice: lineTotal.toString(),
        batchId: item.batchId ? parseInt(item.batchId) : null,
      });
    }

    const discountAmount = parseFloat(discount || "0") || 0;
    const total = subtotal - discountAmount;

    if (total < 0) {
      return res.status(400).json({ message: "Total cannot be negative" });
    }

    const newBalance = total - oldAmountPaid;
    const newStatus =
      newBalance <= 0 ? "paid" : oldAmountPaid > 0 ? "partial" : "pending";

    // Credit limit re-check
    const creditLimit = parseFloat(customer.creditLimit || "0") || 0;
    const currentBalance = parseFloat(customer.currentBalance || "0") || 0;

    if (customerId === existingSale.customerId) {
      const balanceDiff = newBalance - oldBalance;

      if (balanceDiff > 0 && creditLimit > 0 && currentBalance + balanceDiff > creditLimit) {
        return res.status(400).json({
          message: `Credit limit exceeded. Limit: ${creditLimit}, Current Balance: ${currentBalance}, Requested New Balance: ${currentBalance + balanceDiff}`,
        });
      }
    } else {
      if (newBalance > 0 && creditLimit > 0 && currentBalance + newBalance > creditLimit) {
        return res.status(400).json({
          message: `Credit limit exceeded for selected customer. Limit: ${creditLimit}, Current Balance: ${currentBalance}, Requested New Balance: ${currentBalance + newBalance}`,
        });
      }
    }

    // updateSaleItems should:
    // 1. restore old stock
    // 2. delete old sale items
    // 3. insert new sale items
    // 4. deduct new stock again
    await storage.updateSaleItems(saleId, saleItems);

    const sale = await storage.updateSale(saleId, {
      customerId,
      subtotal: subtotal.toString(),
      discount: discountAmount.toString(),
      total: total.toString(),
      balance: newBalance.toString(),
      paymentStatus: newStatus,
      notes,
    });

    // Update customer balances
    if (customerId !== existingSale.customerId) {
      // remove old balance from previous customer
      await storage.updateCustomerBalance(existingSale.customerId, `-${oldBalance}`);

      // add new balance to new customer
      if (newBalance > 0) {
        await storage.updateCustomerBalance(customerId, newBalance.toString());
      }
    } else {
      // same customer, apply only the difference
      const balanceDiff = newBalance - oldBalance;
      if (balanceDiff !== 0) {
        await storage.updateCustomerBalance(existingSale.customerId, balanceDiff.toString());
      }
    }

    await logActivity(
      req.session.userId,
      "updated",
      "sale",
      saleId,
      existingSale.invoiceNumber,
      req.ip
    );

    await storage.createNotification({
      type: "sale",
      title: "Sale Updated",
      message: `Invoice ${existingSale.invoiceNumber} was updated successfully`,
      userId: null,
      shopId: (existingSale as any).shopId ?? null,
      data: JSON.stringify({ entity: "sale", id: saleId }),
    } as any);

    res.json(sale);
  } catch (error) {
    console.error("Update sale error:", error);
    res.status(500).json({ message: "Failed to update sale" });
  }
});

  // Payments
  app.get("/api/payments", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const payments = await storage.getAllPayments(shopScope);
      res.json(payments);
    } catch (error) {
      res.status(500).json({ message: "Failed to get payments" });
    }
  });

  app.post("/api/payments", requireAuth, async (req, res) => {
    try {
      if (!(await requireActionPermission(req, res, "payments.create"))) return;
      const { saleId, amount, paymentMethod, referenceNumber, notes } = req.body;
      const currentUser = await storage.getUser(req.session.userId!);
      if (!currentUser) return res.status(401).json({ message: "User not found" });

      const parsedSaleId = Number.parseInt(String(saleId), 10);
      if (!Number.isInteger(parsedSaleId) || parsedSaleId <= 0) {
        return res.status(400).json({ message: "A valid sale invoice is required" });
      }

      const paymentAmount = safeMoney(amount);
      if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
        return res.status(400).json({ message: "Payment amount must be greater than zero" });
      }

      const allowedPaymentMethods = new Set(["cash", "mobile_money", "bank_transfer", "credit"]);
      const normalizedPaymentMethod = String(paymentMethod || "cash");
      if (!allowedPaymentMethods.has(normalizedPaymentMethod)) {
        return res.status(400).json({ message: "Invalid payment method" });
      }

      const sale = await storage.getSale(parsedSaleId);
      if (!sale) {
        return res.status(404).json({ message: "Sale not found" });
      }

      if ((sale as any).shopId) {
        const requestedShopId = await resolveRequestedShopId(req, currentUser);
        if (requestedShopId && requestedShopId !== (sale as any).shopId) {
          return res.status(403).json({ message: "You cannot record payment for another shop's sale" });
        }
      }

      const outstandingBalance = Math.max(0, safeMoney(sale.balance));
      if (outstandingBalance <= 0 || sale.paymentStatus === "paid") {
        return res.status(400).json({ message: "This invoice is already fully paid" });
      }

      if (paymentAmount - outstandingBalance > 0.005) {
        return res.status(400).json({
          message: `Payment cannot exceed the outstanding balance of GMD ${outstandingBalance.toFixed(2)}`,
        });
      }

      const payment = await storage.createPayment({
        saleId: parsedSaleId,
        customerId: sale.customerId,
        amount: paymentAmount.toFixed(2),
        paymentMethod: normalizedPaymentMethod as any,
        referenceNumber: referenceNumber || null,
        notes: notes || null,
        receivedBy: req.session.userId,
        shopId: (sale as any).shopId || await resolveWriteShopId(req, currentUser),
      });

      const customer = await storage.getCustomer(sale.customerId);

      await logActivity(
        req.session.userId,
        "recorded payment",
        "payment",
        payment.id,
        `${paymentAmount.toFixed(2)} GMD for ${sale.invoiceNumber}`,
        req.ip
      );

      await storage.createNotification({
        type: "payment",
        title: "Payment Received",
        message: `${paymentAmount.toFixed(2)} GMD received from ${customer?.name || "customer"} for invoice ${sale.invoiceNumber}`,
        userId: null,
        shopId: (payment as any).shopId ?? (sale as any).shopId ?? null,
        data: JSON.stringify({ entity: "payment", id: payment.id, saleId: parsedSaleId }),
      } as any);

      const updatedSale = await storage.getSale(parsedSaleId);
      res.status(201).json({ payment, sale: updatedSale });
    } catch (error) {
      console.error("Create payment error:", error);
      const message = error instanceof Error ? error.message : "Failed to record payment";
      res.status(400).json({ message });
    }
  });

  // Orders
  app.get("/api/orders", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const orders = await storage.getAllOrders(shopScope);
      res.json(orders);
    } catch (error) {
      res.status(500).json({ message: "Failed to get orders" });
    }
  });

  
  app.get("/api/orders/:id/details", requireAuth, async (req, res) => {
    try {
      const orderId = parseInt(req.params.id);
      const order = await storage.getOrderWithDetails(orderId);
      if (!order) {
        return res.status(404).json({ message: "Order not found" });
      }
      res.json(order);
    } catch (error) {
      console.error("Get order details error:", error);
      res.status(500).json({ message: "Failed to get order details" });
    }
  });

  // Get single order with details - MOVE THIS UP BEFORE PUT ROUTE
  app.get("/api/orders/:id", requireAuth, async (req, res) => {
    try {
      const orderId = parseInt(req.params.id);
      const order = await storage.getOrderWithDetails(orderId);
      if (!order) {
        return res.status(404).json({ message: "Order not found" });
      }
      res.json(order);
    } catch (error) {
      console.error("Get order details error:", error);
      res.status(500).json({ message: "Failed to get order details" });
    }
  });

  
  app.post("/api/orders", requireAuth, async (req, res) => {
  try {
    if (!(await requireActionPermission(req, res, "orders.create"))) return;
    const {
      customerId,
      status,
      scheduledDate,
      deliveryAddress,
      deliveryNotes,
      notes,
      items,
    } = req.body;

    const customer = await storage.getCustomer(customerId);
    if (!customer) {
      return res.status(404).json({ message: "Customer not found" });
    }

    let totalAmount = 0;
    const orderItemsData = [];

    for (const item of items) {
      const productId = parseInt(item.productId);
      const saleQuantity = parseFloat(item.saleQuantity);
      const salesMethodId = parseInt(item.salesMethodId);
      const manualUnitPrice = parseFloat(item.unitPrice);

      if (!productId || isNaN(productId)) {
        return res.status(400).json({ message: "Invalid product selected" });
      }

      if (!saleQuantity || isNaN(saleQuantity) || saleQuantity <= 0) {
        return res.status(400).json({ message: "Invalid quantity entered" });
      }

      if (!salesMethodId || isNaN(salesMethodId)) {
        return res.status(400).json({ message: "Sales method is required" });
      }

      const product = await storage.getProduct(productId);
      if (!product) {
        return res.status(404).json({ message: `Product with ID ${productId} not found` });
      }

      const method = await storage.getProductSalesMethodById(salesMethodId);
      if (!method || method.productId !== productId) {
        return res.status(400).json({
          message: `Invalid sales method selected for ${product.name}`,
        });
      }

      const factor = resolveMethodFactorFromProduct(product, method.methodName, method.factor);
      const quantity = getStockQuantityFromFactor(factor, saleQuantity);

      if (quantity <= 0) {
        return res.status(400).json({
          message: `Invalid converted quantity for ${product.name}`,
        });
      }

      const unitPrice = !isNaN(manualUnitPrice) && manualUnitPrice >= 0
        ? manualUnitPrice
        : ["wholesale", "restaurant", "hotel"].includes(customer.type)
        ? parseFloat(method.wholesalePrice || "0")
        : parseFloat(method.retailPrice || "0");

      const lineTotal = saleQuantity * unitPrice;
      totalAmount += lineTotal;

      orderItemsData.push({
        productId,
        batchId: item.batchId ? parseInt(item.batchId) : null,
        quantity: quantity.toString(),
        saleQuantity: saleQuantity.toString(),
        salesMethodId: method.id,
        salesMethodName: normalizeMethodLabel(method.methodName),
        salesMethodFactor: factor.toString(),
        unitPrice: unitPrice.toString(),
        totalPrice: lineTotal.toString(),
      });
    }

    const [createdOrder] = await Promise.all([
      storage.createOrder(
        {
          orderNumber: `ORD-${Date.now()}`,
          customerId,
          status: status || "pending",
          totalAmount: totalAmount.toString(),
          scheduledDate: scheduledDate || null,
          deliveryAddress: deliveryAddress || null,
          deliveryNotes: deliveryNotes || null,
          notes: notes || null,
          createdBy: req.session.userId,
          shopId: orderShopId,
        },
        orderItemsData
      ),
    ]);

    await logActivity(
      req.session.userId,
      "created",
      "order",
      createdOrder.id,
      createdOrder.orderNumber,
      req.ip
    );

    await storage.createNotification({
      type: "order",
      title: "New Order Created",
      message: `Order ${createdOrder.orderNumber} created for ${customer.name}`,
      userId: null,
      shopId: (createdOrder as any).shopId ?? orderShopId ?? null,
      data: JSON.stringify({ entity: "order", id: createdOrder.id }),
    } as any);

    res.status(201).json(createdOrder);
  } catch (error) {
    console.error("Create order error:", error);
    res.status(500).json({ message: "Failed to create order" });
  }
});

  // PUT update order - This is the main update endpoint
  app.put("/api/orders/:id", requireAuth, async (req, res) => {
  try {
    if (!(await requireActionPermission(req, res, "orders.edit"))) return;
    const orderId = parseInt(req.params.id);
    const {
      customerId,
      status,
      scheduledDate,
      deliveryAddress,
      deliveryNotes,
      notes,
      items,
    } = req.body;

    const existingOrder = await storage.getOrder(orderId);
    if (!existingOrder) {
      return res.status(404).json({ message: "Order not found" });
    }

    const customer = await storage.getCustomer(customerId);
    if (!customer) {
      return res.status(404).json({ message: "Customer not found" });
    }

    let totalAmount = 0;
    const orderItemsData = [];

    for (const item of items) {
      const productId = parseInt(item.productId);
      const saleQuantity = parseFloat(item.saleQuantity);
      const salesMethodId = parseInt(item.salesMethodId);
      const manualUnitPrice = parseFloat(item.unitPrice);

      if (!productId || isNaN(productId)) {
        return res.status(400).json({ message: "Invalid product selected" });
      }

      if (!saleQuantity || isNaN(saleQuantity) || saleQuantity <= 0) {
        return res.status(400).json({ message: "Invalid quantity entered" });
      }

      if (!salesMethodId || isNaN(salesMethodId)) {
        return res.status(400).json({ message: "Sales method is required" });
      }

      const product = await storage.getProduct(productId);
      if (!product) {
        return res.status(404).json({ message: `Product with ID ${productId} not found` });
      }

      const method = await storage.getProductSalesMethodById(salesMethodId);
      if (!method || method.productId !== productId) {
        return res.status(400).json({
          message: `Invalid sales method selected for ${product.name}`,
        });
      }

      const factor = resolveMethodFactorFromProduct(product, method.methodName, method.factor);
      const quantity = getStockQuantityFromFactor(factor, saleQuantity);

      if (quantity <= 0) {
        return res.status(400).json({
          message: `Invalid converted quantity for ${product.name}`,
        });
      }

      const unitPrice = !isNaN(manualUnitPrice) && manualUnitPrice >= 0
        ? manualUnitPrice
        : ["wholesale", "restaurant", "hotel"].includes(customer.type)
        ? parseFloat(method.wholesalePrice || "0")
        : parseFloat(method.retailPrice || "0");

      const lineTotal = saleQuantity * unitPrice;
      totalAmount += lineTotal;

      orderItemsData.push({
        orderId,
        productId,
        batchId: item.batchId ? parseInt(item.batchId) : null,
        quantity: quantity.toString(),
        saleQuantity: saleQuantity.toString(),
        salesMethodId: method.id,
        salesMethodName: normalizeMethodLabel(method.methodName),
        salesMethodFactor: factor.toString(),
        unitPrice: unitPrice.toString(),
        totalPrice: lineTotal.toString(),
      });
    }

    await storage.updateOrderItems(orderId, orderItemsData);

    const updatedOrder = await storage.updateOrder(orderId, {
      customerId,
      status: status || "pending",
      totalAmount: totalAmount.toString(),
      scheduledDate: scheduledDate || null,
      deliveryAddress: deliveryAddress || null,
      deliveryNotes: deliveryNotes || null,
      notes: notes || null,
    });

    await logActivity(
      req.session.userId,
      "updated",
      "order",
      orderId,
      existingOrder.orderNumber,
      req.ip
    );

    await storage.createNotification({
      type: "order",
      title: "Order Updated",
      message: `Order ${existingOrder.orderNumber} was updated`,
      userId: null,
      shopId: (existingOrder as any).shopId ?? null,
      data: JSON.stringify({ entity: "order", id: orderId }),
    } as any);

    res.json(updatedOrder);
  } catch (error) {
    console.error("Update order error:", error);
    res.status(500).json({ message: "Failed to update order" });
  }
});

  // PATCH update order status - ONLY for status updates
  app.patch("/api/orders/:id/status", requireAuth, async (req, res) => {
    try {
      if (!(await requireActionPermission(req, res, "orders.edit"))) return;

      const orderId = parseInt(req.params.id);
      const existingOrder = await storage.getOrder(orderId);
      if (!existingOrder) {
        return res.status(404).json({ message: "Order not found" });
      }

      const { status } = req.body;
      if (!status) {
        return res.status(400).json({ message: "Status is required" });
      }

      // Handle inventory reservation when status changes to confirmed
      if (status === "confirmed" && existingOrder.status !== "confirmed") {
        try {
          // Get order items to reserve inventory
          const items = await storage.getOrderItems(orderId);
          await reserveOrderInventory(orderId, items);
        } catch (error: any) {
          return res.status(400).json({ 
            message: `Cannot confirm order: ${error.message}` 
          });
        }
      }

      // Handle inventory release when status changes from confirmed
      if (status !== "confirmed" && existingOrder.status === "confirmed") {
        await releaseOrderInventory(orderId);
      }

      const order = await storage.updateOrder(orderId, { status });
      if (!order) {
        return res.status(404).json({ message: "Order not found" });
      }

      await logActivity(req.session.userId, "updated status", "order", order.id, order.orderNumber, req.ip);

      // Create notification for order status change - USING THE DEFINED FUNCTION
      await createNotification("order", "Order Status Updated", `Order ${order.orderNumber} status changed to ${order.status}`, undefined, (order as any).shopId ?? null, { entity: "order", id: order.id });

      res.json(order);
    } catch (error) {
      console.error("Patch order status error:", error);
      res.status(500).json({ 
        message: "Failed to update order status",
        error: (error as Error).message 
      });
    }
  });

  // DELETE order
  app.delete("/api/orders/:id", requireAuth, async (req, res) => {
    try {
      if (!(await requireActionPermission(req, res, "orders.cancel"))) return;
      const orderId = parseInt(req.params.id);
      const existingOrder = await storage.getOrder(orderId);

      if (!existingOrder) {
        return res.status(404).json({ message: "Order not found" });
      }

      // Release inventory if order was confirmed
      if (existingOrder.status === "confirmed") {
        await releaseOrderInventory(orderId);
      }

      await storage.deleteOrder(orderId);
      await logActivity(req.session.userId, "deleted", "order", orderId, existingOrder.orderNumber, req.ip);

      res.json({ message: "Order deleted successfully" });
    } catch (error) {
      console.error("Delete order error:", error);
      res.status(500).json({ 
        message: "Failed to delete order",
        error: (error as Error).message 
      });
    }
  });

  // Order inventory management routes
  app.post("/api/orders/:id/reserve", requireAuth, async (req, res) => {
    try {
      const orderId = parseInt(req.params.id);
      const items = await storage.getOrderItems(orderId);

      await reserveOrderInventory(orderId, items);
      await logActivity(req.session.userId!, "reserved inventory", "order", orderId);

      res.json({ message: "Inventory reserved successfully" });
    } catch (error: any) {
      console.error("Reserve inventory error:", error);
      res.status(400).json({ message: error.message });
    }
  });

  app.post("/api/orders/:id/release", requireAuth, async (req, res) => {
    try {
      const orderId = parseInt(req.params.id);
      await releaseOrderInventory(orderId);
      await logActivity(req.session.userId!, "released inventory", "order", orderId);

      res.json({ message: "Inventory released successfully" });
    } catch (error: any) {
      console.error("Release inventory error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/orders/:id/inventory-check", requireAuth, async (req, res) => {
    try {
      const orderId = parseInt(req.params.id);
      const items = await storage.getOrderItems(orderId);
      const issues: string[] = [];

      for (const item of items) {
        const stock = await storage.getProductStock(item.productId);
        const product = await storage.getProduct(item.productId);

        if (stock < parseFloat(item.quantity)) {
          issues.push(`Insufficient stock for ${product?.name || `Product ${item.productId}`}: Need ${item.quantity}, have ${stock}`);
        }
      }

      res.json({
        available: issues.length === 0,
        issues
      });
    } catch (error) {
      console.error("Inventory check error:", error);
      res.status(500).json({ message: "Failed to check inventory" });
    }
  });

  // Convert order to sale
  app.post("/api/orders/:id/convert-to-sale", requireAuth, async (req, res) => {
    try {
      if (!(await requireActionPermission(req, res, "orders.convert"))) return;
      const orderId = parseInt(req.params.id);
      const order = await storage.getOrderWithDetails(orderId);

      if (!order) {
        return res.status(404).json({ message: "Order not found" });
      }

      if (order.saleId) {
        return res.status(400).json({ message: "Order already converted to sale" });
      }

      // Get all batches for order items
      const itemsWithBatches = await Promise.all(
        order.items.map(async (item) => {
          if (item.batchId) {
            const batch = await storage.getBatch(item.batchId);
            if (batch && parseFloat(batch.remainingQuantity) >= parseFloat(item.quantity)) {
              return { ...item, batchId: item.batchId };
            }
          }

          // If no batch specified or insufficient quantity, find available batch
          const batches = await db
            .select()
            .from(inventoryBatches)
            .where(
              and(
                eq(inventoryBatches.productId, item.productId),
                gte(inventoryBatches.remainingQuantity, item.quantity)
              )
            )
            .orderBy(sql`${inventoryBatches.expiryDate} ASC NULLS LAST`)
            .limit(1);

          if (batches.length > 0) {
            return { ...item, batchId: batches[0].id };
          }

          // No batch available, will create sale without batch
          return item;
        })
      );

      // Create sale from order. The customer-facing sale quantity is used for pricing,
      // while the converted base quantity is used only for inventory deduction.
      let subtotal = 0;
      const saleItems = itemsWithBatches.map((item) => {
        const saleQuantity = safeMoney((item as any).saleQuantity || item.quantity || "0");
        const stockQuantity = safeMoney(item.quantity || "0");
        const unitPrice = safeMoney(item.unitPrice || "0");
        const lineTotal = saleQuantity * unitPrice;
        subtotal += lineTotal;

        return {
          productId: item.productId,
          quantity: stockQuantity.toString(),
          saleQuantity: saleQuantity.toString(),
          salesMethodId: (item as any).salesMethodId || null,
          salesMethodName: normalizeMethodLabel((item as any).salesMethodName || "unit"),
          salesMethodFactor: String((item as any).salesMethodFactor || "1"),
          unitPrice: unitPrice.toString(),
          totalPrice: lineTotal.toString(),
          batchId: item.batchId || null,
        };
      });

      // Create the sale
      const sale = await storage.createSale(
        {
          invoiceNumber: generateInvoiceNumber(),
          customerId: order.customerId,
          subtotal: subtotal.toString(),
          discount: "0",
          total: subtotal.toString(),
          amountPaid: "0",
          balance: subtotal.toString(),
          paymentStatus: "pending",
          notes: `Converted from order ${order.orderNumber}`,
          createdBy: req.session.userId,
          shopId: (order as any).shopId || null,
        },
        saleItems
      );

      if (subtotal > 0) {
        await storage.updateCustomerBalance(order.customerId, subtotal.toFixed(2));
      }

      // Update order with sale reference
      await storage.updateOrder(orderId, { 
        saleId: sale.id,
        status: "completed"
      });

      await logActivity(req.session.userId, "converted", "order", order.id, `${order.orderNumber} -> ${sale.invoiceNumber}`, req.ip);
      res.status(201).json({ order, sale });
    } catch (error) {
      console.error("Convert order to sale error:", error);
      res.status(500).json({ message: "Failed to convert order to sale" });
    }
  });

  // Order Print Route - Your onClick should work with this
  app.get("/api/orders/:id/print", requireAuth, async (req, res) => {
    try {
      const order = await storage.getOrderWithDetails(parseInt(req.params.id));
      if (!order) {
        return res.status(404).json({ message: "Order not found" });
      }

      const customer = await storage.getCustomer(order.customerId);

      // Get the employee who created the order
      let employeeName = "";
      if (order.createdBy) {
        const user = await storage.getUser(order.createdBy);
        if (user) {
          employeeName = `${user.firstName} ${user.lastName}`.trim();
        }
      }

      // Get product names for each item
      const itemsWithProducts = await Promise.all(
        order.items.map(async (item) => {
          const product = await storage.getProduct(item.productId);
          return {
            ...item,
            productName: product?.name || "Unknown Product",
            productSku: product?.sku || "",
            unit: product?.unit || "kg",
          };
        })
      );

      const orderDate = new Date(order.createdAt).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });

      const scheduledDate = order.scheduledDate ? new Date(order.scheduledDate).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }) : "Not scheduled";

      // Status color mapping
      const statusColors: Record<string, string> = {
        pending: "bg-yellow-100 text-yellow-800",
        confirmed: "bg-blue-100 text-blue-800",
        processing: "bg-purple-100 text-purple-800",
        delivered: "bg-green-100 text-green-800",
        cancelled: "bg-red-100 text-red-800",
        completed: "bg-green-100 text-green-800",
      };

      const statusColor = statusColors[order.status] || "bg-gray-100 text-gray-800";

      const html = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Order ${order.orderNumber} - Jallow's Fruits</title>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      body {
        font-family: 'Segoe UI', Arial, sans-serif;
        padding: 20px;
        max-width: 900px;
        margin: 0 auto;
        color: #333;
        line-height: 1.5;
      }
      .header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        margin-bottom: 30px;
        padding-bottom: 20px;
        border-bottom: 2px solid #22c55e;
      }
      .company-info h1 {
        color: #22c55e;
        font-size: 28px;
        margin-bottom: 5px;
      }
      .company-info p {
        color: #666;
        font-size: 14px;
      }
      .order-info { text-align: right; }
      .order-info h2 {
        font-size: 24px;
        color: #333;
        margin-bottom: 10px;
      }
      .order-info p {
        font-size: 14px;
        color: #666;
      }
      .order-number {
        font-weight: bold;
        color: #22c55e;
        font-size: 16px;
      }
      .status-badge {
        display: inline-block;
        padding: 4px 12px;
        border-radius: 20px;
        font-size: 12px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        margin-top: 5px;
      }
      .status-badge.pending {
        background: #fef3c7;
        color: #92400e;
      }
      .status-badge.confirmed {
        background: #dbeafe;
        color: #1e40af;
      }
      .status-badge.processing {
        background: #f3e8ff;
        color: #6b21a8;
      }
      .status-badge.delivered,
      .status-badge.completed {
        background: #dcfce7;
        color: #166534;
      }
      .status-badge.cancelled {
        background: #fee2e2;
        color: #991b1b;
      }
      .addresses {
        display: flex;
        justify-content: space-between;
        margin-bottom: 30px;
        gap: 40px;
      }
      .address { flex: 1; }
      .address h3 {
        font-size: 12px;
        color: #999;
        text-transform: uppercase;
        letter-spacing: 1px;
        margin-bottom: 10px;
      }
      .address p {
        font-size: 14px;
        line-height: 1.6;
      }
      .address .name {
        font-weight: bold;
        font-size: 16px;
        color: #333;
      }
      .order-details {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 20px;
        margin-bottom: 30px;
        background: #f8f9fa;
        padding: 20px;
        border-radius: 8px;
      }
      .detail-item {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 8px 0;
        border-bottom: 1px solid #eee;
      }
      .detail-label {
        font-size: 14px;
        color: #666;
      }
      .detail-value {
        font-size: 14px;
        font-weight: 500;
        text-align: right;
      }
      .items-table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 20px;
      }
      .items-table th {
        background: #f8f9fa;
        padding: 12px;
        text-align: left;
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: #666;
        border-bottom: 2px solid #eee;
      }
      .items-table td {
        padding: 12px;
        border-bottom: 1px solid #eee;
        font-size: 14px;
        vertical-align: top;
      }
      .items-table .sku {
        color: #999;
        font-size: 12px;
      }
      .items-table .meta {
        color: #666;
        font-size: 12px;
        margin-top: 4px;
      }
      .items-table .amount {
        text-align: right;
        font-weight: 500;
        white-space: nowrap;
      }
      .items-table .qty {
        text-align: center;
        white-space: nowrap;
      }
      .totals {
        margin-left: auto;
        width: 320px;
        margin-top: 20px;
      }
      .totals-row {
        display: flex;
        justify-content: space-between;
        padding: 8px 0;
        font-size: 14px;
      }
      .totals-row.total {
        font-size: 18px;
        font-weight: bold;
        border-top: 2px solid #333;
        padding-top: 15px;
        margin-top: 10px;
      }
      .totals-row.total .value {
        color: #22c55e;
      }
      .order-status {
        margin-top: 30px;
        padding: 15px;
        border-radius: 8px;
        text-align: center;
        font-weight: 600;
      }
      .order-status.confirmed {
        background: #dbeafe;
        color: #1e40af;
        border: 2px solid #3b82f6;
      }
      .order-status.processing {
        background: #f3e8ff;
        color: #6b21a8;
        border: 2px solid #8b5cf6;
      }
      .order-status.delivered,
      .order-status.completed {
        background: #dcfce7;
        color: #166534;
        border: 2px solid #22c55e;
      }
      .order-status.pending {
        background: #fef3c7;
        color: #92400e;
        border: 2px solid #f59e0b;
      }
      .order-status.cancelled {
        background: #fee2e2;
        color: #991b1b;
        border: 2px solid #ef4444;
      }
      .footer {
        margin-top: 40px;
        padding-top: 20px;
        border-top: 1px solid #eee;
        text-align: center;
        color: #999;
        font-size: 12px;
      }
      .notes {
        margin-top: 20px;
        padding: 15px;
        background: #f8f9fa;
        border-radius: 8px;
        font-size: 14px;
      }
      .notes h4 {
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: #666;
        margin-bottom: 8px;
      }
      @media print {
        body { padding: 0; }
        .no-print { display: none; }
      }
      .print-button {
        position: fixed;
        top: 20px;
        right: 20px;
        background: #22c55e;
        color: white;
        border: none;
        padding: 12px 24px;
        border-radius: 8px;
        font-size: 14px;
        cursor: pointer;
        box-shadow: 0 2px 8px rgba(0,0,0,0.1);
      }
      .print-button:hover {
        background: #16a34a;
      }
      .customer-type {
        display: inline-block;
        padding: 2px 8px;
        background: #e5e7eb;
        border-radius: 4px;
        font-size: 12px;
        text-transform: capitalize;
        margin-left: 8px;
      }
    </style>
  </head>
  <body>
    <button class="print-button no-print" onclick="window.print()">Print Order</button>

    <div class="header">
      <div class="company-info">
        <h1>Jallow's Fruits</h1>
        <p>Quality Fresh Produce</p>
        <p>Banjul, The Gambia</p>
        <p>Tel: +220 2636118 / 7053641</p>
      </div>
      <div class="order-info">
        <h2>ORDER</h2>
        <p class="order-number">${order.orderNumber}</p>
        <p>Created: ${orderDate}</p>
        ${employeeName ? `<p style="font-style: italic; margin-top: 8px;">Created by: ${employeeName}</p>` : ""}
        <div class="status-badge ${order.status}">
          ${order.status.toUpperCase()}
        </div>
      </div>
    </div>

    <div class="addresses">
      <div class="address">
        <h3>Customer</h3>
        <p class="name">
          ${customer?.name || "Customer"}
          <span class="customer-type">${customer?.type || "retail"}</span>
        </p>
        ${customer?.address ? `<p>${customer.address}</p>` : ""}
        ${customer?.phone ? `<p>Tel: ${customer.phone}</p>` : ""}
        ${customer?.email ? `<p>${customer.email}</p>` : ""}
      </div>

      ${order.deliveryAddress ? `
      <div class="address">
        <h3>Delivery Address</h3>
        <p>${order.deliveryAddress}</p>
      </div>
      ` : ""}
    </div>

    <div class="order-details">
      <div class="detail-item">
        <span class="detail-label">Order Number</span>
        <span class="detail-value">${order.orderNumber}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">Status</span>
        <span class="detail-value">${order.status.charAt(0).toUpperCase() + order.status.slice(1)}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">Scheduled Date</span>
        <span class="detail-value">${scheduledDate}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">Created</span>
        <span class="detail-value">${orderDate}</span>
      </div>
      ${order.saleId ? `
      <div class="detail-item">
        <span class="detail-label">Converted to Sale</span>
        <span class="detail-value" style="color: #22c55e;">Yes</span>
      </div>
      ` : ""}
    </div>

    <table class="items-table">
      <thead>
        <tr>
          <th style="width: 42%">Product</th>
          <th class="qty" style="width: 18%">Sold</th>
          <th class="amount" style="width: 18%">Unit Price</th>
          <th class="amount" style="width: 22%">Total</th>
        </tr>
      </thead>
      <tbody>
        ${itemsWithProducts
          .map((item) => {
            const saleQty = parseFloat(item.saleQuantity || item.quantity || "0") || 0;
            const stockQty = parseFloat(item.quantity || "0") || 0;
            const methodName = (item.salesMethodName || "unit")
              .replace(/_/g, " ")
              .replace(/\b\w/g, (char) => char.toUpperCase());

            return `
              <tr>
                <td>
                  <div>${item.productName}</div>
                  <div class="sku">${item.productSku} â€¢ ${item.unit}</div>
                  <div class="meta">
                    Method: ${methodName}
                    ${saleQty !== stockQty ? `<br>Stock Deduction: ${stockQty}` : ""}
                  </div>
                </td>
                <td class="qty">${saleQty} ${methodName}</td>
                <td class="amount">GMD ${parseFloat(item.unitPrice).toFixed(2)}</td>
                <td class="amount">GMD ${parseFloat(item.totalPrice).toFixed(2)}</td>
              </tr>
            `;
          })
          .join("")}
      </tbody>
    </table>

    <div class="totals">
      <div class="totals-row total">
        <span>Total Amount</span>
        <span class="value">GMD ${parseFloat(order.totalAmount).toFixed(2)}</span>
      </div>
    </div>

    <div class="order-status ${order.status}">
      ORDER ${order.status.toUpperCase()}
    </div>

    ${order.deliveryNotes ? `
    <div class="notes">
      <h4>Delivery Notes</h4>
      <p>${order.deliveryNotes}</p>
    </div>
    ` : ""}

    ${order.notes ? `
    <div class="notes">
      <h4>Order Notes</h4>
      <p>${order.notes}</p>
    </div>
    ` : ""}

    <div class="footer">
      <p>Thank you for your business!</p>
      <p>Jallow's Fruits - Fresh Produce Importers & Distributors</p>
      <p style="margin-top: 10px; font-size: 11px; color: #666;">
        This is an order confirmation. Please contact us for any changes.
      </p>
    </div>
  </body>
  </html>
`;
      res.setHeader("Content-Type", "text/html");
      res.send(html);
    } catch (error) {
      console.error("Order print error:", error);
      res.status(500).json({ message: "Failed to generate order print" });
    }
  });

  // Order PDF Export (Optional)
  app.get("/api/orders/:id/pdf", requireAuth, async (req, res) => {
    try {
      const order = await storage.getOrderWithDetails(parseInt(req.params.id));
      if (!order) {
        return res.status(404).json({ message: "Order not found" });
      }

      // You can implement PDF generation here similar to sales
      // For now, redirect to HTML print version
      res.redirect(`/api/orders/${req.params.id}/print`);
    } catch (error) {
      console.error("Order PDF error:", error);
      res.status(500).json({ message: "Failed to generate PDF" });
    }
  });

 // Notifications
  app.get("/api/notifications", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = currentUser ? await resolveRequestedShopId(req, currentUser) : undefined;
      const notifications = await storage.getUserNotifications(req.session.userId!, shopScope);
      res.json(notifications);
    } catch (error) {
      console.error("Get notifications error:", error);
      res.status(500).json({ message: "Failed to get notifications" });
    }
  });

  app.patch("/api/notifications/:id/read", requireAuth, async (req, res) => {
    try {
      await storage.markNotificationReadForUser(parseInt(req.params.id), req.session.userId!);
      res.json({ message: "Notification marked as read" });
    } catch (error) {
      console.error("Mark notification read error:", error);
      res.status(500).json({ message: "Failed to update notification" });
    }
  });

  app.patch("/api/notifications/read-all", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = currentUser ? await resolveRequestedShopId(req, currentUser) : undefined;
      await storage.markAllNotificationsReadForUser(req.session.userId!, shopScope);
      res.json({ message: "All notifications marked as read" });
    } catch (error) {
      console.error("Mark all notifications read error:", error);
      res.status(500).json({ message: "Failed to update notifications" });
    }
  });

  app.delete("/api/notifications/:id", requireAuth, async (req, res) => {
    try {
      await storage.deleteNotification(parseInt(req.params.id), req.session.userId!);
      res.json({ message: "Notification deleted" });
    } catch (error) {
      console.error("Delete notification error:", error);
      res.status(500).json({ message: "Failed to delete notification" });
    }
  });

// ============================================
// SETTLEMENTS ROUTES - IMPROVED VERSION
// ============================================

// Utility function for date validation
const validateSettlementDates = (from: string, to: string) => {
  const fromDate = new Date(from);
  const toDate = new Date(to);

  if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
    return { valid: false, message: "Invalid date format" };
  }

  if (fromDate > toDate) {
    return { valid: false, message: "From date cannot be after to date" };
  }

  // Limit to maximum 365 days
  const maxDays = 365;
  const diffTime = Math.abs(toDate.getTime() - fromDate.getTime());
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays > maxDays) {
    return { valid: false, message: `Date range cannot exceed ${maxDays} days` };
  }

  return { valid: true, fromDate, toDate };
};

// Get settlements summary
app.get("/api/settlements", requireAuth, async (req, res) => {
  try {
    const { userId, from, to, shopId } = req.query;
    const currentUser = await storage.getUser(req.session.userId!);

    if (!currentUser) {
      return res.status(401).json({ message: "User not found" });
    }

    // Determine which user and branch data to show
    let filterUserId: number | undefined;
    let filterShopId: number | undefined;
    if (isAdminLikeRole(currentUser.role)) {
      filterUserId = userId && userId !== "all" ? parseInt(userId as string) : undefined;
      filterShopId = shopId && shopId !== "all" ? parseInt(shopId as string, 10) : undefined;
    } else {
      filterUserId = req.session.userId;
      filterShopId = currentUser.shopId ?? undefined;
    }

    // Parse dates with validation
        let fromDate: Date;
        let toDate: Date;
    
        if (from && to) {
          const validation = validateSettlementDates(from as string, to as string);
          if (!validation.valid) {
            return res.status(400).json({ message: validation.message });
          }
          fromDate = validation.fromDate!;
          toDate = validation.toDate!;
    } else {
      // Default to last 30 days
      fromDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      toDate = new Date();
    }

    if (fromDate && toDate) {
      fromDate.setHours(0, 0, 0, 0);
      toDate.setHours(23, 59, 59, 999);
    }

    // Get basic summary
    const summary = await storage.getUserSettlementSummary(filterUserId, fromDate, toDate, filterShopId);

    if (!summary) {
      return res.status(404).json({ message: "Settlement data not found" });
    }

    // Calculate metrics
    const collectionRate = summary.sales.total > 0 
      ? (summary.sales.collected / summary.sales.total) * 100 
      : 0;

    const approvalRate = summary.expenses.total > 0 
      ? (summary.expenses.approved / summary.expenses.total) * 100 
      : 0;

    const avgTransaction = summary.sales.count > 0 
      ? summary.sales.total / summary.sales.count 
      : 0;

    const enhancedSummary = {
      ...summary,
      metrics: {
        collectionRate: parseFloat(collectionRate.toFixed(2)),
        approvalRate: parseFloat(approvalRate.toFixed(2)),
        avgTransaction: parseFloat(avgTransaction.toFixed(2)),
        outstandingPercentage: summary.sales.total > 0 
          ? parseFloat(((summary.sales.outstanding / summary.sales.total) * 100).toFixed(2)) 
          : 0,
        pendingPercentage: summary.expenses.total > 0 
          ? parseFloat(((summary.expenses.pending / summary.expenses.total) * 100).toFixed(2)) 
          : 0,
      }
    };

    res.json(enhancedSummary);
  } catch (error) {
    console.error("Settlement error:", error);
    res.status(500).json({ 
      message: "Failed to get settlement data", 
      error: (error as Error).message 
    });
  }
});

// Get settlements details
app.get("/api/settlements/details", requireAuth, async (req, res) => {
  try {
    const { userId, from, to, shopId } = req.query;
    const currentUser = await storage.getUser(req.session.userId!);

    if (!currentUser) {
      return res.status(401).json({ message: "User not found" });
    }

    // Determine which user and branch data to show
    let filterUserId: number | undefined;
    let filterShopId: number | undefined;
    if (isAdminLikeRole(currentUser.role)) {
      filterUserId = userId && userId !== "all" ? parseInt(userId as string) : undefined;
      filterShopId = shopId && shopId !== "all" ? parseInt(shopId as string, 10) : undefined;
    } else {
      filterUserId = req.session.userId;
      filterShopId = currentUser.shopId ?? undefined;
    }

    // Parse dates with validation
    let fromDate: Date;
    let toDate: Date;

    if (from && to) {
      const validation = validateSettlementDates(from as string, to as string);
      if (!validation.valid) {
        return res.status(400).json({ message: validation.message });
      }
      fromDate = validation.fromDate!;
      toDate = validation.toDate!;
    } else {
      // Default to last 30 days
      fromDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      toDate = new Date();
    }

    if (fromDate && toDate) {
      fromDate.setHours(0, 0, 0, 0);
      toDate.setHours(23, 59, 59, 999);
    }

    const details = await storage.getSettlementDetails(filterUserId, fromDate, toDate, filterShopId);

    res.json(details || []);
  } catch (error) {
    console.error("Settlement details error:", error);
    res.status(500).json({ 
      message: "Failed to get settlement details", 
      error: (error as Error).message 
    });
  }
});

// Save settlement notes
app.post("/api/settlements/notes", requireAuth, async (req, res) => {
  try {
    const { userId, from, to, notes, shopId } = req.body;

    const currentUser = await storage.getUser(req.session.userId!);
    if (!currentUser) {
      return res.status(401).json({ message: "User not found" });
    }

    // Validate required fields
    if (!from || !to) {
      return res.status(400).json({ message: "From and to dates are required" });
    }

    if (notes !== undefined && typeof notes !== 'string') {
      return res.status(400).json({ message: "Notes must be a string" });
    }

    // Determine target user
    const targetUserId = isAdminLikeRole(currentUser.role) && userId ? parseInt(userId) : req.session.userId!;
    const targetShopId = isAdminLikeRole(currentUser.role)
      ? (shopId && shopId !== "all" ? Number(shopId) : undefined)
      : (currentUser.shopId ?? undefined);

    // Validate dates
    const validation = validateSettlementDates(from, to);
    if (!validation.valid) {
      return res.status(400).json({ message: validation.message });
    }

    // Save notes
    await storage.addSettlementNotes(targetUserId, from, to, notes || "", targetShopId);

    // Log activity
    await logActivity(
      req.session.userId!, 
      "added settlement notes", 
      "settlement", 
      undefined, 
      `Notes for ${from} to ${to}`, 
      req.ip
    );

    res.json({ 
      message: "Notes saved successfully",
      userId: targetUserId,
      from,
      to,
      notes
    });
  } catch (error) {
    console.error("Save settlement notes error:", error);
    res.status(500).json({ 
      message: "Failed to save notes", 
      error: (error as Error).message 
    });
  }
});

// Get settlement notes
app.get("/api/settlements/notes", requireAuth, async (req, res) => {
  try {
    const { userId, from, to, shopId } = req.query;

    const currentUser = await storage.getUser(req.session.userId!);
    if (!currentUser) {
      return res.status(401).json({ message: "User not found" });
    }

    if (!from || !to) {
      return res.status(400).json({ message: "From and to dates are required" });
    }

    // Determine target user
    const targetUserId = isAdminLikeRole(currentUser.role) && userId && userId !== "all" 
      ? parseInt(userId as string) 
      : req.session.userId!;
    const targetShopId = isAdminLikeRole(currentUser.role)
      ? (shopId && shopId !== "all" ? Number(shopId) : undefined)
      : (currentUser.shopId ?? undefined);

    // Validate dates
    const validation = validateSettlementDates(from as string, to as string);
    if (!validation.valid) {
      return res.status(400).json({ message: validation.message });
    }

    const notes = await storage.getSettlementNotes(targetUserId, from as string, to as string, targetShopId);

    res.json({ 
      notes: notes || "",
      userId: targetUserId,
      from,
      to
    });
  } catch (error) {
    console.error("Get settlement notes error:", error);
    res.status(500).json({ 
      message: "Failed to get notes", 
      error: (error as Error).message 
    });
  }
});

// Settlement reconciliation (GET - for checking status)
app.get("/api/settlements/reconcile", requireAuth, async (req, res) => {
  try {
    const { userId, from, to, shopId } = req.query;

    const currentUser = await storage.getUser(req.session.userId!);
    if (!currentUser) {
      return res.status(401).json({ message: "User not found" });
    }

    // Determine target user and branch
    const targetUserId = isAdminLikeRole(currentUser.role) && userId && userId !== "all" 
      ? parseInt(userId as string) 
      : req.session.userId!;
    const targetShopId = isAdminLikeRole(currentUser.role)
      ? (shopId && shopId !== "all" ? Number(shopId) : undefined)
      : (currentUser.shopId ?? undefined);

    // Parse dates with validation
    let fromDate: Date;
    let toDate: Date;

    if (from && to) {
      const validation = validateSettlementDates(from as string, to as string);
      if (!validation.valid) {
        return res.status(400).json({ message: validation.message });
      }
      fromDate = validation.fromDate!;
      toDate = validation.toDate!;
    } else {
      // Default to last 30 days
      fromDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      toDate = new Date();
    }

    fromDate.setHours(0, 0, 0, 0);
    toDate.setHours(23, 59, 59, 999);

    // Get reconciliation status
    const reconciliationStatus = await storage.reconcileSettlement(targetUserId, fromDate, toDate, targetShopId);

    res.json({
      message: "Reconciliation status fetched successfully",
      status: reconciliationStatus,
      timestamp: new Date().toISOString(),
      period: {
        from: fromDate.toISOString(),
        to: toDate.toISOString()
      },
      userId: targetUserId
    });
  } catch (error) {
    console.error("Settlement reconcile error:", error);
    res.status(500).json({ 
      message: "Failed to reconcile settlement", 
      error: (error as Error).message 
    });
  }
});

// Settlement reconciliation (POST - for marking as reconciled)
app.post("/api/settlements/reconcile", requireAuth, async (req, res) => {
  try {
    if (!(await requireActionPermission(req, res, "settlements.create"))) return;
    const { userId, from, to, shopId } = req.body;

    const currentUser = await storage.getUser(req.session.userId!);
    if (!currentUser) {
      return res.status(401).json({ message: "User not found" });
    }

    if (!from || !to) {
      return res.status(400).json({ message: "From and to dates are required" });
    }

    // Determine target user and branch
    const targetUserId = isAdminLikeRole(currentUser.role) && userId ? parseInt(userId) : req.session.userId!;
    const targetShopId = isAdminLikeRole(currentUser.role)
      ? (shopId && shopId !== "all" ? Number(shopId) : undefined)
      : (currentUser.shopId ?? undefined);

    // Parse dates with validation
    const validation = validateSettlementDates(from, to);
    if (!validation.valid) {
      return res.status(400).json({ message: validation.message });
    }

    const fromDate = validation.fromDate;
    const toDate = validation.toDate;

    fromDate.setHours(0, 0, 0, 0);
    toDate.setHours(23, 59, 59, 999);

    // Get reconciliation status
    const reconciliationStatus = await storage.reconcileSettlement(targetUserId, fromDate, toDate, targetShopId);

    // Create activity log for marking as reconciled
    await logActivity(
      req.session.userId!,
      "marked settlement as reconciled",
      "settlement",
      undefined,
      JSON.stringify({
        userId: targetUserId,
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        status: reconciliationStatus,
        reconciledAt: new Date().toISOString()
      }),
      req.ip
    );

    res.json({
      message: "Settlement marked as reconciled successfully",
      status: reconciliationStatus,
      timestamp: new Date().toISOString(),
      reconciledBy: {
        id: currentUser.id,
        name: `${currentUser.firstName} ${currentUser.lastName}`,
        email: currentUser.email
      },
      period: {
        from: fromDate.toISOString(),
        to: toDate.toISOString()
      },
      userId: targetUserId
    });
  } catch (error) {
    console.error("Settlement reconcile error:", error);
    res.status(500).json({ 
      message: "Failed to reconcile settlement", 
      error: (error as Error).message 
    });
  }
});


// Advanced settlement summary used by the Settlements page cash accountability panel
app.get("/api/settlements/advanced-summary", requireAuth, async (req, res) => {
  try {
    const { userId, shopId, from, to, settlementType, openingFloat } = req.query;
    const currentUser = await storage.getUser(req.session.userId!);

    if (!currentUser) {
      return res.status(401).json({ message: "User not found" });
    }

    if (!from || !to) {
      return res.status(400).json({ message: "From and to dates are required" });
    }

    const validation = validateSettlementDates(from as string, to as string);
    if (!validation.valid) {
      return res.status(400).json({ message: validation.message });
    }

    let filterUserId: number | undefined;
    let filterShopId: number | undefined;
    if (isAdminLikeRole(currentUser.role)) {
      filterUserId = userId && userId !== "all" ? parseInt(userId as string, 10) : undefined;
      filterShopId = shopId && shopId !== "all" ? parseInt(shopId as string, 10) : undefined;
    } else {
      filterUserId = req.session.userId!;
      filterShopId = currentUser.shopId ?? undefined;
    }

    const existingSettlements = await storage.getAdvancedSettlements(targetUserId, targetShopId);
    const hasLockedSettlement = existingSettlements.some((settlement: any) => {
      const existingFrom = new Date(settlement.periodFrom);
      const existingTo = new Date(settlement.periodTo);
      const sameStart = existingFrom.toISOString().slice(0, 10) === (validation.fromDate as Date).toISOString().slice(0, 10);
      const sameEnd = existingTo.toISOString().slice(0, 10) === (validation.toDate as Date).toISOString().slice(0, 10);
      return sameStart && sameEnd && settlement.status === "approved";
    });

    if (hasLockedSettlement) {
      return res.status(409).json({
        message: "This settlement period is already approved and locked. Create a new period or ask an admin to review the existing settlement.",
      });
    }

    const type = ["daily", "weekly", "monthly"].includes(String(settlementType))
      ? (settlementType as "daily" | "weekly" | "monthly")
      : "daily";
    const floatValue = Number(openingFloat || 0);

    const summary = await storage.getAdvancedSettlementSummary(
      filterUserId,
      validation.fromDate,
      validation.toDate,
      type,
      Number.isFinite(floatValue) ? floatValue : 0,
      filterShopId,
    );

    res.json(summary);
  } catch (error) {
    console.error("Advanced settlement summary error:", error);
    res.status(500).json({
      message: "Failed to load advanced settlement summary",
      error: (error as Error).message,
    });
  }
});

// Saved advanced cash settlements list
app.get("/api/settlements/advanced", requireAuth, async (req, res) => {
  try {
    const { userId, shopId } = req.query;
    const currentUser = await storage.getUser(req.session.userId!);

    if (!currentUser) {
      return res.status(401).json({ message: "User not found" });
    }

    let filterUserId: number | undefined;
    let filterShopId: number | undefined;
    if (isAdminLikeRole(currentUser.role)) {
      filterUserId = userId && userId !== "all" ? parseInt(userId as string, 10) : undefined;
      filterShopId = shopId && shopId !== "all" ? parseInt(shopId as string, 10) : undefined;
    } else {
      filterUserId = req.session.userId!;
      filterShopId = currentUser.shopId ?? undefined;
    }

    const settlements = await storage.getAdvancedSettlements(filterUserId, filterShopId);
    res.json(settlements);
  } catch (error) {
    console.error("Advanced settlements list error:", error);
    res.status(500).json({
      message: "Failed to load saved settlements",
      error: (error as Error).message,
    });
  }
});

// Submit/save advanced cash settlement
app.post("/api/settlements/advanced", requireAuth, async (req, res) => {
  try {
    if (!(await requireActionPermission(req, res, "settlements.create"))) return;
    const {
      userId,
      shopId,
      from,
      to,
      settlementType,
      openingFloat,
      actualCashCounted,
      cashHandedOver,
      notes,
      varianceReason,
      denominationBreakdown,
      status,
    } = req.body;

    const currentUser = await storage.getUser(req.session.userId!);
    if (!currentUser) {
      return res.status(401).json({ message: "User not found" });
    }

    if (!from || !to) {
      return res.status(400).json({ message: "From and to dates are required" });
    }

    const validation = validateSettlementDates(from, to);
    if (!validation.valid) {
      return res.status(400).json({ message: validation.message });
    }

    let targetUserId: number | undefined;
    let targetShopId: number | undefined;
    if (isAdminLikeRole(currentUser.role)) {
      targetUserId = userId && userId !== "all" ? Number(userId) : undefined;
      targetShopId = shopId && shopId !== "all" ? Number(shopId) : undefined;
    } else {
      targetUserId = req.session.userId!;
      targetShopId = currentUser.shopId ?? undefined;
    }

    if (!targetShopId || !Number.isInteger(targetShopId) || targetShopId <= 0) {
      return res.status(400).json({ message: "Please select a specific shop/branch before creating a settlement." });
    }

    if (targetUserId !== undefined && (!Number.isInteger(targetUserId) || targetUserId <= 0)) {
      return res.status(400).json({ message: "Invalid user selected for settlement" });
    }

    if (targetUserId !== undefined) {
      const targetUser = await storage.getUser(targetUserId);
      if (!targetUser || !targetUser.isActive) {
        return res.status(400).json({ message: "Selected staff member is not active or does not exist." });
      }

      if (targetUser.shopId !== targetShopId) {
        return res.status(400).json({
          message: "Selected staff member does not belong to the selected shop/branch. Please choose staff from the active branch.",
        });
      }
    }

    const existingSettlements = await storage.getAdvancedSettlements(targetUserId, targetShopId);
    const hasLockedSettlement = existingSettlements.some((settlement: any) => {
      const existingFrom = new Date(settlement.periodFrom);
      const existingTo = new Date(settlement.periodTo);
      const sameStart = existingFrom.toISOString().slice(0, 10) === (validation.fromDate as Date).toISOString().slice(0, 10);
      const sameEnd = existingTo.toISOString().slice(0, 10) === (validation.toDate as Date).toISOString().slice(0, 10);
      return sameStart && sameEnd && settlement.status === "approved";
    });

    if (hasLockedSettlement) {
      return res.status(409).json({
        message: "This settlement period is already approved and locked. Create a new period or ask an admin to review the existing settlement.",
      });
    }

    const type = ["daily", "weekly", "monthly"].includes(String(settlementType))
      ? (settlementType as "daily" | "weekly" | "monthly")
      : "daily";
    const openingFloatNumber = Number(openingFloat || 0);
    const denominationTotal = (() => {
      if (!denominationBreakdown || typeof denominationBreakdown !== "object") return 0;
      const valueOf = (key: string) => Number((denominationBreakdown as any)[key] || 0);
      return valueOf("d200") * 200 + valueOf("d100") * 100 + valueOf("d50") * 50 + valueOf("d25") * 25 + valueOf("d20") * 20 + valueOf("d10") * 10 + valueOf("d5") * 5 + valueOf("coins");
    })();
    const actualCashNumber = Number(actualCashCounted || 0) || denominationTotal;
    const cashHandedOverNumber = Number(cashHandedOver || 0) || actualCashNumber;

    const summary = await storage.getAdvancedSettlementSummary(
      targetUserId,
      validation.fromDate,
      validation.toDate,
      type,
      Number.isFinite(openingFloatNumber) ? openingFloatNumber : 0,
      targetShopId,
    );

    const variance = actualCashNumber - Number(summary.cashAccountability.expectedCash || 0);
    const referenceNumber = `SET-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Date.now().toString().slice(-6)}`;

    const savedStatus = ["draft", "submitted", "approved", "rejected", "adjusted"].includes(String(status))
      ? (status as "draft" | "submitted" | "approved" | "rejected" | "adjusted")
      : "submitted";

    const settlement = await storage.createAdvancedSettlement({
      userId: targetUserId || null,
      shopId: targetShopId || null,
      settlementType: type,
      status: savedStatus,
      periodFrom: validation.fromDate as Date,
      periodTo: validation.toDate as Date,
      openingFloat: String(summary.cashAccountability.openingFloat || 0),
      cashSales: String(summary.cashAccountability.cashSales || 0),
      cashPaymentsReceived: String(summary.cashAccountability.cashPaymentsReceived || 0),
      cashExpenses: String(summary.cashAccountability.cashExpenses || 0),
      supplierCashPayments: String(summary.cashAccountability.supplierCashPayments || 0),
      expectedCash: String(summary.cashAccountability.expectedCash || 0),
      actualCashCounted: String(Number.isFinite(actualCashNumber) ? actualCashNumber : 0),
      cashHandedOver: String(Number.isFinite(cashHandedOverNumber) ? cashHandedOverNumber : 0),
      variance: String(Number.isFinite(variance) ? variance : 0),
      totalNonCashCollections: String(summary.cashAccountability.totalNonCashCollections || 0),
      totalOutstanding: String(summary.totals.outstanding || 0),
      paymentBreakdownJson: JSON.stringify(summary.paymentBreakdown || {}),
      denominationBreakdownJson: denominationBreakdown ? JSON.stringify({ ...denominationBreakdown, total: denominationTotal }) : null,
      notes: notes || null,
      varianceReason: varianceReason || null,
      submittedBy: req.session.userId!,
      submittedAt: new Date(),
      approvedBy: null,
      approvedAt: null,
      approvalNotes: null,
      referenceNumber,
      lockedPeriod: false,
    });

    await logActivity(
      req.session.userId!,
      "submitted cash settlement",
      "cash_settlement",
      settlement.id,
      `Settlement ${referenceNumber} for ${from} to ${to}; expected ${summary.cashAccountability.expectedCash}; counted ${actualCashNumber}; variance ${variance}`,
      req.ip,
    );

    res.status(201).json(settlement);
  } catch (error) {
    console.error("Create advanced settlement error:", error);
    res.status(500).json({
      message: "Failed to save advanced settlement",
      error: (error as Error).message,
    });
  }
});

// Approve, reject, or adjust a saved cash settlement
app.post("/api/settlements/advanced/:id/approve", requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status, approvalNotes } = req.body;

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "Invalid settlement id" });
    }

    if (!["approved", "rejected", "adjusted"].includes(String(status))) {
      return res.status(400).json({ message: "Status must be approved, rejected, or adjusted" });
    }

    const existing = await storage.getAdvancedSettlementById(id);
    if (!existing) {
      return res.status(404).json({ message: "Settlement not found" });
    }

    const updateStatus = status as "approved" | "rejected" | "adjusted";
    const updated = await storage.updateAdvancedSettlementStatus(
      id,
      updateStatus,
      req.session.userId!,
      approvalNotes || undefined,
    );

    await logActivity(
      req.session.userId!,
      `${status} cash settlement`,
      "cash_settlement",
      id,
      approvalNotes || undefined,
      req.ip,
    );

    res.json(updated);
  } catch (error) {
    console.error("Approve advanced settlement error:", error);
    res.status(500).json({
      message: "Failed to update advanced settlement",
      error: (error as Error).message,
    });
  }
});

// Settlement export
app.get("/api/settlements/export", requireAuth, async (req, res) => {
  try {
    const { format, userId, from, to, shopId } = req.query;

    if (!format || (format !== 'csv' && format !== 'pdf')) {
      return res.status(400).json({ message: "Valid format (csv or pdf) is required" });
    }

    const currentUser = await storage.getUser(req.session.userId!);
    if (!currentUser) {
      return res.status(401).json({ message: "User not found" });
    }

    if (!from || !to) {
      return res.status(400).json({ message: "From and to dates are required for export" });
    }

    // Validate dates
    const validation = validateSettlementDates(from as string, to as string);
    if (!validation.valid) {
      return res.status(400).json({ message: validation.message });
    }

    // Determine which user and branch data to show
    let filterUserId: number | undefined;
    let filterShopId: number | undefined;
    if (isAdminLikeRole(currentUser.role)) {
      filterUserId = userId && userId !== "all" ? parseInt(userId as string) : undefined;
      filterShopId = shopId && shopId !== "all" ? parseInt(shopId as string, 10) : undefined;
    } else {
      filterUserId = req.session.userId;
      filterShopId = currentUser.shopId ?? undefined;
    }

    const fromDate = validation.fromDate;
    const toDate = validation.toDate;

    fromDate.setHours(0, 0, 0, 0);
    toDate.setHours(23, 59, 59, 999);

    // Get settlement data
    const [summary, details] = await Promise.all([
      storage.getUserSettlementSummary(filterUserId, fromDate, toDate, filterShopId),
      storage.getSettlementDetails(filterUserId, fromDate, toDate, filterShopId)
    ]);

    if (!summary) {
      return res.status(404).json({ message: "No settlement data found for the specified period" });
    }

    if (format === "csv") {
      // Generate CSV
      const csvEscape = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
      const headers = ["Type", "Date", "Reference", "Description", "Amount (GMD)", "Status"];
      const csvRows = [headers.map(csvEscape).join(",")];

      details.forEach(row => {
        const date = new Date(row.date).toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric'
        });
        const values = [
          row.type.toUpperCase(),
          date,
          row.reference,
          row.description,
          Number(row.amount || 0).toFixed(2),
          row.status || "",
        ];
        csvRows.push(values.map(csvEscape).join(","));
      });

      // Add summary section
      csvRows.push("");
      csvRows.push("SUMMARY");
      csvRows.push("Metric,Count,Amount (GMD)");
      csvRows.push(["Total Sales", summary.sales.count.toString(), summary.sales.total.toFixed(2)].join(","));
      csvRows.push(["Collected", "", summary.sales.collected.toFixed(2)].join(","));
      csvRows.push(["Outstanding", "", summary.sales.outstanding.toFixed(2)].join(","));
      csvRows.push(["Total Payments", summary.payments.count.toString(), summary.payments.total.toFixed(2)].join(","));
      csvRows.push(["Total Expenses", summary.expenses.count.toString(), summary.expenses.total.toFixed(2)].join(","));
      csvRows.push(["Approved Expenses", "", summary.expenses.approved.toFixed(2)].join(","));
      csvRows.push(["Pending Expenses", "", summary.expenses.pending.toFixed(2)].join(","));
      csvRows.push(["Net Position", "", summary.netPosition.toFixed(2)].join(","));

      // Add user information if available
      if (summary.user) {
        csvRows.push("");
        csvRows.push("USER INFORMATION");
        csvRows.push(["Name", `${summary.user.firstName} ${summary.user.lastName}`].join(","));
        csvRows.push(["Email", summary.user.email].join(","));
      }

      const filename = `settlements-${from}-to-${to}-${Date.now()}.csv`;
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(csvRows.join("\n"));
    } else if (format === "pdf") {
      // Generate real PDF using Puppeteer
      const fromDisplay = new Date(from as string).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
      const toDisplay = new Date(to as string).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });

      const pdfBuffer = await generateSettlementsPDF(summary, details, fromDisplay, toDisplay);
      const filename = `settlements-${from}-to-${to}.pdf`;
      
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(pdfBuffer);
    } else {
      res.status(400).json({ message: "Invalid export format" });
    }
  } catch (error) {
    console.error("Settlement export error:", error);
    res.status(500).json({ 
      message: "Failed to export settlements", 
      error: (error as Error).message 
    });
  }
});

// Bulk approve expenses for settlement
app.post("/api/settlements/bulk-approve-expenses", requireAdmin, async (req, res) => {
  try {
    const { userId, from, to, expenseIds, shopId } = req.body;
    const currentUser = await storage.getUser(req.session.userId!);
    const filterShopId = isAdminLikeRole(currentUser?.role)
      ? (shopId && shopId !== "all" ? Number(shopId) : undefined)
      : (currentUser?.shopId ?? undefined);

    // Parse dates if provided
    let fromDate: Date | undefined;
    let toDate: Date | undefined;

    if (from && to) {
      const validation = validateSettlementDates(from, to);
      if (!validation.valid) {
        return res.status(400).json({ message: validation.message });
      }
      fromDate = validation.fromDate;
      toDate = validation.toDate;
      fromDate.setHours(0, 0, 0, 0);
      toDate.setHours(23, 59, 59, 999);
    }

    let approvedCount = 0;

    // If specific expense IDs provided
    if (expenseIds && Array.isArray(expenseIds)) {
      if (expenseIds.length === 0) {
        return res.status(400).json({ message: "No expense IDs provided" });
      }
      approvedCount = await storage.bulkApproveExpenses(expenseIds, req.session.userId!);
    } else {
      // Get all pending expenses for the user in date range
      const allExpenses = await storage.getAllExpenses(filterShopId);
      const expensesToApprove = allExpenses.filter(e => {
        const expenseDate = new Date(e.createdAt);
        const matchesUser = !userId || e.createdBy === parseInt(userId as string);
        const matchesDate = !fromDate || !toDate || (expenseDate >= fromDate && expenseDate <= toDate);
        return matchesUser && matchesDate && !e.isApproved;
      });

      if (expensesToApprove.length === 0) {
        return res.status(404).json({ message: "No pending expenses found for the specified criteria" });
      }

      const expenseIdsToApprove = expensesToApprove.map(e => e.id);
      approvedCount = await storage.bulkApproveExpenses(expenseIdsToApprove, req.session.userId!);
    }

    // Log activity
    await logActivity(
      req.session.userId!, 
      "bulk approved expenses", 
      "settlement", 
      undefined, 
      `Approved ${approvedCount} expenses`, 
      req.ip
    );

    // Get updated settlement summary
    let updatedSummary = null;
    if (fromDate && toDate) {
      const filterUserId = userId ? parseInt(userId as string) : undefined;
      updatedSummary = await storage.getUserSettlementSummary(filterUserId, fromDate, toDate, filterShopId);
    }

    res.json({
      message: `Successfully approved ${approvedCount} expenses`,
      approvedCount,
      summary: updatedSummary
    });
  } catch (error) {
    console.error("Bulk approve expenses error:", error);
    res.status(500).json({ 
      message: "Failed to bulk approve expenses", 
      error: (error as Error).message 
    });
  }
});

// Get settlement reconciliation summary
app.get("/api/settlements/reconciliation-summary", requireAuth, async (req, res) => {
  try {
    const { userId, from, to, shopId } = req.query;
    const currentUser = await storage.getUser(req.session.userId!);

    if (!currentUser) {
      return res.status(401).json({ message: "User not found" });
    }

    // Determine which user and branch data to show
    let filterUserId: number | undefined;
    let filterShopId: number | undefined;
    if (isAdminLikeRole(currentUser.role)) {
      filterUserId = userId && userId !== "all" ? parseInt(userId as string) : undefined;
      filterShopId = shopId && shopId !== "all" ? parseInt(shopId as string, 10) : undefined;
    } else {
      filterUserId = req.session.userId;
      filterShopId = currentUser.shopId ?? undefined;
    }

    // Parse dates with validation
    let fromDate: Date;
    let toDate: Date;

    if (from && to) {
      const validation = validateSettlementDates(from as string, to as string);
      if (!validation.valid) {
        return res.status(400).json({ message: validation.message });
      }
      fromDate = validation.fromDate!;
      toDate = validation.toDate!;
    } else {
      // Default to last 30 days
      fromDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      toDate = new Date();
    }

    fromDate.setHours(0, 0, 0, 0);
    toDate.setHours(23, 59, 59, 999);

    // Get both summary and reconciliation status
    const [summary, reconciliationStatus] = await Promise.all([
      storage.getUserSettlementSummary(filterUserId, fromDate, toDate, filterShopId),
      storage.reconcileSettlement(filterUserId, fromDate, toDate, filterShopId)
    ]);

    res.json({
      summary,
      reconciliationStatus,
      period: {
        from: fromDate.toISOString(),
        to: toDate.toISOString()
      },
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error("Reconciliation summary error:", error);
    res.status(500).json({ 
      message: "Failed to get reconciliation summary", 
      error: (error as Error).message 
    });
  }
});

// ============================================
// END OF SETTLEMENTS ROUTES
// ============================================

  // Activity Logs
  app.get("/api/activity-logs", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const logs = await storage.getAllActivityLogs({ includeBackDesk: isBackDeskRole(currentUser?.role) });
      res.json(logs);
    } catch (error) {
      res.status(500).json({ message: "Failed to get activity logs" });
    }
  });

  // Currency Rates (View: all authenticated users, Modify: admin only)
  app.get("/api/currency-rates", requireAuth, async (req, res) => {
    try {
      const rates = await storage.getAllCurrencyRates();
      res.json(rates);
    } catch (error) {
      res.status(500).json({ message: "Failed to get currency rates" });
    }
  });

  // Update individual currency rate manually
  app.put("/api/currency-rates/:currency", requireAdmin, async (req, res) => {
    try {
      const { currency } = req.params;
      const { rate } = req.body;

      if (!rate || isNaN(parseFloat(rate)) || parseFloat(rate) <= 0) {
        return res.status(400).json({ message: "Valid rate is required" });
      }

      const updatedRate = await storage.upsertCurrencyRate({
        fromCurrency: currency.toUpperCase(),
        toCurrency: "GMD",
        rate: rate.toString(),
      });

      await logActivity(req.session.userId, "updated currency rate", "currency_rate", updatedRate.id, `${currency} to ${rate} GMD`);

      res.json(updatedRate);
    } catch (error) {
      console.error("Update currency rate error:", error);
      res.status(500).json({ message: "Failed to update currency rate" });
    }
  });

  app.post("/api/currency-rates/refresh", requireAdmin, async (req, res) => {
    try {
      // Default rates for GMD (approximate rates)
      const defaultRates = [
        { fromCurrency: "USD", rate: "70.00" },
        { fromCurrency: "EUR", rate: "76.00" },
        { fromCurrency: "GBP", rate: "88.00" },
        { fromCurrency: "XOF", rate: "0.11" },
        { fromCurrency: "NGN", rate: "0.044" },
      ];

      for (const rate of defaultRates) {
        await storage.upsertCurrencyRate({
          fromCurrency: rate.fromCurrency,
          toCurrency: "GMD",
          rate: rate.rate,
        });
      }

      const rates = await storage.getAllCurrencyRates();
      res.json(rates);
    } catch (error) {
      res.status(500).json({ message: "Failed to refresh rates" });
    }
  });


function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function flattenReportRows(data: any): Record<string, any>[] {
  if (Array.isArray(data)) return data as Record<string, any>[];
  if (!data || typeof data !== "object") return [{ value: data ?? "" }];

  const rows: Record<string, any>[] = [];
  for (const [section, value] of Object.entries(data)) {
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        rows.push({ section, index: index + 1, ...(typeof item === "object" && item ? item : { value: item }) });
      });
    } else if (value && typeof value === "object") {
      rows.push({ section, ...(value as Record<string, any>) });
    } else {
      rows.push({ section, value });
    }
  }
  return rows;
}

function getReportHeaders(rows: Record<string, any>[]): string[] {
  if (!rows.length) return ["message"];
  return Array.from(rows.reduce((set, row) => {
    Object.keys(row).forEach((key) => set.add(key));
    return set;
  }, new Set<string>()));
}

function toCsv(rows: Record<string, any>[]): string {
  const safeRows = rows.length ? rows : [{ message: "No data available" }];
  const headers = getReportHeaders(safeRows);
  return [headers.map(sanitizeCsvCell).join(","), ...safeRows.map((row) => headers.map((header) => sanitizeCsvCell(row[header])).join(","))].join("\n");
}

function toExcelXml(rows: Record<string, any>[]): string {
  const safeRows = rows.length ? rows : [{ message: "No data available" }];
  const headers = getReportHeaders(safeRows);
  const xmlCell = (value: unknown, styleId = "") => {
    const safe = escapeHtml(String(value ?? ""));
    const style = styleId ? ` ss:StyleID="${styleId}"` : "";
    return `<Cell${style}><Data ss:Type="String">${safe}</Data></Cell>`;
  };
  const headerRow = `<Row>${headers.map((header) => xmlCell(header, "header")).join("")}</Row>`;
  const bodyRows = safeRows
    .map((row) => `<Row>${headers.map((header) => xmlCell(row[header])).join("")}</Row>`)
    .join("");

  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="header"><Font ss:Bold="1"/><Interior ss:Color="#D9EAD3" ss:Pattern="Solid"/></Style></Styles>
<Worksheet ss:Name="Report"><Table>${headerRow}${bodyRows}</Table></Worksheet>
</Workbook>`;
}

  // Reports routes
  app.get("/api/reports/stats", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const period = normalizeReportPeriod(req);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const stats = await storage.getSalesReportStats(period, shopScope);
      res.json(stats);
    } catch (error) {
      console.error("Error fetching report stats:", error);
      res.status(500).json({ error: "Failed to fetch report stats" });
    }
  });

  app.get("/api/reports/charts", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const period = normalizeReportPeriod(req);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const chartData = await storage.getChartData(period, shopScope);
      res.json(chartData);
    } catch (error) {
      console.error("Error fetching chart data:", error);
      res.status(500).json({ error: "Failed to fetch chart data" });
    }
  });

  app.get("/api/reports/orders", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const period = normalizeReportPeriod(req);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const ordersStats = await storage.getOrdersReportStats(period, shopScope);
      res.json(ordersStats);
    } catch (error) {
      console.error("Error fetching orders report:", error);
      res.status(500).json({ error: "Failed to fetch orders report" });
    }
  });

  app.get("/api/reports/conversion", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const period = normalizeReportPeriod(req);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const conversionStats = await storage.getOrderConversionStats(period, shopScope);
      res.json(conversionStats);
    } catch (error) {
      console.error("Error fetching conversion stats:", error);
      res.status(500).json({ error: "Failed to fetch conversion stats" });
    }
  });

  app.get("/api/reports/products", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const period = normalizeReportPeriod(req);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const productStats = await storage.getProductPerformanceStats(period, shopScope);
      res.json(productStats);
    } catch (error) {
      console.error("Error fetching product performance:", error);
      res.status(500).json({ error: "Failed to fetch product performance" });
    }
  });

  app.get("/api/reports/export/:type", requireAuth, async (req, res) => {
    try {
      if (!(await requireActionPermission(req, res, "reports.export"))) return;
      const { type } = req.params;
      const currentUser = await storage.getUser(req.session.userId!);
      const requestedFormat = String(req.query.format || "csv").toLowerCase();
      const format = ["csv", "pdf", "xlsx", "excel", "json"].includes(requestedFormat) ? requestedFormat : "csv";
      const period = normalizeReportPeriod(req);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      
      const exportData = await storage.exportReportData(
        type as any,
        format === "pdf" ? "pdf" : "csv",
        period,
        shopScope
      );
      
      const rows = flattenReportRows(exportData);
      const dateStamp = new Date().toISOString().split('T')[0];

      if (format === "csv") {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${type}_report_${period}_${dateStamp}.csv"`);
        res.send(toCsv(rows));
      } else if (format === "xlsx" || format === "excel") {
        res.setHeader("Content-Type", "application/vnd.ms-excel; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${type}_report_${period}_${dateStamp}.xls"`);
        res.send(toExcelXml(rows));
      } else if (format === "pdf") {
        // Generate real PDF using Puppeteer
        const pdfBuffer = await generateReportsPDF(type, period, Array.isArray(exportData) ? exportData : []);
        const filename = `${type}_report_${period}_${new Date().toISOString().split('T')[0]}.pdf`;
        
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.send(pdfBuffer);
      } else {
        res.json(rows);
      }
    } catch (error) {
      console.error("Error exporting report:", error);
      res.status(500).json({ error: "Failed to export report" });
    }
  });

  app.get("/api/admin/account-limits", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const totalUserLimit = await getAdminUserCreationLimit();
      const usersCreatedByMe = await countUsersCreatedByAdmin(req.session.userId!);
      const canCreateAdmins = isBackDeskRole(currentUser?.role) || await getAdminCanCreateAdmins();
      const adminAccountLimit = isBackDeskRole(currentUser?.role) ? null : await getAdminAdminCreationLimit();
      const adminAccountsCreatedByMe = await countAdminAccountsCreatedByAdmin(req.session.userId!);
      res.json({
        isOwner: isBackDeskRole(currentUser?.role),
        totalUserLimit: isBackDeskRole(currentUser?.role) ? null : totalUserLimit,
        usersCreatedByMe,
        canCreateAdmins,
        adminAccountLimit,
        adminAccountsCreatedByMe,
      });
    } catch (error) {
      console.error("Account limits error:", error);
      res.status(500).json({ message: "Failed to load account limits" });
    }
  });

  // User Management (Admin only)
  app.get("/api/users", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const users = await storage.getAllUsers();
      const visibleUsers = filterVisibleUsersForRole(currentUser?.role, users);
      const shopRows = await db.select().from(shops);
      const shopMap = new Map(shopRows.map((shop) => [shop.id, shop.name]));
      const sanitizedUsers = visibleUsers.map((item: any) => ({
        ...sanitizeUser(item),
        shopName: item.shopId ? shopMap.get(item.shopId) || null : null,
      }));
      res.json(sanitizedUsers);
    } catch (error) {
      res.status(500).json({ message: "Failed to get users" });
    }
  });

  app.get("/api/users/:id", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const user = await storage.getUser(parseInt(req.params.id));
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      if (!canUserManageTarget(currentUser?.role, user.role)) {
        return res.status(403).json({ message: "Access denied. You do not have permission to open this area." });
      }
      res.json(sanitizeUser(user));
    } catch (error) {
      res.status(500).json({ message: "Failed to get user" });
    }
  });

  app.post("/api/users", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const { email, password, firstName, lastName, role, phone, shopId } = req.body;

      if (!email || !password || !firstName || !lastName) {
        return res.status(400).json({ message: "Missing required fields" });
      }

      if (password.length < 6) {
        return res.status(400).json({ message: "Password must be at least 6 characters" });
      }

      const targetRole = role || "employee";
      if (!canRoleAssignTarget(currentUser?.role, targetRole)) {
        return res.status(403).json({ message: "You are not allowed to create this role." });
      }

      if (!isBackDeskRole(currentUser?.role)) {
        const totalLimit = await getAdminUserCreationLimit();
        const createdCount = await countUsersCreatedByAdmin(req.session.userId!);
        if (createdCount >= totalLimit) {
          return res.status(403).json({
            code: "USER_LIMIT_REACHED",
            message: `Account creation limit reached. You can create up to ${totalLimit} user account(s).`,
            limit: totalLimit,
            createdCount,
          });
        }

        if (targetRole === "admin") {
          const canCreateAdmins = await getAdminCanCreateAdmins();
          const adminLimit = await getAdminAdminCreationLimit();
          const adminsCreated = await countAdminAccountsCreatedByAdmin(req.session.userId!);
          if (!canCreateAdmins) {
            return res.status(403).json({
              code: "ADMIN_CREATION_DISABLED",
              message: "Your account is not allowed to create Administrator accounts.",
            });
          }
          if (adminsCreated >= adminLimit) {
            return res.status(403).json({
              code: "ADMIN_LIMIT_REACHED",
              message: `Administrator account limit reached. You can create up to ${adminLimit} Administrator account(s).`,
              limit: adminLimit,
              createdCount: adminsCreated,
            });
          }
        }
      }

      const existing = await storage.getUserByEmail(email);
      if (existing) {
        return res.status(400).json({ message: "Email already in use" });
      }

      const user = await storage.createUser({
        email,
        password,
        firstName,
        lastName,
        role: targetRole,
        phone: phone || null,
        shopId: shopId && shopId !== "none" ? Number(shopId) : null,
        createdBy: req.session.userId!,
        isActive: true,
      } as any);

      await logActivity(req.session.userId!, "created user", "user", user.id, `${firstName} ${lastName} (${targetRole})`, req.ip);

      res.status(201).json(sanitizeUser(user));
    } catch (error) {
      console.error("Create user error:", error);
      res.status(500).json({ message: "Failed to create user" });
    }
  });

  app.patch("/api/users/:id", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const userId = parseInt(req.params.id);
      const user = await storage.getUser(userId);

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      if (!canUserManageTarget(currentUser?.role, user.role)) {
        return res.status(403).json({ message: "Access denied. You do not have permission to open this area." });
      }

      const requestedRole = req.body.role ?? user.role;
      if (!canRoleAssignTarget(currentUser?.role, requestedRole)) {
        return res.status(403).json({ message: "You are not allowed to assign this role." });
      }
      if (!isBackDeskRole(currentUser?.role) && requestedRole === "admin" && user.role !== "admin") {
        const canCreateAdmins = await getAdminCanCreateAdmins();
        const adminLimit = await getAdminAdminCreationLimit();
        const adminsCreated = await countAdminAccountsCreatedByAdmin(req.session.userId!);
        if (!canCreateAdmins || adminsCreated >= adminLimit) {
          return res.status(403).json({
            code: canCreateAdmins ? "ADMIN_LIMIT_REACHED" : "ADMIN_CREATION_DISABLED",
            message: canCreateAdmins
              ? `Administrator account limit reached. You can create up to ${adminLimit} Administrator account(s).`
              : "Your account is not allowed to create Administrator accounts.",
          });
        }
      }

      if (userId === req.session.userId && req.body.role && req.body.role !== currentUser?.role) {
        return res.status(400).json({ message: "Cannot change your own role" });
      }

      const { email, firstName, lastName, role, phone, isActive, password, shopId } = req.body;
      const updateData: any = {};

      if (email !== undefined) updateData.email = email;
      if (firstName !== undefined) updateData.firstName = firstName;
      if (lastName !== undefined) updateData.lastName = lastName;
      if (role !== undefined) updateData.role = role;
      if (phone !== undefined) updateData.phone = phone;
      if (shopId !== undefined) updateData.shopId = shopId && shopId !== "none" ? Number(shopId) : null;
      if (isActive !== undefined) updateData.isActive = isActive;
      if (role === "admin" && user.role !== "admin" && !isBackDeskRole(currentUser?.role)) {
        updateData.createdBy = req.session.userId!;
      }

      if (password) {
        if (password.length < 6) {
          return res.status(400).json({ message: "Password must be at least 6 characters" });
        }
        updateData.password = password;
      }

      const updated = await storage.updateUser(userId, updateData);

      if (!updated) {
        return res.status(404).json({ message: "User not found" });
      }

      await logActivity(req.session.userId!, "updated user", "user", userId, undefined, req.ip);

      res.json(sanitizeUser(updated));
    } catch (error) {
      console.error("Update user error:", error);
      res.status(500).json({ message: "Failed to update user" });
    }
  });

  app.post("/api/users/:id/toggle-active", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const userId = parseInt(req.params.id);

      if (userId === req.session.userId) {
        return res.status(400).json({ message: "Cannot deactivate your own account" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      if (!canUserManageTarget(currentUser?.role, user.role)) {
        return res.status(403).json({ message: "Access denied. You do not have permission to open this area." });
      }

      const updated = await storage.updateUser(userId, { isActive: !user.isActive });

      await logActivity(
        req.session.userId!,
        user.isActive ? "deactivated user" : "activated user",
        "user",
        userId,
        `${user.firstName} ${user.lastName}`,
        req.ip
      );

      res.json(sanitizeUser(updated!));
    } catch (error) {
      res.status(500).json({ message: "Failed to toggle user status" });
    }
  });

  app.post("/api/users/:id/reset-2fa", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const userId = parseInt(req.params.id);
      const user = await storage.getUser(userId);

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      if (!canUserManageTarget(currentUser?.role, user.role)) {
        return res.status(403).json({ message: "Access denied. You do not have permission to open this area." });
      }

      const updated = await storage.updateUser(userId, {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorBackupCodes: null,
      } as any);

      await logActivity(req.session.userId!, "reset 2FA for user", "user", userId, `${user.firstName} ${user.lastName}`, req.ip);

      res.json(sanitizeUser(updated!));
    } catch (error) {
      res.status(500).json({ message: "Failed to reset 2FA" });
    }
  });

  app.get("/api/users/:id/activity", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const userId = parseInt(req.params.id);
      const user = await storage.getUser(userId);

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      if (!canUserManageTarget(currentUser?.role, user.role)) {
        return res.status(403).json({ message: "Access denied. You do not have permission to open this area." });
      }

      const logs = await storage.getUserActivityLogs(userId);
      res.json(logs);
    } catch (error) {
      res.status(500).json({ message: "Failed to get user activity" });
    }
  });

  app.get("/api/backdesk/access", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      if (!isBackDeskRole(currentUser?.role)) {
        return res.status(403).json({ message: "Back Desk access is restricted to the Owner / Back Desk account only." });
      }
      res.json({
        role: currentUser?.role,
        isBackDesk: true,
        isAdminLike: true,
        modules: getBackDeskAccessibleModules(),
      });
    } catch (error) {
      res.status(500).json({ message: "Failed to get Back Desk access profile" });
    }
  });


  app.get("/api/backdesk/client-controls", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      if (!isBackDeskRole(currentUser?.role)) {
        return res.status(403).json({ message: "Access denied. This area is restricted." });
      }
      const control = await getBranchControlState(currentUser?.role);
      const adminUserCreationLimit = await getAdminUserCreationLimit();
      const adminCanCreateAdmins = await getAdminCanCreateAdmins();
      const adminAdminCreationLimit = await getAdminAdminCreationLimit();
      const allUsers = await storage.getAllUsers();
      const adminRows = allUsers.filter((user) => user.role === "admin").map((admin: any) => ({
        id: admin.id,
        name: `${admin.firstName} ${admin.lastName}`,
        email: admin.email,
        createdUsers: allUsers.filter((user: any) => user.createdBy === admin.id && user.role !== "back_desk").length,
        createdAdmins: allUsers.filter((user: any) => user.createdBy === admin.id && user.role === "admin").length,
      }));
      res.json({
        branchManagementEnabledForAdmin: control.enabledByBackDesk,
        branchesCreated: control.branchesCreated,
        adminUserCreationLimit,
        adminCanCreateAdmins,
        adminAdminCreationLimit,
        admins: adminRows,
      });
    } catch (error) {
      console.error("Back Desk client controls error:", error);
      res.status(500).json({ message: "Failed to load client controls" });
    }
  });

  app.post("/api/backdesk/client-controls", requireAdmin, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      if (!isBackDeskRole(currentUser?.role)) {
        return res.status(403).json({ message: "Access denied. This area is restricted." });
      }

      const updates: any[] = [];
      if (req.body.branchManagementEnabledForAdmin !== undefined) {
        updates.push(await storage.upsertSetting({
          key: "branch_management_enabled_for_admin",
          value: req.body.branchManagementEnabledForAdmin ? "true" : "false",
          description: "Controls whether normal Admin users can see Shops / Branches and the top branch selector after branches are enabled.",
          updatedBy: req.session.userId!,
        }));
      }

      if (req.body.adminUserCreationLimit !== undefined) {
        const parsed = Number(req.body.adminUserCreationLimit);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) {
          return res.status(400).json({ message: "Admin user limit must be between 0 and 1000" });
        }
        updates.push(await storage.upsertSetting({
          key: "admin_user_creation_limit",
          value: String(Math.floor(parsed)),
          description: "Maximum number of total user accounts a normal Admin can create. Owner account is unlimited.",
          updatedBy: req.session.userId!,
        }));
      }

      if (req.body.adminCanCreateAdmins !== undefined) {
        updates.push(await storage.upsertSetting({
          key: "admin_can_create_admins",
          value: req.body.adminCanCreateAdmins ? "true" : "false",
          description: "Controls whether normal Admin users can create additional Administrator accounts.",
          updatedBy: req.session.userId!,
        }));
      }

      if (req.body.adminAdminCreationLimit !== undefined) {
        const parsed = Number(req.body.adminAdminCreationLimit);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) {
          return res.status(400).json({ message: "Admin account limit must be between 0 and 1000" });
        }
        updates.push(await storage.upsertSetting({
          key: "admin_admin_creation_limit",
          value: String(Math.floor(parsed)),
          description: "Maximum number of Administrator accounts a normal Admin can create when allowed.",
          updatedBy: req.session.userId!,
        }));
      }

      await logActivity(req.session.userId!, "updated Back Desk client controls", "settings", undefined, JSON.stringify(req.body), req.ip);
      res.json({ success: true, updates });
    } catch (error) {
      console.error("Update Back Desk client controls error:", error);
      res.status(500).json({ message: "Failed to update client controls" });
    }
  });

  app.get("/api/ui-config", requireAuth, async (req, res) => {
    try {
      const settings = await storage.getAllSettings();
      const map = new Map(settings.map((item) => [item.key, item.value]));
      res.json({
        primaryHsl: map.get("ui_primary_hsl") || "142 76% 36%",
        sidebarTitle: map.get("ui_sidebar_title") || "Jallow's Fruits",
        sidebarSubtitle: map.get("ui_sidebar_subtitle") || "Fresh Produce Importers & Distributors",
        density: map.get("ui_density") || "comfortable",
        themeRadius: map.get("ui_theme_radius") || "soft",
        fontScale: map.get("ui_font_scale") || "normal",
        tableMode: map.get("ui_table_mode") || "comfortable",
        pageWidth: map.get("ui_page_width") || "fluid",
        animationLevel: map.get("ui_animation_level") || "full",
        receiptBrandLock: (map.get("ui_receipt_brand_lock") || "true") === "true",
        developerModeEnabled: (map.get("developer_mode_enabled") || "true") === "true",
        handoffNotes: map.get("developer_handoff_notes") || "",
      });
    } catch (error) {
      res.status(500).json({ message: "Failed to load UI configuration" });
    }
  });

  app.post("/api/developer/ui-config", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      if (!currentUser || (!isBackDeskRole(currentUser.role) && !isDeveloperRole(currentUser.role))) {
        return res.status(403).json({ message: "Developer Studio is restricted to Owner and Developer accounts." });
      }

      const configSchema = z.object({
        primaryHsl: z.string().regex(/^\d{1,3}\s+\d{1,3}%\s+\d{1,3}%$/, "Use HSL like: 142 76% 36%").optional(),
        sidebarTitle: z.string().min(2).max(40).optional(),
        sidebarSubtitle: z.string().min(2).max(100).optional(),
        density: z.enum(["comfortable", "compact"]).optional(),
        themeRadius: z.enum(["soft", "standard", "sharp"]).optional(),
        fontScale: z.enum(["small", "normal", "large"]).optional(),
        tableMode: z.enum(["comfortable", "compact"]).optional(),
        pageWidth: z.enum(["fluid", "contained"]).optional(),
        animationLevel: z.enum(["full", "reduced"]).optional(),
        receiptBrandLock: z.boolean().optional(),
        developerModeEnabled: z.boolean().optional(),
        handoffNotes: z.string().max(4000).optional(),
      });

      const data = configSchema.parse(req.body || {});
      const updates: Array<Promise<unknown>> = [];
      const set = (key: string, value: string, description: string) => updates.push(storage.upsertSetting({ key, value, description, updatedBy: req.session.userId } as any));
      if (data.primaryHsl !== undefined) set("ui_primary_hsl", data.primaryHsl, "Developer Studio primary brand color in HSL format");
      if (data.sidebarTitle !== undefined) set("ui_sidebar_title", data.sidebarTitle, "Developer Studio sidebar/app title");
      if (data.sidebarSubtitle !== undefined) set("ui_sidebar_subtitle", data.sidebarSubtitle, "Developer Studio sidebar/app subtitle");
      if (data.density !== undefined) set("ui_density", data.density, "Developer Studio layout density");
      if (data.themeRadius !== undefined) set("ui_theme_radius", data.themeRadius, "Developer Studio global radius style");
      if (data.fontScale !== undefined) set("ui_font_scale", data.fontScale, "Developer Studio global font scale");
      if (data.tableMode !== undefined) set("ui_table_mode", data.tableMode, "Developer Studio table density mode");
      if (data.pageWidth !== undefined) set("ui_page_width", data.pageWidth, "Developer Studio app page width mode");
      if (data.animationLevel !== undefined) set("ui_animation_level", data.animationLevel, "Developer Studio animation preference");
      if (data.receiptBrandLock !== undefined) set("ui_receipt_brand_lock", String(data.receiptBrandLock), "Developer Studio receipt branding lock");
      if (data.developerModeEnabled !== undefined) set("developer_mode_enabled", String(data.developerModeEnabled), "Enable Developer Studio UI customization tools");
      if (data.handoffNotes !== undefined) set("developer_handoff_notes", data.handoffNotes, "Developer Studio handoff notes");
      await Promise.all(updates);
      await logActivity(req.session.userId!, "updated developer UI configuration", "settings", undefined, JSON.stringify(data), req.ip);
      res.json({ success: true });
    } catch (error: any) {
      const message = error?.issues?.[0]?.message || error?.message || "Failed to update UI configuration";
      res.status(400).json({ message });
    }
  });

  app.post("/api/developer/ui-config/reset", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      if (!currentUser || (!isBackDeskRole(currentUser.role) && !isDeveloperRole(currentUser.role))) {
        return res.status(403).json({ message: "Developer Studio is restricted to Owner and Developer accounts." });
      }

      const defaults = [
        ["ui_primary_hsl", "142 76% 36%", "Developer Studio primary brand color in HSL format"],
        ["ui_sidebar_title", "Jallow's Fruits", "Developer Studio sidebar/app title"],
        ["ui_sidebar_subtitle", "Fresh Produce Importers & Distributors", "Developer Studio sidebar/app subtitle"],
        ["ui_density", "comfortable", "Developer Studio layout density"],
        ["ui_theme_radius", "soft", "Developer Studio global radius style"],
        ["ui_font_scale", "normal", "Developer Studio global font scale"],
        ["ui_table_mode", "comfortable", "Developer Studio table density mode"],
        ["ui_page_width", "fluid", "Developer Studio app page width mode"],
        ["ui_animation_level", "full", "Developer Studio animation preference"],
        ["ui_receipt_brand_lock", "true", "Developer Studio receipt branding lock"],
        ["developer_mode_enabled", "true", "Enable Developer Studio UI customization tools"],
      ];

      await Promise.all(defaults.map(([key, value, description]) => storage.upsertSetting({ key, value, description, updatedBy: req.session.userId } as any)));
      await logActivity(req.session.userId!, "reset developer UI configuration", "settings", undefined, undefined, req.ip);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ message: error?.message || "Failed to reset Developer Studio" });
    }
  });

  app.get("/api/developer/project-snapshot", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      if (!currentUser || (!isBackDeskRole(currentUser.role) && !isDeveloperRole(currentUser.role))) {
        return res.status(403).json({ message: "Developer Studio is restricted to Owner and Developer accounts." });
      }

      const root = process.cwd();
      const safeWalk = (dir: string, exts: string[] = []) => {
        const fullDir = path.join(root, dir);
        if (!fs.existsSync(fullDir)) return [] as string[];
        const found: string[] = [];
        const walk = (current: string) => {
          for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
            if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) continue;
            const next = path.join(current, entry.name);
            if (entry.isDirectory()) walk(next);
            else if (!exts.length || exts.some((ext) => entry.name.endsWith(ext))) found.push(next);
          }
        };
        walk(fullDir);
        return found;
      };

      const clientFiles = safeWalk("client/src", [".ts", ".tsx", ".css"]);
      const serverFiles = safeWalk("server", [".ts"]);
      const pages = safeWalk("client/src/pages", [".tsx"]);
      const components = safeWalk("client/src/components", [".tsx"]);
      const migrations = safeWalk("migrations", [".sql"]);
      const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
      const settings = await storage.getAllSettings();
      const uiSettings = settings
        .filter((item) => item.key.startsWith("ui_") || item.key.startsWith("developer_"))
        .map((item) => ({ key: item.key, value: item.key.includes("secret") ? "configured" : item.value }));
      const routeSource = fs.readFileSync(path.join(root, "server", "routes.ts"), "utf8");
      const routeCount = (routeSource.match(/app\.(get|post|patch|put|delete)\(/g) || []).length;
      const hasGitignore = fs.existsSync(path.join(root, ".gitignore"));
      const hasEnvExample = fs.existsSync(path.join(root, ".env.example"));
      const hasHandoff = fs.existsSync(path.join(root, "PROFESSIONAL_READY_HANDOFF.md"));

      res.json({
        generatedAt: new Date().toISOString(),
        packageName: packageJson.name || "project",
        version: packageJson.version || "0.0.0",
        sourceFiles: clientFiles.length + serverFiles.length,
        pages: pages.length,
        components: components.length,
        serverFiles: serverFiles.length,
        migrations: migrations.length,
        routeCount,
        scripts: Object.keys(packageJson.scripts || {}),
        uiSettings,
        checks: [
          { label: "Git ignore", status: hasGitignore ? "good" : "warning", detail: hasGitignore ? ".gitignore is present." : "Add .gitignore before sharing source code." },
          { label: "Environment example", status: hasEnvExample ? "good" : "warning", detail: hasEnvExample ? ".env.example is present." : "Add .env.example for deployment handoff." },
          { label: "Professional handoff", status: hasHandoff ? "good" : "warning", detail: hasHandoff ? "Handoff document exists." : "Add a handoff document for deployment/support notes." },
          { label: "Route surface", status: routeCount > 120 ? "warning" : "good", detail: `${routeCount} API/page routes detected. Large route files should be reviewed during major refactors.` },
          { label: "Migrations", status: migrations.length ? "good" : "danger", detail: `${migrations.length} migration file(s) detected.` },
        ],
      });
    } catch (error: any) {
      console.error("Developer project snapshot error:", error);
      res.status(500).json({ message: error?.message || "Failed to load project snapshot" });
    }
  });

  app.get("/api/developer/project-readiness", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      if (!currentUser || (!isBackDeskRole(currentUser.role) && !isDeveloperRole(currentUser.role))) {
        return res.status(403).json({ message: "Developer Studio is restricted to Owner and Developer accounts." });
      }
      const settings = await storage.getAllSettings();
      const map = new Map(settings.map((item) => [item.key, item.value]));
      res.json({
        environment: process.env.NODE_ENV || "development",
        hasPublicUrl: Boolean(process.env.PUBLIC_APP_URL),
        hasReceiptSecret: Boolean(process.env.RECEIPT_SHARE_SECRET || process.env.SESSION_SECRET),
        uiConfigured: Boolean(map.get("ui_sidebar_title") && map.get("ui_primary_hsl")),
        recommendations: [
          !process.env.PUBLIC_APP_URL ? "Set PUBLIC_APP_URL before production receipt sharing." : null,
          !(process.env.RECEIPT_SHARE_SECRET || process.env.SESSION_SECRET) ? "Set RECEIPT_SHARE_SECRET or SESSION_SECRET for secure receipt links." : null,
          "Run npm run check and npm run build before deploying any UI change.",
          "Use a dedicated Developer account for UI updates instead of sharing Owner/Admin passwords."
        ].filter(Boolean),
      });
    } catch (error) {
      res.status(500).json({ message: "Failed to load project readiness" });
    }
  });

  // Settings
  app.get("/api/settings", requireAdmin, async (req, res) => {
    try {
      const settings = await storage.getAllSettings();
      res.json(settings);
    } catch (error) {
      res.status(500).json({ message: "Failed to get settings" });
    }
  });

  app.post("/api/settings", requireAdmin, async (req, res) => {
    try {
      const setting = await storage.upsertSetting({
        ...req.body,
        updatedBy: req.session.userId,
      });
      res.json(setting);
    } catch (error) {
      res.status(500).json({ message: "Failed to update setting" });
    }
  });

  // Expenses
  app.get("/api/expenses", requireAuth, async (req, res) => {
    try {
      const user = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, user);
      const expenses = await storage.getAllExpenses(shopScope);
      res.json(expenses);
    } catch (error) {
      res.status(500).json({ message: "Failed to get expenses" });
    }
  });

  app.get("/api/expenses/:id", requireAuth, async (req, res) => {
    try {
      const expense = await storage.getExpense(parseInt(req.params.id));
      if (!expense) {
        return res.status(404).json({ message: "Expense not found" });
      }
      const user = await storage.getUser(req.session.userId!);
      if (user?.role !== "admin" && expense.createdBy !== req.session.userId) {
        return res.status(403).json({ message: "Access denied" });
      }
      res.json(expense);
    } catch (error) {
      res.status(500).json({ message: "Failed to get expense" });
    }
  });

  app.post("/api/expenses", requireAuth, async (req, res) => {
    try {
      if (!(await requireActionPermission(req, res, "expenses.create"))) return;
      const currentUser = await storage.getUser(req.session.userId!);
      if (!currentUser) return res.status(401).json({ message: "User not found" });
      const parseResult = insertExpenseSchema.safeParse({
        ...req.body,
        expenseDate: new Date(req.body.expenseDate),
        createdBy: req.session.userId,
        shopId: await resolveWriteShopId(req, currentUser),
      });

      if (!parseResult.success) {
        return res.status(400).json({ 
          message: "Invalid expense data",
          errors: parseResult.error.flatten().fieldErrors 
        });
      }

      const expense = await storage.createExpense(parseResult.data);
      await logActivity(req.session.userId!, "created expense", "expense", expense.id, `${expense.category}: ${expense.amount} GMD`, req.ip);

      // Create notification for expense
      await createNotification(
        "expense",
        "New Expense Record",
        `Expense of GMD ${expense.amount} recorded for ${expense.category}`,
        undefined,
        (expense as any).shopId ?? null,
        { entity: "expense", id: expense.id }
      );

      res.status(201).json(expense);
    } catch (error) {
      console.error("Create expense error:", error);
      res.status(500).json({ message: "Failed to create expense" });
    }
  });

  app.patch("/api/expenses/:id", requireAuth, async (req, res) => {
    try {
      if (!(await requireActionPermission(req, res, "expenses.edit"))) return;
      const expense = await storage.getExpense(parseInt(req.params.id));
      if (!expense) {
        return res.status(404).json({ message: "Expense not found" });
      }
      const user = await storage.getUser(req.session.userId!);
      if (user?.role !== "admin" && expense.createdBy !== req.session.userId) {
        return res.status(403).json({ message: "Access denied" });
      }
      if (expense.isApproved && user?.role !== "admin") {
        return res.status(403).json({ message: "Cannot edit approved expense" });
      }
      const updateData = { ...req.body };
      if (updateData.expenseDate) {
        updateData.expenseDate = new Date(updateData.expenseDate);
      }
      const updated = await storage.updateExpense(parseInt(req.params.id), updateData);
      await logActivity(req.session.userId!, "updated expense", "expense", expense.id, undefined, req.ip);
      res.json(updated);
    } catch (error) {
      res.status(500).json({ message: "Failed to update expense" });
    }
  });

  app.delete("/api/expenses/:id", requireAuth, async (req, res) => {
    try {
      if (!(await requireActionPermission(req, res, "expenses.delete"))) return;
      const expense = await storage.getExpense(parseInt(req.params.id));
      if (!expense) {
        return res.status(404).json({ message: "Expense not found" });
      }
      const user = await storage.getUser(req.session.userId!);
      if (user?.role !== "admin" && expense.createdBy !== req.session.userId) {
        return res.status(403).json({ message: "Access denied" });
      }
      if (expense.isApproved && user?.role !== "admin") {
        return res.status(403).json({ message: "Cannot delete approved expense" });
      }
      await storage.deleteExpense(parseInt(req.params.id));
      await logActivity(req.session.userId!, "deleted expense", "expense", expense.id, undefined, req.ip);
      res.json({ message: "Expense deleted" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete expense" });
    }
  });

  app.post("/api/expenses/:id/approve", requireAdmin, async (req, res) => {
    try {
      const expense = await storage.approveExpense(parseInt(req.params.id), req.session.userId!);
      if (!expense) {
        return res.status(404).json({ message: "Expense not found" });
      }
      await logActivity(req.session.userId!, "approved expense", "expense", expense.id, `${expense.amount} GMD`, req.ip);
      res.json(expense);
    } catch (error) {
      res.status(500).json({ message: "Failed to approve expense" });
    }
  });

  // Development-only first-run setup helper. Never expose default credentials in production.
  app.get("/api/setup", async (req, res) => {
    if (isProduction || process.env.ENABLE_DEV_SETUP !== "true") {
      return res.status(404).json({ message: "Setup endpoint is disabled" });
    }

    try {
      const users = await storage.getAllUsers();
      if (users.length === 0) {
        const temporaryPassword = crypto.randomBytes(12).toString("base64url");
        const admin = await storage.createUser({
          email: process.env.DEV_SETUP_ADMIN_EMAIL || "admin@jallowsfruits.gm",
          password: temporaryPassword,
          firstName: "Admin",
          lastName: "User",
          role: "admin",
          phone: "7140022",
          isActive: true,
        });
        await storage.createNotification({
          type: "system",
          title: "Welcome to Jallow's Fruits",
          message: "Your business management system is ready to use!",
          userId: admin.id,
          shopId: null,
        } as any);

        // Add default currency rates
        const defaultRates = [
          { fromCurrency: "USD", rate: "70.00" },
          { fromCurrency: "EUR", rate: "76.00" },
          { fromCurrency: "GBP", rate: "88.00" },
          { fromCurrency: "XOF", rate: "0.11" },
          { fromCurrency: "NGN", rate: "0.044" },
        ];
        for (const rate of defaultRates) {
          await storage.upsertCurrencyRate({
            fromCurrency: rate.fromCurrency,
            toCurrency: "GMD",
            rate: rate.rate,
          });
        }

        return res.json({ message: "Setup complete", admin: { email: admin.email, temporaryPassword } });
      }
      res.json({ message: "Already set up" });
    } catch (error) {
      console.error("Setup error:", error);
      res.status(500).json({ message: "Setup failed" });
    }
  });
// ===== Local Uploads =====
const uploadsDir = path.join(process.cwd(), "uploads");
fs.mkdirSync(uploadsDir, { recursive: true });

// Serve uploaded files FIRST (must come before /objects/:objectPath route)
app.use("/objects/uploads", express.static(uploadsDir, {
  fallthrough: false,
  immutable: true,
  maxAge: "30d",
  setHeaders(res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
  },
}));

// Receive the uploaded file and save to /uploads
app.put(
  "/objects/uploads/:fileName",
  requireAuth,
  express.raw({ type: "*/*", limit: "25mb" }),
  async (req, res) => {
    try {
      const fileName = path.basename(req.params.fileName);
      if (!isSafeUploadFileName(fileName)) {
        return res.status(400).json({ error: "Invalid upload file name" });
      }

      const contentType = String(req.headers["content-type"] || "").toLowerCase();
      if (!contentType.startsWith("image/")) {
        return res.status(415).json({ error: "Only image uploads are allowed" });
      }

      if (!req.body || !(req.body instanceof Buffer) || req.body.length === 0) {
        return res.status(400).json({ error: "Empty file body" });
      }

      const filePath = path.join(uploadsDir, fileName);
      const resolvedPath = path.resolve(filePath);
      const resolvedUploadsDir = path.resolve(uploadsDir);
      if (!resolvedPath.startsWith(resolvedUploadsDir + path.sep)) {
        return res.status(400).json({ error: "Invalid upload path" });
      }
      await fs.promises.writeFile(resolvedPath, req.body, { flag: "wx" });

      res.status(200).json({ url: `/objects/uploads/${fileName}` });
    } catch (err) {
      console.error("Upload save error:", err);
      res.status(500).json({ error: "Failed to save upload" });
    }
  }
);
  app.post("/api/objects/upload", requireAuth, async (req, res) => {
  try {
    const fileName = `${crypto.randomUUID()}.${extensionFromMimeType(req.body?.contentType)}`;
    const uploadURL = `/objects/uploads/${fileName}`;
    res.json({ uploadURL });
  } catch (error) {
    console.error("Error getting upload URL:", error);
    res.status(500).json({ error: "Failed to get upload URL" });
  }
});


  app.put("/api/products/:id/image", requireAuth, async (req, res) => {
  const imageURL = req.body.imageURL;

  if (!imageURL) {
    return res.status(400).json({ error: "imageURL is required" });
  }

  try {
    // Accept only our local upload path
    // If frontend sends full URL, convert it to path
    const urlObj = imageURL.startsWith("http")
      ? new URL(imageURL)
      : null;

    const cleanPath = urlObj ? urlObj.pathname : imageURL;

    if (!cleanPath.startsWith("/objects/uploads/")) {
      return res.status(400).json({ error: "Invalid image path" });
    }

    await storage.updateProduct(parseInt(req.params.id), { imageUrl: cleanPath });

    res.status(200).json({ imageUrl: cleanPath });
  } catch (error) {
    console.error("Error setting product image:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});


  // Follow-up Routes
  app.get("/api/follow-ups", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const followUps = await storage.getAllFollowUps(shopScope);
      res.json(followUps);
    } catch (error) {
      console.error("Get follow-ups error:", error);
      res.status(500).json({ message: "Failed to get follow-ups" });
    }
  });

  app.get("/api/follow-ups/:id", requireAuth, async (req, res) => {
    try {
      const followUp = await storage.getFollowUp(parseInt(req.params.id));
      if (!followUp) {
        return res.status(404).json({ message: "Follow-up not found" });
      }
      res.json(followUp);
    } catch (error) {
      console.error("Get follow-up error:", error);
      res.status(500).json({ message: "Failed to get follow-up" });
    }
  });

  app.get("/api/customers/:id/follow-ups", requireAuth, async (req, res) => {
    try {
      const followUps = await storage.getCustomerFollowUps(parseInt(req.params.id));
      res.json(followUps);
    } catch (error) {
      console.error("Get customer follow-ups error:", error);
      res.status(500).json({ message: "Failed to get customer follow-ups" });
    }
  });

  app.post("/api/follow-ups", requireAuth, async (req, res) => {
    try {
      // Parse dueDate string to Date object before validation
      const bodyWithParsedDate = {
        ...req.body,
        dueDate: req.body.dueDate ? new Date(req.body.dueDate) : undefined,
      };

      const result = insertFollowUpSchema.safeParse(bodyWithParsedDate);
      if (!result.success) {
        return res.status(400).json({ message: "Invalid data", errors: result.error.errors });
      }

      const currentUser = await storage.getUser(req.session.userId!);
      const followUp = await storage.createFollowUp({
        ...result.data,
        createdBy: req.session.userId!,
        shopId: await resolveWriteShopId(req, currentUser),
      } as any);

      await logActivity(req.session.userId, "created follow-up", "follow_up", followUp.id);
      
      // Create notification for follow-up
      const customer = await storage.getCustomer(followUp.customerId);
      await createNotification(
        "follow_up",
        "New Follow-up Created",
        `Follow-up scheduled for ${customer?.name || "customer"}: ${followUp.notes?.substring(0, 50) || "No notes"}`,
        followUp.assignedTo || undefined,
        (followUp as any).shopId ?? null,
        { entity: "follow_up", id: followUp.id, customerId: followUp.customerId }
      );
      
      res.status(201).json(followUp);
    } catch (error) {
      console.error("Create follow-up error:", error);
      res.status(500).json({ message: "Failed to create follow-up" });
    }
  });

  app.put("/api/follow-ups/:id", requireAuth, async (req, res) => {
    try {
      // Parse dueDate string to Date object if provided
      const updateData = {
        ...req.body,
        dueDate: req.body.dueDate ? new Date(req.body.dueDate) : undefined,
      };

      const followUp = await storage.updateFollowUp(parseInt(req.params.id), updateData);
      if (!followUp) {
        return res.status(404).json({ message: "Follow-up not found" });
      }
      await logActivity(req.session.userId, "updated follow-up", "follow_up", followUp.id);
      res.json(followUp);
    } catch (error) {
      console.error("Update follow-up error:", error);
      res.status(500).json({ message: "Failed to update follow-up" });
    }
  });

  app.post("/api/follow-ups/:id/complete", requireAuth, async (req, res) => {
    try {
      const followUp = await storage.completeFollowUp(parseInt(req.params.id), req.session.userId!);
      if (!followUp) {
        return res.status(404).json({ message: "Follow-up not found" });
      }
      await logActivity(req.session.userId, "completed follow-up", "follow_up", followUp.id);
      res.json(followUp);
    } catch (error) {
      console.error("Complete follow-up error:", error);
      res.status(500).json({ message: "Failed to complete follow-up" });
    }
  });

  app.delete("/api/follow-ups/:id", requireAuth, async (req, res) => {
    try {
      await storage.deleteFollowUp(parseInt(req.params.id));
      await logActivity(req.session.userId, "deleted follow-up", "follow_up", parseInt(req.params.id));
      res.json({ message: "Follow-up deleted" });
    } catch (error) {
      console.error("Delete follow-up error:", error);
      res.status(500).json({ message: "Failed to delete follow-up" });
    }
  });

  // Appointment Routes
  app.get("/api/appointments", requireAuth, async (req, res) => {
    try {
      const appointments = await storage.getAllAppointments();
      res.json(appointments);
    } catch (error) {
      console.error("Get appointments error:", error);
      res.status(500).json({ message: "Failed to get appointments" });
    }
  });

  app.get("/api/appointments/:id", requireAuth, async (req, res) => {
    try {
      const appointment = await storage.getAppointment(parseInt(req.params.id));
      if (!appointment) {
        return res.status(404).json({ message: "Appointment not found" });
      }
      res.json(appointment);
    } catch (error) {
      console.error("Get appointment error:", error);
      res.status(500).json({ message: "Failed to get appointment" });
    }
  });

  app.get("/api/customers/:id/appointments", requireAuth, async (req, res) => {
    try {
      const appointments = await storage.getCustomerAppointments(parseInt(req.params.id));
      res.json(appointments);
    } catch (error) {
      console.error("Get customer appointments error:", error);
      res.status(500).json({ message: "Failed to get customer appointments" });
    }
  });

  app.post("/api/appointments", requireAuth, async (req, res) => {
    try {
      const result = insertAppointmentSchema.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({ message: "Invalid data", errors: result.error.errors });
      }

      const appointment = await storage.createAppointment({
        ...result.data,
        createdBy: req.session.userId!,
      });

      await logActivity(req.session.userId, "created appointment", "appointment", appointment.id);
      res.status(201).json(appointment);
    } catch (error) {
      console.error("Create appointment error:", error);
      res.status(500).json({ message: "Failed to create appointment" });
    }
  });

  app.put("/api/appointments/:id", requireAuth, async (req, res) => {
    try {
      const appointment = await storage.updateAppointment(parseInt(req.params.id), req.body);
      if (!appointment) {
        return res.status(404).json({ message: "Appointment not found" });
      }
      await logActivity(req.session.userId, "updated appointment", "appointment", appointment.id);
      res.json(appointment);
    } catch (error) {
      console.error("Update appointment error:", error);
      res.status(500).json({ message: "Failed to update appointment" });
    }
  });

  app.delete("/api/appointments/:id", requireAuth, async (req, res) => {
    try {
      await storage.deleteAppointment(parseInt(req.params.id));
      await logActivity(req.session.userId, "deleted appointment", "appointment", parseInt(req.params.id));
      res.json({ message: "Appointment deleted" });
    } catch (error) {
      console.error("Delete appointment error:", error);
      res.status(500).json({ message: "Failed to delete appointment" });
    }
  });

  // Custom Pages Routes
  app.get("/api/custom-pages", requireAuth, async (req, res) => {
    try {
      const pages = await storage.getPublishedCustomPages();
      res.json(pages);
    } catch (error) {
      console.error("Get custom pages error:", error);
      res.status(500).json({ message: "Failed to get custom pages" });
    }
  });

  app.get("/api/custom-pages/all", requireAdmin, async (req, res) => {
    try {
      const pages = await storage.getAllCustomPages();
      res.json(pages);
    } catch (error) {
      console.error("Get all custom pages error:", error);
      res.status(500).json({ message: "Failed to get custom pages" });
    }
  });

  app.get("/api/custom-pages/:id", requireAuth, async (req, res) => {
    try {
      const page = await storage.getCustomPage(parseInt(req.params.id));
      if (!page) {
        return res.status(404).json({ message: "Page not found" });
      }
      res.json(page);
    } catch (error) {
      console.error("Get custom page error:", error);
      res.status(500).json({ message: "Failed to get custom page" });
    }
  });

  app.get("/api/custom-pages/slug/:slug", requireAuth, async (req, res) => {
    try {
      const page = await storage.getCustomPageBySlug(req.params.slug);
      if (!page) {
        return res.status(404).json({ message: "Page not found" });
      }
      res.json(page);
    } catch (error) {
      console.error("Get custom page by slug error:", error);
      res.status(500).json({ message: "Failed to get custom page" });
    }
  });

  app.post("/api/custom-pages", requireAdmin, async (req, res) => {
    try {
      const result = insertCustomPageSchema.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({ message: "Invalid data", errors: result.error.errors });
      }

      const page = await storage.createCustomPage({
        ...result.data,
        createdBy: req.session.userId!,
      });

      await logActivity(req.session.userId, "created custom page", "custom_page", page.id);
      res.status(201).json(page);
    } catch (error) {
      console.error("Create custom page error:", error);
      res.status(500).json({ message: "Failed to create custom page" });
    }
  });

  app.put("/api/custom-pages/:id", requireAdmin, async (req, res) => {
    try {
      const page = await storage.updateCustomPage(parseInt(req.params.id), req.body);
      if (!page) {
        return res.status(404).json({ message: "Page not found" });
      }
      await logActivity(req.session.userId, "updated custom page", "custom_page", page.id);
      res.json(page);
    } catch (error) {
      console.error("Update custom page error:", error);
      res.status(500).json({ message: "Failed to update custom page" });
    }
  });

  app.delete("/api/custom-pages/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteCustomPage(parseInt(req.params.id));
      await logActivity(req.session.userId, "deleted custom page", "custom_page", parseInt(req.params.id));
      res.json({ message: "Page deleted" });
    } catch (error) {
      console.error("Delete custom page error:", error);
      res.status(500).json({ message: "Failed to delete custom page" });
    }
  });

  // Page Permissions (Admin only)
  app.get("/api/page-permissions", requireAdmin, async (req, res) => {
    try {
      const permissions = await storage.getAllPagePermissions();
      res.json(permissions);
    } catch (error) {
      console.error("Get page permissions error:", error);
      res.status(500).json({ message: "Failed to get page permissions" });
    }
  });

  app.get("/api/page-permissions/user/:userId", requireAuth, async (req, res) => {
    try {
      const userId = parseInt(req.params.userId);
      const currentUser = await storage.getUser(req.session.userId!);

      // Admin and Back Desk can inspect staff permissions. Employees can only inspect their own.
      if (!isAdminLikeRole(currentUser?.role) && userId !== req.session.userId) {
        return res.status(403).json({ message: "Access denied. You do not have permission to open this area." });
      }

      const permissions = await storage.getUserPagePermissions(userId);
      res.json(permissions);
    } catch (error) {
      console.error("Get user page permissions error:", error);
      res.status(500).json({ message: "Failed to get page permissions" });
    }
  });

  app.put("/api/page-permissions/user/:userId", requireAdmin, async (req, res) => {
    try {
      const userId = parseInt(req.params.userId);
      const currentUser = await storage.getUser(req.session.userId!);
      const targetUser = await storage.getUser(userId);

      if (!targetUser) {
        return res.status(404).json({ message: "User not found" });
      }

      if (!canUserManageTarget(currentUser?.role, targetUser.role)) {
        return res.status(403).json({ message: "You cannot manage permissions for this account" });
      }

      if (isAdminLikeRole(targetUser.role)) {
        return res.status(400).json({ message: "Admin and Back Desk accounts always keep role-based access. Configure employees only." });
      }

      const validatedPermissions = normalizePagePermissionEntries(req.body?.permissions);

      await storage.setUserPagePermissions(userId, validatedPermissions);
      await logActivity(req.session.userId, "updated page permissions", "user", userId, `${targetUser.firstName} ${targetUser.lastName}`.trim(), req.ip);
      res.json({ message: "Permissions updated", count: validatedPermissions.length });
    } catch (error) {
      console.error("Set user page permissions error:", error);
      const message = error instanceof Error ? error.message : "Failed to update page permissions";
      res.status(message.includes("Unknown") || message.includes("Invalid") || message.includes("Permissions must") ? 400 : 500).json({ message });
    }
  });

  app.get("/api/action-permissions/user/:userId", requireAuth, async (req, res) => {
    try {
      const userId = parseInt(req.params.userId);
      const currentUser = await storage.getUser(req.session.userId!);

      if (!isAdminLikeRole(currentUser?.role) && userId !== req.session.userId) {
        return res.status(403).json({ message: "Access denied. You do not have permission to open this area." });
      }

      await ensureActionPermissionsInfrastructure();
      const permissions = await storage.getUserActionPermissions(userId);
      res.json(permissions);
    } catch (error) {
      console.error("Get user action permissions error:", error);
      res.status(500).json({ message: "Failed to get action permissions" });
    }
  });

  app.put("/api/action-permissions/user/:userId", requireAdmin, async (req, res) => {
    try {
      const userId = parseInt(req.params.userId);
      const currentUser = await storage.getUser(req.session.userId!);
      const targetUser = await storage.getUser(userId);

      if (!targetUser) {
        return res.status(404).json({ message: "User not found" });
      }

      if (!canUserManageTarget(currentUser?.role, targetUser.role)) {
        return res.status(403).json({ message: "You cannot manage permissions for this account" });
      }

      if (isAdminLikeRole(targetUser.role) || targetUser.role === "developer") {
        return res.status(400).json({ message: "Action permissions are for employee accounts only." });
      }

      await ensureActionPermissionsInfrastructure();
      const validatedPermissions = normalizeActionPermissionEntries(req.body?.permissions);
      await storage.setUserActionPermissions(userId, validatedPermissions, req.session.userId);
      await logActivity(req.session.userId, "updated action permissions", "user", userId, `${targetUser.firstName} ${targetUser.lastName}`.trim(), req.ip);
      res.json({ message: "Action permissions updated", count: validatedPermissions.length });
    } catch (error) {
      console.error("Set user action permissions error:", error);
      const message = error instanceof Error ? error.message : "Failed to update action permissions";
      res.status(message.includes("Unknown") || message.includes("Invalid") || message.includes("permissions must") ? 400 : 500).json({ message });
    }
  });

  // Customer Custom Fields (Admin only for management, all users can view)
  app.get("/api/customer-custom-fields", requireAuth, async (req, res) => {
    try {
      const user = await storage.getUser(req.session.userId!);
      if (isAdminLikeRole(user?.role)) {
        const fields = await storage.getAllCustomerCustomFields();
        res.json(fields);
      } else {
        const fields = await storage.getActiveCustomerCustomFields();
        res.json(fields);
      }
    } catch (error) {
      console.error("Get customer custom fields error:", error);
      res.status(500).json({ message: "Failed to get custom fields" });
    }
  });

  app.post("/api/customer-custom-fields", requireAdmin, async (req, res) => {
    try {
      const fieldSchema = z.object({
        name: z.string().min(1, "Field name is required"),
        label: z.string().min(1, "Label is required"),
        fieldType: z.enum(["text", "number", "date", "select", "checkbox", "textarea"]),
        options: z.string().optional(),
        required: z.boolean().optional().default(false),
        sortOrder: z.number().optional().default(0),
        isActive: z.boolean().optional().default(true),
      });

      const result = fieldSchema.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({ message: "Invalid data", errors: result.error.errors });
      }

      const field = await storage.createCustomerCustomField({
        ...result.data,
        createdBy: req.session.userId,
      });

      await logActivity(req.session.userId, "created customer custom field", "customer_custom_field", field.id, field.name);
      res.status(201).json(field);
    } catch (error) {
      console.error("Create customer custom field error:", error);
      res.status(500).json({ message: "Failed to create custom field" });
    }
  });

  app.put("/api/customer-custom-fields/:id", requireAdmin, async (req, res) => {
    try {
      const fieldSchema = z.object({
        name: z.string().min(1).optional(),
        label: z.string().min(1).optional(),
        fieldType: z.enum(["text", "number", "date", "select", "checkbox", "textarea"]).optional(),
        options: z.string().optional().nullable(),
        required: z.boolean().optional(),
        sortOrder: z.number().optional(),
        isActive: z.boolean().optional(),
      });

      const result = fieldSchema.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({ message: "Invalid data", errors: result.error.errors });
      }

      const field = await storage.updateCustomerCustomField(parseInt(req.params.id), result.data);
      if (!field) {
        return res.status(404).json({ message: "Custom field not found" });
      }

      await logActivity(req.session.userId, "updated customer custom field", "customer_custom_field", field.id, field.name);
      res.json(field);
    } catch (error) {
      console.error("Update customer custom field error:", error);
      res.status(500).json({ message: "Failed to update custom field" });
    }
  });

  app.delete("/api/customer-custom-fields/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteCustomerCustomField(parseInt(req.params.id));
      await logActivity(req.session.userId, "deleted customer custom field", "customer_custom_field", parseInt(req.params.id));
      res.json({ message: "Custom field deleted" });
    } catch (error) {
      console.error("Delete customer custom field error:", error);
      res.status(500).json({ message: "Failed to delete custom field" });
    }
  });

  // Customer Custom Field Values
  app.get("/api/customers/:customerId/custom-fields", requireAuth, async (req, res) => {
    try {
      const values = await storage.getCustomerCustomFieldValues(parseInt(req.params.customerId));
      res.json(values);
    } catch (error) {
      console.error("Get customer custom field values error:", error);
      res.status(500).json({ message: "Failed to get custom field values" });
    }
  });

  app.put("/api/customers/:customerId/custom-fields", requireAdmin, async (req, res) => {
    try {
      const valuesSchema = z.array(z.object({
        fieldId: z.number(),
        value: z.string(),
      }));

      const result = valuesSchema.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({ message: "Invalid data", errors: result.error.errors });
      }

      // Verify customer exists
      const customer = await storage.getCustomer(parseInt(req.params.customerId));
      if (!customer) {
        return res.status(404).json({ message: "Customer not found" });
      }

      await storage.setCustomerCustomFieldValues(parseInt(req.params.customerId), result.data);
      await logActivity(req.session.userId, "updated customer custom fields", "customer", parseInt(req.params.customerId), customer.name);
      res.json({ message: "Custom field values updated" });
    } catch (error) {
      console.error("Set customer custom field values error:", error);
      res.status(500).json({ message: "Failed to update custom field values" });
    }
  });

  // Employee Profile
  app.get("/api/profile", requireAuth, async (req, res) => {
    try {
      const user = await storage.getUser(req.session.userId!);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Return sanitized user data (no password or 2FA secrets)
      const { password, twoFactorSecret, twoFactorBackupCodes, ...safeUser } = user;
      res.json(safeUser);
    } catch (error) {
      console.error("Get profile error:", error);
      res.status(500).json({ message: "Failed to get profile" });
    }
  });

  app.put("/api/profile", requireAuth, async (req, res) => {
    try {
      const profileUpdateSchema = z.object({
        firstName: z.string().min(1).optional(),
        lastName: z.string().min(1).optional(),
        phone: z.string().optional().nullable(),
        currentPassword: z.string().optional(),
        newPassword: z.string().min(6).optional(),
      }).refine(data => {
        if (data.newPassword && !data.currentPassword) {
          return false;
        }
        return true;
      }, { message: "Current password is required to change password" });

      const result = profileUpdateSchema.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({ message: result.error.errors[0]?.message || "Invalid profile data" });
      }

      const { firstName, lastName, phone, currentPassword, newPassword } = result.data;
      const user = await storage.getUser(req.session.userId!);

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const updateData: Partial<{ firstName: string; lastName: string; phone: string | null; password: string }> = {};

      // Only admins can update personal info (firstName, lastName, phone)
      // Employees can only change their password
      if (isAdminLikeRole(user.role)) {
        if (firstName) updateData.firstName = firstName;
        if (lastName) updateData.lastName = lastName;
        if (phone !== undefined) updateData.phone = phone;
      } else if (firstName || lastName || phone !== undefined) {
        // Employee trying to update personal info - ignore silently or reject
        // We'll just ignore it and only process password changes
      }

      if (newPassword && currentPassword) {
        const isValid = await bcrypt.compare(currentPassword, user.password);
        if (!isValid) {
          return res.status(400).json({ message: "Current password is incorrect" });
        }
        updateData.password = newPassword;
      }

      if (Object.keys(updateData).length === 0) {
        return res.status(400).json({ message: "No valid fields to update" });
      }

      const updatedUser = await storage.updateUser(req.session.userId!, updateData);
      if (!updatedUser) {
        return res.status(500).json({ message: "Failed to update profile" });
      }

      const { password: _, twoFactorSecret: __, twoFactorBackupCodes: ___, ...safeUser } = updatedUser;
      await logActivity(req.session.userId, "updated profile", "user", req.session.userId!);
      res.json(safeUser);
    } catch (error) {
      console.error("Update profile error:", error);
      res.status(500).json({ message: "Failed to update profile" });
    }
  });

  // Stock Movements (Warehouse Management)
  app.get("/api/stock-movements", requireAuth, async (req, res) => {
  try {
    const { productId, movementType, from, to } = req.query;

    const parsedProductId = productId ? parseInt(String(productId), 10) : undefined;
    if (productId && (!parsedProductId || Number.isNaN(parsedProductId))) {
      return res.status(400).json({ message: "Valid product is required" });
    }

    const allowedMovementTypes = new Set(["in", "out", "adjustment", "transfer", "return", "damage"]);
    const parsedMovementType = movementType ? String(movementType) : undefined;
    if (parsedMovementType && !allowedMovementTypes.has(parsedMovementType)) {
      return res.status(400).json({ message: "Invalid movement type" });
    }

    const currentUser = await storage.getUser(req.session.userId!);
    const shopScope = await resolveRequestedShopId(req, currentUser);

    const hasFrom = typeof from === "string" && from.trim() !== "";
    const hasTo = typeof to === "string" && to.trim() !== "";

    if (hasFrom || hasTo) {
      const fromDate = hasFrom ? new Date(`${from}T00:00:00`) : new Date("1970-01-01T00:00:00");
      const toDate = hasTo ? new Date(`${to}T23:59:59.999`) : new Date();

      if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
        return res.status(400).json({ message: "Invalid date range" });
      }

      const movements = await storage.getStockMovementsByDateRange(
        fromDate,
        toDate,
        parsedProductId,
        parsedMovementType,
        shopScope
      );
      return res.json(movements);
    }

    const movements = await storage.getStockMovements(parsedProductId, parsedMovementType, shopScope);
    res.json(movements);
  } catch (error) {
    console.error("Error fetching stock movements:", error);
    res.status(500).json({ message: "Failed to fetch stock movements" });
  }
});

app.post("/api/stock-movements", requireAuth, async (req, res) => {
  try {
    const movementTypeCheck = String(req.body?.movementType || "");
    const neededAction = movementTypeCheck === "adjustment" ? "stock.adjust" : "stock.create_movement";
    if (!(await requireActionPermission(req, res, neededAction))) return;
    const {
      productId,
      batchId,
      movementType,
      quantity,
      unitCost,
      reason,
      notes,
      referenceNumber,
      referenceType,
    } = req.body;

    const parsedProductId = parseInt(String(productId), 10);
    const parsedBatchId = batchId === undefined || batchId === null || batchId === "" ? null : parseInt(String(batchId), 10);
    const parsedQuantity = Number(quantity);
    const parsedUnitCost = Number(unitCost ?? 0);
    const allowedMovementTypes = new Set(["in", "out", "adjustment", "transfer", "return", "damage"]);

    if (!parsedProductId || Number.isNaN(parsedProductId)) {
      return res.status(400).json({ message: "Valid product is required" });
    }
    if (parsedBatchId !== null && Number.isNaN(parsedBatchId)) {
      return res.status(400).json({ message: "Valid batch is required" });
    }
    if (!allowedMovementTypes.has(String(movementType))) {
      return res.status(400).json({ message: "Invalid movement type" });
    }
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      return res.status(400).json({ message: "Quantity must be greater than 0" });
    }
    if (!Number.isFinite(parsedUnitCost) || parsedUnitCost < 0) {
      return res.status(400).json({ message: "Unit cost must be 0 or greater" });
    }

    const currentUser = await storage.getUser(req.session.userId!);
    const movement = await storage.createStockMovement({
      productId: parsedProductId,
      batchId: parsedBatchId,
      movementType,
      quantity: parsedQuantity.toString(),
      unitCost: parsedUnitCost.toString(),
      totalValue: "0",
      referenceNumber: referenceNumber || null,
      referenceType: referenceType || null,
      reason: reason || null,
      notes: notes || null,
      createdBy: req.session.userId,
      shopId: await resolveWriteShopId(req, currentUser),
    } as any);

    await logActivity(
      req.session.userId!,
      "recorded stock movement",
      "inventory",
      movement.id,
      `${movementType}: ${quantity} units`,
      req.ip
    );

    res.status(201).json(movement);
  } catch (error: any) {
    console.error("Error creating stock movement:", error);
    res.status(400).json({ message: error.message || "Failed to record stock movement" });
  }
});

  // Creditors (Suppliers we owe money to)
  app.get("/api/creditors", requireAuth, async (req, res) => {
  try {
    const currentUser = await storage.getUser(req.session.userId!);
    const shopScope = await resolveRequestedShopId(req, currentUser);
    const [creditors, summary] = await Promise.all([
      storage.getCreditorsDetailed(shopScope),
      storage.getCreditorSummary(shopScope),
    ]);

    res.json({ creditors, summary });
  } catch (error) {
    console.error("Get creditors error:", error);
    res.status(500).json({ message: "Failed to fetch creditors" });
  }
});

  // Supplier Payments
  app.get("/api/supplier-payments", requireAuth, async (req, res) => {
    try {
      const { supplierId } = req.query;
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const payments = await storage.getSupplierPayments(
        supplierId ? parseInt(supplierId as string) : undefined,
        shopScope
      );
      res.json(payments);
    } catch (error) {
      console.error("Error fetching supplier payments:", error);
      res.status(500).json({ message: "Failed to fetch supplier payments" });
    }
  });

  app.post("/api/supplier-payments", requireAuth, async (req, res) => {
    try {
      if (!(await requireActionPermission(req, res, "suppliers.manage"))) return;
      const { supplierId, batchId, amount, paymentMethod, referenceNumber, notes } = req.body;
      
      const payment = await storage.createSupplierPayment({
        supplierId,
        batchId,
        amount: amount.toString(),
        paymentMethod,
        referenceNumber,
        notes,
        paidBy: req.session.userId,
        shopId: await resolveWriteShopId(req, await storage.getUser(req.session.userId!)),
      } as any);
      
      await logActivity(req.session.userId!, "made supplier payment", "supplier", supplierId, `Paid GMD ${amount}`, req.ip);
      
      res.status(201).json(payment);
    } catch (error) {
      console.error("Error creating supplier payment:", error);
      res.status(500).json({ message: "Failed to record supplier payment" });
    }
  });


  // Debtors (Customers that owe us money)
    // Debtors (Customers who owe the business)
  app.get("/api/debtors", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const [debtors, summary] = await Promise.all([
        storage.getDebtorsDetailed(shopScope),
        storage.getDebtorSummary(shopScope),
      ]);

      res.json({ debtors, summary });
    } catch (error) {
      console.error("Get debtors error:", error);
      res.status(500).json({ message: "Failed to fetch debtors" });
    }
  });

  app.get("/api/debtors/:customerId/sales", requireAuth, async (req, res) => {
    try {
      const customerId = parseInt(req.params.customerId);
      const rows = await storage.getCustomerOutstandingSales(customerId);
      res.json(rows);
    } catch (error) {
      console.error("Get debtor sales error:", error);
      res.status(500).json({ message: "Failed to fetch debtor sales" });
    }
  });

  app.get("/api/customer-payments", requireAuth, async (req, res) => {
    try {
      const { customerId } = req.query;
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const rows = await storage.getCustomerPayments(
        customerId ? parseInt(customerId as string) : undefined,
        shopScope
      );
      res.json(rows);
    } catch (error) {
      console.error("Get customer payments error:", error);
      res.status(500).json({ message: "Failed to fetch customer payments" });
    }
  });

    // Manual Debts
  app.get("/api/manual-debts", requireAuth, async (req, res) => {
    try {
      const currentUser = await storage.getUser(req.session.userId!);
      const shopScope = await resolveRequestedShopId(req, currentUser);
      const rows = await storage.getManualDebts(shopScope);
      res.json(rows);
    } catch (error) {
      console.error("Get manual debts error:", error);
      res.status(500).json({ message: "Failed to fetch manual debts" });
    }
  });

  app.get("/api/manual-debts/:id", requireAuth, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const row = await storage.getManualDebtById(id);

      if (!row) {
        return res.status(404).json({ message: "Manual debt not found" });
      }

      res.json(row);
    } catch (error) {
      console.error("Get manual debt by id error:", error);
      res.status(500).json({ message: "Failed to fetch manual debt" });
    }
  });

  app.post("/api/manual-debts", requireAuth, async (req: any, res) => {
    try {
      const payload = {
        ...req.body,
        createdBy: req.session.userId || req.user?.id || null,
        shopId: await resolveWriteShopId(req, await storage.getUser(req.session.userId!)),
      };

      const row = await storage.createManualDebt(payload);
      res.status(201).json(row);
    } catch (error: any) {
      console.error("Create manual debt error:", error);
      res.status(400).json({ message: error.message || "Failed to create manual debt" });
    }
  });

  app.get("/api/manual-debt-payments", requireAuth, async (req, res) => {
    try {
      const manualDebtId = req.query.manualDebtId
        ? parseInt(req.query.manualDebtId as string)
        : undefined;

      const rows = await storage.getManualDebtPayments(manualDebtId);
      res.json(rows);
    } catch (error) {
      console.error("Get manual debt payments error:", error);
      res.status(500).json({ message: "Failed to fetch manual debt payments" });
    }
  });

  app.post("/api/manual-debt-payments", requireAuth, async (req: any, res) => {
    try {
      if (!(await requireActionPermission(req, res, "payments.create"))) return;
      const payload = {
        ...req.body,
        receivedBy: req.user?.id || null,
      };

      const row = await storage.createManualDebtPayment({
        ...payload,
        shopId: await resolveWriteShopId(req, await storage.getUser(req.session.userId!)),
      });
      res.status(201).json(row);
    } catch (error: any) {
      console.error("Create manual debt payment error:", error);
      res.status(400).json({ message: error.message || "Failed to record payment" });
    }
  });

  // Settlement History
  app.get("/api/settlement-history", requireAuth, async (req, res) => {
    try {
      const { userId } = req.query;
      let history;
      
      if (userId) {
        history = await storage.getSettlementHistoryByUser(parseInt(userId as string));
      } else {
        history = await storage.getSettlementHistory();
      }
      
      res.json(history);
    } catch (error) {
      console.error("Error fetching settlement history:", error);
      res.status(500).json({ message: "Failed to fetch settlement history" });
    }
  });

  app.get("/api/settlement-history/:id", requireAuth, async (req, res) => {
    try {
      const settlement = await storage.getSettlementHistoryById(parseInt(req.params.id));
      if (!settlement) {
        return res.status(404).json({ message: "Settlement not found" });
      }
      res.json(settlement);
    } catch (error) {
      console.error("Error fetching settlement:", error);
      res.status(500).json({ message: "Failed to fetch settlement" });
    }
  });

  app.post("/api/settlement-history", requireAdmin, async (req, res) => {
    try {
      const { userId, periodFrom, periodTo, totalSales, totalPayments, totalExpenses, netAmount, salesCount, paymentsCount, expensesCount, notes } = req.body;
      
      const settlement = await storage.createSettlementHistory({
        userId,
        periodFrom: new Date(periodFrom),
        periodTo: new Date(periodTo),
        totalSales: totalSales.toString(),
        totalPayments: totalPayments.toString(),
        totalExpenses: totalExpenses.toString(),
        netAmount: netAmount.toString(),
        salesCount,
        paymentsCount,
        expensesCount,
        notes,
        settledBy: req.session.userId,
      });
      
      await logActivity(req.session.userId!, "saved settlement", "settlement", settlement.id, `Period: ${periodFrom} to ${periodTo}`, req.ip);
      
      res.status(201).json(settlement);
    } catch (error) {
      console.error("Error saving settlement:", error);
      res.status(500).json({ message: "Failed to save settlement" });
    }
  });

  registerBackDeskConsoleRoutes(app, logActivity);

  return httpServer;
}
