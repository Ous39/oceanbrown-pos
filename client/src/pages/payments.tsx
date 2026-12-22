import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Plus,
  Search,
  CreditCard,
  DollarSign,
  Users,
  TrendingUp,
  AlertCircle,
  Loader2,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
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
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { PageHeader } from "@/components/page-header";
import { BackDeskModuleTools } from "@/components/backdesk-module-tools";
import { DataTable } from "@/components/data-table";
import { formatGMD } from "@/components/currency-display";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useActionAccess } from "@/lib/action-permissions";
import { format } from "date-fns";
import type { Payment, Sale, Customer } from "@shared/schema";

interface PaymentWithDetails extends Payment {
  customerName: string;
  invoiceNumber: string;
}

interface SaleWithCustomer extends Sale {
  customerName: string;
}

interface CustomerWithBalance extends Customer {
  outstandingBalance: number;
  totalPurchases: number;
}

const paymentFormSchema = z.object({
  saleId: z.string().min(1, "Sale is required"),
  amount: z.string().min(1, "Amount is required").refine((value) => {
    const amount = Number(value);
    return Number.isFinite(amount) && amount > 0;
  }, "Amount must be greater than zero"),
  paymentMethod: z.enum(["cash", "mobile_money", "bank_transfer", "credit"]),
  referenceNumber: z.string().optional(),
  notes: z.string().optional(),
});

type PaymentFormData = z.infer<typeof paymentFormSchema>;

export default function PaymentsPage() {
  const [, setLocation] = useLocation();
  const [search, setSearch] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState("payments");
  const [expandedCustomers, setExpandedCustomers] = useState<Set<number>>(new Set());
  const { toast } = useToast();
  const paymentCreateAccess = useActionAccess("payments.create");
  const canRecordPayment = paymentCreateAccess.canAccess;

  // Pagination state for Payments tab
  const [paymentsPage, setPaymentsPage] = useState(1);
  const [paymentsPerPage, setPaymentsPerPage] = useState(10);

  // Pagination state for Outstanding tab
  const [outstandingPage, setOutstandingPage] = useState(1);
  const [outstandingPerPage, setOutstandingPerPage] = useState(10);

  const { data: payments = [], isLoading } = useQuery<PaymentWithDetails[]>({
    queryKey: ["/api/payments"],
  });

  const { data: unpaidSales = [] } = useQuery<SaleWithCustomer[]>({
    queryKey: ["/api/sales", "unpaid"],
  });

  const { data: customers = [] } = useQuery<CustomerWithBalance[]>({
    queryKey: ["/api/customers"],
  });

  const form = useForm<PaymentFormData>({
    resolver: zodResolver(paymentFormSchema),
    defaultValues: {
      saleId: "",
      amount: "",
      paymentMethod: "cash",
      referenceNumber: "",
      notes: "",
    },
  });

  const selectedSale = unpaidSales.find(
    (s) => s.id.toString() === form.watch("saleId")
  );

  const createMutation = useMutation({
    mutationFn: async (data: PaymentFormData) => {
      if (!canRecordPayment) {
        throw new Error("You do not have permission to record payments.");
      }
      const selectedInvoice = unpaidSales.find((sale) => sale.id.toString() === data.saleId);
      const amount = Number(data.amount);
      const outstanding = Number(selectedInvoice?.balance || "0");

      if (selectedInvoice && amount > outstanding) {
        throw new Error(`Payment cannot exceed the outstanding balance of ${formatGMD(outstanding)}`);
      }

      const res = await apiRequest("POST", "/api/payments", {
        saleId: parseInt(data.saleId),
        amount: amount.toFixed(2),
        paymentMethod: data.paymentMethod,
        referenceNumber: data.referenceNumber || undefined,
        notes: data.notes || undefined,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sales"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sales", "unpaid"] });
      queryClient.invalidateQueries({ queryKey: ["/api/customers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });
      toast({ title: "Payment recorded successfully" });
      setIsDialogOpen(false);
      setSelectedCustomerId(null);
      form.reset();
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to record payment",
        description: error.message,
      });
    },
  });

  const filteredPayments = payments.filter(
    (payment) =>
      payment.customerName.toLowerCase().includes(search.toLowerCase()) ||
      payment.invoiceNumber.toLowerCase().includes(search.toLowerCase())
  );

  // Pagination for payments
  const totalPaymentsItems = filteredPayments.length;
  const totalPaymentsPages = Math.ceil(totalPaymentsItems / paymentsPerPage);
  const paymentsStartIndex = (paymentsPage - 1) * paymentsPerPage;
  const paymentsEndIndex = paymentsStartIndex + paymentsPerPage;
  const paginatedPayments = filteredPayments.slice(paymentsStartIndex, paymentsEndIndex);

  // Reset payments page when search changes
  useMemo(() => {
    setPaymentsPage(1);
  }, [search]);

  const goToPrevPaymentsPage = () => setPaymentsPage((p) => Math.max(p - 1, 1));
  const goToNextPaymentsPage = () => setPaymentsPage((p) => Math.min(p + 1, totalPaymentsPages));

  const filteredCustomers = customers.filter(
    (customer) =>
      customer.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
      (customer.phone && customer.phone.includes(customerSearch))
  );

  const customersWithOutstanding = useMemo(() => {
    return filteredCustomers.filter((c) => parseFloat(c.currentBalance || "0") > 0);
  }, [filteredCustomers]);

  // Pagination for outstanding customers
  const totalOutstandingItems = customersWithOutstanding.length;
  const totalOutstandingPages = Math.ceil(totalOutstandingItems / outstandingPerPage);
  const outstandingStartIndex = (outstandingPage - 1) * outstandingPerPage;
  const outstandingEndIndex = outstandingStartIndex + outstandingPerPage;
  const paginatedOutstanding = customersWithOutstanding.slice(outstandingStartIndex, outstandingEndIndex);

  // Reset outstanding page when customer search changes
  useMemo(() => {
    setOutstandingPage(1);
  }, [customerSearch]);

  const goToPrevOutstandingPage = () => setOutstandingPage((p) => Math.max(p - 1, 1));
  const goToNextOutstandingPage = () => setOutstandingPage((p) => Math.min(p + 1, totalOutstandingPages));

  const customerUnpaidSales = useMemo(() => {
    if (selectedCustomerId) {
      return unpaidSales.filter((s) => s.customerId === selectedCustomerId);
    }
    return unpaidSales;
  }, [selectedCustomerId, unpaidSales]);

  const paymentMethodLabels: Record<string, string> = {
    cash: "Cash",
    mobile_money: "Mobile Money",
    bank_transfer: "Bank Transfer",
    credit: "Credit",
  };

  const totalCollected = useMemo(() => {
    return payments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
  }, [payments]);

  const totalOutstanding = useMemo(() => {
    return customers.reduce((sum, c) => sum + parseFloat(c.currentBalance || "0"), 0);
  }, [customers]);

  const toggleCustomerExpanded = (customerId: number) => {
    const newExpanded = new Set(expandedCustomers);
    if (newExpanded.has(customerId)) {
      newExpanded.delete(customerId);
    } else {
      newExpanded.add(customerId);
    }
    setExpandedCustomers(newExpanded);
  };

  const openPaymentDialogForCustomer = (customerId: number) => {
    if (!canRecordPayment) {
      toast({ variant: "destructive", title: "Permission required", description: "You are not allowed to record payments." });
      return;
    }
    const firstUnpaidSale = unpaidSales.find((sale) => sale.customerId === customerId);
    setSelectedCustomerId(customerId);
    form.reset({
      saleId: firstUnpaidSale ? String(firstUnpaidSale.id) : "",
      amount: firstUnpaidSale ? String(firstUnpaidSale.balance || "") : "",
      paymentMethod: "cash",
      referenceNumber: "",
      notes: "",
    });
    setIsDialogOpen(true);
  };

  const columns = [
    {
      key: "invoiceNumber",
      header: "Invoice",
      render: (payment: PaymentWithDetails) => (
        <span className="font-medium">{payment.invoiceNumber}</span>
      ),
    },
    {
      key: "customerName",
      header: "Customer",
      hideOnMobile: true,
    },
    {
      key: "amount",
      header: "Amount",
      render: (payment: PaymentWithDetails) => (
        <span className="font-medium text-green-600 dark:text-green-400">{formatGMD(payment.amount)}</span>
      ),
    },
    {
      key: "paymentMethod",
      header: "Method",
      hideOnMobile: true,
      render: (payment: PaymentWithDetails) => (
        <Badge variant="secondary" className="no-default-hover-elevate no-default-active-elevate capitalize">
          {paymentMethodLabels[payment.paymentMethod]}
        </Badge>
      ),
    },
    {
      key: "createdAt",
      header: "Date",
      render: (payment: PaymentWithDetails) => (
        <span className="text-muted-foreground text-sm">
          {format(new Date(payment.createdAt), "MMM d, yyyy")}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments"
        description="Track and record customer payments"
      >
        {canRecordPayment && (
          <Button onClick={() => { setSelectedCustomerId(null); setIsDialogOpen(true); }} data-testid="button-record-payment">
            <Plus className="h-4 w-4 mr-2" />
            <span className="hidden sm:inline">Record Payment</span>
            <span className="sm:hidden">Record</span>
          </Button>
        )}
      </PageHeader>

      <BackDeskModuleTools moduleKey="payments" moduleLabel="Payments" tables={['payments', 'manual_debt_payments', 'supplier_payments']} />

      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 sm:h-12 sm:w-12 items-center justify-center rounded-lg bg-green-100 dark:bg-green-900/30">
                <DollarSign className="h-5 w-5 sm:h-6 sm:w-6 text-green-600 dark:text-green-400" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-muted-foreground truncate">Total Collected</p>
                <p className="text-lg sm:text-2xl font-bold truncate" data-testid="text-total-collected">{formatGMD(totalCollected)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 sm:h-12 sm:w-12 items-center justify-center rounded-lg bg-red-100 dark:bg-red-900/30">
                <AlertCircle className="h-5 w-5 sm:h-6 sm:w-6 text-red-600 dark:text-red-400" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-muted-foreground truncate">Outstanding</p>
                <p className="text-lg sm:text-2xl font-bold truncate" data-testid="text-total-outstanding">{formatGMD(totalOutstanding)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 sm:h-12 sm:w-12 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900/30">
                <CreditCard className="h-5 w-5 sm:h-6 sm:w-6 text-blue-600 dark:text-blue-400" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-muted-foreground truncate">Payments</p>
                <p className="text-lg sm:text-2xl font-bold" data-testid="text-payment-count">{payments.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 sm:h-12 sm:w-12 items-center justify-center rounded-lg bg-yellow-100 dark:bg-yellow-900/30">
                <Users className="h-5 w-5 sm:h-6 sm:w-6 text-yellow-600 dark:text-yellow-400" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-muted-foreground truncate">Debtors</p>
                <p className="text-lg sm:text-2xl font-bold" data-testid="text-debtor-count">{customersWithOutstanding.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="payments" className="flex-1 sm:flex-none" data-testid="tab-payments">
            Payments
          </TabsTrigger>
          <TabsTrigger value="outstanding" className="flex-1 sm:flex-none" data-testid="tab-outstanding">
            Outstanding
          </TabsTrigger>
        </TabsList>

        <TabsContent value="payments" className="space-y-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search payments by customer or invoice..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
              data-testid="input-search-payments"
            />
          </div>

          {!isLoading && filteredPayments.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16">
                <CreditCard className="h-16 w-16 text-muted-foreground/50 mb-4" />
                <h3 className="text-lg font-medium mb-2">No payments found</h3>
                <p className="text-sm text-muted-foreground mb-4 text-center">
                  {search ? "Try a different search term" : "Record your first payment"}
                </p>
                {!search && canRecordPayment && (
                  <Button onClick={() => setIsDialogOpen(true)} data-testid="button-record-first-payment">
                    <Plus className="h-4 w-4 mr-2" />
                    Record Payment
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <>
              <DataTable
                data={paginatedPayments}
                columns={columns}
                isLoading={isLoading}
                getRowId={(payment) => payment.id}
                emptyMessage="No payments found"
              />

              {!isLoading && filteredPayments.length > 0 && (
                <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">Rows per page:</span>
                    <Select
                      value={paymentsPerPage.toString()}
                      onValueChange={(value) => {
                        setPaymentsPerPage(Number(value));
                        setPaymentsPage(1);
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
                      onClick={goToPrevPaymentsPage}
                      disabled={paymentsPage === 1}
                    >
                      <ChevronLeft className="h-4 w-4" />
                      Previous
                    </Button>
                    <span className="text-sm">
                      Page {paymentsPage} of {totalPaymentsPages || 1}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={goToNextPaymentsPage}
                      disabled={paymentsPage === totalPaymentsPages || totalPaymentsPages === 0}
                    >
                      Next
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="text-sm text-muted-foreground">
                    Showing {paymentsStartIndex + 1}–{Math.min(paymentsEndIndex, totalPaymentsItems)} of {totalPaymentsItems} payments
                  </div>
                </div>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="outstanding" className="space-y-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search customers by name or phone..."
              value={customerSearch}
              onChange={(e) => setCustomerSearch(e.target.value)}
              className="pl-9"
              data-testid="input-search-customers"
            />
          </div>

          {customersWithOutstanding.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16">
                <Users className="h-16 w-16 text-muted-foreground/50 mb-4" />
                <h3 className="text-lg font-medium mb-2">No outstanding balances</h3>
                <p className="text-sm text-muted-foreground text-center">
                  All customers have paid their invoices
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="space-y-3">
                {paginatedOutstanding.map((customer) => {
                  const customerSales = unpaidSales.filter((s) => s.customerId === customer.id);
                  const isExpanded = expandedCustomers.has(customer.id);

                  return (
                    <Card key={customer.id}>
                      <Collapsible open={isExpanded} onOpenChange={() => toggleCustomerExpanded(customer.id)}>
                        <CollapsibleTrigger asChild>
                          <CardContent className="p-4 cursor-pointer hover-elevate">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 flex-shrink-0">
                                  <span className="text-sm font-medium">{customer.name.charAt(0).toUpperCase()}</span>
                                </div>
                                <div className="min-w-0">
                                  <p className="font-medium truncate" data-testid={`text-customer-name-${customer.id}`}>{customer.name}</p>
                                  <p className="text-sm text-muted-foreground">{customer.phone || "No phone"}</p>
                                </div>
                              </div>
                              <div className="flex items-center gap-3 justify-between sm:justify-end">
                                <div className="text-right">
                                  <p className="text-sm text-muted-foreground">Outstanding</p>
                                  <p className="font-bold text-destructive" data-testid={`text-customer-balance-${customer.id}`}>{formatGMD(customer.currentBalance)}</p>
                                </div>
                                <div className="flex items-center gap-2">
                                  {canRecordPayment && (
                                    <Button
                                      size="sm"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openPaymentDialogForCustomer(customer.id);
                                      }}
                                      data-testid={`button-pay-${customer.id}`}
                                    >
                                      <DollarSign className="h-4 w-4 sm:mr-1" />
                                      <span className="hidden sm:inline">Pay</span>
                                    </Button>
                                  )}
                                  {isExpanded ? (
                                    <ChevronUp className="h-5 w-5 text-muted-foreground" />
                                  ) : (
                                    <ChevronDown className="h-5 w-5 text-muted-foreground" />
                                  )}
                                </div>
                              </div>
                            </div>
                          </CardContent>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <div className="px-4 pb-4 border-t pt-4">
                            <p className="text-sm font-medium mb-2">Unpaid Invoices ({customerSales.length})</p>
                            {customerSales.length === 0 ? (
                              <p className="text-sm text-muted-foreground">No unpaid invoices</p>
                            ) : (
                              <div className="space-y-2">
                                {customerSales.map((sale) => (
                                  <div key={sale.id} className="flex items-center justify-between p-2 rounded-lg bg-muted/50">
                                    <div>
                                      <p className="text-sm font-medium">{sale.invoiceNumber}</p>
                                      <p className="text-xs text-muted-foreground">
                                        {format(new Date(sale.createdAt), "MMM d, yyyy")}
                                      </p>
                                    </div>
                                    <div className="text-right">
                                      <p className="text-sm">Total: {formatGMD(sale.total)}</p>
                                      <p className="text-sm font-medium text-destructive">
                                        Due: {formatGMD(sale.balance)}
                                      </p>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </CollapsibleContent>
                      </Collapsible>
                    </Card>
                  );
                })}
              </div>

              {customersWithOutstanding.length > 0 && (
                <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">Rows per page:</span>
                    <Select
                      value={outstandingPerPage.toString()}
                      onValueChange={(value) => {
                        setOutstandingPerPage(Number(value));
                        setOutstandingPage(1);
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
                      onClick={goToPrevOutstandingPage}
                      disabled={outstandingPage === 1}
                    >
                      <ChevronLeft className="h-4 w-4" />
                      Previous
                    </Button>
                    <span className="text-sm">
                      Page {outstandingPage} of {totalOutstandingPages || 1}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={goToNextOutstandingPage}
                      disabled={outstandingPage === totalOutstandingPages || totalOutstandingPages === 0}
                    >
                      Next
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="text-sm text-muted-foreground">
                    Showing {outstandingStartIndex + 1}–{Math.min(outstandingEndIndex, totalOutstandingItems)} of {totalOutstandingItems} customers
                  </div>
                </div>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={isDialogOpen} onOpenChange={(open) => {
        setIsDialogOpen(open);
        if (!open) {
          setSelectedCustomerId(null);
        }
      }}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Record Payment</DialogTitle>
            <DialogDescription>
              {selectedCustomerId
                ? `Record a payment from ${customers.find((c) => c.id === selectedCustomerId)?.name || "customer"}`
                : "Select an invoice and record payment received"}
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit((data) => createMutation.mutate(data))}
              className="space-y-4"
            >
              <FormField
                control={form.control}
                name="saleId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Select Invoice</FormLabel>
                    <Select onValueChange={(value) => {
                        field.onChange(value);
                        const invoice = unpaidSales.find((sale) => sale.id.toString() === value);
                        if (invoice) form.setValue("amount", String(invoice.balance || ""), { shouldValidate: true });
                      }} value={field.value}>
                      <FormControl>
                        <SelectTrigger data-testid="select-sale">
                          <SelectValue placeholder="Choose an invoice" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {(selectedCustomerId ? customerUnpaidSales : unpaidSales).map((sale) => (
                          <SelectItem key={sale.id} value={sale.id.toString()}>
                            {sale.invoiceNumber} - {sale.customerName} (Balance:{" "}
                            {formatGMD(sale.balance)})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {selectedSale && (
                <Card>
                  <CardContent className="p-3 space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Invoice Total:</span>
                      <span>{formatGMD(selectedSale.total)}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Already Paid:</span>
                      <span className="text-green-600 dark:text-green-400">
                        {formatGMD(parseFloat(selectedSale.total) - parseFloat(selectedSale.balance))}
                      </span>
                    </div>
                    <div className="flex justify-between font-medium border-t pt-2">
                      <span>Outstanding Balance:</span>
                      <span className="text-destructive">{formatGMD(selectedSale.balance)}</span>
                    </div>
                  </CardContent>
                </Card>
              )}

              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Amount (GMD)</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        min="0.01"
                        max={selectedSale ? String(selectedSale.balance) : undefined}
                        data-testid="input-amount"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      Enter partial or full payment amount
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {selectedSale && form.watch("amount") && (
                <div className="p-3 rounded-lg bg-muted text-sm">
                  {parseFloat(form.watch("amount") || "0") < parseFloat(selectedSale.balance) ? (
                    <p className="text-yellow-600 dark:text-yellow-400">
                      Partial payment: {formatGMD(parseFloat(selectedSale.balance) - parseFloat(form.watch("amount") || "0"))} will remain outstanding
                    </p>
                  ) : parseFloat(form.watch("amount") || "0") === parseFloat(selectedSale.balance) ? (
                    <p className="text-green-600 dark:text-green-400">
                      This will fully settle the invoice
                    </p>
                  ) : (
                    <p className="text-yellow-600 dark:text-yellow-400">
                      Amount exceeds balance. Please enter {formatGMD(selectedSale.balance)} or less.
                    </p>
                  )}
                </div>
              )}

              <FormField
                control={form.control}
                name="paymentMethod"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Payment Method</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger data-testid="select-method">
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
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="referenceNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Reference Number (Optional)</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Transaction ID or receipt number"
                        data-testid="input-reference"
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
                    <FormLabel>Notes (Optional)</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Additional notes..."
                        className="resize-none"
                        data-testid="input-notes"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsDialogOpen(false)}
                  data-testid="button-cancel"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={!canRecordPayment || createMutation.isPending || (!!selectedSale && Number(form.watch("amount") || "0") > Number(selectedSale.balance || "0"))}
                  data-testid="button-submit-payment"
                >
                  {createMutation.isPending && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  {selectedSale && Number(form.watch("amount") || "0") > Number(selectedSale.balance || "0")
                    ? "Amount Too High"
                    : "Record Payment"}
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}