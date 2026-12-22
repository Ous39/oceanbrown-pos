import { db } from "./db";
import { resolveMethodFactorFromProduct } from "@shared/unit-config";

import { eq, desc, sql, and, or, gt, gte, lte, like, ilike, asc, inArray } from "drizzle-orm";
import bcrypt from "bcrypt";
import {
  shops,
  users,
  products,
  inventoryBatches,
  suppliers,
  supplierProducts,
  customers,
  reservedInventory,
  sales,
  saleItems,
  payments,
  orders,
  orderItems,
  notifications,
  notificationReads,
  activityLogs,
  currencyRates,
  settings,
  expenses,
  followUps,
  appointments,
  customPages,
  pagePermissions,
  actionPermissions,
  customerCustomFields,
  customerCustomFieldValues,
  stockMovements,
  supplierPayments,
  settlementHistory,
  cashSettlements,
  shipments,
  shipmentItems,
  productSalesMethods,
  manualDebts,
  manualDebtPayments,
  insertManualDebtSchema,
  insertManualDebtPaymentSchema,
  type User,
  type InsertUser,
  type Product,
  type InsertProduct,
  type InventoryBatch,
  type InsertInventoryBatch,
  type Supplier,
  type InsertSupplier,
  type SupplierProduct,
  type InsertSupplierProduct,
  type Customer,
  type InsertCustomer,
  type Sale,
  type InsertSale,
  type SaleItem,
  type InsertSaleItem,
  type Payment,
  type InsertPayment,
  type Order,
  type InsertOrder,
  type OrderItem,
  type InsertOrderItem,
  type Notification,
  type InsertNotification,
  type ActivityLog,
  type InsertActivityLog,
  type CurrencyRate,
  type InsertCurrencyRate,
  type Setting,
  type InsertSetting,
  type Expense,
  type InsertExpense,
  type FollowUp,
  type InsertFollowUp,
  type Appointment,
  type InsertAppointment,
  type CustomPage,
  type InsertCustomPage,
  type PagePermission,
  type ActionPermission,
  type CustomerCustomField,
  type InsertCustomerCustomField,
  type CustomerCustomFieldValue,
  type StockMovement,
  type InsertStockMovement,
  type SupplierPayment,
  type InsertSupplierPayment,
  type SettlementHistory,
  type InsertSettlementHistory,
  type CashSettlement,
  type InsertCashSettlement,
} from "@shared/schema";

function toNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

async function deductInventoryBatchesFIFO(tx: any, productId: number, quantityToDeduct: string | number, preferredBatchId?: number | null, shopId?: number | null) {
  let remainingToDeduct = toNumber(quantityToDeduct, 0);
  if (remainingToDeduct <= 0) {
    return { firstBatchId: preferredBatchId ?? null };
  }

  let firstBatchId: number | null = null;
  const seen = new Set<number>();
  const batches: any[] = [];

  if (preferredBatchId) {
    const preferred = await tx.select().from(inventoryBatches).where(eq(inventoryBatches.id, preferredBatchId));
    if (preferred[0] && toNumber(preferred[0].remainingQuantity, 0) > 0) {
      batches.push(preferred[0]);
      seen.add(preferred[0].id);
    }
  }

  const fifoConditions: any[] = [eq(inventoryBatches.productId, productId), gt(inventoryBatches.remainingQuantity, '0')];
  if (shopId) fifoConditions.push(eq(inventoryBatches.shopId, shopId));
  const fifoBatches = await tx.select().from(inventoryBatches)
    .where(and(...fifoConditions))
    .orderBy(asc(inventoryBatches.receivedDate), asc(inventoryBatches.id));

  for (const batch of fifoBatches) {
    if (!seen.has(batch.id)) batches.push(batch);
  }

  for (const batch of batches) {
    if (remainingToDeduct <= 0) break;

    const batchRemaining = toNumber(batch.remainingQuantity, 0);
    if (batchRemaining <= 0) continue;

    const deductAmount = Math.min(batchRemaining, remainingToDeduct);
    const nextRemaining = batchRemaining - deductAmount;

    await tx.update(inventoryBatches)
      .set({ remainingQuantity: nextRemaining.toFixed(2) })
      .where(eq(inventoryBatches.id, batch.id));

    if (!firstBatchId) firstBatchId = batch.id;
    remainingToDeduct -= deductAmount;
  }

  if (remainingToDeduct > 0.00001) {
    throw new Error(`Insufficient stock. Missing ${remainingToDeduct.toFixed(2)} base units for product ${productId}`);
  }

  return { firstBatchId };
}

async function restoreInventoryQuantity(tx: any, productId: number, quantityToRestore: string | number, preferredBatchId?: number | null, shopId?: number | null) {
  let remainingToRestore = toNumber(quantityToRestore, 0);
  if (remainingToRestore <= 0) return;

  if (preferredBatchId) {
    const preferred = await tx.select().from(inventoryBatches).where(eq(inventoryBatches.id, preferredBatchId));
    const batch = preferred[0];
    if (batch) {
      const current = toNumber(batch.remainingQuantity, 0);
      const original = toNumber(batch.quantity, 0);
      const space = Math.max(original - current, 0);
      if (space > 0) {
        const addBack = Math.min(space, remainingToRestore);
        await tx.update(inventoryBatches)
          .set({ remainingQuantity: (current + addBack).toFixed(2) })
          .where(eq(inventoryBatches.id, batch.id));
        remainingToRestore -= addBack;
      }
    }
  }

  if (remainingToRestore <= 0.00001) return;

  const restoreConditions: any[] = [eq(inventoryBatches.productId, productId)];
  if (shopId) restoreConditions.push(eq(inventoryBatches.shopId, shopId));
  const batches = await tx.select().from(inventoryBatches)
    .where(and(...restoreConditions))
    .orderBy(desc(inventoryBatches.receivedDate), desc(inventoryBatches.id));

  for (const batch of batches) {
    if (remainingToRestore <= 0) break;
    if (preferredBatchId && batch.id === preferredBatchId) continue;

    const current = toNumber(batch.remainingQuantity, 0);
    const original = toNumber(batch.quantity, 0);
    const space = Math.max(original - current, 0);
    if (space <= 0) continue;

    const addBack = Math.min(space, remainingToRestore);
    await tx.update(inventoryBatches)
      .set({ remainingQuantity: (current + addBack).toFixed(2) })
      .where(eq(inventoryBatches.id, batch.id));

    remainingToRestore -= addBack;
  }
}


// ============================================
// REPORT TYPES INTERFACES
// ============================================

export interface ReportStats {
  salesSummary: {
    totalSales: number;
    totalRevenue: string;
    averageOrder: string;
    topProducts: Array<{ name: string; quantity: number; revenue: string }>;
  };
  customerStats: {
    totalCustomers: number;
    newCustomers: number;
    topCustomers: Array<{ name: string; totalSpent: string; orderCount: number }>;
  };
  inventoryStats: {
    totalProducts: number;
    lowStockCount: number;
    totalValue: string;
  };
  paymentStats: {
    totalCollected: string;
    pendingAmount: string;
    overdueAmount: string;
  };
}

export interface OrdersReportStats {
  totalOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  averageOrderValue: string;
  orderTimeline: Array<{ status: string; count: number }>;
  topCustomersByOrders: Array<{ name: string; orderCount: number; totalValue: string }>;
}

export interface OrderConversionStats {
  conversionRate: number;
  pendingToConfirmed: number;
  confirmedToProcessing: number;
  processingToDelivered: number;
  averageProcessingTime: number;
}

export interface ProductPerformanceStats {
  id: number;
  name: string;
  sku: string;
  totalSold: number;
  totalRevenue: string;
  averagePrice: string;
  stockLevel: number;
  stockThreshold: number;
  performanceScore: number;
}

export interface ChartData {
  salesTrend: Array<{ date: string; sales: number; revenue: number }>;
  paymentMethods: Array<{ name: string; value: number }>;
  customerTypes: Array<{ name: string; value: number }>;
  orderStatusTrend: Array<{ date: string; status: string; count: number }>;
  trends: {
    revenue: { value: number; change: number };
    salesCount: { value: number; change: number };
    collections: { value: number; change: number };
    orders: { value: number; change: number };
  };
}

// ============================================
// UTILITY CLASSES
// ============================================

class DateRangeHelper {
  getDateRange(period: string): { startDate: Date; endDate: Date } {
    if (period?.startsWith("range:")) {
      const [, startRaw, endRaw] = period.split(":");
      if (/^\d{4}-\d{2}-\d{2}$/.test(startRaw || "") && /^\d{4}-\d{2}-\d{2}$/.test(endRaw || "")) {
        const startDate = new Date(`${startRaw}T00:00:00.000`);
        const endDate = new Date(`${endRaw}T23:59:59.999`);
        if (!Number.isNaN(startDate.getTime()) && !Number.isNaN(endDate.getTime())) {
          return { startDate, endDate };
        }
      }
    }

    const now = new Date();
    const startDate = new Date(now);
    const endDate = new Date(now);

    switch (period) {
      case "today":
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);
        break;
      case "this_week":
        const day = now.getDay();
        const diff = now.getDate() - day + (day === 0 ? -6 : 1);
        startDate.setDate(diff);
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);
        break;
      case "this_month":
        startDate.setDate(1);
        startDate.setHours(0, 0, 0, 0);
        endDate.setMonth(endDate.getMonth() + 1, 0);
        endDate.setHours(23, 59, 59, 999);
        break;
      case "last_month":
        startDate.setMonth(startDate.getMonth() - 1, 1);
        startDate.setHours(0, 0, 0, 0);
        endDate.setMonth(endDate.getMonth(), 0);
        endDate.setHours(23, 59, 59, 999);
        break;
      case "this_year":
        startDate.setMonth(0, 1);
        startDate.setHours(0, 0, 0, 0);
        endDate.setMonth(11, 31);
        endDate.setHours(23, 59, 59, 999);
        break;
      default:
        startDate.setDate(startDate.getDate() - 30);
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);
    }

    return { startDate, endDate };
  }
}

class BatchNumberGenerator {
  generate(productId: number, productSku?: string | null): string {
    const now = new Date();

    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const hh = String(now.getHours()).padStart(2, "0");
    const mi = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");
    const seq = String(now.getTime()).slice(-3);

    const productRef = productSku
      ? productSku.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 6)
      : `P${String(productId).padStart(4, "0")}`;

    return `JFB-${productRef}-${yyyy}${mm}${dd}-${hh}${mi}${ss}-${seq}`;
  }
}

class TransactionManager {
  constructor(private db: any) {}

  async execute<T>(callback: (tx: any) => Promise<T>): Promise<T> {
    return await this.db.transaction(async (tx: any) => {
      return await callback(tx);
    });
  }
}

// ============================================
// REPORT SERVICE
// ============================================

class ReportService {
  private dateRangeHelper: DateRangeHelper;

  constructor(private db: any, private storage: any) {
    this.dateRangeHelper = new DateRangeHelper();
  }

  async getSalesReportStats(period: string, shopId?: number): Promise<ReportStats> {
    const { startDate, endDate } = this.dateRangeHelper.getDateRange(period);

    const salesPeriodConditions = [gte(sales.createdAt, startDate), lte(sales.createdAt, endDate)];
    const customerPeriodConditions = [lte(customers.createdAt, endDate)];
    if (shopId) {
      salesPeriodConditions.push(eq(sales.shopId, shopId));
      customerPeriodConditions.push(eq(customers.shopId, shopId));
    }

    try {
      const salesResult = await this.db
        .select({
          count: sql<number>`COUNT(*)`,
          totalRevenue: sql<string>`COALESCE(SUM(${sales.total}::decimal), 0)`,
          totalSales: sql<number>`COUNT(DISTINCT ${sales.id})`,
        })
        .from(sales)
        .where(and(...salesPeriodConditions));

      const customerResult = await this.db
        .select({
          totalCustomers: sql<number>`COUNT(DISTINCT ${customers.id})`,
          newCustomers: sql<number>`COUNT(DISTINCT CASE WHEN ${customers.createdAt} >= ${startDate} THEN ${customers.id} END)`,
        })
        .from(customers)
        .where(and(...customerPeriodConditions));

      const productsList = await this.storage.getAllProducts(shopId);
      const lowStockCount = productsList.filter(p => p.currentStock <= p.lowStockThreshold).length;
      const totalInventoryValue = productsList.reduce((sum, p) => {
        const costPrice = parseFloat(p.costPrice?.toString() || "0");
        return sum + (costPrice * p.currentStock);
      }, 0);

      const paymentResult = await this.db
        .select({
          totalCollected: sql<string>`COALESCE(SUM(${sales.amountPaid}::decimal), 0)`,
          pendingAmount: sql<string>`COALESCE(SUM(CASE WHEN ${sales.paymentStatus} IN ('pending', 'partial') THEN ${sales.balance}::decimal ELSE 0 END), 0)`,
          overdueAmount: sql<string>`COALESCE(SUM(CASE WHEN ${sales.paymentStatus} = 'overdue' THEN ${sales.balance}::decimal ELSE 0 END), 0)`,
        })
        .from(sales)
        .where(and(...salesPeriodConditions));

      const topProductsResult = await this.db
        .select({
          name: products.name,
          quantity: sql<number>`COALESCE(SUM(${saleItems.quantity}::decimal), 0)`,
          revenue: sql<string>`COALESCE(SUM(${saleItems.totalPrice}::decimal), 0)`,
        })
        .from(saleItems)
        .innerJoin(sales, eq(saleItems.saleId, sales.id))
        .innerJoin(products, eq(saleItems.productId, products.id))
        .where(and(...salesPeriodConditions))
        .groupBy(products.id, products.name)
        .orderBy(sql`SUM(${saleItems.totalPrice}::decimal) DESC`)
        .limit(10);

      const topCustomersResult = await this.db
        .select({
          name: customers.name,
          totalSpent: sql<string>`COALESCE(SUM(${sales.total}::decimal), 0)`,
          orderCount: sql<number>`COUNT(${sales.id})`,
        })
        .from(sales)
        .innerJoin(customers, eq(sales.customerId, customers.id))
        .where(and(...salesPeriodConditions))
        .groupBy(customers.id, customers.name)
        .orderBy(sql`SUM(${sales.total}::decimal) DESC`)
        .limit(10);

      const totalSales = Number(salesResult[0]?.totalSales) || 0;
      const totalRevenue = salesResult[0]?.totalRevenue || "0";
      const averageOrder = totalSales > 0 ? (parseFloat(totalRevenue) / totalSales).toFixed(2) : "0";

      return {
        salesSummary: {
          totalSales,
          totalRevenue,
          averageOrder,
          topProducts: topProductsResult.map(p => ({ name: p.name, quantity: p.quantity, revenue: p.revenue })),
        },
        customerStats: {
          totalCustomers: Number(customerResult[0]?.totalCustomers) || 0,
          newCustomers: Number(customerResult[0]?.newCustomers) || 0,
          topCustomers: topCustomersResult.map(c => ({ name: c.name, totalSpent: c.totalSpent, orderCount: c.orderCount })),
        },
        inventoryStats: {
          totalProducts: productsList.length,
          lowStockCount,
          totalValue: totalInventoryValue.toFixed(2),
        },
        paymentStats: {
          totalCollected: paymentResult[0]?.totalCollected || "0",
          pendingAmount: paymentResult[0]?.pendingAmount || "0",
          overdueAmount: paymentResult[0]?.overdueAmount || "0",
        },
      };
    } catch (error) {
      console.error("Error fetching sales report stats:", error);
      throw new Error("Failed to fetch sales report stats");
    }
  }

  async getChartData(period: string, shopId?: number): Promise<ChartData> {
    const { startDate, endDate } = this.dateRangeHelper.getDateRange(period);

    const previousStartDate = new Date(startDate);
    const previousEndDate = new Date(endDate);
    const timeDiff = endDate.getTime() - startDate.getTime();
    previousStartDate.setTime(previousStartDate.getTime() - timeDiff);
    previousEndDate.setTime(previousEndDate.getTime() - timeDiff);

    const salesPeriodConditions = [gte(sales.createdAt, startDate), lte(sales.createdAt, endDate)];
    const paymentPeriodConditions = [gte(payments.createdAt, startDate), lte(payments.createdAt, endDate)];
    const orderPeriodConditions = [gte(orders.createdAt, startDate), lte(orders.createdAt, endDate)];
    const previousOrderConditions = [gte(orders.createdAt, previousStartDate), lte(orders.createdAt, previousEndDate)];
    if (shopId) {
      salesPeriodConditions.push(eq(sales.shopId, shopId));
      paymentPeriodConditions.push(eq(payments.shopId, shopId));
      orderPeriodConditions.push(eq(orders.shopId, shopId));
      previousOrderConditions.push(eq(orders.shopId, shopId));
    }

    try {
      const salesTrendResult = await this.db
        .select({
          date: sql<string>`DATE(${sales.createdAt})`,
          sales: sql<number>`COUNT(DISTINCT ${sales.id})`,
          revenue: sql<number>`COALESCE(SUM(${sales.total}::decimal), 0)`,
        })
        .from(sales)
        .where(and(...salesPeriodConditions))
        .groupBy(sql`DATE(${sales.createdAt})`)
        .orderBy(sql`DATE(${sales.createdAt})`);

      const paymentMethodsResult = await this.db
        .select({
          name: payments.paymentMethod,
          value: sql<number>`COUNT(*)`,
        })
        .from(payments)
        .where(and(...paymentPeriodConditions))
        .groupBy(payments.paymentMethod);

      const customerTypesResult = await this.db
        .select({
          name: customers.type,
          value: sql<number>`COALESCE(SUM(${sales.total}::decimal), 0)`,
        })
        .from(sales)
        .innerJoin(customers, eq(sales.customerId, customers.id))
        .where(and(...salesPeriodConditions))
        .groupBy(customers.type);

      const orderStatusResult = await this.db
        .select({
          date: sql<string>`DATE(${orders.createdAt})`,
          status: orders.status,
          count: sql<number>`COUNT(*)`,
        })
        .from(orders)
        .where(and(...orderPeriodConditions))
        .groupBy(sql`DATE(${orders.createdAt})`, orders.status)
        .orderBy(sql`DATE(${orders.createdAt})`);

      let currentRevenue = 0;
      let previousRevenue = 0;
      let currentSales = 0;
      let previousSales = 0;
      let currentCollections = 0;
      let previousCollections = 0;
      let currentOrderCount = 0;
      let previousOrderCount = 0;

      const currentStats = await this.getSalesReportStats(period, shopId);
      currentRevenue = parseFloat(currentStats.salesSummary.totalRevenue);
      currentSales = currentStats.salesSummary.totalSales;
      currentCollections = parseFloat(currentStats.paymentStats.totalCollected);

      const previousPeriod = period === "last_month" ? "this_month" : "last_month";
      const previousStats = await this.getSalesReportStats(previousPeriod, shopId);
      previousRevenue = parseFloat(previousStats.salesSummary.totalRevenue);
      previousSales = previousStats.salesSummary.totalSales;
      previousCollections = parseFloat(previousStats.paymentStats.totalCollected);

      const revenueChange = previousRevenue !== 0 ? ((currentRevenue - previousRevenue) / previousRevenue) * 100 : currentRevenue > 0 ? 100 : 0;
      const salesChange = previousSales !== 0 ? ((currentSales - previousSales) / previousSales) * 100 : currentSales > 0 ? 100 : 0;
      const collectionsChange = previousCollections !== 0 ? ((currentCollections - previousCollections) / previousCollections) * 100 : currentCollections > 0 ? 100 : 0;

      const currentOrders = await this.db
        .select({ count: sql<number>`COUNT(*)` })
        .from(orders)
        .where(and(...orderPeriodConditions));

      const previousOrders = await this.db
        .select({ count: sql<number>`COUNT(*)` })
        .from(orders)
        .where(and(...previousOrderConditions));

      currentOrderCount = Number(currentOrders[0]?.count) || 0;
      previousOrderCount = Number(previousOrders[0]?.count) || 0;
      const ordersChange = previousOrderCount !== 0 ? ((currentOrderCount - previousOrderCount) / previousOrderCount) * 100 : currentOrderCount > 0 ? 100 : 0;

      return {
        salesTrend: salesTrendResult.map(r => ({ date: r.date, sales: r.sales, revenue: r.revenue })),
        paymentMethods: paymentMethodsResult.map(r => ({ name: r.name, value: r.value })),
        customerTypes: customerTypesResult.map(r => ({ name: r.name, value: r.value })),
        orderStatusTrend: orderStatusResult.map(r => ({ date: r.date, status: r.status, count: r.count })),
        trends: {
          revenue: { value: currentRevenue, change: revenueChange },
          salesCount: { value: currentSales, change: salesChange },
          collections: { value: currentCollections, change: collectionsChange },
          orders: { value: currentOrderCount, change: ordersChange },
        },
      };
    } catch (error) {
      console.error("Error fetching chart data:", error);
      throw new Error("Failed to fetch chart data");
    }
  }

  async getOrdersReportStats(period: string, shopId?: number): Promise<OrdersReportStats> {
    const { startDate, endDate } = this.dateRangeHelper.getDateRange(period);
    const orderPeriodConditions = [gte(orders.createdAt, startDate), lte(orders.createdAt, endDate)];
    if (shopId) orderPeriodConditions.push(eq(orders.shopId, shopId));

    try {
      const ordersResult = await this.db
        .select({
          totalOrders: sql<number>`COUNT(*)`,
          completedOrders: sql<number>`COUNT(CASE WHEN ${orders.status} IN ('completed', 'delivered') THEN 1 END)`,
          pendingOrders: sql<number>`COUNT(CASE WHEN ${orders.status} IN ('pending', 'confirmed', 'processing') THEN 1 END)`,
          cancelledOrders: sql<number>`COUNT(CASE WHEN ${orders.status} = 'cancelled' THEN 1 END)`,
          totalValue: sql<string>`COALESCE(SUM(${orders.totalAmount}::decimal), 0)`,
        })
        .from(orders)
        .where(and(gte(orders.createdAt, startDate), lte(orders.createdAt, endDate)));

      const orderTimelineResult = await this.db
        .select({
          status: orders.status,
          count: sql<number>`COUNT(*)`,
        })
        .from(orders)
        .where(and(...orderPeriodConditions))
        .groupBy(orders.status);

      const topCustomersResult = await this.db
        .select({
          name: customers.name,
          orderCount: sql<number>`COUNT(${orders.id})`,
          totalValue: sql<string>`COALESCE(SUM(${orders.totalAmount}::decimal), 0)`,
        })
        .from(orders)
        .innerJoin(customers, eq(orders.customerId, customers.id))
        .where(and(...orderPeriodConditions))
        .groupBy(customers.id, customers.name)
        .orderBy(sql`COUNT(${orders.id}) DESC`)
        .limit(10);

      const totalOrders = Number(ordersResult[0]?.totalOrders) || 0;
      const totalValue = ordersResult[0]?.totalValue || "0";
      const averageOrderValue = totalOrders > 0 ? (parseFloat(totalValue) / totalOrders).toFixed(2) : "0";

      return {
        totalOrders,
        completedOrders: Number(ordersResult[0]?.completedOrders) || 0,
        pendingOrders: Number(ordersResult[0]?.pendingOrders) || 0,
        cancelledOrders: Number(ordersResult[0]?.cancelledOrders) || 0,
        averageOrderValue,
        orderTimeline: orderTimelineResult.map(r => ({ status: r.status, count: r.count })),
        topCustomersByOrders: topCustomersResult.map(c => ({ name: c.name, orderCount: c.orderCount, totalValue: c.totalValue })),
      };
    } catch (error) {
      console.error("Error fetching orders report stats:", error);
      throw new Error("Failed to fetch orders report stats");
    }
  }

  async getOrderConversionStats(period: string, shopId?: number): Promise<OrderConversionStats> {
    const { startDate, endDate } = this.dateRangeHelper.getDateRange(period);
    const orderPeriodConditions = [gte(orders.createdAt, startDate), lte(orders.createdAt, endDate)];
    if (shopId) orderPeriodConditions.push(eq(orders.shopId, shopId));

    try {
      const statusChanges = await this.db
        .select({ status: orders.status, updatedAt: orders.updatedAt, createdAt: orders.createdAt })
        .from(orders)
        .where(and(...orderPeriodConditions));

      const totalOrders = statusChanges.length;
      const pendingOrders = statusChanges.filter(o => o.status === 'pending').length;
      const confirmedOrders = statusChanges.filter(o => o.status === 'confirmed').length;
      const processingOrders = statusChanges.filter(o => o.status === 'processing').length;
      const deliveredOrders = statusChanges.filter(o => o.status === 'delivered' || o.status === 'completed').length;

      const pendingToConfirmed = pendingOrders > 0 ? (confirmedOrders / pendingOrders) * 100 : 0;
      const confirmedToProcessing = confirmedOrders > 0 ? (processingOrders / confirmedOrders) * 100 : 0;
      const processingToDelivered = processingOrders > 0 ? (deliveredOrders / processingOrders) * 100 : 0;
      const conversionRate = totalOrders > 0 ? (deliveredOrders / totalOrders) * 100 : 0;

      const completedOrders = statusChanges.filter(o => o.status === 'delivered' || o.status === 'completed');
      let totalProcessingTime = 0;

      for (const order of completedOrders) {
        const createdTime = new Date(order.createdAt).getTime();
        const updatedTime = new Date(order.updatedAt).getTime();
        totalProcessingTime += (updatedTime - createdTime) / (1000 * 60 * 60);
      }

      const averageProcessingTime = completedOrders.length > 0 ? totalProcessingTime / completedOrders.length : 0;

      return {
        conversionRate,
        pendingToConfirmed,
        confirmedToProcessing,
        processingToDelivered,
        averageProcessingTime,
      };
    } catch (error) {
      console.error("Error fetching order conversion stats:", error);
      throw new Error("Failed to fetch order conversion stats");
    }
  }

  async getProductPerformanceStats(period: string, shopId?: number): Promise<ProductPerformanceStats[]> {
    const { startDate, endDate } = this.dateRangeHelper.getDateRange(period);
    const productSalesConditions = [gte(sales.createdAt, startDate), lte(sales.createdAt, endDate)];
    if (shopId) {
      productSalesConditions.push(eq(products.shopId, shopId));
      productSalesConditions.push(eq(sales.shopId, shopId));
    }

    try {
      const productStats = await this.db
        .select({
          id: products.id,
          name: products.name,
          sku: products.sku,
          totalSold: sql<number>`COALESCE(SUM(${saleItems.quantity}::decimal), 0)`,
          totalRevenue: sql<string>`COALESCE(SUM(${saleItems.totalPrice}::decimal), 0)`,
          retailPrice: products.retailPrice,
          stockLevel: sql<number>`COALESCE(SUM(${inventoryBatches.remainingQuantity}::decimal), 0)`,
          stockThreshold: products.lowStockThreshold,
        })
        .from(products)
        .leftJoin(saleItems, eq(products.id, saleItems.productId))
        .leftJoin(sales, eq(saleItems.saleId, sales.id))
        .leftJoin(inventoryBatches, eq(products.id, inventoryBatches.productId))
        .where(and(...productSalesConditions))
        .groupBy(products.id, products.name, products.sku, products.retailPrice, products.lowStockThreshold)
        .orderBy(sql`SUM(${saleItems.totalPrice}::decimal) DESC`);

      const statsArray = productStats.map(p => ({ ...p, revenue: parseFloat(p.totalRevenue), sold: p.totalSold }));
      const maxRevenue = statsArray.reduce((max, p) => Math.max(max, p.revenue), 0);
      const maxSold = statsArray.reduce((max, p) => Math.max(max, p.sold), 0);

      return statsArray.map(p => {
        const averagePrice = p.totalSold > 0 ? p.revenue / p.totalSold : parseFloat(p.retailPrice?.toString() || "0");
        const revenueScore = maxRevenue > 0 ? (p.revenue / maxRevenue) * 40 : 0;
        const salesScore = maxSold > 0 ? (p.sold / maxSold) * 30 : 0;
        const stockScore = p.stockLevel > p.stockThreshold ? 20 : p.stockThreshold > 0 ? (p.stockLevel / p.stockThreshold) * 20 : 0;
        const pricingScore = averagePrice > 0 ? 10 : 0;
        const performanceScore = Math.min(100, Math.round(revenueScore + salesScore + stockScore + pricingScore));

        return {
          id: p.id,
          name: p.name,
          sku: p.sku,
          totalSold: p.sold,
          totalRevenue: p.totalRevenue,
          averagePrice: averagePrice.toFixed(2),
          stockLevel: p.stockLevel,
          stockThreshold: p.stockThreshold,
          performanceScore,
        };
      });
    } catch (error) {
      console.error("Error fetching product performance stats:", error);
      throw new Error("Failed to fetch product performance stats");
    }
  }

  async exportReportData(type: "sales" | "customers" | "inventory" | "payments" | "orders" | "products", format: "csv" | "pdf", period: string, shopId?: number): Promise<any> {
    try {
      switch (type) {
        case "sales":
          return await this.getSalesReportStats(period, shopId);
        case "orders":
          return await this.getOrdersReportStats(period, shopId);
        case "customers": {
          const stats = await this.getSalesReportStats(period, shopId);
          return stats.customerStats;
        }
        case "inventory": {
          const stats = await this.getSalesReportStats(period, shopId);
          return stats.inventoryStats;
        }
        case "payments": {
          const stats = await this.getSalesReportStats(period, shopId);
          return stats.paymentStats;
        }
        case "products":
          return await this.getProductPerformanceStats(period, shopId);
        default:
          throw new Error(`Unknown report type: ${type}`);
      }
    } catch (error) {
      console.error(`Error exporting ${type} report:`, error);
      throw new Error(`Failed to export ${type} report`);
    }
  }
}

// ============================================
// SETTLEMENT SERVICE
// ============================================

class SettlementService {
  private dateRangeHelper: DateRangeHelper;
  private transactionManager: TransactionManager;

  constructor(private db: any, private storage: any) {
    this.dateRangeHelper = new DateRangeHelper();
    this.transactionManager = new TransactionManager(db);
  }

  private toMoney(value: unknown): number {
    const amount = Number.parseFloat(String(value ?? 0));
    if (!Number.isFinite(amount)) return 0;
    return Math.round(amount * 100) / 100;
  }

  private normalizePaymentMethod(value: unknown): string {
    const method = String(value || "other").trim().toLowerCase();
    if (["cash", "mobile_money", "bank_transfer", "credit", "cheque"].includes(method)) {
      return method;
    }
    return "other";
  }

  private addToBreakdown(breakdown: Record<string, number>, method: unknown, amount: unknown): void {
    const key = this.normalizePaymentMethod(method);
    breakdown[key] = this.toMoney((breakdown[key] || 0) + this.toMoney(amount));
  }

  private cashDenominationTotal(denominations: any): number {
    if (!denominations || typeof denominations !== "object") return 0;
    return this.toMoney(
      this.toMoney(denominations.d200) * 200 +
      this.toMoney(denominations.d100) * 100 +
      this.toMoney(denominations.d50) * 50 +
      this.toMoney(denominations.d25) * 25 +
      this.toMoney(denominations.d20) * 20 +
      this.toMoney(denominations.d10) * 10 +
      this.toMoney(denominations.d5) * 5 +
      this.toMoney(denominations.coins)
    );
  }

  async addSettlementNotes(userId: number, fromDate: string, toDate: string, notes: string, shopId?: number): Promise<void> {
    const key = `settlement_notes_${userId}_${shopId || "all"}_${fromDate}_${toDate}`;
    await this.storage.upsertSetting({
      key,
      value: notes,
      description: `Settlement notes for user ${userId} shop ${shopId || "all"} from ${fromDate} to ${toDate}`
    });
  }

  async getSettlementNotes(userId: number, fromDate: string, toDate: string, shopId?: number): Promise<string> {
    const key = `settlement_notes_${userId}_${shopId || "all"}_${fromDate}_${toDate}`;
    const setting = await this.storage.getSetting(key);
    return setting?.value || "";
  }

  async getUserSettlementSummary(userId?: number, fromDate?: Date, toDate?: Date, shopId?: number): Promise<any> {
    const defaultFromDate = fromDate || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const defaultToDate = toDate || new Date();
    defaultFromDate.setHours(0, 0, 0, 0);
    defaultToDate.setHours(23, 59, 59, 999);

    let user: any = null;
    if (userId) user = await this.storage.getUser(userId);

    const salesConditions = [gte(sales.createdAt, defaultFromDate), lte(sales.createdAt, defaultToDate)];
    if (userId) salesConditions.push(eq(sales.createdBy, userId));
    if (shopId) salesConditions.push(eq(sales.shopId, shopId));
    const salesCondition = and(...salesConditions);

    const salesResult = await this.db
      .select({ sale: sales, customerName: customers.name })
      .from(sales)
      .leftJoin(customers, eq(sales.customerId, customers.id))
      .where(salesCondition);

    const paymentConditions = [gte(payments.createdAt, defaultFromDate), lte(payments.createdAt, defaultToDate)];
    if (userId) paymentConditions.push(eq(payments.receivedBy, userId));
    if (shopId) paymentConditions.push(eq(payments.shopId, shopId));
    const paymentsCondition = and(...paymentConditions);

    const paymentsResult = await this.db
      .select({ payment: payments })
      .from(payments)
      .where(paymentsCondition);

    const expenseConditions = [gte(expenses.createdAt, defaultFromDate), lte(expenses.createdAt, defaultToDate)];
    if (userId) expenseConditions.push(eq(expenses.createdBy, userId));
    if (shopId) expenseConditions.push(eq(expenses.shopId, shopId));
    const expensesCondition = and(...expenseConditions);

    const expensesResult = await this.db
      .select({ expense: expenses })
      .from(expenses)
      .where(expensesCondition);

    const salesTotalAmount = salesResult.reduce((sum: number, s: any) => sum + parseFloat(s.sale.total), 0);
    const salesCollected = salesResult.reduce((sum: number, s: any) => sum + parseFloat(s.sale.amountPaid), 0);
    const salesOutstanding = salesResult.reduce((sum: number, s: any) => sum + parseFloat(s.sale.balance), 0);
    const paymentsTotal = paymentsResult.reduce((sum: number, p: any) => sum + parseFloat(p.payment.amount), 0);
    const expensesTotal = expensesResult.reduce((sum: number, e: any) => sum + parseFloat(e.expense.amount), 0);
    const expensesApproved = expensesResult.filter((e: any) => e.expense.isApproved).reduce((sum: number, e: any) => sum + parseFloat(e.expense.amount), 0);
    const expensesPending = expensesResult.filter((e: any) => !e.expense.isApproved).reduce((sum: number, e: any) => sum + parseFloat(e.expense.amount), 0);

    const orderConditions = [gte(orders.createdAt, defaultFromDate), lte(orders.createdAt, defaultToDate)];
    if (userId) orderConditions.push(eq(orders.createdBy, userId));
    if (shopId) orderConditions.push(eq(orders.shopId, shopId));
    const ordersCondition = and(...orderConditions);

    const ordersResult = await this.db
      .select({ order: orders })
      .from(orders)
      .where(ordersCondition);

    const ordersTotal = ordersResult.reduce((sum: number, o: any) => sum + parseFloat(o.order.totalAmount), 0);
    const ordersPending = ordersResult.filter((o: any) => ["pending", "confirmed", "processing"].includes(o.order.status))
      .reduce((sum: number, o: any) => sum + parseFloat(o.order.totalAmount), 0);
    const ordersCompleted = ordersResult.filter((o: any) => ["completed", "delivered"].includes(o.order.status))
      .reduce((sum: number, o: any) => sum + parseFloat(o.order.totalAmount), 0);
    const netPosition = salesCollected - expensesTotal;

    return {
      user,
      shopId: shopId || null,
      sales: { count: salesResult.length, total: salesTotalAmount, collected: salesCollected, outstanding: salesOutstanding },
      payments: { count: paymentsResult.length, total: paymentsTotal },
      expenses: { count: expensesResult.length, total: expensesTotal, approved: expensesApproved, pending: expensesPending },
      orders: { count: ordersResult.length, total: ordersTotal, pending: ordersPending, completed: ordersCompleted },
      netPosition,
    };
  }

  async getSettlementDetails(userId?: number, fromDate?: Date, toDate?: Date, shopId?: number): Promise<any[]> {
    const defaultFromDate = fromDate || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const defaultToDate = toDate || new Date();
    defaultFromDate.setHours(0, 0, 0, 0);
    defaultToDate.setHours(23, 59, 59, 999);

    const details: any[] = [];

    const salesConditions = [gte(sales.createdAt, defaultFromDate), lte(sales.createdAt, defaultToDate)];
    if (userId) salesConditions.push(eq(sales.createdBy, userId));
    if (shopId) salesConditions.push(eq(sales.shopId, shopId));
    const salesCondition = and(...salesConditions);

    const salesResult = await this.db
      .select({ sale: sales, customerName: customers.name })
      .from(sales)
      .leftJoin(customers, eq(sales.customerId, customers.id))
      .where(salesCondition);

    for (const s of salesResult) {
      details.push({
        type: "sale",
        id: s.sale.id,
        date: s.sale.createdAt,
        reference: s.sale.invoiceNumber,
        description: `Sale to ${s.customerName || "Customer"}`,
        amount: parseFloat(s.sale.total),
        status: s.sale.paymentStatus,
        shopId: s.sale.shopId || null,
      });
    }

    const paymentConditions = [gte(payments.createdAt, defaultFromDate), lte(payments.createdAt, defaultToDate)];
    if (userId) paymentConditions.push(eq(payments.receivedBy, userId));
    if (shopId) paymentConditions.push(eq(payments.shopId, shopId));
    const paymentsCondition = and(...paymentConditions);

    const paymentsResult = await this.db
      .select({ payment: payments, customerName: customers.name, invoiceNumber: sales.invoiceNumber })
      .from(payments)
      .leftJoin(customers, eq(payments.customerId, customers.id))
      .leftJoin(sales, eq(payments.saleId, sales.id))
      .where(paymentsCondition);

    for (const p of paymentsResult) {
      details.push({
        type: "payment",
        id: p.payment.id,
        date: p.payment.createdAt,
        reference: p.payment.referenceNumber || `PAY-${p.payment.id}`,
        description: `Payment from ${p.customerName || "Customer"}${p.invoiceNumber ? ` for ${p.invoiceNumber}` : ""}`,
        amount: parseFloat(p.payment.amount),
        status: null,
        shopId: p.payment.shopId || null,
      });
    }

    const expenseConditions = [gte(expenses.createdAt, defaultFromDate), lte(expenses.createdAt, defaultToDate)];
    if (userId) expenseConditions.push(eq(expenses.createdBy, userId));
    if (shopId) expenseConditions.push(eq(expenses.shopId, shopId));
    const expensesCondition = and(...expenseConditions);

    const expensesResult = await this.db
      .select({ expense: expenses, firstName: users.firstName, lastName: users.lastName })
      .from(expenses)
      .leftJoin(users, eq(expenses.createdBy, users.id))
      .where(expensesCondition);

    for (const e of expensesResult) {
      details.push({
        type: "expense",
        id: e.expense.id,
        date: e.expense.createdAt,
        reference: `EXP-${e.expense.id}`,
        description: e.expense.description,
        amount: parseFloat(e.expense.amount),
        status: e.expense.isApproved ? "approved" : "pending",
        shopId: e.expense.shopId || null,
      });
    }

    details.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return details;
  }

  async getSettlementExportData(userId?: number, fromDate?: Date, toDate?: Date, shopId?: number): Promise<any> {
    const [summary, details] = await Promise.all([
      this.getUserSettlementSummary(userId, fromDate, toDate, shopId),
      this.getSettlementDetails(userId, fromDate, toDate, shopId)
    ]);
    return { summary, details };
  }

  async reconcileSettlement(userId?: number, fromDate?: Date, toDate?: Date, shopId?: number): Promise<any> {
    const summary = await this.getUserSettlementSummary(userId, fromDate, toDate, shopId);
    const tolerance = 0.01;
    const difference = Math.abs(summary.sales.collected - summary.payments.total);
    const match = difference < tolerance;

    return {
      salesToPayments: { match, salesCollected: summary.sales.collected, paymentsTotal: summary.payments.total, difference },
      outstandingAmount: summary.sales.outstanding,
      expensesPending: summary.expenses.pending,
      overallReconciled: summary.sales.outstanding === 0 && summary.expenses.pending === 0
    };
  }

  async bulkApproveExpenses(expenseIds: number[], approvedBy: number): Promise<number> {
    if (!expenseIds?.length) return 0;

    let approvedCount = 0;
    for (const expenseId of expenseIds) {
      try {
        const expense = await this.storage.getExpense(expenseId);
        if (!expense || expense.isApproved) continue;

        const approvedExpense = await this.storage.approveExpense(expenseId, approvedBy);
        if (approvedExpense) approvedCount++;
      } catch (error) {
        console.error(`Failed to approve expense ${expenseId}:`, error);
      }
    }
    return approvedCount;
  }

  async getSettlementReconciliationSummary(userId?: number, fromDate?: Date, toDate?: Date, shopId?: number): Promise<any> {
    const [summary, reconciliationStatus] = await Promise.all([
      this.getUserSettlementSummary(userId, fromDate, toDate, shopId),
      this.reconcileSettlement(userId, fromDate, toDate, shopId)
    ]);
    return { summary, reconciliationStatus };
  }

  async getAdvancedSettlementSummary(userId?: number, fromDate?: Date, toDate?: Date, settlementType: "daily" | "weekly" | "monthly" = "daily", openingFloat: number = 0, shopId?: number): Promise<any> {
    const periodFrom = fromDate ? new Date(fromDate) : new Date(Date.now() - 24 * 60 * 60 * 1000);
    const periodTo = toDate ? new Date(toDate) : new Date();
    periodFrom.setHours(0, 0, 0, 0);
    periodTo.setHours(23, 59, 59, 999);

    const salesConditions = [gte(sales.createdAt, periodFrom), lte(sales.createdAt, periodTo)];
    const paymentConditions = [gte(payments.createdAt, periodFrom), lte(payments.createdAt, periodTo)];
    const expenseConditions = [gte(expenses.createdAt, periodFrom), lte(expenses.createdAt, periodTo)];
    const supplierPaymentConditions = [gte(supplierPayments.createdAt, periodFrom), lte(supplierPayments.createdAt, periodTo)];
    const manualDebtPaymentConditions = [gte(manualDebtPayments.createdAt, periodFrom), lte(manualDebtPayments.createdAt, periodTo)];

    if (shopId) {
      salesConditions.push(eq(sales.shopId, shopId));
      paymentConditions.push(eq(payments.shopId, shopId));
      expenseConditions.push(eq(expenses.shopId, shopId));
      supplierPaymentConditions.push(eq(supplierPayments.shopId, shopId));
      manualDebtPaymentConditions.push(eq(manualDebtPayments.shopId, shopId));
    }

    if (userId) {
      salesConditions.push(eq(sales.createdBy, userId));
      paymentConditions.push(eq(payments.receivedBy, userId));
      expenseConditions.push(eq(expenses.createdBy, userId));
      supplierPaymentConditions.push(eq(supplierPayments.paidBy, userId));
      manualDebtPaymentConditions.push(eq(manualDebtPayments.receivedBy, userId));
    }

    const [salesRows, paymentRows, expenseRows, supplierPaymentRows, manualDebtPaymentRows, user] = await Promise.all([
      this.db.select().from(sales).where(and(...salesConditions)),
      this.db.select().from(payments).where(and(...paymentConditions)),
      this.db.select().from(expenses).where(and(...expenseConditions)),
      this.db.select().from(supplierPayments).where(and(...supplierPaymentConditions)),
      this.db.select().from(manualDebtPayments).where(and(...manualDebtPaymentConditions)),
      userId ? this.storage.getUser(userId) : Promise.resolve(null),
    ]);

    const paymentBreakdown: Record<string, number> = {
      cash: 0,
      mobile_money: 0,
      bank_transfer: 0,
      credit: 0,
      cheque: 0,
      other: 0,
    };

    for (const payment of paymentRows) {
      this.addToBreakdown(paymentBreakdown, payment.paymentMethod, payment.amount);
    }

    for (const payment of manualDebtPaymentRows) {
      this.addToBreakdown(paymentBreakdown, payment.paymentMethod, payment.amount);
    }

    const salesTotal = salesRows.reduce((sum: number, row: any) => this.toMoney(sum + this.toMoney(row.total)), 0);
    const amountPaidOnSales = salesRows.reduce((sum: number, row: any) => this.toMoney(sum + this.toMoney(row.amountPaid)), 0);
    const outstanding = salesRows.reduce((sum: number, row: any) => this.toMoney(sum + this.toMoney(row.balance)), 0);
    const expensesTotal = expenseRows.reduce((sum: number, row: any) => this.toMoney(sum + this.toMoney(row.amount)), 0);
    const approvedExpenses = expenseRows.filter((row: any) => row.isApproved).reduce((sum: number, row: any) => this.toMoney(sum + this.toMoney(row.amount)), 0);
    const pendingExpenses = expenseRows.filter((row: any) => !row.isApproved).reduce((sum: number, row: any) => this.toMoney(sum + this.toMoney(row.amount)), 0);
    const supplierPaymentsTotal = supplierPaymentRows.reduce((sum: number, row: any) => this.toMoney(sum + this.toMoney(row.amount)), 0);
    const supplierCashPayments = supplierPaymentRows
      .filter((row: any) => this.normalizePaymentMethod(row.paymentMethod) === "cash")
      .reduce((sum: number, row: any) => this.toMoney(sum + this.toMoney(row.amount)), 0);
    const directDebtCollections = manualDebtPaymentRows.reduce((sum: number, row: any) => this.toMoney(sum + this.toMoney(row.amount)), 0);

    const electronicCollections = this.toMoney(
      (paymentBreakdown.mobile_money || 0) +
      (paymentBreakdown.bank_transfer || 0) +
      (paymentBreakdown.cheque || 0) +
      (paymentBreakdown.credit || 0) +
      (paymentBreakdown.other || 0)
    );
    const cashCollections = this.toMoney(paymentBreakdown.cash || 0);
    const expectedCash = this.toMoney(this.toMoney(openingFloat) + cashCollections - approvedExpenses - supplierCashPayments);
    const collectionGap = this.toMoney(amountPaidOnSales + directDebtCollections - Object.values(paymentBreakdown).reduce((sum, value) => this.toMoney(sum + value), 0));

    return {
      user,
      shopId: shopId || null,
      period: { from: periodFrom, to: periodTo },
      totals: {
        salesTotal,
        amountPaidOnSales,
        outstanding,
        expensesTotal,
        approvedExpenses,
        pendingExpenses,
        supplierPaymentsTotal,
        supplierCashPayments,
        directDebtCollections,
        collectionGap,
      },
      cashAccountability: {
        openingFloat: this.toMoney(openingFloat),
        cashSales: cashCollections,
        cashPaymentsReceived: cashCollections,
        cashExpenses: approvedExpenses,
        supplierCashPayments,
        expectedCash,
        totalNonCashCollections: electronicCollections,
      },
      counts: {
        sales: salesRows.length,
        payments: paymentRows.length + manualDebtPaymentRows.length,
        expenses: expenseRows.length,
        supplierPayments: supplierPaymentRows.length,
      },
      paymentBreakdown,
      sourceData: {
        sales: salesRows,
        payments: paymentRows,
        manualDebtPayments: manualDebtPaymentRows,
        expenses: expenseRows,
        supplierPayments: supplierPaymentRows,
      },
      settlementType,
      warnings: {
        hasPendingExpenses: pendingExpenses > 0,
        hasOutstandingSales: outstanding > 0,
        hasCollectionGap: Math.abs(collectionGap) > 0.01,
      },
    };
  }

  async createAdvancedSettlement(data: InsertCashSettlement): Promise<any> {
    const [settlement] = await this.db.insert(cashSettlements).values(data).returning();
    return settlement;
  }

  async updateAdvancedSettlementStatus(id: number, status: 'approved' | 'rejected' | 'adjusted', approvedBy: number, approvalNotes?: string): Promise<any> {
    const [updated] = await this.db.update(cashSettlements)
      .set({ status, approvedBy, approvedAt: new Date(), approvalNotes: approvalNotes || null, lockedPeriod: status === 'approved', updatedAt: new Date() })
      .where(eq(cashSettlements.id, id))
      .returning();
    return updated;
  }

  async getAdvancedSettlements(userId?: number, shopId?: number): Promise<any[]> {
    const conditions: any[] = [];
    if (userId) conditions.push(eq(cashSettlements.userId, userId));
    if (shopId) conditions.push(eq(cashSettlements.shopId, shopId));
    if (conditions.length) {
      return this.db.select().from(cashSettlements).where(and(...conditions)).orderBy(desc(cashSettlements.createdAt));
    }
    return this.db.select().from(cashSettlements).orderBy(desc(cashSettlements.createdAt));
  }

  async getAdvancedSettlementById(id: number): Promise<any | undefined> {
    const [settlement] = await this.db.select().from(cashSettlements).where(eq(cashSettlements.id, id));
    return settlement;
  }
}

// ============================================
// MAIN DATABASE STORAGE CLASS
// ============================================

export class DatabaseStorage {
  private reportService: ReportService;
  private settlementService: SettlementService;
  private transactionManager: TransactionManager;
  private dateRangeHelper: DateRangeHelper;
  private batchGenerator: BatchNumberGenerator;

  constructor() {
    this.reportService = new ReportService(db, this);
    this.settlementService = new SettlementService(db, this);
    this.transactionManager = new TransactionManager(db);
    this.dateRangeHelper = new DateRangeHelper();
    this.batchGenerator = new BatchNumberGenerator();
  }

  // ============================================
  // USER MANAGEMENT
  // ============================================
  
  async getUser(id: number): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  }

  async createUser(data: InsertUser): Promise<User> {
    const hashedPassword = await bcrypt.hash(data.password, 10);
    const [user] = await db.insert(users).values({
      ...data,
      password: hashedPassword,
    }).returning();
    return user;
  }

  async updateUser(id: number, data: Partial<InsertUser>): Promise<User | undefined> {
    if (data.password) {
      data.password = await bcrypt.hash(data.password, 10);
    }
    const [user] = await db.update(users)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();
    return user;
  }

  async getAllUsers(): Promise<User[]> {
    return db.select().from(users).orderBy(asc(users.firstName));
  }

  // ============================================
  // PRODUCT MANAGEMENT
  // ============================================
  
  async getProduct(id: number): Promise<Product | undefined> {
    const [product] = await db.select().from(products).where(eq(products.id, id));
    return product;
  }

  async getAllProducts(shopId?: number): Promise<(Product & { currentStock: number })[]> {
    const productsList = shopId
      ? await db.select().from(products).where(eq(products.shopId, shopId)).orderBy(asc(products.name))
      : await db.select().from(products).orderBy(asc(products.name));
    return Promise.all(
      productsList.map(async (product) => ({
        ...product,
        currentStock: await this.getProductStock(product.id, shopId)
      }))
    );
  }

  async createProduct(data: InsertProduct): Promise<Product> {
    const [product] = await db.insert(products).values(data).returning();
    return product;
  }

  async updateProduct(id: number, data: Partial<InsertProduct>): Promise<Product | undefined> {
    const [product] = await db.update(products)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(products.id, id))
      .returning();
    return product;
  }

  async deleteProduct(id: number): Promise<boolean> {
    await db.delete(products).where(eq(products.id, id));
    return true;
  }

  async getProductSalesMethods(productId: number): Promise<any[]> {
    return await db
      .select()
      .from(productSalesMethods)
      .where(and(eq(productSalesMethods.productId, productId), eq(productSalesMethods.isActive, true)))
      .orderBy(desc(productSalesMethods.isDefault), asc(productSalesMethods.methodName));
  }

  async getProductSalesMethodById(id: number): Promise<any | undefined> {
    const [method] = await db
      .select()
      .from(productSalesMethods)
      .where(eq(productSalesMethods.id, id));
    return method;
  }

  async replaceProductSalesMethods(productId: number, methods: any[]): Promise<any[]> {
    const product = await this.getProduct(productId);
    const existing = await db
      .select()
      .from(productSalesMethods)
      .where(eq(productSalesMethods.productId, productId));

    const existingByName = new Map(
      existing.map((method) => [String(method.methodName || "").trim().toLowerCase(), method])
    );

    const normalizedMethods = (methods || [])
      .map((method) => ({
        productId,
        methodName: String(method.methodName || "").trim(),
        factor: resolveMethodFactorFromProduct(product || {}, String(method.methodName || "").trim(), method.factor)
          .toFixed(4)
          .replace(/\.?0+$/, ""),
        retailPrice: String(method.retailPrice || "0"),
        wholesalePrice: String(method.wholesalePrice || "0"),
        isDefault: !!method.isDefault,
        isActive: method.isActive !== false,
      }))
      .filter((method) => method.methodName.length > 0);

    const defaultCount = normalizedMethods.filter((m) => m.isDefault).length;
    if (defaultCount === 0 && normalizedMethods.length > 0) {
      normalizedMethods[0].isDefault = true;
    }

    const keepNames = new Set<string>();

    for (const method of normalizedMethods) {
      const key = method.methodName.toLowerCase();
      keepNames.add(key);
      const current = existingByName.get(key);

      if (current) {
        await db
          .update(productSalesMethods)
          .set({
            factor: method.factor,
            retailPrice: method.retailPrice,
            wholesalePrice: method.wholesalePrice,
            isDefault: method.isDefault,
            isActive: method.isActive,
          })
          .where(eq(productSalesMethods.id, current.id));
      } else {
        await db.insert(productSalesMethods).values(method);
      }
    }

    for (const method of existing) {
      const key = String(method.methodName || "").trim().toLowerCase();
      if (!keepNames.has(key)) {
        await db
          .update(productSalesMethods)
          .set({ isActive: false, isDefault: false })
          .where(eq(productSalesMethods.id, method.id));
      }
    }

    return this.getProductSalesMethods(productId);
  }

  // ============================================
  // INVENTORY BATCH MANAGEMENT
  // ============================================
  
  async getBatch(id: number): Promise<InventoryBatch | undefined> {
    const [batch] = await db.select().from(inventoryBatches).where(eq(inventoryBatches.id, id));
    return batch;
  }

  async getAllBatches(shopId?: number): Promise<(InventoryBatch & { productName: string; productSku: string; unit: string; subUnitName: string | null; subUnitsPerUnit: string | null; weightUnit: string | null; weightPerUnit: string | null; })[]> {
    const batchesQuery = db
      .select({
        batch: inventoryBatches,
        productName: products.name,
        productSku: products.sku,
        unit: products.unit,
        subUnitName: products.subUnitName,
        subUnitsPerUnit: products.subUnitsPerUnit,
        weightUnit: products.weightUnit,
        weightPerUnit: products.weightPerUnit,
      })
      .from(inventoryBatches)
      .leftJoin(products, eq(inventoryBatches.productId, products.id));

    const batches = shopId
      ? await batchesQuery.where(eq(inventoryBatches.shopId, shopId)).orderBy(desc(inventoryBatches.receivedDate))
      : await batchesQuery.orderBy(desc(inventoryBatches.receivedDate));

    return batches.map((b) => ({
      ...b.batch,
      productName: b.productName || "",
      productSku: b.productSku || "",
      unit: b.unit || "kg",
      subUnitName: b.subUnitName || null,
      subUnitsPerUnit: b.subUnitsPerUnit || null,
      weightUnit: b.weightUnit || null,
      weightPerUnit: b.weightPerUnit || null,
    }));
  }

  async createBatch(data: InsertInventoryBatch): Promise<InventoryBatch> {
    return this.transactionManager.execute(async (tx) => {
      const productId = Number(data.productId);
      const product = await this.getProduct(productId);
      if (!product) throw new Error("Product not found");

      const totalCost = parseFloat(data.totalCost || "0");
      const amountPaid = parseFloat(data.amountPaid || "0");
      const remainingBalance = Math.max(0, totalCost - amountPaid);

      const paymentStatus = remainingBalance <= 0 ? "paid" : amountPaid > 0 ? "partial" : "credit";
      const batchNumber = (data.batchNumber && String(data.batchNumber).trim()) ||
        this.batchGenerator.generate(productId, product.sku);

      const [batch] = await tx.insert(inventoryBatches).values({
        ...data,
        batchNumber,
        amountPaid: amountPaid.toString(),
        remainingBalance: remainingBalance.toString(),
        paymentStatus,
      }).returning();

      if (batch.supplierId && remainingBalance > 0) {
        await this.updateSupplierBalance(batch.supplierId, remainingBalance.toString());
      }

      return batch;
    });
  }

  async updateBatch(id: number, data: Partial<InsertInventoryBatch>): Promise<InventoryBatch | undefined> {
    return this.transactionManager.execute(async (tx) => {
      const existing = await this.getBatch(id);
      if (!existing) return undefined;

      const oldRemaining = parseFloat(existing.remainingBalance || "0");
      const newTotalCost = data.totalCost !== undefined ? parseFloat(data.totalCost) : parseFloat(existing.totalCost || "0");
      const newAmountPaid = data.amountPaid !== undefined ? parseFloat(data.amountPaid) : parseFloat(existing.amountPaid || "0");
      const newRemaining = Math.max(0, newTotalCost - newAmountPaid);
      const newPaymentStatus = newRemaining <= 0 ? "paid" : newAmountPaid > 0 ? "partial" : "credit";

      const [updated] = await tx.update(inventoryBatches)
        .set({ ...data, remainingBalance: newRemaining.toString(), paymentStatus: newPaymentStatus })
        .where(eq(inventoryBatches.id, id))
        .returning();

      if (!updated) return undefined;

      const oldSupplierId = existing.supplierId;
      const newSupplierId = updated.supplierId;

      if (oldSupplierId && oldRemaining > 0) {
        await this.updateSupplierBalance(oldSupplierId, `-${oldRemaining}`);
      }

      if (newSupplierId && newRemaining > 0) {
        await this.updateSupplierBalance(newSupplierId, newRemaining.toString());
      }

      return updated;
    });
  }

  async getProductStock(productId: number, shopId?: number): Promise<number> {
    const conditions: any[] = [eq(inventoryBatches.productId, productId)];
    if (shopId) conditions.push(eq(inventoryBatches.shopId, shopId));
    const result = await db
      .select({ total: sql<string>`COALESCE(SUM(${inventoryBatches.remainingQuantity}), 0)` })
      .from(inventoryBatches)
      .where(and(...conditions));
    return parseFloat(result[0]?.total || "0");
  }

  // ============================================
  // SUPPLIER MANAGEMENT
  // ============================================
  
  async getSupplier(id: number): Promise<Supplier | undefined> {
    const [supplier] = await db.select().from(suppliers).where(eq(suppliers.id, id));
    return supplier;
  }

  async getAllSuppliers(shopId?: number): Promise<Supplier[]> {
    return shopId
      ? db.select().from(suppliers).where(eq(suppliers.shopId, shopId)).orderBy(asc(suppliers.name))
      : db.select().from(suppliers).orderBy(asc(suppliers.name));
  }

  async createSupplier(data: InsertSupplier): Promise<Supplier> {
    const [supplier] = await db.insert(suppliers).values(data).returning();
    return supplier;
  }

  async updateSupplier(id: number, data: Partial<InsertSupplier>): Promise<Supplier | undefined> {
    const [supplier] = await db.update(suppliers)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(suppliers.id, id))
      .returning();
    return supplier;
  }

  async updateSupplierBalance(id: number, amount: string): Promise<void> {
    await db.update(suppliers)
      .set({
        currentBalance: sql`COALESCE(${suppliers.currentBalance}, 0) + ${amount}::decimal`,
        updatedAt: new Date(),
      })
      .where(eq(suppliers.id, id));
  }

  async deleteSupplier(id: number): Promise<boolean> {
    await db.delete(suppliers).where(eq(suppliers.id, id));
    return true;
  }

  // ============================================
  // SUPPLIER PRODUCTS MANAGEMENT
  // ============================================
  
  async getSupplierProducts(supplierId: number): Promise<(SupplierProduct & { productName: string; productSku: string })[]> {
    return await db
      .select({
        id: supplierProducts.id,
        supplierId: supplierProducts.supplierId,
        productId: supplierProducts.productId,
        isPreferred: supplierProducts.isPreferred,
        leadTimeDays: supplierProducts.leadTimeDays,
        minimumOrderQuantity: supplierProducts.minimumOrderQuantity,
        unitCost: supplierProducts.unitCost,
        notes: supplierProducts.notes,
        createdAt: supplierProducts.createdAt,
        productName: products.name,
        productSku: products.sku,
      })
      .from(supplierProducts)
      .innerJoin(products, eq(supplierProducts.productId, products.id))
      .where(eq(supplierProducts.supplierId, supplierId))
      .orderBy(asc(products.name));
  }

  async setSupplierProducts(supplierId: number, productIds: number[]): Promise<void> {
    await db.delete(supplierProducts).where(eq(supplierProducts.supplierId, supplierId));
    if (productIds.length > 0) {
      await db.insert(supplierProducts).values(
        productIds.map(productId => ({ supplierId, productId }))
      );
    }
  }

  async addSupplierProduct(data: InsertSupplierProduct): Promise<SupplierProduct> {
    const [sp] = await db.insert(supplierProducts).values(data).returning();
    return sp;
  }

  async updateSupplierProduct(id: number, data: Partial<InsertSupplierProduct>): Promise<SupplierProduct | undefined> {
    const [sp] = await db.update(supplierProducts)
      .set(data)
      .where(eq(supplierProducts.id, id))
      .returning();
    return sp;
  }

  async removeSupplierProduct(supplierId: number, productId: number): Promise<boolean> {
    await db.delete(supplierProducts).where(
      and(
        eq(supplierProducts.supplierId, supplierId),
        eq(supplierProducts.productId, productId)
      )
    );
    return true;
  }

  // ============================================
  // CUSTOMER MANAGEMENT
  // ============================================
  
  async getCustomer(id: number): Promise<Customer | undefined> {
    const [customer] = await db.select().from(customers).where(eq(customers.id, id));
    return customer;
  }

  async getAllCustomers(shopId?: number): Promise<Customer[]> {
    return shopId
      ? db.select().from(customers).where(eq(customers.shopId, shopId)).orderBy(asc(customers.name))
      : db.select().from(customers).orderBy(asc(customers.name));
  }

  async createCustomer(data: InsertCustomer): Promise<Customer> {
    const [customer] = await db.insert(customers).values(data).returning();
    return customer;
  }

  async updateCustomer(id: number, data: Partial<InsertCustomer>): Promise<Customer | undefined> {
    const [customer] = await db.update(customers)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(customers.id, id))
      .returning();
    return customer;
  }

  async deleteCustomer(id: number): Promise<boolean> {
    await db.delete(customers).where(eq(customers.id, id));
    return true;
  }

  async updateCustomerBalance(id: number, amount: string): Promise<void> {
    const parsedAmount = Number.parseFloat(String(amount ?? "0"));
    if (!Number.isFinite(parsedAmount) || parsedAmount === 0) return;

    await db.update(customers)
      .set({
        currentBalance: sql`GREATEST(0, ${customers.currentBalance} + ${parsedAmount.toFixed(2)}::decimal)`,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, id));
  }

  // ============================================
  // SALES MANAGEMENT
  // ============================================
  
  async getSale(id: number): Promise<Sale | undefined> {
    const [sale] = await db.select().from(sales).where(eq(sales.id, id));
    return sale;
  }

  async getAllSales(shopId?: number): Promise<(Sale & { customerName: string; customerType: string; customerPhone?: string; customerEmail?: string })[]> {
    const salesQuery = db
      .select({
        sale: sales,
        customerName: customers.name,
        customerType: customers.type,
        customerPhone: customers.phone,
        customerEmail: customers.email,
      })
      .from(sales)
      .leftJoin(customers, eq(sales.customerId, customers.id));

    const salesList = shopId
      ? await salesQuery.where(eq(sales.shopId, shopId)).orderBy(desc(sales.createdAt))
      : await salesQuery.orderBy(desc(sales.createdAt));

    return salesList.map((s) => ({
      ...s.sale,
      customerName: s.customerName || "",
      customerType: s.customerType || "",
      customerPhone: s.customerPhone || undefined,
      customerEmail: s.customerEmail || undefined,
    }));
  }

  async getUnpaidSales(shopId?: number): Promise<(Sale & { customerName: string })[]> {
    const conditions: any[] = [or(
        eq(sales.paymentStatus, "pending"),
        eq(sales.paymentStatus, "partial")
      )];
    if (shopId) conditions.push(eq(sales.shopId, shopId));
    const salesList = await db
      .select({
        sale: sales,
        customerName: customers.name,
      })
      .from(sales)
      .leftJoin(customers, eq(sales.customerId, customers.id))
      .where(and(...conditions))
      .orderBy(desc(sales.createdAt));

    return salesList.map((s) => ({
      ...s.sale,
      customerName: s.customerName || "",
    }));
  }

  async createSale(data: InsertSale, items: InsertSaleItem[]): Promise<Sale> {
    return this.transactionManager.execute(async (tx) => {
      const [sale] = await tx.insert(sales).values({
        invoiceNumber: data.invoiceNumber,
        customerId: data.customerId,
        walkInLabel: data.walkInLabel || null,
        subtotal: data.subtotal,
        discount: data.discount || "0",
        total: data.total,
        amountPaid: data.amountPaid || "0",
        balance: data.balance,
        paymentStatus: data.paymentStatus,
        notes: data.notes || null,
        createdBy: data.createdBy,
        shopId: (data as any).shopId || null,
        updatedAt: new Date(),
      }).returning();

      for (const item of items) {
        const deduction = await deductInventoryBatchesFIFO(tx, item.productId, item.quantity, item.batchId ?? null, (data as any).shopId ?? null);
        await tx.insert(saleItems).values({ ...item, saleId: sale.id, batchId: item.batchId ?? deduction.firstBatchId ?? null });
      }

      // Customer ledger changes are applied by the route that creates the sale.
      // Keeping sale creation inventory-only prevents double customer balances when
      // an initial payment record is also saved for the same invoice.
      return sale;
    });
  }

  async updateSale(id: number, data: Partial<InsertSale>): Promise<Sale | undefined> {
    const [sale] = await db.update(sales)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(sales.id, id))
      .returning();
    return sale;
  }

  async getSaleItems(saleId: number): Promise<SaleItem[]> {
    return db.select().from(saleItems).where(eq(saleItems.saleId, saleId));
  }

  async updateSaleItems(saleId: number, items: Omit<InsertSaleItem, "saleId">[]): Promise<void> {
    return this.transactionManager.execute(async (tx) => {
      const existingSale = await this.getSale(saleId);
      const saleShopId = (existingSale as any)?.shopId ?? null;
      const existingItems = await this.getSaleItems(saleId);

      for (const oldItem of existingItems) {
        await restoreInventoryQuantity(tx, oldItem.productId, oldItem.quantity, oldItem.batchId ?? null, saleShopId);
      }

      await tx.delete(saleItems).where(eq(saleItems.saleId, saleId));

      for (const item of items) {
        const deduction = await deductInventoryBatchesFIFO(tx, item.productId, item.quantity, item.batchId ?? null, saleShopId);
        await tx.insert(saleItems).values({ ...item, saleId, batchId: item.batchId ?? deduction.firstBatchId ?? null });
      }
    });
  }

  // ============================================
  // PAYMENT MANAGEMENT
  // ============================================
  
  async getPayment(id: number): Promise<Payment | undefined> {
    const [payment] = await db.select().from(payments).where(eq(payments.id, id));
    return payment;
  }

  async getAllPayments(shopId?: number): Promise<(Payment & { customerName: string; invoiceNumber: string })[]> {
    const paymentQuery = db
      .select({
        payment: payments,
        customerName: customers.name,
        invoiceNumber: sales.invoiceNumber,
      })
      .from(payments)
      .leftJoin(customers, eq(payments.customerId, customers.id))
      .leftJoin(sales, eq(payments.saleId, sales.id));

    const paymentList = shopId
      ? await paymentQuery.where(eq(payments.shopId, shopId)).orderBy(desc(payments.createdAt))
      : await paymentQuery.orderBy(desc(payments.createdAt));

    return paymentList.map((p) => ({
      ...p.payment,
      customerName: p.customerName || "",
      invoiceNumber: p.invoiceNumber || "",
    }));
  }

  // async createPayment(data: InsertPayment): Promise<Payment> {
  //   return this.transactionManager.execute(async (tx) => {
  //     const [payment] = await tx.insert(payments).values(data).returning();

  //     const sale = await this.getSale(data.saleId);
  //     if (sale) {
  //       const newAmountPaid = parseFloat(sale.amountPaid) + parseFloat(data.amount);
  //       const newBalance = parseFloat(sale.total) - newAmountPaid;
  //       const newStatus = newBalance <= 0 ? "paid" : newBalance < parseFloat(sale.total) ? "partial" : "pending";

  //       await this.updateSale(data.saleId, {
  //         amountPaid: newAmountPaid.toString(),
  //         balance: newBalance.toString(),
  //         paymentStatus: newStatus,
  //       });

  //       await this.updateCustomerBalance(data.customerId, `-${data.amount}`);
  //     }

  //     return payment;
  //   });
  // }

  // ============================================
  // ORDER MANAGEMENT
  // ============================================
  

  async createPayment(
    data: InsertPayment,
    options: boolean | { skipBalanceUpdate?: boolean; skipSaleUpdate?: boolean } = false
  ): Promise<Payment> {
    const skipBalanceUpdate = typeof options === "boolean" ? options : !!options.skipBalanceUpdate;
    const skipSaleUpdate = typeof options === "object" ? !!options.skipSaleUpdate : false;

    return this.transactionManager.execute(async (tx) => {
      const amount = Number.parseFloat(String(data.amount ?? "0"));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error("Payment amount must be greater than zero");
      }

      const [payment] = await tx.insert(payments).values({
        ...data,
        amount: amount.toFixed(2),
      }).returning();

      if (!skipSaleUpdate) {
        const [sale] = await tx.select().from(sales).where(eq(sales.id, data.saleId)).limit(1);

        if (sale) {
          const currentPaid = Number.parseFloat(String(sale.amountPaid ?? "0")) || 0;
          const saleTotal = Number.parseFloat(String(sale.total ?? "0")) || 0;
          const currentBalance = Math.max(0, Number.parseFloat(String(sale.balance ?? "0")) || 0);

          if (amount - currentBalance > 0.005) {
            throw new Error(`Payment amount cannot exceed the outstanding balance of ${currentBalance.toFixed(2)}`);
          }

          const newAmountPaid = Math.min(saleTotal, Math.round((currentPaid + amount) * 100) / 100);
          const newBalance = Math.max(0, Math.round((saleTotal - newAmountPaid) * 100) / 100);
          const newStatus = newBalance <= 0 ? "paid" : newAmountPaid > 0 ? "partial" : "pending";

          await tx.update(sales)
            .set({
              amountPaid: newAmountPaid.toFixed(2),
              balance: newBalance.toFixed(2),
              paymentStatus: newStatus,
              updatedAt: new Date(),
            })
            .where(eq(sales.id, data.saleId));

          if (!skipBalanceUpdate) {
            await tx.update(customers)
              .set({
                currentBalance: sql`GREATEST(0, ${customers.currentBalance} - ${amount.toFixed(2)}::decimal)`,
                updatedAt: new Date(),
              })
              .where(eq(customers.id, data.customerId));
          }
        }
      }

      return payment;
    });
  }

  async getOrder(id: number): Promise<Order | undefined> {
    const [order] = await db.select().from(orders).where(eq(orders.id, id));
    return order;
  }

  async getAllOrders(shopId?: number): Promise<(Order & { customerName: string; itemCount: number })[]> {
    const orderQuery = db
      .select({
        order: orders,
        customerName: customers.name,
      })
      .from(orders)
      .leftJoin(customers, eq(orders.customerId, customers.id));

    const orderList = shopId
      ? await orderQuery.where(eq(orders.shopId, shopId)).orderBy(desc(orders.createdAt))
      : await orderQuery.orderBy(desc(orders.createdAt));

    return Promise.all(orderList.map(async (o) => {
      const itemCount = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(orderItems)
        .where(eq(orderItems.orderId, o.order.id));
      return {
        ...o.order,
        customerName: o.customerName || "",
        itemCount: Number(itemCount[0]?.count) || 0,
      };
    }));
  }

  async createOrder(data: InsertOrder, items: InsertOrderItem[]): Promise<Order> {
    return this.transactionManager.execute(async (tx) => {
      const [order] = await tx.insert(orders).values(data).returning();

      if (items.length > 0) {
        const itemsWithOrderId = items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          orderId: order.id,
          salespersonId: item.salespersonId,
          notes: item.notes,
          discount: item.discount,
          tax: item.tax,
        }));
        
        await tx.insert(orderItems).values(itemsWithOrderId);
      }

      return order;
    });
  }

  async updateOrder(id: number, data: Partial<InsertOrder>): Promise<Order | undefined> {
    const [order] = await db.update(orders)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(orders.id, id))
      .returning();
    return order;
  }

  async getOrderWithDetails(id: number): Promise<(Order & { items: OrderItem[]; customerName: string; customerType: string }) | undefined> {
    const [result] = await db
      .select({
        order: orders,
        customerName: customers.name,
        customerType: customers.type,
      })
      .from(orders)
      .leftJoin(customers, eq(orders.customerId, customers.id))
      .where(eq(orders.id, id));

    if (!result) return undefined;

    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, id));

    return {
      ...result.order,
      items,
      customerName: result.customerName || "",
      customerType: result.customerType || "retail",
    };
  }

  async getOrderItems(orderId: number): Promise<OrderItem[]> {
    return db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  }

  async updateOrderItems(orderId: number, items: InsertOrderItem[]): Promise<void> {
    await db.delete(orderItems).where(eq(orderItems.orderId, orderId));
    for (const item of items) {
      await db.insert(orderItems).values({ ...item, orderId });
    }
  }

  // ============================================
  // NOTIFICATION MANAGEMENT
  // ============================================
  
  async getNotification(id: number): Promise<Notification | undefined> {
    const [notification] = await db.select().from(notifications).where(eq(notifications.id, id));
    return notification;
  }

  async getUserNotifications(userId: number, shopId?: number): Promise<(Notification & { isReadByUser: boolean })[]> {
    const currentUser = await this.getUser(userId);
    const isAdminLike = currentUser?.role === "admin" || currentUser?.role === "back_desk";
    const effectiveShopId = isAdminLike ? shopId : currentUser?.shopId ?? undefined;

    const visibilityConditions = [eq(notifications.userId, userId)];

    if (isAdminLike && !effectiveShopId) {
      // Admin/Back Desk in "All branches" mode can see all global/branch announcements.
      visibilityConditions.push(sql`${notifications.userId} IS NULL` as any);
    } else if (effectiveShopId) {
      // Branch mode: show branch notifications plus old/global system messages.
      visibilityConditions.push(and(sql`${notifications.userId} IS NULL`, eq(notifications.shopId, effectiveShopId)) as any);
      visibilityConditions.push(and(sql`${notifications.userId} IS NULL`, sql`${notifications.shopId} IS NULL`) as any);
    } else {
      // User has no shop yet: only direct notifications and old/global system messages.
      visibilityConditions.push(and(sql`${notifications.userId} IS NULL`, sql`${notifications.shopId} IS NULL`) as any);
    }

    const rows = await db
      .select({
        id: notifications.id,
        userId: notifications.userId,
        type: notifications.type,
        title: notifications.title,
        message: notifications.message,
        data: notifications.data,
        shopId: notifications.shopId,
        isRead: notifications.isRead,
        createdAt: notifications.createdAt,
        readAt: notificationReads.readAt,
      })
      .from(notifications)
      .leftJoin(
        notificationReads,
        and(
          eq(notificationReads.notificationId, notifications.id),
          eq(notificationReads.userId, userId)
        )
      )
      .where(or(...visibilityConditions))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    return rows.map((row) => ({
      ...row,
      isReadByUser: !!row.readAt,
      isRead: !!row.readAt,
      data: this.parseNotificationData(row.data),
    } as any));
  }

  async getAllNotifications(): Promise<Notification[]> {
    return db.select().from(notifications)
      .orderBy(desc(notifications.createdAt))
      .limit(100);
  }

  async createNotification(data: InsertNotification): Promise<Notification> {
    const [notification] = await db.insert(notifications).values({
      ...data,
      userId: data.userId ?? null,
      shopId: (data as any).shopId ?? null,
      data: this.stringifyNotificationData((data as any).data),
      isRead: false,
    }).returning();
    return notification;
  }

  async markNotificationReadForUser(notificationId: number, userId: number): Promise<void> {
    const existing = await db.select().from(notificationReads)
      .where(and(
        eq(notificationReads.notificationId, notificationId),
        eq(notificationReads.userId, userId)
      ));

    if (existing.length === 0) {
      await db.insert(notificationReads).values({ notificationId, userId });
    }
  }

  async markAllNotificationsReadForUser(userId: number, shopId?: number): Promise<void> {
    const userNotifications = await this.getUserNotifications(userId, shopId);

    for (const notification of userNotifications) {
      await this.markNotificationReadForUser(notification.id, userId);
    }
  }

  async isNotificationReadByUser(notificationId: number, userId: number): Promise<boolean> {
    const [read] = await db.select().from(notificationReads)
      .where(and(
        eq(notificationReads.notificationId, notificationId),
        eq(notificationReads.userId, userId)
      ));
    return !!read;
  }

  async getUnreadNotificationCount(userId: number, shopId?: number): Promise<number> {
    const rows = await this.getUserNotifications(userId, shopId);
    return rows.filter((row) => !row.isReadByUser).length;
  }

  async deleteNotification(id: number, userId: number): Promise<boolean> {
    const [notification] = await db.select().from(notifications).where(eq(notifications.id, id));
    if (!notification) return false;

    if (notification.userId && notification.userId !== userId) {
      throw new Error("Not allowed to delete this notification");
    }

    if (notification.userId === null) {
      await this.markNotificationReadForUser(id, userId);
      return true;
    }

    await db.delete(notificationReads).where(eq(notificationReads.notificationId, id));
    await db.delete(notifications).where(eq(notifications.id, id));
    return true;
  }

  // ============================================
  // ACTIVITY LOG MANAGEMENT
  // ============================================
  
  async getAllActivityLogs(options?: { includeBackDesk?: boolean }): Promise<(ActivityLog & { userName: string })[]> {
    const includeBackDesk = options?.includeBackDesk ?? false;

    const logs = await db
      .select({
        log: activityLogs,
        firstName: users.firstName,
        lastName: users.lastName,
        role: users.role,
      })
      .from(activityLogs)
      .leftJoin(users, eq(activityLogs.userId, users.id))
      .where(includeBackDesk ? undefined : sql`coalesce(${users.role}::text, '') not in ('back_desk', 'developer') and ${activityLogs.action} not ilike 'back desk%' and ${activityLogs.action} not ilike '%developer%'`)
      .orderBy(desc(activityLogs.createdAt))
      .limit(200);

    return logs.map((l) => ({
      ...l.log,
      userName: l.firstName && l.lastName ? `${l.firstName} ${l.lastName}` : "System",
    }));
  }

  async createActivityLog(data: InsertActivityLog): Promise<ActivityLog> {
    const [log] = await db.insert(activityLogs).values(data).returning();
    return log;
  }

  async getUserActivityLogs(userId: number): Promise<ActivityLog[]> {
    return db
      .select()
      .from(activityLogs)
      .where(eq(activityLogs.userId, userId))
      .orderBy(desc(activityLogs.createdAt))
      .limit(100);
  }

  // ============================================
  // CURRENCY RATES MANAGEMENT
  // ============================================
  
  async getAllCurrencyRates(): Promise<CurrencyRate[]> {
    return db.select().from(currencyRates).orderBy(asc(currencyRates.fromCurrency));
  }

  async upsertCurrencyRate(data: InsertCurrencyRate): Promise<CurrencyRate> {
    const existing = await db.select().from(currencyRates)
      .where(and(
        eq(currencyRates.fromCurrency, data.fromCurrency),
        eq(currencyRates.toCurrency, data.toCurrency || "GMD")
      ));

    if (existing.length > 0) {
      const [rate] = await db.update(currencyRates)
        .set({ rate: data.rate, lastUpdated: new Date() })
        .where(eq(currencyRates.id, existing[0].id))
        .returning();
      return rate;
    } else {
      const [rate] = await db.insert(currencyRates).values(data).returning();
      return rate;
    }
  }

  // ============================================
  // SETTINGS MANAGEMENT
  // ============================================
  
  async getSetting(key: string): Promise<Setting | undefined> {
    const [setting] = await db.select().from(settings).where(eq(settings.key, key));
    return setting;
  }

  async getAllSettings(): Promise<Setting[]> {
    return db.select().from(settings);
  }

  async upsertSetting(data: InsertSetting): Promise<Setting> {
    const existing = await this.getSetting(data.key);
    if (existing) {
      const [setting] = await db.update(settings)
        .set({ value: data.value, updatedAt: new Date() })
        .where(eq(settings.key, data.key))
        .returning();
      return setting;
    } else {
      const [setting] = await db.insert(settings).values(data).returning();
      return setting;
    }
  }

  // ============================================
  // EXPENSE MANAGEMENT
  // ============================================
  
  async getExpense(id: number): Promise<Expense | undefined> {
    const [expense] = await db.select().from(expenses).where(eq(expenses.id, id));
    return expense;
  }

  async getAllExpenses(shopId?: number): Promise<(Expense & { createdByName: string })[]> {
    const expenseQuery = db
      .select({
        expense: expenses,
        firstName: users.firstName,
        lastName: users.lastName,
      })
      .from(expenses)
      .leftJoin(users, eq(expenses.createdBy, users.id));

    const results = shopId
      ? await expenseQuery.where(eq(expenses.shopId, shopId)).orderBy(desc(expenses.expenseDate))
      : await expenseQuery.orderBy(desc(expenses.expenseDate));

    return results.map((r) => ({
      ...r.expense,
      createdByName: r.firstName && r.lastName ? `${r.firstName} ${r.lastName}` : "Unknown",
    }));
  }

  async getUserExpenses(userId: number): Promise<Expense[]> {
    return db
      .select()
      .from(expenses)
      .where(eq(expenses.createdBy, userId))
      .orderBy(desc(expenses.expenseDate));
  }

  async createExpense(data: InsertExpense): Promise<Expense> {
    const [expense] = await db.insert(expenses).values(data).returning();
    return expense;
  }

  async updateExpense(id: number, data: Partial<InsertExpense>): Promise<Expense | undefined> {
    const [expense] = await db
      .update(expenses)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(expenses.id, id))
      .returning();
    return expense;
  }

  async deleteExpense(id: number): Promise<boolean> {
    await db.delete(expenses).where(eq(expenses.id, id));
    return true;
  }

  async approveExpense(id: number, approvedBy: number): Promise<Expense | undefined> {
    const [expense] = await db
      .update(expenses)
      .set({
        isApproved: true,
        approvedBy,
        approvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(expenses.id, id))
      .returning();
    return expense;
  }

  // ============================================
  // DASHBOARD STATS
  // ============================================
  
  async getDashboardStats(options?: { includeBackDesk?: boolean; shopId?: number }): Promise<any> {
    const shopId = options?.shopId;
    const totalSalesResult = shopId ? await db.select({ count: sql<number>`COUNT(*)` }).from(sales).where(eq(sales.shopId, shopId)) : await db.select({ count: sql<number>`COUNT(*)` }).from(sales);
    const totalRevenueResult = shopId ? await db.select({ total: sql<string>`COALESCE(SUM(${sales.total}), 0)` }).from(sales).where(eq(sales.shopId, shopId)) : await db.select({ total: sql<string>`COALESCE(SUM(${sales.total}), 0)` }).from(sales);
    const totalCustomersResult = shopId ? await db.select({ count: sql<number>`COUNT(*)` }).from(customers).where(eq(customers.shopId, shopId)) : await db.select({ count: sql<number>`COUNT(*)` }).from(customers);
    const totalProductsResult = shopId ? await db.select({ count: sql<number>`COUNT(*)` }).from(products).where(eq(products.shopId, shopId)) : await db.select({ count: sql<number>`COUNT(*)` }).from(products);

    const productsList = await this.getAllProducts(shopId);
    const lowStockProducts = productsList.filter((p) => p.currentStock <= p.lowStockThreshold).length;

    const pendingConditions: any[] = [or(eq(sales.paymentStatus, "pending"), eq(sales.paymentStatus, "partial"))];
    if (shopId) pendingConditions.push(eq(sales.shopId, shopId));
    const pendingPaymentsResult = await db
      .select({ total: sql<string>`COALESCE(SUM(${sales.balance}), 0)` })
      .from(sales)
      .where(and(...pendingConditions));

    const recentSalesQuery = db
      .select({
        id: sales.id,
        invoiceNumber: sales.invoiceNumber,
        customerName: customers.name,
        total: sales.total,
        paymentStatus: sales.paymentStatus,
        createdAt: sales.createdAt,
      })
      .from(sales)
      .leftJoin(customers, eq(sales.customerId, customers.id));
    const recentSalesResult = shopId
      ? await recentSalesQuery.where(eq(sales.shopId, shopId)).orderBy(desc(sales.createdAt)).limit(5)
      : await recentSalesQuery.orderBy(desc(sales.createdAt)).limit(5);

    const lowStockItems = productsList
      .filter((p) => p.currentStock <= p.lowStockThreshold)
      .slice(0, 5)
      .map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        currentStock: p.currentStock,
        threshold: p.lowStockThreshold,
      }));

    const includeBackDesk = options?.includeBackDesk ?? false;

    const recentActivity = await db
      .select({
        id: activityLogs.id,
        action: activityLogs.action,
        entityType: activityLogs.entityType,
        firstName: users.firstName,
        lastName: users.lastName,
        createdAt: activityLogs.createdAt,
      })
      .from(activityLogs)
      .leftJoin(users, eq(activityLogs.userId, users.id))
      .where(includeBackDesk ? undefined : sql`coalesce(${users.role}::text, '') not in ('back_desk', 'developer') and ${activityLogs.action} not ilike 'back desk%' and ${activityLogs.action} not ilike '%developer%'`)
      .orderBy(desc(activityLogs.createdAt))
      .limit(8);

    const totalOrdersResult = shopId ? await db.select({ count: sql<number>`COUNT(*)` }).from(orders).where(eq(orders.shopId, shopId)) : await db.select({ count: sql<number>`COUNT(*)` }).from(orders);
    const orderPendingConditions: any[] = [or(eq(orders.status, "pending"), eq(orders.status, "confirmed"), eq(orders.status, "processing"))];
    if (shopId) orderPendingConditions.push(eq(orders.shopId, shopId));
    const pendingOrdersResult = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(orders)
      .where(and(...orderPendingConditions));

    const recentOrdersQuery = db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        customerName: customers.name,
        totalAmount: orders.totalAmount,
        status: orders.status,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .leftJoin(customers, eq(orders.customerId, customers.id));
    const recentOrdersResult = shopId
      ? await recentOrdersQuery.where(eq(orders.shopId, shopId)).orderBy(desc(orders.createdAt)).limit(5)
      : await recentOrdersQuery.orderBy(desc(orders.createdAt)).limit(5);

    return {
      totalSales: Number(totalSalesResult[0]?.count) || 0,
      totalRevenue: totalRevenueResult[0]?.total || "0",
      totalCustomers: Number(totalCustomersResult[0]?.count) || 0,
      totalProducts: Number(totalProductsResult[0]?.count) || 0,
      lowStockProducts,
      pendingPayments: pendingPaymentsResult[0]?.total || "0",
      totalOrders: Number(totalOrdersResult[0]?.count) || 0,
      pendingOrders: Number(pendingOrdersResult[0]?.count) || 0,
      recentSales: recentSalesResult.map((s: any) => ({
        ...s,
        customerName: s.customerName || "Unknown",
      })),
      recentOrders: recentOrdersResult.map((o: any) => ({
        ...o,
        customerName: o.customerName || "Unknown",
      })),
      lowStockItems,
      recentActivity: recentActivity.map((a: any) => ({
        id: a.id,
        action: a.action,
        entityType: a.entityType,
        userName: a.firstName && a.lastName ? `${a.firstName} ${a.lastName}` : "System",
        createdAt: a.createdAt,
      })),
    };
  }

  // ============================================
  // FOLLOW-UP MANAGEMENT
  // ============================================
  
  async getFollowUp(id: number): Promise<FollowUp | undefined> {
    const [followUp] = await db.select().from(followUps).where(eq(followUps.id, id));
    return followUp;
  }

  async getAllFollowUps(shopId?: number): Promise<(FollowUp & { customerName: string; assignedToName?: string })[]> {
    const followUpQuery = db
      .select({
        followUp: followUps,
        customerName: customers.name,
        assignedFirstName: users.firstName,
        assignedLastName: users.lastName,
      })
      .from(followUps)
      .leftJoin(customers, eq(followUps.customerId, customers.id))
      .leftJoin(users, eq(followUps.assignedTo, users.id));

    const result = shopId
      ? await followUpQuery.where(eq(followUps.shopId, shopId)).orderBy(desc(followUps.dueDate))
      : await followUpQuery.orderBy(desc(followUps.dueDate));

    return result.map((r) => ({
      ...r.followUp,
      customerName: r.customerName || "Unknown",
      assignedToName: r.assignedFirstName && r.assignedLastName
        ? `${r.assignedFirstName} ${r.assignedLastName}`
        : undefined,
    }));
  }

  async getCustomerFollowUps(customerId: number): Promise<FollowUp[]> {
    return db.select().from(followUps).where(eq(followUps.customerId, customerId)).orderBy(desc(followUps.dueDate));
  }

  async createFollowUp(data: InsertFollowUp): Promise<FollowUp> {
    const [followUp] = await db.insert(followUps).values(data).returning();
    return followUp;
  }

  async updateFollowUp(id: number, data: Partial<InsertFollowUp>): Promise<FollowUp | undefined> {
    const [followUp] = await db
      .update(followUps)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(followUps.id, id))
      .returning();
    return followUp;
  }

  async completeFollowUp(id: number, completedBy: number): Promise<FollowUp | undefined> {
    const [followUp] = await db
      .update(followUps)
      .set({
        status: "completed",
        completedAt: new Date(),
        completedBy,
        updatedAt: new Date(),
      })
      .where(eq(followUps.id, id))
      .returning();
    return followUp;
  }

  async deleteFollowUp(id: number): Promise<boolean> {
    await db.delete(followUps).where(eq(followUps.id, id));
    return true;
  }

  // ============================================
  // APPOINTMENT MANAGEMENT
  // ============================================
  
  async getAppointment(id: number): Promise<Appointment | undefined> {
    const [appointment] = await db.select().from(appointments).where(eq(appointments.id, id));
    return appointment;
  }

  async getAllAppointments(): Promise<(Appointment & { customerName?: string; assignedToName?: string })[]> {
    const result = await db
      .select({
        appointment: appointments,
        customerName: customers.name,
        assignedFirstName: users.firstName,
        assignedLastName: users.lastName,
      })
      .from(appointments)
      .leftJoin(customers, eq(appointments.customerId, customers.id))
      .leftJoin(users, eq(appointments.assignedTo, users.id))
      .orderBy(desc(appointments.startTime));

    return result.map((r) => ({
      ...r.appointment,
      customerName: r.customerName || undefined,
      assignedToName: r.assignedFirstName && r.assignedLastName
        ? `${r.assignedFirstName} ${r.assignedLastName}`
        : undefined,
    }));
  }

  async getCustomerAppointments(customerId: number): Promise<Appointment[]> {
    return db.select().from(appointments).where(eq(appointments.customerId, customerId)).orderBy(desc(appointments.startTime));
  }

  async createAppointment(data: InsertAppointment): Promise<Appointment> {
    const [appointment] = await db.insert(appointments).values(data).returning();
    return appointment;
  }

  async updateAppointment(id: number, data: Partial<InsertAppointment>): Promise<Appointment | undefined> {
    const [appointment] = await db
      .update(appointments)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(appointments.id, id))
      .returning();
    return appointment;
  }

  async deleteAppointment(id: number): Promise<boolean> {
    await db.delete(appointments).where(eq(appointments.id, id));
    return true;
  }

  // ============================================
  // CUSTOM PAGE MANAGEMENT
  // ============================================
  
  async getCustomPage(id: number): Promise<CustomPage | undefined> {
    const [page] = await db.select().from(customPages).where(eq(customPages.id, id));
    return page;
  }

  async getCustomPageBySlug(slug: string): Promise<CustomPage | undefined> {
    const [page] = await db.select().from(customPages).where(eq(customPages.slug, slug));
    return page;
  }

  async getAllCustomPages(): Promise<CustomPage[]> {
    return db.select().from(customPages).orderBy(asc(customPages.sortOrder), asc(customPages.title));
  }

  async getPublishedCustomPages(): Promise<CustomPage[]> {
    return db.select().from(customPages)
      .where(eq(customPages.isPublished, true))
      .orderBy(asc(customPages.sortOrder), asc(customPages.title));
  }

  async createCustomPage(data: InsertCustomPage): Promise<CustomPage> {
    const [page] = await db.insert(customPages).values(data).returning();
    return page;
  }

  async updateCustomPage(id: number, data: Partial<InsertCustomPage>): Promise<CustomPage | undefined> {
    const [page] = await db
      .update(customPages)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(customPages.id, id))
      .returning();
    return page;
  }

  async deleteCustomPage(id: number): Promise<boolean> {
    await db.delete(customPages).where(eq(customPages.id, id));
    return true;
  }

  // ============================================
  // PAGE PERMISSIONS MANAGEMENT
  // ============================================
  
  async getUserPagePermissions(userId: number): Promise<PagePermission[]> {
    return db.select().from(pagePermissions).where(eq(pagePermissions.userId, userId));
  }

  async setUserPagePermissions(userId: number, permissions: { pagePath: string; canAccess: boolean }[]): Promise<void> {
    await db.delete(pagePermissions).where(eq(pagePermissions.userId, userId));
    if (permissions.length > 0) {
      await db.insert(pagePermissions).values(
        permissions.map(p => ({ userId, pagePath: p.pagePath, canAccess: p.canAccess }))
      );
    }
  }

  async getAllPagePermissions(): Promise<(PagePermission & { userName: string })[]> {
    const result = await db
      .select({
        permission: pagePermissions,
        firstName: users.firstName,
        lastName: users.lastName,
      })
      .from(pagePermissions)
      .leftJoin(users, eq(pagePermissions.userId, users.id))
      .orderBy(asc(users.firstName), asc(users.lastName));

    return result.map(r => ({
      ...r.permission,
      userName: `${r.firstName || ''} ${r.lastName || ''}`.trim(),
    }));
  }

  async getUserActionPermissions(userId: number): Promise<ActionPermission[]> {
    return db.select().from(actionPermissions).where(eq(actionPermissions.userId, userId));
  }

  async setUserActionPermissions(
    userId: number,
    permissions: { actionKey: string; canAccess: boolean }[],
    grantedBy?: number
  ): Promise<void> {
    await db.delete(actionPermissions).where(eq(actionPermissions.userId, userId));
    if (permissions.length > 0) {
      await db.insert(actionPermissions).values(
        permissions.map((p) => ({
          userId,
          actionKey: p.actionKey,
          canAccess: p.canAccess,
          grantedBy: grantedBy || null,
        }))
      );
    }
  }

  async getUserActionPermissionValue(userId: number, actionKey: string): Promise<boolean | null> {
    const [row] = await db
      .select({ canAccess: actionPermissions.canAccess })
      .from(actionPermissions)
      .where(and(eq(actionPermissions.userId, userId), eq(actionPermissions.actionKey, actionKey)))
      .limit(1);
    return row ? Boolean(row.canAccess) : null;
  }

  async userCanPerformAction(userId: number, actionKey: string): Promise<boolean> {
    return Boolean(await this.getUserActionPermissionValue(userId, actionKey));
  }

  // ============================================
  // CUSTOMER CUSTOM FIELDS MANAGEMENT
  // ============================================
  
  async getAllCustomerCustomFields(): Promise<CustomerCustomField[]> {
    return db.select().from(customerCustomFields).orderBy(asc(customerCustomFields.sortOrder));
  }

  async getActiveCustomerCustomFields(): Promise<CustomerCustomField[]> {
    return db.select().from(customerCustomFields)
      .where(eq(customerCustomFields.isActive, true))
      .orderBy(asc(customerCustomFields.sortOrder));
  }

  async getCustomerCustomField(id: number): Promise<CustomerCustomField | undefined> {
    const [field] = await db.select().from(customerCustomFields).where(eq(customerCustomFields.id, id));
    return field;
  }

  async createCustomerCustomField(data: InsertCustomerCustomField): Promise<CustomerCustomField> {
    const [field] = await db.insert(customerCustomFields).values(data).returning();
    return field;
  }

  async updateCustomerCustomField(id: number, data: Partial<InsertCustomerCustomField>): Promise<CustomerCustomField | undefined> {
    const [field] = await db.update(customerCustomFields)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(customerCustomFields.id, id))
      .returning();
    return field;
  }

  async deleteCustomerCustomField(id: number): Promise<boolean> {
    await db.delete(customerCustomFields).where(eq(customerCustomFields.id, id));
    return true;
  }

  // ============================================
  // CUSTOMER CUSTOM FIELD VALUES MANAGEMENT
  // ============================================
  
  async getCustomerCustomFieldValues(customerId: number): Promise<CustomerCustomFieldValue[]> {
    return db.select().from(customerCustomFieldValues)
      .where(eq(customerCustomFieldValues.customerId, customerId));
  }

  async setCustomerCustomFieldValues(customerId: number, values: { fieldId: number; value: string }[]): Promise<void> {
    for (const { fieldId, value } of values) {
      const existing = await db.select().from(customerCustomFieldValues)
        .where(and(
          eq(customerCustomFieldValues.customerId, customerId),
          eq(customerCustomFieldValues.fieldId, fieldId)
        ));

      if (existing.length > 0) {
        await db.update(customerCustomFieldValues)
          .set({ value, updatedAt: new Date() })
          .where(and(
            eq(customerCustomFieldValues.customerId, customerId),
            eq(customerCustomFieldValues.fieldId, fieldId)
          ));
      } else {
        await db.insert(customerCustomFieldValues).values({ customerId, fieldId, value });
      }
    }
  }

  // ============================================
  // CUSTOMER DEFAULTS
  // ============================================
  
  async ensureDefaultCustomersExist(): Promise<void> {
    const retailCustomer = await db
      .select()
      .from(customers)
      .where(and(eq(customers.isDefault, true), eq(customers.defaultKind, "retail")))
      .limit(1);

    if (!retailCustomer.length) {
      await db.insert(customers).values({
        name: "Walk-in Retail Customer",
        type: "retail",
        contactPerson: "System Default",
        email: null,
        phone: "0000000",
        address: "System Generated",
        creditLimit: "0",
        currentBalance: "0",
        notes: "Default customer for unnamed retail sales",
        isActive: true,
        isDefault: true,
        isSystem: true,
        defaultKind: "retail",
        updatedAt: new Date(),
      });
    }

    const wholesaleCustomer = await db
      .select()
      .from(customers)
      .where(and(eq(customers.isDefault, true), eq(customers.defaultKind, "wholesale")))
      .limit(1);

    if (!wholesaleCustomer.length) {
      await db.insert(customers).values({
        name: "Walk-in Wholesale Customer",
        type: "wholesale",
        contactPerson: "System Default",
        email: null,
        phone: "0000001",
        address: "System Generated",
        creditLimit: "0",
        currentBalance: "0",
        notes: "Default customer for unnamed wholesale sales",
        isActive: true,
        isDefault: true,
        isSystem: true,
        defaultKind: "wholesale",
        updatedAt: new Date(),
      });
    }
  }

  async getDefaultCustomerByType(type: "retail" | "wholesale") {
    const rows = await db
      .select()
      .from(customers)
      .where(and(eq(customers.isDefault, true), eq(customers.defaultKind, type), eq(customers.isActive, true)))
      .limit(1);

    if (rows.length) return rows[0];

    await this.ensureDefaultCustomersExist();

    const retry = await db
      .select()
      .from(customers)
      .where(and(eq(customers.isDefault, true), eq(customers.defaultKind, type), eq(customers.isActive, true)))
      .limit(1);

    if (!retry.length) throw new Error(`Default ${type} customer not found`);
    return retry[0];
  }

  async getProductsByIds(ids: number[]) {
    if (!ids.length) return [];
    return db.select({ id: products.id, name: products.name }).from(products).where(inArray(products.id, ids));
  }

  generateWalkInSaleLabel(productNames: string[], saleType: "retail" | "wholesale", saleDate: Date = new Date()) {
    const prefix = saleType === "wholesale" ? "Walk-inWholesaleSale" : "Walk-inRetailSale";
    const shortProducts = productNames
      .slice(0, 3)
      .map((name) => {
        const clean = String(name || "").replace(/[^a-zA-Z0-9 ]/g, "").trim();
        return clean.substring(0, 3);
      })
      .filter(Boolean)
      .join("-");

    const yyyy = saleDate.getFullYear();
    const mm = String(saleDate.getMonth() + 1).padStart(2, "0");
    const dd = String(saleDate.getDate()).padStart(2, "0");
    const hh = String(saleDate.getHours()).padStart(2, "0");
    const mi = String(saleDate.getMinutes()).padStart(2, "0");
    const stamp = `${yyyy}${mm}${dd}${hh}${mi}`;

    return `${prefix} - ${shortProducts || "GEN"} -${stamp}`;
  }

  // ============================================
  // REPORT METHODS (Delegated to ReportService)
  // ============================================
  
  async getSalesReportStats(period: string, shopId?: number): Promise<ReportStats> {
    return this.reportService.getSalesReportStats(period, shopId);
  }

  async getChartData(period: string, shopId?: number): Promise<ChartData> {
    return this.reportService.getChartData(period, shopId);
  }

  async getOrdersReportStats(period: string, shopId?: number): Promise<OrdersReportStats> {
    return this.reportService.getOrdersReportStats(period, shopId);
  }

  async getOrderConversionStats(period: string, shopId?: number): Promise<OrderConversionStats> {
    return this.reportService.getOrderConversionStats(period, shopId);
  }

  async getProductPerformanceStats(period: string, shopId?: number): Promise<ProductPerformanceStats[]> {
    return this.reportService.getProductPerformanceStats(period, shopId);
  }

  async exportReportData(type: "sales" | "customers" | "inventory" | "payments" | "orders" | "products", format: "csv" | "pdf", period: string, shopId?: number): Promise<any> {
    return this.reportService.exportReportData(type, format, period, shopId);
  }

  // ============================================
  // STOCK MOVEMENT METHODS
  // ============================================
  
  async getStockMovements(productId?: number, movementType?: string, shopId?: number): Promise<any[]> {
    const conditions: any[] = [];
    if (productId) conditions.push(eq(stockMovements.productId, productId));
    if (movementType) conditions.push(eq(stockMovements.movementType, movementType as any));
    if (shopId) conditions.push(eq(stockMovements.shopId, shopId));

    const query = db
      .select({
        id: stockMovements.id,
        productId: stockMovements.productId,
        batchId: stockMovements.batchId,
        batchNumber: inventoryBatches.batchNumber,
        movementType: stockMovements.movementType,
        quantity: stockMovements.quantity,
        unitCost: stockMovements.unitCost,
        totalValue: stockMovements.totalValue,
        referenceNumber: stockMovements.referenceNumber,
        referenceType: stockMovements.referenceType,
        reason: stockMovements.reason,
        notes: stockMovements.notes,
        createdBy: stockMovements.createdBy,
        createdAt: stockMovements.createdAt,
        productName: products.name,
        productUnit: products.unit,
        createdByName: sql<string>`trim(coalesce(${users.firstName}, '') || ' ' || coalesce(${users.lastName}, ''))`,
      })
      .from(stockMovements)
      .leftJoin(products, eq(stockMovements.productId, products.id))
      .leftJoin(inventoryBatches, eq(stockMovements.batchId, inventoryBatches.id))
      .leftJoin(users, eq(stockMovements.createdBy, users.id));

    if (conditions.length > 0) {
      return query.where(and(...conditions)).orderBy(desc(stockMovements.createdAt));
    }
    return query.orderBy(desc(stockMovements.createdAt));
  }

  async createStockMovement(data: InsertStockMovement): Promise<any> {
    return this.transactionManager.execute(async (tx) => {
      const qty = toNumber(data.quantity, 0);
      const cost = toNumber(data.unitCost, 0);
      const shopId = data.shopId ?? null;
      const preferredBatchId = data.batchId ?? null;

      if (!qty || qty <= 0) throw new Error("Quantity must be greater than 0");
      if (!Number.isFinite(cost) || cost < 0) throw new Error("Unit cost must be 0 or greater");

      const product = await this.getProduct(data.productId);
      if (!product) throw new Error("Product not found");

      if (product.shopId && shopId && product.shopId !== shopId) {
        throw new Error("Product does not belong to the selected shop");
      }

      let movementBatchId: number | null = preferredBatchId;
      let movementUnitCost = cost;

      if (["out", "damage", "transfer"].includes(data.movementType)) {
        const currentStock = await this.getProductStock(data.productId, shopId ?? undefined);
        if (currentStock < qty) {
          throw new Error(`Insufficient stock for ${product.name}. Available: ${currentStock.toFixed(2)}, Requested: ${qty.toFixed(2)}`);
        }
        const deduction = await deductInventoryBatchesFIFO(tx, data.productId, qty, preferredBatchId, shopId);
        movementBatchId = deduction.firstBatchId ?? preferredBatchId;
      } else if (["in", "return", "adjustment"].includes(data.movementType)) {
        if (preferredBatchId) {
          const [batch] = await tx.select().from(inventoryBatches).where(eq(inventoryBatches.id, preferredBatchId));
          if (!batch) throw new Error("Selected batch was not found");
          if (batch.productId !== data.productId) throw new Error("Selected batch does not belong to this product");
          if (shopId && batch.shopId && batch.shopId !== shopId) throw new Error("Selected batch does not belong to the selected shop");

          const currentQuantity = toNumber(batch.quantity, 0);
          const currentRemaining = toNumber(batch.remainingQuantity, 0);
          const currentCost = toNumber(batch.costPrice, 0);
          const existingTotalCost = toNumber(batch.totalCost, currentQuantity * currentCost);
          movementUnitCost = movementUnitCost > 0 ? movementUnitCost : currentCost;

          let nextQuantity = currentQuantity;
          let nextRemaining = currentRemaining + qty;
          let nextTotalCost = existingTotalCost;
          let nextCostPrice = currentCost;

          if (data.movementType === "in") {
            // Adding new stock into an existing batch should increase both the batch
            // original quantity and the remaining quantity. Use weighted average cost
            // so old batch value is not overwritten by the latest entry price.
            nextQuantity = currentQuantity + qty;
            nextTotalCost = existingTotalCost + qty * movementUnitCost;
            nextCostPrice = nextQuantity > 0 ? nextTotalCost / nextQuantity : movementUnitCost;
          } else if (data.movementType === "return") {
            // Returns normally refill stock that previously left the batch. Only grow
            // original batch quantity if the return exceeds the batch's used quantity.
            nextQuantity = Math.max(currentQuantity, nextRemaining);
            if (nextQuantity > currentQuantity) {
              nextTotalCost = existingTotalCost + (nextQuantity - currentQuantity) * movementUnitCost;
            }
            nextCostPrice = nextQuantity > 0 ? nextTotalCost / nextQuantity : movementUnitCost;
          } else {
            // A positive adjustment corrects remaining stock for this specific batch.
            // Keep the original quantity unless the corrected balance is now higher.
            nextQuantity = Math.max(currentQuantity, nextRemaining);
            if (nextQuantity > currentQuantity) {
              nextTotalCost = existingTotalCost + (nextQuantity - currentQuantity) * movementUnitCost;
            }
            nextCostPrice = nextQuantity > 0 ? nextTotalCost / nextQuantity : movementUnitCost;
          }

          await tx.update(inventoryBatches)
            .set({
              quantity: nextQuantity.toFixed(2),
              remainingQuantity: nextRemaining.toFixed(2),
              costPrice: nextCostPrice.toFixed(2),
              totalCost: nextTotalCost.toFixed(2),
            })
            .where(eq(inventoryBatches.id, preferredBatchId));
        } else {
          const batchNumber = `MOV-${data.productId}-${Date.now()}`;
          const [createdBatch] = await tx.insert(inventoryBatches).values({
            productId: data.productId,
            supplierId: null,
            batchNumber,
            quantity: qty.toFixed(2),
            remainingQuantity: qty.toFixed(2),
            costPrice: movementUnitCost.toFixed(2),
            totalCost: (qty * movementUnitCost).toFixed(2),
            amountPaid: (qty * movementUnitCost).toFixed(2),
            remainingBalance: "0.00",
            paymentStatus: "paid",
            notes: data.reason || data.notes || `${data.movementType} stock movement`,
            createdBy: data.createdBy ?? null,
            shopId,
          } as any).returning();
          movementBatchId = createdBatch.id;
        }
      } else {
        throw new Error("Invalid stock movement type");
      }

      const signedChange = ["out", "damage", "transfer"].includes(data.movementType) ? -qty : qty;
      await tx.update(products)
        .set({
          currentStock: sql`GREATEST(0, COALESCE(${products.currentStock}, 0) + ${signedChange.toString()}::decimal)`,
          updatedAt: new Date(),
        })
        .where(eq(products.id, data.productId));

      const [movement] = await tx.insert(stockMovements).values({
        ...data,
        batchId: movementBatchId,
        quantity: qty.toFixed(2),
        unitCost: movementUnitCost.toFixed(2),
        totalValue: (qty * movementUnitCost).toFixed(2),
      }).returning();

      return movement;
    });
  }

  async getStockMovementsByDateRange(from: Date, to: Date, productId?: number, movementType?: string, shopId?: number): Promise<any[]> {
    const conditions: any[] = [gte(stockMovements.createdAt, from), lte(stockMovements.createdAt, to)];
    if (productId) conditions.push(eq(stockMovements.productId, productId));
    if (movementType) conditions.push(eq(stockMovements.movementType, movementType as any));
    if (shopId) conditions.push(eq(stockMovements.shopId, shopId));

    return db
      .select({
        id: stockMovements.id,
        productId: stockMovements.productId,
        batchId: stockMovements.batchId,
        batchNumber: inventoryBatches.batchNumber,
        movementType: stockMovements.movementType,
        quantity: stockMovements.quantity,
        unitCost: stockMovements.unitCost,
        totalValue: stockMovements.totalValue,
        referenceNumber: stockMovements.referenceNumber,
        referenceType: stockMovements.referenceType,
        reason: stockMovements.reason,
        notes: stockMovements.notes,
        createdBy: stockMovements.createdBy,
        createdAt: stockMovements.createdAt,
        productName: products.name,
        productUnit: products.unit,
        createdByName: sql<string>`trim(coalesce(${users.firstName}, '') || ' ' || coalesce(${users.lastName}, ''))`,
      })
      .from(stockMovements)
      .leftJoin(products, eq(stockMovements.productId, products.id))
      .leftJoin(inventoryBatches, eq(stockMovements.batchId, inventoryBatches.id))
      .leftJoin(users, eq(stockMovements.createdBy, users.id))
      .where(and(...conditions))
      .orderBy(desc(stockMovements.createdAt));
  }

  async updateProductStock(productId: number, quantityChange: string): Promise<void> {
    await db
      .update(products)
      .set({
        currentStock: sql`GREATEST(0, COALESCE(${products.currentStock}, 0) + ${quantityChange}::decimal)`,
        updatedAt: new Date(),
      })
      .where(eq(products.id, productId));
  }

  // ============================================
  // SUPPLIER PAYMENTS
  // ============================================
  
  async getSupplierPayments(supplierId?: number, shopId?: number): Promise<SupplierPayment[]> {
    const conditions: any[] = [];
    if (supplierId) conditions.push(eq(supplierPayments.supplierId, supplierId));
    if (shopId) conditions.push(eq(supplierPayments.shopId, shopId));
    if (conditions.length) {
      return db.select().from(supplierPayments)
        .where(and(...conditions))
        .orderBy(desc(supplierPayments.createdAt));
    }
    return db.select().from(supplierPayments).orderBy(desc(supplierPayments.createdAt));
  }

  async createSupplierPayment(data: InsertSupplierPayment): Promise<SupplierPayment> {
    return this.transactionManager.execute(async (tx) => {
      const supplier = await this.getSupplier(data.supplierId);
      if (!supplier) throw new Error("Supplier not found");

      const amount = parseFloat(data.amount || "0");
      if (!amount || amount <= 0) throw new Error("Payment amount must be greater than 0");

      const currentBalance = parseFloat(supplier.currentBalance || "0");
      if (amount > currentBalance) {
        throw new Error(`Payment exceeds supplier balance of ${currentBalance.toFixed(2)}`);
      }

      const [payment] = await tx.insert(supplierPayments).values(data).returning();
      await this.updateSupplierBalance(data.supplierId, `-${amount}`);

      if (data.batchId) {
        const batch = await this.getBatch(data.batchId);
        if (batch) {
          const batchRemaining = parseFloat(batch.remainingBalance || "0");
          const appliedAmount = Math.min(batchRemaining, amount);
          const newRemaining = Math.max(0, batchRemaining - appliedAmount);
          const oldAmountPaid = parseFloat(batch.amountPaid || "0");
          const newAmountPaid = oldAmountPaid + appliedAmount;

          await tx.update(inventoryBatches)
            .set({
              amountPaid: newAmountPaid.toString(),
              remainingBalance: newRemaining.toString(),
              paymentStatus: newRemaining <= 0 ? "paid" : "partial",
            })
            .where(eq(inventoryBatches.id, data.batchId));
        }
      }

      return payment;
    });
  }

  // ============================================
  // CREDITORS
  // ============================================
  
  async getCreditors(): Promise<Supplier[]> {
    return db.select().from(suppliers).where(gt(suppliers.currentBalance, "0")).orderBy(desc(suppliers.currentBalance));
  }

  async getTotalCreditorsBalance(): Promise<string> {
    const result = await db.select({
      total: sql<string>`COALESCE(SUM(${suppliers.currentBalance}), 0)`
    }).from(suppliers).where(gt(suppliers.currentBalance, "0"));
    return result[0]?.total || "0";
  }

  async getCreditorsDetailed(shopId?: number) {
    try {
      const creditorList = await db
        .select({
          id: suppliers.id,
          name: suppliers.name,
          contactPerson: suppliers.contactPerson,
          email: suppliers.email,
          phone: suppliers.phone,
          currentBalance: suppliers.currentBalance,
          shopId: suppliers.shopId,
        })
        .from(suppliers)
        .where(shopId ? and(sql`${suppliers.currentBalance}::decimal > 0`, eq(suppliers.shopId, shopId)) : sql`${suppliers.currentBalance}::decimal > 0`)
        .orderBy(sql`${suppliers.currentBalance}::decimal DESC`);

      return Promise.all(
        creditorList.map(async (supplier) => {
          const unpaidBatches = await db
            .select({ count: sql<number>`COUNT(*)` })
            .from(inventoryBatches)
            .where(and(eq(inventoryBatches.supplierId, supplier.id), sql`${inventoryBatches.remainingBalance}::decimal > 0`));

          const totalCreditSupplied = await db
            .select({ total: sql<string>`COALESCE(SUM(${inventoryBatches.totalCost}::decimal), 0)` })
            .from(inventoryBatches)
            .where(eq(inventoryBatches.supplierId, supplier.id));

          const totalPaid = await db
            .select({ total: sql<string>`COALESCE(SUM(${supplierPayments.amount}::decimal), 0)` })
            .from(supplierPayments)
            .where(eq(supplierPayments.supplierId, supplier.id));

          const lastPayment = await db
            .select()
            .from(supplierPayments)
            .where(eq(supplierPayments.supplierId, supplier.id))
            .orderBy(desc(supplierPayments.createdAt))
            .limit(1);

          return {
            ...supplier,
            unpaidBatches: parseInt(unpaidBatches[0]?.count?.toString() || "0"),
            totalCreditSupplied: totalCreditSupplied[0]?.total || "0",
            totalPaid: totalPaid[0]?.total || "0",
            lastPaymentDate: lastPayment[0]?.createdAt || null,
          };
        })
      );
    } catch (error) {
      console.error("Error in getCreditorsDetailed:", error);
      throw error;
    }
  }

  async getCreditorSummary(shopId?: number) {
    try {
      const creditorWhere = shopId ? and(sql`${suppliers.currentBalance}::decimal > 0`, eq(suppliers.shopId, shopId)) : sql`${suppliers.currentBalance}::decimal > 0`;
      const batchCreditWhere = shopId ? and(sql`${inventoryBatches.remainingBalance}::decimal > 0`, eq(inventoryBatches.shopId, shopId)) : sql`${inventoryBatches.remainingBalance}::decimal > 0`;
      const batchFullCreditWhere = shopId ? and(eq(inventoryBatches.paymentStatus, "credit"), eq(inventoryBatches.shopId, shopId)) : eq(inventoryBatches.paymentStatus, "credit");
      const totalBalanceResult = await db
        .select({ total: sql<string>`COALESCE(SUM(${suppliers.currentBalance}::decimal), 0)` })
        .from(suppliers)
        .where(creditorWhere);

      const creditorsCountResult = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(suppliers)
        .where(creditorWhere);

      const unpaidBatchCountResult = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(inventoryBatches)
        .where(batchCreditWhere);

      const fullCreditBatchCountResult = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(inventoryBatches)
        .where(batchFullCreditWhere);

      return {
        count: parseInt(creditorsCountResult[0]?.count?.toString() || "0"),
        totalBalance: totalBalanceResult[0]?.total || "0",
        unpaidBatchCount: parseInt(unpaidBatchCountResult[0]?.count?.toString() || "0"),
        fullCreditBatchCount: parseInt(fullCreditBatchCountResult[0]?.count?.toString() || "0"),
      };
    } catch (error) {
      console.error("Error in getCreditorSummary:", error);
      throw error;
    }
  }

  // ============================================
  // DEBTORS
  // ============================================
  
  async getDebtorsDetailed(shopId?: number) {
    try {
      const debtorList = await db
        .select({
          id: customers.id,
          name: customers.name,
          type: customers.type,
          contactPerson: customers.contactPerson,
          email: customers.email,
          phone: customers.phone,
          currentBalance: customers.currentBalance,
          creditLimit: customers.creditLimit,
          shopId: customers.shopId,
        })
        .from(customers)
        .where(shopId ? and(sql`${customers.currentBalance}::decimal > 0`, eq(customers.shopId, shopId)) : sql`${customers.currentBalance}::decimal > 0`)
        .orderBy(sql`${customers.currentBalance}::decimal DESC`);

      return Promise.all(
        debtorList.map(async (customer) => {
          const outstandingInvoices = await db
            .select({ count: sql<number>`COUNT(*)` })
            .from(sales)
            .where(shopId ? and(eq(sales.customerId, customer.id), sql`${sales.balance}::decimal > 0`, eq(sales.shopId, shopId)) : and(eq(sales.customerId, customer.id), sql`${sales.balance}::decimal > 0`));

          const totalSalesOnCredit = await db
            .select({ total: sql<string>`COALESCE(SUM(${sales.total}::decimal), 0)` })
            .from(sales)
            .where(shopId ? and(eq(sales.customerId, customer.id), eq(sales.shopId, shopId)) : eq(sales.customerId, customer.id));

          const totalPaid = await db
            .select({ total: sql<string>`COALESCE(SUM(${payments.amount}::decimal), 0)` })
            .from(payments)
            .where(shopId ? and(eq(payments.customerId, customer.id), eq(payments.shopId, shopId)) : eq(payments.customerId, customer.id));

          const lastSale = await db
            .select()
            .from(sales)
            .where(shopId ? and(eq(sales.customerId, customer.id), eq(sales.shopId, shopId)) : eq(sales.customerId, customer.id))
            .orderBy(desc(sales.createdAt))
            .limit(1);

          return {
            ...customer,
            outstandingInvoices: parseInt(outstandingInvoices[0]?.count?.toString() || "0"),
            totalSalesOnCredit: totalSalesOnCredit[0]?.total || "0",
            totalPaid: totalPaid[0]?.total || "0",
            lastSaleDate: lastSale[0]?.createdAt || null,
          };
        })
      );
    } catch (error) {
      console.error("Error in getDebtorsDetailed:", error);
      throw error;
    }
  }

  async getDebtorSummary(shopId?: number) {
    try {
      const debtorWhere = shopId ? and(sql`${customers.currentBalance}::decimal > 0`, eq(customers.shopId, shopId)) : sql`${customers.currentBalance}::decimal > 0`;
      const openInvoiceWhere = shopId ? and(sql`${sales.balance}::decimal > 0`, eq(sales.shopId, shopId)) : sql`${sales.balance}::decimal > 0`;
      const partialInvoiceWhere = shopId ? and(eq(sales.paymentStatus, "partial"), eq(sales.shopId, shopId)) : eq(sales.paymentStatus, "partial");
      const totalBalanceResult = await db
        .select({ total: sql<string>`COALESCE(SUM(${customers.currentBalance}::decimal), 0)` })
        .from(customers)
        .where(debtorWhere);

      const debtorsCountResult = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(customers)
        .where(debtorWhere);

      const openInvoicesResult = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(sales)
        .where(openInvoiceWhere);

      const partialInvoicesResult = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(sales)
        .where(partialInvoiceWhere);

      return {
        count: parseInt(debtorsCountResult[0]?.count?.toString() || "0"),
        totalBalance: totalBalanceResult[0]?.total || "0",
        openInvoices: parseInt(openInvoicesResult[0]?.count?.toString() || "0"),
        partialInvoices: parseInt(partialInvoicesResult[0]?.count?.toString() || "0"),
      };
    } catch (error) {
      console.error("Error in getDebtorSummary:", error);
      throw error;
    }
  }

  async getCustomerOutstandingSales(customerId: number) {
    return db
      .select({
        id: sales.id,
        invoiceNumber: sales.invoiceNumber,
        customerId: sales.customerId,
        total: sales.total,
        amountPaid: sales.amountPaid,
        balance: sales.balance,
        paymentStatus: sales.paymentStatus,
        notes: sales.notes,
        createdAt: sales.createdAt,
        updatedAt: sales.updatedAt,
      })
      .from(sales)
      .where(and(eq(sales.customerId, customerId), sql`${sales.balance}::decimal > 0`))
      .orderBy(desc(sales.createdAt));
  }

  async getCustomerPayments(customerId?: number, shopId?: number) {
    const query = db
      .select({
        id: payments.id,
        saleId: payments.saleId,
        customerId: payments.customerId,
        amount: payments.amount,
        paymentMethod: payments.paymentMethod,
        referenceNumber: payments.referenceNumber,
        notes: payments.notes,
        receivedBy: payments.receivedBy,
        createdAt: payments.createdAt,
        customerName: customers.name,
        invoiceNumber: sales.invoiceNumber,
      })
      .from(payments)
      .leftJoin(customers, eq(payments.customerId, customers.id))
      .leftJoin(sales, eq(payments.saleId, sales.id));

    const conditions: any[] = [];
    if (customerId) conditions.push(eq(payments.customerId, customerId));
    if (shopId) conditions.push(eq(payments.shopId, shopId));
    if (conditions.length) return query.where(and(...conditions)).orderBy(desc(payments.createdAt));
    return query.orderBy(desc(payments.createdAt));
  }

  // ============================================
  // MANUAL DEBTS
  // ============================================
  
  async createManualDebt(data: any) {
    return this.transactionManager.execute(async (tx) => {
      const normalizedData = {
        ...data,
        amount: data.amount != null ? String(data.amount) : "0",
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
      };

      const parsed = insertManualDebtSchema.parse(normalizedData);
      const amount = parseFloat(String(parsed.amount || "0"));

      if (!amount || amount <= 0) throw new Error("Manual debt amount must be greater than 0");

      const [created] = await tx.insert(manualDebts).values({
        ...parsed,
        amount: amount.toFixed(2),
        amountPaid: "0.00",
        balance: amount.toFixed(2),
        status: "unpaid",
        updatedAt: new Date(),
      }).returning();

      if (created.customerId) {
        await tx.update(customers)
          .set({
            currentBalance: sql`COALESCE(${customers.currentBalance}, 0) + ${amount}::decimal`,
            updatedAt: new Date(),
          })
          .where(eq(customers.id, created.customerId));
      }

      return created;
    });
  }

  async getManualDebts(shopId?: number) {
    const baseQuery = db
      .select({
        id: manualDebts.id,
        customerId: manualDebts.customerId,
        debtorName: manualDebts.debtorName,
        debtType: manualDebts.debtType,
        amount: manualDebts.amount,
        amountPaid: manualDebts.amountPaid,
        balance: manualDebts.balance,
        description: manualDebts.description,
        referenceNumber: manualDebts.referenceNumber,
        dueDate: manualDebts.dueDate,
        status: manualDebts.status,
        isActive: manualDebts.isActive,
        createdBy: manualDebts.createdBy,
        shopId: manualDebts.shopId,
        createdAt: manualDebts.createdAt,
        updatedAt: manualDebts.updatedAt,
        customerName: customers.name,
        customerPhone: customers.phone,
      })
      .from(manualDebts)
      .leftJoin(customers, eq(manualDebts.customerId, customers.id));
    return shopId
      ? baseQuery.where(eq(manualDebts.shopId, shopId)).orderBy(desc(manualDebts.createdAt))
      : baseQuery.orderBy(desc(manualDebts.createdAt));
  }

  async getManualDebtById(id: number) {
    const rows = await db
      .select({
        id: manualDebts.id,
        customerId: manualDebts.customerId,
        debtorName: manualDebts.debtorName,
        debtType: manualDebts.debtType,
        amount: manualDebts.amount,
        amountPaid: manualDebts.amountPaid,
        balance: manualDebts.balance,
        description: manualDebts.description,
        referenceNumber: manualDebts.referenceNumber,
        dueDate: manualDebts.dueDate,
        status: manualDebts.status,
        isActive: manualDebts.isActive,
        createdBy: manualDebts.createdBy,
        createdAt: manualDebts.createdAt,
        updatedAt: manualDebts.updatedAt,
        customerName: customers.name,
        customerPhone: customers.phone,
      })
      .from(manualDebts)
      .leftJoin(customers, eq(manualDebts.customerId, customers.id))
      .where(eq(manualDebts.id, id))
      .limit(1);

    return rows[0];
  }

  async getManualDebtPayments(manualDebtId?: number, shopId?: number) {
    const baseQuery = db
      .select({
        id: manualDebtPayments.id,
        manualDebtId: manualDebtPayments.manualDebtId,
        customerId: manualDebtPayments.customerId,
        amount: manualDebtPayments.amount,
        paymentMethod: manualDebtPayments.paymentMethod,
        referenceNumber: manualDebtPayments.referenceNumber,
        notes: manualDebtPayments.notes,
        receivedBy: manualDebtPayments.receivedBy,
        shopId: manualDebtPayments.shopId,
        createdAt: manualDebtPayments.createdAt,
        customerName: customers.name,
        debtorName: manualDebts.debtorName,
        debtType: manualDebts.debtType,
      })
      .from(manualDebtPayments)
      .leftJoin(customers, eq(manualDebtPayments.customerId, customers.id))
      .leftJoin(manualDebts, eq(manualDebtPayments.manualDebtId, manualDebts.id));

    const conditions: any[] = [];
    if (manualDebtId) conditions.push(eq(manualDebtPayments.manualDebtId, manualDebtId));
    if (shopId) conditions.push(eq(manualDebtPayments.shopId, shopId));
    if (conditions.length) return baseQuery.where(and(...conditions)).orderBy(desc(manualDebtPayments.createdAt));
    return baseQuery.orderBy(desc(manualDebtPayments.createdAt));
  }

  async createManualDebtPayment(data: any) {
    return this.transactionManager.execute(async (tx) => {
      const normalizedData = {
        ...data,
        amount: data.amount != null ? String(data.amount) : "0",
      };

      const parsed = insertManualDebtPaymentSchema.parse(normalizedData);
      const amount = parseFloat(String(parsed.amount || "0"));

      if (!amount || amount <= 0) throw new Error("Payment amount must be greater than 0");

      const debt = await this.getManualDebtById(parsed.manualDebtId);
      if (!debt) throw new Error("Manual debt record not found");

      const currentBalance = parseFloat(String(debt.balance || "0"));
      const currentPaid = parseFloat(String(debt.amountPaid || "0"));

      if (amount > currentBalance) {
        throw new Error(`Payment exceeds manual debt balance of ${currentBalance.toFixed(2)}`);
      }

      const [payment] = await tx.insert(manualDebtPayments).values({
        ...parsed,
        amount: amount.toFixed(2),
      }).returning();

      const newAmountPaid = currentPaid + amount;
      const newBalance = Math.max(0, currentBalance - amount);
      const newStatus = newBalance === 0 ? "paid" : newAmountPaid === 0 ? "unpaid" : "partial";

      await tx.update(manualDebts)
        .set({
          amountPaid: newAmountPaid.toFixed(2),
          balance: newBalance.toFixed(2),
          status: newStatus,
          updatedAt: new Date(),
        })
        .where(eq(manualDebts.id, parsed.manualDebtId));

      if (debt.customerId) {
        await tx.update(customers)
          .set({
            currentBalance: sql`GREATEST(0, COALESCE(${customers.currentBalance}, 0) - ${amount}::decimal)`,
            updatedAt: new Date(),
          })
          .where(eq(customers.id, debt.customerId));
      }

      return payment;
    });
  }

  // ============================================
  // SETTLEMENT METHODS (Delegated to SettlementService)
  // ============================================
  
  async addSettlementNotes(userId: number, fromDate: string, toDate: string, notes: string, shopId?: number): Promise<void> {
    return this.settlementService.addSettlementNotes(userId, fromDate, toDate, notes, shopId);
  }

  async getSettlementNotes(userId: number, fromDate: string, toDate: string, shopId?: number): Promise<string> {
    return this.settlementService.getSettlementNotes(userId, fromDate, toDate, shopId);
  }

  async getUserSettlementSummary(userId?: number, fromDate?: Date, toDate?: Date, shopId?: number): Promise<any> {
    return this.settlementService.getUserSettlementSummary(userId, fromDate, toDate, shopId);
  }

  async getSettlementDetails(userId?: number, fromDate?: Date, toDate?: Date, shopId?: number): Promise<any[]> {
    return this.settlementService.getSettlementDetails(userId, fromDate, toDate, shopId);
  }

  async getSettlementExportData(userId?: number, fromDate?: Date, toDate?: Date, shopId?: number): Promise<any> {
    return this.settlementService.getSettlementExportData(userId, fromDate, toDate, shopId);
  }

  async reconcileSettlement(userId?: number, fromDate?: Date, toDate?: Date, shopId?: number): Promise<any> {
    return this.settlementService.reconcileSettlement(userId, fromDate, toDate, shopId);
  }

  async bulkApproveExpenses(expenseIds: number[], approvedBy: number): Promise<number> {
    return this.settlementService.bulkApproveExpenses(expenseIds, approvedBy);
  }

  async getSettlementReconciliationSummary(userId?: number, fromDate?: Date, toDate?: Date, shopId?: number): Promise<any> {
    return this.settlementService.getSettlementReconciliationSummary(userId, fromDate, toDate, shopId);
  }

  async getAdvancedSettlementSummary(userId?: number, fromDate?: Date, toDate?: Date, settlementType: "daily" | "weekly" | "monthly" = "daily", openingFloat: number = 0, shopId?: number): Promise<any> {
    return this.settlementService.getAdvancedSettlementSummary(userId, fromDate, toDate, settlementType, openingFloat, shopId);
  }

  async createAdvancedSettlement(data: InsertCashSettlement): Promise<CashSettlement> {
    return this.settlementService.createAdvancedSettlement(data);
  }

  async updateAdvancedSettlementStatus(id: number, status: 'approved' | 'rejected' | 'adjusted', approvedBy: number, approvalNotes?: string): Promise<CashSettlement | undefined> {
    return this.settlementService.updateAdvancedSettlementStatus(id, status, approvedBy, approvalNotes);
  }

  async getAdvancedSettlements(userId?: number, shopId?: number): Promise<CashSettlement[]> {
    return this.settlementService.getAdvancedSettlements(userId, shopId);
  }

  async getAdvancedSettlementById(id: number): Promise<CashSettlement | undefined> {
    return this.settlementService.getAdvancedSettlementById(id);
  }

  // ============================================
  // SETTLEMENT HISTORY
  // ============================================
  
  async getSettlementHistory(): Promise<SettlementHistory[]> {
    return db.select().from(settlementHistory).orderBy(desc(settlementHistory.settlementDate));
  }

  async getSettlementHistoryById(id: number): Promise<SettlementHistory | undefined> {
    const [settlement] = await db.select().from(settlementHistory).where(eq(settlementHistory.id, id));
    return settlement;
  }

  async createSettlementHistory(data: InsertSettlementHistory): Promise<SettlementHistory> {
    const [settlement] = await db.insert(settlementHistory).values(data).returning();
    return settlement;
  }

  async getSettlementHistoryByUser(userId: number): Promise<SettlementHistory[]> {
    return db.select().from(settlementHistory).where(eq(settlementHistory.userId, userId)).orderBy(desc(settlementHistory.settlementDate));
  }

  // ============================================
  // INVENTORY BATCH PAYMENTS
  // ============================================
  
  async updateInventoryBatchPayment(batchId: number, amountPaid: string, paymentStatus: "paid" | "credit" | "partial"): Promise<InventoryBatch | undefined> {
    const [updated] = await db.update(inventoryBatches)
      .set({ amountPaid, paymentStatus })
      .where(eq(inventoryBatches.id, batchId))
      .returning();
    return updated;
  }

  // ============================================
  // PRIVATE HELPER METHODS
  // ============================================
  
  private parseNotificationData(data: any): any {
    if (typeof data === "string" && data) {
      try {
        return JSON.parse(data);
      } catch {
        return data;
      }
    }
    return data || null;
  }

  private stringifyNotificationData(data: any): string | null {
    if (typeof data === "string") return data;
    return data ? JSON.stringify(data) : null;
  }
}

export const storage = new DatabaseStorage();