import { Link, useLocation } from "wouter";
import jallowsLogo from "@assets/jallows-fruits_logo_1770217997132.png";
import {
  LayoutDashboard,
  Package,
  Warehouse,
  Truck,
  Users,
  ShoppingCart,
  CreditCard,
  ClipboardList,
  Bell,
  BarChart3,
  Settings,
  LogOut,
  Building2,
  Store,
  CalendarDays,
  CircleDollarSign,
  Receipt,
  UserCog,
  Wallet,
  Phone,
  Clock,
  FileText,
  Shield,
  User,
  ArrowLeftRight,
  HandCoins,
  History,
  HelpCircle,
  Wrench,
  Code2,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from "@/components/ui/sidebar";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { canAccessPageByPermissions, useCurrentUserPagePermissions } from "@/lib/page-permissions";

const adminMenuItems = [
  { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard },
  { title: "Products", url: "/products", icon: Package },
  { title: "Inventory", url: "/inventory", icon: Warehouse },
  { title: "Stock Movements", url: "/warehouse", icon: ArrowLeftRight },
  { title: "Suppliers", url: "/suppliers", icon: Building2 },
  { title: "Shops / Branches", url: "/branches", icon: Store },
  { title: "Creditors", url: "/creditors", icon: HandCoins },
  { title: "Debtors", url: "/debtors", icon: Wallet },
  { title: "Customers", url: "/customers", icon: Users },
  { title: "Follow-ups", url: "/follow-ups", icon: Phone },
  { title: "Sales", url: "/sales", icon: ShoppingCart },
  { title: "Payments", url: "/payments", icon: CreditCard },
  { title: "Expenses", url: "/expenses", icon: Receipt },
  { title: "Settlements", url: "/settlements", icon: Wallet },
  { title: "Orders", url: "/orders", icon: CalendarDays },
  { title: "Reports", url: "/reports", icon: BarChart3 },
  { title: "Currency", url: "/currency", icon: CircleDollarSign },
];

const employeeMenuItems = [
  { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard },
  { title: "Products", url: "/products", icon: Package },
  { title: "Stock Movements", url: "/warehouse", icon: ArrowLeftRight },
  { title: "Sales", url: "/sales", icon: ShoppingCart },
  { title: "Payments", url: "/payments", icon: CreditCard },
  { title: "Customers", url: "/customers", icon: Users },
  { title: "Follow-ups", url: "/follow-ups", icon: Phone },
  { title: "Debtors", url: "/debtors", icon: Wallet },
  { title: "Expenses", url: "/expenses", icon: Receipt },
  { title: "Settlements", url: "/settlements", icon: Wallet },
  { title: "Orders", url: "/orders", icon: CalendarDays },
  { title: "Reports", url: "/reports", icon: BarChart3 },
  { title: "Inventory", url: "/inventory", icon: Warehouse },
  { title: "Currency", url: "/currency", icon: CircleDollarSign },
  { title: "Help", url: "/help", icon: HelpCircle },
];

const systemMenuItems = [
  { title: "Notifications", url: "/notifications", icon: Bell },
  { title: "Users", url: "/users", icon: UserCog },
  { title: "Page Permissions", url: "/page-permissions", icon: Shield },
  { title: "Activity Log", url: "/activity-log", icon: ClipboardList },
  { title: "Settings", url: "/settings", icon: Settings },
  { title: "Help", url: "/help", icon: HelpCircle },
];

const backDeskOnlySystemItems = [
  { title: "Owner Console", url: "/backdesk-console", icon: Wrench },
];

const developerSystemItems = [
  { title: "Developer Studio", url: "/developer-studio", icon: Code2 },
];

export function AppSidebar() {
  const [location] = useLocation();
  const { user, logout, isAdmin, isBackDesk, isDeveloper } = useAuth();
  const { data: uiConfig } = useQuery<{ sidebarTitle: string; sidebarSubtitle: string }>({
    queryKey: ["/api/ui-config"],
    enabled: !!user,
    staleTime: 60_000,
  });

  const { data: branchControl } = useQuery<{ enabledForAdmin: boolean; branchesCreated: number }>({
    queryKey: ["/api/shops/access-control"],
    enabled: isAdmin,
    staleTime: 30_000,
  });

  const { data: permissions = [] } = useCurrentUserPagePermissions();

  const getFilteredMenuItems = () => {
    if (isAdmin) {
      return adminMenuItems.filter((item) => {
        if (item.url === "/branches" && !isBackDesk && !branchControl?.enabledForAdmin) return false;
        return true;
      });
    }

    return employeeMenuItems.filter(item => canAccessPageByPermissions(item.url, permissions));
  };

  const menuItems = getFilteredMenuItems();

  const handleLogout = async () => {
    await logout();
  };

  return (
    <Sidebar>
      <SidebarHeader className="border-b border-sidebar-border">
        <div className="flex items-center gap-3 px-2 py-3">
          <img 
            src={jallowsLogo} 
            alt="Jallow's Fruits" 
            className="h-10 w-10 rounded-lg object-cover"
          />
          <div className="flex flex-col group-data-[collapsible=icon]:hidden">
            <span className="font-semibold text-base">{uiConfig?.sidebarTitle || "Jallow's Fruits"}</span>
            <span className="text-xs text-muted-foreground">{uiConfig?.sidebarSubtitle || "Fresh Produce Importers & Distributors"}</span>

          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Main Menu</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {menuItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    isActive={location === item.url}
                    tooltip={item.title}
                  >
                    <Link href={item.url} data-testid={`nav-${item.title.toLowerCase()}`}>
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {(isAdmin || isDeveloper) && (
          <>
            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupLabel>System</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {[...(isAdmin ? systemMenuItems : []), ...(isBackDesk ? backDeskOnlySystemItems : []), ...(isBackDesk || isDeveloper ? developerSystemItems : [])].map((item) => (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton
                        asChild
                        isActive={location === item.url}
                        tooltip={item.title}
                      >
                        <Link href={item.url} data-testid={`nav-${item.title.toLowerCase().replace(/\s+/g, "-")}`}>
                          <item.icon className="h-4 w-4" />
                          <span>{item.title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        )}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="w-full justify-start gap-3 h-auto py-3">
              <Link href="/profile" data-testid="nav-profile">
                <Avatar className="h-8 w-8">
                  <AvatarFallback className="bg-primary/10 text-primary text-sm font-medium">
                    {user?.firstName?.[0]}{user?.lastName?.[0]}
                  </AvatarFallback>
                </Avatar>
                <div className="flex flex-col items-start group-data-[collapsible=icon]:hidden">
                  <span className="text-sm font-medium">{user?.firstName} {user?.lastName}</span>
                  <span className="text-xs text-muted-foreground capitalize">{isBackDesk ? "Owner" : isDeveloper ? "Developer" : user?.role}</span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={handleLogout}
              tooltip="Logout"
              className="text-destructive hover:text-destructive"
              data-testid="button-logout"
            >
              <LogOut className="h-4 w-4" />
              <span>Logout</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
