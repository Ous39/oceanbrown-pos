import { useEffect, useState } from "react";
import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/lib/theme-context";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { NotificationBell } from "@/components/notification-bell";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Building2, CheckCircle2, Store } from "lucide-react";
import { AppErrorBoundary } from "@/components/error-boundary";
import { PageLoading } from "@/components/ui-state";
import { usePageAccess } from "@/lib/page-permissions";

import LandingPage from "@/pages/landing";
import LoginPage from "@/pages/login";
import DashboardPage from "@/pages/dashboard";
import ProductsPage from "@/pages/products";
import ProductFormPage from "@/pages/product-form";
import CustomersPage from "@/pages/customers";
import CustomerFormPage from "@/pages/customer-form";
import SalesPage from "@/pages/sales";
import SaleFormPage from "@/pages/sale-form";
import PaymentsPage from "@/pages/payments";
import InventoryPage from "@/pages/inventory";
import SuppliersPage from "@/pages/suppliers";
import OrdersPage from "@/pages/orders";
import OrderFormPage from "@/pages/order-form";
import OrderDetailsPage from "@/pages/order-details";
import ReportsPage from "@/pages/reports";
import CurrencyPage from "@/pages/currency";
import NotificationsPage from "@/pages/notifications";
import ActivityLogPage from "@/pages/activity-log";
import SettingsPage from "@/pages/settings";
import ExpensesPage from "@/pages/expenses";
import UsersPage from "@/pages/users";
import SettlementsPage from "@/pages/settlements";
import FollowUpsPage from "@/pages/follow-ups";
import AppointmentsPage from "@/pages/appointments";
import CustomPagesPage from "@/pages/custom-pages";
import CustomPageView from "@/pages/custom-page-view";
import ProfilePage from "@/pages/profile";
import PagePermissionsPage from "@/pages/page-permissions";
import WarehousePage from "@/pages/warehouse";
import CreditorsPage from "@/pages/creditors";
import DebtorsPage from "@/pages/debtors";
import PublicPortalPage from "@/pages/public-portal";
import BackDeskConsolePage from "@/pages/backdesk-console";
import DeveloperStudioPage from "@/pages/developer-studio";
import BranchesPage from "@/pages/branches";
import HelpPage from "@/pages/help";
import NotFound from "@/pages/not-found";
import AccessDeniedPage from "@/pages/access-denied";

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const [, setLocation] = useLocation();

  if (isLoading) {
    return <PageLoading message="Checking your session..." />;
  }

  if (!user) {
    setLocation("/login");
    return null;
  }

  return <>{children}</>;
}


function PageAccessRoute({ pagePath, children }: { pagePath: string; children: React.ReactNode }) {
  const { isChecking, canAccess } = usePageAccess(pagePath);

  if (isChecking) {
    return <PageLoading message="Checking page access..." />;
  }

  if (!canAccess) {
    return (
      <AppLayout>
        <AccessDeniedPage description="This page is not enabled for your account. Ask an authorized administrator to update your page permissions." />
      </AppLayout>
    );
  }

  return <>{children}</>;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const { isAdmin, isLoading } = useAuth();
  const [, setLocation] = useLocation();

  if (isLoading) {
    return <PageLoading message="Checking your session..." />;
  }

  if (!isAdmin) {
    return (
      <AppLayout>
        <AccessDeniedPage description="This area is only available to authorized management accounts." />
      </AppLayout>
    );
  }

  return <>{children}</>;
}

function DeveloperRoute({ children }: { children: React.ReactNode }) {
  const { isBackDesk, isDeveloper, isLoading } = useAuth();

  if (isLoading) {
    return <PageLoading message="Checking developer access..." />;
  }

  if (!isBackDesk && !isDeveloper) {
    return (
      <AppLayout>
        <AccessDeniedPage description="Developer Studio is only available to Owner and Developer accounts." />
      </AppLayout>
    );
  }

  return <>{children}</>;
}

function BackDeskRoute({ children }: { children: React.ReactNode }) {
  const { isBackDesk, isLoading } = useAuth();

  if (isLoading) {
    return <PageLoading message="Checking Back Desk access..." />;
  }

  if (!isBackDesk) {
    return (
      <AppLayout>
        <AccessDeniedPage description="Back Desk Console is restricted to the Owner / Back Desk account only. Admin accounts keep normal administrator access only." />
      </AppLayout>
    );
  }

  return <>{children}</>;
}

function BranchScopeSelector() {
  const { isAdmin, isBackDesk } = useAuth();
  const [activeShopId, setActiveShopId] = useState(() => localStorage.getItem("activeShopId") || "all");
  const [branches, setBranches] = useState<any[]>([]);
  const [branchControl, setBranchControl] = useState<{ enabledForAdmin?: boolean; branchesCreated?: number } | null>(null);
  const [isLoadingBranches, setIsLoadingBranches] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    let isMounted = true;
    setIsLoadingBranches(true);

    Promise.all([
      fetch("/api/shops/access-control", { credentials: "include" }).then((res) => (res.ok ? res.json() : null)),
      fetch("/api/shops", { credentials: "include" }).then((res) => (res.ok ? res.json() : [])),
    ])
      .then(([control, shops]) => {
        if (!isMounted) return;
        const availableBranches = Array.isArray(shops) ? shops.filter((shop) => shop?.isActive !== false) : [];
        const storedShopId = localStorage.getItem("activeShopId") || "all";
        const canUseBranchScope = !!control?.enabledForAdmin || isBackDesk;
        const storedBranchExists = storedShopId === "all" || availableBranches.some((shop) => String(shop.id) === storedShopId);

        if (!canUseBranchScope || !storedBranchExists) {
          localStorage.setItem("activeShopId", "all");
          setActiveShopId("all");
        }

        setBranchControl(control);
        setBranches(availableBranches);
      })
      .catch(() => {
        if (!isMounted) return;
        localStorage.setItem("activeShopId", "all");
        setActiveShopId("all");
        setBranchControl(null);
        setBranches([]);
      })
      .finally(() => {
        if (isMounted) setIsLoadingBranches(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isAdmin]);

  if (!isAdmin) return null;
  if (!isBackDesk && !branchControl?.enabledForAdmin) return null;

  const activeBranch = branches.find((branch) => String(branch.id) === activeShopId);
  const selectedLabel = activeShopId === "all" ? "All branches" : activeBranch?.name || "Selected branch";

  const handleBranchChange = (value: string) => {
    setActiveShopId(value);
    localStorage.setItem("activeShopId", value);
    window.dispatchEvent(new CustomEvent("active-shop-changed", { detail: { shopId: value } }));
    queryClient.invalidateQueries();
  };

  return (
    <section
      className="w-full min-w-0 rounded-2xl border border-border/70 bg-card text-card-foreground shadow-sm transition-colors dark:border-border dark:bg-card/95 sm:w-[22rem] lg:w-[24rem]"
      aria-label="Branch data scope"
    >
      <div className="flex min-w-0 items-center gap-3 p-2">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted text-muted-foreground dark:bg-muted/60">
          {activeShopId === "all" ? <Building2 className="h-4 w-4" /> : <Store className="h-4 w-4" />}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              Shop / branch scope
            </p>
            {isBackDesk && (
              <span className="hidden rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary sm:inline-flex">
                Owner
              </span>
            )}
          </div>

          <Select value={activeShopId} onValueChange={handleBranchChange} disabled={isLoadingBranches}>
            <SelectTrigger
              className="h-10 w-full min-w-0 rounded-xl border-border/80 bg-background px-3 text-left text-sm font-semibold text-foreground shadow-none transition-colors hover:bg-muted/50 focus:ring-2 focus:ring-primary/25 dark:bg-background dark:hover:bg-muted/40 [&>span]:truncate"
              title={`Current branch scope: ${selectedLabel}`}
              aria-label="Select branch data scope"
              data-testid="select-active-branch-scope"
            >
              <SelectValue placeholder={isLoadingBranches ? "Loading branches..." : "Select branch"} />
            </SelectTrigger>
            <SelectContent
              align="end"
              className="z-[80] max-h-[min(22rem,70vh)] w-[min(var(--radix-select-trigger-width),calc(100vw-2rem))] min-w-[16rem] bg-popover text-popover-foreground"
            >
              <SelectItem value="all" className="cursor-pointer">
                <span className="flex min-w-0 items-center gap-2">
                  <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">All branches</span>
                  {activeShopId === "all" && <CheckCircle2 className="ml-auto h-3.5 w-3.5 shrink-0 text-primary" />}
                </span>
              </SelectItem>
              {branches.map((branch) => (
                <SelectItem key={branch.id} value={String(branch.id)} className="cursor-pointer">
                  <span className="flex min-w-0 items-center gap-2">
                    <Store className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{branch.name}</span>
                    {String(branch.id) === activeShopId && <CheckCircle2 className="ml-auto h-3.5 w-3.5 shrink-0 text-primary" />}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </section>
  );
}


function BranchesRouteGate({ children }: { children: React.ReactNode }) {
  const { isBackDesk } = useAuth();
  const [, setLocation] = useLocation();
  const [isChecking, setIsChecking] = useState(true);
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    if (isBackDesk) {
      setAllowed(true);
      setIsChecking(false);
      return;
    }
    fetch("/api/shops/access-control", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((control) => {
        const canOpen = Boolean(control?.enabledForAdmin);
        setAllowed(canOpen);
      })
      .catch(() => {
        setAllowed(false);
      })
      .finally(() => setIsChecking(false));
  }, [isBackDesk, setLocation]);

  if (isChecking) {
    return <PageLoading message="Checking page access..." />;
  }

  if (!allowed) {
    return <AccessDeniedPage description="Branch management is not enabled for this account." />;
  }
  return <>{children}</>;
}

function useDeveloperUiConfig() {
  useEffect(() => {
    let isMounted = true;
    fetch("/api/ui-config", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((config) => {
        if (!isMounted || !config) return;
        const root = document.documentElement;
        if (config.primaryHsl) {
          root.style.setProperty("--primary", config.primaryHsl);
          root.style.setProperty("--ring", config.primaryHsl);
          root.style.setProperty("--sidebar-primary", config.primaryHsl);
          root.style.setProperty("--chart-1", config.primaryHsl);
        }
        root.dataset.uiDensity = config.density === "compact" ? "compact" : "comfortable";
        root.dataset.uiRadius = config.themeRadius || "soft";
        root.dataset.uiFontScale = config.fontScale || "normal";
        root.dataset.uiTableMode = config.tableMode || "comfortable";
        root.dataset.uiPageWidth = config.pageWidth || "fluid";
        root.dataset.uiMotion = config.animationLevel || "full";
      })
      .catch(() => undefined);
    return () => {
      isMounted = false;
    };
  }, []);
}

function AppLayout({ children }: { children: React.ReactNode }) {
  useDeveloperUiConfig();
  const sidebarStyle = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  return (
    <SidebarProvider style={sidebarStyle as React.CSSProperties}>
      <div className="flex min-h-screen w-full overflow-x-hidden bg-background text-foreground">
        <AppSidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-40 border-b border-border/70 bg-background/95 px-3 py-2 text-foreground shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:px-4">
            <div className="flex w-full flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div className="flex min-w-0 items-center justify-between gap-2">
                <SidebarTrigger
                  className="shrink-0 rounded-xl border border-border/70 bg-card text-card-foreground shadow-sm hover:bg-muted dark:bg-card"
                  data-testid="button-sidebar-toggle"
                />
                <div className="flex shrink-0 items-center gap-2 md:hidden">
                  <NotificationBell />
                  <ThemeToggle />
                </div>
              </div>

              <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-end md:w-auto">
                <BranchScopeSelector />
                <div className="hidden shrink-0 items-center gap-2 md:flex">
                  <NotificationBell />
                  <ThemeToggle />
                </div>
              </div>
            </div>
          </header>
          <main className="app-main flex-1 overflow-x-hidden overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8">
            <AppErrorBoundary>{children}</AppErrorBoundary>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={LandingPage} />
      <Route path="/login" component={LoginPage} />

      <Route path="/dashboard">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/dashboard">
            <AppLayout>
              <DashboardPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/products">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/products">
            <AppLayout>
              <ProductsPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/products/new">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/products">
            <AppLayout>
              <ProductFormPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/products/:id">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/products">
            <AppLayout>
              <ProductFormPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/products/:id/edit">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/products">
            <AppLayout>
              <ProductFormPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/customers">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/customers">
            <AppLayout>
              <CustomersPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/customers/new">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/customers">
            <AppLayout>
              <CustomerFormPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/customers/:id">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/customers">
            <AppLayout>
              <CustomerFormPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/customers/:id/edit">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/customers">
            <AppLayout>
              <CustomerFormPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/sales">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/sales">
            <AppLayout>
              <SalesPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/sales/new">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/sales">
            <AppLayout>
              <SaleFormPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/sales/:id">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/sales">
            <AppLayout>
              <SaleFormPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/sales/:id/edit">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/sales">
            <AppLayout>
              <SaleFormPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/payments">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/payments">
            <AppLayout>
              <PaymentsPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/payments/new">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/payments">
            <AppLayout>
              <PaymentsPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/inventory">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/inventory">
            <AppLayout>
              <InventoryPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/suppliers">
        <ProtectedRoute>
          <AdminRoute>
            <PageAccessRoute pagePath="/suppliers">
              <AppLayout>
                <SuppliersPage />
              </AppLayout>
            </PageAccessRoute>
          </AdminRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/orders">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/orders">
            <AppLayout>
              <OrdersPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/orders/new">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/orders">
            <AppLayout>
              <OrderFormPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/orders/:id">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/orders">
            <AppLayout>
              <OrderDetailsPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/orders/:id/edit">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/orders">
            <AppLayout>
              <OrderFormPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/reports">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/reports">
            <AppLayout>
              <ReportsPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/users">
        <ProtectedRoute>
          <AdminRoute>
            <PageAccessRoute pagePath="/users">
              <AppLayout>
                <UsersPage />
              </AppLayout>
            </PageAccessRoute>
          </AdminRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/branches">
        <ProtectedRoute>
          <AdminRoute>
            <PageAccessRoute pagePath="/branches">
              <BranchesRouteGate>
                <AppLayout>
                  <BranchesPage />
                </AppLayout>
              </BranchesRouteGate>
            </PageAccessRoute>
          </AdminRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/expenses">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/expenses">
            <AppLayout>
              <ExpensesPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/settlements">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/settlements">
            <AppLayout>
              <SettlementsPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/warehouse">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/warehouse">
            <AppLayout>
              <WarehousePage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/creditors">
        <ProtectedRoute>
          <AdminRoute>
            <PageAccessRoute pagePath="/creditors">
              <AppLayout>
                <CreditorsPage />
              </AppLayout>
            </PageAccessRoute>
          </AdminRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/debtors">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/debtors">
            <AppLayout>
              <DebtorsPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/currency">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/currency">
            <AppLayout>
              <CurrencyPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/notifications">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/notifications">
            <AppLayout>
              <NotificationsPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/activity-log">
        <ProtectedRoute>
          <AdminRoute>
            <PageAccessRoute pagePath="/activity-log">
              <AppLayout>
                <ActivityLogPage />
              </AppLayout>
            </PageAccessRoute>
          </AdminRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/settings">
        <ProtectedRoute>
          <AdminRoute>
            <PageAccessRoute pagePath="/settings">
              <AppLayout>
                <SettingsPage />
              </AppLayout>
            </PageAccessRoute>
          </AdminRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/follow-ups">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/follow-ups">
            <AppLayout>
              <FollowUpsPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/appointments">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/appointments">
            <AppLayout>
              <AppointmentsPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/custom-pages">
        <ProtectedRoute>
          <AdminRoute>
            <PageAccessRoute pagePath="/custom-pages">
              <AppLayout>
                <CustomPagesPage />
              </AppLayout>
            </PageAccessRoute>
          </AdminRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/page/:slug">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/custom-pages">
            <AppLayout>
              <CustomPageView />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/profile">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/profile">
            <AppLayout>
              <ProfilePage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/help">
        <ProtectedRoute>
          <PageAccessRoute pagePath="/help">
            <AppLayout>
              <HelpPage />
            </AppLayout>
          </PageAccessRoute>
        </ProtectedRoute>
      </Route>


      <Route path="/developer-studio">
        <ProtectedRoute>
          <DeveloperRoute>
            <AppLayout>
              <DeveloperStudioPage />
            </AppLayout>
          </DeveloperRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/backdesk-console">
        <ProtectedRoute>
          <BackDeskRoute>
            <AppLayout>
              <BackDeskConsolePage />
            </AppLayout>
          </BackDeskRoute>
        </ProtectedRoute>
      </Route>

      <Route path="/page-permissions">
        <ProtectedRoute>
          <AdminRoute>
            <PageAccessRoute pagePath="/page-permissions">
              <AppLayout>
                <PagePermissionsPage />
              </AppLayout>
            </PageAccessRoute>
          </AdminRoute>
        </ProtectedRoute>
      </Route>
      <Route path="/public" component={PublicPortalPage} />
      <Route>
        <NotFound />
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <TooltipProvider>
            <Toaster />
            <AppErrorBoundary>
              <Router />
            </AppErrorBoundary>
          </TooltipProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
