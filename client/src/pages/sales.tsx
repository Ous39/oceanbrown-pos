import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Plus,
  Search,
  Filter,
  ShoppingCart,
  FileText,
  Printer,
  Pencil,
  Receipt,
  Wallet,
  AlertCircle,
  CheckCircle2,
  UserRound,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
import { ShareReceiptButton } from "@/components/share-receipt";
import { formatGMD } from "@/components/currency-display";
import { format } from "date-fns";
import { useActionAccess } from "@/lib/action-permissions";
import type { Sale } from "@shared/schema";

interface SaleWithCustomer extends Sale {
  customerName: string;
  actualCustomerName?: string;
  customerType: string;
  customerPhone?: string;
  customerEmail?: string;
  walkInLabel: string | null;
}

export default function SalesPage() {
  const [, setLocation] = useLocation();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const canCreateSale = useActionAccess("sales.create").canAccess;
  const canEditSale = useActionAccess("sales.edit").canAccess;

  const { data: sales = [], isLoading } = useQuery<SaleWithCustomer[]>({
    queryKey: ["/api/sales"],
  });

  const filteredSales = useMemo(() => {
    return sales.filter((sale) => {
      const q = search.trim().toLowerCase();

      const matchesSearch =
        !q ||
        sale.invoiceNumber?.toLowerCase().includes(q) ||
        sale.customerName?.toLowerCase().includes(q) ||
        sale.actualCustomerName?.toLowerCase().includes(q) ||
        sale.customerPhone?.toLowerCase().includes(q) ||
        sale.customerEmail?.toLowerCase().includes(q);

      let matchesStatus = true;

      if (statusFilter === "overdue") {
        matchesStatus =
          (sale.paymentStatus === "pending" || sale.paymentStatus === "partial") &&
          !!sale.createdAt;
      } else {
        matchesStatus =
          statusFilter === "all" || sale.paymentStatus === statusFilter;
      }

      return matchesSearch && matchesStatus;
    });
  }, [sales, search, statusFilter]);

  // Pagination logic
  const totalItems = filteredSales.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedSales = filteredSales.slice(startIndex, endIndex);

  // Reset page when search, statusFilter, or itemsPerPage changes
  useMemo(() => {
    setCurrentPage(1);
  }, [search, statusFilter, itemsPerPage]);

  const goToPreviousPage = () => {
    setCurrentPage((prev) => Math.max(prev - 1, 1));
  };

  const goToNextPage = () => {
    setCurrentPage((prev) => Math.min(prev + 1, totalPages));
  };

  const summary = useMemo(() => {
    const totalInvoices = filteredSales.length;
    const totalAmount = filteredSales.reduce(
      (sum, sale) => sum + (parseFloat(sale.total || "0") || 0),
      0
    );
    const totalPaid = filteredSales.reduce(
      (sum, sale) => sum + (parseFloat(sale.amountPaid || "0") || 0),
      0
    );
    const totalOutstanding = filteredSales.reduce(
      (sum, sale) => sum + (parseFloat(sale.balance || "0") || 0),
      0
    );
    const paidCount = filteredSales.filter((sale) => sale.paymentStatus === "paid").length;
    const pendingCount = filteredSales.filter(
      (sale) => sale.paymentStatus === "pending" || sale.paymentStatus === "partial"
    ).length;

    return {
      totalInvoices,
      totalAmount,
      totalPaid,
      totalOutstanding,
      paidCount,
      pendingCount,
    };
  }, [filteredSales]);

  const columns = [
    {
      key: "invoiceNumber",
      header: "Invoice #",
      render: (sale: SaleWithCustomer) => (
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-muted-foreground" />
          <div>
            <p className="font-medium">{sale.invoiceNumber}</p>
            <p className="text-xs text-muted-foreground">
              {sale.createdAt ? format(new Date(sale.createdAt), "MMM d, yyyy") : "-"}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "customer",
      header: "Customer",
      render: (sale: SaleWithCustomer) => {
        const isWalkIn =
          !!sale.walkInLabel ||
          !!sale.customerName?.startsWith("Walk-inRetailSale") ||
          !!sale.customerName?.startsWith("Walk-inWholesaleSale");

        return (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{sale.customerName}</p>
              {isWalkIn && (
                <Badge variant="outline" className="text-xs">
                  Walk-in
                </Badge>
              )}
            </div>

            <p className="text-xs text-muted-foreground capitalize">{sale.customerType}</p>

            {isWalkIn && sale.actualCustomerName && (
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <UserRound className="h-3 w-3" />
                <span>Default: {sale.actualCustomerName}</span>
              </div>
            )}

            {sale.customerPhone && (
              <p className="text-xs text-muted-foreground">{sale.customerPhone}</p>
            )}
          </div>
        );
      },
    },
    {
      key: "amounts",
      header: "Amounts",
      render: (sale: SaleWithCustomer) => {
        const total = parseFloat(sale.total || "0") || 0;
        const paid = parseFloat(sale.amountPaid || "0") || 0;
        const balance = parseFloat(sale.balance || "0") || 0;

        return (
          <div className="space-y-1">
            <p className="font-medium">{formatGMD(total)}</p>
            <p className="text-xs text-muted-foreground">
              Paid: {formatGMD(paid)}
            </p>
            <p
              className={`text-xs ${
                balance > 0 ? "text-destructive font-medium" : "text-muted-foreground"
              }`}
            >
              Balance: {formatGMD(balance)}
            </p>
          </div>
        );
      },
    },
    {
      key: "paymentStatus",
      header: "Status",
      render: (sale: SaleWithCustomer) => (
        <div className="space-y-1">
          <StatusBadge status={sale.paymentStatus} />
          {parseFloat(sale.balance || "0") > 0 && (
            <p className="text-xs text-muted-foreground">Outstanding</p>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (sale: SaleWithCustomer) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
          {canEditSale && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setLocation(`/sales/${sale.id}/edit`)}
              data-testid={`button-edit-sale-${sale.id}`}
              title="Edit invoice"
            >
              <Pencil className="h-4 w-4" />
            </Button>
          )}

          <Button
            variant="ghost"
            size="icon"
            onClick={() => window.open(`/api/sales/${sale.id}/invoice`, "_blank")}
            data-testid={`button-print-invoice-${sale.id}`}
            title="Print invoice"
          >
            <Printer className="h-4 w-4" />
          </Button>

          <ShareReceiptButton
            saleId={sale.id}
            invoiceNumber={sale.invoiceNumber}
            customerPhone={sale.customerPhone}
            customerEmail={sale.customerEmail}
            customerName={sale.customerName}
          />
        </div>
      ),
      className: "w-36",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales"
        description="Manage invoices, payments, and sales records"
        action={canCreateSale ? {
          label: "New Sale",
          onClick: () => setLocation("/sales/new"),
          icon: Plus,
        } : undefined}
      />
      <BackDeskModuleTools moduleKey="sales" moduleLabel="Sales" tables={['sales', 'sale_items']} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="flex items-center justify-between py-5">
            <div>
              <p className="text-sm text-muted-foreground">Invoices</p>
              <p className="text-2xl font-semibold">{summary.totalInvoices}</p>
            </div>
            <Receipt className="h-8 w-8 text-muted-foreground/70" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between py-5">
            <div>
              <p className="text-sm text-muted-foreground">Total Sales</p>
              <p className="text-2xl font-semibold">{formatGMD(summary.totalAmount)}</p>
            </div>
            <ShoppingCart className="h-8 w-8 text-muted-foreground/70" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between py-5">
            <div>
              <p className="text-sm text-muted-foreground">Collected</p>
              <p className="text-2xl font-semibold">{formatGMD(summary.totalPaid)}</p>
            </div>
            <CheckCircle2 className="h-8 w-8 text-muted-foreground/70" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between py-5">
            <div>
              <p className="text-sm text-muted-foreground">Outstanding</p>
              <p className="text-2xl font-semibold text-destructive">
                {formatGMD(summary.totalOutstanding)}
              </p>
            </div>
            <Wallet className="h-8 w-8 text-muted-foreground/70" />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-sm text-muted-foreground">Paid Invoices</p>
              <p className="text-xl font-semibold">{summary.paidCount}</p>
            </div>
            <CheckCircle2 className="h-6 w-6 text-green-600" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-sm text-muted-foreground">Pending / Partial</p>
              <p className="text-xl font-semibold">{summary.pendingCount}</p>
            </div>
            <AlertCircle className="h-6 w-6 text-amber-600" />
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by invoice, customer, phone, or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            data-testid="input-search-sales"
          />
        </div>

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-[200px]" data-testid="select-status-filter">
            <Filter className="mr-2 h-4 w-4" />
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="partial">Partial</SelectItem>
            <SelectItem value="paid">Paid</SelectItem>
            <SelectItem value="overdue">Overdue</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {!isLoading && filteredSales.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <ShoppingCart className="mb-4 h-16 w-16 text-muted-foreground/50" />
            <h3 className="mb-2 text-lg font-medium">No sales found</h3>
            <p className="mb-4 text-sm text-muted-foreground">
              {search || statusFilter !== "all"
                ? "Try adjusting your search or filters"
                : "Get started by creating your first sale"}
            </p>
            {!search && statusFilter === "all" && (
              <Button onClick={() => setLocation("/sales/new")}>
                <Plus className="mr-2 h-4 w-4" />
                New Sale
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <DataTable
            data={paginatedSales}
            columns={columns}
            isLoading={isLoading}
            onRowClick={(sale) => setLocation(`/sales/${sale.id}`)}
            getRowId={(sale) => sale.id}
            emptyMessage="No sales found"
          />

          {!isLoading && filteredSales.length > 0 && (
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
                Showing {startIndex + 1}-{Math.min(endIndex, totalItems)} of {totalItems} sales
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}