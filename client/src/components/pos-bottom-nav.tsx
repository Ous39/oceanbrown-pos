import { Link, useLocation } from "wouter";
import { BarChart3, CreditCard, Home, PlusCircle, ShoppingCart } from "lucide-react";

const items = [
  { label: "Home", href: "/dashboard", icon: Home },
  { label: "Sales", href: "/sales", icon: ShoppingCart },
  { label: "New Sale", href: "/sales/new", icon: PlusCircle, primary: true },
  { label: "Payments", href: "/payments", icon: CreditCard },
  { label: "Reports", href: "/reports", icon: BarChart3 },
];

export function PosBottomNav() {
  const [location] = useLocation();

  return (
    <nav className="fixed inset-x-0 bottom-0 z-50 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/90 md:hidden">
      <div className="grid grid-cols-5 gap-1 px-2 py-2">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = location === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-h-[56px] flex-col items-center justify-center rounded-xl text-[11px] font-medium transition ${
                item.primary
                  ? "bg-primary text-primary-foreground shadow"
                  : isActive
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-muted"
              }`}
            >
              <Icon className="mb-1 h-4 w-4" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
