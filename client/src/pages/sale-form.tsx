import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft, Loader2, Plus, Trash2, ShoppingCart, UserPlus } from "lucide-react";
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
import type { Customer, Product, Sale, SaleItem } from "@shared/schema";

interface ProductWithStock extends Product {
  currentStock: number;
}

interface SaleWithItems extends Sale {
  items: SaleItem[];
  customerName: string;
  customerType: string;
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

const saleItemSchema = z.object({
  productId: z.string().min(1, "Product is required"),
  saleQuantity: z.string().min(1, "Quantity is required"),
  salesMethodId: z.string().min(1, "Sales method is required"),
  unitPrice: z.string().min(1, "Unit price is required"),
});

const saleFormSchema = z.object({
  customerId: z.string().min(1, "Customer is required"),
  discount: z.string().optional(),
  notes: z.string().optional(),
  items: z.array(saleItemSchema).min(1, "At least one item is required"),
  recordPayment: z.boolean().optional(),
  paymentAmount: z.string().optional(),
  paymentMethod: z.enum(["cash", "mobile_money", "bank_transfer", "credit"]).optional(),
  paymentReference: z.string().optional(),
});

type SaleFormData = z.infer<typeof saleFormSchema>;

const quickCustomerSchema = z.object({
  name: z.string().min(1, "Customer name is required"),
  type: z.enum(["retail", "wholesale", "restaurant", "hotel"]),
  phone: z.string().min(1, "Phone number is required"),
  email: z.string().email().optional().or(z.literal("")),
  address: z.string().optional(),
});

type QuickCustomerForm = z.infer<typeof quickCustomerSchema>;

export default function SaleFormPage() {
  const [, setLocation] = useLocation();
  const params = useParams<{ id?: string }>();
  const saleId = params.id ? parseInt(params.id) : null;
  const isEditing = saleId !== null && !isNaN(saleId);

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

  const { data: existingSale, isLoading: isLoadingSale } = useQuery<SaleWithItems>({
    queryKey: ["/api/sales", saleId, "details"],
    enabled: isEditing,
  });

  const form = useForm<SaleFormData>({
    resolver: zodResolver(saleFormSchema),
    defaultValues: {
      customerId: "",
      discount: "0",
      notes: "",
      items: [{ productId: "", saleQuantity: "1", salesMethodId: "", unitPrice: "0" }],
      recordPayment: false,
      paymentAmount: "",
      paymentMethod: "cash",
      paymentReference: "",
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  });

  const fetchProductMethods = async (productId: number) => {
    if (productMethodsMap[productId]) {
      return productMethodsMap[productId];
    }

    const res = await fetch(`/api/products/${productId}/sales-methods`, {
      credentials: "include",
    });

    if (!res.ok) {
      return [];
    }

    const methods = await res.json();

    setProductMethodsMap((prev) => ({
      ...prev,
      [productId]: methods,
    }));

    return methods;
  };

  useEffect(() => {
    if (!isEditing || !existingSale || formInitialized) return;

    const initializeEditForm = async () => {
      const mappedItems = await Promise.all(
        existingSale.items.map(async (item: any) => {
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
          };
        })
      );

      form.reset({
        customerId: String(existingSale.customerId),
        discount: existingSale.discount || "0",
        notes: existingSale.notes || "",
        items: mappedItems.length > 0
          ? mappedItems
          : [{ productId: "", saleQuantity: "1", salesMethodId: "", unitPrice: "0" }],
        recordPayment: false,
        paymentAmount: "",
        paymentMethod: "cash",
        paymentReference: "",
      });

      setSelectedCustomerType(existingSale.customerType || "");
      setFormInitialized(true);
    };

    initializeEditForm();
  }, [isEditing, existingSale, formInitialized]);

  const watchItems = form.watch("items");
  const watchCustomerId = form.watch("customerId");
  const watchDiscount = form.watch("discount");
  const watchRecordPayment = form.watch("recordPayment");
  const watchPaymentAmount = form.watch("paymentAmount");

  const calculateSubtotal = () => {
    return watchItems.reduce((sum, item) => {
      const qty = parseFloat(item.saleQuantity) || 0;
      const price = parseFloat(item.unitPrice) || 0;
      return sum + qty * price;
    }, 0);
  };

  const calculateTotal = () => {
    const subtotal = calculateSubtotal();
    const discount = parseFloat(watchDiscount || "0") || 0;
    return Math.max(0, subtotal - discount);
  };

  const getPaymentAmountToSubmit = (data: SaleFormData) => {
    if (!data.recordPayment) return null;

    const total = calculateTotal();
    const rawAmount = String(data.paymentAmount ?? "").trim();

    // Empty means full payment. This matches the helper text and prevents D0.00 payments.
    if (!rawAmount) return total;

    const amount = Number(rawAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Payment amount must be greater than zero, or leave it empty for full payment.");
    }

    if (amount > total) {
      throw new Error(`Payment cannot be more than the sale total (${formatGMD(total)}).`);
    }

    return amount;
  };

  const paymentPreviewAmount = watchRecordPayment
    ? String(watchPaymentAmount ?? "").trim()
      ? Number(watchPaymentAmount) || 0
      : calculateTotal()
    : 0;

  useEffect(() => {
    if (!watchCustomerId) return;

    const customer = customers.find((c) => String(c.id) === watchCustomerId);
    if (!customer) return;

    setSelectedCustomerType(customer.type);

    const updatePricesForCustomerType = async () => {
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

    updatePricesForCustomerType();
  }, [watchCustomerId, customers]);

  const handleProductChange = async (index: number, productId: string) => {
    const product = products.find((p) => String(p.id) === productId);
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


  const createMutation = useMutation({
    mutationFn: async (data: SaleFormData) => {
      const payload: any = {
        customerId: parseInt(data.customerId),
        discount: data.discount || "0",
        notes: data.notes || "",
        items: data.items.map((item) => ({
          productId: parseInt(item.productId),
          saleQuantity: item.saleQuantity,
          salesMethodId: parseInt(item.salesMethodId),
        })),
      };

      const paymentAmount = getPaymentAmountToSubmit(data);
      if (paymentAmount !== null) {
        payload.payment = {
          amount: paymentAmount.toFixed(2),
          paymentMethod: data.paymentMethod || "cash",
          referenceNumber: data.paymentReference || undefined,
        };
      }

      const res = await apiRequest("POST", "/api/sales", payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sales"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/products"] });

      const message = form.getValues("recordPayment")
        ? "Sale created and payment recorded"
        : "Sale created successfully";

      toast({ title: message });
      setLocation("/sales");
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to create sale",
        description: error.message,
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (data: SaleFormData) => {
      const payload = {
        customerId: parseInt(data.customerId),
        discount: data.discount || "0",
        notes: data.notes || "",
        items: data.items.map((item) => ({
          productId: parseInt(item.productId),
          saleQuantity: item.saleQuantity,
          salesMethodId: parseInt(item.salesMethodId),
        })),
      };

      const res = await apiRequest("PUT", `/api/sales/${saleId}`, payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sales"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sales", saleId, "details"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/products"] });

      toast({ title: "Sale updated successfully" });
      setLocation("/sales");
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to update sale",
        description: error.message,
      });
    },
  });

  const onSubmit = (data: SaleFormData) => {
    try {
      if (isEditing) {
        updateMutation.mutate(data);
      } else {
        createMutation.mutate(data);
      }
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Check payment amount",
        description: error.message || "Invalid payment amount",
      });
    }
  };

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
      toast({ title: "Customer added successfully" });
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

  const isPending = createMutation.isPending || updateMutation.isPending;

  if (isEditing && isLoadingSale) {
    return (
      <div className="flex items-center justify-center py-16">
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
          onClick={() => setLocation("/sales")}
          data-testid="button-back"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {isEditing ? `Edit Sale ${existingSale?.invoiceNumber || ""}` : "New Sale"}
          </h1>
          <p className="text-muted-foreground">
            {isEditing ? "Modify invoice details" : "Create a new invoice"}
          </p>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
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
                            {parseFloat(customer.currentBalance) > 0 && (
                              <p className="text-destructive">
                                <span className="text-muted-foreground">Outstanding:</span>{" "}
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
                <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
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
                      <ShoppingCart className="mx-auto mb-2 h-12 w-12 opacity-50" />
                      <p>No items added yet</p>
                    </div>
                  ) : (
                    fields.map((field, index) => {
                      const selectedProductId = parseInt(
                        form.watch(`items.${index}.productId`) || "0"
                      );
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

                          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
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
                                          {method.methodName}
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
                                  <FormLabel>Price (GMD)</FormLabel>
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
                          </div>

                          <div className="text-right text-sm">
                            <span className="text-muted-foreground">Line Total: </span>
                            <span className="font-medium">
                              {formatGMD(
                                (parseFloat(watchItems[index]?.saleQuantity) || 0) *
                                  (parseFloat(watchItems[index]?.unitPrice) || 0)
                              )}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Notes</CardTitle>
                </CardHeader>
                <CardContent>
                  <FormField
                    control={form.control}
                    name="notes"
                    render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <Textarea
                            placeholder="Add any notes for this sale..."
                            className="resize-none"
                            data-testid="input-notes"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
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
                    <span className="text-muted-foreground">Subtotal</span>
                    <span>{formatGMD(calculateSubtotal())}</span>
                  </div>

                  <FormField
                    control={form.control}
                    name="discount"
                    render={({ field }) => (
                      <FormItem>
                        <div className="flex items-center justify-between">
                          <FormLabel className="text-sm text-muted-foreground">Discount</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              step="0.01"
                              className="w-32 text-right"
                              data-testid="input-discount"
                              {...field}
                            />
                          </FormControl>
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <Separator />

                  <div className="flex justify-between font-medium">
                    <span>Total</span>
                    <span className="text-lg">{formatGMD(calculateTotal())}</span>
                  </div>

                  {isEditing && existingSale && (
                    <>
                      <Separator />
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Paid</span>
                        <span>{formatGMD(existingSale.amountPaid)}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Balance</span>
                        <span
                          className={
                            parseFloat(existingSale.balance) > 0
                              ? "font-medium text-destructive"
                              : ""
                          }
                        >
                          {formatGMD(existingSale.balance)}
                        </span>
                      </div>
                    </>
                  )}

                  {!isEditing && (
                    <>
                      <Separator />

                      <FormField
                        control={form.control}
                        name="recordPayment"
                        render={({ field }) => (
                          <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3">
                            <div className="space-y-0.5">
                              <FormLabel className="text-sm font-medium">Record Payment</FormLabel>
                              <p className="text-xs text-muted-foreground">
                                Collect payment with this sale
                              </p>
                            </div>
                            <FormControl>
                              <input
                                type="checkbox"
                                checked={!!field.value}
                                onChange={(e) => field.onChange(e.target.checked)}
                                className="h-4 w-4"
                                data-testid="checkbox-record-payment"
                              />
                            </FormControl>
                          </FormItem>
                        )}
                      />

                      {watchRecordPayment && (
                        <div className="space-y-3 pt-2">
                          <FormField
                            control={form.control}
                            name="paymentAmount"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-sm">Payment Amount</FormLabel>
                                <FormControl>
                                  <Input
                                    type="number"
                                    step="0.01"
                                    placeholder={calculateTotal().toString()}
                                    data-testid="input-payment-amount"
                                    {...field}
                                  />
                                </FormControl>
                                <p className="text-xs text-muted-foreground">
                                  Leave empty for full payment ({formatGMD(calculateTotal())})
                                </p>
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="paymentMethod"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-sm">Payment Method</FormLabel>
                                <Select onValueChange={field.onChange} value={field.value}>
                                  <FormControl>
                                    <SelectTrigger data-testid="select-payment-method">
                                      <SelectValue placeholder="Select method" />
                                    </SelectTrigger>
                                  </FormControl>
                                  <SelectContent>
                                    <SelectItem value="cash">Cash</SelectItem>
                                    <SelectItem value="mobile_money">Mobile Money</SelectItem>
                                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                                    <SelectItem value="credit">Credit</SelectItem>
                                  </SelectContent>
                                </Select>
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="paymentReference"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-sm">Reference (Optional)</FormLabel>
                                <FormControl>
                                  <Input
                                    placeholder="Transaction ID or reference"
                                    data-testid="input-payment-reference"
                                    {...field}
                                  />
                                </FormControl>
                              </FormItem>
                            )}
                          />
                        </div>
                      )}
                    </>
                  )}

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={isPending}
                    data-testid="button-submit-sale"
                  >
                    {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {isEditing
                      ? "Update Invoice"
                      : watchRecordPayment
                        ? "Create & Record Payment"
                        : "Create Invoice"}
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
              Quickly add a new customer for this sale
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={quickCustomerForm.handleSubmit(onQuickCustomerSubmit)}
            className="space-y-4"
          >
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