import { useState, useEffect, useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, subDays, startOfMonth, startOfWeek } from "date-fns";
import {
  Calendar,
  ArrowUpRight,
  ArrowDownRight,
  TrendingUp,
  FileText,
  CreditCard,
  Receipt,
  Download,
  Printer,
  AlertCircle,
  Clock,
  BarChart3,
  CheckCircle,
  XCircle,
  Save,
  RefreshCw,
  ShieldCheck,
  Eye,
  EyeOff,
  Search,
  Filter,
  ChevronDown,
  ChevronUp,
  PieChart,
  Wallet,
  CalendarDays,
  Coins,
  HandCoins,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/page-header";
import { BackDeskModuleTools } from "@/components/backdesk-module-tools";
import { DataTable } from "@/components/data-table";
import { formatGMD } from "@/components/currency-display";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { User } from "@shared/schema";

interface UserSettlement {
  user: {
    id: number;
    firstName: string;
    lastName: string;
    email: string;
  } | null;
  sales: {
    count: number;
    total: number;
    collected: number;
    outstanding: number;
  };
  payments: {
    count: number;
    total: number;
  };
  expenses: {
    count: number;
    total: number;
    approved: number;
    pending: number;
  };
  orders: {
    count: number;
    total: number;
    pending: number;
    completed: number;
  };
  netPosition: number;
  metrics?: {
    collectionRate: number;
    approvalRate: number;
    avgTransaction: number;
    outstandingPercentage: number;
    pendingPercentage: number;
  };
}

interface SettlementDetail {
  type: "sale" | "payment" | "expense" | "order";
  id: number;
  date: Date | string;
  reference: string;
  description: string;
  amount: number;
  status?: string;
}

interface ReconciliationStatus {
  salesToPayments?: {
    match?: boolean;
    salesCollected?: number;
    paymentsTotal?: number;
    difference?: number;
  };
  outstandingAmount?: number;
  expensesPending?: number;
  overallReconciled?: boolean;
}

type SettlementType = "daily" | "weekly" | "monthly";

type AdvancedSummary = {
  user: User | null;
  period: { from: string; to: string };
  totals: {
    salesTotal: number;
    amountPaidOnSales: number;
    outstanding: number;
    expensesTotal: number;
    approvedExpenses: number;
    pendingExpenses: number;
    supplierPaymentsTotal: number;
    supplierCashPayments: number;
    directDebtCollections: number;
  };
  cashAccountability: {
    openingFloat: number;
    cashSales: number;
    cashPaymentsReceived: number;
    cashExpenses: number;
    supplierCashPayments: number;
    expectedCash: number;
    totalNonCashCollections: number;
  };
  counts: {
    sales: number;
    payments: number;
    expenses: number;
    supplierPayments: number;
  };
  paymentBreakdown: Record<string, number>;
};

type SavedSettlement = {
  id: number;
  referenceNumber: string;
  settlementType: SettlementType;
  status: string;
  periodFrom: string;
  periodTo: string;
  expectedCash: string;
  actualCashCounted: string;
  cashHandedOver: string;
  variance: string;
  notes?: string | null;
};

const TrendIndicator = ({ value, suffix = "%" }: { value: number | null; suffix?: string }) => {
  if (value === null || value === undefined) return null;

  const isPositive = value > 0;
  const isNeutral = value === 0;

  return (
    <div
      className={`flex items-center text-xs font-medium ${
        isNeutral
          ? "text-muted-foreground"
          : isPositive
            ? "text-green-600 dark:text-green-400"
            : "text-red-600 dark:text-red-400"
      }`}
    >
      {isNeutral ? (
        <span className="text-muted-foreground">0{suffix}</span>
      ) : isPositive ? (
        <>
          <ArrowUpRight className="h-3 w-3 mr-0.5" />
          <span>+{value.toFixed(1)}{suffix}</span>
        </>
      ) : (
        <>
          <ArrowDownRight className="h-3 w-3 mr-0.5" />
          <span>{value.toFixed(1)}{suffix}</span>
        </>
      )}
    </div>
  );
};

const SettlementLoading = () => (
  <div className="space-y-4">
    <Card>
      <CardContent className="p-6">
        <div className="flex items-center justify-center">
          <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
          <span className="ml-2">Loading settlement data...</span>
        </div>
      </CardContent>
    </Card>
  </div>
);

const SettlementError = ({ error, onRetry }: { error: Error; onRetry: () => void }) => (
  <Alert variant="destructive" className="mb-4">
    <AlertCircle className="h-4 w-4" />
    <AlertTitle>Error Loading Settlements</AlertTitle>
    <AlertDescription className="mt-2">
      <p>{error.message}</p>
      <Button variant="outline" size="sm" onClick={onRetry} className="mt-2">
        <RefreshCw className="h-4 w-4 mr-2" />
        Retry
      </Button>
    </AlertDescription>
  </Alert>
);

const asArray = <T = any,>(value: any): T[] => {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.results)) return value.results;
  if (Array.isArray(value?.rows)) return value.rows;
  return [];
};

const safeNumber = (value: any) => Number(value || 0);

export default function SettlementsPage() {
  const { isAdmin } = useAuth();
  const { toast } = useToast();

  const [selectedUserId, setSelectedUserId] = useState<string>("all");
  const [selectedShopId, setSelectedShopId] = useState<string>(() => localStorage.getItem("activeShopId") || "all");
  const [dateFrom, setDateFrom] = useState<string>(format(subDays(new Date(), 30), "yyyy-MM-dd"));
  const [dateTo, setDateTo] = useState<string>(format(new Date(), "yyyy-MM-dd"));
  const [preset, setPreset] = useState<string>("30days");
  const [notes, setNotes] = useState<string>("");
  const [exportFormat, setExportFormat] = useState<"csv" | "pdf">("csv");
  const [showReconciliation, setShowReconciliation] = useState(false);
  const [isReconciling, setIsReconciling] = useState(false);
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [saveNotesError, setSaveNotesError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<"all" | "sale" | "payment" | "expense">("all");
  const [showComparison, setShowComparison] = useState(false);
  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());

  // Advanced settlement states
  const [settlementType, setSettlementType] = useState<SettlementType>("daily");
  const [openingFloat, setOpeningFloat] = useState("0");
  const [actualCashCounted, setActualCashCounted] = useState("0");
  const [cashHandedOver, setCashHandedOver] = useState("0");
  const [varianceReason, setVarianceReason] = useState("");
  const [approvalNotes, setApprovalNotes] = useState("");
  const [isSubmittingSettlement, setIsSubmittingSettlement] = useState(false);

  const { data: users = [] } = useQuery<User[]>({
    queryKey: ["/api/users"],
    enabled: isAdmin,
  });

  const { data: branches = [] } = useQuery<any[]>({
    queryKey: ["/api/shops"],
    enabled: isAdmin,
  });

  const { data: creditorsData } = useQuery<any[]>({
    queryKey: ["/api/creditors"],
    queryFn: async () => {
      const response = await fetch("/api/creditors", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch creditors");
      const data = await response.json();
      return data.status || data;
    },
  });

  const { data: debtorsData } = useQuery<any[]>({
    queryKey: ["/api/debtors"],
    queryFn: async () => {
      const response = await fetch("/api/debtors", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch debtors");
      const data = await response.json();
      return data.status || data;
    },
  });

  const { data: suppliersData } = useQuery<any[]>({
    queryKey: ["/api/suppliers"],
    queryFn: async () => {
      const response = await fetch("/api/suppliers", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch suppliers");
      return response.json();
    },
  });

  const { data: expensesListData } = useQuery<any[]>({
    queryKey: ["/api/expenses"],
    queryFn: async () => {
      const response = await fetch("/api/expenses", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch expenses");
      return response.json();
    },
  });


  const handleBranchChange = useCallback((value: string) => {
    setSelectedShopId(value);
    setShowReconciliation(false);
    localStorage.setItem("activeShopId", value);
    queryClient.invalidateQueries();
  }, []);

  const { data: stockMovementsData } = useQuery<any[]>({
    queryKey: ["/api/stock-movements"],
    queryFn: async () => {
      const response = await fetch("/api/stock-movements", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch stock movements");
      return response.json();
    },
  });

  const creditors = asArray<any>(creditorsData);
  const debtors = asArray<any>(debtorsData);
  const suppliers = asArray<any>(suppliersData);
  const expensesList = asArray<any>(expensesListData);
  const stockMovements = asArray<any>(stockMovementsData);

  const baseQueryParams = useMemo(() => {
    const params = new URLSearchParams();
    if (selectedUserId !== "all") params.append("userId", selectedUserId);
    if (selectedShopId !== "all") params.append("shopId", selectedShopId);
    params.append("from", dateFrom);
    params.append("to", dateTo);
    return params.toString();
  }, [selectedUserId, selectedShopId, dateFrom, dateTo]);

  const advancedQueryParams = useMemo(() => {
    const params = new URLSearchParams();
    if (selectedUserId !== "all") params.append("userId", selectedUserId);
    if (selectedShopId !== "all") params.append("shopId", selectedShopId);
    params.append("from", dateFrom);
    params.append("to", dateTo);
    params.append("settlementType", settlementType);
    params.append("openingFloat", openingFloat || "0");
    return params.toString();
  }, [selectedUserId, selectedShopId, dateFrom, dateTo, settlementType, openingFloat]);

  const {
    data: settlement,
    isLoading,
    refetch: refetchSettlement,
    error: settlementError,
  } = useQuery<UserSettlement>({
    queryKey: ["/api/settlements", selectedUserId, selectedShopId, dateFrom, dateTo],
    queryFn: async () => {
      const response = await fetch(`/api/settlements?${baseQueryParams}`, { credentials: "include" });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to fetch settlements");
      }
      return response.json();
    },
    retry: 2,
    staleTime: 30000,
  });

  const {
    data: details = [],
    isLoading: isLoadingDetails,
    error: detailsError,
  } = useQuery<SettlementDetail[]>({
    queryKey: ["/api/settlements/details", selectedUserId, selectedShopId, dateFrom, dateTo],
    queryFn: async () => {
      const response = await fetch(`/api/settlements/details?${baseQueryParams}`, { credentials: "include" });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to fetch settlement details");
      }
      return response.json();
    },
    enabled: !!settlement,
  });

  const {
    data: reconciliation,
    refetch: refetchReconciliation,
    isLoading: isLoadingReconciliation,
  } = useQuery<ReconciliationStatus>({
    queryKey: ["/api/settlements/reconcile", selectedUserId, selectedShopId, dateFrom, dateTo],
    queryFn: async () => {
      const response = await fetch(`/api/settlements/reconcile?${baseQueryParams}`, { credentials: "include" });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to fetch reconciliation status");
      }
      const data = await response.json();
      return data.status || data;
    },
    enabled: showReconciliation,
  });

  const {
    data: savedNotes,
    refetch: refetchNotes,
    isLoading: isLoadingNotes,
    error: notesError,
  } = useQuery<string>({
    queryKey: ["/api/settlements/notes", selectedUserId, selectedShopId, dateFrom, dateTo],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (selectedUserId !== "all") params.append("userId", selectedUserId);
      if (selectedShopId !== "all") params.append("shopId", selectedShopId);
      params.append("from", dateFrom);
      params.append("to", dateTo);

      const response = await fetch(`/api/settlements/notes?${params.toString()}`, {
        credentials: "include",
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to fetch notes");
      }

      const data = await response.json();
      return data.notes || "";
    },
  });

  const {
    data: advancedSummary,
    isLoading: isLoadingAdvancedSummary,
    refetch: refetchAdvancedSummary,
  } = useQuery<AdvancedSummary>({
    queryKey: ["/api/settlements/advanced-summary", advancedQueryParams],
    queryFn: async () => {
      const res = await fetch(`/api/settlements/advanced-summary?${advancedQueryParams}`, {
        credentials: "include",
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to load advanced settlement summary");
      }
      return res.json();
    },
  });

  const {
    data: savedSettlements = [],
    refetch: refetchSavedSettlements,
  } = useQuery<SavedSettlement[]>({
    queryKey: ["/api/settlements/advanced", selectedUserId, selectedShopId],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (selectedUserId !== "all") params.append("userId", selectedUserId);
      if (selectedShopId !== "all") params.append("shopId", selectedShopId);
      const res = await fetch(`/api/settlements/advanced?${params.toString()}`, {
        credentials: "include",
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to load saved settlements");
      }
      return res.json();
    },
  });

  const previousPeriodDates = useMemo(() => {
    const fromDate = new Date(dateFrom);
    const toDate = new Date(dateTo);
    const duration = toDate.getTime() - fromDate.getTime();
    const prevTo = new Date(fromDate.getTime() - 1);
    const prevFrom = new Date(prevTo.getTime() - duration);
    return {
      from: format(prevFrom, "yyyy-MM-dd"),
      to: format(prevTo, "yyyy-MM-dd"),
    };
  }, [dateFrom, dateTo]);

  const { data: previousSettlement } = useQuery<UserSettlement | null>({
    queryKey: ["/api/settlements", selectedUserId, selectedShopId, previousPeriodDates.from, previousPeriodDates.to],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (selectedUserId !== "all") params.append("userId", selectedUserId);
      if (selectedShopId !== "all") params.append("shopId", selectedShopId);
      params.append("from", previousPeriodDates.from);
      params.append("to", previousPeriodDates.to);

      const response = await fetch(`/api/settlements?${params.toString()}`, { credentials: "include" });
      if (!response.ok) return null;
      return response.json();
    },
    enabled: showComparison && !!settlement,
    staleTime: 60000,
  });

  const filteredDetails = useMemo(() => {
    return details.filter((item) => {
      const matchesType = filterType === "all" || item.type === filterType;
      const matchesSearch =
        searchQuery === "" ||
        item.reference.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.description.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesType && matchesSearch;
    });
  }, [details, filterType, searchQuery]);

  const creditorsTotal = useMemo(
    () => creditors.reduce((sum, item) => sum + safeNumber(item.currentBalance || item.remainingBalance), 0),
    [creditors],
  );

  const debtorsTotal = useMemo(
    () => debtors.reduce((sum, item) => sum + safeNumber(item.currentBalance || item.balance), 0),
    [debtors],
  );

  const expensesModuleTotal = useMemo(
    () => expensesList.reduce((sum, item) => sum + safeNumber(item.amount), 0),
    [expensesList],
  );

  const stockMovementValue = useMemo(
    () => stockMovements.reduce((sum, item) => sum + safeNumber(item.totalValue), 0),
    [stockMovements],
  );

  const dailyBreakdown = useMemo(() => {
    const groups = new Map<string, SettlementDetail[]>();

    filteredDetails.forEach((item) => {
      const day = format(new Date(item.date), "yyyy-MM-dd");
      if (!groups.has(day)) groups.set(day, []);
      groups.get(day)!.push(item);
    });

    return Array.from(groups.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, items]) => ({
        date,
        items,
        totals: {
          sales: items.filter((i) => i.type === "sale").reduce((sum, i) => sum + safeNumber(i.amount), 0),
          payments: items.filter((i) => i.type === "payment").reduce((sum, i) => sum + safeNumber(i.amount), 0),
          expenses: items.filter((i) => i.type === "expense").reduce((sum, i) => sum + safeNumber(i.amount), 0),
        },
      }));
  }, [filteredDetails]);

  const trends = useMemo(() => {
    if (!settlement || !previousSettlement) return null;

    const calcChange = (current: number, previous: number) => {
      if (previous === 0) return current > 0 ? 100 : 0;
      return ((current - previous) / previous) * 100;
    };

    return {
      salesTotal: calcChange(settlement.sales.total, previousSettlement.sales.total),
      salesCount: calcChange(settlement.sales.count, previousSettlement.sales.count),
      paymentsTotal: calcChange(settlement.payments.total, previousSettlement.payments.total),
      expensesTotal: calcChange(settlement.expenses.total, previousSettlement.expenses.total),
      netPosition: calcChange(settlement.netPosition, previousSettlement.netPosition),
      collectionRate:
        settlement.metrics && previousSettlement.metrics
          ? settlement.metrics.collectionRate - previousSettlement.metrics.collectionRate
          : 0,
    };
  }, [settlement, previousSettlement]);

  const variance = useMemo(() => {
    return safeNumber(actualCashCounted) - safeNumber(advancedSummary?.cashAccountability?.expectedCash);
  }, [actualCashCounted, advancedSummary]);

  const handoverDiff = useMemo(() => {
    return safeNumber(cashHandedOver) - safeNumber(advancedSummary?.cashAccountability?.expectedCash);
  }, [cashHandedOver, advancedSummary]);

  const activeUsers = users.filter((u) => u.isActive);

  const settlementUsers = useMemo(() => {
    if (!isAdmin || selectedShopId === "all") {
      return activeUsers;
    }

    const branchId = Number(selectedShopId);
    if (!Number.isFinite(branchId)) {
      return activeUsers;
    }

    return activeUsers.filter((user) => Number(user.shopId) === branchId);
  }, [activeUsers, isAdmin, selectedShopId]);

  useEffect(() => {
    if (selectedUserId !== "all" && !settlementUsers.some((user) => String(user.id) === selectedUserId)) {
      setSelectedUserId("all");
      setShowReconciliation(false);
    }
  }, [selectedShopId, selectedUserId, settlementUsers]);

  useEffect(() => {
    if (savedNotes !== undefined) {
      setNotes(savedNotes);
    }
  }, [savedNotes]);

  const validateDateRange = useCallback(() => {
    const fromDate = new Date(dateFrom);
    const toDate = new Date(dateTo);

    if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
      return { valid: false, message: "Invalid date format" };
    }

    if (fromDate > toDate) {
      return { valid: false, message: "From date cannot be after to date" };
    }

    const maxDays = 365;
    const diffTime = Math.abs(toDate.getTime() - fromDate.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays > maxDays) {
      return { valid: false, message: `Date range cannot exceed ${maxDays} days` };
    }

    return { valid: true, message: "" };
  }, [dateFrom, dateTo]);

  const toggleDay = (day: string) => {
    setExpandedDays((prev) => {
      const next = new Set(prev);
      if (next.has(day)) next.delete(day);
      else next.add(day);
      return next;
    });
  };

  const handleSaveNotes = async () => {
    setIsSavingNotes(true);
    setSaveNotesError(null);

    try {
      const response = await fetch("/api/settlements/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          userId: selectedUserId !== "all" ? parseInt(selectedUserId) : undefined,
          from: dateFrom,
          to: dateTo,
          shopId: selectedShopId !== "all" ? Number(selectedShopId) : undefined,
          notes,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to save notes");
      }

      await refetchNotes();
      toast({ title: "Notes saved", description: "Settlement notes saved successfully." });
    } catch (error) {
      setSaveNotesError(error instanceof Error ? error.message : "Failed to save notes");
      toast({
        title: "Save failed",
        description: error instanceof Error ? error.message : "Failed to save notes",
        variant: "destructive",
      });
    } finally {
      setIsSavingNotes(false);
    }
  };

  const handleReconcile = async () => {
    if (isReconciling) return;

    setIsReconciling(true);
    try {
      const response = await fetch("/api/settlements/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          userId: selectedUserId !== "all" ? parseInt(selectedUserId) : undefined,
          from: dateFrom,
          to: dateTo,
          shopId: selectedShopId !== "all" ? Number(selectedShopId) : undefined,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to reconcile");
      }

      await Promise.all([refetchReconciliation(), refetchSettlement()]);
      toast({ title: "Reconciled", description: "Settlement reconciliation completed." });
    } catch (error) {
      toast({
        title: "Reconciliation failed",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setIsReconciling(false);
    }
  };

  const handleExport = useCallback(async () => {
    const validation = validateDateRange();
    if (!validation.valid) {
      toast({
        title: "Invalid date range",
        description: validation.message,
        variant: "destructive",
      });
      return;
    }

    const params = new URLSearchParams();
    params.append("format", exportFormat);
    if (selectedUserId !== "all") params.append("userId", selectedUserId);
    if (selectedShopId !== "all") params.append("shopId", selectedShopId);
    params.append("from", dateFrom);
    params.append("to", dateTo);

    try {
      const response = await fetch(`/api/settlements/export?${params.toString()}`, {
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Export failed");
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;

      const extension = exportFormat === "pdf" ? "pdf" : "csv";
      link.download = `settlements-${dateFrom}-to-${dateTo}.${extension}`;

      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error) {
      toast({
        title: "Export failed",
        description: error instanceof Error ? error.message : "Unable to export",
        variant: "destructive",
      });
    }
  }, [exportFormat, selectedUserId, selectedShopId, dateFrom, dateTo, validateDateRange, toast]);

  const handleBulkApproveExpenses = async () => {
    if (!settlement?.expenses.pending || settlement.expenses.pending <= 0) {
      toast({ title: "No pending expenses", description: "There are no pending expenses to approve." });
      return;
    }

    try {
      const response = await fetch("/api/settlements/bulk-approve-expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          userId: selectedUserId !== "all" ? parseInt(selectedUserId) : undefined,
          shopId: selectedShopId !== "all" ? Number(selectedShopId) : undefined,
          from: dateFrom,
          to: dateTo,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to approve expenses");
      }

      await Promise.all([refetchSettlement(), refetchAdvancedSummary()]);
      toast({ title: "Expenses approved", description: "Pending expenses approved successfully." });
    } catch (error) {
      toast({
        title: "Approval failed",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    }
  };

  const handleDatePreset = useCallback((presetType: string) => {
    setPreset(presetType);
    const today = new Date();

    switch (presetType) {
      case "today":
        setDateFrom(format(today, "yyyy-MM-dd"));
        setDateTo(format(today, "yyyy-MM-dd"));
        break;
      case "week":
        setDateFrom(format(subDays(today, 7), "yyyy-MM-dd"));
        setDateTo(format(today, "yyyy-MM-dd"));
        break;
      case "30days":
        setDateFrom(format(subDays(today, 30), "yyyy-MM-dd"));
        setDateTo(format(today, "yyyy-MM-dd"));
        break;
      case "month":
        setDateFrom(format(new Date(today.getFullYear(), today.getMonth(), 1), "yyyy-MM-dd"));
        setDateTo(format(today, "yyyy-MM-dd"));
        break;
      case "quarter": {
        const quarter = Math.floor(today.getMonth() / 3);
        const quarterStart = new Date(today.getFullYear(), quarter * 3, 1);
        setDateFrom(format(quarterStart, "yyyy-MM-dd"));
        setDateTo(format(today, "yyyy-MM-dd"));
        break;
      }
      case "year":
        setDateFrom(format(new Date(today.getFullYear(), 0, 1), "yyyy-MM-dd"));
        setDateTo(format(today, "yyyy-MM-dd"));
        break;
      default:
        break;
    }
  }, []);

  const applySettlementPreset = (value: SettlementType) => {
    setSettlementType(value);
    setPreset("custom");
    const now = new Date();

    if (value === "daily") {
      setDateFrom(format(now, "yyyy-MM-dd"));
      setDateTo(format(now, "yyyy-MM-dd"));
      return;
    }

    if (value === "weekly") {
      setDateFrom(format(startOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd"));
      setDateTo(format(now, "yyyy-MM-dd"));
      return;
    }

    setDateFrom(format(startOfMonth(now), "yyyy-MM-dd"));
    setDateTo(format(now, "yyyy-MM-dd"));
  };

  const handleRefreshAll = async () => {
    await Promise.all([
      refetchSettlement(),
      refetchNotes(),
      refetchAdvancedSummary(),
      refetchSavedSettlements(),
    ]);
  };

  const handleSubmitAdvancedSettlement = async () => {
    if (isAdmin && selectedShopId === "all") {
      toast({
        title: "Select a branch",
        description: "Choose the exact shop/branch before submitting a settlement so it is recorded correctly.",
        variant: "destructive",
      });
      return;
    }

    setIsSubmittingSettlement(true);
    try {
      await apiRequest("POST", "/api/settlements/advanced", {
        userId: selectedUserId !== "all" ? Number(selectedUserId) : undefined,
        shopId: selectedShopId !== "all" ? Number(selectedShopId) : undefined,
        from: dateFrom,
        to: dateTo,
        settlementType,
        openingFloat: safeNumber(openingFloat),
        actualCashCounted: safeNumber(actualCashCounted),
        cashHandedOver: safeNumber(cashHandedOver),
        notes,
        varianceReason,
        status: "submitted",
      });

      toast({
        title: "Settlement submitted",
        description: "Advanced settlement saved successfully.",
      });

      setVarianceReason("");
      await Promise.all([refetchSavedSettlements(), refetchAdvancedSummary(), refetchSettlement()]);
    } catch (error) {
      toast({
        title: "Submission failed",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setIsSubmittingSettlement(false);
    }
  };

  const handleApproveAdvancedSettlement = async (
    id: number,
    status: "approved" | "rejected" | "adjusted",
  ) => {
    try {
      await apiRequest("POST", `/api/settlements/advanced/${id}/approve`, {
        status,
        approvalNotes,
      });

      toast({
        title: "Settlement updated",
        description: `Settlement marked as ${status}.`,
      });

      await Promise.all([refetchSavedSettlements(), refetchAdvancedSummary()]);
    } catch (error) {
      toast({
        title: "Update failed",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    }
  };

  const detailColumns = [
    {
      key: "date",
      header: "Date",
      render: (item: SettlementDetail) => format(new Date(item.date), "MMM d, yyyy"),
    },
    {
      key: "type",
      header: "Type",
      render: (item: SettlementDetail) => (
        <Badge
          variant={item.type === "sale" ? "default" : item.type === "payment" ? "secondary" : "outline"}
        >
          {item.type === "sale" && <Receipt className="h-3 w-3 mr-1" />}
          {item.type === "payment" && <CreditCard className="h-3 w-3 mr-1" />}
          {item.type === "expense" && <FileText className="h-3 w-3 mr-1" />}
          {item.type.charAt(0).toUpperCase() + item.type.slice(1)}
        </Badge>
      ),
    },
    {
      key: "reference",
      header: "Reference",
      render: (item: SettlementDetail) => <span className="font-mono text-sm">{item.reference}</span>,
    },
    {
      key: "description",
      header: "Description",
      render: (item: SettlementDetail) => <span className="text-sm line-clamp-1">{item.description}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (item: SettlementDetail) =>
        item.status ? (
          <Badge
            variant={
              item.status === "paid" || item.status === "approved"
                ? "default"
                : item.status === "pending"
                  ? "secondary"
                  : item.status === "overdue" || item.status === "cancelled"
                    ? "destructive"
                    : "outline"
            }
          >
            {item.status === "paid" && <CheckCircle className="h-3 w-3 mr-1" />}
            {item.status === "pending" && <Clock className="h-3 w-3 mr-1" />}
            {item.status === "overdue" && <AlertCircle className="h-3 w-3 mr-1" />}
            {item.status === "cancelled" && <XCircle className="h-3 w-3 mr-1" />}
            {item.status}
          </Badge>
        ) : null,
    },
    {
      key: "amount",
      header: "Amount",
      render: (item: SettlementDetail) => (
        <span
          className={`font-medium ${
            item.type === "expense" ? "text-red-600 dark:text-red-400" : "text-green-600 dark:text-green-400"
          }`}
        >
          {item.type === "expense" ? "-" : "+"}
          {formatGMD(Math.abs(safeNumber(item.amount)))}
        </span>
      ),
    },
  ];

  const validation = validateDateRange();

  if (isLoading && !settlement) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Settlements"
          description="Track user sales, payments, expenses, and advanced cash settlement."
        />
        <BackDeskModuleTools moduleKey="settlements" moduleLabel="Settlements" tables={['cash_settlements', 'settlement_history']} />

        <SettlementLoading />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settlements"
        description="Track user sales, payments, expenses, reconciliation, and advanced cash settlement."
      >
        <div className="flex flex-wrap gap-2">
          <BackDeskModuleTools moduleKey="settlements" moduleLabel="Settlements" tables={['cash_settlements', 'settlement_history']} />

          <Button variant="outline" size="sm" onClick={() => window.print()} disabled={isLoading} className="hidden sm:flex">
            <Printer className="h-4 w-4 mr-2" />
            Print
          </Button>

          <Button variant="outline" size="icon" onClick={() => window.print()} disabled={isLoading} className="sm:hidden">
            <Printer className="h-4 w-4" />
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            disabled={isLoading || !validation.valid}
            title={!validation.valid ? validation.message : "Export settlements"}
            className="hidden sm:flex"
          >
            <Download className="h-4 w-4 mr-2" />
            Export
          </Button>

          <Button
            variant="outline"
            size="icon"
            onClick={handleExport}
            disabled={isLoading || !validation.valid}
            title={!validation.valid ? validation.message : "Export"}
            className="sm:hidden"
          >
            <Download className="h-4 w-4" />
          </Button>

          <Button variant="outline" size="sm" onClick={handleRefreshAll} disabled={isLoading} className="hidden sm:flex">
            <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>

          <Button variant="outline" size="icon" onClick={handleRefreshAll} disabled={isLoading} className="sm:hidden">
            <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
          </Button>

          {isAdmin && settlement?.expenses.pending != null && settlement.expenses.pending > 0 && (
            <Button variant="default" size="sm" onClick={handleBulkApproveExpenses} disabled={isLoading}>
              <CheckCircle className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Approve All ({formatGMD(settlement.expenses.pending)})</span>
            </Button>
          )}
        </div>
      </PageHeader>

      {!validation.valid && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{validation.message}</AlertDescription>
        </Alert>
      )}

      {settlementError && <SettlementError error={settlementError as Error} onRetry={() => refetchSettlement()} />}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Filter Period</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2 flex-wrap">
            <Button variant={preset === "today" ? "default" : "outline"} size="sm" onClick={() => handleDatePreset("today")}>
              Today
            </Button>
            <Button variant={preset === "week" ? "default" : "outline"} size="sm" onClick={() => handleDatePreset("week")}>
              Last 7 Days
            </Button>
            <Button variant={preset === "30days" ? "default" : "outline"} size="sm" onClick={() => handleDatePreset("30days")}>
              Last 30 Days
            </Button>
            <Button variant={preset === "month" ? "default" : "outline"} size="sm" onClick={() => handleDatePreset("month")}>
              This Month
            </Button>
            <Button variant={preset === "quarter" ? "default" : "outline"} size="sm" onClick={() => handleDatePreset("quarter")}>
              This Quarter
            </Button>
            <Button variant={preset === "year" ? "default" : "outline"} size="sm" onClick={() => handleDatePreset("year")}>
              This Year
            </Button>
          </div>

          <div className="flex items-center justify-between flex-wrap gap-2 pt-2 border-t">
            <div className="flex items-center gap-2">
              <Button variant={showComparison ? "default" : "outline"} size="sm" onClick={() => setShowComparison(!showComparison)}>
                <TrendingUp className="h-4 w-4 mr-2" />
                {showComparison ? "Hide Comparison" : "Compare to Previous Period"}
              </Button>
              {showComparison && (
                <span className="text-xs text-muted-foreground">
                  Comparing to: {format(new Date(previousPeriodDates.from), "MMM d")} -{" "}
                  {format(new Date(previousPeriodDates.to), "MMM d, yyyy")}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-4">
            {isAdmin && (
              <div className="flex-1 min-w-[200px]">
                <label className="text-sm font-medium mb-2 block">User</label>
                <Select
                  value={selectedUserId}
                  onValueChange={(value) => {
                    setSelectedUserId(value);
                    setShowReconciliation(false);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="All Users" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{selectedShopId === "all" ? "All Users" : "All Staff in Selected Branch"}</SelectItem>
                    {settlementUsers.map((user) => (
                      <SelectItem key={user.id} value={user.id.toString()}>
                        {user.firstName} {user.lastName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedShopId !== "all" && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Showing {settlementUsers.length} active staff member(s) assigned to this branch only.
                  </p>
                )}
              </div>
            )}

            {isAdmin && (
              <div className="flex-1 min-w-[200px]">
                <label className="text-sm font-medium mb-2 block">Shop / Branch</label>
                <Select
                  value={selectedShopId}
                  onValueChange={(value) => {
                    handleBranchChange(value);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="All Branches" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Branches</SelectItem>
                    {branches.map((branch) => (
                      <SelectItem key={branch.id} value={branch.id.toString()}>
                        {branch.name} ({branch.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="flex-1 min-w-[150px]">
              <label className="text-sm font-medium mb-2 block">From Date</label>
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setPreset("custom");
                  setDateFrom(e.target.value);
                }}
                max={dateTo}
              />
            </div>

            <div className="flex-1 min-w-[150px]">
              <label className="text-sm font-medium mb-2 block">To Date</label>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setPreset("custom");
                  setDateTo(e.target.value);
                }}
                min={dateFrom}
                max={format(new Date(), "yyyy-MM-dd")}
              />
            </div>

            <div className="flex-1 min-w-[150px]">
              <label className="text-sm font-medium mb-2 block">Export Format</label>
              <Select value={exportFormat} onValueChange={(value: "csv" | "pdf") => setExportFormat(value)}>
                <SelectTrigger>
                  <SelectValue placeholder="Select format" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="csv">CSV</SelectItem>
                  <SelectItem value="pdf">PDF</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Advanced Cash Settlement</CardTitle>
          <CardDescription>
            Daily, weekly, and monthly cash settlement with opening float, expected cash, counted cash, handover, and variance control.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-4 md:grid-cols-5">
            <div className="space-y-2">
              <Label>Settlement type</Label>
              <Select value={settlementType} onValueChange={(value: SettlementType) => applySettlementPreset(value)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {isAdmin && (
              <div className="space-y-2">
                <Label>Staff</Label>
                <Select value={selectedUserId} onValueChange={setSelectedUserId}>
                  <SelectTrigger>
                    <SelectValue placeholder="All staff" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{selectedShopId === "all" ? "All staff" : "All staff in selected branch"}</SelectItem>
                    {settlementUsers.map((item) => (
                      <SelectItem key={item.id} value={String(item.id)}>
                        {item.firstName} {item.lastName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {isAdmin && (
              <div className="space-y-2">
                <Label>Branch</Label>
                <Select value={selectedShopId} onValueChange={handleBranchChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="All branches" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All branches</SelectItem>
                    {branches.map((branch) => (
                      <SelectItem key={branch.id} value={String(branch.id)}>
                        {branch.name} ({branch.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <Label>Opening float</Label>
              <Input type="number" min="0" step="0.01" value={openingFloat} onChange={(e) => setOpeningFloat(e.target.value)} />
            </div>

            <div className="space-y-2">
              <Label>Actual cash counted</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={actualCashCounted}
                onChange={(e) => setActualCashCounted(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>Cash handed over</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={cashHandedOver}
                onChange={(e) => setCashHandedOver(e.target.value)}
              />
            </div>
          </div>

          {isLoadingAdvancedSummary ? (
            <div className="flex items-center justify-center py-8">
              <RefreshCw className="h-5 w-5 animate-spin text-muted-foreground" />
              <span className="ml-2 text-muted-foreground">Loading advanced settlement summary...</span>
            </div>
          ) : advancedSummary ? (
            <>
              <div className="grid gap-4 md:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Expected Cash</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-semibold">{formatGMD(safeNumber(advancedSummary.cashAccountability.expectedCash))}</div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Opening float + cash received - cash expenses - supplier cash payments
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Non-cash Collections</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-semibold">{formatGMD(safeNumber(advancedSummary.cashAccountability.totalNonCashCollections))}</div>
                    <p className="text-xs text-muted-foreground mt-1">Wave, transfer, bank, credit and others</p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Outstanding Sales</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-semibold">{formatGMD(safeNumber(advancedSummary.totals.outstanding))}</div>
                    <p className="text-xs text-muted-foreground mt-1">Still unpaid in the selected period</p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Pending Expenses</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-semibold">{formatGMD(safeNumber(advancedSummary.totals.pendingExpenses))}</div>
                    <p className="text-xs text-muted-foreground mt-1">Expenses waiting for approval</p>
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Coins className="h-4 w-4" />
                      Cash Accountability
                    </CardTitle>
                    <CardDescription>Main settlement math for this period.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <div className="flex justify-between">
                      <span>Opening float</span>
                      <span>{formatGMD(safeNumber(advancedSummary.cashAccountability.openingFloat))}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Cash sales and collections</span>
                      <span>{formatGMD(safeNumber(advancedSummary.cashAccountability.cashSales))}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Approved cash expenses</span>
                      <span>- {formatGMD(safeNumber(advancedSummary.cashAccountability.cashExpenses))}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Supplier cash payments</span>
                      <span>- {formatGMD(safeNumber(advancedSummary.cashAccountability.supplierCashPayments))}</span>
                    </div>
                    <div className="border-t pt-3 flex justify-between font-semibold">
                      <span>Expected cash to settle</span>
                      <span>{formatGMD(safeNumber(advancedSummary.cashAccountability.expectedCash))}</span>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <HandCoins className="h-4 w-4" />
                      Payment Method Breakdown
                    </CardTitle>
                    <CardDescription>Compare physical cash against electronic collections.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    {Object.entries(advancedSummary.paymentBreakdown || {}).length === 0 ? (
                      <p className="text-muted-foreground">No payment breakdown available.</p>
                    ) : (
                      Object.entries(advancedSummary.paymentBreakdown || {}).map(([key, value]) => (
                        <div key={key} className="flex justify-between">
                          <span className="capitalize">{key.replaceAll("_", " ")}</span>
                          <span>{formatGMD(safeNumber(value))}</span>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle>Submit Settlement</CardTitle>
                    <CardDescription>Save the actual physical settlement for this period.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label>Variance reason</Label>
                      <Textarea
                        value={varianceReason}
                        onChange={(e) => setVarianceReason(e.target.value)}
                        placeholder="Explain shortage, excess, manual correction, or waived amount"
                      />
                    </div>
                    <Button onClick={handleSubmitAdvancedSettlement} disabled={isSubmittingSettlement}>
                      {isSubmittingSettlement ? (
                        <>
                          <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <Save className="mr-2 h-4 w-4" />
                          Save Settlement
                        </>
                      )}
                    </Button>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Variance & Handover Check</CardTitle>
                    <CardDescription>Immediate comparison between expected cash and physical results.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <Alert variant={variance === 0 ? "default" : "destructive"}>
                      <AlertCircle className="h-4 w-4" />
                      <AlertTitle>Variance Check</AlertTitle>
                      <AlertDescription>
                        Expected cash: <strong>{formatGMD(safeNumber(advancedSummary.cashAccountability.expectedCash))}</strong>
                        <br />
                        Counted cash: <strong>{formatGMD(safeNumber(actualCashCounted))}</strong>
                        <br />
                        Variance: <strong>{formatGMD(variance)}</strong>
                      </AlertDescription>
                    </Alert>

                    <Alert>
                      <CheckCircle className="h-4 w-4" />
                      <AlertTitle>Handover Check</AlertTitle>
                      <AlertDescription>
                        Cash handed over: <strong>{formatGMD(safeNumber(cashHandedOver))}</strong>
                        <br />
                        Difference against expected cash: <strong>{formatGMD(handoverDiff)}</strong>
                      </AlertDescription>
                    </Alert>

                    <div className="rounded-lg border p-4 text-sm space-y-2">
                      <div className="flex justify-between">
                        <span>Total sales</span>
                        <span>{formatGMD(safeNumber(advancedSummary.totals.salesTotal))}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Total paid on sales</span>
                        <span>{formatGMD(safeNumber(advancedSummary.totals.amountPaidOnSales))}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Approved expenses</span>
                        <span>{formatGMD(safeNumber(advancedSummary.totals.approvedExpenses))}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Supplier cash payments</span>
                        <span>{formatGMD(safeNumber(advancedSummary.totals.supplierCashPayments))}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Counts</span>
                        <span>
                          {safeNumber(advancedSummary.counts.sales)} sales / {safeNumber(advancedSummary.counts.payments)} payments
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>Saved Settlements</CardTitle>
                  <CardDescription>Review and approve submitted settlements.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {isAdmin && (
                    <div className="space-y-2">
                      <Label>Admin approval note</Label>
                      <Textarea
                        value={approvalNotes}
                        onChange={(e) => setApprovalNotes(e.target.value)}
                        placeholder="Write a note before approving, adjusting, or rejecting"
                      />
                    </div>
                  )}

                  <div className="space-y-3">
                    {savedSettlements.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No saved settlements yet.</p>
                    ) : (
                      savedSettlements.map((item) => (
                        <div key={item.id} className="rounded-lg border p-4">
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-medium">{item.referenceNumber}</span>
                                <Badge
                                  variant={
                                    item.status === "approved"
                                      ? "default"
                                      : item.status === "submitted"
                                        ? "secondary"
                                        : item.status === "adjusted"
                                          ? "outline"
                                          : "destructive"
                                  }
                                >
                                  {item.status}
                                </Badge>
                                <Badge variant="outline">{item.settlementType}</Badge>
                              </div>
                              <p className="text-sm text-muted-foreground">
                                {format(new Date(item.periodFrom), "PPP")} - {format(new Date(item.periodTo), "PPP")}
                              </p>
                            </div>

                            <div className="grid grid-cols-2 gap-4 text-sm lg:grid-cols-3">
                              <div>
                                <span className="text-muted-foreground block">Expected</span>
                                {formatGMD(safeNumber(item.expectedCash))}
                              </div>
                              <div>
                                <span className="text-muted-foreground block">Counted</span>
                                {formatGMD(safeNumber(item.actualCashCounted))}
                              </div>
                              <div>
                                <span className="text-muted-foreground block">Variance</span>
                                {formatGMD(safeNumber(item.variance))}
                              </div>
                            </div>
                          </div>

                          {item.notes ? <p className="text-sm mt-3">{item.notes}</p> : null}

                          {isAdmin && item.status !== "approved" && (
                            <div className="mt-4 flex flex-wrap gap-2">
                              <Button size="sm" onClick={() => handleApproveAdvancedSettlement(item.id, "approved")}>
                                <ShieldCheck className="mr-2 h-4 w-4" />
                                Approve
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => handleApproveAdvancedSettlement(item.id, "adjusted")}>
                                Adjust
                              </Button>
                              <Button size="sm" variant="destructive" onClick={() => handleApproveAdvancedSettlement(item.id, "rejected")}>
                                Reject
                              </Button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </CardContent>
              </Card>
            </>
          ) : (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                Advanced settlement summary is not available for this period yet. Refresh the page or check the selected date range.
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {settlement && (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
            <Card>
              <CardContent className="p-6">
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900/30">
                    <Receipt className="h-6 w-6 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <p className="text-sm text-muted-foreground">Total Sales</p>
                      {showComparison && trends && <TrendIndicator value={trends.salesTotal} />}
                    </div>
                    <p className="text-2xl font-bold">{formatGMD(safeNumber(settlement.sales.total))}</p>
                    <div className="flex gap-2 text-xs text-muted-foreground">
                      <span>{safeNumber(settlement.sales.count)} invoices</span>
                      <span>•</span>
                      <span className="text-green-600 dark:text-green-400">
                        {formatGMD(safeNumber(settlement.sales.collected))} collected
                      </span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-6">
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-green-100 dark:bg-green-900/30">
                    <CreditCard className="h-6 w-6 text-green-600 dark:text-green-400" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <p className="text-sm text-muted-foreground">Payments Collected</p>
                      {showComparison && trends && <TrendIndicator value={trends.paymentsTotal} />}
                    </div>
                    <p className="text-2xl font-bold">{formatGMD(safeNumber(settlement.payments.total))}</p>
                    <p className="text-xs text-muted-foreground">{safeNumber(settlement.payments.count)} payments</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-6">
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-red-100 dark:bg-red-900/30">
                    <FileText className="h-6 w-6 text-red-600 dark:text-red-400" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <p className="text-sm text-muted-foreground">Expenses</p>
                      {showComparison && trends && <TrendIndicator value={trends.expensesTotal} />}
                    </div>
                    <p className="text-2xl font-bold">{formatGMD(safeNumber(settlement.expenses.total))}</p>
                    <div className="flex gap-2 text-xs text-muted-foreground">
                      <span>{safeNumber(settlement.expenses.count)} expenses</span>
                      <span>•</span>
                      <span
                        className={
                          safeNumber(settlement.expenses.pending) > 0
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-green-600 dark:text-green-400"
                        }
                      >
                        {formatGMD(safeNumber(settlement.expenses.pending))} pending
                      </span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-6">
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-purple-100 dark:bg-purple-900/30">
                    <CalendarDays className="h-6 w-6 text-purple-600 dark:text-purple-400" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm text-muted-foreground">Orders</p>
                    <p className="text-2xl font-bold">{formatGMD(safeNumber(settlement.orders?.total || 0))}</p>
                    <div className="flex gap-2 text-xs text-muted-foreground">
                      <span>{safeNumber(settlement.orders?.count || 0)} orders</span>
                      <span>•</span>
                      <span
                        className={
                          safeNumber(settlement.orders?.pending || 0) > 0
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-green-600 dark:text-green-400"
                        }
                      >
                        {formatGMD(safeNumber(settlement.orders?.pending || 0))} pending
                      </span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-6">
                <div className="flex items-center gap-4">
                  <div
                    className={`flex h-12 w-12 items-center justify-center rounded-lg ${
                      safeNumber(settlement.netPosition) >= 0
                        ? "bg-green-100 dark:bg-green-900/30"
                        : "bg-red-100 dark:bg-red-900/30"
                    }`}
                  >
                    <TrendingUp
                      className={`h-6 w-6 ${
                        safeNumber(settlement.netPosition) >= 0
                          ? "text-green-600 dark:text-green-400"
                          : "text-red-600 dark:text-red-400"
                      }`}
                    />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <p className="text-sm text-muted-foreground">Net Position</p>
                      {showComparison && trends && <TrendIndicator value={trends.netPosition} />}
                    </div>
                    <p
                      className={`text-2xl font-bold ${
                        safeNumber(settlement.netPosition) >= 0
                          ? "text-green-600 dark:text-green-400"
                          : "text-red-600 dark:text-red-400"
                      }`}
                    >
                      {formatGMD(safeNumber(settlement.netPosition))}
                    </p>
                    <p className="text-xs text-muted-foreground">Collected - Expenses</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {settlement.metrics && (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Collection Rate</p>
                      <p className="text-xl font-bold">{safeNumber(settlement.metrics.collectionRate).toFixed(1)}%</p>
                    </div>
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-900/30">
                      <TrendingUp className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Expense Approval Rate</p>
                      <p className="text-xl font-bold">{safeNumber(settlement.metrics.approvalRate).toFixed(1)}%</p>
                    </div>
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/30">
                      <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Avg. Transaction</p>
                      <p className="text-xl font-bold">{formatGMD(safeNumber(settlement.metrics.avgTransaction))}</p>
                    </div>
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-purple-100 dark:bg-purple-900/30">
                      <BarChart3 className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Outstanding %</p>
                      <p className="text-xl font-bold text-amber-600 dark:text-amber-400">
                        {safeNumber(settlement.metrics.outstandingPercentage).toFixed(1)}%
                      </p>
                    </div>
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900/30">
                      <AlertCircle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
            <Card>
              <CardContent className="p-4">
                <p className="text-sm text-muted-foreground">Creditors</p>
                <p className="text-xl font-bold">{formatGMD(creditorsTotal)}</p>
                <p className="text-xs text-muted-foreground">{creditors.length} suppliers owing</p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <p className="text-sm text-muted-foreground">Debtors</p>
                <p className="text-xl font-bold">{formatGMD(debtorsTotal)}</p>
                <p className="text-xs text-muted-foreground">{debtors.length} customers owing</p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <p className="text-sm text-muted-foreground">Suppliers</p>
                <p className="text-xl font-bold">{suppliers.length}</p>
                <p className="text-xs text-muted-foreground">Master supplier records</p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <p className="text-sm text-muted-foreground">Expenses Module</p>
                <p className="text-xl font-bold">{formatGMD(expensesModuleTotal)}</p>
                <p className="text-xs text-muted-foreground">{expensesList.length} expense records</p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <p className="text-sm text-muted-foreground">Stock Movements</p>
                <p className="text-xl font-bold">{stockMovements.length}</p>
                <p className="text-xs text-muted-foreground">Value {formatGMD(stockMovementValue)}</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <PieChart className="h-5 w-5" />
                Transaction Breakdown
              </CardTitle>
              <CardDescription>Visual overview of settlement composition</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-4">
                  <h4 className="text-sm font-medium">By Transaction Type</h4>
                  <div className="space-y-3">
                    {[
                      {
                        label: "Sales",
                        value: safeNumber(settlement.sales.total),
                        color: "bg-blue-500",
                        textColor: "text-blue-600 dark:text-blue-400",
                      },
                      {
                        label: "Payments Collected",
                        value: safeNumber(settlement.payments.total),
                        color: "bg-green-500",
                        textColor: "text-green-600 dark:text-green-400",
                      },
                      {
                        label: "Expenses",
                        value: safeNumber(settlement.expenses.total),
                        color: "bg-red-500",
                        textColor: "text-red-600 dark:text-red-400",
                      },
                    ].map((item) => {
                      const maxValue = Math.max(
                        safeNumber(settlement.sales.total),
                        safeNumber(settlement.payments.total),
                        safeNumber(settlement.expenses.total),
                        1,
                      );
                      const percentage = (item.value / maxValue) * 100;

                      return (
                        <div key={item.label} className="space-y-1">
                          <div className="flex items-center justify-between text-sm">
                            <span>{item.label}</span>
                            <span className={`font-medium ${item.textColor}`}>{formatGMD(item.value)}</span>
                          </div>
                          <div className="h-2 bg-muted rounded-full overflow-hidden">
                            <div
                              className={`h-full ${item.color} rounded-full transition-all duration-500`}
                              style={{ width: `${percentage}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-4">
                  <h4 className="text-sm font-medium">Sales Collection Status</h4>
                  <div className="space-y-3">
                    {[
                      {
                        label: "Collected",
                        value: safeNumber(settlement.sales.collected),
                        color: "bg-green-500",
                        textColor: "text-green-600 dark:text-green-400",
                      },
                      {
                        label: "Outstanding",
                        value: safeNumber(settlement.sales.outstanding),
                        color: "bg-amber-500",
                        textColor: "text-amber-600 dark:text-amber-400",
                      },
                    ].map((item) => {
                      const maxValue = Math.max(safeNumber(settlement.sales.total), 1);
                      const percentage = (item.value / maxValue) * 100;

                      return (
                        <div key={item.label} className="space-y-1">
                          <div className="flex items-center justify-between text-sm">
                            <span>{item.label}</span>
                            <span className={`font-medium ${item.textColor}`}>
                              {formatGMD(item.value)} ({percentage.toFixed(1)}%)
                            </span>
                          </div>
                          <div className="h-2 bg-muted rounded-full overflow-hidden">
                            <div
                              className={`h-full ${item.color} rounded-full transition-all duration-500`}
                              style={{ width: `${percentage}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <Separator className="my-4" />

                  <h4 className="text-sm font-medium">Expense Approval Status</h4>
                  <div className="space-y-3">
                    {[
                      {
                        label: "Approved",
                        value: safeNumber(settlement.expenses.approved),
                        color: "bg-green-500",
                        textColor: "text-green-600 dark:text-green-400",
                      },
                      {
                        label: "Pending",
                        value: safeNumber(settlement.expenses.pending),
                        color: "bg-red-500",
                        textColor: "text-red-600 dark:text-red-400",
                      },
                    ].map((item) => {
                      const maxValue = Math.max(safeNumber(settlement.expenses.total), 1);
                      const percentage = (item.value / maxValue) * 100;

                      return (
                        <div key={item.label} className="space-y-1">
                          <div className="flex items-center justify-between text-sm">
                            <span>{item.label}</span>
                            <span className={`font-medium ${item.textColor}`}>
                              {formatGMD(item.value)} ({percentage.toFixed(1)}%)
                            </span>
                          </div>
                          <div className="h-2 bg-muted rounded-full overflow-hidden">
                            <div
                              className={`h-full ${item.color} rounded-full transition-all duration-500`}
                              style={{ width: `${percentage}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div
                    className={`flex h-14 w-14 items-center justify-center rounded-full ${
                      safeNumber(settlement.sales.outstanding) === 0 && safeNumber(settlement.expenses.pending) === 0
                        ? "bg-green-100 dark:bg-green-900/30"
                        : safeNumber(settlement.sales.outstanding) > 0 && safeNumber(settlement.expenses.pending) > 0
                          ? "bg-red-100 dark:bg-red-900/30"
                          : "bg-amber-100 dark:bg-amber-900/30"
                    }`}
                  >
                    {safeNumber(settlement.sales.outstanding) === 0 && safeNumber(settlement.expenses.pending) === 0 ? (
                      <CheckCircle className="h-7 w-7 text-green-600 dark:text-green-400" />
                    ) : (
                      <AlertCircle
                        className={`h-7 w-7 ${
                          safeNumber(settlement.sales.outstanding) > 0 && safeNumber(settlement.expenses.pending) > 0
                            ? "text-red-600 dark:text-red-400"
                            : "text-amber-600 dark:text-amber-400"
                        }`}
                      />
                    )}
                  </div>

                  <div>
                    <h3
                      className={`text-lg font-semibold ${
                        safeNumber(settlement.sales.outstanding) === 0 && safeNumber(settlement.expenses.pending) === 0
                          ? "text-green-600 dark:text-green-400"
                          : safeNumber(settlement.sales.outstanding) > 0 && safeNumber(settlement.expenses.pending) > 0
                            ? "text-red-600 dark:text-red-400"
                            : "text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {safeNumber(settlement.sales.outstanding) === 0 && safeNumber(settlement.expenses.pending) === 0
                        ? "Fully Settled"
                        : safeNumber(settlement.sales.outstanding) > 0 && safeNumber(settlement.expenses.pending) > 0
                          ? "Requires Attention"
                          : "Partially Settled"}
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      {safeNumber(settlement.sales.outstanding) === 0 && safeNumber(settlement.expenses.pending) === 0
                        ? "All sales collected and expenses approved"
                        : `${safeNumber(settlement.sales.outstanding) > 0 ? formatGMD(safeNumber(settlement.sales.outstanding)) + " outstanding" : ""}${
                            safeNumber(settlement.sales.outstanding) > 0 && safeNumber(settlement.expenses.pending) > 0 ? " • " : ""
                          }${safeNumber(settlement.expenses.pending) > 0 ? formatGMD(safeNumber(settlement.expenses.pending)) + " pending approval" : ""}`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {safeNumber(settlement.sales.outstanding) > 0 && (
                    <Badge variant="outline" className="text-amber-600 border-amber-300 dark:text-amber-400 dark:border-amber-600">
                      <Wallet className="h-3 w-3 mr-1" />
                      Outstanding: {formatGMD(safeNumber(settlement.sales.outstanding))}
                    </Badge>
                  )}
                  {safeNumber(settlement.expenses.pending) > 0 && (
                    <Badge variant="outline" className="text-red-600 border-red-300 dark:text-red-400 dark:border-red-600">
                      <Clock className="h-3 w-3 mr-1" />
                      Pending: {formatGMD(safeNumber(settlement.expenses.pending))}
                    </Badge>
                  )}
                  {safeNumber(settlement.sales.outstanding) === 0 && safeNumber(settlement.expenses.pending) === 0 && (
                    <Badge variant="outline" className="text-green-600 border-green-300 dark:text-green-400 dark:border-green-600">
                      <CheckCircle className="h-3 w-3 mr-1" />
                      All Clear
                    </Badge>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-lg">Reconciliation Status</CardTitle>
              <CardDescription>Track settlement reconciliation progress</CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setShowReconciliation(!showReconciliation);
                if (!reconciliation && !showReconciliation) {
                  refetchReconciliation();
                }
              }}
              disabled={isLoadingReconciliation}
            >
              {isLoadingReconciliation ? (
                <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
              ) : showReconciliation ? (
                <EyeOff className="h-4 w-4 mr-2" />
              ) : (
                <Eye className="h-4 w-4 mr-2" />
              )}
              {showReconciliation ? "Hide Details" : "Show Details"}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">Sales vs Collections</p>
                <p className="text-sm text-muted-foreground">
                  {settlement
                    ? `${formatGMD(safeNumber(settlement.sales.collected))} collected of ${formatGMD(safeNumber(settlement.sales.total))} sales`
                    : "Loading..."}
                </p>
              </div>
              <div className="w-48">
                <div className="h-2 bg-gray-200 rounded-full overflow-hidden dark:bg-gray-700">
                  <div
                    className="h-full bg-green-500 rounded-full transition-all duration-300"
                    style={{
                      width:
                        settlement && safeNumber(settlement.sales.total) > 0
                          ? `${Math.min((safeNumber(settlement.sales.collected) / safeNumber(settlement.sales.total)) * 100, 100)}%`
                          : "0%",
                    }}
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-1 text-right">
                  {settlement && safeNumber(settlement.sales.total) > 0
                    ? `${((safeNumber(settlement.sales.collected) / safeNumber(settlement.sales.total)) * 100).toFixed(1)}% collected`
                    : "0% collected"}
                </p>
              </div>
            </div>

            <Separator />

            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">Expense Approval Rate</p>
                <p className="text-sm text-muted-foreground">
                  {settlement
                    ? `${formatGMD(safeNumber(settlement.expenses.approved))} approved of ${formatGMD(safeNumber(settlement.expenses.total))} expenses`
                    : "Loading..."}
                </p>
              </div>
              <div className="w-48">
                <div className="h-2 bg-gray-200 rounded-full overflow-hidden dark:bg-gray-700">
                  <div
                    className="h-full bg-blue-500 rounded-full transition-all duration-300"
                    style={{
                      width:
                        settlement && safeNumber(settlement.expenses.total) > 0
                          ? `${Math.min((safeNumber(settlement.expenses.approved) / safeNumber(settlement.expenses.total)) * 100, 100)}%`
                          : "0%",
                    }}
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-1 text-right">
                  {settlement && safeNumber(settlement.expenses.total) > 0
                    ? `${((safeNumber(settlement.expenses.approved) / safeNumber(settlement.expenses.total)) * 100).toFixed(1)}% approved`
                    : "0% approved"}
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span>Outstanding Sales</span>
                <span className="font-medium text-amber-600 dark:text-amber-400">
                  {formatGMD(safeNumber(settlement?.sales.outstanding || 0))}
                </span>
              </div>
              <Progress
                value={
                  settlement && safeNumber(settlement.sales.total) > 0
                    ? (safeNumber(settlement.sales.outstanding) / safeNumber(settlement.sales.total)) * 100
                    : 0
                }
                className="h-2"
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span>Pending Expenses</span>
                <span className="font-medium text-red-600 dark:text-red-400">
                  {formatGMD(safeNumber(settlement?.expenses.pending || 0))}
                </span>
              </div>
              <Progress
                value={
                  settlement && safeNumber(settlement.expenses.total) > 0
                    ? (safeNumber(settlement.expenses.pending) / safeNumber(settlement.expenses.total)) * 100
                    : 0
                }
                className="h-2"
              />
            </div>
          </div>

          {showReconciliation && (
            <Alert
              className={
                reconciliation?.overallReconciled
                  ? "bg-green-50 border-green-200 dark:bg-green-900/30 dark:border-green-800"
                  : "bg-amber-50 border-amber-200 dark:bg-amber-900/30 dark:border-amber-800"
              }
            >
              <div className="flex items-start gap-2">
                <ShieldCheck
                  className={`h-5 w-5 mt-0.5 ${
                    reconciliation?.overallReconciled
                      ? "text-green-600 dark:text-green-400"
                      : "text-amber-600 dark:text-amber-400"
                  }`}
                />
                <div className="flex-1">
                  <AlertDescription>
                    {Boolean(reconciliation?.overallReconciled) ? (
                      <div>
                        <p className="font-medium text-green-700 dark:text-green-300">Settlement Fully Reconciled</p>
                        <p className="text-sm text-green-600 dark:text-green-400 mt-1">
                          All sales are collected and expenses are approved. No outstanding amounts.
                        </p>
                      </div>
                    ) : (
                      <div>
                        <p className="font-medium text-amber-700 dark:text-amber-300">Reconciliation Needed</p>
                        <ul className="mt-2 space-y-1 text-sm text-amber-600 dark:text-amber-400">
                          {!(reconciliation?.salesToPayments?.match ?? true) && (
                            <li className="flex items-center gap-2">
                              <span>• Payment discrepancy:</span>
                              <span className="font-medium">
                                {formatGMD(safeNumber(reconciliation?.salesToPayments?.difference))}
                              </span>
                            </li>
                          )}

                          {safeNumber(reconciliation?.outstandingAmount) > 0 && (
                            <li className="flex items-center gap-2">
                              <span>• Outstanding sales:</span>
                              <span className="font-medium">
                                {formatGMD(safeNumber(reconciliation?.outstandingAmount))}
                              </span>
                            </li>
                          )}

                          {safeNumber(reconciliation?.expensesPending) > 0 && (
                            <li className="flex items-center gap-2">
                              <span>• Pending expenses:</span>
                              <span className="font-medium">
                                {formatGMD(safeNumber(reconciliation?.expensesPending))}
                              </span>
                            </li>
                          )}

                          {!reconciliation && (
                            <li className="flex items-center gap-2">
                              <span>• Reconciliation data is not available yet.</span>
                            </li>
                          )}
                        </ul>

                        <div className="mt-3">
                          <Button size="sm" onClick={handleReconcile} disabled={isReconciling}>
                            {isReconciling ? (
                              <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                            ) : (
                              <CheckCircle className="h-4 w-4 mr-2" />
                            )}
                            {isReconciling ? "Reconciling..." : "Mark as Reconciled"}
                          </Button>
                        </div>
                      </div>
                    )}
                  </AlertDescription>
                </div>
              </div>
            </Alert>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Audit Notes</CardTitle>
          <CardDescription>Add notes or remarks for this settlement period</CardDescription>
        </CardHeader>
        <CardContent>
          {saveNotesError && (
            <Alert variant="destructive" className="mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{saveNotesError}</AlertDescription>
            </Alert>
          )}

          {notesError && (
            <Alert variant="destructive" className="mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{(notesError as Error).message}</AlertDescription>
            </Alert>
          )}

          <Textarea
            placeholder="Enter notes about this settlement period..."
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              setSaveNotesError(null);
            }}
            className="min-h-[100px]"
            disabled={isLoadingNotes}
          />

          <div className="flex justify-between items-center mt-4">
            <Button variant="outline" size="sm" onClick={() => refetchNotes()} disabled={isLoadingNotes}>
              {isLoadingNotes ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : "Load Saved Notes"}
            </Button>

            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={handleReconcile} disabled={isReconciling}>
                {isReconciling ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : "Reconcile Settlement"}
              </Button>

              <Button onClick={handleSaveNotes} size="sm" disabled={isSavingNotes}>
                {isSavingNotes ? (
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <>
                    <Save className="h-4 w-4 mr-2" />
                    Save Notes
                  </>
                )}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="details">
        <TabsList className="w-full grid grid-cols-4">
          <TabsTrigger value="details">Transaction Details</TabsTrigger>
          <TabsTrigger value="daily">Daily Breakdown</TabsTrigger>
          <TabsTrigger value="summary">Summary View</TabsTrigger>
          <TabsTrigger value="modules">Modules</TabsTrigger>
        </TabsList>

        <TabsContent value="details" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-lg">Transaction Details</CardTitle>
                  <CardDescription>All sales, payments, and expenses for the selected period</CardDescription>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search by reference or description..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-9"
                    />
                  </div>

                  <Select
                    value={filterType}
                    onValueChange={(value: "all" | "sale" | "payment" | "expense") => setFilterType(value)}
                  >
                    <SelectTrigger className="w-[140px]">
                      <Filter className="h-4 w-4 mr-2" />
                      <SelectValue placeholder="Filter by type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Types</SelectItem>
                      <SelectItem value="sale">Sales</SelectItem>
                      <SelectItem value="payment">Payments</SelectItem>
                      <SelectItem value="expense">Expenses</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>

            <CardContent>
              {searchQuery || filterType !== "all" ? (
                <div className="mb-4 flex items-center justify-between text-sm text-muted-foreground">
                  <span>
                    Showing {filteredDetails.length} of {details.length} transactions
                    {filterType !== "all" && ` (${filterType}s only)`}
                    {searchQuery && ` matching "${searchQuery}"`}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearchQuery("");
                      setFilterType("all");
                    }}
                  >
                    Clear filters
                  </Button>
                </div>
              ) : null}

              {detailsError ? (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>{(detailsError as Error).message}</AlertDescription>
                </Alert>
              ) : (
                <DataTable
                  data={filteredDetails}
                  columns={detailColumns}
                  isLoading={isLoadingDetails}
                  getRowId={(item) => `${item.type}-${item.id}`}
                  emptyMessage={
                    searchQuery || filterType !== "all"
                      ? "No matching transactions found"
                      : "No transactions found for this period"
                  }
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="daily" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <CalendarDays className="h-5 w-5" />
                Daily Breakdown
              </CardTitle>
              <CardDescription>View transactions grouped by day with expandable details</CardDescription>
            </CardHeader>

            <CardContent>
              {isLoadingDetails ? (
                <div className="flex items-center justify-center py-8">
                  <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
                  <span className="ml-2 text-muted-foreground">Loading daily breakdown...</span>
                </div>
              ) : dailyBreakdown.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">No transactions found for this period</div>
              ) : (
                <div className="space-y-3">
                  {dailyBreakdown.map(({ date, items, totals }) => (
                    <div key={date} className="border rounded-lg overflow-hidden">
                      <button
                        className="w-full flex items-center justify-between p-4 text-left"
                        onClick={() => toggleDay(date)}
                      >
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted">
                            <Calendar className="h-5 w-5 text-muted-foreground" />
                          </div>
                          <div>
                            <p className="font-medium">{format(new Date(date), "EEEE, MMMM d, yyyy")}</p>
                            <p className="text-sm text-muted-foreground">{items.length} transactions</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-4">
                          <div className="text-right hidden sm:block">
                            <div className="flex gap-4 text-sm">
                              {totals.sales > 0 && (
                                <span className="text-blue-600 dark:text-blue-400">+{formatGMD(totals.sales)} sales</span>
                              )}
                              {totals.payments > 0 && (
                                <span className="text-green-600 dark:text-green-400">
                                  +{formatGMD(totals.payments)} payments
                                </span>
                              )}
                              {totals.expenses > 0 && (
                                <span className="text-red-600 dark:text-red-400">
                                  -{formatGMD(totals.expenses)} expenses
                                </span>
                              )}
                            </div>
                          </div>
                          {expandedDays.has(date) ? (
                            <ChevronUp className="h-5 w-5 text-muted-foreground" />
                          ) : (
                            <ChevronDown className="h-5 w-5 text-muted-foreground" />
                          )}
                        </div>
                      </button>

                      {expandedDays.has(date) && (
                        <div className="border-t bg-muted/30 p-4">
                          <div className="space-y-2">
                            {items.map((item) => (
                              <div
                                key={`${item.type}-${item.id}`}
                                className="flex items-center justify-between py-2 px-3 rounded-md bg-background"
                              >
                                <div className="flex items-center gap-3">
                                  <Badge
                                    variant={
                                      item.type === "sale"
                                        ? "default"
                                        : item.type === "payment"
                                          ? "secondary"
                                          : "outline"
                                    }
                                    className="text-xs capitalize"
                                  >
                                    {item.type}
                                  </Badge>
                                  <div>
                                    <p className="text-sm font-medium">{item.reference}</p>
                                    <p className="text-xs text-muted-foreground">{item.description}</p>
                                  </div>
                                </div>

                                <div className="text-right">
                                  <p
                                    className={`font-medium ${
                                      item.type === "sale"
                                        ? "text-blue-600 dark:text-blue-400"
                                        : item.type === "payment"
                                          ? "text-green-600 dark:text-green-400"
                                          : "text-red-600 dark:text-red-400"
                                    }`}
                                  >
                                    {item.type === "expense" ? "-" : "+"}
                                    {formatGMD(safeNumber(item.amount))}
                                  </p>
                                  {item.status && (
                                    <p className="text-xs text-muted-foreground capitalize">{item.status}</p>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="mt-4 pt-4 border-t flex justify-between text-sm font-medium">
                            <span>Day Total</span>
                            <span
                              className={
                                totals.sales + totals.payments - totals.expenses >= 0
                                  ? "text-green-600 dark:text-green-400"
                                  : "text-red-600 dark:text-red-400"
                              }
                            >
                              {formatGMD(totals.sales + totals.payments - totals.expenses)}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="summary" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Settlement Summary</CardTitle>
              <CardDescription>High-level overview of settlement data</CardDescription>
            </CardHeader>
            <CardContent>
              {settlement ? (
                <div className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-3">
                    <div className="space-y-2">
                      <h3 className="font-semibold">Sales Summary</h3>
                      <div className="space-y-1">
                        <div className="flex justify-between">
                          <span className="text-sm">Total Invoices:</span>
                          <span className="font-medium">{safeNumber(settlement.sales.count)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-sm">Total Revenue:</span>
                          <span className="font-medium">{formatGMD(safeNumber(settlement.sales.total))}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-sm">Amount Collected:</span>
                          <span className="font-medium text-green-600 dark:text-green-400">
                            {formatGMD(safeNumber(settlement.sales.collected))}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-sm">Outstanding:</span>
                          <span className="font-medium text-amber-600 dark:text-amber-400">
                            {formatGMD(safeNumber(settlement.sales.outstanding))}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h3 className="font-semibold">Expenses Summary</h3>
                      <div className="space-y-1">
                        <div className="flex justify-between">
                          <span className="text-sm">Total Expenses:</span>
                          <span className="font-medium">{safeNumber(settlement.expenses.count)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-sm">Total Amount:</span>
                          <span className="font-medium">{formatGMD(safeNumber(settlement.expenses.total))}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-sm">Approved:</span>
                          <span className="font-medium text-green-600 dark:text-green-400">
                            {formatGMD(safeNumber(settlement.expenses.approved))}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-sm">Pending:</span>
                          <span className="font-medium text-red-600 dark:text-red-400">
                            {formatGMD(safeNumber(settlement.expenses.pending))}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h3 className="font-semibold">Net Position</h3>
                      <div className="space-y-1">
                        <div className="flex justify-between">
                          <span className="text-sm">Total Collected:</span>
                          <span className="font-medium">{formatGMD(safeNumber(settlement.payments.total))}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-sm">Total Expenses:</span>
                          <span className="font-medium">{formatGMD(safeNumber(settlement.expenses.total))}</span>
                        </div>
                        <Separator />
                        <div className="flex justify-between">
                          <span className="text-sm font-medium">Net Position:</span>
                          <span
                            className={`font-bold ${
                              safeNumber(settlement.netPosition) >= 0
                                ? "text-green-600 dark:text-green-400"
                                : "text-red-600 dark:text-red-400"
                            }`}
                          >
                            {formatGMD(safeNumber(settlement.netPosition))}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {advancedSummary && (
                    <div className="grid gap-4 md:grid-cols-3 pt-4 border-t">
                      <div className="rounded-lg border p-4">
                        <p className="text-sm text-muted-foreground">Expected Cash</p>
                        <p className="text-xl font-bold">{formatGMD(safeNumber(advancedSummary.cashAccountability.expectedCash))}</p>
                      </div>
                      <div className="rounded-lg border p-4">
                        <p className="text-sm text-muted-foreground">Counted Cash</p>
                        <p className="text-xl font-bold">{formatGMD(safeNumber(actualCashCounted))}</p>
                      </div>
                      <div className="rounded-lg border p-4">
                        <p className="text-sm text-muted-foreground">Variance</p>
                        <p
                          className={`text-xl font-bold ${
                            variance === 0
                              ? "text-muted-foreground"
                              : variance > 0
                                ? "text-green-600 dark:text-green-400"
                                : "text-red-600 dark:text-red-400"
                          }`}
                        >
                          {formatGMD(variance)}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-center text-muted-foreground py-8">
                  {isLoading ? "Loading summary..." : "No settlement data available"}
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="modules" className="space-y-4">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Creditors & Suppliers</CardTitle>
                <CardDescription>Supplier obligations and supplier base</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-lg bg-muted/40 p-4">
                    <p className="text-sm text-muted-foreground">Creditor Balance</p>
                    <p className="text-xl font-bold">{formatGMD(creditorsTotal)}</p>
                  </div>
                  <div className="rounded-lg bg-muted/40 p-4">
                    <p className="text-sm text-muted-foreground">Suppliers</p>
                    <p className="text-xl font-bold">{suppliers.length}</p>
                  </div>
                </div>

                <div className="space-y-2">
                  {creditors.slice(0, 8).map((item: any) => (
                    <div key={`cred-${item.id}`} className="flex items-center justify-between border-b pb-2 last:border-0">
                      <div>
                        <p className="font-medium">{item.name}</p>
                        <p className="text-xs text-muted-foreground">{item.phone || "No phone"}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-medium">{formatGMD(safeNumber(item.currentBalance || item.remainingBalance))}</p>
                        <p className="text-xs text-muted-foreground">{safeNumber(item.unpaidBatches)} unpaid batches</p>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Debtors</CardTitle>
                <CardDescription>Customer receivables and open invoice exposure</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-lg bg-muted/40 p-4">
                    <p className="text-sm text-muted-foreground">Debtor Balance</p>
                    <p className="text-xl font-bold">{formatGMD(debtorsTotal)}</p>
                  </div>
                  <div className="rounded-lg bg-muted/40 p-4">
                    <p className="text-sm text-muted-foreground">Debtor Accounts</p>
                    <p className="text-xl font-bold">{debtors.length}</p>
                  </div>
                </div>

                <div className="space-y-2">
                  {debtors.slice(0, 8).map((item: any) => (
                    <div key={`debt-${item.id}`} className="flex items-center justify-between border-b pb-2 last:border-0">
                      <div>
                        <p className="font-medium">{item.name}</p>
                        <p className="text-xs text-muted-foreground">{item.type || "customer"}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-medium">{formatGMD(safeNumber(item.currentBalance || item.balance))}</p>
                        <p className="text-xs text-muted-foreground">{safeNumber(item.outstandingInvoices)} invoices</p>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Expenses</CardTitle>
                <CardDescription>Expense records and approval status</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {expensesList.slice(0, 8).map((item: any) => (
                  <div key={`exp-${item.id}`} className="flex items-center justify-between border-b pb-2 last:border-0">
                    <div>
                      <p className="font-medium">{item.description || "Expense"}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.expenseDate ? format(new Date(item.expenseDate), "MMM d, yyyy") : "-"}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-medium">{formatGMD(safeNumber(item.amount))}</p>
                      <p className="text-xs text-muted-foreground">{item.isApproved ? "Approved" : "Pending"}</p>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Stock Movements</CardTitle>
                <CardDescription>Inventory activity included in settlement review</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {stockMovements.slice(0, 8).map((item: any) => (
                  <div key={`sm-${item.id}`} className="flex items-center justify-between border-b pb-2 last:border-0">
                    <div>
                      <p className="font-medium">{item.productName || "Product"}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.movementType || "-"} • {item.createdAt ? format(new Date(item.createdAt), "MMM d, yyyy") : "-"}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-medium">{safeNumber(item.quantity)}</p>
                      <p className="text-xs text-muted-foreground">{formatGMD(safeNumber(item.totalValue))}</p>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}