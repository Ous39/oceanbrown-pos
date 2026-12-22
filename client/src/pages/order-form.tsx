import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowLeft,
  Loader2,
  Plus,
  Trash2,
  Package,
  UserPlus,
  CalendarDays,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { formatGMD } from "@/components/currency-display";
import type { Customer, Product, Order, OrderItem } from "@shared/schema";

interface ProductWithStock extends Product {
  currentStock: number;
}

interface ProductSalesMethod {
  id: number;
  productId: number;
  methodName: string;
  factor: string;
  retailPrice: string;
  wholesalePrice: string;
  isDefault: boolean;
  isActive: boolean;
}

interface OrderWithItems extends Order {
  items: Array<
    OrderItem & {
      salesMethodId?: number | null;
      salesMethodName?: string | null;
      saleQuantity?: string | null;
    }
  >;
  customerName: string;
  customerType: string;
}

const orderItemSchema = z.object({
  productId: z.string().min(1, "Product is required"),
  saleQuantity: z.string().min(1, "Quantity is required"),
  salesMethodId: z.string().min(1, "Sales method is required"),
  unitPrice: z.string().min(1, "Unit price is required"),
  batchId: z.string().optional(),
});

const orderFormSchema = z.object({
  customerId: z.string().min(1, "Customer is required"),
  status: z.enum(["pending", "confirmed", "processing", "delivered", "cancelled", "completed"]).optional(),
  scheduledDate: z.string().optional(),
  deliveryAddress: z.string().optional(),
  deliveryNotes: z.string().optional(),
  notes: z.string().optional(),
  items: z.array(orderItemSchema).min(1, "At least one item is required"),
});

type OrderFormData = z.infer<typeof orderFormSchema>;

const quickCustomerSchema = z.object({
  name: z.string().min(1, "Customer name is required"),
  type: z.enum(["retail", "wholesale", "restaurant", "hotel"]),
  phone: z.string().min(1, "Phone number is required"),
  email: z.string().email().optional().or(z.literal("")),
  address: z.string().optional(),
});

type QuickCustomerForm = z.infer<typeof quickCustomerSchema>;

function formatMethodLabel(method?: string) {
  if (!method) return "Unit";
  return method.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export default function OrderFormPage() {
  const [, setLocation] = useLocation();
  const params = useParams<{ id?: string }>();
  const orderId = params.id ? parseInt(params.id) : null;
  const isEditing = orderId !== null && !isNaN(orderId);

  const { toast } = useToast();
  const [selectedCustomerType, setSelectedCustomerType] = useState<string>("");
  const [isQuickCustomerOpen, setIsQuickCustomerOpen] = useState(false);
  const [formInitialized, setFormInitialized] = useState(false);
  const [productMethodsMap, setProductMethodsMap] = useState<Record<number, ProductSalesMethod[]>>({});

  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: ["/api/customers"],
  });

  const { data: products = [] } = useQuery<ProductWithStock[]>({
    queryKey: ["/api/products"],
  });

  const { data: existingOrder, isLoading: isLoadingOrder } = useQuery<OrderWithItems>({
    queryKey: ["/api/orders", orderId, "details"],
    enabled: isEditing,
    queryFn: async () => {
      if (!orderId) throw new Error("No order ID");
      const response = await fetch(`/api/orders/${orderId}/details`, {
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error("Failed to fetch order details");
      }
      return response.json();
    },
  });

  const form = useForm<OrderFormData>({
    resolver: zodResolver(orderFormSchema),
    defaultValues: {
      customerId: "",
      status: "pending",
      scheduledDate: "",
      deliveryAddress: "",
      deliveryNotes: "",
      notes: "",
      items: [{ productId: "", saleQuantity: "1", salesMethodId: "", unitPrice: "0", batchId: "" }],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  });

  const fetchProductMethods = async (productId: number) => {
    if (productMethodsMap[productId]) return productMethodsMap[productId];

    const res = await fetch(`/api/products/${productId}/sales-methods`, {
      credentials: "include",
    });

    if (!res.ok) return [];

    const methods = await res.json();
    setProductMethodsMap((prev) => ({ ...prev, [productId]: methods }));
    return methods;
  };

  useEffect(() => {
    if (isEditing && existingOrder && !formInitialized) {
      const initialize = async () => {
        const scheduledDate = existingOrder.scheduledDate
          ? new Date(existingOrder.scheduledDate).toISOString().split("T")[0]
          : "";

        const mappedItems = await Promise.all(
          existingOrder.items.map(async (item) => {
            const productId = Number(item.productId);
            let salesMethodId = item.salesMethodId ? String(item.salesMethodId) : "";

            if (!salesMethodId && productId) {
              const methods = await fetchProductMethods(productId);
              const matchedMethod =
                methods.find((m) => m.methodName === item.salesMethodName) ||
                methods.find((m) => m.isDefault) ||
                methods[0];

              salesMethodId = matchedMethod ? String(matchedMethod.id) : "";
            }

            return {
              productId: String(item.productId),
              saleQuantity: item.saleQuantity || item.quantity || "1",
              salesMethodId,
              unitPrice: item.unitPrice || "0",
              batchId: item.batchId?.toString() || "",
            };
          })
        );

        form.reset({
          customerId: existingOrder.customerId.toString(),
          status: existingOrder.status,
          scheduledDate,
          deliveryAddress: existingOrder.deliveryAddress || "",
          deliveryNotes: existingOrder.deliveryNotes || "",
          notes: existingOrder.notes || "",
          items: mappedItems.length
            ? mappedItems
            : [{ productId: "", saleQuantity: "1", salesMethodId: "", unitPrice: "0", batchId: "" }],
        });

        const customer = customers.find((c) => c.id === existingOrder.customerId);
        if (customer) {
          setSelectedCustomerType(customer.type);
        }

        setFormInitialized(true);
      };

      initialize();
    }
  }, [isEditing, existingOrder, customers, form, formInitialized]);

  const watchItems = form.watch("items");
  const watchCustomerId = form.watch("customerId");
  const watchScheduledDate = form.watch("scheduledDate");
  const watchStatus = form.watch("status");

  useEffect(() => {
    if (!watchCustomerId) return;

    const customer = customers.find((c) => c.id.toString() === watchCustomerId);
    if (!customer) return;

    setSelectedCustomerType(customer.type);

    const refreshPrices = async () => {
      const currentItems = form.getValues("items");

      const updatedItems = await Promise.all(
        currentItems.map(async (item) => {
          if (!item.productId) return item;

          const productId = parseInt(item.productId);
          const methods = await fetchProductMethods(productId);
          if (!methods.length) return item;

          const selectedMethod =
            methods.find((m) => String(m.id) === item.salesMethodId) ||
            methods.find((m) => m.isDefault) ||
            methods[0];

          if (!selectedMethod) return item;

          const price = ["wholesale", "restaurant", "hotel"].includes(customer.type)
            ? selectedMethod.wholesalePrice
            : selectedMethod.retailPrice;

          return {
            ...item,
            salesMethodId: String(selectedMethod.id),
            unitPrice: String(price || "0"),
          };
        })
      );

      form.setValue("items", updatedItems, {
        shouldValidate: true,
        shouldDirty: true,
      });
    };

    refreshPrices();
  }, [watchCustomerId, customers, form]);

  const handleProductChange = async (index: number, productId: string) => {
    const product = products.find((p) => p.id.toString() === productId);
    if (!product) return;

    const methods = await fetchProductMethods(product.id);
    const defaultMethod = methods.find((m) => m.isDefault) || methods[0];

    form.setValue(`items.${index}.productId`, productId);

    if (!defaultMethod) {
      form.setValue(`items.${index}.salesMethodId`, "");
      form.setValue(`items.${index}.unitPrice`, "0", {
        shouldValidate: true,
        shouldDirty: true,
      });
      return;
    }

    const price = ["wholesale", "restaurant", "hotel"].includes(selectedCustomerType)
      ? defaultMethod.wholesalePrice
      : defaultMethod.retailPrice;

    form.setValue(`items.${index}.salesMethodId`, String(defaultMethod.id));
    form.setValue(`items.${index}.unitPrice`, String(price || "0"), {
      shouldValidate: true,
      shouldDirty: true,
    });
  };

  const handleSalesMethodChange = (index: number, salesMethodId: string) => {
    const productId = parseInt(form.getValues(`items.${index}.productId`) || "0");
    const methods = productMethodsMap[productId] || [];
    const method = methods.find((m) => String(m.id) === salesMethodId);

    if (!method) return;

    const price = ["wholesale", "restaurant", "hotel"].includes(selectedCustomerType)
      ? method.wholesalePrice
      : method.retailPrice;

    form.setValue(`items.${index}.salesMethodId`, salesMethodId);
    form.setValue(`items.${index}.unitPrice`, String(price || "0"), {
      shouldValidate: true,
      shouldDirty: true,
    });
  };

  const calculateTotal = () => {
    return watchItems.reduce((sum, item) => {
      const qty = parseFloat(item.saleQuantity) || 0;
      const price = parseFloat(item.unitPrice) || 0;
      return sum + qty * price;
    }, 0);
  };

  const enrichedItems = useMemo(() => {
    return watchItems.map((item) => {
      const productId = parseInt(item.productId || "0");
      const methods = productMethodsMap[productId] || [];
      const method = methods.find((m) => String(m.id) === item.salesMethodId);

      return {
        ...item,
        methodLabel: method ? formatMethodLabel(method.methodName) : "",
      };
    });
  }, [watchItems, productMethodsMap]);

  const createMutation = useMutation({
    mutationFn: async (data: OrderFormData) => {
      const customer = customers.find((c) => c.id.toString() === data.customerId);
      if (!customer) {
        throw new Error("Selected customer not found");
      }

      const payload = {
        customerId: parseInt(data.customerId),
        status: data.status || "pending",
        scheduledDate: data.scheduledDate || null,
        deliveryAddress: data.deliveryAddress || "",
        deliveryNotes: data.deliveryNotes || "",
        notes: data.notes || "",
        items: data.items.map((item) => ({
          productId: parseInt(item.productId),
          saleQuantity: item.saleQuantity,
          salesMethodId: parseInt(item.salesMethodId),
          unitPrice: item.unitPrice,
          batchId: item.batchId ? parseInt(item.batchId) : null,
        })),
      };

      const res = await apiRequest("POST", "/api/orders", payload);
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({ message: "Unknown error" }));
        throw new Error(errorData.message || `Failed to create order: ${res.status}`);
      }

      return res.json();
    },
    onSuccess: (order: Order) => {
      queryClient.invalidateQueries({ queryKey: ["/api/orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });

      toast({
        title: "Order created successfully",
        description: `Order #${order.orderNumber} has been created.`,
      });

      setLocation("/orders");
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to create order",
        description: error.message || "Please check all fields and try again.",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (data: OrderFormData) => {
      const payload = {
        customerId: parseInt(data.customerId),
        status: data.status || "pending",
        scheduledDate: data.scheduledDate || null,
        deliveryAddress: data.deliveryAddress || "",
        deliveryNotes: data.deliveryNotes || "",
        notes: data.notes || "",
        items: data.items.map((item) => ({
          productId: parseInt(item.productId),
          saleQuantity: item.saleQuantity,
          salesMethodId: parseInt(item.salesMethodId),
          unitPrice: item.unitPrice,
          batchId: item.batchId ? parseInt(item.batchId) : null,
        })),
      };

      const res = await apiRequest("PUT", `/api/orders/${orderId}`, payload);
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({ message: "Unknown error" }));
        throw new Error(errorData.message || `Failed to update order: ${res.status}`);
      }

      return res.json();
    },
    onSuccess: (order: Order) => {
      queryClient.invalidateQueries({ queryKey: ["/api/orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/orders", orderId, "details"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });

      toast({
        title: "Order updated successfully",
        description: `Order #${order.orderNumber} has been updated.`,
      });

      setLocation("/orders");
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to update order",
        description: error.message || "Please check all fields and try again.",
      });
    },
  });

  const quickCustomerForm = useForm<QuickCustomerForm>({
    resolver: zodResolver(quickCustomerSchema),
    defaultValues: {
      name: "",
      type: "retail",
      phone: "",
      email: "",
      address: "",
    },
  });

  const createCustomerMutation = useMutation({
    mutationFn: async (data: QuickCustomerForm) => {
      const res = await apiRequest("POST", "/api/customers", {
        ...data,
        email: data.email || null,
        address: data.address || null,
      });
      return res.json();
    },
    onSuccess: (newCustomer: Customer) => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers"] });
      form.setValue("customerId", newCustomer.id.toString());
      setSelectedCustomerType(newCustomer.type);
      setIsQuickCustomerOpen(false);
      quickCustomerForm.reset();
      toast({
        title: "Customer added successfully",
        description: `${newCustomer.name} has been added to your customers.`,
      });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to add customer",
        description: error.message,
      });
    },
  });

  const onQuickCustomerSubmit = (data: QuickCustomerForm) => {
    createCustomerMutation.mutate(data);
  };

  const onSubmit = (data: OrderFormData) => {
    const validationErrors: string[] = [];

    data.items.forEach((item, index) => {
      const quantity = parseFloat(item.saleQuantity);
      const unitPrice = parseFloat(item.unitPrice);

      if (isNaN(quantity) || quantity <= 0) {
        validationErrors.push(`Item ${index + 1}: Quantity must be greater than 0`);
      }

      if (!item.salesMethodId) {
        validationErrors.push(`Item ${index + 1}: Sales method is required`);
      }

      if (isNaN(unitPrice) || unitPrice < 0) {
        validationErrors.push(`Item ${index + 1}: Unit price must be a valid number`);
      }
    });

    if (validationErrors.length > 0) {
      toast({
        variant: "destructive",
        title: "Validation Error",
        description: validationErrors.join(", "),
      });
      return;
    }

    if (isEditing) {
      updateMutation.mutate(data);
    } else {
      createMutation.mutate(data);
    }
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

  if (isEditing && isLoadingOrder) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setLocation("/orders")}
          data-testid="button-back"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {isEditing ? `Edit Order ${existingOrder?.orderNumber || ""}` : "New Order"}
          </h1>
          <p className="text-muted-foreground">
            {isEditing ? "Modify order details" : "Create a new customer order"}
          </p>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-2">
                  <CardTitle className="text-lg">Customer</CardTitle>
                  {!isEditing && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setIsQuickCustomerOpen(true)}
                      data-testid="button-add-new-customer"
                    >
                      <UserPlus className="mr-1 h-4 w-4" />
                      Add New
                    </Button>
                  )}
                </CardHeader>
                <CardContent>
                  <FormField
                    control={form.control}
                    name="customerId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Select Customer</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger data-testid="select-customer">
                              <SelectValue placeholder="Choose a customer" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {customers.map((customer) => (
                              <SelectItem key={customer.id} value={customer.id.toString()}>
                                {customer.name} ({customer.type})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {watchCustomerId && (
                    <div className="mt-3 rounded-lg bg-muted/50 p-3 text-sm">
                      {(() => {
                        const customer = customers.find((c) => c.id.toString() === watchCustomerId);
                        if (!customer) return null;
                        return (
                          <div className="space-y-1">
                            <p>
                              <span className="text-muted-foreground">Type:</span>{" "}
                              <span className="capitalize">{customer.type}</span>
                            </p>
                            {customer.phone && (
                              <p>
                                <span className="text-muted-foreground">Phone:</span> {customer.phone}
                              </p>
                            )}
                            {customer.address && (
                              <p>
                                <span className="text-muted-foreground">Address:</span> {customer.address}
                              </p>
                            )}
                            {parseFloat(customer.currentBalance) > 0 && (
                              <p className="text-destructive">
                                <span className="text-muted-foreground">Outstanding Balance:</span>{" "}
                                GMD {parseFloat(customer.currentBalance).toFixed(2)}
                              </p>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Order Details</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="status"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Status</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger data-testid="select-status">
                                <SelectValue placeholder="Select status" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="pending">Pending</SelectItem>
                              <SelectItem value="confirmed">Confirmed</SelectItem>
                              <SelectItem value="processing">Processing</SelectItem>
                              <SelectItem value="delivered">Delivered</SelectItem>
                              <SelectItem value="cancelled">Cancelled</SelectItem>
                              <SelectItem value="completed">Completed</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="scheduledDate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Scheduled Date</FormLabel>
                          <div className="relative">
                            <CalendarDays className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                              type="date"
                              className="pl-9"
                              data-testid="input-scheduled-date"
                              {...field}
                            />
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name="deliveryAddress"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Delivery Address (Optional)</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Enter delivery address"
                            data-testid="input-delivery-address"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="deliveryNotes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Delivery Notes (Optional)</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Any special delivery instructions..."
                            className="resize-none"
                            data-testid="input-delivery-notes"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="notes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Order Notes (Optional)</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Additional notes about this order..."
                            className="resize-none"
                            data-testid="input-order-notes"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-2">
                  <CardTitle className="text-lg">Items</CardTitle>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      append({
                        productId: "",
                        saleQuantity: "1",
                        salesMethodId: "",
                        unitPrice: "0",
                        batchId: "",
                      })
                    }
                    data-testid="button-add-item"
                  >
                    <Plus className="mr-1 h-4 w-4" />
                    Add Item
                  </Button>
                </CardHeader>

                <CardContent className="space-y-4">
                  {fields.length === 0 ? (
                    <div className="py-8 text-center text-muted-foreground">
                      <Package className="mx-auto mb-2 h-12 w-12 opacity-50" />
                      <p>No items added yet</p>
                    </div>
                  ) : (
                    fields.map((field, index) => {
                      const selectedProductId = parseInt(form.watch(`items.${index}.productId`) || "0");
                      const methods = productMethodsMap[selectedProductId] || [];

                      return (
                        <div key={field.id} className="space-y-4 rounded-lg border p-4">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-medium">Item {index + 1}</span>
                            {fields.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => remove(index)}
                                className="text-destructive hover:text-destructive"
                                data-testid={`button-remove-item-${index}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>

                          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
                            <FormField
                              control={form.control}
                              name={`items.${index}.productId`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Product</FormLabel>
                                  <Select
                                    onValueChange={async (value) => {
                                      field.onChange(value);
                                      await handleProductChange(index, value);
                                    }}
                                    value={field.value}
                                  >
                                    <FormControl>
                                      <SelectTrigger data-testid={`select-product-${index}`}>
                                        <SelectValue placeholder="Select product" />
                                      </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                      {products.map((product) => (
                                        <SelectItem key={product.id} value={product.id.toString()}>
                                          {product.name} ({product.currentStock} {product.unit})
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={form.control}
                              name={`items.${index}.salesMethodId`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Sales Method</FormLabel>
                                  <Select
                                    onValueChange={(value) => {
                                      field.onChange(value);
                                      handleSalesMethodChange(index, value);
                                    }}
                                    value={field.value}
                                  >
                                    <FormControl>
                                      <SelectTrigger data-testid={`select-sales-method-${index}`}>
                                        <SelectValue placeholder="Select method" />
                                      </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                      {methods.map((method) => (
                                        <SelectItem key={method.id} value={method.id.toString()}>
                                          {formatMethodLabel(method.methodName)}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={form.control}
                              name={`items.${index}.saleQuantity`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Quantity</FormLabel>
                                  <FormControl>
                                    <Input
                                      type="number"
                                      step="0.01"
                                      placeholder="0"
                                      data-testid={`input-sale-quantity-${index}`}
                                      {...field}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={form.control}
                              name={`items.${index}.unitPrice`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Unit Price (GMD)</FormLabel>
                                  <FormControl>
                                    <Input
                                      type="number"
                                      step="0.01"
                                      data-testid={`input-price-${index}`}
                                      {...field}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={form.control}
                              name={`items.${index}.batchId`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Batch ID (Optional)</FormLabel>
                                  <FormControl>
                                    <Input
                                      type="number"
                                      placeholder="Batch ID"
                                      data-testid={`input-batch-${index}`}
                                      {...field}
                                      value={field.value || ""}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </div>

                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">
                              {enrichedItems[index]?.methodLabel
                                ? `Method: ${enrichedItems[index]?.methodLabel}`
                                : "No sales method selected"}
                            </span>
                            <div>
                              <span className="text-muted-foreground">Line Total: </span>
                              <span className="font-medium">
                                {formatGMD(
                                  (parseFloat(watchItems[index]?.saleQuantity) || 0) *
                                    (parseFloat(watchItems[index]?.unitPrice) || 0)
                                )}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="space-y-6">
              <Card className="sticky top-4">
                <CardHeader>
                  <CardTitle className="text-lg">Summary</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Items</span>
                    <span>{fields.length}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Status</span>
                    <span className="font-medium capitalize">{watchStatus || "pending"}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Scheduled</span>
                    <span>
                      {watchScheduledDate ? new Date(watchScheduledDate).toLocaleDateString() : "Not scheduled"}
                    </span>
                  </div>

                  <Separator />

                  <div className="flex justify-between font-medium">
                    <span>Total Amount</span>
                    <span className="text-lg">{formatGMD(calculateTotal())}</span>
                  </div>

                  {isEditing && existingOrder && (
                    <>
                      <Separator />
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Created</span>
                        <span>{new Date(existingOrder.createdAt).toLocaleDateString()}</span>
                      </div>
                      {existingOrder.saleId && (
                        <div className="rounded bg-green-50 p-2 text-sm dark:bg-green-900/20">
                          <div className="mb-1 flex items-center justify-between">
                            <span className="text-muted-foreground">Converted to Sale:</span>
                            <span className="font-medium text-green-600 dark:text-green-400">Yes</span>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            className="h-auto p-0 text-xs text-green-600 underline dark:text-green-400"
                            onClick={() => setLocation(`/sales/${existingOrder.saleId}`)}
                          >
                            View Sale
                          </Button>
                        </div>
                      )}
                    </>
                  )}

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={isPending}
                    data-testid="button-submit-order"
                  >
                    {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {isEditing ? "Update Order" : "Create Order"}
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        </form>
      </Form>

      <Dialog open={isQuickCustomerOpen} onOpenChange={setIsQuickCustomerOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add New Customer</DialogTitle>
            <DialogDescription>
              Quickly add a new customer for this order
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={quickCustomerForm.handleSubmit(onQuickCustomerSubmit)} className="space-y-4">
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium">Customer Name *</label>
                <Input
                  {...quickCustomerForm.register("name")}
                  placeholder="Enter customer name"
                  data-testid="input-quick-customer-name"
                />
                {quickCustomerForm.formState.errors.name && (
                  <p className="mt-1 text-sm text-destructive">
                    {quickCustomerForm.formState.errors.name.message}
                  </p>
                )}
              </div>

              <div>
                <label className="text-sm font-medium">Customer Type *</label>
                <Select
                  onValueChange={(value) => quickCustomerForm.setValue("type", value as any)}
                  defaultValue="retail"
                >
                  <SelectTrigger data-testid="select-quick-customer-type">
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="retail">Retail</SelectItem>
                    <SelectItem value="wholesale">Wholesale</SelectItem>
                    <SelectItem value="restaurant">Restaurant</SelectItem>
                    <SelectItem value="hotel">Hotel</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="text-sm font-medium">Phone Number *</label>
                <Input
                  {...quickCustomerForm.register("phone")}
                  placeholder="Enter phone number"
                  data-testid="input-quick-customer-phone"
                />
                {quickCustomerForm.formState.errors.phone && (
                  <p className="mt-1 text-sm text-destructive">
                    {quickCustomerForm.formState.errors.phone.message}
                  </p>
                )}
              </div>

              <div>
                <label className="text-sm font-medium">Email (optional)</label>
                <Input
                  {...quickCustomerForm.register("email")}
                  type="email"
                  placeholder="customer@email.com"
                  data-testid="input-quick-customer-email"
                />
              </div>

              <div>
                <label className="text-sm font-medium">Address (optional)</label>
                <Input
                  {...quickCustomerForm.register("address")}
                  placeholder="Enter address"
                  data-testid="input-quick-customer-address"
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsQuickCustomerOpen(false)}
                data-testid="button-cancel-quick-customer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createCustomerMutation.isPending}
                data-testid="button-save-quick-customer"
              >
                {createCustomerMutation.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Add Customer
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
