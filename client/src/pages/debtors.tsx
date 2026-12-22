import React, { useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { format } from "date-fns";
import {
  Plus,
  Search,
  Filter,
  Wallet,
  Users,
  Phone,
  Mail,
  AlertCircle,
  Loader2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  FileText,
  HandCoins,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/page-header";
import { BackDeskModuleTools } from "@/components/backdesk-module-tools";
import { formatGMD } from "@/components/currency-display";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface DebtorInfo {
  id: number;
  name: string;
  type: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  currentBalance: string;
  creditLimit?: string | null;
  outstandingInvoices: number;
  totalSalesOnCredit: string;
  totalPaid: string;
  lastSaleDate?: string | Date | null;
}

interface OutstandingSale {
  id: number;
  invoiceNumber: string;
  customerId: number;
  total: string;
  amountPaid: string;
  balance: string;
  paymentStatus: string;
  notes?: string | null;
  createdAt: string | Date;
  updatedAt?: string | Date;
}

interface CustomerPayment {
  id: number;
  saleId: number;
  customerId: number;
  amount: string;
  paymentMethod: string | null;
  referenceNumber: string | null;
  notes: string | null;
  receivedBy: number | null;
  createdAt: string | Date;
  customerName?: string;
  invoiceNumber?: string;
}

interface ManualDebt {
  id: number;
  customerId: number | null;
  debtorName: string | null;
  debtType: string;
  amount: string;
  amountPaid: string;
  balance: string;
  description: string | null;
  referenceNumber: string | null;
  dueDate: string | Date | null;
  status: string;
  isActive: boolean;
  createdBy: number | null;
  createdAt: string | Date;
  updatedAt: string | Date;
  customerName?: string | null;
  customerPhone?: string | null;
}

interface ManualDebtPayment {
  id: number;
  manualDebtId: number;
  customerId: number | null;
  amount: string;
  paymentMethod: string | null;
  referenceNumber: string | null;
  notes: string | null;
  receivedBy: number | null;
  createdAt: string | Date;
  customerName?: string | null;
  debtorName?: string | null;
  debtType?: string | null;
}

interface DebtorsResponse {
  debtors: DebtorInfo[];
  summary: {
    count: number;
    totalBalance: string;
    openInvoices: number;
    partialInvoices: number;
  };
}

const paymentMethods = [
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "mobile_money", label: "Mobile Money" },
  { value: "cheque", label: "Cheque" },
];


const manualDebtTypes = [
  { value: "cash_loan", label: "Cash Loan" },
  { value: "product_loan", label: "Product Loan" },
  { value: "advance", label: "Advance" },
  { value: "salary_advance", label: "Salary Advance" },
  { value: "transport", label: "Transport" },
  { value: "misc", label: "Miscellaneous" },
];

function formatDateSafe(value: string | Date | null | undefined) {
  if (!value) return "-";

  const date =
    value instanceof Date ? value : new Date(String(value).replace(" ", "T"));

  if (Number.isNaN(date.getTime())) return String(value);

  return format(date, "MMM d, yyyy");
}

const paymentSchema = z.object({
  customerId: z.string().min(1, "Customer is required"),
  saleId: z.string().min(1, "Invoice is required"),
  amount: z.string().min(1, "Amount is required"),
  paymentMethod: z.string().min(1, "Payment method is required"),
  referenceNumber: z.string().optional(),
  notes: z.string().optional(),
});

const manualDebtSchema = z
  .object({
    customerId: z.string().optional(),
    debtorName: z.string().optional(),
    debtType: z.string().min(1, "Debt type is required"),
    amount: z.string().min(1, "Amount is required"),
    description: z.string().optional(),
    referenceNumber: z.string().optional(),
    dueDate: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.customerId && !data.debtorName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Select a customer or enter debtor name",
        path: ["debtorName"],
      });
    }
  });

const manualDebtPaymentSchema = z.object({
  manualDebtId: z.string().min(1, "Manual debt is required"),
  customerId: z.string().optional(),
  amount: z.string().min(1, "Amount is required"),
  paymentMethod: z.string().min(1, "Payment method is required"),
  referenceNumber: z.string().optional(),
  notes: z.string().optional(),
});

type PaymentForm = z.infer<typeof paymentSchema>;
type ManualDebtForm = z.infer<typeof manualDebtSchema>;
type ManualDebtPaymentForm = z.infer<typeof manualDebtPaymentSchema>;

export default function DebtorsPage() {
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isManualDebtDialogOpen, setIsManualDebtDialogOpen] = useState(false);
  const [isManualDebtPaymentDialogOpen, setIsManualDebtPaymentDialogOpen] =
    useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [manualDebtSearchTerm, setManualDebtSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"highest" | "lowest" | "name">("highest");
  const [expandedDebtor, setExpandedDebtor] = useState<number | null>(null);
  const [selectedManualDebt, setSelectedManualDebt] = useState<ManualDebt | null>(
    null
  );

  // Pagination state for sales debtors table
  const [salesDebtorsPage, setSalesDebtorsPage] = useState(1);
  const [salesDebtorsPerPage, setSalesDebtorsPerPage] = useState(10);

  // Pagination state for manual debts table
  const [manualDebtsPage, setManualDebtsPage] = useState(1);
  const [manualDebtsPerPage, setManualDebtsPerPage] = useState(10);

  const { data: debtorsData, isLoading } = useQuery<DebtorsResponse>({
    queryKey: ["/api/debtors"],
  });

  const { data: allPayments = [] } = useQuery<CustomerPayment[]>({
    queryKey: ["/api/customer-payments"],
  });

  const { data: manualDebts = [] } = useQuery<ManualDebt[]>({
    queryKey: ["/api/manual-debts"],
  });

  const { data: manualDebtPayments = [] } = useQuery<ManualDebtPayment[]>({
    queryKey: ["/api/manual-debt-payments"],
  });

  const { data: outstandingSales = [] } = useQuery<OutstandingSale[]>({
    queryKey: ["/api/debtors", expandedDebtor, "sales"],
    queryFn: async () => {
      if (!expandedDebtor) return [];
      const res = await fetch(`/api/debtors/${expandedDebtor}/sales`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch debtor invoices");
      return res.json();
    },
    enabled: !!expandedDebtor,
  });

  const debtors = debtorsData?.debtors || [];
  const summary = debtorsData?.summary || {
    count: 0,
    totalBalance: "0",
    openInvoices: 0,
    partialInvoices: 0,
  };

  const form = useForm<PaymentForm>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      customerId: "",
      saleId: "",
      amount: "",
      paymentMethod: "",
      referenceNumber: "",
      notes: "",
    },
  });

  const manualDebtForm = useForm<ManualDebtForm>({
    resolver: zodResolver(manualDebtSchema),
    defaultValues: {
      customerId: "",
      debtorName: "",
      debtType: "",
      amount: "",
      description: "",
      referenceNumber: "",
      dueDate: "",
    },
  });

  const manualDebtPaymentForm = useForm<ManualDebtPaymentForm>({
    resolver: zodResolver(manualDebtPaymentSchema),
    defaultValues: {
      manualDebtId: "",
      customerId: "",
      amount: "",
      paymentMethod: "",
      referenceNumber: "",
      notes: "",
    },
  });

  const watchedCustomerId = form.watch("customerId");
  const watchedSaleId = form.watch("saleId");
  const watchedAmount = form.watch("amount");

  const selectedInvoiceOptions = useMemo(() => {
    if (!watchedCustomerId) return [];
    const customerId = parseInt(watchedCustomerId, 10);
    if (expandedDebtor === customerId) return outstandingSales;
    return [];
  }, [watchedCustomerId, outstandingSales, expandedDebtor]);

  const selectedInvoice = useMemo(() => {
    return selectedInvoiceOptions.find((s) => s.id.toString() === watchedSaleId) || null;
  }, [selectedInvoiceOptions, watchedSaleId]);

  const invoiceBalance = parseFloat(selectedInvoice?.balance || "0") || 0;
  const paymentPreviewAmount = parseFloat(watchedAmount || "0") || 0;
  const remainingAfterPayment = Math.max(0, invoiceBalance - paymentPreviewAmount);

  const createMutation = useMutation({
    mutationFn: async (data: PaymentForm) => {
      const invoice = selectedInvoiceOptions.find((s) => s.id.toString() === data.saleId);

      if (!invoice) {
        throw new Error("Selected invoice not found");
      }

      const amount = parseFloat(data.amount || "0");
      const currentBalance = parseFloat(invoice.balance || "0") || 0;

      if (!amount || amount <= 0) {
        throw new Error("Payment amount must be greater than 0");
      }

      if (amount > currentBalance) {
        throw new Error(`Payment exceeds invoice balance of ${formatGMD(currentBalance)}`);
      }

      const res = await apiRequest("POST", "/api/payments", {
        saleId: parseInt(data.saleId, 10),
        customerId: parseInt(data.customerId, 10),
        amount,
        paymentMethod: data.paymentMethod,
        referenceNumber: data.referenceNumber,
        notes: data.notes,
      });

      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/debtors"] });
      queryClient.invalidateQueries({ queryKey: ["/api/customer-payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payments"] });
      if (expandedDebtor) {
        queryClient.invalidateQueries({
          queryKey: ["/api/debtors", expandedDebtor, "sales"],
        });
      }

      form.reset({
        customerId: "",
        saleId: "",
        amount: "",
        paymentMethod: "",
        referenceNumber: "",
        notes: "",
      });
      setIsDialogOpen(false);

      toast({ title: "Customer payment recorded successfully" });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to record payment",
        description: error.message,
      });
    },
  });

  const createManualDebtMutation = useMutation({
    mutationFn: async (data: ManualDebtForm) => {
      const amount = parseFloat(data.amount || "0");
      if (!amount || amount <= 0) {
        throw new Error("Amount must be greater than 0");
      }

      const payload = {
        customerId: data.customerId ? parseInt(data.customerId, 10) : null,
        debtorName: data.debtorName || null,
        debtType: data.debtType,
        amount,
        description: data.description || null,
        referenceNumber: data.referenceNumber || null,
        dueDate: data.dueDate ? new Date(data.dueDate).toISOString() : null,
      };

      const res = await apiRequest("POST", "/api/manual-debts", payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/manual-debts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/debtors"] });
      manualDebtForm.reset({
        customerId: "",
        debtorName: "",
        debtType: "",
        amount: "",
        description: "",
        referenceNumber: "",
        dueDate: "",
      });
      setIsManualDebtDialogOpen(false);
      toast({ title: "Manual debt added successfully" });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to add manual debt",
        description: error.message,
      });
    },
  });

  const createManualDebtPaymentMutation = useMutation({
    mutationFn: async (data: ManualDebtPaymentForm) => {
      const amount = parseFloat(data.amount || "0");
      if (!amount || amount <= 0) {
        throw new Error("Amount must be greater than 0");
      }

      const payload = {
        manualDebtId: parseInt(data.manualDebtId, 10),
        customerId: data.customerId ? parseInt(data.customerId, 10) : null,
        amount,
        paymentMethod: data.paymentMethod,
        referenceNumber: data.referenceNumber || null,
        notes: data.notes || null,
      };

      const res = await apiRequest("POST", "/api/manual-debt-payments", payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/manual-debt-payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/manual-debts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/debtors"] });
      manualDebtPaymentForm.reset({
        manualDebtId: "",
        customerId: "",
        amount: "",
        paymentMethod: "",
        referenceNumber: "",
        notes: "",
      });
      setIsManualDebtPaymentDialogOpen(false);
      setSelectedManualDebt(null);
      toast({ title: "Manual debt payment recorded successfully" });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to record payment",
        description: error.message,
      });
    },
  });

  const filteredDebtors = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();

    let data = debtors.filter((d) => {
      const balance = parseFloat(d.currentBalance || "0") || 0;
      const status = balance >= 10000 ? "high" : balance > 0 ? "active" : "zero";

      if (statusFilter !== "all" && status !== statusFilter) {
        return false;
      }

      if (!term) return true;

      return (
        d.name.toLowerCase().includes(term) ||
        (d.contactPerson && d.contactPerson.toLowerCase().includes(term)) ||
        (d.phone && d.phone.toLowerCase().includes(term)) ||
        (d.email && d.email.toLowerCase().includes(term))
      );
    });

    data = [...data].sort((a, b) => {
      const balanceA = parseFloat(a.currentBalance || "0") || 0;
      const balanceB = parseFloat(b.currentBalance || "0") || 0;

      if (sortBy === "highest") return balanceB - balanceA;
      if (sortBy === "lowest") return balanceA - balanceB;
      return a.name.localeCompare(b.name);
    });

    return data;
  }, [debtors, searchTerm, statusFilter, sortBy]);

  // Pagination for sales debtors
  const totalSalesDebtors = filteredDebtors.length;
  const totalSalesDebtorsPages = Math.ceil(totalSalesDebtors / salesDebtorsPerPage);
  const salesDebtorsStartIndex = (salesDebtorsPage - 1) * salesDebtorsPerPage;
  const salesDebtorsEndIndex = salesDebtorsStartIndex + salesDebtorsPerPage;
  const paginatedSalesDebtors = filteredDebtors.slice(salesDebtorsStartIndex, salesDebtorsEndIndex);

  // Reset sales debtors page when search/filter/sort changes
  React.useEffect(() => {
    setSalesDebtorsPage(1);
  }, [searchTerm, statusFilter, sortBy]);

  const goToPrevSalesDebtorsPage = () => setSalesDebtorsPage((p) => Math.max(p - 1, 1));
  const goToNextSalesDebtorsPage = () => setSalesDebtorsPage((p) => Math.min(p + 1, totalSalesDebtorsPages));

  const filteredManualDebts = useMemo(() => {
    const term = manualDebtSearchTerm.trim().toLowerCase();

    let data = manualDebts.filter((d) => {
      const balance = parseFloat(d.balance || "0") || 0;
      const status = balance >= 10000 ? "high" : balance > 0 ? "active" : "zero";

      if (statusFilter !== "all" && status !== statusFilter) {
        return false;
      }

      if (!term) return true;

      return (
        String(d.customerName || d.debtorName || "")
          .toLowerCase()
          .includes(term) ||
        String(d.description || "")
          .toLowerCase()
          .includes(term) ||
        String(d.referenceNumber || "")
          .toLowerCase()
          .includes(term) ||
        String(d.debtType || "")
          .toLowerCase()
          .includes(term)
      );
    });

    data = [...data].sort((a, b) => {
      const balanceA = parseFloat(a.balance || "0") || 0;
      const balanceB = parseFloat(b.balance || "0") || 0;

      if (sortBy === "highest") return balanceB - balanceA;
      if (sortBy === "lowest") return balanceA - balanceB;

      const nameA = String(a.customerName || a.debtorName || "");
      const nameB = String(b.customerName || b.debtorName || "");
      return nameA.localeCompare(nameB);
    });

    return data;
  }, [manualDebts, manualDebtSearchTerm, statusFilter, sortBy]);

  // Pagination for manual debts
  const totalManualDebts = filteredManualDebts.length;
  const totalManualDebtsPages = Math.ceil(totalManualDebts / manualDebtsPerPage);
  const manualDebtsStartIndex = (manualDebtsPage - 1) * manualDebtsPerPage;
  const manualDebtsEndIndex = manualDebtsStartIndex + manualDebtsPerPage;
  const paginatedManualDebts = filteredManualDebts.slice(manualDebtsStartIndex, manualDebtsEndIndex);

  // Reset manual debts page when manual search or filter changes
  React.useEffect(() => {
    setManualDebtsPage(1);
  }, [manualDebtSearchTerm, statusFilter, sortBy]);

  const goToPrevManualDebtsPage = () => setManualDebtsPage((p) => Math.max(p - 1, 1));
  const goToNextManualDebtsPage = () => setManualDebtsPage((p) => Math.min(p + 1, totalManualDebtsPages));

  const getPaymentsForCustomer = (customerId: number) => {
    return [...allPayments]
      .filter((p) => p.customerId === customerId)
      .sort(
        (a, b) =>
          new Date(String(b.createdAt).replace(" ", "T")).getTime() -
          new Date(String(a.createdAt).replace(" ", "T")).getTime()
      );
  };

  const getManualPaymentsForDebt = (manualDebtId: number) => {
    return [...manualDebtPayments]
      .filter((p) => p.manualDebtId === manualDebtId)
      .sort(
        (a, b) =>
          new Date(String(b.createdAt).replace(" ", "T")).getTime() -
          new Date(String(a.createdAt).replace(" ", "T")).getTime()
      );
  };

  const openPaymentDialog = (debtor?: DebtorInfo, invoice?: OutstandingSale) => {
    if (debtor) {
      if (expandedDebtor !== debtor.id) {
        setExpandedDebtor(debtor.id);
      }

      form.reset({
        customerId: debtor.id.toString(),
        saleId: invoice ? invoice.id.toString() : "",
        amount: invoice ? invoice.balance : "",
        paymentMethod: "",
        referenceNumber: "",
        notes: "",
      });
    } else {
      form.reset({
        customerId: "",
        saleId: "",
        amount: "",
        paymentMethod: "",
        referenceNumber: "",
        notes: "",
      });
    }

    setIsDialogOpen(true);
  };

  const openManualDebtPaymentDialog = (debt: ManualDebt) => {
    setSelectedManualDebt(debt);
    manualDebtPaymentForm.reset({
      manualDebtId: debt.id.toString(),
      customerId: debt.customerId ? debt.customerId.toString() : "",
      amount: debt.balance,
      paymentMethod: "",
      referenceNumber: "",
      notes: "",
    });
    setIsManualDebtPaymentDialogOpen(true);
  };

  const manualDebtTotalOutstanding = filteredManualDebts.reduce(
    (sum, debt) => sum + (parseFloat(debt.balance || "0") || 0),
    0
  );

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Debtors"
        description="Track customers who owe the business and receive repayments"
        action={{
          label: "Add Manual Debt",
          onClick: () => setIsManualDebtDialogOpen(true),
          icon: Plus,
        }}
      />
      <BackDeskModuleTools moduleKey="debtors" moduleLabel="Debtors" tables={['manual_debts', 'manual_debt_payments', 'customers']} />

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => openPaymentDialog()}>
          <CreditCard className="mr-2 h-4 w-4" />
          Receive Sales Payment
        </Button>
        <Button variant="outline" onClick={() => setIsManualDebtDialogOpen(true)}>
          <Plus className="mr-2 h-4 w-4" />
          Add Manual Debt
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex items-center justify-between py-5">
            <div>
              <p className="text-sm text-muted-foreground">Total Receivable</p>
              <p className="text-2xl font-semibold text-destructive">
                {formatGMD(summary.totalBalance)}
              </p>
            </div>
            <Wallet className="h-8 w-8 text-muted-foreground/70" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between py-5">
            <div>
              <p className="text-sm text-muted-foreground">Active Debtors</p>
              <p className="text-2xl font-semibold">{summary.count}</p>
            </div>
            <Users className="h-8 w-8 text-muted-foreground/70" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between py-5">
            <div>
              <p className="text-sm text-muted-foreground">Open Invoices</p>
              <p className="text-2xl font-semibold">{summary.openInvoices}</p>
            </div>
            <FileText className="h-8 w-8 text-muted-foreground/70" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between py-5">
            <div>
              <p className="text-sm text-muted-foreground">Manual Debt Balance</p>
              <p className="text-2xl font-semibold text-destructive">
                {formatGMD(manualDebtTotalOutstanding)}
              </p>
            </div>
            <HandCoins className="h-8 w-8 text-muted-foreground/70" />
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search debtors by customer, contact, phone, or email..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9"
          />
        </div>

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-[200px]">
            <Filter className="mr-2 h-4 w-4" />
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Debtors</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="high">High Balance (10k+)</SelectItem>
            <SelectItem value="zero">Zero Balance</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={sortBy}
          onValueChange={(value: "highest" | "lowest" | "name") => setSortBy(value)}
        >
          <SelectTrigger className="w-full sm:w-[200px]">
            <SelectValue placeholder="Sort by" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="highest">Highest Balance</SelectItem>
            <SelectItem value="lowest">Lowest Balance</SelectItem>
            <SelectItem value="name">Name</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {filteredDebtors.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Wallet className="mb-4 h-16 w-16 text-muted-foreground/50" />
            <h3 className="mb-2 text-lg font-medium">No sales debtors found</h3>
            <p className="mb-4 text-sm text-muted-foreground">
              Customers with outstanding sales balances will appear here.
            </p>
            <Button asChild variant="outline">
              <Link href="/sales">Go to Sales</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="border-b px-4 py-3">
              <h3 className="font-semibold">Sales Debtors</h3>
              <p className="text-sm text-muted-foreground">
                Customers with outstanding balances from sales
              </p>
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Customer</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                    <TableHead className="text-center">Invoices</TableHead>
                    <TableHead className="text-center">Actions</TableHead>
                    <TableHead className="text-center">History</TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {paginatedSalesDebtors.map((debtor) => {
                    const balance = parseFloat(debtor.currentBalance || "0") || 0;
                    const paymentHistory = getPaymentsForCustomer(debtor.id);
                    const isExpanded = expandedDebtor === debtor.id;

                    return (
                      <React.Fragment key={debtor.id}>
                        <TableRow>
                          <TableCell className="min-w-[240px]">
                            <div className="flex flex-col gap-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium">{debtor.name}</span>
                                <Badge
                                  variant={balance >= 10000 ? "destructive" : "secondary"}
                                  className="capitalize"
                                >
                                  {debtor.type}
                                </Badge>
                              </div>
                              {debtor.email && (
                                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                                  <Mail className="h-3.5 w-3.5" />
                                  <span>{debtor.email}</span>
                                </div>
                              )}
                            </div>
                          </TableCell>

                          <TableCell>
                            {debtor.contactPerson ? debtor.contactPerson : "-"}
                          </TableCell>

                          <TableCell>
                            {debtor.phone ? (
                              <div className="flex items-center gap-2">
                                <Phone className="h-4 w-4 text-muted-foreground" />
                                <span>{debtor.phone}</span>
                              </div>
                            ) : (
                              "-"
                            )}
                          </TableCell>

                          <TableCell className="text-right">
                            <span
                              className={`font-semibold ${
                                balance >= 10000 ? "text-destructive" : "text-red-600"
                              }`}
                            >
                              {formatGMD(balance)}
                            </span>
                          </TableCell>

                          <TableCell className="text-center">
                            <span className="font-medium">{debtor.outstandingInvoices}</span>
                          </TableCell>

                          <TableCell>
                            <div className="flex justify-center">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => openPaymentDialog(debtor)}
                              >
                                <CreditCard className="mr-1 h-4 w-4" />
                                Receive
                              </Button>
                            </div>
                          </TableCell>

                          <TableCell className="text-center">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                setExpandedDebtor(isExpanded ? null : debtor.id)
                              }
                            >
                              {isExpanded ? (
                                <ChevronUp className="mr-1 h-4 w-4" />
                              ) : (
                                <ChevronDown className="mr-1 h-4 w-4" />
                              )}
                              {isExpanded ? "Hide" : "Show"}
                            </Button>
                          </TableCell>
                        </TableRow>

                        {isExpanded && (
                          <TableRow>
                            <TableCell colSpan={7} className="bg-muted/20">
                              <div className="space-y-6 py-3">
                                <div>
                                  <h4 className="mb-3 text-sm font-medium">
                                    Outstanding Invoices
                                  </h4>

                                  {outstandingSales.length === 0 ? (
                                    <p className="text-sm text-muted-foreground">
                                      No outstanding invoices.
                                    </p>
                                  ) : (
                                    <div className="overflow-x-auto rounded-md border bg-background">
                                      <Table>
                                        <TableHeader>
                                          <TableRow>
                                            <TableHead>Invoice</TableHead>
                                            <TableHead>Date</TableHead>
                                            <TableHead>Total</TableHead>
                                            <TableHead>Paid</TableHead>
                                            <TableHead>Balance</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead>Action</TableHead>
                                          </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                          {outstandingSales.map((sale) => (
                                            <TableRow key={sale.id}>
                                              <TableCell>{sale.invoiceNumber}</TableCell>
                                              <TableCell>{formatDateSafe(sale.createdAt)}</TableCell>
                                              <TableCell>{formatGMD(sale.total)}</TableCell>
                                              <TableCell>{formatGMD(sale.amountPaid)}</TableCell>
                                              <TableCell className="font-medium text-destructive">
                                                {formatGMD(sale.balance)}
                                              </TableCell>
                                              <TableCell className="capitalize">
                                                {sale.paymentStatus}
                                              </TableCell>
                                              <TableCell>
                                                <Button
                                                  size="sm"
                                                  variant="outline"
                                                  onClick={() => openPaymentDialog(debtor, sale)}
                                                >
                                                  Receive Payment
                                                </Button>
                                              </TableCell>
                                            </TableRow>
                                          ))}
                                        </TableBody>
                                      </Table>
                                    </div>
                                  )}
                                </div>

                                <div>
                                  <h4 className="mb-3 text-sm font-medium">Payment History</h4>

                                  {paymentHistory.length === 0 ? (
                                    <p className="text-sm text-muted-foreground">
                                      No payment history yet.
                                    </p>
                                  ) : (
                                    <div className="overflow-x-auto rounded-md border bg-background">
                                      <Table>
                                        <TableHeader>
                                          <TableRow>
                                            <TableHead>Date</TableHead>
                                            <TableHead>Invoice</TableHead>
                                            <TableHead>Amount</TableHead>
                                            <TableHead>Method</TableHead>
                                            <TableHead>Reference</TableHead>
                                            <TableHead>Notes</TableHead>
                                          </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                          {paymentHistory.map((payment) => (
                                            <TableRow key={payment.id}>
                                              <TableCell>
                                                {formatDateSafe(payment.createdAt)}
                                              </TableCell>
                                              <TableCell>{payment.invoiceNumber || "-"}</TableCell>
                                              <TableCell>{formatGMD(payment.amount)}</TableCell>
                                              <TableCell className="capitalize">
                                                {payment.paymentMethod
                                                  ? payment.paymentMethod.replace(/_/g, " ")
                                                  : "-"}
                                              </TableCell>
                                              <TableCell>
                                                {payment.referenceNumber || "-"}
                                              </TableCell>
                                              <TableCell>{payment.notes || "-"}</TableCell>
                                            </TableRow>
                                          ))}
                                        </TableBody>
                                      </Table>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            {filteredDebtors.length > 0 && (
              <div className="border-t px-4 py-3 flex flex-col items-center justify-between gap-4 sm:flex-row">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">Rows per page:</span>
                  <Select
                    value={salesDebtorsPerPage.toString()}
                    onValueChange={(value) => {
                      setSalesDebtorsPerPage(Number(value));
                      setSalesDebtorsPage(1);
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
                    onClick={goToPrevSalesDebtorsPage}
                    disabled={salesDebtorsPage === 1}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Previous
                  </Button>
                  <span className="text-sm">
                    Page {salesDebtorsPage} of {totalSalesDebtorsPages || 1}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={goToNextSalesDebtorsPage}
                    disabled={salesDebtorsPage === totalSalesDebtorsPages || totalSalesDebtorsPages === 0}
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>

                <div className="text-sm text-muted-foreground">
                  Showing {salesDebtorsStartIndex + 1}–{Math.min(salesDebtorsEndIndex, totalSalesDebtors)} of {totalSalesDebtors} debtors
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-0">
          <div className="border-b px-4 py-3">
            <h3 className="font-semibold">Manual Debts</h3>
            <p className="text-sm text-muted-foreground">
              Loans, advances, and other non-sale debts
            </p>
          </div>

          <div className="p-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search manual debts by name, description, reference, or type..."
                value={manualDebtSearchTerm}
                onChange={(e) => setManualDebtSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Debtor</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Due Date</TableHead>
                  <TableHead className="text-center">Actions</TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {paginatedManualDebts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                      No manual debts found
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedManualDebts.map((debt) => {
                    const balance = parseFloat(debt.balance || "0") || 0;
                    const paid = parseFloat(debt.amountPaid || "0") || 0;
                    const debtPayments = getManualPaymentsForDebt(debt.id);

                    return (
                      <React.Fragment key={debt.id}>
                        <TableRow>
                          <TableCell className="min-w-[220px]">
                            <div className="flex flex-col gap-1">
                              <span className="font-medium">
                                {debt.customerName || debt.debtorName || "-"}
                              </span>
                              {debt.customerPhone && (
                                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                                  <Phone className="h-3.5 w-3.5" />
                                  <span>{debt.customerPhone}</span>
                                </div>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="capitalize">
                            {String(debt.debtType || "").replace(/_/g, " ")}
                          </TableCell>

                          <TableCell>{debt.description || "-"}</TableCell>

                          <TableCell className="text-right">
                            {formatGMD(debt.amount)}
                          </TableCell>

                          <TableCell className="text-right">{formatGMD(paid)}</TableCell>

                          <TableCell className="text-right">
                            <span className="font-medium text-destructive">
                              {formatGMD(balance)}
                            </span>
                          </TableCell>

                          <TableCell>
                            <Badge
                              variant={
                                debt.status === "paid"
                                  ? "secondary"
                                  : debt.status === "partial"
                                    ? "outline"
                                    : "destructive"
                              }
                              className="capitalize"
                            >
                              {debt.status}
                            </Badge>
                          </TableCell>

                          <TableCell>{formatDateSafe(debt.dueDate)}</TableCell>

                          <TableCell>
                            <div className="flex flex-wrap items-center justify-center gap-2">
                              {balance > 0 && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openManualDebtPaymentDialog(debt)}
                                >
                                  Receive
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setSelectedManualDebt(
                                    selectedManualDebt?.id === debt.id ? null : debt
                                  )
                                }
                              >
                                {selectedManualDebt?.id === debt.id ? "Hide" : "Show"}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>

                        {selectedManualDebt?.id === debt.id && (
                          <TableRow>
                            <TableCell colSpan={9} className="bg-muted/20">
                              <div className="py-3">
                                <h4 className="mb-3 text-sm font-medium">
                                  Manual Debt Payment History
                                </h4>

                                {debtPayments.length === 0 ? (
                                  <p className="text-sm text-muted-foreground">
                                    No payments recorded yet.
                                  </p>
                                ) : (
                                  <div className="overflow-x-auto rounded-md border bg-background">
                                    <Table>
                                      <TableHeader>
                                        <TableRow>
                                          <TableHead>Date</TableHead>
                                          <TableHead>Amount</TableHead>
                                          <TableHead>Method</TableHead>
                                          <TableHead>Reference</TableHead>
                                          <TableHead>Notes</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {debtPayments.map((payment) => (
                                          <TableRow key={payment.id}>
                                            <TableCell>
                                              {formatDateSafe(payment.createdAt)}
                                            </TableCell>
                                            <TableCell>{formatGMD(payment.amount)}</TableCell>
                                            <TableCell className="capitalize">
                                              {payment.paymentMethod
                                                ? payment.paymentMethod.replace(/_/g, " ")
                                                : "-"}
                                            </TableCell>
                                            <TableCell>
                                              {payment.referenceNumber || "-"}
                                            </TableCell>
                                            <TableCell>{payment.notes || "-"}</TableCell>
                                          </TableRow>
                                        ))}
                                      </TableBody>
                                    </Table>
                                  </div>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
          {filteredManualDebts.length > 0 && (
            <div className="border-t px-4 py-3 flex flex-col items-center justify-between gap-4 sm:flex-row">
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">Rows per page:</span>
                <Select
                  value={manualDebtsPerPage.toString()}
                  onValueChange={(value) => {
                    setManualDebtsPerPage(Number(value));
                    setManualDebtsPage(1);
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
                  onClick={goToPrevManualDebtsPage}
                  disabled={manualDebtsPage === 1}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Previous
                </Button>
                <span className="text-sm">
                  Page {manualDebtsPage} of {totalManualDebtsPages || 1}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={goToNextManualDebtsPage}
                  disabled={manualDebtsPage === totalManualDebtsPages || totalManualDebtsPages === 0}
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>

              <div className="text-sm text-muted-foreground">
                Showing {manualDebtsStartIndex + 1}–{Math.min(manualDebtsEndIndex, totalManualDebts)} of {totalManualDebts} manual debts
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Receive Debtor Payment</DialogTitle>
            <DialogDescription>
              Record a payment received from a customer and reduce the outstanding invoice balance.
            </DialogDescription>
          </DialogHeader>

          <Form {...form}>
            <form
              onSubmit={form.handleSubmit((data) => createMutation.mutate(data))}
              className="space-y-4"
            >
              <FormField
                control={form.control}
                name="customerId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Debtor Customer</FormLabel>
                    <Select
                      onValueChange={(value) => {
                        field.onChange(value);
                        form.setValue("saleId", "");
                        const customerId = parseInt(value, 10);
                        setExpandedDebtor(customerId);
                      }}
                      value={field.value}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select customer" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {debtors.map((debtor) => (
                          <SelectItem key={debtor.id} value={debtor.id.toString()}>
                            {debtor.name} — {formatGMD(debtor.currentBalance)}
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
                name="saleId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Outstanding Invoice</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select invoice" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {selectedInvoiceOptions.length === 0 ? (
                          <div className="px-3 py-2 text-sm text-muted-foreground">
                            Select a customer with open invoices
                          </div>
                        ) : (
                          selectedInvoiceOptions.map((sale) => (
                            <SelectItem key={sale.id} value={sale.id.toString()}>
                              {sale.invoiceNumber} — Balance {formatGMD(sale.balance)}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {selectedInvoice && (
                <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Invoice Balance</span>
                    <span className="font-medium text-destructive">
                      {formatGMD(invoiceBalance)}
                    </span>
                  </div>
                  <div className="mt-2 flex justify-between">
                    <span className="text-muted-foreground">After Payment</span>
                    <span className="font-medium">{formatGMD(remainingAfterPayment)}</span>
                  </div>
                </div>
              )}

              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Amount (GMD)</FormLabel>
                    <FormControl>
                      <Input type="number" step="0.01" placeholder="0.00" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="paymentMethod"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Payment Method</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select method" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {paymentMethods.map((method) => (
                          <SelectItem key={method.value} value={method.value}>
                            {method.label}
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
                name="referenceNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Reference Number (Optional)</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Transaction ID, receipt number, etc."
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
                        placeholder="Add any notes about this payment..."
                        className="resize-none"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  Save Payment
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Dialog open={isManualDebtDialogOpen} onOpenChange={setIsManualDebtDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Manual Debt</DialogTitle>
            <DialogDescription>
              Record a non-sale debt like a loan, advance, or other receivable.
            </DialogDescription>
          </DialogHeader>

          <Form {...manualDebtForm}>
            <form
              onSubmit={manualDebtForm.handleSubmit((data) =>
                createManualDebtMutation.mutate(data)
              )}
              className="space-y-4"
            >
              <FormField
                control={manualDebtForm.control}
                name="customerId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Customer (Optional)</FormLabel>
                    <Select
                      onValueChange={(value) => {
                        field.onChange(value);
                        if (value) {
                          manualDebtForm.setValue("debtorName", "");
                        }
                      }}
                      value={field.value}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select customer" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {debtors.map((debtor) => (
                          <SelectItem key={debtor.id} value={debtor.id.toString()}>
                            {debtor.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={manualDebtForm.control}
                name="debtorName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Debtor Name</FormLabel>
                    <FormControl>
                      <Input placeholder="Enter debtor name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={manualDebtForm.control}
                name="debtType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Debt Type</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select debt type" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {manualDebtTypes.map((type) => (
                          <SelectItem key={type.value} value={type.value}>
                            {type.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={manualDebtForm.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Amount</FormLabel>
                    <FormControl>
                      <Input type="number" step="0.01" placeholder="0.00" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={manualDebtForm.control}
                name="dueDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Due Date (Optional)</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={manualDebtForm.control}
                name="referenceNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Reference Number</FormLabel>
                    <FormControl>
                      <Input placeholder="Reference" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={manualDebtForm.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Description</FormLabel>
                    <FormControl>
                      <Textarea placeholder="Reason for this debt..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsManualDebtDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={createManualDebtMutation.isPending}>
                  {createManualDebtMutation.isPending && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  Save Manual Debt
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={isManualDebtPaymentDialogOpen}
        onOpenChange={setIsManualDebtPaymentDialogOpen}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Receive Manual Debt Payment</DialogTitle>
            <DialogDescription>
              Record a repayment for a manual debt.
            </DialogDescription>
          </DialogHeader>

          {selectedManualDebt && (
            <div className="rounded-lg border bg-muted/30 p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Debtor</span>
                <span className="font-medium">
                  {selectedManualDebt.customerName ||
                    selectedManualDebt.debtorName ||
                    "-"}
                </span>
              </div>
              <div className="mt-2 flex justify-between">
                <span className="text-muted-foreground">Outstanding Balance</span>
                <span className="font-medium text-destructive">
                  {formatGMD(selectedManualDebt.balance)}
                </span>
              </div>
            </div>
          )}

          <Form {...manualDebtPaymentForm}>
            <form
              onSubmit={manualDebtPaymentForm.handleSubmit((data) =>
                createManualDebtPaymentMutation.mutate(data)
              )}
              className="space-y-4"
            >
              <FormField
                control={manualDebtPaymentForm.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Amount</FormLabel>
                    <FormControl>
                      <Input type="number" step="0.01" placeholder="0.00" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={manualDebtPaymentForm.control}
                name="paymentMethod"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Payment Method</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select method" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {paymentMethods.map((method) => (
                          <SelectItem key={method.value} value={method.value}>
                            {method.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={manualDebtPaymentForm.control}
                name="referenceNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Reference Number</FormLabel>
                    <FormControl>
                      <Input placeholder="Reference number" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={manualDebtPaymentForm.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Notes</FormLabel>
                    <FormControl>
                      <Textarea placeholder="Notes..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsManualDebtPaymentDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={createManualDebtPaymentMutation.isPending}
                >
                  {createManualDebtPaymentMutation.isPending && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  Save Payment
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}