import { useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";
import {
  ArrowLeft,
  Package,
  Calendar,
  MapPin,
  CheckCircle,
  XCircle,
  Printer,
  ShoppingCart,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { formatGMD } from "@/components/currency-display";
import { StatusBadge } from "@/components/status-badge";
import { EmptyState, PageLoading } from "@/components/ui-state";
import { format } from "date-fns";
import type { Order, OrderItem } from "@shared/schema";

type OrderItemWithMethod = Omit<OrderItem, "saleQuantity" | "salesMethodId" | "salesMethodName" | "salesMethodFactor"> & {
  salesMethodId?: number | null;
  salesMethodName?: string | null;
  salesMethodFactor?: string | null;
  saleQuantity?: string | null;
  productName?: string;
  productSku?: string;
};

interface OrderWithItems extends Order {
  items: OrderItemWithMethod[];
  customerName: string;
  customerType: string;
}

function formatMethodLabel(method?: string | null) {
  if (!method) return "Unit";
  return method.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export default function OrderDetailsPage() {
  const [, setLocation] = useLocation();
  const params = useParams<{ id: string }>();
  const orderId = parseInt(params.id);
  const { toast } = useToast();

  const { data: order, isLoading, error } = useQuery<OrderWithItems>({
    queryKey: ["/api/orders", orderId, "details"],
    queryFn: async () => {
      const response = await fetch(`/api/orders/${orderId}/details`, {
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error("Failed to fetch order details");
      }
      return response.json();
    },
  });

  const convertToSaleMutation = useMutation({
    mutationFn: async () => {
      if (!order) throw new Error("Order not found");

      const res = await apiRequest("POST", `/api/orders/${orderId}/convert-to-sale`, {});
      const payload = await res.json();
      return payload.sale || payload;
    },
    onSuccess: (sale) => {
      queryClient.invalidateQueries({ queryKey: ["/api/orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/orders", orderId, "details"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sales"] });

      toast({
        title: "Order converted to sale successfully",
        description: `Sale #${sale.invoiceNumber} has been created.`,
      });

      setLocation(`/sales/${sale.id}`);
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to convert order",
        description: error.message,
      });
    },
  });

  const printOrder = () => {
    window.open(`/api/orders/${orderId}/print`, "_blank", "noopener,noreferrer");
  };

  const enrichedItems = useMemo(() => {
    if (!order?.items) return [];

    return order.items.map((item) => {
      const saleQty = parseFloat(item.saleQuantity || item.quantity || "0") || 0;
      const stockQty = parseFloat(item.quantity || "0") || 0;
      const methodLabel = formatMethodLabel(item.salesMethodName);

      return {
        ...item,
        saleQty,
        stockQty,
        methodLabel,
      };
    });
  }, [order]);

  if (isLoading) {
    return <PageLoading message="Loading order details..." />;
  }

  if (error || !order) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/orders")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Order Not Found</h1>
            <p className="text-muted-foreground">
              The order you're looking for doesn't exist or was deleted.
            </p>
          </div>
        </div>

        <EmptyState
          title="Could not load order details"
          description="This order may have been deleted, moved to another branch, or your account may not have access to it."
          icon={<Package className="h-7 w-7" />}
          action={<Button onClick={() => setLocation("/orders")}>Back to Orders</Button>}
        />
      </div>
    );
  }

  const canConvertToSale = !order.saleId && ["confirmed", "processing", "pending"].includes(order.status);
  const scheduledDate = order.scheduledDate ? new Date(order.scheduledDate) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/orders")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="break-words text-2xl font-semibold tracking-tight">
              Order {order.orderNumber}
            </h1>
            <div className="mt-1 flex items-center gap-2">
              <StatusBadge status={order.status} />
              <span className="text-sm text-muted-foreground">
                Created {format(new Date(order.createdAt), "MMM d, yyyy")}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={printOrder}>
            <Printer className="mr-2 h-4 w-4" />
            Print
          </Button>

          <Button variant="outline" onClick={() => setLocation(`/orders/${order.id}/edit`)}>
            Edit Order
          </Button>

          {canConvertToSale && (
            <Button
              onClick={() => convertToSaleMutation.mutate()}
              disabled={convertToSaleMutation.isPending}
              className="bg-green-600 hover:bg-green-700"
            >
              {convertToSaleMutation.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle className="mr-2 h-4 w-4" />
              )}
              Convert to Sale
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Order Summary</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {enrichedItems.map((item, index) => (
                  <div
                    key={item.id || index}
                    className="flex items-center justify-between rounded-lg border p-4"
                  >
                    <div className="flex-1">
                      <p className="font-medium">
                        {item.productName || `Product #${item.productId}`}
                      </p>

                      {item.productSku && (
                        <p className="mt-1 text-xs text-muted-foreground">{item.productSku}</p>
                      )}

                      <div className="mt-2 flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                        <span>Sold: {item.saleQty} {item.methodLabel}</span>
                        <span>Price: {formatGMD(item.unitPrice)}</span>
                        {item.batchId && <span>Batch: {item.batchId}</span>}
                      </div>

                      {item.saleQty !== item.stockQty && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Stock deduction: {item.stockQty}
                        </p>
                      )}
                    </div>

                    <div className="text-right">
                      <p className="font-medium">{formatGMD(item.totalPrice)}</p>
                    </div>
                  </div>
                ))}
              </div>

              <Separator className="my-4" />

              <div className="flex justify-between items-center">
                <span className="text-lg font-medium">Total</span>
                <span className="text-2xl font-bold">{formatGMD(order.totalAmount)}</span>
              </div>
            </CardContent>
          </Card>

          {order.deliveryNotes && (
            <Card>
              <CardHeader>
                <CardTitle>Delivery Notes</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-muted-foreground">{order.deliveryNotes}</p>
              </CardContent>
            </Card>
          )}

          {order.notes && (
            <Card>
              <CardHeader>
                <CardTitle>Order Notes</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-muted-foreground">{order.notes}</p>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Customer Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="text-lg font-medium">{order.customerName}</p>
                <Badge variant="outline" className="mt-1 capitalize">
                  {order.customerType}
                </Badge>
              </div>

              {order.deliveryAddress && (
                <div className="flex items-start gap-2 text-sm">
                  <MapPin className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
                  <span className="break-words">{order.deliveryAddress}</span>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Order Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Order Number</span>
                <span className="font-medium">{order.orderNumber}</span>
              </div>

              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Status</span>
                <StatusBadge status={order.status} />
              </div>

              {scheduledDate && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Scheduled Date</span>
                  <div className="flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    {format(scheduledDate, "MMM d, yyyy")}
                  </div>
                </div>
              )}

              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Created</span>
                <span>{format(new Date(order.createdAt), "MMM d, yyyy")}</span>
              </div>

              {order.saleId && (
                <div className="pt-2 border-t">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Converted to Sale</span>
                    <span className="font-medium text-green-600">Yes</span>
                  </div>
                  <Button
                    variant="link"
                    className="mt-1 h-auto p-0 text-sm"
                    onClick={() => setLocation(`/sales/${order.saleId}`)}
                  >
                    View Sale Details
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Actions</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={() => setLocation(`/orders/${order.id}/edit`)}
              >
                <ShoppingCart className="mr-2 h-4 w-4" />
                Edit Order
              </Button>

              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={printOrder}
              >
                <Printer className="mr-2 h-4 w-4" />
                Print Order
              </Button>

              {canConvertToSale && (
                <Button
                  className="w-full justify-start bg-green-600 hover:bg-green-700"
                  onClick={() => convertToSaleMutation.mutate()}
                  disabled={convertToSaleMutation.isPending}
                >
                  {convertToSaleMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle className="mr-2 h-4 w-4" />
                  )}
                  Convert to Sale
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}