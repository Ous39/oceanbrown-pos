export const BACK_DESK_ROLE = "back_desk";
export const ADMIN_ROLE = "admin";
export const EMPLOYEE_ROLE = "employee";
export const DEVELOPER_ROLE = "developer";

export function isBackDeskRole(role?: string | null) {
  return role === BACK_DESK_ROLE;
}

export function isDeveloperRole(role?: string | null) {
  return role === DEVELOPER_ROLE;
}

export function isAdminRole(role?: string | null) {
  return role === ADMIN_ROLE;
}

export function isAdminLikeRole(role?: string | null) {
  return role === ADMIN_ROLE || role === BACK_DESK_ROLE;
}

export function canUserManageTarget(currentRole?: string | null, targetRole?: string | null) {
  if (!currentRole) return false;
  if (isBackDeskRole(currentRole)) return true;
  if (isDeveloperRole(currentRole)) return targetRole === DEVELOPER_ROLE || targetRole === EMPLOYEE_ROLE;
  if (isAdminRole(currentRole)) return targetRole !== BACK_DESK_ROLE && targetRole !== DEVELOPER_ROLE;
  return false;
}

export function canRoleAssignTarget(currentRole?: string | null, targetRole?: string | null) {
  if (!currentRole || !targetRole) return false;
  if (isBackDeskRole(currentRole)) return [BACK_DESK_ROLE, ADMIN_ROLE, EMPLOYEE_ROLE, DEVELOPER_ROLE].includes(targetRole);
  if (isDeveloperRole(currentRole)) return [DEVELOPER_ROLE, EMPLOYEE_ROLE].includes(targetRole);
  if (isAdminRole(currentRole)) return [ADMIN_ROLE, EMPLOYEE_ROLE].includes(targetRole);
  return false;
}

export function filterVisibleUsersForRole<T extends { role?: string | null }>(currentRole: string | null | undefined, users: T[]) {
  if (isBackDeskRole(currentRole)) return users;
  if (isDeveloperRole(currentRole)) return users.filter((user) => user.role !== BACK_DESK_ROLE && user.role !== ADMIN_ROLE);
  if (isAdminRole(currentRole)) return users.filter((user) => user.role !== BACK_DESK_ROLE && user.role !== DEVELOPER_ROLE);
  return users.filter((user) => user.role !== ADMIN_ROLE && user.role !== BACK_DESK_ROLE);
}

export function getBackDeskAccessibleModules() {
  return [
    "dashboard",
    "products",
    "inventory",
    "stock_movements",
    "suppliers",
    "creditors",
    "debtors",
    "customers",
    "follow_ups",
    "sales",
    "payments",
    "expenses",
    "settlements",
    "orders",
    "reports",
    "currency",
    "notifications",
    "users",
    "page_permissions",
    "activity_log",
    "settings",
    "custom_pages",
    "profile",
    "help",
    "client_controls",
    "admin_limits",
    "branch_visibility",
    "backdesk_console",
    "developer_studio",
    "ui_branding",
  ];
}
