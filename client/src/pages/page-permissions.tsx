import { useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { ALWAYS_ALLOWED_PAGE_PATHS, PAGE_DEFINITIONS, type PageDefinition, type PagePermissionRecord } from "@/lib/page-permissions";
import { ACTION_DEFINITIONS, type ActionPermissionRecord } from "@/lib/action-permissions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Loader2, Settings, Users, Lock, Search, ShieldCheck, RotateCcw, CheckCircle2, Ban, Store, AlertCircle, HelpCircle, Filter, ChevronRight, Globe } from "lucide-react";

interface User {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  isActive: boolean;
  shopId?: number | null;
  shopName?: string | null;
}

interface Shop {
  id: number;
  name: string;
  code?: string;
  isActive?: boolean;
}

type PermissionPreset = "full_staff" | "cashier" | "inventory" | "sales_only" | "reports_only" | "blocked";

const PRESETS: Record<PermissionPreset, string[]> = {
  full_staff: PAGE_DEFINITIONS.filter((page) => !page.adminOnly).map((page) => page.path),
  cashier: ["/dashboard", "/products", "/customers", "/sales", "/payments", "/orders", "/debtors", "/notifications", "/help", "/profile"],
  inventory: ["/dashboard", "/products", "/inventory", "/warehouse", "/orders", "/reports", "/notifications", "/help", "/profile"],
  sales_only: ["/dashboard", "/products", "/customers", "/sales", "/payments", "/orders", "/debtors", "/follow-ups", "/notifications", "/help", "/profile"],
  reports_only: ["/dashboard", "/reports", "/settlements", "/notifications", "/help", "/profile"],
  blocked: ["/dashboard", "/help", "/profile"],
};

const GROUP_ORDER: PageDefinition["group"][] = ["Core Operations", "Money & Control", "Reports", "Support", "System", "Management"];

function getUserName(user: User) {
  return `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.email;
}

function roleLabel(role: string) {
  if (role === "back_desk") return "Back Desk";
  return role.replace(/_/g, " ");
}

interface PermissionStatusSwitchProps {
  checked: boolean;
  disabled?: boolean;
  testId?: string;
  onCheckedChange?: (checked: boolean) => void;
}

function PermissionStatusSwitch({ checked, disabled, testId, onCheckedChange }: PermissionStatusSwitchProps) {
  return (
    <div
      className={`flex min-w-[118px] items-center justify-between gap-2 rounded-full border px-2.5 py-1.5 shadow-sm transition-colors ${
        checked
          ? "border-emerald-500/50 bg-emerald-50 text-emerald-700 dark:border-emerald-400/40 dark:bg-emerald-950/40 dark:text-emerald-300"
          : "border-red-500/40 bg-red-50 text-red-700 dark:border-red-400/40 dark:bg-red-950/35 dark:text-red-300"
      } ${disabled ? "opacity-70" : ""}`}
      title={checked ? "Access is ON" : "Access is OFF"}
    >
      <span className="flex items-center gap-1 text-xs font-bold uppercase tracking-wide">
        {checked ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
        {checked ? "ON" : "OFF"}
      </span>
      <Switch
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        data-testid={testId}
        className="data-[state=checked]:bg-emerald-600 data-[state=unchecked]:bg-red-500"
      />
    </div>
  );
}

export default function PagePermissionsPage() {
  const { toast } = useToast();
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [editedPermissions, setEditedPermissions] = useState<Record<string, boolean>>({});
  const [editedActionPermissions, setEditedActionPermissions] = useState<Record<string, boolean>>({});
  const [dialogOpen, setDialogOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [branchFilter, setBranchFilter] = useState("all");
  const [pageSearch, setPageSearch] = useState("");
  const [pendingPreset, setPendingPreset] = useState<PermissionPreset | null>(null);

  const { data: users = [], isLoading: usersLoading } = useQuery<User[]>({
    queryKey: ["/api/users"],
  });

  const { data: shops = [] } = useQuery<Shop[]>({
    queryKey: ["/api/shops"],
  });

  const { data: userPermissions = [], isLoading: permissionsLoading } = useQuery<PagePermissionRecord[]>({
    queryKey: ["/api/page-permissions", "user", selectedUser?.id],
    enabled: !!selectedUser,
  });

  const { data: userActionPermissions = [], isLoading: actionPermissionsLoading } = useQuery<ActionPermissionRecord[]>({
    queryKey: ["/api/action-permissions", "user", selectedUser?.id],
    enabled: !!selectedUser,
  });

  const updatePermissionsMutation = useMutation({
    mutationFn: async ({
      userId,
      permissions,
      actions,
    }: {
      userId: number;
      permissions: { pagePath: string; canAccess: boolean }[];
      actions: { actionKey: string; canAccess: boolean }[];
    }) => {
      await apiRequest("PUT", `/api/page-permissions/user/${userId}`, { permissions });
      await apiRequest("PUT", `/api/action-permissions/user/${userId}`, { permissions: actions });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/page-permissions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/action-permissions"] });
      toast({
        title: "Permissions updated",
        description: "Page and action access rules were saved successfully.",
      });
      setDialogOpen(false);
      setSelectedUser(null);
      setEditedPermissions({});
      setEditedActionPermissions({});
    },
    onError: (error: Error) => {
      toast({
        title: "Permission update failed",
        description: error.message || "Failed to update permissions. Please try again.",
        variant: "destructive",
      });
    },
  });

  const manageableUsers = useMemo(() => {
    return users
      .filter((user) => user.role === "employee")
      .filter((user) => {
        if (branchFilter !== "all") {
          const wanted = branchFilter === "none" ? null : Number(branchFilter);
          if ((user.shopId ?? null) !== wanted) return false;
        }
        const term = searchTerm.trim().toLowerCase();
        if (!term) return true;
        return [getUserName(user), user.email, user.role, user.shopName || ""]
          .join(" ")
          .toLowerCase()
          .includes(term);
      });
  }, [users, branchFilter, searchTerm]);

  const handleOpenPermissions = (user: User) => {
    setSelectedUser(user);
    setEditedPermissions({});
    setEditedActionPermissions({});
    setPageSearch("");
    setDialogOpen(true);
  };

  const handlePermissionChange = (pagePath: string, canAccess: boolean) => {
    setEditedPermissions((prev) => ({ ...prev, [pagePath]: canAccess }));
  };

  const getPermissionValue = (page: PageDefinition): boolean => {
    if (page.path in editedPermissions) return editedPermissions[page.path];
    const existingPermission = userPermissions.find((permission) => permission.pagePath === page.path);
    return existingPermission?.canAccess ?? page.employeeDefault;
  };

  const getActionPermissionValue = (actionKey: string): boolean => {
    if (actionKey in editedActionPermissions) return editedActionPermissions[actionKey];
    const existingPermission = userActionPermissions.find((permission) => permission.actionKey === actionKey);
    const definition = ACTION_DEFINITIONS.find((action) => action.key === actionKey);
    return existingPermission?.canAccess ?? Boolean(definition?.defaultEmployee);
  };

  const handleActionPermissionChange = (actionKey: string, canAccess: boolean) => {
    setEditedActionPermissions((prev) => ({ ...prev, [actionKey]: canAccess }));
  };

  const applyPreset = (preset: PermissionPreset) => {
    const allowedPaths = new Set(PRESETS[preset]);
    const next: Record<string, boolean> = {};
    for (const page of PAGE_DEFINITIONS) {
      next[page.path] = ALWAYS_ALLOWED_PAGE_PATHS.has(page.path) || (!page.adminOnly && allowedPaths.has(page.path));
    }
    setEditedPermissions(next);
    setPendingPreset(null);
    toast({
      title: "Preset applied",
      description: `${preset.replace(/_/g, " ")} preset loaded. Click "Save Permissions" to finalize.`,
    });
  };

  const enableAllStaffPages = () => {
    const next: Record<string, boolean> = {};
    for (const page of PAGE_DEFINITIONS) {
      next[page.path] = ALWAYS_ALLOWED_PAGE_PATHS.has(page.path) || !page.adminOnly;
    }
    setEditedPermissions(next);
    toast({ title: "All staff pages enabled", description: "You can now fine‑tune individual pages before saving." });
  };

  const resetToDefaults = () => {
    const next: Record<string, boolean> = {};
    for (const page of PAGE_DEFINITIONS) {
      next[page.path] = page.employeeDefault;
    }
    setEditedPermissions(next);
    toast({ title: "Reset to defaults", description: "Reverted to employee default permissions." });
  };

  const handleSavePermissions = () => {
    if (!selectedUser) return;
    const permissions = PAGE_DEFINITIONS.map((page) => ({
      pagePath: page.path,
      canAccess: ALWAYS_ALLOWED_PAGE_PATHS.has(page.path) ? true : page.adminOnly ? false : getPermissionValue(page),
    }));
    const actions = ACTION_DEFINITIONS.map((action) => ({
      actionKey: action.key,
      canAccess: getActionPermissionValue(action.key),
    }));
    updatePermissionsMutation.mutate({ userId: selectedUser.id, permissions, actions });
  };

  const groupedPages = useMemo(() => {
    return GROUP_ORDER.map((group) => ({
      group,
      pages: PAGE_DEFINITIONS.filter((page) => page.group === group),
    })).filter((item) => item.pages.length > 0);
  }, []);

  const filteredGroupedPages = useMemo(() => {
    if (!pageSearch.trim()) return groupedPages;
    const term = pageSearch.trim().toLowerCase();
    return groupedPages
      .map((group) => ({
        ...group,
        pages: group.pages.filter((page) => page.name.toLowerCase().includes(term) || page.path.toLowerCase().includes(term)),
      }))
      .filter((group) => group.pages.length > 0);
  }, [groupedPages, pageSearch]);

  const groupedActions = useMemo(() => {
    const modules = Array.from(new Set(ACTION_DEFINITIONS.map((action) => action.module)));
    return modules.map((module) => ({
      module,
      enabledCount: ACTION_DEFINITIONS.filter((action) => action.module === module && getActionPermissionValue(action.key)).length,
      actions: ACTION_DEFINITIONS.filter((action) => action.module === module),
    }));
  }, [userActionPermissions, editedActionPermissions]);

  const selectedAllowedCount = selectedUser
    ? PAGE_DEFINITIONS.filter((page) => !page.adminOnly && getPermissionValue(page)).length
    : 0;
  const configurableCount = PAGE_DEFINITIONS.filter((page) => !page.adminOnly).length;
  const selectedAllowedPercent = configurableCount > 0 ? (selectedAllowedCount / configurableCount) * 100 : 0;
  const hasChanges = Object.keys(editedPermissions).length > 0 || Object.keys(editedActionPermissions).length > 0;

  if (usersLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <TooltipProvider>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight" data-testid="text-page-title">Page Permissions</h1>
            <p className="text-muted-foreground">
              Control staff sidebar visibility and block direct URL access to pages.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary" className="py-2">
              <ShieldCheck className="mr-1 h-4 w-4" /> Route Guard Active
            </Badge>
            <Badge variant="outline" className="py-2">
              <Globe className="mr-1 h-4 w-4" /> {configurableCount} Staff Pages
            </Badge>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">Permission Protection</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Hidden pages are removed from the sidebar and blocked if staff type the URL manually.
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">Management Control</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Management accounts keep full access; they can assign granular permissions to employees.
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">Branch Friendly</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Filter employees by shop/branch before assigning permissions.
            </CardContent>
          </Card>
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              Staff Access Control
            </CardTitle>
            <CardDescription>
              Select an employee, apply a preset, then fine‑tune each page.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-3 md:flex-row">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search staff by name, email, role or branch..."
                  className="pl-9"
                />
              </div>
              <Select value={branchFilter} onValueChange={setBranchFilter}>
                <SelectTrigger className="w-full md:w-[220px]">
                  <Filter className="mr-2 h-4 w-4" />
                  <SelectValue placeholder="Filter by branch" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All branches</SelectItem>
                  <SelectItem value="none">No branch assigned</SelectItem>
                  {shops.map((shop) => (
                    <SelectItem key={shop.id} value={String(shop.id)}>{shop.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {manageableUsers.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground">
                <Users className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>No matching employees found.</p>
                <p className="text-sm">Create active employee accounts and assign them to branches from User Management.</p>
              </div>
            ) : (
              <div className="grid gap-3">
                {manageableUsers.map((user) => (
                  <div
                    key={user.id}
                    className="flex flex-col gap-3 rounded-xl border p-4 hover:bg-muted/30 transition-colors sm:flex-row sm:items-center sm:justify-between"
                    data-testid={`user-permission-row-${user.id}`}
                  >
                    <div className="flex items-center gap-4">
                      <div className="h-11 w-11 rounded-full bg-primary/10 flex items-center justify-center">
                        <span className="text-sm font-semibold text-primary">
                          {user.firstName?.charAt(0) || ""}{user.lastName?.charAt(0) || ""}
                        </span>
                      </div>
                      <div>
                        <p className="font-medium" data-testid={`text-user-name-${user.id}`}>{getUserName(user)}</p>
                        <p className="text-sm text-muted-foreground">{user.email}</p>
                        <div className="mt-1 flex flex-wrap gap-2">
                          <Badge variant="secondary" className="capitalize">{roleLabel(user.role)}</Badge>
                          <Badge variant="outline" className="gap-1">
                            <Store className="h-3 w-3" /> {user.shopName || "No branch"}
                          </Badge>
                          {!user.isActive && (
                            <Badge variant="destructive" className="gap-1">
                              <AlertCircle className="h-3 w-3" /> Inactive
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>
                    <Button variant="outline" onClick={() => handleOpenPermissions(user)} data-testid={`button-edit-permissions-${user.id}`}>
                      <Settings className="h-4 w-4 mr-2" /> Configure Access
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Page Registry</CardTitle>
            <CardDescription>All controlled pages in the system. Admin-only pages remain protected by role even if someone edits data manually.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {groupedPages.map(({ group, pages }) => (
                <div key={group} className="rounded-xl border p-4">
                  <h3 className="mb-3 font-semibold">{group}</h3>
                  <div className="space-y-2">
                    {pages.map((page) => (
                      <div key={page.path} className="flex items-center justify-between gap-2 text-sm">
                        <span>{page.name}</span>
                        <Badge variant={page.adminOnly ? "secondary" : "outline"} className="text-xs">
                          {page.adminOnly ? "Role protected" : "Configurable"}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        <Dialog open={dialogOpen} onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) {
            setSelectedUser(null);
            setEditedPermissions({});
            setEditedActionPermissions({});
            setPageSearch("");
          }
        }}>
          <DialogContent className="max-w-5xl w-full sm:max-w-4xl md:max-w-5xl p-0 gap-0">
            <DialogHeader className="px-6 pt-6 pb-2">
              <DialogTitle>Configure Page Access</DialogTitle>
              <DialogDescription>
                {selectedUser && (
                  <>Set page and action permissions for <strong>{getUserName(selectedUser)}</strong>. Allowed pages: {selectedAllowedCount}/{configurableCount}</>
                )}
              </DialogDescription>
            </DialogHeader>

            <div className="px-6 pb-2">
              <Progress value={selectedAllowedPercent} className="h-2" />
              <p className="text-xs text-muted-foreground mt-1">
                {selectedAllowedCount} out of {configurableCount} staff pages allowed
                {hasChanges && <span className="text-amber-600 ml-2">* Unsaved changes</span>}
              </p>
            </div>

            <div className="px-6 py-2 border-y bg-muted/20">
              <div className="flex flex-wrap gap-2">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button type="button" variant="secondary" size="sm" onClick={() => applyPreset("full_staff")}>
                      <CheckCircle2 className="mr-2 h-4 w-4" /> Full Staff
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Allow all staff pages (except admin‑only)</TooltipContent>
                </Tooltip>
                <Button type="button" variant="outline" size="sm" onClick={() => applyPreset("cashier")}>Cashier</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => applyPreset("inventory")}>Inventory</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => applyPreset("sales_only")}>Sales Team</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => applyPreset("reports_only")}>Reports Only</Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button type="button" variant="destructive" size="sm" onClick={() => applyPreset("blocked")}>
                      <Ban className="mr-2 h-4 w-4" /> Minimum
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Only dashboard, help, and profile</TooltipContent>
                </Tooltip>
                <Button type="button" variant="ghost" size="sm" onClick={enableAllStaffPages}>Allow All Staff</Button>
                <Button type="button" variant="ghost" size="sm" onClick={resetToDefaults}>
                  <RotateCcw className="mr-2 h-4 w-4" /> Reset
                </Button>
              </div>
            </div>

            <div className="px-6 py-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search pages by name or path..."
                  value={pageSearch}
                  onChange={(e) => setPageSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>

            {permissionsLoading || actionPermissionsLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : (
              <ScrollArea className="max-h-[60vh] px-6 pb-4">
                <div className="space-y-5">
                  {filteredGroupedPages.map(({ group, pages }) => (
                    <div key={group} className="rounded-xl border p-4">
                      <h3 className="mb-3 font-semibold flex items-center gap-2">
                        <ChevronRight className="h-4 w-4 text-muted-foreground" />
                        {group}
                      </h3>
                      <div className="grid gap-3 md:grid-cols-2">
                        {pages.map((page) => {
                          const disabled = !!page.adminOnly || ALWAYS_ALLOWED_PAGE_PATHS.has(page.path);
                          const currentValue = ALWAYS_ALLOWED_PAGE_PATHS.has(page.path) ? true : disabled ? false : getPermissionValue(page);
                          const isChanged = page.path in editedPermissions;

                          return (
                            <div key={page.path} className={`rounded-lg border p-3 transition-colors ${currentValue ? "border-emerald-500/20 bg-emerald-50/40 dark:bg-emerald-950/10" : "border-red-500/20 bg-red-50/40 dark:bg-red-950/10"} ${isChanged ? "ring-2 ring-amber-500/40" : ""}`}>
                              <div className="flex items-start justify-between gap-3">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <p className="font-medium text-sm">{page.name}</p>
                                    {page.adminOnly && <Lock className="h-3.5 w-3.5 text-muted-foreground" />}
                                    <Badge variant={currentValue ? "default" : "destructive"} className="text-[10px] h-4">
                                      {currentValue ? "Allowed" : "Blocked"}
                                    </Badge>
                                    {isChanged && <Badge variant="outline" className="text-[10px] h-4">Changed</Badge>}
                                  </div>
                                  <p className="text-xs text-muted-foreground mt-1">{page.description}</p>
                                  <p className="text-[11px] text-muted-foreground mt-2 font-mono">{page.path}</p>
                                </div>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <PermissionStatusSwitch
                                      checked={currentValue}
                                      disabled={disabled}
                                      onCheckedChange={(checked) => handlePermissionChange(page.path, checked)}
                                      testId={`switch-permission-${page.path.replace(/\//g, "")}`}
                                    />
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {ALWAYS_ALLOWED_PAGE_PATHS.has(page.path) && "Always allowed (safe landing page)"}
                                    {page.adminOnly && "Role protected – employees cannot access"}
                                    {!disabled && (currentValue ? "Allow access" : "Block access")}
                                  </TooltipContent>
                                </Tooltip>
                              </div>
                              {ALWAYS_ALLOWED_PAGE_PATHS.has(page.path) && (
                                <p className="mt-2 text-xs text-emerald-600 flex items-center gap-1">
                                  <HelpCircle className="h-3 w-3" /> Always allowed – staff can always see this page.
                                </p>
                              )}
                              {page.adminOnly && (
                                <p className="mt-2 text-xs text-amber-600 flex items-center gap-1">
                                  <Lock className="h-3 w-3" /> Role protected – employees cannot access this page.
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
                    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <h3 className="font-semibold flex items-center gap-2">
                          <ShieldCheck className="h-4 w-4" />
                          Action Permissions
                        </h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                          These controls decide what the employee can do inside the pages you allow. Use them for edit, undo, delete, approve and export powers without making the person an admin.
                        </p>
                      </div>
                      <Badge variant="outline" className="w-fit whitespace-nowrap">
                        {ACTION_DEFINITIONS.filter((action) => getActionPermissionValue(action.key)).length}/{ACTION_DEFINITIONS.length} ON
                      </Badge>
                    </div>

                    <div className="space-y-4">
                      {groupedActions.map(({ module, actions, enabledCount }) => (
                        <div key={module} className="rounded-xl border bg-background/70 p-3 shadow-sm">
                          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                              <h4 className="text-sm font-semibold">{module}</h4>
                              <p className="text-xs text-muted-foreground">
                                {enabledCount} of {actions.length} actions enabled in this module.
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Badge
                                variant={enabledCount === actions.length ? "default" : enabledCount === 0 ? "destructive" : "outline"}
                                className="w-fit"
                              >
                                {enabledCount === actions.length ? "All ON" : enabledCount === 0 ? "All OFF" : `${enabledCount}/${actions.length} ON`}
                              </Badge>
                            </div>
                          </div>

                          <div className="grid gap-3 md:grid-cols-2">
                            {actions.map((action) => {
                              const currentValue = getActionPermissionValue(action.key);
                              const isChanged = action.key in editedActionPermissions;

                              return (
                                <div
                                  key={action.key}
                                  className={`rounded-lg border p-3 transition-colors ${
                                    currentValue
                                      ? "border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-950/20"
                                      : "border-red-500/30 bg-red-50/60 dark:bg-red-950/20"
                                  } ${isChanged ? "ring-2 ring-amber-500/40" : ""}`}
                                >
                                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-sm font-medium">{action.label}</p>
                                        <Badge variant={currentValue ? "default" : "destructive"} className="h-5 text-[10px]">
                                          {currentValue ? "Enabled" : "Disabled"}
                                        </Badge>
                                        {action.dangerous && (
                                          <Badge variant="destructive" className="h-5 text-[10px]">
                                            Sensitive
                                          </Badge>
                                        )}
                                        {isChanged && (
                                          <Badge variant="outline" className="h-5 text-[10px] border-amber-500 text-amber-700 dark:text-amber-300">
                                            Changed
                                          </Badge>
                                        )}
                                      </div>
                                      <p className="mt-1 text-xs text-muted-foreground">{action.description}</p>
                                      <p className="mt-2 break-all font-mono text-[11px] text-muted-foreground">
                                        {action.key}
                                      </p>
                                    </div>

                                    <PermissionStatusSwitch
                                      checked={currentValue}
                                      onCheckedChange={(checked) => handleActionPermissionChange(action.key, checked)}
                                      testId={`switch-action-${action.key.replace(/[^a-z0-9]/gi, "-")}`}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  {filteredGroupedPages.length === 0 && (
                    <div className="text-center py-8 text-muted-foreground">
                      No pages match your search.
                    </div>
                  )}
                </div>
              </ScrollArea>
            )}

            <DialogFooter className="px-6 py-4 border-t">
              <Button variant="outline" onClick={() => setDialogOpen(false)} data-testid="button-cancel-permissions">Cancel</Button>
              <Button onClick={handleSavePermissions} disabled={updatePermissionsMutation.isPending} data-testid="button-save-permissions">
                {updatePermissionsMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save Permissions
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}