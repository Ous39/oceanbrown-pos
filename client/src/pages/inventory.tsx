import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Plus,
  Search,
  Warehouse,
  Package,
  AlertTriangle,
  RefreshCw,
  Copy,
  Sparkles,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormDescription,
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
import { Textarea } from "@/components/ui/textarea";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { PageHeader } from "@/components/page-header";
import { BackDeskModuleTools } from "@/components/backdesk-module-tools";
import { DataTable } from "@/components/data-table";
import { formatGMD } from "@/components/currency-display";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { format, differenceInDays } from "date-fns";
import type { InventoryBatch, Product, Supplier } from "@shared/schema";
import { buildUnitSummary, formatStockWithConversions } from "@shared/unit-config";

interface BatchWithProduct extends InventoryBatch {
  productName: string;
  productSku: string;
  unit: string;
  subUnitName?: string | null;
  subUnitsPerUnit?: string | null;
  weightUnit?: string | null;
  weightPerUnit?: string | null;
}

interface ProductWithStock extends Product {
  currentStock: number;
}

const batchFormSchema = z.object({
  productId: z.string().min(1, "Product is required"),
  supplierId: z.string().optional(),
  batchNumber: z.string().optional(),
  quantity: z.string().min(1, "Quantity is required"),
  costPrice: z.string().min(1, "Cost price is required"),
  totalCost: z.string().min(1, "Total cost is required"),
  amountPaid: z.string().min(1, "Amount paid is required"),
  expiryDate: z.string().optional(),
  notes: z.string().optional(),
});

type BatchFormData = z.infer<typeof batchFormSchema>;

function generateFrontendBatchPreview(
  productId: string,
  productSku?: string,
): string {
  const now = new Date();

  const pad = (n: number) => String(n).padStart(2, "0");

  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

  const productRef = productSku
    ? productSku.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 6)
    : `P${String(productId).padStart(4, "0")}`;

  // Preview only. Final unique sequence should come from backend.
  const sequence = "001";

  return `JFB-${productRef}-${date}-${time}-...`;
}

const defaultFormValues: BatchFormData = {
  productId: "",
  supplierId: "",
  batchNumber: "",
  quantity: "",
  costPrice: "",
  totalCost: "",
  amountPaid: "0",
  expiryDate: "",
  notes: "",
};

export default function InventoryPage() {
  const [search, setSearch] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const { toast } = useToast();

  const { data: batches = [], isLoading } = useQuery<BatchWithProduct[]>({
    queryKey: ["/api/inventory/batches"],
  });

  const { data: products = [] } = useQuery<ProductWithStock[]>({
    queryKey: ["/api/products"],
  });

  const { data: suppliers = [] } = useQuery<Supplier[]>({
    queryKey: ["/api/suppliers"],
  });

  const form = useForm<BatchFormData>({
    resolver: zodResolver(batchFormSchema),
    defaultValues: defaultFormValues,
  });

  const selectedProductId = form.watch("productId");
  const selectedProduct = products.find(
    (p) => p.id.toString() === selectedProductId,
  );
  const selectedProductSummary = selectedProduct
    ? buildUnitSummary(selectedProduct)
    : [];

  const watchedQuantity = form.watch("quantity");
  const watchedCostPrice = form.watch("costPrice");
  const watchedTotalCost = form.watch("totalCost");
  const watchedAmountPaid = form.watch("amountPaid");

  useEffect(() => {
    if (!selectedProductId) {
      form.setValue("batchNumber", "");
      return;
    }

    const preview = generateFrontendBatchPreview(
      selectedProductId,
      selectedProduct?.sku,
    );

    form.setValue("batchNumber", preview);
  }, [selectedProductId, selectedProduct?.sku, form]);

  useEffect(() => {
    const qty = parseFloat(watchedQuantity || "0") || 0;
    const cost = parseFloat(watchedCostPrice || "0") || 0;
    const calculatedTotal = qty * cost;

    if (qty > 0 && cost >= 0) {
      form.setValue("totalCost", calculatedTotal.toFixed(2), {
        shouldValidate: true,
      });
    } else {
      form.setValue("totalCost", "", {
        shouldValidate: true,
      });
    }
  }, [watchedQuantity, watchedCostPrice, form]);

  const totalCostValue = parseFloat(watchedTotalCost || "0") || 0;
  const amountPaidValue = parseFloat(watchedAmountPaid || "0") || 0;
  const remainingBalance = Math.max(0, totalCostValue - amountPaidValue);

  const paymentStatus =
    remainingBalance <= 0
      ? "paid"
      : amountPaidValue > 0
        ? "partial"
        : "credit";

  const createMutation = useMutation({
    mutationFn: async (data: BatchFormData) => {
      const selectedProd = products.find(
        (p) => p.id.toString() === data.productId,
      );

      const previewBatchNumber =
        data.batchNumber ||
        generateFrontendBatchPreview(data.productId, selectedProd?.sku);

      const totalCost = parseFloat(data.totalCost || "0") || 0;
      const amountPaid = parseFloat(data.amountPaid || "0") || 0;
      const remainingBalance = Math.max(0, totalCost - amountPaid);

      const paymentStatus =
        remainingBalance <= 0
          ? "paid"
          : amountPaid > 0
            ? "partial"
            : "credit";

      const res = await apiRequest("POST", "/api/inventory/batches", {
        productId: parseInt(data.productId, 10),
        supplierId: data.supplierId ? parseInt(data.supplierId, 10) : null,
        batchNumber: previewBatchNumber,
        quantity: data.quantity,
        remainingQuantity: data.quantity,
        costPrice: data.costPrice,
        totalCost: data.totalCost,
        amountPaid: data.amountPaid,
        remainingBalance: remainingBalance.toFixed(2),
        paymentStatus,
        expiryDate: data.expiryDate || undefined,
        notes: data.notes || undefined,
      });

      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/inventory/batches"] });
      queryClient.invalidateQueries({ queryKey: ["/api/products"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });

      toast({
        title: "Inventory batch added successfully",
        description: `Batch ${data.batchNumber} created and stock updated`,
      });

      setIsDialogOpen(false);
      form.reset(defaultFormValues);
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to add batch",
        description: error?.message || "Something went wrong",
      });
    },
  });

  const handleRegenerateBatchNumber = () => {
    if (!selectedProductId) return;

    const preview = generateFrontendBatchPreview(
      selectedProductId,
      selectedProduct?.sku,
    );

    form.setValue("batchNumber", preview);

    toast({
      title: "Batch preview refreshed",
      description: "Final batch number will be generated by the server",
    });
  };

  const handleCopyBatchNumber = async () => {
    const batchNumber = form.getValues("batchNumber");

    if (!batchNumber) return;

    try {
      await navigator.clipboard.writeText(batchNumber);
      toast({
        title: "Copied to clipboard",
        description: "Batch number copied",
      });
    } catch {
      toast({
        variant: "destructive",
        title: "Copy failed",
        description: "Unable to copy batch number",
      });
    }
  };

  const filteredBatches = batches.filter((batch) => {
    const term = search.toLowerCase();
    return (
      batch.productName.toLowerCase().includes(term) ||
      batch.batchNumber.toLowerCase().includes(term) ||
      batch.productSku.toLowerCase().includes(term)
    );
  });

  // Pagination logic
  const totalItems = filteredBatches.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedBatches = filteredBatches.slice(startIndex, endIndex);

  // Reset page when search or itemsPerPage changes
  useEffect(() => {
    setCurrentPage(1);
  }, [search, itemsPerPage]);

  const goToPreviousPage = () => {
    setCurrentPage((prev) => Math.max(prev - 1, 1));
  };

  const goToNextPage = () => {
    setCurrentPage((prev) => Math.min(prev + 1, totalPages));
  };

  const getExpiryStatus = (expiryDate: Date | null) => {
    if (!expiryDate) return null;

    const days = differenceInDays(new Date(expiryDate), new Date());

    if (days < 0) return { status: "expired", label: "Expired" };
    if (days <= 7) return { status: "critical", label: `${days}d left` };
    if (days <= 30) return { status: "warning", label: `${days}d left` };

    return null;
  };

  const columns = [
    {
      key: "product",
      header: "Product",
      render: (batch: BatchWithProduct) => (
        <div>
          <p className="font-medium">{batch.productName}</p>
          <p className="text-xs text-muted-foreground">{batch.productSku}</p>
        </div>
      ),
    },
    {
      key: "batchNumber",
      header: "Batch #",
      render: (batch: BatchWithProduct) => (
        <div className="flex flex-col">
          <Badge variant="outline" className="font-mono text-xs">
            {batch.batchNumber}
          </Badge>
        </div>
      ),
    },
    {
      key: "quantity",
      header: "Remaining",
      render: (batch: BatchWithProduct) => (
        <div>
          <div>
            {batch.remainingQuantity} / {batch.quantity} {batch.unit}
          </div>
          <div className="text-xs text-muted-foreground">
            {formatStockWithConversions(parseFloat(batch.remainingQuantity || "0"), batch)}
          </div>
        </div>
      ),
    },
    {
      key: "costPrice",
      header: "Cost",
      render: (batch: BatchWithProduct) => formatGMD(batch.costPrice),
    },
    {
      key: "expiryDate",
      header: "Expiry",
      render: (batch: BatchWithProduct) => {
        if (!batch.expiryDate) {
          return <span className="text-muted-foreground">-</span>;
        }

        const expiry = getExpiryStatus(batch.expiryDate);

        return (
          <div className="flex items-center gap-2">
            <span>{format(new Date(batch.expiryDate), "MMM d, yyyy")}</span>
            {expiry && (
              <Badge
                variant="outline"
                className={
                  expiry.status === "expired"
                    ? "border-transparent bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                    : expiry.status === "critical"
                      ? "border-transparent bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400"
                      : "border-transparent bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
                }
              >
                {expiry.label}
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      key: "receivedDate",
      header: "Received",
      render: (batch: BatchWithProduct) =>
        format(new Date(batch.receivedDate), "MMM d, yyyy"),
    },
  ];

  const totalValue = batches.reduce((sum, batch) => {
    return (
      sum + parseFloat(batch.remainingQuantity) * parseFloat(batch.costPrice)
    );
  }, 0);

  const lowStockCount = products.filter(
    (p) => (p.currentStock || 0) <= (p.lowStockThreshold || 0),
  ).length;

  const expiringCount = batches.filter((b) => {
    if (!b.expiryDate) return false;
    const days = differenceInDays(new Date(b.expiryDate), new Date());
    return days >= 0 && days <= 7;
  }).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Track product batches and stock levels"
        action={{
          label: "Add Stock",
          onClick: () => setIsDialogOpen(true),
          icon: Plus,
        }}
      />
      <BackDeskModuleTools moduleKey="stock_movements" moduleLabel="Stock Movements" tables={['inventory_batches', 'stock_movements', 'reserved_inventory']} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10 sm:h-12 sm:w-12">
                <Warehouse className="h-5 w-5 text-primary sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs text-muted-foreground sm:text-sm">
                  Total Value
                </p>
                <p
                  className="truncate text-lg font-bold sm:text-2xl"
                  data-testid="text-total-value"
                >
                  {formatGMD(totalValue)}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-yellow-100 dark:bg-yellow-900/30 sm:h-12 sm:w-12">
                <Package className="h-5 w-5 text-yellow-600 dark:text-yellow-400 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs text-muted-foreground sm:text-sm">
                  Low Stock
                </p>
                <p
                  className="text-lg font-bold sm:text-2xl"
                  data-testid="text-low-stock"
                >
                  {lowStockCount}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="col-span-2 lg:col-span-1">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-orange-100 dark:bg-orange-900/30 sm:h-12 sm:w-12">
                <AlertTriangle className="h-5 w-5 text-orange-600 dark:text-orange-400 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs text-muted-foreground sm:text-sm">
                  Expiring Soon
                </p>
                <p
                  className="text-lg font-bold sm:text-2xl"
                  data-testid="text-expiring"
                >
                  {expiringCount}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search batches..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-md pl-9"
          data-testid="input-search-inventory"
        />
      </div>

      {!isLoading && filteredBatches.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Warehouse className="mb-4 h-16 w-16 text-muted-foreground/50" />
            <h3 className="mb-2 text-lg font-medium">No inventory found</h3>
            <p className="mb-4 text-sm text-muted-foreground">
              {search
                ? "Try a different search term"
                : "Add your first inventory batch"}
            </p>

            {!search && (
              <Button onClick={() => setIsDialogOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Add Stock
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <DataTable
            data={paginatedBatches}
            columns={columns}
            isLoading={isLoading}
            getRowId={(batch) => batch.id}
            emptyMessage="No inventory batches found"
          />

          {!isLoading && filteredBatches.length > 0 && (
            <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">Rows per page:</span>
                <Select
                  value={itemsPerPage.toString()}
                  onValueChange={(value) => {
                    setItemsPerPage(Number(value));
                    setCurrentPage(1);
                  }}
                >
                  <SelectTrigger className="w-20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[10, 25, 50, 100].map((size) => (
                      <SelectItem key={size} value={size.toString()}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={goToPreviousPage}
                  disabled={currentPage === 1}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Previous
                </Button>
                <span className="text-sm">
                  Page {currentPage} of {totalPages || 1}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={goToNextPage}
                  disabled={currentPage === totalPages || totalPages === 0}
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>

              <div className="text-sm text-muted-foreground">
                Showing {startIndex + 1}–{Math.min(endIndex, totalItems)} of {totalItems} batches
              </div>
            </div>
          )}
        </>
      )}

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader className="sticky top-0 z-10 border-b bg-background pb-4">
            <DialogTitle>Add Inventory Batch</DialogTitle>
            <DialogDescription>
              Add a new batch of stock to inventory. This will also update
              product stock and create a stock movement record in Warehouse.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[calc(85vh-120px)] overflow-y-auto">
            <Form {...form}>
              <form
                onSubmit={form.handleSubmit((data) =>
                  createMutation.mutate(data),
                )}
                className="space-y-6 pr-1"
              >
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="space-y-6">
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-lg">
                          Product & Batch Details
                          <Badge
                            variant="outline"
                            className="flex items-center gap-1"
                          >
                            <Sparkles className="h-3 w-3" />
                            Auto Batch #
                          </Badge>
                        </CardTitle>
                      </CardHeader>

                      <CardContent className="space-y-4">
                        <FormField
                          control={form.control}
                          name="productId"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Product *</FormLabel>
                              <Select
                                onValueChange={field.onChange}
                                value={field.value}
                              >
                                <FormControl>
                                  <SelectTrigger data-testid="select-product">
                                    <SelectValue placeholder="Select product" />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {products.map((product) => (
                                    <SelectItem
                                      key={product.id}
                                      value={product.id.toString()}
                                    >
                                      {product.name} ({product.sku}) -{" "}
                                      {product.currentStock} {product.unit}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              {selectedProduct && (
                                <div className="space-y-1 text-sm text-muted-foreground">
                                  <FormDescription>
                                    Current stock: {selectedProduct.currentStock}{" "}
                                    {selectedProduct.unit}
                                  </FormDescription>
                                  {selectedProductSummary.map((item) => (
                                    <div key={item}>{item}</div>
                                  ))}
                                </div>
                              )}
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="supplierId"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Supplier</FormLabel>
                              <Select
                                onValueChange={field.onChange}
                                value={field.value}
                              >
                                <FormControl>
                                  <SelectTrigger data-testid="select-supplier">
                                    <SelectValue placeholder="Select supplier (optional)" />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {suppliers.map((supplier) => (
                                    <SelectItem
                                      key={supplier.id}
                                      value={supplier.id.toString()}
                                    >
                                      {supplier.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <FormDescription>
                                Choose the supplier if this stock was received
                                from a supplier or on credit.
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="batchNumber"
                          render={({ field }) => (
                            <FormItem>
                              <div className="flex items-center justify-between">
                                <FormLabel>Batch Number *</FormLabel>
                                <span className="text-sm font-medium text-green-600">
                                  Auto-generated
                                </span>
                              </div>

                              <div className="flex gap-2">
                                <FormControl>
                                  <Input
                                    placeholder="Select product first"
                                    data-testid="input-batch-number"
                                    {...field}
                                    readOnly
                                    className="cursor-not-allowed bg-muted/50 font-mono"
                                  />
                                </FormControl>

                                {selectedProductId && (
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="outline"
                                    onClick={handleRegenerateBatchNumber}
                                    title="Regenerate batch number"
                                  >
                                    <RefreshCw className="h-4 w-4" />
                                  </Button>
                                )}

                                {field.value && (
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="outline"
                                    onClick={handleCopyBatchNumber}
                                    title="Copy to clipboard"
                                  >
                                    <Copy className="h-4 w-4" />
                                  </Button>
                                )}
                              </div>

                              <FormDescription>
                                Format: JFB-[PRODUCT]-YYYYMMDD-HHMMSS-[SEQ]
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <div className="grid grid-cols-2 gap-4">
                          <FormField
                            control={form.control}
                            name="quantity"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Quantity *</FormLabel>
                                <FormControl>
                                  <div className="relative">
                                    <Input
                                      type="number"
                                      step="0.01"
                                      min="0.01"
                                      placeholder="0.00"
                                      data-testid="input-quantity"
                                      className="pr-16"
                                      {...field}
                                    />
                                    {selectedProduct && (
                                      <div className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                                        {selectedProduct.unit}
                                      </div>
                                    )}
                                  </div>
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="costPrice"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Cost Price *</FormLabel>
                                <FormControl>
                                  <div className="relative">
                                    <Input
                                      type="number"
                                      step="0.01"
                                      min="0.01"
                                      placeholder="0.00"
                                      data-testid="input-cost"
                                      className="pr-12"
                                      {...field}
                                    />
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                                      GMD
                                    </div>
                                  </div>
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="totalCost"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Total Cost *</FormLabel>
                                <FormControl>
                                  <div className="relative">
                                    <Input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      placeholder="0.00"
                                      data-testid="input-total-cost"
                                      className="pr-12"
                                      {...field}
                                    />
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                                      GMD
                                    </div>
                                  </div>
                                </FormControl>
                                <FormDescription>
                                  Auto-calculated from quantity × cost price.
                                </FormDescription>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="amountPaid"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Amount Paid *</FormLabel>
                                <FormControl>
                                  <div className="relative">
                                    <Input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      placeholder="0.00"
                                      data-testid="input-amount-paid"
                                      className="pr-12"
                                      {...field}
                                    />
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                                      GMD
                                    </div>
                                  </div>
                                </FormControl>
                                <FormDescription>
                                  Enter 0 for full supplier credit, or part of
                                  the amount for partial payment.
                                </FormDescription>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  <div className="space-y-6">
                    <Card>
                      <CardHeader>
                        <CardTitle className="text-lg">
                          Additional Information
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <FormField
                          control={form.control}
                          name="expiryDate"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Expiry Date</FormLabel>
                              <FormControl>
                                <Input
                                  type="date"
                                  data-testid="input-expiry"
                                  {...field}
                                  min={new Date().toISOString().split("T")[0]}
                                />
                              </FormControl>
                              <FormDescription>
                                Optional - Products without expiry dates are
                                considered non-perishable
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="notes"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Notes</FormLabel>
                              <FormControl>
                                <Textarea
                                  placeholder="Additional notes (supplier info, quality notes, storage instructions, etc.)"
                                  className="min-h-[120px] resize-none"
                                  data-testid="input-notes"
                                  {...field}
                                />
                              </FormControl>
                              <FormDescription>
                                Optional - For internal reference only
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle className="text-lg">Batch Summary</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="space-y-2 text-sm">
                          {selectedProduct && (
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">
                                Product:
                              </span>
                              <span className="font-medium">
                                {selectedProduct.name}
                              </span>
                            </div>
                          )}

                          {form.watch("batchNumber") && (
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">
                                Batch #:
                              </span>
                              <span className="break-all text-right font-mono font-medium">
                                {form.watch("batchNumber")}
                              </span>
                            </div>
                          )}

                          {form.watch("quantity") && (
                            <>
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">
                                  Quantity:
                                </span>
                                <span className="font-medium">
                                  {form.watch("quantity")} {selectedProduct?.unit}
                                </span>
                              </div>
                              {selectedProduct && (
                                <div className="flex justify-between gap-4">
                                  <span className="text-muted-foreground">Equivalent</span>
                                  <span className="font-medium text-right">
                                    {formatStockWithConversions(parseFloat(form.watch("quantity") || "0"), selectedProduct)}
                                  </span>
                                </div>
                              )}
                            </>
                          )}

                          {form.watch("costPrice") && form.watch("quantity") && (
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">
                                Total Cost:
                              </span>
                              <span className="font-medium">
                                {formatGMD(
                                  (
                                    parseFloat(form.watch("totalCost") || "0") ||
                                    0
                                  ).toString(),
                                )}
                              </span>
                            </div>
                          )}

                          <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">
                                Payment Status
                              </span>
                              <span className="font-medium capitalize">
                                {paymentStatus}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">
                                Remaining Balance
                              </span>
                              <span className="font-medium text-red-600">
                                {formatGMD(remainingBalance.toString())}
                              </span>
                            </div>
                          </div>

                          {form.watch("expiryDate") && (
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">
                                Expiry Date:
                              </span>
                              <span className="font-medium">
                                {new Date(
                                  form.watch("expiryDate")!,
                                ).toLocaleDateString()}
                              </span>
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                </div>

                <div className="sticky bottom-0 border-t bg-background pt-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="text-sm text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4" />
                        Batch number is auto-generated based on product and time
                      </div>
                    </div>

                    <div className="flex justify-end gap-3">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setIsDialogOpen(false);
                          form.reset(defaultFormValues);
                        }}
                      >
                        Cancel
                      </Button>

                      <Button
                        type="submit"
                        disabled={
                          createMutation.isPending || !form.watch("productId")
                        }
                        data-testid="button-submit-batch"
                      >
                        {createMutation.isPending ? "Adding..." : "Add Batch"}
                      </Button>
                    </div>
                  </div>
                </div>
              </form>
            </Form>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}