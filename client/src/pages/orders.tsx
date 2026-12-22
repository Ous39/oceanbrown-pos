import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Plus,
  Search,
  Filter,
  CalendarDays,
  Eye,
  Package,
  Pencil,
  Printer,
  Clock,
  CheckCircle,
  XCircle,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/page-header";
import { BackDeskModuleTools } from "@/components/backdesk-module-tools";
import { DataTable } from "@/components/data-table";
import { StatusBadge } from "@/components/status-badge";
import { formatGMD } from "@/components/currency-display";
import { format, differenceInDays, isToday, isTomorrow, isPast } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { useActionAccess } from "@/lib/action-permissions";
import type { Order } from "@shared/schema";

interface OrderWithCustomer extends Order {
  customerName: string;
  itemCount: number;
}

export default function OrdersPage() {
  const [, setLocation] = useLocation();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const canCreateOrder = useActionAccess("orders.create").canAccess;
  const canEditOrder = useActionAccess("orders.edit").canAccess;
  const canCreateSale = useActionAccess("sales.create").canAccess;

  const { data: orders = [], isLoading, refetch } = useQuery<OrderWithCustomer[]>({
    queryKey: ["/api/orders"],
  });

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      const q = search.toLowerCase();

      const matchesSearch =
        order.orderNumber.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q);

      const matchesStatus = statusFilter === "all" || order.status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [orders, search, statusFilter]);

  const pendingCount = orders.filter((o) => o.status === "pending").length;
  const confirmedCount = orders.filter((o) => o.status === "confirmed").length;
  const processingCount = orders.filter((o) => o.status === "processing").length;
  const deliveredCount = orders.filter((o) => o.status === "delivered").length;
  const cancelledCount = orders.filter((o) => o.status === "cancelled").length;

  const totalValue = orders.reduce((sum, order) => sum + parseFloat(order.totalAmount || "0"), 0);
  const pendingValue = orders
    .filter((o) => o.status === "pending")
    .reduce((sum, order) => sum + parseFloat(order.totalAmount || "0"), 0);
  const confirmedValue = orders
    .filter((o) => o.status === "confirmed")
    .reduce((sum, order) => sum + parseFloat(order.totalAmount || "0"), 0);

  const today = new Date();

  const todaysOrders = orders.filter((order) => {
    if (!order.scheduledDate) return false;
    const scheduledDate = new Date(order.scheduledDate);
    return isToday(scheduledDate) && order.status !== "delivered" && order.status !== "cancelled";
  });

  const overdueOrders = orders.filter((order) => {
    if (!order.scheduledDate || order.status === "delivered" || order.status === "cancelled") {
      return false;
    }
    const scheduledDate = new Date(order.scheduledDate);
    return isPast(scheduledDate) && !isToday(scheduledDate);
  });

  const getScheduledBadge = (order: OrderWithCustomer) => {
    if (!order.scheduledDate) return null;

    const scheduledDate = new Date(order.scheduledDate);
    const daysDiff = differenceInDays(scheduledDate, today);

    if (isToday(scheduledDate)) {
      return (
        <Badge variant="default" className="ml-2 bg-green-100 text-green-800 hover:bg-green-100">
          <CalendarDays className="mr-1 h-3 w-3" />
          Today
        </Badge>
      );
    }

    if (isTomorrow(scheduledDate)) {
      return (
        <Badge variant="outline" className="ml-2 border-blue-200 text-blue-700">
          <Clock className="mr-1 h-3 w-3" />
          Tomorrow
        </Badge>
      );
    }

    if (daysDiff < 0) {
      return (
        <Badge variant="destructive" className="ml-2">
          <XCircle className="mr-1 h-3 w-3" />
          {Math.abs(daysDiff)}d overdue
        </Badge>
      );
    }

    if (daysDiff <= 3) {
      return (
        <Badge variant="outline" className="ml-2 border-orange-200 text-orange-700">
          <Clock className="mr-1 h-3 w-3" />
          In {daysDiff}d
        </Badge>
      );
    }

    return null;
  };

  const columns = [
    {
      key: "orderNumber",
      header: "Order #",
      render: (order: OrderWithCustomer) => (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium">{order.orderNumber}</span>
            {order.saleId && (
              <Badge
                variant="outline"
                className="border-green-200 bg-green-50 text-xs text-green-700"
              >
                <CheckCircle className="mr-1 h-3 w-3" />
                Converted
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>{order.itemCount} item{order.itemCount !== 1 ? "s" : ""}</span>
            {getScheduledBadge(order)}
          </div>
        </div>
      ),
    },
    {
      key: "customer",
      header: "Customer",
      render: (order: OrderWithCustomer) => (
        <div className="flex flex-col">
          <span className="font-medium">{order.customerName}</span>
          {order.deliveryAddress && (
            <span className="max-w-[220px] truncate text-xs text-muted-foreground">
              <Truck className="mr-1 inline h-3 w-3" />
              {order.deliveryAddress}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (order: OrderWithCustomer) => <StatusBadge status={order.status} />,
    },
    {
      key: "scheduledDate",
      header: "Scheduled",
      render: (order: OrderWithCustomer) =>
        order.scheduledDate ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-muted-foreground" />
              {format(new Date(order.scheduledDate), "MMM d, yyyy")}
            </div>
            <div className="text-xs text-muted-foreground">
              {format(new Date(order.scheduledDate), "EEEE")}
            </div>
          </div>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
    },
    {
      key: "totalAmount",
      header: "Total",
      render: (order: OrderWithCustomer) => (
        <div className="font-medium">{formatGMD(order.totalAmount)}</div>
      ),
    },
    {
      key: "createdAt",
      header: "Created",
      render: (order: OrderWithCustomer) =>
        format(new Date(order.createdAt), "MMM d"),
    },
    {
      key: "actions",
      header: "",
      render: (order: OrderWithCustomer) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => window.open(`/api/orders/${order.id}/print`, "_blank")}
            data-testid={`button-print-order-${order.id}`}
            title="Print Order"
          >
            <Printer className="h-4 w-4" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setLocation(`/orders/${order.id}`)}
            data-testid={`button-view-order-${order.id}`}
            title="View Details"
          >
            <Eye className="h-4 w-4" />
          </Button>

          {canEditOrder && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setLocation(`/orders/${order.id}/edit`)}
              data-testid={`button-edit-order-${order.id}`}
              title="Edit Order"
            >
              <Pencil className="h-4 w-4" />
            </Button>
          )}
        </div>
      ),
      className: "w-32",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Orders"
        description="Manage scheduled orders and deliveries"
        action={canCreateOrder ? {
          label: "New Order",
          onClick: () => setLocation("/orders/new"),
          icon: Plus,
        } : undefined}
        secondaryAction={{
          label: "Refresh",
          onClick: () => refetch(),
          variant: "outline",
        }}
      />
      <BackDeskModuleTools moduleKey="orders" moduleLabel="Orders" tables={['orders', 'order_items', 'reserved_inventory']} />


      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-yellow-100 dark:bg-yellow-900/30">
                <Clock className="h-6 w-6 text-yellow-600 dark:text-yellow-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Pending</p>
                <p className="text-2xl font-bold">{pendingCount}</p>
                <p className="text-xs text-muted-foreground">{formatGMD(pendingValue)}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900/30">
                <CheckCircle className="h-6 w-6 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Confirmed</p>
                <p className="text-2xl font-bold">{confirmedCount}</p>
                <p className="text-xs text-muted-foreground">{formatGMD(confirmedValue)}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-purple-100 dark:bg-purple-900/30">
                <Package className="h-6 w-6 text-purple-600 dark:text-purple-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Processing</p>
                <p className="text-2xl font-bold">{processingCount}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-green-100 dark:bg-green-900/30">
                <Truck className="h-6 w-6 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Delivered</p>
                <p className="text-2xl font-bold">{deliveredCount}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-red-100 dark:bg-red-900/30">
                <XCircle className="h-6 w-6 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Cancelled</p>
                <p className="text-2xl font-bold">{cancelledCount}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {(todaysOrders.length > 0 || overdueOrders.length > 0) && (
        <div className="space-y-3">
          {todaysOrders.length > 0 && (
            <Card className="border-green-200 bg-green-50 dark:bg-green-900/20">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <CalendarDays className="h-5 w-5 text-green-600 dark:text-green-400" />
                    <div>
                      <p className="font-medium text-green-800 dark:text-green-300">
                        Today's Orders ({todaysOrders.length})
                      </p>
                      <p className="text-sm text-green-700 dark:text-green-400">
                        Scheduled for delivery today
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {overdueOrders.length > 0 && (
            <Card className="border-red-200 bg-red-50 dark:bg-red-900/20">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <XCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
                  <div>
                    <p className="font-medium text-red-800 dark:text-red-300">
                      Overdue Orders ({overdueOrders.length})
                    </p>
                    <p className="text-sm text-red-700 dark:text-red-400">
                      Past scheduled delivery date
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search orders by order # or customer..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            data-testid="input-search-orders"
          />
        </div>

        <div className="flex gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-full sm:w-[180px]" data-testid="select-status-filter">
              <Filter className="mr-2 h-4 w-4" />
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="confirmed">Confirmed</SelectItem>
              <SelectItem value="processing">Processing</SelectItem>
              <SelectItem value="delivered">Delivered</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
            </SelectContent>
          </Select>

          <Button
            variant="outline"
            onClick={() => {
              setSearch("");
              setStatusFilter("all");
            }}
            disabled={!search && statusFilter === "all"}
          >
            Clear
          </Button>
        </div>
      </div>

      {!isLoading && filteredOrders.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Package className="mb-4 h-16 w-16 text-muted-foreground/50" />
            <h3 className="mb-2 text-lg font-medium">No orders found</h3>
            <p className="mb-4 text-sm text-muted-foreground">
              {search || statusFilter !== "all"
                ? "Try adjusting your search or filters"
                : "Create your first order"}
            </p>
            {!search && statusFilter === "all" && (
              <div className="flex gap-2">
                {canCreateOrder && (
                  <Button onClick={() => setLocation("/orders/new")}>
                    <Plus className="mr-2 h-4 w-4" />
                    New Order
                  </Button>
                )}
                {canCreateSale && (
                  <Button variant="outline" onClick={() => setLocation("/sales/new")}>
                    Create Sale Instead
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="mb-2 flex items-center justify-between">
            <div className="text-sm text-muted-foreground">
              Showing {filteredOrders.length} of {orders.length} orders
              {statusFilter !== "all" && ` (${statusFilter})`}
            </div>
            <div className="text-sm font-medium">
              Total Value: {formatGMD(totalValue.toString())}
            </div>
          </div>

          <DataTable
            data={filteredOrders}
            columns={columns}
            isLoading={isLoading}
            onRowClick={(order) => setLocation(`/orders/${order.id}`)}
            getRowId={(order) => order.id}
            emptyMessage="No orders found matching your criteria"
            rowClassName={(order) => {
              if (!order.scheduledDate) return "";
              const scheduledDate = new Date(order.scheduledDate);

              if (isToday(scheduledDate) && order.status !== "delivered" && order.status !== "cancelled") {
                return "bg-green-50 hover:bg-green-100 dark:bg-green-900/10";
              }

              if (
                isPast(scheduledDate) &&
                !isToday(scheduledDate) &&
                order.status !== "delivered" &&
                order.status !== "cancelled"
              ) {
                return "bg-red-50 hover:bg-red-100 dark:bg-red-900/10";
              }

              return "";
            }}
          />
        </>
      )}
    </div>
  );
}