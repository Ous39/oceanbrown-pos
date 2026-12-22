import { sql, relations } from "drizzle-orm";
import { pgTable, serial, text, varchar, integer, decimal, boolean, timestamp, pgEnum } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Enums
export const userRoleEnum = pgEnum("user_role", ["admin", "employee", "back_desk", "developer"]);
export const productCategoryEnum = pgEnum("product_category", ["fruit", "vegetable", "other"]);
export const customerTypeEnum = pgEnum("customer_type", ["retail", "wholesale", "restaurant", "hotel", "other"]);
export const paymentMethodEnum = pgEnum("payment_method", ["cash", "mobile_money", "bank_transfer", "credit", "cheque"]);
export const paymentStatusEnum = pgEnum("payment_status", ["pending", "partial", "paid", "overdue"]);
export const orderStatusEnum = pgEnum("order_status", ["pending", "confirmed", "processing", "delivered", "cancelled", "completed"]);
export const notificationTypeEnum = pgEnum("notification_type", ["sale", "customer", "payment", "low_stock", "system", "order", "follow_up", "inventory", "expense", "debtor", "creditor", "supplier_payment", "settlement"]);
export const expenseCategoryEnum = pgEnum("expense_category", ["transport", "fuel", "maintenance", "supplies", "utilities", "salary", "food", "communication", "other"]);



// Shops / Branches table - created and managed by Back Desk so every sale, payment, expense, settlement, and report can be separated by branch.
export const shops = pgTable("shops", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  code: text("code").notNull().unique(),
  location: text("location"),
  phone: text("phone"),
  managerName: text("manager_name"),
  openingFloat: decimal("opening_float", { precision: 12, scale: 2 }).notNull().default("0"),
  isDefault: boolean("is_default").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  notes: text("notes"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Users table
export const users = pgTable("users", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  role: userRoleEnum("role").notNull().default("employee"),
  shopId: integer("shop_id").references(() => shops.id),
  createdBy: integer("created_by"),
  phone: text("phone"),
  isActive: boolean("is_active").notNull().default(true),
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  twoFactorSecret: text("two_factor_secret"),
  twoFactorBackupCodes: text("two_factor_backup_codes").array(),
  lastLogin: timestamp("last_login"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Products table
export const products = pgTable("products", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  sku: text("sku").notNull(),
  category: productCategoryEnum("category").notNull(),
  variety: text("variety"),
  description: text("description"),
  origin: text("origin"),
  retailPrice: decimal("retail_price", { precision: 10, scale: 2 }).notNull(),
  wholesalePrice: decimal("wholesale_price", { precision: 10, scale: 2 }).notNull(),
  costPrice: decimal("cost_price", { precision: 10, scale: 2 }).notNull(),
  unit: text("unit").notNull().default("kg"),
  subUnitName: text("sub_unit_name"),
  subUnitsPerUnit: decimal("sub_units_per_unit", { precision: 10, scale: 2 }),
  weightUnit: text("weight_unit"),
  weightPerUnit: decimal("weight_per_unit", { precision: 10, scale: 2 }),
  weightPerSubUnit: decimal("weight_per_sub_unit", { precision: 10, scale: 2 }),
  lowStockThreshold: integer("low_stock_threshold").notNull().default(10),
  imageUrl: text("image_url"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: integer("created_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Inventory payment status enum
export const inventoryPaymentStatusEnum = pgEnum("inventory_payment_status", ["paid", "credit", "partial"]);

// Inventory Batches table - enhanced with supplier and payment tracking
export const inventoryBatches = pgTable("inventory_batches", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  productId: integer("product_id").notNull().references(() => products.id),
  supplierId: integer("supplier_id").references(() => suppliers.id),
  batchNumber: text("batch_number").notNull(),
  quantity: decimal("quantity", { precision: 10, scale: 2 }).notNull(),
  remainingQuantity: decimal("remaining_quantity", { precision: 10, scale: 2 }).notNull(),
  costPrice: decimal("cost_price", { precision: 10, scale: 2 }).notNull(),
  totalCost: decimal("total_cost", { precision: 10, scale: 2 }).notNull().default("0"),
  amountPaid: decimal("amount_paid", { precision: 10, scale: 2 }).notNull().default("0"),
  remainingBalance: decimal("remaining_balance", { precision: 10, scale: 2 }).notNull().default("0"),
  paymentStatus: inventoryPaymentStatusEnum("payment_status").notNull().default("paid"),
  expiryDate: timestamp("expiry_date"),
  receivedDate: timestamp("received_date").notNull().defaultNow(),
  notes: text("notes"),
  createdBy: integer("created_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Suppliers table - with balance tracking for creditors
export const suppliers = pgTable("suppliers", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  contactPerson: text("contact_person"),
  email: text("email"),
  phone: text("phone"),
  address: text("address"),
  country: text("country"),
  notes: text("notes"),
  currentBalance: decimal("current_balance", { precision: 10, scale: 2 }).notNull().default("0"), // Amount owed to supplier (creditor balance)
  isActive: boolean("is_active").notNull().default(true),
  createdBy: integer("created_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Shipment status enum
export const shipmentStatusEnum = pgEnum("shipment_status", ["pending", "in_transit", "customs", "delayed", "delivered"]);

// Shipments table
export const shipments = pgTable("shipments", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  referenceNumber: text("reference_number").notNull(),
  status: shipmentStatusEnum("status").notNull().default("pending"),
  shippingDate: timestamp("shipping_date"),
  expectedArrival: timestamp("expected_arrival"),
  actualArrival: timestamp("actual_arrival"),
  shippingCost: decimal("shipping_cost", { precision: 10, scale: 2 }),
  customsCost: decimal("customs_cost", { precision: 10, scale: 2 }),
  otherCosts: decimal("other_costs", { precision: 10, scale: 2 }),
  delayReason: text("delay_reason"),
  notes: text("notes"),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Shipment Items table
export const shipmentItems = pgTable("shipment_items", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  shipmentId: integer("shipment_id").notNull().references(() => shipments.id, { onDelete: "cascade" }),
  productId: integer("product_id").notNull().references(() => products.id),
  quantity: decimal("quantity", { precision: 10, scale: 2 }).notNull(),
  unitCost: decimal("unit_cost", { precision: 10, scale: 2 }).notNull(),
  totalCost: decimal("total_cost", { precision: 10, scale: 2 }).notNull(),
});

// Supplier Products junction table - tracks which products a supplier provides
export const supplierProducts = pgTable("supplier_products", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id, { onDelete: "cascade" }),
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  isPreferred: boolean("is_preferred").notNull().default(false),
  leadTimeDays: integer("lead_time_days"),
  minimumOrderQuantity: decimal("minimum_order_quantity", { precision: 10, scale: 2 }),
  unitCost: decimal("unit_cost", { precision: 10, scale: 2 }),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Customers table
// export const customers = pgTable("customers", {
//   id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
//   name: text("name").notNull(),
//   type: customerTypeEnum("type").notNull(),
//   contactPerson: text("contact_person"),
//   email: text("email"),
//   phone: text("phone").notNull(),
//   address: text("address"),
//   creditLimit: decimal("credit_limit", { precision: 10, scale: 2 }).default("0"),
//   currentBalance: decimal("current_balance", { precision: 10, scale: 2 }).notNull().default("0"),
//   notes: text("notes"),
//   isActive: boolean("is_active").notNull().default(true),
//   createdBy: integer("created_by").references(() => users.id),
//   createdAt: timestamp("created_at").notNull().defaultNow(),
//   updatedAt: timestamp("updated_at").notNull().defaultNow(),
// });

export const customers = pgTable("customers", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  type: customerTypeEnum("type").notNull(),
  contactPerson: text("contact_person"),
  email: text("email"),
  phone: text("phone").notNull(),
  address: text("address"),
  creditLimit: decimal("credit_limit", { precision: 10, scale: 2 }).default("0"),
  currentBalance: decimal("current_balance", { precision: 10, scale: 2 }).notNull().default("0"),
  notes: text("notes"),
  isActive: boolean("is_active").notNull().default(true),

  // add these
  isDefault: boolean("is_default").notNull().default(false),
  isSystem: boolean("is_system").notNull().default(false),
  defaultKind: text("default_kind"), // retail | wholesale | null

  createdBy: integer("created_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Reserved Inventory table (for orders)
export const reservedInventory = pgTable("reserved_inventory", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  orderId: integer("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  batchId: integer("batch_id").notNull().references(() => inventoryBatches.id),
  productId: integer("product_id").notNull().references(() => products.id),
  quantity: decimal("quantity", { precision: 10, scale: 2 }).notNull(),
  reservedAt: timestamp("reserved_at").notNull().defaultNow(),
});

// Sales table
// Sales table
export const sales = pgTable("sales", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  invoiceNumber: text("invoice_number").notNull().unique(),
  customerId: integer("customer_id").notNull().references(() => customers.id),

  // add this
  walkInLabel: text("walk_in_label"),

  subtotal: decimal("subtotal", { precision: 10, scale: 2 }).notNull(),
  discount: decimal("discount", { precision: 10, scale: 2 }).default("0"),
  total: decimal("total", { precision: 10, scale: 2 }).notNull(),
  amountPaid: decimal("amount_paid", { precision: 10, scale: 2 }).notNull().default("0"),
  balance: decimal("balance", { precision: 10, scale: 2 }).notNull(),
  paymentStatus: paymentStatusEnum("payment_status").notNull().default("pending"),
  notes: text("notes"),
  createdBy: integer("created_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const productSalesMethods = pgTable("product_sales_methods", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  productId: integer("product_id")
    .notNull()
    .references(() => products.id, { onDelete: "cascade" }),

  methodName: text("method_name").notNull(), // kg, box, crate, unit
  factor: decimal("factor", { precision: 10, scale: 2 }).notNull().default("1"),

  retailPrice: decimal("retail_price", { precision: 10, scale: 2 }).notNull().default("0"),
  wholesalePrice: decimal("wholesale_price", { precision: 10, scale: 2 }).notNull().default("0"),

  isDefault: boolean("is_default").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),

  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Sale Items table
export const saleItems = pgTable("sale_items", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  saleId: integer("sale_id").notNull().references(() => sales.id),
  productId: integer("product_id").notNull().references(() => products.id),
  batchId: integer("batch_id").references(() => inventoryBatches.id),

  // actual quantity deducted from base stock
  quantity: decimal("quantity", { precision: 10, scale: 2 }).notNull(),

  // quantity cashier entered
  saleQuantity: decimal("sale_quantity", { precision: 10, scale: 2 }).notNull().default("1"),

  salesMethodId: integer("sales_method_id").references(() => productSalesMethods.id),
  salesMethodName: text("sales_method_name").notNull().default("unit"),
  salesMethodFactor: decimal("sales_method_factor", { precision: 10, scale: 2 }).notNull().default("1"),

  unitPrice: decimal("unit_price", { precision: 10, scale: 2 }).notNull(),
  totalPrice: decimal("total_price", { precision: 10, scale: 2 }).notNull(),
});

// Manual Debts table - for tracking customer debts outside of regular sales (e.g. cash loans, product loans, advances)
export const manualDebts = pgTable("manual_debts", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id").references(() => customers.id),
  debtorName: text("debtor_name"),
  debtType: text("debt_type").notNull(), // cash_loan, product_loan, advance, misc
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  amountPaid: decimal("amount_paid", { precision: 12, scale: 2 }).notNull().default("0"),
  balance: decimal("balance", { precision: 12, scale: 2 }).notNull(),
  description: text("description"),
  referenceNumber: text("reference_number"),
  dueDate: timestamp("due_date"),
  status: text("status").notNull().default("unpaid"), // unpaid, partial, paid
  isActive: boolean("is_active").notNull().default(true),
  createdBy: integer("created_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Manual Debt Payments table - for tracking payments made towards manual debts
export const manualDebtPayments = pgTable("manual_debt_payments", {
  id: serial("id").primaryKey(),
  manualDebtId: integer("manual_debt_id")
    .notNull()
    .references(() => manualDebts.id),
  customerId: integer("customer_id").references(() => customers.id),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  paymentMethod: text("payment_method"),
  referenceNumber: text("reference_number"),
  notes: text("notes"),
  receivedBy: integer("received_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Payments table
export const payments = pgTable("payments", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  saleId: integer("sale_id").notNull().references(() => sales.id),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  paymentMethod: paymentMethodEnum("payment_method").notNull(),
  referenceNumber: text("reference_number"),
  notes: text("notes"),
  receivedBy: integer("received_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Orders table
export const orders = pgTable("orders", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  orderNumber: text("order_number").notNull().unique(),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  status: orderStatusEnum("status").notNull().default("pending"),
  scheduledDate: timestamp("scheduled_date"),
  deliveryAddress: text("delivery_address"),
  deliveryNotes: text("delivery_notes"),
  notes: text("notes"),
  totalAmount: decimal("total_amount", { precision: 10, scale: 2 }).notNull(),
  saleId: integer("sale_id").references(() => sales.id),
  createdBy: integer("created_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Order Items table
export const orderItems = pgTable("order_items", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  orderId: integer("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  productId: integer("product_id").notNull().references(() => products.id),
  batchId: integer("batch_id").references(() => inventoryBatches.id),

  // actual stock/base quantity
  quantity: decimal("quantity", { precision: 10, scale: 2 }).notNull(),

  // customer-facing quantity
  saleQuantity: decimal("sale_quantity", { precision: 10, scale: 2 }).notNull().default("1"),

  // selected pricing method
  salesMethodId: integer("sales_method_id").references(() => productSalesMethods.id),
  salesMethodName: text("sales_method_name").notNull().default("unit"),
  salesMethodFactor: decimal("sales_method_factor", { precision: 10, scale: 2 }).notNull().default("1"),

  unitPrice: decimal("unit_price", { precision: 10, scale: 2 }).notNull(),
  totalPrice: decimal("total_price", { precision: 10, scale: 2 }).notNull(),

  createdAt: timestamp("created_at").defaultNow(),
});

// Notifications table
export const notifications = pgTable("notifications", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").references(() => users.id),
  type: notificationTypeEnum("type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  data: text("data"),
  shopId: integer("shop_id").references(() => shops.id),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Notification reads table - tracks which users have read which notifications
export const notificationReads = pgTable("notification_reads", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  notificationId: integer("notification_id").notNull().references(() => notifications.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  readAt: timestamp("read_at").notNull().defaultNow(),
});

// Activity Logs table
export const activityLogs = pgTable("activity_logs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").references(() => users.id),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: integer("entity_id"),
  details: text("details"),
  ipAddress: text("ip_address"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Maintenance Logs table - MOVED THIS BEFORE THE INSERT SCHEMAS
export const maintenanceLogs = pgTable("maintenance_logs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  title: text("title").notNull(),
  description: text("description"),
  performedBy: integer("performed_by").references(() => users.id),
  performedAt: timestamp("performed_at").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Currency Rates table
export const currencyRates = pgTable("currency_rates", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  fromCurrency: text("from_currency").notNull(),
  toCurrency: text("to_currency").notNull().default("GMD"),
  rate: decimal("rate", { precision: 15, scale: 6 }).notNull(),
  lastUpdated: timestamp("last_updated").notNull().defaultNow(),
});

// Settings table
export const settings = pgTable("settings", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  key: text("key").notNull().unique(),
  value: text("value").notNull(),
  description: text("description"),
  updatedBy: integer("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Expenses table
export const expenses = pgTable("expenses", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  category: expenseCategoryEnum("category").notNull(),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  description: text("description").notNull(),
  vendor: text("vendor"),
  receiptUrl: text("receipt_url"),
  expenseDate: timestamp("expense_date").notNull().defaultNow(),
  notes: text("notes"),
  isApproved: boolean("is_approved").notNull().default(false),
  approvedBy: integer("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at"),
  createdBy: integer("created_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Follow-ups table
export const followUpStatusEnum = pgEnum("follow_up_status", ["pending", "completed", "cancelled"]);
export const followUps = pgTable("follow_ups", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  type: text("type").notNull(), // call, visit, email, meeting
  subject: text("subject").notNull(),
  notes: text("notes"),
  dueDate: timestamp("due_date").notNull(),
  status: followUpStatusEnum("status").notNull().default("pending"),
  completedAt: timestamp("completed_at"),
  completedBy: integer("completed_by").references(() => users.id),
  assignedTo: integer("assigned_to").references(() => users.id),
  createdBy: integer("created_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Appointments table
export const appointmentStatusEnum = pgEnum("appointment_status", ["scheduled", "confirmed", "completed", "cancelled", "no_show"]);
export const appointments = pgTable("appointments", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  customerId: integer("customer_id").references(() => customers.id),
  title: text("title").notNull(),
  description: text("description"),
  location: text("location"),
  startTime: timestamp("start_time").notNull(),
  endTime: timestamp("end_time").notNull(),
  status: appointmentStatusEnum("status").notNull().default("scheduled"),
  assignedTo: integer("assigned_to").references(() => users.id),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Custom Pages table (for admin-created dynamic pages)
export const customPages = pgTable("custom_pages", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  content: text("content").notNull(),
  icon: text("icon"), // lucide icon name
  isPublished: boolean("is_published").notNull().default(true),
  showInSidebar: boolean("show_in_sidebar").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Page permissions - controls which pages employees can access
export const pagePermissions = pgTable("page_permissions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  pagePath: text("page_path").notNull(),
  canAccess: boolean("can_access").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Action permissions - controls sensitive actions inside pages, such as edit, undo, delete, approve and export.
export const actionPermissions = pgTable("action_permissions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  actionKey: text("action_key").notNull(),
  canAccess: boolean("can_access").notNull().default(false),
  grantedBy: integer("granted_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Stock movement type enum
export const stockMovementTypeEnum = pgEnum("stock_movement_type", ["in", "out", "adjustment", "transfer", "return", "damage"]);

// Stock Movements table - for warehouse/store tracking
export const stockMovements = pgTable("stock_movements", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  productId: integer("product_id").notNull().references(() => products.id),
  batchId: integer("batch_id").references(() => inventoryBatches.id),
  movementType: stockMovementTypeEnum("movement_type").notNull(),
  quantity: decimal("quantity", { precision: 10, scale: 2 }).notNull(),
  unitCost: decimal("unit_cost", { precision: 10, scale: 2 }).notNull(),
  totalValue: decimal("total_value", { precision: 10, scale: 2 }).notNull(),
  referenceNumber: text("reference_number"), // For linking to sales, orders, etc.
  referenceType: text("reference_type"), // sale, order, adjustment, etc.
  reason: text("reason"),
  notes: text("notes"),
  createdBy: integer("created_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Supplier Payments table - for tracking payments to suppliers (creditors)
export const supplierPayments = pgTable("supplier_payments", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  batchId: integer("batch_id").references(() => inventoryBatches.id), // Optional link to specific batch
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  paymentMethod: paymentMethodEnum("payment_method").notNull(),
  referenceNumber: text("reference_number"),
  notes: text("notes"),
  paidBy: integer("paid_by").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});


export const settlementTypeEnum = pgEnum("settlement_type", ["daily", "weekly", "monthly"]);
export const settlementStatusEnum = pgEnum("settlement_status", ["draft", "submitted", "approved", "rejected", "adjusted"]);

export const cashSettlements = pgTable("cash_settlements", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").references(() => users.id),
  shopId: integer("shop_id").references(() => shops.id),
  settlementType: settlementTypeEnum("settlement_type").notNull().default("daily"),
  status: settlementStatusEnum("status").notNull().default("submitted"),
  periodFrom: timestamp("period_from").notNull(),
  periodTo: timestamp("period_to").notNull(),
  openingFloat: decimal("opening_float", { precision: 12, scale: 2 }).notNull().default("0"),
  cashSales: decimal("cash_sales", { precision: 12, scale: 2 }).notNull().default("0"),
  cashPaymentsReceived: decimal("cash_payments_received", { precision: 12, scale: 2 }).notNull().default("0"),
  cashExpenses: decimal("cash_expenses", { precision: 12, scale: 2 }).notNull().default("0"),
  supplierCashPayments: decimal("supplier_cash_payments", { precision: 12, scale: 2 }).notNull().default("0"),
  expectedCash: decimal("expected_cash", { precision: 12, scale: 2 }).notNull().default("0"),
  actualCashCounted: decimal("actual_cash_counted", { precision: 12, scale: 2 }).notNull().default("0"),
  cashHandedOver: decimal("cash_handed_over", { precision: 12, scale: 2 }).notNull().default("0"),
  variance: decimal("variance", { precision: 12, scale: 2 }).notNull().default("0"),
  totalNonCashCollections: decimal("total_non_cash_collections", { precision: 12, scale: 2 }).notNull().default("0"),
  totalOutstanding: decimal("total_outstanding", { precision: 12, scale: 2 }).notNull().default("0"),
  paymentBreakdownJson: text("payment_breakdown_json"),
  denominationBreakdownJson: text("denomination_breakdown_json"),
  notes: text("notes"),
  varianceReason: text("variance_reason"),
  submittedBy: integer("submitted_by").references(() => users.id),
  submittedAt: timestamp("submitted_at").defaultNow(),
  approvedBy: integer("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at"),
  approvalNotes: text("approval_notes"),
  referenceNumber: text("reference_number").notNull().unique(),
  lockedPeriod: boolean("locked_period").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Settlement History table - for saving completed settlements
export const settlementHistory = pgTable("settlement_history", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").references(() => users.id), // Employee who was settled
  settlementDate: timestamp("settlement_date").notNull().defaultNow(),
  periodFrom: timestamp("period_from").notNull(),
  periodTo: timestamp("period_to").notNull(),
  totalSales: decimal("total_sales", { precision: 10, scale: 2 }).notNull().default("0"),
  totalPayments: decimal("total_payments", { precision: 10, scale: 2 }).notNull().default("0"),
  totalExpenses: decimal("total_expenses", { precision: 10, scale: 2 }).notNull().default("0"),
  netAmount: decimal("net_amount", { precision: 10, scale: 2 }).notNull().default("0"),
  salesCount: integer("sales_count").notNull().default(0),
  paymentsCount: integer("payments_count").notNull().default(0),
  expensesCount: integer("expenses_count").notNull().default(0),
  notes: text("notes"),
  settledBy: integer("settled_by").references(() => users.id), // Admin who performed settlement
  shopId: integer("shop_id").references(() => shops.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Back Desk corrections log - tracks complaint-based fixes done by Back Desk
export const backDeskCorrections = pgTable("back_desk_corrections", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  module: text("module").notNull(),
  tableName: text("table_name").notNull(),
  recordId: integer("record_id"),
  actionType: text("action_type").notNull(),
  complaint: text("complaint"),
  beforeData: text("before_data"),
  afterData: text("after_data"),
  requestedBy: integer("requested_by").references(() => users.id),
  resolvedBy: integer("resolved_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Customer custom fields - field definitions
export const customFieldTypeEnum = pgEnum("custom_field_type", ["text", "number", "date", "select", "checkbox", "textarea"]);
export const customerCustomFields = pgTable("customer_custom_fields", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  label: text("label").notNull(),
  fieldType: customFieldTypeEnum("field_type").notNull(),
  options: text("options"), // JSON array for select options
  required: boolean("required").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Customer custom field values - stores values for each customer
export const customerCustomFieldValues = pgTable("customer_custom_field_values", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  customerId: integer("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  fieldId: integer("field_id").notNull().references(() => customerCustomFields.id, { onDelete: "cascade" }),
  value: text("value"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  products: many(products),
  notifications: many(notifications),
  activityLogs: many(activityLogs),
  expenses: many(expenses),
}));

export const expensesRelations = relations(expenses, ({ one }) => ({
  createdByUser: one(users, {
    fields: [expenses.createdBy],
    references: [users.id],
  }),
  approvedByUser: one(users, {
    fields: [expenses.approvedBy],
    references: [users.id],
  }),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  createdByUser: one(users, {
    fields: [products.createdBy],
    references: [users.id],
  }),
  inventoryBatches: many(inventoryBatches),
  saleItems: many(saleItems),
  supplierProducts: many(supplierProducts),
}));

export const inventoryBatchesRelations = relations(inventoryBatches, ({ one }) => ({
  product: one(products, {
    fields: [inventoryBatches.productId],
    references: [products.id],
  }),
  createdByUser: one(users, {
    fields: [inventoryBatches.createdBy],
    references: [users.id],
  }),
}));

export const suppliersRelations = relations(suppliers, ({ many }) => ({
  supplierProducts: many(supplierProducts),
}));

export const supplierProductsRelations = relations(supplierProducts, ({ one }) => ({
  supplier: one(suppliers, {
    fields: [supplierProducts.supplierId],
    references: [suppliers.id],
  }),
  product: one(products, {
    fields: [supplierProducts.productId],
    references: [products.id],
  }),
}));

export const customersRelations = relations(customers, ({ many }) => ({
  sales: many(sales),
  payments: many(payments),
  orders: many(orders),
}));

export const salesRelations = relations(sales, ({ one, many }) => ({
  customer: one(customers, {
    fields: [sales.customerId],
    references: [customers.id],
  }),
  saleItems: many(saleItems),
  payments: many(payments),
  createdByUser: one(users, {
    fields: [sales.createdBy],
    references: [users.id],
  }),
}));

export const saleItemsRelations = relations(saleItems, ({ one }) => ({
  sale: one(sales, {
    fields: [saleItems.saleId],
    references: [sales.id],
  }),
  product: one(products, {
    fields: [saleItems.productId],
    references: [products.id],
  }),
  batch: one(inventoryBatches, {
    fields: [saleItems.batchId],
    references: [inventoryBatches.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  sale: one(sales, {
    fields: [payments.saleId],
    references: [sales.id],
  }),
  customer: one(customers, {
    fields: [payments.customerId],
    references: [customers.id],
  }),
  receivedByUser: one(users, {
    fields: [payments.receivedBy],
    references: [users.id],
  }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  customer: one(customers, {
    fields: [orders.customerId],
    references: [customers.id],
  }),
  orderItems: many(orderItems),
  sale: one(sales, {
    fields: [orders.saleId],
    references: [sales.id],
  }),
  createdByUser: one(users, {
    fields: [orders.createdBy],
    references: [users.id],
  }),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  product: one(products, {
    fields: [orderItems.productId],
    references: [products.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one, many }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
  shop: one(shops, {
    fields: [notifications.shopId],
    references: [shops.id],
  }),
  reads: many(notificationReads),
}));

export const notificationReadsRelations = relations(notificationReads, ({ one }) => ({
  notification: one(notifications, {
    fields: [notificationReads.notificationId],
    references: [notifications.id],
  }),
  user: one(users, {
    fields: [notificationReads.userId],
    references: [users.id],
  }),
}));

export const pagePermissionsRelations = relations(pagePermissions, ({ one }) => ({
  user: one(users, {
    fields: [pagePermissions.userId],
    references: [users.id],
  }),
}));

export const manualDebtsRelations = relations(manualDebts, ({ one, many }) => ({
  customer: one(customers, {
    fields: [manualDebts.customerId],
    references: [customers.id],
  }),
  creator: one(users, {
    fields: [manualDebts.createdBy],
    references: [users.id],
  }),
  payments: many(manualDebtPayments),
}));

export const manualDebtPaymentsRelations = relations(manualDebtPayments, ({ one }) => ({
  manualDebt: one(manualDebts, {
    fields: [manualDebtPayments.manualDebtId],
    references: [manualDebts.id],
  }),
  customer: one(customers, {
    fields: [manualDebtPayments.customerId],
    references: [customers.id],
  }),
  receiver: one(users, {
    fields: [manualDebtPayments.receivedBy],
    references: [users.id],
  }),
}));

// Insert Schemas
export const insertShopSchema = createInsertSchema(shops).omit({ id: true, createdAt: true, updatedAt: true });
export const insertUserSchema = createInsertSchema(users).omit({ id: true, createdAt: true, updatedAt: true, lastLogin: true });
export const insertProductSchema = createInsertSchema(products).omit({ id: true, createdAt: true, updatedAt: true });
export const insertInventoryBatchSchema = createInsertSchema(inventoryBatches).omit({ id: true, createdAt: true });
export const insertSupplierSchema = createInsertSchema(suppliers).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCustomerSchema = createInsertSchema(customers).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSaleSchema = createInsertSchema(sales).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSaleItemSchema = createInsertSchema(saleItems).omit({ id: true });


export const insertProductSalesMethodSchema = createInsertSchema(productSalesMethods).omit({
  id: true,
  createdAt: true,
});

export type ProductSalesMethod = typeof productSalesMethods.$inferSelect;
export type InsertProductSalesMethod = typeof productSalesMethods.$inferInsert;
export const insertPaymentSchema = createInsertSchema(payments).omit({ id: true, createdAt: true });
export const insertOrderSchema = createInsertSchema(orders).omit({ id: true, createdAt: true, updatedAt: true });
export const insertOrderItemSchema = createInsertSchema(orderItems).omit({ id: true,  });
export const insertNotificationSchema = createInsertSchema(notifications).omit({ id: true, createdAt: true });
export const insertNotificationReadSchema = createInsertSchema(notificationReads).omit({ id: true, readAt: true });
export const insertActivityLogSchema = createInsertSchema(activityLogs).omit({ id: true, createdAt: true });
export const insertMaintenanceLogSchema = createInsertSchema(maintenanceLogs).omit({ id: true });
export const insertCurrencyRateSchema = createInsertSchema(currencyRates).omit({ id: true });
export const insertSettingSchema = createInsertSchema(settings).omit({ id: true, updatedAt: true });
export const insertExpenseSchema = createInsertSchema(expenses).omit({ id: true, createdAt: true, updatedAt: true, isApproved: true, approvedBy: true, approvedAt: true });
export const insertFollowUpSchema = createInsertSchema(followUps).omit({ id: true, createdAt: true, updatedAt: true, completedAt: true, completedBy: true });
export const insertAppointmentSchema = createInsertSchema(appointments).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCustomPageSchema = createInsertSchema(customPages).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSupplierProductSchema = createInsertSchema(supplierProducts).omit({ id: true, createdAt: true });
export const insertPagePermissionSchema = createInsertSchema(pagePermissions).omit({ id: true, createdAt: true, updatedAt: true });
export const insertActionPermissionSchema = createInsertSchema(actionPermissions).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCustomerCustomFieldSchema = createInsertSchema(customerCustomFields).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCustomerCustomFieldValueSchema = createInsertSchema(customerCustomFieldValues).omit({ id: true, createdAt: true, updatedAt: true });
export const insertStockMovementSchema = createInsertSchema(stockMovements).omit({ id: true, createdAt: true });
export const insertSupplierPaymentSchema = createInsertSchema(supplierPayments).omit({ id: true, createdAt: true });
export const insertSettlementHistorySchema = createInsertSchema(settlementHistory).omit({ id: true, createdAt: true });
export const insertBackDeskCorrectionSchema = createInsertSchema(backDeskCorrections).omit({ id: true, createdAt: true });
export const insertCashSettlementSchema = z.object({
  userId: z.number().nullable().optional(),
  shopId: z.number().nullable().optional(),
  settlementType: z.enum(["daily", "weekly", "monthly"]),
  status: z.enum(["draft", "submitted", "approved", "rejected", "adjusted"]),
  periodFrom: z.date(),
  periodTo: z.date(),
  openingFloat: z.string(),
  cashSales: z.string(),
  cashPaymentsReceived: z.string(),
  cashExpenses: z.string(),
  supplierCashPayments: z.string(),
  expectedCash: z.string(),
  actualCashCounted: z.string(),
  cashHandedOver: z.string(),
  variance: z.string(),
  totalNonCashCollections: z.string(),
  totalOutstanding: z.string(),
  paymentBreakdownJson: z.string().nullable().optional(),
  denominationBreakdownJson: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  varianceReason: z.string().nullable().optional(),
  submittedBy: z.number().nullable().optional(),
  approvedBy: z.number().nullable().optional(),
  approvedAt: z.date().nullable().optional(),
  approvalNotes: z.string().nullable().optional(),
  referenceNumber: z.string(),
  lockedPeriod: z.boolean().optional(),
});
export const insertShipmentSchema = createInsertSchema(shipments).omit({ id: true, createdAt: true, updatedAt: true });
export const insertShipmentItemSchema = createInsertSchema(shipmentItems).omit({ id: true });

export const insertManualDebtSchema = createInsertSchema(manualDebts, {
  amount: (schema) => schema.min(1, "Amount is required"),
  debtType: (schema) => schema.min(1, "Debt type is required"),
}).omit({
  id: true,
  amountPaid: true,
  balance: true,
  status: true,
  createdAt: true,
  updatedAt: true,
});

export const insertManualDebtPaymentSchema = createInsertSchema(manualDebtPayments, {
  amount: (schema) => schema.min(1, "Amount is required"),
}).omit({
  id: true,
  createdAt: true,
});

// Settlement-related schemas
export const settlementNotesSchema = z.object({
  userId: z.number().optional(),
  shopId: z.number().optional(),
  from: z.string(),
  to: z.string(),
  notes: z.string().default(""),
});

export const settlementExportSchema = z.object({
  format: z.enum(["csv", "pdf"]),
  userId: z.string().optional(),
  shopId: z.string().optional(),
  from: z.string(),
  to: z.string(),
});

export const settlementReconcileSchema = z.object({
  userId: z.number().optional(),
  shopId: z.number().optional(),
  from: z.string(),
  to: z.string(),
});


export const advancedSettlementSummarySchema = z.object({
  userId: z.number().optional(),
  shopId: z.number().optional(),
  from: z.string(),
  to: z.string(),
  settlementType: z.enum(["daily", "weekly", "monthly"]).default("daily"),
  openingFloat: z.coerce.number().default(0),
});

export const cashDenominationSchema = z.object({
  d200: z.coerce.number().min(0).default(0),
  d100: z.coerce.number().min(0).default(0),
  d50: z.coerce.number().min(0).default(0),
  d25: z.coerce.number().min(0).default(0),
  d20: z.coerce.number().min(0).default(0),
  d10: z.coerce.number().min(0).default(0),
  d5: z.coerce.number().min(0).default(0),
  coins: z.coerce.number().min(0).default(0),
});

export const advancedSettlementCreateSchema = z.object({
  userId: z.number().optional(),
  shopId: z.number().optional(),
  from: z.string(),
  to: z.string(),
  settlementType: z.enum(["daily", "weekly", "monthly"]).default("daily"),
  openingFloat: z.coerce.number().default(0),
  actualCashCounted: z.coerce.number().default(0),
  cashHandedOver: z.coerce.number().default(0),
  notes: z.string().optional().default(""),
  varianceReason: z.string().optional().default(""),
  denominationBreakdown: cashDenominationSchema.optional(),
  status: z.enum(["draft", "submitted"]).optional().default("submitted"),
});

export const settlementApprovalSchema = z.object({
  approvalNotes: z.string().optional().default(""),
  status: z.enum(["approved", "rejected", "adjusted"]).default("approved"),
});

export const bulkApproveExpensesSchema = z.object({
  userId: z.number().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  expenseIds: z.array(z.number()).optional(),
});

// Types
export type Shop = typeof shops.$inferSelect;
export type InsertShop = z.infer<typeof insertShopSchema>;
export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type Product = typeof products.$inferSelect;
export type InsertProduct = z.infer<typeof insertProductSchema>;
export type InventoryBatch = typeof inventoryBatches.$inferSelect;
export type InsertInventoryBatch = z.infer<typeof insertInventoryBatchSchema>;
export type Supplier = typeof suppliers.$inferSelect;
export type InsertSupplier = z.infer<typeof insertSupplierSchema>;
export type Shipment = typeof shipments.$inferSelect;
export type InsertShipment = z.infer<typeof insertShipmentSchema>;
export type ShipmentItem = typeof shipmentItems.$inferSelect;
export type InsertShipmentItem = z.infer<typeof insertShipmentItemSchema>;
export type Customer = typeof customers.$inferSelect;
export type InsertCustomer = z.infer<typeof insertCustomerSchema>;
export type Sale = typeof sales.$inferSelect;
export type InsertSale = z.infer<typeof insertSaleSchema>;
export type SaleItem = typeof saleItems.$inferSelect;
export type InsertSaleItem = z.infer<typeof insertSaleItemSchema>;
export type Payment = typeof payments.$inferSelect;
export type InsertPayment = z.infer<typeof insertPaymentSchema>;
export type Order = typeof orders.$inferSelect;
export type InsertOrder = z.infer<typeof insertOrderSchema>;
export type OrderItem = typeof orderItems.$inferSelect;
export type InsertOrderItem = z.infer<typeof insertOrderItemSchema>;
export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = z.infer<typeof insertNotificationSchema>;
export type NotificationRead = typeof notificationReads.$inferSelect;
export type InsertNotificationRead = z.infer<typeof insertNotificationReadSchema>;
export type ActivityLog = typeof activityLogs.$inferSelect;
export type InsertActivityLog = z.infer<typeof insertActivityLogSchema>;
export type MaintenanceLog = typeof maintenanceLogs.$inferSelect;
export type InsertMaintenanceLog = z.infer<typeof insertMaintenanceLogSchema>;
export type CurrencyRate = typeof currencyRates.$inferSelect;
export type InsertCurrencyRate = z.infer<typeof insertCurrencyRateSchema>;
export type Setting = typeof settings.$inferSelect;
export type InsertSetting = z.infer<typeof insertSettingSchema>;
export type Expense = typeof expenses.$inferSelect;
export type InsertExpense = z.infer<typeof insertExpenseSchema>;
export type FollowUp = typeof followUps.$inferSelect;
export type InsertFollowUp = z.infer<typeof insertFollowUpSchema>;
export type Appointment = typeof appointments.$inferSelect;
export type InsertAppointment = z.infer<typeof insertAppointmentSchema>;
export type CustomPage = typeof customPages.$inferSelect;
export type InsertCustomPage = z.infer<typeof insertCustomPageSchema>;
export type SupplierProduct = typeof supplierProducts.$inferSelect;
export type InsertSupplierProduct = z.infer<typeof insertSupplierProductSchema>;
export type PagePermission = typeof pagePermissions.$inferSelect;
export type InsertPagePermission = z.infer<typeof insertPagePermissionSchema>;
export type ActionPermission = typeof actionPermissions.$inferSelect;
export type InsertActionPermission = z.infer<typeof insertActionPermissionSchema>;
export type CustomerCustomField = typeof customerCustomFields.$inferSelect;
export type InsertCustomerCustomField = z.infer<typeof insertCustomerCustomFieldSchema>;
export type CustomerCustomFieldValue = typeof customerCustomFieldValues.$inferSelect;
export type InsertCustomerCustomFieldValue = z.infer<typeof insertCustomerCustomFieldValueSchema>;
export type StockMovement = typeof stockMovements.$inferSelect;
export type InsertStockMovement = z.infer<typeof insertStockMovementSchema>;
export type SupplierPayment = typeof supplierPayments.$inferSelect;
export type InsertSupplierPayment = z.infer<typeof insertSupplierPaymentSchema>;
export type SettlementHistory = typeof settlementHistory.$inferSelect;
export type InsertSettlementHistory = z.infer<typeof insertSettlementHistorySchema>;
export type BackDeskCorrection = typeof backDeskCorrections.$inferSelect;
export type InsertBackDeskCorrection = z.infer<typeof insertBackDeskCorrectionSchema>;
export type CashSettlement = typeof cashSettlements.$inferSelect;
export type InsertCashSettlement = typeof cashSettlements.$inferInsert;

// Login Schema
export const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});
export type LoginInput = z.infer<typeof loginSchema>;

// Profile Update Schema
export const profileUpdateSchema = z.object({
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

export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

// User Creation Schema (Admin only)
export const userCreateSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  role: z.enum(["admin", "employee", "back_desk"]).default("employee"),
  phone: z.string().optional().nullable(),
});

export type UserCreateInput = z.infer<typeof userCreateSchema>;

// Page Permissions Schema
export const pagePermissionSchema = z.object({
  pagePath: z.string().min(1),
  canAccess: z.boolean(),
});

export type PagePermissionInput = z.infer<typeof pagePermissionSchema>;

export const actionPermissionSchema = z.object({
  actionKey: z.string().min(1),
  canAccess: z.boolean(),
});

export type ActionPermissionInput = z.infer<typeof actionPermissionSchema>;

