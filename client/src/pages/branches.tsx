import { useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Building2,
  Loader2,
  Plus,
  Pencil,
  TrendingUp,
  Users,
  Wallet,
  Receipt,
  Search,
  MapPin,
  Phone,
  UserRound,
  Package,
  ShoppingCart,
  Bell,
  Eye,
  CheckCircle2,
  XCircle,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";

type Branch = {
  id: number;
  name: string;
  code: string;
  location?: string | null;
  phone?: string | null;
  managerName?: string | null;
  openingFloat?: string | number;
  isDefault?: boolean;
  isActive?: boolean;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

type BranchPerformance = Branch & {
  salesCount: number;
  revenue: string | number;
  collected: string | number;
  outstanding: string | number;
  expenseCount: number;
  expenses: string | number;
  orderCount: number;
  orderValue: string | number;
  userCount: number;
  productCount?: number;
  customerCount?: number;
  supplierCount?: number;
  notificationCount?: number;
  inventoryValue?: string | number;
  profit: string | number;
};

const emptyForm = {
  name: "",
  code: "",
  location: "",
  phone: "",
  managerName: "",
  openingFloat: "0",
  notes: "",
  isActive: true,
};

function money(value: unknown) {
  const amount = Number(value || 0);
  return `GMD ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function todayString() {
  return new Date().toISOString().slice(0, 10);
}

function daysAgoString(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

function normalizeCodePreview(value: string) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
}

export default function BranchesPage() {
  const { toast } = useToast();
  const { isBackDesk } = useAuth();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [viewing, setViewing] = useState<BranchPerformance | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [fromDate, setFromDate] = useState(daysAgoString(30));
  const [toDate, setToDate] = useState(todayString());

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const performanceUrl = `/api/shops/performance?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`;

  const { data: branches = [], isLoading } = useQuery<Branch[]>({ queryKey: ["/api/shops"] });
  const { data: performance, isLoading: loadingPerformance } = useQuery<{ branches: BranchPerformance[] }>({
    queryKey: [performanceUrl],
  });

  const branchPerformance = performance?.branches || [];

  const filteredBranches = useMemo(() => {
    const term = search.trim().toLowerCase();
    return branchPerformance.filter((branch) => {
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && branch.isActive !== false) ||
        (statusFilter === "inactive" && branch.isActive === false);
      const matchesSearch = !term || [branch.name, branch.code, branch.location, branch.phone, branch.managerName]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
      return matchesStatus && matchesSearch;
    });
  }, [branchPerformance, search, statusFilter]);

  // Reset page when filters change
  useMemo(() => {
    setCurrentPage(1);
  }, [search, statusFilter, fromDate, toDate]);

  // Pagination calculation
  const totalItems = filteredBranches.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedBranches = filteredBranches.slice(startIndex, endIndex);

  const goToPreviousPage = () => setCurrentPage((p) => Math.max(p - 1, 1));
  const goToNextPage = () => setCurrentPage((p) => Math.min(p + 1, totalPages));

  const totals = useMemo(() => filteredBranches.reduce(
    (acc, branch) => ({
      revenue: acc.revenue + Number(branch.revenue || 0),
      collected: acc.collected + Number(branch.collected || 0),
      outstanding: acc.outstanding + Number(branch.outstanding || 0),
      expenses: acc.expenses + Number(branch.expenses || 0),
      profit: acc.profit + Number(branch.profit || 0),
      users: acc.users + Number(branch.userCount || 0),
      active: acc.active + (branch.isActive === false ? 0 : 1),
      inactive: acc.inactive + (branch.isActive === false ? 1 : 0),
      sales: acc.sales + Number(branch.salesCount || 0),
    }),
    { revenue: 0, collected: 0, outstanding: 0, expenses: 0, profit: 0, users: 0, active: 0, inactive: 0, sales: 0 },
  ), [filteredBranches]);

  const bestBranch = useMemo(() => {
    return [...filteredBranches].sort((a, b) => Number(b.profit || 0) - Number(a.profit || 0))[0];
  }, [filteredBranches]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const name = form.name.trim();
      const code = normalizeCodePreview(form.code || form.name);
      if (!name) throw new Error("Branch name is required");
      if (!code) throw new Error("Branch code is required");
      if (Number(form.openingFloat || 0) < 0) throw new Error("Opening float cannot be negative");

      const method = editing ? "PATCH" : "POST";
      const url = editing ? `/api/shops/${editing.id}` : "/api/shops";
      const payload = { ...form, name, code };
      const res = await apiRequest(method, url, payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/shops"] });
      queryClient.invalidateQueries({ queryKey: [performanceUrl] });
      queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0]).startsWith("/api/shops/performance") });
      setDialogOpen(false);
      setEditing(null);
      setForm(emptyForm);
      toast({ title: editing ? "Branch updated" : "Branch created", description: "Branch setup and performance data refreshed." });
    },
    onError: (error: any) => toast({ variant: "destructive", title: "Could not save branch", description: error.message }),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setDialogOpen(true);
  };

  const openEdit = (branch: Branch) => {
    setEditing(branch);
    setForm({
      name: branch.name || "",
      code: branch.code || "",
      location: branch.location || "",
      phone: branch.phone || "",
      managerName: branch.managerName || "",
      openingFloat: String(branch.openingFloat || "0"),
      notes: branch.notes || "",
      isActive: branch.isActive !== false,
    });
    setDialogOpen(true);
  };

  const collectionRate = totals.revenue > 0 ? Math.min(100, Math.round((totals.collected / totals.revenue) * 100)) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shops / Branches"
        description="Create branches, control active status, compare performance, and keep every shop separated."
        action={isBackDesk ? { label: "Create Branch", onClick: openCreate, icon: Plus } : undefined}
      />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Building2 className="h-4 w-4" /> Branches</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{filteredBranches.length}</div><p className="text-xs text-muted-foreground">{totals.active} active · {totals.inactive} inactive</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Wallet className="h-4 w-4" /> Revenue</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{money(totals.revenue)}</div><p className="text-xs text-muted-foreground">{totals.sales} sales in selected period</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Collected</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{money(totals.collected)}</div><Progress value={collectionRate} className="mt-2" /><p className="text-xs text-muted-foreground mt-1">{collectionRate}% collection rate</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Receipt className="h-4 w-4" /> Expenses</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{money(totals.expenses)}</div><p className="text-xs text-muted-foreground">selected branches</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><TrendingUp className="h-4 w-4" /> Net</CardTitle></CardHeader>
          <CardContent><div className={Number(totals.profit) >= 0 ? "text-2xl font-bold text-emerald-600" : "text-2xl font-bold text-red-600"}>{money(totals.profit)}</div><p className="text-xs text-muted-foreground">revenue minus expenses</p></CardContent>
        </Card>
      </div>

      {bestBranch && (
        <Card className="border-emerald-500/20 bg-emerald-500/5">
          <CardContent className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-semibold">Best performing branch</h3>
              <p className="text-sm text-muted-foreground">Based on selected period revenue minus expenses.</p>
            </div>
            <Badge variant="outline" className="w-fit px-3 py-2">{bestBranch.name} · {money(bestBranch.profit)}</Badge>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <CardTitle>Branch Performance & Controls</CardTitle>
              <CardDescription>Filter by date/status, search branches, review staff/users, revenue, stock value, and outstanding balances.</CardDescription>
            </div>
            <div className="grid gap-2 sm:grid-cols-4 lg:min-w-[760px]">
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">Search</Label>
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, code, location, manager..." className="pl-9" />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Status</Label>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All</SelectItem>
                    <SelectItem value="active">Active only</SelectItem>
                    <SelectItem value="inactive">Inactive only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Quick</Label>
                <Button variant="outline" className="w-full" onClick={() => { setFromDate(daysAgoString(30)); setToDate(todayString()); }}>Last 30 days</Button>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">From</Label>
                <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">To</Label>
                <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading || loadingPerformance ? (
            <div className="flex justify-center py-10"><Loader2 className="h-8 w-8 animate-spin" /></div>
          ) : filteredBranches.length === 0 ? (
            <div className="rounded-lg border border-dashed p-10 text-center text-muted-foreground">No branch matched your filters.</div>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {paginatedBranches.map((branch) => (
                  <Card key={branch.id} className={branch.isActive === false ? "opacity-70" : ""}>
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-2 mb-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-semibold truncate">{branch.name}</h3>
                            {branch.isDefault && <Badge variant="secondary">Default</Badge>}
                            {branch.isActive === false ? (
                              <Badge variant="destructive"><XCircle className="h-3 w-3 mr-1" />Inactive</Badge>
                            ) : (
                              <Badge className="bg-emerald-600"><CheckCircle2 className="h-3 w-3 mr-1" />Active</Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-1">{branch.code} · {branch.location || "No location"}</p>
                        </div>
                        <div className="flex gap-1 shrink-0">
                          <Button size="icon" variant="ghost" onClick={() => setViewing(branch)} title="View details"><Eye className="h-4 w-4" /></Button>
                          {isBackDesk && <Button size="icon" variant="ghost" onClick={() => openEdit(branch)} title="Edit branch"><Pencil className="h-4 w-4" /></Button>}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm mb-3">
                        <div>
                          <p className="text-muted-foreground text-xs">Manager</p>
                          <p className="font-medium truncate">{branch.managerName || "Not assigned"}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground text-xs">Users</p>
                          <p className="font-medium"><Users className="h-3 w-3 inline mr-1" />{branch.userCount}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground text-xs">Sales</p>
                          <p className="font-medium">{branch.salesCount}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground text-xs">Revenue</p>
                          <p className="font-medium">{money(branch.revenue)}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground text-xs">Collected</p>
                          <p className="font-medium">{money(branch.collected)}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground text-xs">Outstanding</p>
                          <p className="font-medium text-destructive">{money(branch.outstanding)}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground text-xs">Expenses</p>
                          <p className="font-medium">{money(branch.expenses)}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground text-xs">Stock Value</p>
                          <p className="font-medium">{money(branch.inventoryValue)}</p>
                        </div>
                      </div>
                      <div className="pt-2 border-t flex justify-between items-center">
                        <span className="text-xs text-muted-foreground">Net Profit</span>
                        <Badge className={Number(branch.profit || 0) >= 0 ? "bg-green-600" : "bg-red-600"}>{money(branch.profit)}</Badge>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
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
                  Showing {startIndex + 1}–{Math.min(endIndex, totalItems)} of {totalItems} branches
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Branch" : "Create Branch"}</DialogTitle>
            <DialogDescription>Use short branch codes like SHOP1, SHOP2, MAIN, FARATO, or BANJUL. The code is used in reports and branch separation.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label>Name *</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value, code: editing ? form.code : normalizeCodePreview(e.target.value) })} placeholder="Shop 1" /></div>
            <div className="space-y-2"><Label>Code *</Label><Input value={form.code} onChange={(e) => setForm({ ...form, code: normalizeCodePreview(e.target.value) })} placeholder="SHOP1" /></div>
            <div className="space-y-2"><Label>Location</Label><Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Banjul, Farato..." /></div>
            <div className="space-y-2"><Label>Phone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+220 ..." /></div>
            <div className="space-y-2"><Label>Manager / Supervisor</Label><Input value={form.managerName} onChange={(e) => setForm({ ...form, managerName: e.target.value })} placeholder="Branch manager name" /></div>
            <div className="space-y-2"><Label>Opening Float</Label><Input type="number" min="0" step="0.01" value={form.openingFloat} onChange={(e) => setForm({ ...form, openingFloat: e.target.value })} /></div>
            <div className="space-y-2 md:col-span-2"><Label>Notes</Label><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Branch instructions, cash control notes, stock location details..." /></div>
            <div className="md:col-span-2 rounded-lg border p-4 flex items-center justify-between">
              <div>
                <Label className="text-base">Branch Active</Label>
                <p className="text-sm text-muted-foreground">Inactive branches stay in reports but should not be used for new day-to-day transactions.</p>
              </div>
              <Switch checked={form.isActive} onCheckedChange={(checked) => setForm({ ...form, isActive: checked })} disabled={!!editing?.isDefault} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending || !isBackDesk}>{saveMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Save Branch</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!viewing} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="max-w-3xl">
          {viewing && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2"><Building2 className="h-5 w-5" /> {viewing.name}</DialogTitle>
                <DialogDescription>{viewing.code} · {viewing.location || "No location saved"}</DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 md:grid-cols-3">
                <Card><CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><ShoppingCart className="h-4 w-4" /> Sales</CardTitle></CardHeader><CardContent><div className="text-xl font-bold">{viewing.salesCount}</div><p className="text-xs text-muted-foreground">{money(viewing.revenue)}</p></CardContent></Card>
                <Card><CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Package className="h-4 w-4" /> Products</CardTitle></CardHeader><CardContent><div className="text-xl font-bold">{viewing.productCount || 0}</div><p className="text-xs text-muted-foreground">Stock value {money(viewing.inventoryValue)}</p></CardContent></Card>
                <Card><CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Users className="h-4 w-4" /> Staff</CardTitle></CardHeader><CardContent><div className="text-xl font-bold">{viewing.userCount}</div><p className="text-xs text-muted-foreground">assigned users</p></CardContent></Card>
              </div>
              <Separator />
              <div className="grid gap-3 text-sm md:grid-cols-2">
                <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-muted-foreground" /> {viewing.location || "No location"}</div>
                <div className="flex items-center gap-2"><Phone className="h-4 w-4 text-muted-foreground" /> {viewing.phone || "No phone"}</div>
                <div className="flex items-center gap-2"><UserRound className="h-4 w-4 text-muted-foreground" /> {viewing.managerName || "No manager assigned"}</div>
                <div className="flex items-center gap-2"><Bell className="h-4 w-4 text-muted-foreground" /> {viewing.notificationCount || 0} notifications</div>
              </div>
              <div className="rounded-lg bg-muted p-4 text-sm">
                <div className="font-medium mb-1">Notes</div>
                <p className="text-muted-foreground whitespace-pre-wrap">{viewing.notes || "No notes saved for this branch."}</p>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setViewing(null)}>Close</Button>
                {isBackDesk && <Button onClick={() => { setViewing(null); openEdit(viewing); }}>Edit Branch</Button>}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}