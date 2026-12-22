import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { format } from "date-fns";
import { formatGMD } from "@/components/currency-display";
import {
  ArrowLeftRight,
  Plus,
  Loader2,
  ArrowDownCircle,
  ArrowUpCircle,
  RefreshCw,
  RotateCcw,
  AlertTriangle,
  Package,
  Search,
  Download,
  X,
  Layers3,
  Boxes,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { PageHeader } from "@/components/page-header";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useActionAccess } from "@/lib/action-permissions";
import type { Product } from "@shared/schema";

interface ProductWithStock extends Product {
  currentStock?: string | number;
  costPrice?: string | number;
}

interface InventoryBatchSummary {
  id: number;
  productId: number;
  batchNumber?: string | null;
  quantity?: string | number;
  remainingQuantity?: string | number;
  costPrice?: string | number;
  purchaseDate?: string | null;
  expiryDate?: string | null;
}

interface StockMovement {
  id: number;
  productId: number;
  batchId: number | null;
  movementType: string;
  quantity: string;
  unitCost: string;
  totalValue: string;
  referenceNumber: string | null;
  referenceType: string | null;
  reason: string | null;
  notes: string | null;
  createdBy: number | null;
  createdAt: string | Date;
  productName?: string;
  productUnit?: string;
  batchNumber?: string | null;
  createdByName?: string;
}

const movementTypes = [
  { value: "in", label: "Stock In", icon: ArrowDownCircle, color: "text-green-600" },
  { value: "out", label: "Stock Out", icon: ArrowUpCircle, color: "text-red-600" },
  { value: "adjustment", label: "Adjustment", icon: RefreshCw, color: "text-blue-600" },
  { value: "transfer", label: "Transfer", icon: ArrowLeftRight, color: "text-purple-600" },
  { value: "return", label: "Return", icon: RotateCcw, color: "text-orange-600" },
  { value: "damage", label: "Damage", icon: AlertTriangle, color: "text-yellow-600" },
] as const;

const quickReasons: Record<string, string[]> = {
  in: ["New stock received", "Supplier delivery", "Opening balance"],
  out: ["Warehouse issue", "Internal usage", "Manual stock release"],
  adjustment: ["Physical count correction", "System reconciliation", "Stock recount"],
  transfer: ["Store transfer", "Branch movement", "Warehouse relocation"],
  return: ["Customer return", "Supplier return received", "Returned good stock"],
  damage: ["Broken item", "Expired stock", "Spoilage/loss"],
};

const stockMovementSchema = z.object({
  productId: z.string().min(1, "Product is required"),
  batchId: z.string().optional(),
  movementType: z.enum(["in", "out", "adjustment", "transfer", "return", "damage"]),
  quantity: z.string().min(1, "Quantity is required").refine((value) => parseNumber(value) > 0, "Quantity must be greater than 0"),
  unitCost: z.string().min(1, "Unit cost is required").refine((value) => parseNumber(value) >= 0, "Unit cost must be 0 or greater"),
  reason: z.string().optional(),
  notes: z.string().optional(),
  referenceNumber: z.string().optional(),
  referenceType: z.string().optional(),
});

type StockMovementForm = z.infer<typeof stockMovementSchema>;

const parseNumber = (value: string | number | null | undefined) => {
  const parsed = parseFloat(String(value ?? "0"));
  return Number.isFinite(parsed) ? parsed : 0;
};

const signedMovementTypes = {
  in: 1,
  return: 1,
  out: -1,
  transfer: -1,
  damage: -1,
  adjustment: 1,
} as const;

const AUTO_BATCH_VALUE = "__auto__";

export default function WarehousePage() {
  const { toast } = useToast();
  const stockMovementCreateAccess = useActionAccess("stock.create_movement");
  const stockAdjustAccess = useActionAccess("stock.adjust");
  const canCreateStockMovement = stockMovementCreateAccess.canAccess;
  const canAdjustStock = stockAdjustAccess.canAccess;
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState<string>("all");
  const [filterProductId, setFilterProductId] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const { data: movements = [], isLoading } = useQuery<StockMovement[]>({
    queryKey: ["/api/stock-movements", dateFrom, dateTo, filterType, filterProductId],
    queryFn: async () => {
      const params = new URLSearchParams();

      if (dateFrom) params.set("from", dateFrom);
      if (dateTo) params.set("to", dateTo);
      if (filterType !== "all") params.set("movementType", filterType);
      if (filterProductId !== "all") params.set("productId", filterProductId);

      const url = `/api/stock-movements${params.toString() ? `?${params.toString()}` : ""}`;
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch stock movements");
      return res.json();
    },
  });

  const { data: products = [] } = useQuery<ProductWithStock[]>({
    queryKey: ["/api/products"],
  });

  const { data: allBatches = [] } = useQuery<InventoryBatchSummary[]>({
    queryKey: ["/api/inventory/batches"],
  });

  const form = useForm<StockMovementForm>({
    resolver: zodResolver(stockMovementSchema),
    defaultValues: {
      productId: "",
      batchId: "",
      movementType: "in",
      quantity: "",
      unitCost: "0",
      reason: "",
      notes: "",
      referenceNumber: "",
      referenceType: "",
    },
  });

  const selectedProductId = form.watch("productId");
  const selectedBatchId = form.watch("batchId");
  const selectedMovementType = form.watch("movementType");
  const enteredQuantity = form.watch("quantity");
  const enteredUnitCost = form.watch("unitCost");

  const selectedProduct = useMemo(
    () => products.find((p) => p.id.toString() === selectedProductId),
    [products, selectedProductId]
  );

  const productBatches = useMemo(() => {
    if (!selectedProductId) return [];
    return allBatches
      .filter((batch) => batch.productId.toString() === selectedProductId)
      .sort((a, b) => {
        const aQty = parseNumber(a.remainingQuantity);
        const bQty = parseNumber(b.remainingQuantity);
        return bQty - aQty;
      });
  }, [allBatches, selectedProductId]);

  const availableBatches = useMemo(
    () => productBatches.filter((batch) => parseNumber(batch.remainingQuantity) > 0),
    [productBatches]
  );

  const batchRequiredForOutgoing = ["out", "transfer", "damage"].includes(selectedMovementType);

  const selectableBatches = useMemo(() => {
    // Incoming movements and adjustments must be able to target old/depleted batches too.
    // Outgoing movements still only show batches that have stock available.
    return batchRequiredForOutgoing ? availableBatches : productBatches;
  }, [availableBatches, productBatches, batchRequiredForOutgoing]);

  const selectedBatch = useMemo(
    () => productBatches.find((batch) => batch.id.toString() === selectedBatchId),
    [productBatches, selectedBatchId]
  );

  const totalAvailableInBatches = useMemo(
    () => availableBatches.reduce((sum, batch) => sum + parseNumber(batch.remainingQuantity), 0),
    [availableBatches]
  );

  const quantityValue = parseNumber(enteredQuantity);
  const unitCostValue = parseNumber(enteredUnitCost);
  const currentProductStock = parseNumber(selectedProduct?.currentStock);
  const productDefaultCost = parseNumber(selectedProduct?.costPrice);
  const batchRemaining = parseNumber(selectedBatch?.remainingQuantity);
  const adjustmentSign = signedMovementTypes[selectedMovementType as keyof typeof signedMovementTypes] ?? 1;
  const projectedStock = currentProductStock + quantityValue * adjustmentSign;
  const selectedMovementMeta =
    movementTypes.find((type) => type.value === selectedMovementType) ?? movementTypes[0];

  useEffect(() => {
    if (!selectedProductId) {
      form.setValue("batchId", "");
      return;
    }

    if (selectedBatchId && selectedBatchId !== AUTO_BATCH_VALUE) {
      const exists = productBatches.some((batch) => batch.id.toString() === selectedBatchId);
      if (!exists) {
        form.setValue("batchId", "");
      }
    }
  }, [selectedProductId, selectedBatchId, productBatches, form]);

  useEffect(() => {
    if (selectedBatch) {
      form.setValue("unitCost", parseNumber(selectedBatch.costPrice).toString());
      return;
    }

    if (selectedProduct && productDefaultCost > 0 && (!enteredUnitCost || parseNumber(enteredUnitCost) === 0)) {
      form.setValue("unitCost", productDefaultCost.toString());
    }
  }, [selectedBatch, selectedProduct, productDefaultCost, enteredUnitCost, form]);

  useEffect(() => {
    if (batchRequiredForOutgoing && selectedBatchId === AUTO_BATCH_VALUE) {
      form.setValue("batchId", "");
    }
  }, [batchRequiredForOutgoing, selectedBatchId, form]);

  useEffect(() => {
    const defaultReferenceTypes: Record<string, string> = {
      in: "batch",
      out: "issue",
      adjustment: "adjustment",
      transfer: "transfer",
      return: "return",
      damage: "damage",
    };

    const currentReferenceType = form.getValues("referenceType");
    if (!currentReferenceType) {
      form.setValue("referenceType", defaultReferenceTypes[selectedMovementType] || "movement");
    }
  }, [selectedMovementType, form]);

  const createMutation = useMutation({
    mutationFn: async (data: StockMovementForm) => {
      if (!canCreateStockMovement) {
        throw new Error("You do not have permission to record stock movements.");
      }
      if (data.movementType === "adjustment" && !canAdjustStock) {
        throw new Error("You do not have permission to perform stock adjustments.");
      }
      const qty = parseNumber(data.quantity);
      const normalizedBatchId = data.batchId === AUTO_BATCH_VALUE ? "" : data.batchId;
      const batch = normalizedBatchId ? selectableBatches.find((b) => b.id === parseInt(normalizedBatchId, 10)) : null;

      if (!qty || qty <= 0) {
        throw new Error("Quantity must be greater than 0");
      }

      if (batchRequiredForOutgoing && !normalizedBatchId) {
        throw new Error("Please select a batch for this stock movement");
      }

      if (normalizedBatchId && !batch) {
        throw new Error("Selected batch was not found for this product");
      }

      if (batchRequiredForOutgoing && batch && qty > parseNumber(batch.remainingQuantity)) {
        throw new Error("Selected batch does not have enough remaining quantity");
      }

      const res = await apiRequest("POST", "/api/stock-movements", {
        ...data,
        productId: parseInt(data.productId, 10),
        batchId: normalizedBatchId ? parseInt(normalizedBatchId, 10) : null,
        quantity: qty,
        unitCost: parseNumber(data.unitCost),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stock-movements"] });
      queryClient.invalidateQueries({ queryKey: ["/api/products"] });
      queryClient.invalidateQueries({ queryKey: ["/api/inventory/batches"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });

      toast({
        title: "Stock movement recorded successfully",
        description: "Warehouse movement saved and inventory updated",
      });

      setIsDialogOpen(false);
      form.reset({
        productId: "",
        batchId: "",
        movementType: "in",
        quantity: "",
        unitCost: "0",
        reason: "",
        notes: "",
        referenceNumber: "",
        referenceType: "",
      });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to record stock movement",
        description: error.message || "An error occurred while saving the movement",
      });
    },
  });

  const onSubmit = (data: StockMovementForm) => {
    if (!canCreateStockMovement) {
      toast({ variant: "destructive", title: "Permission required", description: "You are not allowed to record stock movements." });
      return;
    }
    if (data.movementType === "adjustment" && !canAdjustStock) {
      toast({ variant: "destructive", title: "Permission required", description: "You are not allowed to perform stock adjustments." });
      return;
    }
    createMutation.mutate(data);
  };

  const getMovementIcon = (type: string) => {
    const movement = movementTypes.find((m) => m.value === type);
    if (!movement) return <Package className="h-4 w-4" />;
    const Icon = movement.icon;
    return <Icon className={`h-4 w-4 ${movement.color}`} />;
  };

  const getMovementBadge = (type: string) => {
    const movement = movementTypes.find((m) => m.value === type);
    const variants: Record<string, "default" | "destructive" | "outline" | "secondary"> = {
      in: "default",
      out: "destructive",
      adjustment: "secondary",
      transfer: "outline",
      return: "outline",
      damage: "destructive",
    };

    return <Badge variant={variants[type] || "secondary"}>{movement?.label || type}</Badge>;
  };

  const filteredMovements = useMemo(() => {
    return movements.filter((m) => {
      const q = searchTerm.trim().toLowerCase();

      const matchesSearch =
        !q ||
        m.productName?.toLowerCase().includes(q) ||
        m.reason?.toLowerCase().includes(q) ||
        m.notes?.toLowerCase().includes(q) ||
        m.referenceNumber?.toLowerCase().includes(q) ||
        m.referenceType?.toLowerCase().includes(q) ||
        m.createdByName?.toLowerCase().includes(q);

      const matchesType = filterType === "all" || m.movementType === filterType;
      const matchesProduct = filterProductId === "all" || m.productId.toString() === filterProductId;

      return matchesSearch && matchesType && matchesProduct;
    });
  }, [movements, searchTerm, filterType, filterProductId]);

  // Reset page when filters or search change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterType, filterProductId, dateFrom, dateTo]);

  // Pagination logic
  const totalItems = filteredMovements.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedMovements = filteredMovements.slice(startIndex, endIndex);

  const goToPreviousPage = () => setCurrentPage((prev) => Math.max(prev - 1, 1));
  const goToNextPage = () => setCurrentPage((prev) => Math.min(prev + 1, totalPages));

  const summaryStats = useMemo(() => {
    const totalIn = filteredMovements
      .filter((m) => ["in", "return"].includes(m.movementType))
      .reduce((sum, m) => sum + parseNumber(m.totalValue), 0);

    const totalOut = filteredMovements
      .filter((m) => ["out", "damage", "transfer"].includes(m.movementType))
      .reduce((sum, m) => sum + parseNumber(m.totalValue), 0);

    const adjustments = filteredMovements.filter((m) => m.movementType === "adjustment").length;
    const totalQtyIn = filteredMovements
      .filter((m) => ["in", "return"].includes(m.movementType))
      .reduce((sum, m) => sum + parseNumber(m.quantity), 0);

    return {
      totalIn,
      totalOut,
      movements: filteredMovements.length,
      adjustments,
      totalQtyIn,
    };
  }, [filteredMovements]);

  const exportMovements = () => {
    const rows = filteredMovements.map((movement) => ({
      date: format(new Date(movement.createdAt), "yyyy-MM-dd HH:mm"),
      type: movement.movementType,
      product: movement.productName || `Product #${movement.productId}`,
      quantity: parseNumber(movement.quantity).toFixed(2),
      unitCost: parseNumber(movement.unitCost).toFixed(2),
      totalValue: parseNumber(movement.totalValue).toFixed(2),
      reason: movement.reason || "",
      referenceNumber: movement.referenceNumber || "",
      referenceType: movement.referenceType || "",
      notes: movement.notes || "",
      createdBy: movement.createdByName || "",
    }));

    const headers = Object.keys(rows[0] || {
      date: "",
      type: "",
      product: "",
      quantity: "",
      unitCost: "",
      totalValue: "",
      reason: "",
      referenceNumber: "",
      referenceType: "",
      notes: "",
      createdBy: "",
    });

    const csv = [
      headers.join(","),
      ...rows.map((row) =>
        headers
          .map((header) => `"${String(row[header as keyof typeof row] ?? "").replace(/"/g, '""')}"`)
          .join(",")
      ),
    ].join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `stock-movements-${format(new Date(), "yyyy-MM-dd-HH-mm")}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const clearFilters = () => {
    setSearchTerm("");
    setFilterType("all");
    setFilterProductId("all");
    setDateFrom("");
    setDateTo("");
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Stock Movements"
        description="Advanced warehouse tracking for stock in, stock out, adjustments, transfers, returns, and damage"
        action={canCreateStockMovement ? {
          label: "Record Movement",
          onClick: () => setIsDialogOpen(true),
          icon: Plus,
        } : undefined}
      />

      <div className="flex-1 overflow-auto p-4 md:p-6 space-y-6">
        <div className="grid grid-cols-2 xl:grid-cols-5 gap-3 md:gap-4">
          <Card>
            <CardContent className="p-3 md:p-4">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 md:h-10 md:w-10 rounded-lg bg-green-100 dark:bg-green-900/20 flex items-center justify-center flex-shrink-0">
                  <ArrowDownCircle className="h-4 w-4 md:h-5 md:w-5 text-green-600" />
                </div>
                <div className="min-w-0"> 
                  <p className="text-xs text-muted-foreground">Stock In Value</p>
                  <p className="font-semibold text-sm md:text-base truncate">{formatGMD(summaryStats.totalIn)}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3 md:p-4">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 md:h-10 md:w-10 rounded-lg bg-red-100 dark:bg-red-900/20 flex items-center justify-center flex-shrink-0">
                  <ArrowUpCircle className="h-4 w-4 md:h-5 md:w-5 text-red-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Stock Out Value</p>
                  <p className="font-semibold text-sm md:text-base truncate">{formatGMD(summaryStats.totalOut)}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3 md:p-4">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 md:h-10 md:w-10 rounded-lg bg-blue-100 dark:bg-blue-900/20 flex items-center justify-center flex-shrink-0">
                  <ArrowLeftRight className="h-4 w-4 md:h-5 md:w-5 text-blue-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Filtered Movements</p>
                  <p className="font-semibold text-sm md:text-base">{summaryStats.movements}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3 md:p-4">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 md:h-10 md:w-10 rounded-lg bg-yellow-100 dark:bg-yellow-900/20 flex items-center justify-center flex-shrink-0">
                  <RefreshCw className="h-4 w-4 md:h-5 md:w-5 text-yellow-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Adjustments</p>
                  <p className="font-semibold text-sm md:text-base">{summaryStats.adjustments}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3 md:p-4">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 md:h-10 md:w-10 rounded-lg bg-indigo-100 dark:bg-indigo-900/20 flex items-center justify-center flex-shrink-0">
                  <Boxes className="h-4 w-4 md:h-5 md:w-5 text-indigo-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Qty Received</p>
                  <p className="font-semibold text-sm md:text-base">{summaryStats.totalQtyIn.toLocaleString()}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4">
            <div>
              <CardTitle className="text-lg">Movement History</CardTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Filter by product, date, type, and export the result when needed.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={exportMovements} disabled={filteredMovements.length === 0}>
                <Download className="h-4 w-4 mr-2" />
                Export CSV
              </Button>
              <Button onClick={() => setIsDialogOpen(true)} data-testid="button-add-movement">
                <Plus className="h-4 w-4 mr-2" />
                Record Movement
              </Button>
            </div>
          </CardHeader>

          <CardContent>
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 mb-4">
              <div className="relative lg:col-span-2">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search product, reason, reference, user..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9"
                  data-testid="input-search-movements"
                />
              </div>

              <Select value={filterProductId} onValueChange={setFilterProductId}>
                <SelectTrigger className="w-full" data-testid="select-filter-product">
                  <SelectValue placeholder="Filter by product" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Products</SelectItem>
                  {products.map((product) => (
                    <SelectItem key={product.id} value={product.id.toString()}>
                      {product.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={filterType} onValueChange={setFilterType}>
                <SelectTrigger className="w-full" data-testid="select-filter-type">
                  <SelectValue placeholder="Filter type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  {movementTypes.filter((type) => canAdjustStock || type.value !== "adjustment").map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} data-testid="input-date-from" />
              <div className="flex gap-2">
                <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} data-testid="input-date-to" />
                <Button type="button" variant="outline" onClick={clearFilters} className="shrink-0">
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Batch</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Unit Cost</TableHead>
                    <TableHead className="text-right">Total Value</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>By</TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {paginatedMovements.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={10} className="text-center py-8 text-muted-foreground">
                        No stock movements found
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedMovements.map((movement) => {
                      const qty = parseNumber(movement.quantity);
                      const isIncoming = ["in", "return"].includes(movement.movementType);
                      return (
                        <TableRow key={movement.id} data-testid={`row-movement-${movement.id}`}>
                          <TableCell className="whitespace-nowrap">
                            {format(new Date(movement.createdAt), "MMM d, yyyy HH:mm")}
                          </TableCell>

                          <TableCell>
                            <div className="flex items-center gap-2">
                              {getMovementIcon(movement.movementType)}
                              {getMovementBadge(movement.movementType)}
                            </div>
                          </TableCell>

                          <TableCell>
                            <div>
                              <p className="font-medium">{movement.productName || `Product #${movement.productId}`}</p>
                              {movement.productUnit && (
                                <p className="text-xs text-muted-foreground">{movement.productUnit}</p>
                              )}
                            </div>
                          </TableCell>

                          <TableCell>{movement.batchId ? (movement.batchNumber || `#${movement.batchId}`) : "Auto / FIFO"}</TableCell>

                          <TableCell className={`text-right font-mono ${isIncoming ? "text-green-600" : "text-red-600"}`}>
                            {isIncoming ? "+" : "-"}
                            {qty.toLocaleString()}
                          </TableCell>

                          <TableCell className="text-right">{formatGMD(parseNumber(movement.unitCost))}</TableCell>

                          <TableCell className="text-right font-semibold">{formatGMD(parseNumber(movement.totalValue))}</TableCell>

                          <TableCell className="max-w-[220px] truncate">{movement.reason || movement.notes || "-"}</TableCell>

                          <TableCell>
                            <div>
                              <p>{movement.referenceNumber || "-"}</p>
                              {movement.referenceType && (
                                <p className="text-xs text-muted-foreground capitalize">{movement.referenceType}</p>
                              )}
                            </div>
                          </TableCell>

                          <TableCell>{movement.createdByName || "-"}</TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>

            <div className="md:hidden space-y-3">
              {paginatedMovements.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">No stock movements found</div>
              ) : (
                paginatedMovements.map((movement) => {
                  const isIncoming = ["in", "return"].includes(movement.movementType);
                  return (
                    <Card key={movement.id} data-testid={`card-movement-${movement.id}`}>
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between mb-2 gap-3">
                          <div className="flex items-center gap-2">
                            {getMovementIcon(movement.movementType)}
                            {getMovementBadge(movement.movementType)}
                          </div>
                          <span className="text-xs text-muted-foreground whitespace-nowrap">
                            {format(new Date(movement.createdAt), "MMM d, yyyy")}
                          </span>
                        </div>

                        <p className="font-medium">{movement.productName || `Product #${movement.productId}`}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          Batch: {movement.batchId ? (movement.batchNumber || `#${movement.batchId}`) : "Auto / FIFO"}
                        </p>

                        <div className="grid grid-cols-2 gap-2 mt-3 text-sm">
                          <div>
                            <span className="text-muted-foreground">Qty: </span>
                            <span className={`font-mono ${isIncoming ? "text-green-600" : "text-red-600"}`}>
                              {isIncoming ? "+" : "-"}
                              {parseNumber(movement.quantity).toLocaleString()}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Unit: </span>
                            <span>{formatGMD(parseNumber(movement.unitCost))}</span>
                          </div>
                        </div>

                        <div className="mt-2 pt-2 border-t flex justify-between items-center">
                          <span className="text-muted-foreground text-sm">Total Value</span>
                          <span className="font-semibold">{formatGMD(parseNumber(movement.totalValue))}</span>
                        </div>

                        {(movement.reason || movement.notes) && (
                          <p className="text-sm text-muted-foreground mt-2">{movement.reason || movement.notes}</p>
                        )}

                        <div className="mt-2 text-xs text-muted-foreground space-y-1">
                          <div>{movement.referenceNumber || "-"}{movement.referenceType ? ` • ${movement.referenceType}` : ""}</div>
                          <div>By: {movement.createdByName || "-"}</div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </div>
            {filteredMovements.length > 0 && (
              <div className="mt-4 flex flex-col items-center justify-between gap-4 sm:flex-row">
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
                  Showing {startIndex + 1}–{Math.min(endIndex, totalItems)} of {totalItems} movements
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <selectedMovementMeta.icon className={`h-5 w-5 ${selectedMovementMeta.color}`} />
              Record Stock Movement
            </DialogTitle>
            <DialogDescription>
              Advanced warehouse entry with batch awareness, stock preview, and reference tracking.
            </DialogDescription>
          </DialogHeader>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="movementType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Movement Type</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger data-testid="select-movement-type">
                            <SelectValue placeholder="Select type" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {movementTypes.filter((type) => canAdjustStock || type.value !== "adjustment").map((type) => (
                            <SelectItem key={type.value} value={type.value}>
                              <div className="flex items-center gap-2">
                                <type.icon className={`h-4 w-4 ${type.color}`} />
                                {type.label}
                              </div>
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
                  name="productId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Product</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger data-testid="select-product">
                            <SelectValue placeholder="Select product" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {products.map((product) => (
                            <SelectItem key={product.id} value={product.id.toString()}>
                              {product.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {selectedProduct && (
                        <p className="text-xs text-muted-foreground">
                          Current stock: {currentProductStock.toLocaleString()} {selectedProduct.unit} • Active batches: {availableBatches.length} • Total batches: {productBatches.length}
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {selectedProduct && (
                <Card className="border-dashed">
                  <CardContent className="p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                    <div>
                      <p className="text-muted-foreground">Current Stock</p>
                      <p className="font-semibold">{currentProductStock.toLocaleString()} {selectedProduct.unit}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Batch Available</p>
                      <p className="font-semibold">{totalAvailableInBatches.toLocaleString()} {selectedProduct.unit}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Projected Stock</p>
                      <p className={`font-semibold ${projectedStock < 0 ? "text-red-600" : "text-foreground"}`}>
                        {projectedStock.toLocaleString()} {selectedProduct.unit}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="batchId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Batch {batchRequiredForOutgoing ? <span className="text-red-500">*</span> : <span className="text-muted-foreground">(optional)</span>}
                      </FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || ""}>
                        <FormControl>
                          <SelectTrigger data-testid="select-batch">
                            <SelectValue placeholder={selectedProduct ? "Select batch" : "Select product first"} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {!batchRequiredForOutgoing && <SelectItem value={AUTO_BATCH_VALUE}>Auto / New movement batch</SelectItem>}
                          {selectableBatches.map((batch) => {
                            const remaining = parseNumber(batch.remainingQuantity);
                            return (
                              <SelectItem key={batch.id} value={batch.id.toString()}>
                                #{batch.id} {batch.batchNumber ? `• ${batch.batchNumber}` : ""} • {remaining.toLocaleString()} left
                                {remaining <= 0 && !batchRequiredForOutgoing ? " • depleted" : ""}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                      {selectedBatch && (
                        <p className="text-xs text-muted-foreground">
                          Batch remaining: {batchRemaining.toLocaleString()} {selectedProduct?.unit} • Cost: {formatGMD(parseNumber(selectedBatch.costPrice))}
                        </p>
                      )}
                      {!selectedBatch && batchRequiredForOutgoing && selectedProduct && (
                        <p className="text-xs text-amber-600 flex items-center gap-1">
                          <Layers3 className="h-3 w-3" />
                          Select a batch to control which stock is being reduced.
                        </p>
                      )}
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
                        <FormLabel>Quantity</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.01" min="0.01" {...field} data-testid="input-quantity" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="unitCost"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Unit Cost (GMD)</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.01" min="0" {...field} data-testid="input-unit-cost" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              {quantityValue > 0 && (
                <div className="rounded-lg border p-3 text-sm bg-muted/30">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">Movement value preview</span>
                    <span className="font-semibold">{formatGMD(quantityValue * unitCostValue)}</span>
                  </div>
                  {selectedBatch && (
                    <div className="flex items-center justify-between gap-3 mt-2">
                      <span className="text-muted-foreground">Batch balance after movement</span>
                      <span className={batchRequiredForOutgoing && batchRemaining - quantityValue < 0 ? "text-red-600 font-semibold" : "font-semibold"}>
                        {(batchRequiredForOutgoing ? batchRemaining - quantityValue : batchRemaining + quantityValue).toLocaleString()} {selectedProduct?.unit}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <FormField
                control={form.control}
                name="reason"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Reason</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="e.g., New shipment arrival" data-testid="input-reason" />
                    </FormControl>
                    <div className="flex flex-wrap gap-2 pt-2">
                      {(quickReasons[selectedMovementType] || []).map((reason) => (
                        <Button
                          key={reason}
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => field.onChange(reason)}
                        >
                          {reason}
                        </Button>
                      ))}
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="referenceNumber"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Reference Number</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="e.g., PO-12345" data-testid="input-reference" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="referenceType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Reference Type</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="e.g., sale, batch, adjustment" data-testid="input-reference-type" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Notes</FormLabel>
                    <FormControl>
                      <Textarea {...field} placeholder="Additional notes..." data-testid="input-notes" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)} data-testid="button-cancel">
                  Cancel
                </Button>
                <Button type="submit" disabled={!canCreateStockMovement || (selectedMovementType === "adjustment" && !canAdjustStock) || createMutation.isPending} data-testid="button-save">
                  {createMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Save Movement
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}