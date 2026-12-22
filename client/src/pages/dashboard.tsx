import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  ShoppingCart,
  Users,
  Package,
  CreditCard,
  TrendingUp,
  AlertTriangle,
  ArrowRight,
  Clock,
  CalendarDays,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { formatGMD } from "@/components/currency-display";
import { useAuth } from "@/lib/auth-context";
import { formatDistanceToNow } from "date-fns";

interface DashboardStats {
  totalSales: number;
  totalRevenue: string;
  totalCustomers: number;
  totalProducts: number;
  lowStockProducts: number;
  pendingPayments: string;
  totalOrders: number;
  pendingOrders: number;
  recentSales: Array<{
    id: number;
    invoiceNumber: string;
    customerName: string;
    total: string;
    paymentStatus: string;
    createdAt: string;
  }>;
  recentOrders: Array<{
    id: number;
    orderNumber: string;
    customerName: string;
    totalAmount?: string;
    total?: string;
    status: string;
    createdAt: string;
  }>;
  lowStockItems: Array<{
    id: number;
    name: string;
    sku: string;
    currentStock: number;
    threshold: number;
  }>;
  recentActivity: Array<{
    id: number;
    action: string;
    entityType: string;
    userName: string;
    createdAt: string;
  }>;
}

export default function DashboardPage() {
  const { user, isAdmin } = useAuth();

  const { data: stats, isLoading } = useQuery<DashboardStats>({
    queryKey: ["/api/dashboard/stats"],
  });

  if (isLoading) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Welcome back, {user?.firstName}
        </h1>
        <p className="text-muted-foreground">
          Here's what's happening with your business today.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Sales"
          value={stats?.totalSales || 0}
          icon={ShoppingCart}
          trend={{ value: 12, isPositive: true }}
        />
        <StatCard
          title="Revenue"
          value={formatGMD(stats?.totalRevenue || "0")}
          icon={TrendingUp}
          trend={{ value: 8, isPositive: true }}
        />
        <StatCard
          title="Customers"
          value={stats?.totalCustomers || 0}
          icon={Users}
        />
        <StatCard
          title="Products"
          value={stats?.totalProducts || 0}
          icon={Package}
          description={`${stats?.lowStockProducts || 0} low stock items`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-2 pb-4">
            <CardTitle className="text-lg font-semibold">Recent Sales</CardTitle>
            <Link href="/sales">
              <Button variant="ghost" size="sm" data-testid="link-view-all-sales">
                View all
                <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            {!stats?.recentSales?.length ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <ShoppingCart className="h-12 w-12 text-muted-foreground/50 mb-3" />
                <p className="text-sm text-muted-foreground">No sales yet</p>
              </div>
            ) : (
              <div className="space-y-4">
                {stats.recentSales.slice(0, 5).map((sale) => (
                  <div
                    key={sale.id}
                    className="flex items-center justify-between py-2"
                    data-testid={`recent-sale-${sale.id}`}
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-medium">{sale.invoiceNumber}</p>
                      <p className="text-xs text-muted-foreground">
                        {sale.customerName}
                      </p>
                    </div>
                    <div className="text-right space-y-1">
                      <p className="text-sm font-medium">{formatGMD(sale.total)}</p>
                      <StatusBadge status={sale.paymentStatus} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-2 pb-4">
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-yellow-500" />
              Low Stock Alerts
            </CardTitle>
            <Link href="/inventory">
              <Button variant="ghost" size="sm" data-testid="link-view-inventory">
                View inventory
                <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            {!stats?.lowStockItems?.length ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <Package className="h-12 w-12 text-muted-foreground/50 mb-3" />
                <p className="text-sm text-muted-foreground">All products are well stocked</p>
              </div>
            ) : (
              <div className="space-y-4">
                {stats.lowStockItems.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between py-2"
                    data-testid={`low-stock-${item.id}`}
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-medium">{item.name}</p>
                      <p className="text-xs text-muted-foreground">{item.sku}</p>
                    </div>
                    <div className="text-right">
                      <Badge
                        variant="outline"
                        className={
                          item.currentStock === 0
                            ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border-transparent"
                            : "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400 border-transparent"
                        }
                      >
                        {item.currentStock} / {item.threshold}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-2 pb-4">
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-blue-500" />
              Recent Orders
            </CardTitle>
            <Link href="/orders">
              <Button variant="ghost" size="sm" data-testid="link-view-all-orders">
                View all
                <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            {!stats?.recentOrders?.length ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <CalendarDays className="h-12 w-12 text-muted-foreground/50 mb-3" />
                <p className="text-sm text-muted-foreground">No orders yet</p>
                <Link href="/orders/new">
                  <Button variant="outline" size="sm" className="mt-3">
                    Create Order
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {stats.recentOrders.slice(0, 5).map((order) => (
                  <div
                    key={order.id}
                    className="flex items-center justify-between py-2"
                    data-testid={`recent-order-${order.id}`}
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-medium">{order.orderNumber}</p>
                      <p className="text-xs text-muted-foreground">
                        {order.customerName}
                      </p>
                    </div>
                    <div className="text-right space-y-1">
                      <p className="text-sm font-medium">{formatGMD(order.totalAmount ?? order.total ?? 0)}</p>
                      <StatusBadge status={order.status} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-2 pb-4">
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-green-500" />
              Pending Payments
            </CardTitle>
            <Link href="/payments">
              <Button variant="ghost" size="sm" data-testid="link-view-payments">
                View all
                <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <p className="text-2xl font-bold text-primary">{formatGMD(stats?.pendingPayments || "0")}</p>
              <p className="text-sm text-muted-foreground mt-2">Outstanding amount</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {isAdmin && stats?.recentActivity && stats.recentActivity.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-2 pb-4">
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <Clock className="h-5 w-5" />
              Recent Activity
            </CardTitle>
            <Link href="/activity-log">
              <Button variant="ghost" size="sm" data-testid="link-view-activity">
                View all
                <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {stats.recentActivity.slice(0, 8).map((activity) => (
                <div
                  key={activity.id}
                  className="flex items-start gap-3 py-2"
                  data-testid={`activity-${activity.id}`}
                >
                  <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <span className="text-xs font-medium text-primary">
                      {activity.userName?.split(" ").map(n => n[0]).join("") || "?"}
                    </span>
                  </div>
                  <div className="flex-1 space-y-1">
                    <p className="text-sm">
                      <span className="font-medium">{activity.userName}</span>{" "}
                      {activity.action}{" "}
                      <span className="text-muted-foreground">{activity.entityType}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(activity.createdAt), { addSuffix: true })}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Link href="/sales/new">
          <Card className="hover-elevate cursor-pointer">
            <CardContent className="p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10">
                  <ShoppingCart className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <p className="font-medium">New Sale</p>
                  <p className="text-sm text-muted-foreground">Create invoice</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>
        <Link href="/customers/new">
          <Card className="hover-elevate cursor-pointer">
            <CardContent className="p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10">
                  <Users className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <p className="font-medium">Add Customer</p>
                  <p className="text-sm text-muted-foreground">Register new</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>
        <Link href="/products/new">
          <Card className="hover-elevate cursor-pointer">
            <CardContent className="p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10">
                  <Package className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <p className="font-medium">Add Product</p>
                  <p className="text-sm text-muted-foreground">New inventory</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>
        <Link href="/payments/new">
          <Card className="hover-elevate cursor-pointer">
            <CardContent className="p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10">
                  <CreditCard className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <p className="font-medium">Record Payment</p>
                  <p className="text-sm text-muted-foreground">Receive funds</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>
      </div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-8">
      <div>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96 mt-2" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i}>
            <CardContent className="p-6">
              <div className="flex items-start justify-between">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-8 w-32" />
                  <Skeleton className="h-3 w-20" />
                </div>
                <Skeleton className="h-12 w-12 rounded-lg" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardContent className="p-6">
            <Skeleton className="h-64" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6">
            <Skeleton className="h-64" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
