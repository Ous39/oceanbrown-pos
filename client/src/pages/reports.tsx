import { useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Download,
  FileText,
  TrendingUp,
  TrendingDown,
  Users,
  Package,
  ShoppingCart,
  DollarSign,
  Calendar,
  ArrowUpRight,
  ArrowDownRight,
  Layers,
  CheckCircle,
  Clock,
  XCircle,
  Info,
  FileSpreadsheet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/page-header";
import { BackDeskModuleTools } from "@/components/backdesk-module-tools";
import { formatGMD } from "@/components/currency-display";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import { useActionAccess } from "@/lib/action-permissions";
import { format, subDays, startOfMonth, endOfMonth, parseISO } from "date-fns";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { DateRange } from "react-day-picker";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as ReTooltip,
  Legend,
  ResponsiveContainer,
  Area,
  AreaChart,
} from "recharts";

// ========== TYPES ==========
interface ReportStats {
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

interface OrdersReportStats {
  totalOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  averageOrderValue: string;
  orderTimeline: Array<{ status: string; count: number }>;
  topCustomersByOrders: Array<{ name: string; orderCount: number; totalValue: string }>;
}

interface OrderConversionStats {
  conversionRate: number;
  pendingToConfirmed: number;
  confirmedToProcessing: number;
  processingToDelivered: number;
  averageProcessingTime: number;
}

interface ProductPerformanceStats {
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

interface ChartData {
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

// ========== HELPER FUNCTIONS ==========
const safeNumber = (value: any): number => {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};

const asArray = <T = any,>(value: any): T[] => {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.results)) return value.results;
  if (Array.isArray(value?.rows)) return value.rows;
  return [];
};

const CHART_COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
];

// ========== SUBCOMPONENTS ==========
const SimpleTable = ({ headers, rows }: { headers: string[]; rows: Array<Array<any>> }) => (
  <div className="overflow-x-auto">
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b">
          {headers.map((h) => (
            <th key={h} className="px-3 py-2 text-left font-medium text-muted-foreground">
              {h}
            </th>
          ))}
         </tr>
      </thead>
      <tbody>
        {rows.length ? (
          rows.map((row, i) => (
            <tr key={i} className="border-b last:border-0">
              {row.map((cell, j) => (
                <td key={j} className="px-3 py-2 align-top">
                  {cell}
                </td>
              ))}
            </tr>
          ))
        ) : (
          <tr>
            <td className="px-3 py-6 text-center text-muted-foreground" colSpan={headers.length}>
              No data available
            </td>
          </tr>
        )}
      </tbody>
    </table>
  </div>
);

const TrendIndicator = ({ value, label }: { value: number; label?: string }) => {
  const isPositive = value >= 0;
  const Icon = isPositive ? ArrowUpRight : ArrowDownRight;
  return (
    <div
      className={`flex items-center gap-1 text-sm ${
        isPositive ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"
      }`}
    >
      <Icon className="h-4 w-4" />
      <span>{Math.abs(value).toFixed(1)}%</span>
      {label && <span className="text-muted-foreground ml-1">{label}</span>}
    </div>
  );
};

const OrderStatusBadge = ({ status }: { status: string }) => {
  const getStatusConfig = (status: string) => {
    switch (status.toLowerCase()) {
      case "completed":
      case "delivered":
        return { color: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300", icon: CheckCircle };
      case "pending":
      case "confirmed":
      case "processing":
        return { color: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300", icon: Clock };
      case "cancelled":
        return { color: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300", icon: XCircle };
      default:
        return { color: "bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-300", icon: Clock };
    }
  };
  const { color, icon: Icon } = getStatusConfig(status);
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${color}`}>
      <Icon className="h-3 w-3" />
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
};

// ========== MAIN COMPONENT ==========
export default function ReportsPage() {
  const { toast } = useToast();
  const canExportReports = useActionAccess("reports.export").canAccess;
  // Date range state
  const [dateRange, setDateRange] = useState<DateRange | undefined>({
    from: startOfMonth(new Date()),
    to: new Date(),
  });
  const [periodPreset, setPeriodPreset] = useState<string>("this_month");
  const [activeTab, setActiveTab] = useState("overview");

  // Helper to build API query params
  const getDateParams = useCallback(() => {
    if (dateRange?.from) {
      return {
        startDate: format(dateRange.from, "yyyy-MM-dd"),
        endDate: dateRange.to ? format(dateRange.to, "yyyy-MM-dd") : format(dateRange.from, "yyyy-MM-dd"),
      };
    }
    return { period: periodPreset };
  }, [dateRange, periodPreset]);

  const dateParams = getDateParams();

  // Queries with staleTime to reduce refetching
  const {
    data: stats,
    isLoading: statsLoading,
    error: statsError,
  } = useQuery<ReportStats>({
    queryKey: ["/api/reports/stats", dateParams],
    queryFn: async () => {
      const searchParams = new URLSearchParams(dateParams as any).toString();
      const response = await fetch(`/api/reports/stats?${searchParams}`, { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch report stats");
      return response.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  const {
    data: chartData,
    isLoading: chartsLoading,
    error: chartsError,
  } = useQuery<ChartData>({
    queryKey: ["/api/reports/charts", dateParams],
    queryFn: async () => {
      const searchParams = new URLSearchParams(dateParams as any).toString();
      const response = await fetch(`/api/reports/charts?${searchParams}`, { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch chart data");
      return response.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  const {
    data: ordersStats,
    isLoading: ordersLoading,
    error: ordersError,
  } = useQuery<OrdersReportStats>({
    queryKey: ["/api/reports/orders", dateParams],
    queryFn: async () => {
      const searchParams = new URLSearchParams(dateParams as any).toString();
      const response = await fetch(`/api/reports/orders?${searchParams}`, { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch orders stats");
      return response.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  const {
    data: conversionStats,
    isLoading: conversionLoading,
    error: conversionError,
  } = useQuery<OrderConversionStats>({
    queryKey: ["/api/reports/conversion", dateParams],
    queryFn: async () => {
      const searchParams = new URLSearchParams(dateParams as any).toString();
      const response = await fetch(`/api/reports/conversion?${searchParams}`, { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch conversion stats");
      return response.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  const {
    data: productStats,
    isLoading: productsLoading,
    error: productsError,
  } = useQuery<ProductPerformanceStats[]>({
    queryKey: ["/api/reports/products", dateParams],
    queryFn: async () => {
      const searchParams = new URLSearchParams(dateParams as any).toString();
      const response = await fetch(`/api/reports/products?${searchParams}`, { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch product performance");
      return response.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  // Static data queries (no date filters)
  const { data: creditorsData } = useQuery<any[]>({
    queryKey: ["/api/creditors"],
    queryFn: async () => {
      const response = await fetch("/api/creditors", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch creditors");
      return response.json();
    },
  });
  const { data: debtorsData } = useQuery<any[]>({
    queryKey: ["/api/debtors"],
    queryFn: async () => {
      const response = await fetch("/api/debtors", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch debtors");
      return response.json();
    },
  });
  const { data: suppliersData } = useQuery<any[]>({
    queryKey: ["/api/suppliers"],
    queryFn: async () => {
      const response = await fetch("/api/suppliers", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch suppliers");
      return response.json();
    },
  });
  const { data: expensesData } = useQuery<any[]>({
    queryKey: ["/api/expenses"],
    queryFn: async () => {
      const response = await fetch("/api/expenses", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch expenses");
      return response.json();
    },
  });
  const { data: stockMovementsData } = useQuery<any[]>({
    queryKey: ["/api/stock-movements"],
    queryFn: async () => {
      const response = await fetch("/api/stock-movements", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch stock movements");
      return response.json();
    },
  });

  // Show error toasts if any query fails
  if (statsError) toast({ title: "Error loading stats", description: statsError.message, variant: "destructive" });
  if (chartsError) toast({ title: "Error loading charts", description: chartsError.message, variant: "destructive" });
  if (ordersError) toast({ title: "Error loading orders", description: ordersError.message, variant: "destructive" });
  if (conversionError) toast({ title: "Error loading conversion", description: conversionError.message, variant: "destructive" });
  if (productsError) toast({ title: "Error loading products", description: productsError.message, variant: "destructive" });

  const isLoading = statsLoading || chartsLoading || ordersLoading || conversionLoading || productsLoading;

  // Handlers
  const handlePeriodPresetChange = (value: string) => {
    setPeriodPreset(value);
    const today = new Date();
    if (value === "today") setDateRange({ from: today, to: today });
    else if (value === "this_week") setDateRange({ from: subDays(today, 7), to: today });
    else if (value === "this_month") setDateRange({ from: startOfMonth(today), to: today });
    else if (value === "last_month") {
      const firstDayLastMonth = startOfMonth(subDays(today, 30));
      setDateRange({ from: firstDayLastMonth, to: endOfMonth(firstDayLastMonth) });
    } else if (value === "this_year") setDateRange({ from: new Date(today.getFullYear(), 0, 1), to: today });
    else setDateRange(undefined);
  };

  const handleExport = async (
    type: "sales" | "customers" | "inventory" | "payments" | "orders" | "products",
    format: "csv" | "pdf" | "xlsx"
  ) => {
    try {
      const searchParams = new URLSearchParams(dateParams as any).toString();
      const response = await fetch(`/api/reports/export/${type}?format=${format}&${searchParams}`, {
        credentials: "include",
      });
      if (!response.ok) throw new Error("Export failed");
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const contentDisposition = response.headers.get("Content-Disposition") || "";
      const filenameMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
      const dateStr = new Date().toISOString().split("T")[0];
      link.download = filenameMatch?.[1] || `${type}_report_${dateStr}.${format === "xlsx" ? "xls" : format}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error) {
      toast({ title: "Export failed", description: String(error), variant: "destructive" });
    }
  };

  const renderExportButton = (
    type: "sales" | "customers" | "inventory" | "payments" | "orders" | "products",
    format: "csv" | "pdf" | "xlsx",
    label: string,
  ) => {
    const Icon = format === "pdf" ? FileText : format === "xlsx" ? FileSpreadsheet : Download;

    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => handleExport(type, format)}
        disabled={!canExportReports}
        title={canExportReports ? `Export ${type} as ${label}` : "You do not have permission to export reports"}
      >
        <Icon className="h-4 w-4 mr-1" />
        {label}
      </Button>
    );
  };

  // Process static data
  const creditors = asArray<any>(creditorsData);
  const debtors = asArray<any>(debtorsData);
  const suppliers = asArray<any>(suppliersData);
  const expenses = asArray<any>(expensesData);
  const stockMovements = asArray<any>(stockMovementsData);
  const creditorsTotal = creditors.reduce((sum, item) => sum + safeNumber(item.currentBalance || item.remainingBalance), 0);
  const debtorsTotal = debtors.reduce((sum, item) => sum + safeNumber(item.currentBalance || item.balance), 0);
  const expensesTotal = expenses.reduce((sum, item) => sum + safeNumber(item.amount), 0);
  const supplierCount = suppliers.length;
  const stockMovementCount = stockMovements.length;

  const formatDateLabel = (dateStr: string) => {
    if (dateStr.length === 7) {
      const [year, month] = dateStr.split("-");
      return format(new Date(parseInt(year), parseInt(month) - 1), "MMM yyyy");
    }
    return format(parseISO(dateStr), "MMM d");
  };

  const formatStatus = (status: string) =>
    status
      .split("_")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");

  // Loading skeleton
  const renderSkeleton = () => (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i}>
            <CardHeader className="pb-2">
              <Skeleton className="h-4 w-24" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-8 w-32 mb-2" />
              <Skeleton className="h-4 w-20" />
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <Skeleton className="h-6 w-32" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-64" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Skeleton className="h-6 w-32" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-64" />
          </CardContent>
        </Card>
      </div>
    </div>
  );

  return (
    <TooltipProvider>
      <div className="space-y-6">
        <PageHeader title="Reports" description="Business analytics and insights">
          <div className="flex flex-wrap items-center gap-2">
            <BackDeskModuleTools moduleKey="reports" moduleLabel="Reports" tables={['sales', 'payments', 'expenses', 'orders', 'activity_logs']} />
            <Select value={periodPreset} onValueChange={handlePeriodPresetChange}>
              <SelectTrigger className="w-[140px]">
                <Calendar className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Period" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="this_week">This Week</SelectItem>
                <SelectItem value="this_month">This Month</SelectItem>
                <SelectItem value="last_month">Last Month</SelectItem>
                <SelectItem value="this_year">This Year</SelectItem>
                <SelectItem value="custom">Custom range</SelectItem>
              </SelectContent>
            </Select>
            {periodPreset === "custom" && (
              <DateRangePicker dateRange={dateRange} onDateRangeChange={setDateRange} />
            )}
          </div>
        </PageHeader>

        {isLoading ? (
          renderSkeleton()
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-4">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Revenue</CardTitle>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <DollarSign className="h-4 w-4 text-muted-foreground" />
                    </TooltipTrigger>
                    <TooltipContent>Total revenue from sales</TooltipContent>
                  </Tooltip>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">
                    {formatGMD(safeNumber(chartData?.trends.revenue.value).toFixed(2))}
                  </div>
                  {chartData?.trends.revenue.change !== undefined && (
                    <TrendIndicator value={chartData.trends.revenue.change} />
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Sales</CardTitle>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <ShoppingCart className="h-4 w-4 text-muted-foreground" />
                    </TooltipTrigger>
                    <TooltipContent>Number of sales invoices</TooltipContent>
                  </Tooltip>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{chartData?.trends.salesCount.value || 0}</div>
                  {chartData?.trends.salesCount.change !== undefined && (
                    <TrendIndicator value={chartData.trends.salesCount.change} />
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Orders</CardTitle>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Package className="h-4 w-4 text-muted-foreground" />
                    </TooltipTrigger>
                    <TooltipContent>Total customer orders</TooltipContent>
                  </Tooltip>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{chartData?.trends.orders.value || 0}</div>
                  {chartData?.trends.orders.change !== undefined && (
                    <TrendIndicator value={chartData.trends.orders.change} />
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Collections</CardTitle>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <TrendingUp className="h-4 w-4 text-muted-foreground" />
                    </TooltipTrigger>
                    <TooltipContent>Total payments received</TooltipContent>
                  </Tooltip>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">
                    {formatGMD(safeNumber(chartData?.trends.collections.value).toFixed(2))}
                  </div>
                  {chartData?.trends.collections.change !== undefined && (
                    <TrendIndicator value={chartData.trends.collections.change} />
                  )}
                </CardContent>
              </Card>
            </div>
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <div className="overflow-x-auto pb-2">
                <TabsList className="inline-flex w-auto">
                  <TabsTrigger value="overview">
                    <BarChart3 className="h-4 w-4 mr-2" />
                    Overview
                  </TabsTrigger>
                  <TabsTrigger value="sales">
                    <ShoppingCart className="h-4 w-4 mr-2" />
                    Sales
                  </TabsTrigger>
                  <TabsTrigger value="orders">
                    <Package className="h-4 w-4 mr-2" />
                    Orders
                  </TabsTrigger>
                  <TabsTrigger value="products">
                    <Layers className="h-4 w-4 mr-2" />
                    Products
                  </TabsTrigger>
                  <TabsTrigger value="customers">
                    <Users className="h-4 w-4 mr-2" />
                    Customers
                  </TabsTrigger>
                  <TabsTrigger value="inventory">
                    <Package className="h-4 w-4 mr-2" />
                    Inventory
                  </TabsTrigger>
                  <TabsTrigger value="payments">
                    <DollarSign className="h-4 w-4 mr-2" />
                    Payments
                  </TabsTrigger>
                  <TabsTrigger value="creditors">Creditors</TabsTrigger>
                  <TabsTrigger value="debtors">Debtors</TabsTrigger>
                  <TabsTrigger value="suppliers">Suppliers</TabsTrigger>
                  <TabsTrigger value="expenses">Expenses</TabsTrigger>
                  <TabsTrigger value="stock-movements">Stock Movements</TabsTrigger>
                </TabsList>
              </div>
              <TabsContent value="overview" className="space-y-6">
                <div className="grid gap-6 md:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Revenue Trend</CardTitle>
                      <CardDescription>Daily revenue over the selected period</CardDescription>
                    </CardHeader>
                    <CardContent>
                      {chartData?.salesTrend && chartData.salesTrend.length > 0 ? (
                        <ResponsiveContainer width="100%" height={300}>
                          <AreaChart data={chartData.salesTrend}>
                            <defs>
                              <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor={CHART_COLORS[0]} stopOpacity={0.3} />
                                <stop offset="95%" stopColor={CHART_COLORS[0]} stopOpacity={0} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                            <XAxis dataKey="date" tickFormatter={formatDateLabel} className="text-xs" />
                            <YAxis tickFormatter={(value) => `D${(value / 1000).toFixed(0)}k`} className="text-xs" />
                            <ReTooltip
                              formatter={(value: any) => [formatGMD(safeNumber(value).toFixed(2)), "Revenue"]}
                              labelFormatter={formatDateLabel}
                            />
                            <Area
                              type="monotone"
                              dataKey="revenue"
                              stroke={CHART_COLORS[0]}
                              fillOpacity={1}
                              fill="url(#colorRevenue)"
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-[300px] flex items-center justify-center text-muted-foreground">
                          No sales data for this period
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Sales by Customer Type</CardTitle>
                      <CardDescription>Revenue distribution by customer segment</CardDescription>
                    </CardHeader>
                    <CardContent>
                      {chartData?.customerTypes && chartData.customerTypes.length > 0 ? (
                        <ResponsiveContainer width="100%" height={300}>
                          <PieChart>
                            <Pie
                              data={chartData.customerTypes}
                              cx="50%"
                              cy="50%"
                              innerRadius={60}
                              outerRadius={100}
                              paddingAngle={2}
                              dataKey="value"
                              label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                            >
                              {chartData.customerTypes.map((_, index) => (
                                <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                              ))}
                            </Pie>
                            <ReTooltip
                              formatter={(value: any) => [formatGMD(safeNumber(value).toFixed(2)), "Revenue"]}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-[300px] flex items-center justify-center text-muted-foreground">
                          No customer data for this period
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>

                <div className="grid gap-6 md:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Sales Volume</CardTitle>
                      <CardDescription>Number of orders per day</CardDescription>
                    </CardHeader>
                    <CardContent>
                      {chartData?.salesTrend && chartData.salesTrend.length > 0 ? (
                        <ResponsiveContainer width="100%" height={250}>
                          <BarChart data={chartData.salesTrend}>
                            <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                            <XAxis dataKey="date" tickFormatter={formatDateLabel} className="text-xs" />
                            <YAxis className="text-xs" />
                            <ReTooltip
                              formatter={(value: number) => [value, "Orders"]}
                              labelFormatter={formatDateLabel}
                            />
                            <Bar dataKey="sales" fill={CHART_COLORS[1]} radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-[250px] flex items-center justify-center text-muted-foreground">
                          No sales data for this period
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Payment Methods</CardTitle>
                      <CardDescription>Distribution of payment types</CardDescription>
                    </CardHeader>
                    <CardContent>
                      {chartData?.paymentMethods && chartData.paymentMethods.length > 0 ? (
                        <ResponsiveContainer width="100%" height={250}>
                          <BarChart data={chartData.paymentMethods} layout="vertical">
                            <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                            <XAxis type="number" className="text-xs" />
                            <YAxis
                              type="category"
                              dataKey="name"
                              className="text-xs"
                              tickFormatter={formatStatus}
                              width={100}
                            />
                            <ReTooltip formatter={(value: number) => [value, "Payments"]} />
                            <Bar dataKey="value" fill={CHART_COLORS[2]} radius={[0, 4, 4, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-[250px] flex items-center justify-center text-muted-foreground">
                          No payment data for this period
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>
              <TabsContent value="sales" className="space-y-6">
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-lg flex items-center gap-2">
                        <ShoppingCart className="h-5 w-5 text-blue-600" />
                        Sales Report
                      </CardTitle>
                      <CardDescription>Revenue, orders, and top products</CardDescription>
                    </div>
                    <div className="flex gap-2">
                      {renderExportButton("sales", "csv", "CSV")}
                      <Button variant="outline" size="sm" onClick={() => handleExport("sales", "xlsx")}>
                        <FileSpreadsheet className="h-4 w-4 mr-1" />
                        Excel
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handleExport("sales", "pdf")}>
                        <FileText className="h-4 w-4 mr-1" />
                        PDF
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="grid gap-4 md:grid-cols-3">
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Total Sales</p>
                        <p className="text-2xl font-bold">{stats?.salesSummary.totalSales || 0}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Total Revenue</p>
                        <p className="text-2xl font-bold">{formatGMD(stats?.salesSummary.totalRevenue || "0")}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Average Order</p>
                        <p className="text-2xl font-bold">{formatGMD(stats?.salesSummary.averageOrder || "0")}</p>
                      </div>
                    </div>

                    {chartData?.salesTrend && chartData.salesTrend.length > 0 && (
                      <ResponsiveContainer width="100%" height={300}>
                        <LineChart data={chartData.salesTrend}>
                          <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                          <XAxis dataKey="date" tickFormatter={formatDateLabel} className="text-xs" />
                          <YAxis yAxisId="left" className="text-xs" />
                          <YAxis yAxisId="right" orientation="right" className="text-xs" />
                          <ReTooltip
                            formatter={(value: number, name: string) => [
                              name === "revenue" ? formatGMD(safeNumber(value).toFixed(2)) : safeNumber(value),
                              name === "revenue" ? "Revenue" : "Orders",
                            ]}
                            labelFormatter={formatDateLabel}
                          />
                          <Legend />
                          <Line
                            yAxisId="left"
                            type="monotone"
                            dataKey="revenue"
                            stroke={CHART_COLORS[0]}
                            name="Revenue"
                          />
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="sales"
                            stroke={CHART_COLORS[1]}
                            name="Orders"
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="orders" className="space-y-6">
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-lg flex items-center gap-2">
                        <Package className="h-5 w-5 text-purple-600" />
                        Orders Report
                      </CardTitle>
                      <CardDescription>Order fulfillment and conversion metrics</CardDescription>
                    </div>
                    <div className="flex gap-2">
                      {renderExportButton("orders", "csv", "CSV")}
                      <Button variant="outline" size="sm" onClick={() => handleExport("orders", "xlsx")}>
                        <FileSpreadsheet className="h-4 w-4 mr-1" />
                        Excel
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handleExport("orders", "pdf")}>
                        <FileText className="h-4 w-4 mr-1" />
                        PDF
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="grid gap-4 md:grid-cols-4">
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Total Orders</p>
                        <p className="text-2xl font-bold">{ordersStats?.totalOrders || 0}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-green-50 dark:bg-green-900/20">
                        <p className="text-sm text-muted-foreground">Completed</p>
                        <p className="text-2xl font-bold text-green-600">{ordersStats?.completedOrders || 0}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-yellow-50 dark:bg-yellow-900/20">
                        <p className="text-sm text-muted-foreground">Pending</p>
                        <p className="text-2xl font-bold text-yellow-600">{ordersStats?.pendingOrders || 0}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Average Order Value</p>
                        <p className="text-2xl font-bold">{formatGMD(ordersStats?.averageOrderValue || "0")}</p>
                      </div>
                    </div>

                    {conversionStats && (
                      <div className="grid gap-6 md:grid-cols-2">
                        <Card>
                          <CardHeader>
                            <CardTitle>Order Conversion Funnel</CardTitle>
                          </CardHeader>
                          <CardContent>
                            <div className="space-y-4">
                              <div className="flex items-center justify-between">
                                <span className="text-sm">Pending to Confirmed</span>
                                <span className="font-semibold">{conversionStats.pendingToConfirmed.toFixed(1)}%</span>
                              </div>
                              <div className="w-full bg-gray-200 rounded-full h-2">
                                <div
                                  className="bg-blue-500 h-2 rounded-full"
                                  style={{ width: `${Math.min(conversionStats.pendingToConfirmed, 100)}%` }}
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-sm">Confirmed to Processing</span>
                                <span className="font-semibold">{conversionStats.confirmedToProcessing.toFixed(1)}%</span>
                              </div>
                              <div className="w-full bg-gray-200 rounded-full h-2">
                                <div
                                  className="bg-green-500 h-2 rounded-full"
                                  style={{ width: `${Math.min(conversionStats.confirmedToProcessing, 100)}%` }}
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-sm">Processing to Delivered</span>
                                <span className="font-semibold">{conversionStats.processingToDelivered.toFixed(1)}%</span>
                              </div>
                              <div className="w-full bg-gray-200 rounded-full h-2">
                                <div
                                  className="bg-purple-500 h-2 rounded-full"
                                  style={{ width: `${Math.min(conversionStats.processingToDelivered, 100)}%` }}
                                />
                              </div>
                              <div className="flex items-center justify-between pt-4 border-t">
                                <span className="text-sm font-medium">Overall Conversion Rate</span>
                                <span className="text-lg font-bold text-green-600">
                                  {conversionStats.conversionRate.toFixed(1)}%
                                </span>
                              </div>
                            </div>
                          </CardContent>
                        </Card>

                        <Card>
                          <CardHeader>
                            <CardTitle>Processing Efficiency</CardTitle>
                          </CardHeader>
                          <CardContent>
                            <div className="space-y-4">
                              <div className="flex items-center justify-between">
                                <span className="text-sm">Average Processing Time</span>
                                <span className="font-semibold">
                                  {conversionStats.averageProcessingTime.toFixed(1)} hours
                                </span>
                              </div>
                              <div className="pt-4">
                                <div className="text-sm text-muted-foreground mb-2">Order Status Distribution</div>
                                <div className="space-y-2">
                                  {ordersStats?.orderTimeline.map((status) => (
                                    <div key={status.status} className="flex items-center justify-between">
                                      <div className="flex items-center gap-2">
                                        <OrderStatusBadge status={status.status} />
                                      </div>
                                      <span className="font-semibold">{status.count}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      </div>
                    )}

                    {chartData?.orderStatusTrend && chartData.orderStatusTrend.length > 0 && (
                      <Card>
                        <CardHeader>
                          <CardTitle>Order Status Over Time</CardTitle>
                        </CardHeader>
                        <CardContent>
                          <ResponsiveContainer width="100%" height={300}>
                            <LineChart data={chartData.orderStatusTrend}>
                              <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                              <XAxis dataKey="date" tickFormatter={formatDateLabel} className="text-xs" />
                              <YAxis className="text-xs" />
                              <ReTooltip labelFormatter={formatDateLabel} />
                              <Legend />
                              <Line type="monotone" dataKey="count" stroke={CHART_COLORS[0]} name="Orders" />
                            </LineChart>
                          </ResponsiveContainer>
                        </CardContent>
                      </Card>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="products" className="space-y-6">
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-lg flex items-center gap-2">
                        <Layers className="h-5 w-5 text-orange-600" />
                        Product Performance Report
                      </CardTitle>
                      <CardDescription>Product sales, revenue, and stock analysis</CardDescription>
                    </div>
                    <div className="flex gap-2">
                      {renderExportButton("products", "csv", "CSV")}
                      <Button variant="outline" size="sm" onClick={() => handleExport("products", "xlsx")}>
                        <FileSpreadsheet className="h-4 w-4 mr-1" />
                        Excel
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handleExport("products", "pdf")}>
                        <FileText className="h-4 w-4 mr-1" />
                        PDF
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead>
                          <tr className="border-b">
                            <th className="text-left py-3 px-4 font-semibold">Product</th>
                            <th className="text-left py-3 px-4 font-semibold">SKU</th>
                            <th className="text-left py-3 px-4 font-semibold">Sold</th>
                            <th className="text-left py-3 px-4 font-semibold">Revenue</th>
                            <th className="text-left py-3 px-4 font-semibold">Avg Price</th>
                            <th className="text-left py-3 px-4 font-semibold">Stock</th>
                            <th className="text-left py-3 px-4 font-semibold">Performance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {productStats?.map((product) => (
                            <tr key={product.id} className="border-b hover:bg-muted/50 transition-colors">
                              <td className="py-3 px-4 font-medium">{product.name}</td>
                              <td className="py-3 px-4 text-muted-foreground">{product.sku}</td>
                              <td className="py-3 px-4">{product.totalSold}</td>
                              <td className="py-3 px-4">{formatGMD(product.totalRevenue)}</td>
                              <td className="py-3 px-4">{formatGMD(product.averagePrice)}</td>
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={
                                      product.stockLevel <= product.stockThreshold ? "text-destructive font-medium" : ""
                                    }
                                  >
                                    {product.stockLevel}
                                  </span>
                                  {product.stockLevel <= product.stockThreshold && (
                                    <span className="text-xs px-2 py-1 bg-destructive/10 text-destructive rounded-full">
                                      Low Stock
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-3">
                                  <div className="w-32 bg-muted rounded-full h-2.5">
                                    <div
                                      className={`h-2.5 rounded-full ${
                                        product.performanceScore >= 80
                                          ? "bg-green-500"
                                          : product.performanceScore >= 60
                                          ? "bg-blue-500"
                                          : product.performanceScore >= 40
                                          ? "bg-yellow-500"
                                          : "bg-red-500"
                                      }`}
                                      style={{ width: `${product.performanceScore}%` }}
                                    />
                                  </div>
                                  <span
                                    className={`text-sm font-medium ${
                                      product.performanceScore >= 80
                                        ? "text-green-600"
                                        : product.performanceScore >= 60
                                        ? "text-blue-600"
                                        : product.performanceScore >= 40
                                        ? "text-yellow-600"
                                        : "text-red-600"
                                    }`}
                                  >
                                    {product.performanceScore}
                                  </span>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="customers" className="space-y-6">
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-lg flex items-center gap-2">
                        <Users className="h-5 w-5 text-green-600" />
                        Customer Report
                      </CardTitle>
                      <CardDescription>Customer activity and segments</CardDescription>
                    </div>
                    <div className="flex gap-2">
                      {renderExportButton("customers", "csv", "CSV")}
                      <Button variant="outline" size="sm" onClick={() => handleExport("customers", "xlsx")}>
                        <FileSpreadsheet className="h-4 w-4 mr-1" />
                        Excel
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handleExport("customers", "pdf")}>
                        <FileText className="h-4 w-4 mr-1" />
                        PDF
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Total Customers</p>
                        <p className="text-2xl font-bold">{stats?.customerStats.totalCustomers || 0}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">New This Period</p>
                        <p className="text-2xl font-bold">{stats?.customerStats.newCustomers || 0}</p>
                      </div>
                    </div>

                    {chartData?.customerTypes && chartData.customerTypes.length > 0 && (
                      <ResponsiveContainer width="100%" height={300}>
                        <PieChart>
                          <Pie
                            data={chartData.customerTypes}
                            cx="50%"
                            cy="50%"
                            outerRadius={100}
                            dataKey="value"
                            label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                          >
                            {chartData.customerTypes.map((_, index) => (
                              <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <ReTooltip formatter={(value: any) => [formatGMD(safeNumber(value).toFixed(2)), "Revenue"]} />
                          <Legend />
                        </PieChart>
                      </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="inventory" className="space-y-6">
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-lg flex items-center gap-2">
                        <Package className="h-5 w-5 text-purple-600" />
                        Inventory Report
                      </CardTitle>
                      <CardDescription>Stock levels and valuations</CardDescription>
                    </div>
                    <div className="flex gap-2">
                      {renderExportButton("inventory", "csv", "CSV")}
                      <Button variant="outline" size="sm" onClick={() => handleExport("inventory", "xlsx")}>
                        <FileSpreadsheet className="h-4 w-4 mr-1" />
                        Excel
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handleExport("inventory", "pdf")}>
                        <FileText className="h-4 w-4 mr-1" />
                        PDF
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="grid gap-4 md:grid-cols-3">
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Total Products</p>
                        <p className="text-2xl font-bold">{stats?.inventoryStats.totalProducts || 0}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Low Stock Items</p>
                        <p className="text-2xl font-bold text-destructive">{stats?.inventoryStats.lowStockCount || 0}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Total Inventory Value</p>
                        <p className="text-2xl font-bold">{formatGMD(stats?.inventoryStats.totalValue || "0")}</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="payments" className="space-y-6">
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-lg flex items-center gap-2">
                        <DollarSign className="h-5 w-5 text-orange-600" />
                        Payment Report
                      </CardTitle>
                      <CardDescription>Collections and outstanding balances</CardDescription>
                    </div>
                    <div className="flex gap-2">
                      {renderExportButton("payments", "csv", "CSV")}
                      <Button variant="outline" size="sm" onClick={() => handleExport("payments", "xlsx")}>
                        <FileSpreadsheet className="h-4 w-4 mr-1" />
                        Excel
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handleExport("payments", "pdf")}>
                        <FileText className="h-4 w-4 mr-1" />
                        PDF
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="grid gap-4 md:grid-cols-3">
                      <div className="p-4 rounded-lg bg-green-50 dark:bg-green-900/20">
                        <p className="text-sm text-muted-foreground">Total Collected</p>
                        <p className="text-2xl font-bold text-green-600">
                          {formatGMD(stats?.paymentStats.totalCollected || "0")}
                        </p>
                      </div>
                      <div className="p-4 rounded-lg bg-yellow-50 dark:bg-yellow-900/20">
                        <p className="text-sm text-muted-foreground">Pending</p>
                        <p className="text-2xl font-bold text-yellow-600">
                          {formatGMD(stats?.paymentStats.pendingAmount || "0")}
                        </p>
                      </div>
                      <div className="p-4 rounded-lg bg-red-50 dark:bg-red-900/20">
                        <p className="text-sm text-muted-foreground">Overdue</p>
                        <p className="text-2xl font-bold text-destructive">
                          {formatGMD(stats?.paymentStats.overdueAmount || "0")}
                        </p>
                      </div>
                    </div>

                    {chartData?.paymentMethods && chartData.paymentMethods.length > 0 && (
                      <ResponsiveContainer width="100%" height={300}>
                        <PieChart>
                          <Pie
                            data={chartData.paymentMethods}
                            cx="50%"
                            cy="50%"
                            outerRadius={100}
                            dataKey="value"
                            label={({ name, value }) => `${formatStatus(name)} (${value})`}
                          >
                            {chartData.paymentMethods.map((_, index) => (
                              <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <ReTooltip />
                          <Legend formatter={formatStatus} />
                        </PieChart>
                      </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="creditors" className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Creditors</CardTitle>
                    <CardDescription>Supplier balances and unpaid stock liabilities</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="grid gap-4 md:grid-cols-3">
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Total Creditors</p>
                        <p className="text-2xl font-bold">{creditors.length}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Outstanding Balance</p>
                        <p className="text-2xl font-bold">{formatGMD(creditorsTotal.toFixed(2))}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Avg Balance</p>
                        <p className="text-2xl font-bold">
                          {formatGMD((creditors.length ? creditorsTotal / creditors.length : 0).toFixed(2))}
                        </p>
                      </div>
                    </div>
                    <SimpleTable
                      headers={["Supplier", "Phone", "Balance", "Unpaid Batches"]}
                      rows={creditors.slice(0, 12).map((c) => [
                        c.name || "-",
                        c.phone || "-",
                        formatGMD(safeNumber(c.currentBalance || c.remainingBalance).toFixed(2)),
                        String(c.unpaidBatches ?? "-"),
                      ])}
                    />
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="debtors" className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Debtors</CardTitle>
                    <CardDescription>Customer balances and outstanding invoices</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="grid gap-4 md:grid-cols-3">
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Total Debtors</p>
                        <p className="text-2xl font-bold">{debtors.length}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Outstanding Balance</p>
                        <p className="text-2xl font-bold">{formatGMD(debtorsTotal.toFixed(2))}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Open Invoices</p>
                        <p className="text-2xl font-bold">
                          {debtors.reduce((sum, d) => sum + safeNumber(d.outstandingInvoices), 0)}
                        </p>
                      </div>
                    </div>
                    <SimpleTable
                      headers={["Customer", "Type", "Balance", "Outstanding Invoices"]}
                      rows={debtors.slice(0, 12).map((d) => [
                        d.name || "-",
                        d.type || "-",
                        formatGMD(safeNumber(d.currentBalance || d.balance).toFixed(2)),
                        String(d.outstandingInvoices ?? "-"),
                      ])}
                    />
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="suppliers" className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Suppliers</CardTitle>
                    <CardDescription>Supplier list and current balances</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="grid gap-4 md:grid-cols-3">
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Suppliers</p>
                        <p className="text-2xl font-bold">{supplierCount}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Active Credit Balance</p>
                        <p className="text-2xl font-bold">
                          {formatGMD(suppliers.reduce((sum, s) => sum + safeNumber(s.currentBalance), 0).toFixed(2))}
                        </p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">With Phone</p>
                        <p className="text-2xl font-bold">{suppliers.filter((s) => s.phone).length}</p>
                      </div>
                    </div>
                    <SimpleTable
                      headers={["Name", "Contact", "Phone", "Balance"]}
                      rows={suppliers.slice(0, 12).map((s) => [
                        s.name || "-",
                        s.contactPerson || "-",
                        s.phone || "-",
                        formatGMD(safeNumber(s.currentBalance).toFixed(2)),
                      ])}
                    />
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="expenses" className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Expenses</CardTitle>
                    <CardDescription>Expense totals and recent spending</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="grid gap-4 md:grid-cols-3">
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Expense Records</p>
                        <p className="text-2xl font-bold">{expenses.length}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Total Expenses</p>
                        <p className="text-2xl font-bold">{formatGMD(expensesTotal.toFixed(2))}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Approved</p>
                        <p className="text-2xl font-bold">{expenses.filter((e) => e.isApproved).length}</p>
                      </div>
                    </div>
                    <SimpleTable
                      headers={["Date", "Description", "Amount", "Status"]}
                      rows={expenses.slice(0, 12).map((e) => [
                        e.expenseDate ? format(new Date(e.expenseDate), "MMM d, yyyy") : "-",
                        e.description || "-",
                        formatGMD(safeNumber(e.amount).toFixed(2)),
                        e.isApproved ? "Approved" : "Pending",
                      ])}
                    />
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="stock-movements" className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Stock Movements</CardTitle>
                    <CardDescription>Warehouse activity and inventory adjustments</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="grid gap-4 md:grid-cols-4">
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Movements</p>
                        <p className="text-2xl font-bold">{stockMovementCount}</p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Stock In</p>
                        <p className="text-2xl font-bold">
                          {stockMovements.filter((m) => ["in", "return", "adjustment"].includes(String(m.movementType))).length}
                        </p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Stock Out</p>
                        <p className="text-2xl font-bold">
                          {stockMovements.filter((m) => ["out", "damage", "transfer"].includes(String(m.movementType))).length}
                        </p>
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">Total Value</p>
                        <p className="text-2xl font-bold">
                          {formatGMD(stockMovements.reduce((sum, m) => sum + safeNumber(m.totalValue), 0).toFixed(2))}
                        </p>
                      </div>
                    </div>
                    <SimpleTable
                      headers={["Date", "Product", "Type", "Qty", "Value"]}
                      rows={stockMovements.slice(0, 12).map((m) => [
                        m.createdAt ? format(new Date(m.createdAt), "MMM d, yyyy") : "-",
                        m.productName || "-",
                        m.movementType || "-",
                        String(m.quantity || "-"),
                        formatGMD(safeNumber(m.totalValue).toFixed(2)),
                      ])}
                    />
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </>
        )}
      </div>
    </TooltipProvider>
  );
}