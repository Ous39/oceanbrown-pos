import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth-context";

export interface PagePermissionRecord {
  id: number;
  userId: number;
  pagePath: string;
  canAccess: boolean;
}

export interface PageDefinition {
  path: string;
  name: string;
  description: string;
  group: "Core Operations" | "Money & Control" | "Reports" | "System" | "Management" | "Support" | "Developer";
  employeeDefault: boolean;
  adminOnly?: boolean;
  aliases?: string[];
}

export const PAGE_DEFINITIONS: PageDefinition[] = [
  { path: "/dashboard", name: "Dashboard", description: "Main business overview, KPIs, branch/shop summaries and alerts.", group: "Core Operations", employeeDefault: true },
  { path: "/products", name: "Products", description: "Product catalog, pricing, sales methods and product records.", group: "Core Operations", employeeDefault: true, aliases: ["/products/new"] },
  { path: "/inventory", name: "Inventory", description: "Inventory batches, stock quantities, receiving and stock control.", group: "Core Operations", employeeDefault: true },
  { path: "/warehouse", name: "Stock Movements", description: "Stock in, stock out, transfers, adjustments, returns and damage records.", group: "Core Operations", employeeDefault: true },
  { path: "/suppliers", name: "Suppliers", description: "Supplier profiles and supplier-product management.", group: "Core Operations", employeeDefault: false, adminOnly: true },
  { path: "/customers", name: "Customers", description: "Customer records, contacts, branch customer history and activity.", group: "Core Operations", employeeDefault: true, aliases: ["/customers/new"] },
  { path: "/follow-ups", name: "Follow-ups", description: "Customer follow-ups, reminders and contact tracking.", group: "Core Operations", employeeDefault: true },
  { path: "/orders", name: "Orders", description: "Customer orders, reservations, fulfillment and order status updates.", group: "Core Operations", employeeDefault: true, aliases: ["/orders/new"] },
  { path: "/sales", name: "Sales", description: "Sales, POS flow, invoices, payment recording and receipts.", group: "Money & Control", employeeDefault: true, aliases: ["/sales/new"] },
  { path: "/payments", name: "Payments", description: "Customer payment records, balances and payment history.", group: "Money & Control", employeeDefault: true, aliases: ["/payments/new"] },
  { path: "/expenses", name: "Expenses", description: "Branch expenses, staff expenses and approval tracking.", group: "Money & Control", employeeDefault: true },
  { path: "/settlements", name: "Settlements", description: "Daily/weekly/monthly staff cash settlement and reconciliation.", group: "Money & Control", employeeDefault: true },
  { path: "/creditors", name: "Creditors", description: "Supplier/business payables and creditor balances.", group: "Money & Control", employeeDefault: false, adminOnly: true },
  { path: "/debtors", name: "Debtors", description: "Customer debts, outstanding balances and debtor follow-up.", group: "Money & Control", employeeDefault: true },
  { path: "/reports", name: "Reports", description: "Sales, inventory, settlement, branch/shop and financial reports.", group: "Reports", employeeDefault: true },
  { path: "/currency", name: "Currency", description: "Currency rates and GMD conversion tools.", group: "Reports", employeeDefault: true },
  // { path: "/appointments", name: "Appointments", description: "Appointment scheduling and customer visit planning.", group: "Support", employeeDefault: true },
  { path: "/notifications", name: "Notifications", description: "Branch/shop notifications, system alerts and unread messages.", group: "Support", employeeDefault: true },
  { path: "/help", name: "Help", description: "Help center and support instructions.", group: "Support", employeeDefault: true },
  { path: "/profile", name: "Profile", description: "Own user profile and password settings.", group: "Support", employeeDefault: true },
  { path: "/users", name: "Users / Staff", description: "Create and manage staff accounts, roles and branch assignments.", group: "Management", employeeDefault: false, adminOnly: true },
  { path: "/branches", name: "Shops / Branches", description: "Create and manage shops/branches and branch status.", group: "Management", employeeDefault: false, adminOnly: true },
  { path: "/page-permissions", name: "Page Permissions", description: "Control which pages each staff member can access.", group: "Management", employeeDefault: false, adminOnly: true },
  { path: "/activity-log", name: "Activity Log", description: "System audit trail and user activity records.", group: "Management", employeeDefault: false, adminOnly: true },
  { path: "/settings", name: "Settings", description: "System settings and business configuration.", group: "Management", employeeDefault: false, adminOnly: true },
  // { path: "/custom-pages", name: "Custom Pages", description: "Create and manage custom content pages.", group: "Management", employeeDefault: false, adminOnly: true },
  { path: "/developer-studio", name: "Developer Studio", description: "Safe UI branding and readiness controls for developer accounts.", group: "Developer", employeeDefault: false, adminOnly: true },
  { path: "/backdesk-console", name: "Owner Console", description: "Advanced correction and maintenance tools for the owner account.", group: "Management", employeeDefault: false, adminOnly: true },
];

export const ALWAYS_ALLOWED_PAGE_PATHS = new Set(["/dashboard", "/profile", "/help"]);

export const ROLE_PROTECTED_PAGE_PATHS = {
  backDeskOnly: new Set(["/backdesk-console"]),
  developerTools: new Set(["/developer-studio"]),
};

export const PAGE_DEFINITION_BY_PATH = new Map(PAGE_DEFINITIONS.map((page) => [page.path, page]));

export function matchPermissionPath(pathname: string): string | null {
  const clean = pathname.split("?")[0].replace(/\/$/, "") || "/dashboard";
  const direct = PAGE_DEFINITION_BY_PATH.get(clean);
  if (direct) return direct.path;

  for (const page of PAGE_DEFINITIONS) {
    if (page.aliases?.some((alias) => clean === alias || clean.startsWith(`${alias}/`))) {
      return page.path;
    }
    if (clean.startsWith(`${page.path}/`)) {
      return page.path;
    }
  }

  if (clean.startsWith("/page/")) return "/custom-pages";
  return null;
}

export function buildPermissionMap(permissions: PagePermissionRecord[]) {
  return new Map(permissions.map((permission) => [permission.pagePath, permission.canAccess]));
}

export function canAccessPageByPermissions(pagePath: string, permissions: PagePermissionRecord[]) {
  const page = PAGE_DEFINITION_BY_PATH.get(pagePath);
  if (!page) return true;
  if (ALWAYS_ALLOWED_PAGE_PATHS.has(page.path)) return true;
  const permissionMap = buildPermissionMap(permissions);
  const explicitValue = permissionMap.get(page.path);
  return explicitValue ?? page.employeeDefault;
}

export function useCurrentUserPagePermissions() {
  const { user } = useAuth();
  return useQuery<PagePermissionRecord[]>({
    queryKey: ["/api/page-permissions", "user", user?.id],
    enabled: !!user && user.role === "employee",
    staleTime: 30_000,
  });
}

export function usePageAccess(pagePath?: string) {
  const [location] = useLocation();
  const { user, isLoading } = useAuth();
  const matchedPath = pagePath ?? matchPermissionPath(location);
  const permissionQuery = useCurrentUserPagePermissions();

  return useMemo(() => {
    if (isLoading) {
      return { isChecking: true, canAccess: false, matchedPath };
    }

    if (!user) {
      return { isChecking: false, canAccess: false, matchedPath };
    }

    if (!matchedPath) {
      return { isChecking: false, canAccess: true, matchedPath };
    }

    if (ROLE_PROTECTED_PAGE_PATHS.backDeskOnly.has(matchedPath)) {
      return { isChecking: false, canAccess: user.role === "back_desk", matchedPath };
    }

    if (ROLE_PROTECTED_PAGE_PATHS.developerTools.has(matchedPath)) {
      return { isChecking: false, canAccess: user.role === "back_desk" || user.role === "developer", matchedPath };
    }

    if (user.role === "back_desk") {
      return { isChecking: false, canAccess: true, matchedPath };
    }

    if (user.role === "admin") {
      const page = PAGE_DEFINITION_BY_PATH.get(matchedPath);
      return { isChecking: false, canAccess: Boolean(page?.adminOnly || page?.employeeDefault || ALWAYS_ALLOWED_PAGE_PATHS.has(matchedPath)), matchedPath };
    }

    if (user.role === "developer") {
      return { isChecking: false, canAccess: ALWAYS_ALLOWED_PAGE_PATHS.has(matchedPath), matchedPath };
    }

    if (permissionQuery.isLoading) {
      return { isChecking: true, canAccess: false, matchedPath };
    }

    const canAccess = canAccessPageByPermissions(matchedPath, permissionQuery.data ?? []);
    return { isChecking: false, canAccess, matchedPath };
  }, [isLoading, user, matchedPath, permissionQuery.isLoading, permissionQuery.data]);
}
