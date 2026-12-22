import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { format, differenceInDays } from "date-fns";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Plus,
  Phone,
  Mail,
  Users,
  Calendar,
  CheckCircle,
  Clock,
  Loader2,
  Trash2,
  Edit,
  Search,
  DollarSign,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  TrendingDown,
  HandCoins,
  FileText,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { formatGMD } from "@/components/currency-display";
import type { FollowUp, Customer, Supplier } from "@shared/schema";
import { BackDeskModuleTools } from "@/components/backdesk-module-tools";

const followUpSchema = z.object({
  customerId: z.number({ required_error: "Customer is required" }),
  type: z.string().min(1, "Type is required"),
  subject: z.string().min(1, "Subject is required"),
  notes: z.string().optional(),
  dueDate: z.string().min(1, "Due date is required"),
  assignedTo: z.number().optional().nullable(),
});

type FollowUpFormData = z.infer<typeof followUpSchema>;

type FollowUpWithDetails = FollowUp & {
  customerName: string;
  assignedToName?: string;
};

interface CustomerWithBalance extends Customer {
  outstandingBalance?: number;
  salesCount?: number;
}

interface SupplierWithBalance extends Supplier {
  amountOwed?: number;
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

const followUpTypes = [
  { value: "call", label: "Phone Call", icon: Phone },
  { value: "email", label: "Email", icon: Mail },
  { value: "visit", label: "Visit", icon: Users },
  { value: "meeting", label: "Meeting", icon: Calendar },
  { value: "payment", label: "Payment Reminder", icon: DollarSign },
];

function formatDateSafe(value: string | Date | null | undefined) {
  if (!value) return "-";
  const date =
    value instanceof Date ? value : new Date(String(value).replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return String(value);
  return format(date, "MMM d, yyyy");
}

export default function FollowUpsPage() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingFollowUp, setEditingFollowUp] = useState<FollowUpWithDetails | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [manualDebtSearchQuery, setManualDebtSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("follow-ups");
  const [expandedDebtors, setExpandedDebtors] = useState<Set<number>>(new Set());
  const { toast } = useToast();

  // Pagination states
  const [followUpsPage, setFollowUpsPage] = useState(1);
  const [followUpsPerPage, setFollowUpsPerPage] = useState(10);
  const [debtorsPage, setDebtorsPage] = useState(1);
  const [debtorsPerPage, setDebtorsPerPage] = useState(10);
  const [manualDebtsPage, setManualDebtsPage] = useState(1);
  const [manualDebtsPerPage, setManualDebtsPerPage] = useState(10);

  const { data: followUps = [], isLoading } = useQuery<FollowUpWithDetails[]>({
    queryKey: ["/api/follow-ups"],
  });

  const { data: customers = [] } = useQuery<CustomerWithBalance[]>({
    queryKey: ["/api/customers"],
  });

  const { data: suppliers = [] } = useQuery<SupplierWithBalance[]>({
    queryKey: ["/api/suppliers"],
  });

  const { data: manualDebts = [] } = useQuery<ManualDebt[]>({
    queryKey: ["/api/manual-debts"],
  });

  const form = useForm<FollowUpFormData>({
    resolver: zodResolver(followUpSchema),
    defaultValues: {
      customerId: undefined,
      type: "",
      subject: "",
      notes: "",
      dueDate: "",
      assignedTo: null,
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: FollowUpFormData) => {
      const res = await apiRequest("POST", "/api/follow-ups", {
        ...data,
        dueDate: new Date(data.dueDate).toISOString(),
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to create follow-up");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/follow-ups"] });
      setIsDialogOpen(false);
      form.reset();
      toast({ title: "Follow-up created successfully" });
    },
    onError: (error: Error) => {
      toast({ title: error.message || "Failed to create follow-up", variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: Partial<FollowUpFormData> }) => {
      const res = await apiRequest("PUT", `/api/follow-ups/${id}`, {
        ...data,
        dueDate: data.dueDate ? new Date(data.dueDate).toISOString() : undefined,
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to update follow-up");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/follow-ups"] });
      setIsDialogOpen(false);
      setEditingFollowUp(null);
      form.reset();
      toast({ title: "Follow-up updated successfully" });
    },
    onError: (error: Error) => {
      toast({ title: error.message || "Failed to update follow-up", variant: "destructive" });
    },
  });

  const completeMutation = useMutation({
    mutationFn: async (id: number) => {
      return apiRequest("POST", `/api/follow-ups/${id}/complete`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/follow-ups"] });
      toast({ title: "Follow-up marked as complete" });
    },
    onError: () => {
      toast({ title: "Failed to complete follow-up", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      return apiRequest("DELETE", `/api/follow-ups/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/follow-ups"] });
      toast({ title: "Follow-up deleted successfully" });
    },
    onError: () => {
      toast({ title: "Failed to delete follow-up", variant: "destructive" });
    },
  });

  const onSubmit = (data: FollowUpFormData) => {
    if (editingFollowUp) {
      updateMutation.mutate({ id: editingFollowUp.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const handleEdit = (followUp: FollowUpWithDetails) => {
    setEditingFollowUp(followUp);
    form.reset({
      customerId: followUp.customerId,
      type: followUp.type,
      subject: followUp.subject,
      notes: followUp.notes || "",
      dueDate: followUp.dueDate ? format(new Date(followUp.dueDate), "yyyy-MM-dd'T'HH:mm") : "",
      assignedTo: followUp.assignedTo,
    });
    setIsDialogOpen(true);
  };

  const handleDialogClose = () => {
    setIsDialogOpen(false);
    setEditingFollowUp(null);
    form.reset();
  };

  const createPaymentFollowUp = (customer: CustomerWithBalance) => {
    form.reset({
      customerId: customer.id,
      type: "payment",
      subject: `Payment reminder - Outstanding: ${formatGMD(customer.currentBalance)}`,
      notes: "",
      dueDate: format(new Date(), "yyyy-MM-dd'T'HH:mm"),
      assignedTo: null,
    });
    setIsDialogOpen(true);
  };

  const createManualDebtFollowUp = (debt: ManualDebt) => {
    if (!debt.customerId) {
      toast({
        title: "No linked customer",
        description: "This manual debt is not linked to a customer record, so follow-up cannot be created here.",
        variant: "destructive",
      });
      return;
    }

    form.reset({
      customerId: debt.customerId,
      type: "payment",
      subject: `Manual debt follow-up - ${String(debt.debtType).replace(/_/g, " ")} - Balance: ${formatGMD(debt.balance)}`,
      notes: debt.description || "",
      dueDate: format(new Date(), "yyyy-MM-dd'T'HH:mm"),
      assignedTo: null,
    });
    setIsDialogOpen(true);
  };

  // Filtering and pagination for follow-ups
  const filteredFollowUps = useMemo(() => {
    return followUps.filter((f) => {
      const matchesStatus = statusFilter === "all" || f.status === statusFilter;
      const matchesSearch =
        searchQuery === "" ||
        f.customerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        f.subject.toLowerCase().includes(searchQuery.toLowerCase());

      return matchesStatus && matchesSearch;
    });
  }, [followUps, statusFilter, searchQuery]);

  useEffect(() => {
    setFollowUpsPage(1);
  }, [statusFilter, searchQuery]);

  const totalFollowUps = filteredFollowUps.length;
  const totalFollowUpsPages = Math.ceil(totalFollowUps / followUpsPerPage);
  const followUpsStartIndex = (followUpsPage - 1) * followUpsPerPage;
  const followUpsEndIndex = followUpsStartIndex + followUpsPerPage;
  const paginatedFollowUps = filteredFollowUps.slice(followUpsStartIndex, followUpsEndIndex);

  const goToPrevFollowUpsPage = () => setFollowUpsPage((p) => Math.max(p - 1, 1));
  const goToNextFollowUpsPage = () => setFollowUpsPage((p) => Math.min(p + 1, totalFollowUpsPages));

  // Debtors (filtered and paginated)
  const debtors = useMemo(() => {
    return customers
      .filter((c) => parseFloat(c.currentBalance || "0") > 0)
      .sort((a, b) => parseFloat(b.currentBalance || "0") - parseFloat(a.currentBalance || "0"));
  }, [customers]);

  const totalDebtors = debtors.length;
  const totalDebtorsPages = Math.ceil(totalDebtors / debtorsPerPage);
  const debtorsStartIndex = (debtorsPage - 1) * debtorsPerPage;
  const debtorsEndIndex = debtorsStartIndex + debtorsPerPage;
  const paginatedDebtors = debtors.slice(debtorsStartIndex, debtorsEndIndex);

  useEffect(() => {
    setDebtorsPage(1);
  }, [debtors.length]); // reset when debtors list changes

  const goToPrevDebtorsPage = () => setDebtorsPage((p) => Math.max(p - 1, 1));
  const goToNextDebtorsPage = () => setDebtorsPage((p) => Math.min(p + 1, totalDebtorsPages));

  // Manual debts filtering and pagination
  const filteredManualDebts = useMemo(() => {
    return manualDebts
      .filter((d) => (parseFloat(d.balance || "0") || 0) > 0)
      .filter((d) => {
        if (!manualDebtSearchQuery) return true;
        const q = manualDebtSearchQuery.toLowerCase();
        return (
          String(d.customerName || d.debtorName || "").toLowerCase().includes(q) ||
          String(d.description || "").toLowerCase().includes(q) ||
          String(d.debtType || "").toLowerCase().includes(q) ||
          String(d.referenceNumber || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (parseFloat(b.balance || "0") || 0) - (parseFloat(a.balance || "0") || 0));
  }, [manualDebts, manualDebtSearchQuery]);

  useEffect(() => {
    setManualDebtsPage(1);
  }, [manualDebtSearchQuery, manualDebts.length]);

  const totalManualDebts = filteredManualDebts.length;
  const totalManualDebtsPages = Math.ceil(totalManualDebts / manualDebtsPerPage);
  const manualDebtsStartIndex = (manualDebtsPage - 1) * manualDebtsPerPage;
  const manualDebtsEndIndex = manualDebtsStartIndex + manualDebtsPerPage;
  const paginatedManualDebts = filteredManualDebts.slice(manualDebtsStartIndex, manualDebtsEndIndex);

  const goToPrevManualDebtsPage = () => setManualDebtsPage((p) => Math.max(p - 1, 1));
  const goToNextManualDebtsPage = () => setManualDebtsPage((p) => Math.min(p + 1, totalManualDebtsPages));

  const creditors = useMemo(() => {
    return suppliers.filter((s) => s.notes && s.notes.includes("owed"));
  }, [suppliers]);

  const pendingCount = followUps.filter((f) => f.status === "pending").length;
  const completedCount = followUps.filter((f) => f.status === "completed").length;
  const overdueCount = followUps.filter(
    (f) => f.status === "pending" && new Date(f.dueDate) < new Date()
  ).length;

  const totalDebtorsBalance = useMemo(() => {
    return debtors.reduce((sum, c) => sum + parseFloat(c.currentBalance || "0"), 0);
  }, [debtors]);

  const totalManualDebtBalance = useMemo(() => {
    return filteredManualDebts.reduce((sum, d) => sum + (parseFloat(d.balance || "0") || 0), 0);
  }, [filteredManualDebts]);

  const getFollowUpIcon = (type: string) => {
    const typeConfig = followUpTypes.find((t) => t.value === type);
    return typeConfig?.icon || Phone;
  };

  const getStatusBadgeVariant = (
    status: string
  ): "default" | "secondary" | "destructive" | "outline" => {
    switch (status) {
      case "completed":
        return "default";
      case "pending":
        return "secondary";
      case "cancelled":
        return "outline";
      default:
        return "secondary";
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64" data-testid="loading-spinner">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-6">
      <BackDeskModuleTools moduleKey="follow_ups" moduleLabel="Follow-ups" tables={['follow_ups', 'appointments']} />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold" data-testid="text-page-title">
            Follow-ups & Collections
          </h1>
          <p className="text-muted-foreground">
            Manage follow-ups, debtors, manual debts, and collections
          </p>
        </div>

        <Dialog
          open={isDialogOpen}
          onOpenChange={(open) => {
            if (!open) handleDialogClose();
            else setIsDialogOpen(true);
          }}
        >
          <DialogTrigger asChild>
            <Button
              data-testid="button-add-followup"
              onClick={() => {
                setEditingFollowUp(null);
                form.reset();
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              <span className="hidden sm:inline">Add Follow-up</span>
              <span className="sm:hidden">Add</span>
            </Button>
          </DialogTrigger>

          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingFollowUp ? "Edit Follow-up" : "New Follow-up"}</DialogTitle>
            </DialogHeader>

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="customerId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Customer</FormLabel>
                      <Select
                        value={field.value?.toString() || ""}
                        onValueChange={(value) => field.onChange(parseInt(value))}
                      >
                        <FormControl>
                          <SelectTrigger data-testid="select-customer">
                            <SelectValue placeholder="Select customer" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {customers.map((customer) => (
                            <SelectItem key={customer.id} value={customer.id.toString()}>
                              <div className="flex items-center justify-between w-full gap-2">
                                <span>{customer.name}</span>
                                {parseFloat(customer.currentBalance || "0") > 0 && (
                                  <span className="text-xs text-destructive">
                                    ({formatGMD(customer.currentBalance)})
                                  </span>
                                )}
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
                  name="type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Type</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger data-testid="select-type">
                            <SelectValue placeholder="Select type" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {followUpTypes.map((type) => (
                            <SelectItem key={type.value} value={type.value}>
                              <div className="flex items-center gap-2">
                                <type.icon className="h-4 w-4" />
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
                  name="subject"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Subject</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Follow-up subject"
                          {...field}
                          data-testid="input-subject"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="dueDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Due Date</FormLabel>
                      <FormControl>
                        <Input type="datetime-local" {...field} data-testid="input-due-date" />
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
                          {...field}
                          data-testid="input-notes"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-4">
                  <Button type="button" variant="outline" onClick={handleDialogClose}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={createMutation.isPending || updateMutation.isPending}
                    data-testid="button-submit-followup"
                  >
                    {(createMutation.isPending || updateMutation.isPending) && (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    )}
                    {editingFollowUp ? "Update" : "Create"}
                  </Button>
                </div>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 sm:h-12 sm:w-12 items-center justify-center rounded-lg bg-yellow-100 dark:bg-yellow-900/30">
                <Clock className="h-5 w-5 sm:h-6 sm:w-6 text-yellow-600 dark:text-yellow-400" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-muted-foreground truncate">Pending</p>
                <p className="text-lg sm:text-2xl font-bold" data-testid="text-pending-count">
                  {pendingCount}
                </p>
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
                <p className="text-xs sm:text-sm text-muted-foreground truncate">Overdue</p>
                <p
                  className="text-lg sm:text-2xl font-bold text-destructive"
                  data-testid="text-overdue-count"
                >
                  {overdueCount}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 sm:h-12 sm:w-12 items-center justify-center rounded-lg bg-green-100 dark:bg-green-900/30">
                <CheckCircle className="h-5 w-5 sm:h-6 sm:w-6 text-green-600 dark:text-green-400" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-muted-foreground truncate">Completed</p>
                <p className="text-lg sm:text-2xl font-bold" data-testid="text-completed-count">
                  {completedCount}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 sm:h-12 sm:w-12 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900/30">
                <TrendingDown className="h-5 w-5 sm:h-6 sm:w-6 text-blue-600 dark:text-blue-400" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-muted-foreground truncate">Total Owed</p>
                <p
                  className="text-lg sm:text-2xl font-bold truncate"
                  data-testid="text-total-owed"
                >
                  {formatGMD(totalDebtorsBalance + totalManualDebtBalance)}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="follow-ups" className="flex-1 sm:flex-none" data-testid="tab-follow-ups">
            Follow-ups
          </TabsTrigger>
          <TabsTrigger value="debtors" className="flex-1 sm:flex-none" data-testid="tab-debtors">
            Debtors ({debtors.length})
          </TabsTrigger>
          <TabsTrigger value="manual-debts" className="flex-1 sm:flex-none" data-testid="tab-manual-debts">
            Manual Debts ({filteredManualDebts.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="follow-ups" className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search follow-ups..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
                data-testid="input-search-followups"
              />
            </div>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-[180px]" data-testid="select-status-filter">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="completed">Completed</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {filteredFollowUps.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16">
                <Calendar className="h-16 w-16 text-muted-foreground/50 mb-4" />
                <h3 className="text-lg font-medium mb-2">No follow-ups found</h3>
                <p className="text-sm text-muted-foreground mb-4 text-center">
                  {searchQuery || statusFilter !== "all"
                    ? "Try adjusting your search or filters"
                    : "Create your first follow-up to get started"}
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="space-y-3">
                {paginatedFollowUps.map((followUp) => {
                  const TypeIcon = getFollowUpIcon(followUp.type);
                  const isOverdue =
                    followUp.status === "pending" && new Date(followUp.dueDate) < new Date();
                  const daysUntilDue = differenceInDays(new Date(followUp.dueDate), new Date());

                  return (
                    <Card key={followUp.id} className={isOverdue ? "border-destructive" : ""}>
                      <CardContent className="p-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <div
                              className={`flex h-10 w-10 items-center justify-center rounded-lg flex-shrink-0 ${
                                isOverdue ? "bg-red-100 dark:bg-red-900/30" : "bg-primary/10"
                              }`}
                            >
                              <TypeIcon
                                className={`h-5 w-5 ${
                                  isOverdue ? "text-red-600 dark:text-red-400" : ""
                                }`}
                              />
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 mb-1">
                                <p
                                  className="font-medium"
                                  data-testid={`text-followup-customer-${followUp.id}`}
                                >
                                  {followUp.customerName}
                                </p>
                                <Badge
                                  variant={getStatusBadgeVariant(followUp.status)}
                                  className="no-default-hover-elevate no-default-active-elevate"
                                >
                                  {followUp.status}
                                </Badge>
                              </div>

                              <p
                                className="text-sm text-muted-foreground truncate"
                                data-testid={`text-followup-subject-${followUp.id}`}
                              >
                                {followUp.subject}
                              </p>

                              <p
                                className={`text-xs mt-1 ${
                                  isOverdue ? "text-destructive font-medium" : "text-muted-foreground"
                                }`}
                              >
                                {isOverdue
                                  ? `Overdue by ${Math.abs(daysUntilDue)} day${
                                      Math.abs(daysUntilDue) !== 1 ? "s" : ""
                                    }`
                                  : `Due: ${format(new Date(followUp.dueDate), "MMM d, yyyy h:mm a")}`}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 justify-end">
                            {followUp.status === "pending" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => completeMutation.mutate(followUp.id)}
                                disabled={completeMutation.isPending}
                                data-testid={`button-complete-${followUp.id}`}
                              >
                                <CheckCircle className="h-4 w-4 sm:mr-1" />
                                <span className="hidden sm:inline">Complete</span>
                              </Button>
                            )}

                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => handleEdit(followUp)}
                              data-testid={`button-edit-${followUp.id}`}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>

                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => deleteMutation.mutate(followUp.id)}
                              disabled={deleteMutation.isPending}
                              data-testid={`button-delete-${followUp.id}`}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
              {filteredFollowUps.length > 0 && (
                <div className="flex flex-col items-center justify-between gap-4 sm:flex-row pt-4">
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">Rows per page:</span>
                    <Select
                      value={followUpsPerPage.toString()}
                      onValueChange={(value) => {
                        setFollowUpsPerPage(Number(value));
                        setFollowUpsPage(1);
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
                      onClick={goToPrevFollowUpsPage}
                      disabled={followUpsPage === 1}
                    >
                      <ChevronLeft className="h-4 w-4" />
                      Previous
                    </Button>
                    <span className="text-sm">
                      Page {followUpsPage} of {totalFollowUpsPages || 1}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={goToNextFollowUpsPage}
                      disabled={followUpsPage === totalFollowUpsPages || totalFollowUpsPages === 0}
                    >
                      Next
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="text-sm text-muted-foreground">
                    Showing {followUpsStartIndex + 1}–{Math.min(followUpsEndIndex, totalFollowUps)} of {totalFollowUps} follow-ups
                  </div>
                </div>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="debtors" className="space-y-4">
          {debtors.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16">
                <Users className="h-16 w-16 text-muted-foreground/50 mb-4" />
                <h3 className="text-lg font-medium mb-2">No outstanding balances</h3>
                <p className="text-sm text-muted-foreground text-center">
                  All customers have settled their accounts
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="space-y-3">
                {paginatedDebtors.map((customer) => {
                  const isExpanded = expandedDebtors.has(customer.id);
                  const balance = parseFloat(customer.currentBalance || "0");
                  const existingFollowUp = followUps.find(
                    (f) => f.customerId === customer.id && f.status === "pending"
                  );

                  return (
                    <Card key={customer.id}>
                      <Collapsible
                        open={isExpanded}
                        onOpenChange={() => {
                          const newExpanded = new Set(expandedDebtors);
                          if (newExpanded.has(customer.id)) {
                            newExpanded.delete(customer.id);
                          } else {
                            newExpanded.add(customer.id);
                          }
                          setExpandedDebtors(newExpanded);
                        }}
                      >
                        <CollapsibleTrigger asChild>
                          <CardContent className="p-4 cursor-pointer hover-elevate">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-destructive/10 flex-shrink-0">
                                  <span className="text-sm font-medium text-destructive">
                                    {customer.name.charAt(0).toUpperCase()}
                                  </span>
                                </div>

                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <p
                                      className="font-medium truncate"
                                      data-testid={`text-debtor-name-${customer.id}`}
                                    >
                                      {customer.name}
                                    </p>
                                    {existingFollowUp && (
                                      <Badge
                                        variant="secondary"
                                        className="no-default-hover-elevate no-default-active-elevate text-xs"
                                      >
                                        <Clock className="h-3 w-3 mr-1" />
                                        Has follow-up
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="text-sm text-muted-foreground">
                                    {customer.phone || "No phone"}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-3 justify-between sm:justify-end">
                                <div className="text-right">
                                  <p className="text-sm text-muted-foreground">Outstanding</p>
                                  <p
                                    className="font-bold text-destructive text-lg"
                                    data-testid={`text-debtor-balance-${customer.id}`}
                                  >
                                    {formatGMD(balance)}
                                  </p>
                                </div>

                                <div className="flex items-center gap-2">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      createPaymentFollowUp(customer);
                                    }}
                                    data-testid={`button-followup-${customer.id}`}
                                  >
                                    <Phone className="h-4 w-4 sm:mr-1" />
                                    <span className="hidden sm:inline">Follow-up</span>
                                  </Button>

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
                          <div className="px-4 pb-4 border-t pt-4 space-y-3">
                            <div className="grid grid-cols-2 gap-4 text-sm">
                              <div>
                                <p className="text-muted-foreground">Customer Type</p>
                                <p className="font-medium capitalize">{customer.type}</p>
                              </div>
                              <div>
                                <p className="text-muted-foreground">Credit Limit</p>
                                <p className="font-medium">{formatGMD(customer.creditLimit || "0")}</p>
                              </div>
                              {customer.email && (
                                <div>
                                  <p className="text-muted-foreground">Email</p>
                                  <p className="font-medium truncate">{customer.email}</p>
                                </div>
                              )}
                              {customer.address && (
                                <div>
                                  <p className="text-muted-foreground">Address</p>
                                  <p className="font-medium truncate">{customer.address}</p>
                                </div>
                              )}
                            </div>

                            {customer.notes && (
                              <div>
                                <p className="text-sm text-muted-foreground">Notes</p>
                                <p className="text-sm">{customer.notes}</p>
                              </div>
                            )}
                          </div>
                        </CollapsibleContent>
                      </Collapsible>
                    </Card>
                  );
                })}
              </div>
              {debtors.length > 0 && (
                <div className="flex flex-col items-center justify-between gap-4 sm:flex-row pt-4">
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">Rows per page:</span>
                    <Select
                      value={debtorsPerPage.toString()}
                      onValueChange={(value) => {
                        setDebtorsPerPage(Number(value));
                        setDebtorsPage(1);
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
                      onClick={goToPrevDebtorsPage}
                      disabled={debtorsPage === 1}
                    >
                      <ChevronLeft className="h-4 w-4" />
                      Previous
                    </Button>
                    <span className="text-sm">
                      Page {debtorsPage} of {totalDebtorsPages || 1}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={goToNextDebtorsPage}
                      disabled={debtorsPage === totalDebtorsPages || totalDebtorsPages === 0}
                    >
                      Next
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="text-sm text-muted-foreground">
                    Showing {debtorsStartIndex + 1}–{Math.min(debtorsEndIndex, totalDebtors)} of {totalDebtors} debtors
                  </div>
                </div>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="manual-debts" className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search manual debts..."
                value={manualDebtSearchQuery}
                onChange={(e) => setManualDebtSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>

          {filteredManualDebts.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16">
                <HandCoins className="h-16 w-16 text-muted-foreground/50 mb-4" />
                <h3 className="text-lg font-medium mb-2">No manual debts found</h3>
                <p className="text-sm text-muted-foreground text-center">
                  Manual debts with outstanding balances will appear here
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="space-y-3">
                {paginatedManualDebts.map((debt) => {
                  const balance = parseFloat(debt.balance || "0") || 0;
                  const hasPendingFollowUp =
                    !!debt.customerId &&
                    followUps.some(
                      (f) =>
                        f.customerId === debt.customerId &&
                        f.status === "pending" &&
                        f.subject.toLowerCase().includes("manual debt")
                    );

                  return (
                    <Card key={debt.id}>
                      <CardContent className="p-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-orange-100 dark:bg-orange-900/30 flex-shrink-0">
                              <FileText className="h-5 w-5 text-orange-600 dark:text-orange-400" />
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 mb-1">
                                <p className="font-medium truncate">
                                  {debt.customerName || debt.debtorName || "Unknown debtor"}
                                </p>

                                <Badge variant="outline" className="capitalize">
                                  {String(debt.debtType || "").replace(/_/g, " ")}
                                </Badge>

                                <Badge
                                  variant={
                                    debt.status === "paid"
                                      ? "default"
                                      : debt.status === "partial"
                                        ? "secondary"
                                        : "destructive"
                                  }
                                  className="capitalize"
                                >
                                  {debt.status}
                                </Badge>

                                {hasPendingFollowUp && (
                                  <Badge variant="secondary" className="text-xs">
                                    <Clock className="h-3 w-3 mr-1" />
                                    Has follow-up
                                  </Badge>
                                )}
                              </div>

                              <p className="text-sm text-muted-foreground">
                                {debt.description || "No description"}
                              </p>

                              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                                <span>Total: {formatGMD(debt.amount)}</span>
                                <span>Paid: {formatGMD(debt.amountPaid)}</span>
                                <span>Balance: {formatGMD(debt.balance)}</span>
                                <span>Due: {formatDateSafe(debt.dueDate)}</span>
                                {debt.referenceNumber && <span>Ref: {debt.referenceNumber}</span>}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 justify-between sm:justify-end">
                            <div className="text-right">
                              <p className="text-sm text-muted-foreground">Outstanding</p>
                              <p className="font-bold text-destructive text-lg">
                                {formatGMD(balance)}
                              </p>
                            </div>

                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => createManualDebtFollowUp(debt)}
                              disabled={!debt.customerId}
                            >
                              <Phone className="h-4 w-4 sm:mr-1" />
                              <span className="hidden sm:inline">Follow-up</span>
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
              {filteredManualDebts.length > 0 && (
                <div className="flex flex-col items-center justify-between gap-4 sm:flex-row pt-4">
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
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}