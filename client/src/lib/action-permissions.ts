import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";

export interface ActionPermissionRecord {
  id: number;
  userId: number;
  actionKey: string;
  canAccess: boolean;
}

export interface ActionDefinition {
  key: string;
  label: string;
  description: string;
  module: "Sales" | "Payments" | "Orders" | "Stock" | "Products" | "Suppliers" | "Expenses" | "Reports" | "Settlements" | "System";
  defaultEmployee?: boolean;
  dangerous?: boolean;
}

export const ACTION_DEFINITIONS: ActionDefinition[] = [
  { key: "sales.create", label: "Create sales", description: "Create sales/POS invoices.", module: "Sales" },
  { key: "sales.edit", label: "Edit sales", description: "Edit existing sales after creation.", module: "Sales", dangerous: true },
  { key: "sales.undo", label: "Undo / reverse sales", description: "Reverse sales and return stock using approved correction flow.", module: "Sales", dangerous: true },
  { key: "payments.create", label: "Record payments", description: "Record customer payments and debtor collections.", module: "Payments" },
  { key: "payments.edit", label: "Edit payments", description: "Correct payment method, reference or amount using audit trail.", module: "Payments", dangerous: true },
  { key: "payments.undo", label: "Undo payments", description: "Reverse a wrong payment and recalculate balances.", module: "Payments", dangerous: true },
  { key: "orders.create", label: "Create orders", description: "Create customer orders and reservations.", module: "Orders" },
  { key: "orders.edit", label: "Edit orders", description: "Edit order details, items and delivery information.", module: "Orders" },
  { key: "orders.convert", label: "Convert orders to sales", description: "Convert approved/delivered orders into sales.", module: "Orders", dangerous: true },
  { key: "orders.cancel", label: "Cancel orders", description: "Cancel orders and release reserved inventory.", module: "Orders", dangerous: true },
  { key: "stock.create_movement", label: "Create stock movements", description: "Create stock in/out/transfer/return/damage records.", module: "Stock" },
  { key: "stock.adjust", label: "Adjust stock", description: "Perform stock correction/adjustment movements and edit batches.", module: "Stock", dangerous: true },
  { key: "stock.undo", label: "Undo stock movement", description: "Reverse a wrong stock movement through approved correction flow.", module: "Stock", dangerous: true },
  { key: "products.edit", label: "Edit products/pricing", description: "Edit product details, pricing methods and stock structure.", module: "Products", dangerous: true },
  { key: "suppliers.manage", label: "Manage suppliers", description: "Create, edit, delete, assign suppliers/products and record supplier payments.", module: "Suppliers", dangerous: true },
  { key: "expenses.create", label: "Create expenses", description: "Create branch/staff expense records.", module: "Expenses" },
  { key: "expenses.edit", label: "Edit expenses", description: "Edit existing expense records.", module: "Expenses", dangerous: true },
  { key: "expenses.delete", label: "Delete expenses", description: "Delete expense records.", module: "Expenses", dangerous: true },
  { key: "expenses.approve", label: "Approve expenses", description: "Approve pending expense records.", module: "Expenses", dangerous: true },
  { key: "settlements.create", label: "Create settlements", description: "Submit reconciliation and advanced cash settlements.", module: "Settlements" },
  { key: "settlements.approve", label: "Approve settlements", description: "Approve, reject or adjust settlement submissions.", module: "Settlements", dangerous: true },
  { key: "reports.export", label: "Export reports", description: "Download reports as CSV, Excel, PDF or JSON.", module: "Reports" },
  { key: "reports.finance", label: "Finance reports", description: "View payment, debt, settlement and profit/loss style report sections.", module: "Reports", dangerous: true },
  { key: "system.audit", label: "View audit tools", description: "View operational audit helpers without full Back Desk access.", module: "System", dangerous: true },
];

export function buildActionPermissionMap(permissions: ActionPermissionRecord[]) {
  return new Map(permissions.map((permission) => [permission.actionKey, permission.canAccess]));
}

export function employeeDefaultForAction(actionKey: string) {
  return Boolean(ACTION_DEFINITIONS.find((action) => action.key === actionKey)?.defaultEmployee);
}

export function canPerformActionByPermissions(actionKey: string, permissions: ActionPermissionRecord[]) {
  const permissionMap = buildActionPermissionMap(permissions);
  const explicitValue = permissionMap.get(actionKey);
  return explicitValue ?? employeeDefaultForAction(actionKey);
}

export function useCurrentUserActionPermissions() {
  const { user } = useAuth();
  return useQuery<ActionPermissionRecord[]>({
    queryKey: ["/api/action-permissions", "user", user?.id],
    enabled: !!user && user.role === "employee",
    staleTime: 30_000,
  });
}

export function useActionAccess(actionKey: string) {
  const { user, isLoading } = useAuth();
  const permissionQuery = useCurrentUserActionPermissions();

  return useMemo(() => {
    if (isLoading) return { isChecking: true, canAccess: false };
    if (!user) return { isChecking: false, canAccess: false };
    if (user.role === "back_desk" || user.role === "admin") return { isChecking: false, canAccess: true };
    if (user.role === "developer") return { isChecking: false, canAccess: false };
    if (permissionQuery.isLoading) return { isChecking: true, canAccess: false };
    return {
      isChecking: false,
      canAccess: canPerformActionByPermissions(actionKey, permissionQuery.data ?? []),
    };
  }, [actionKey, isLoading, user, permissionQuery.isLoading, permissionQuery.data]);
}
