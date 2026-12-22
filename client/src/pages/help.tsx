import { useMemo, useState, useEffect } from "react";
import {
  HelpCircle,
  Search,
  LayoutDashboard,
  Package,
  Warehouse,
  ArrowRightLeft,
  Truck,
  Users,
  UserRound,
  PhoneCall,
  ShoppingCart,
  CreditCard,
  Receipt,
  Scale,
  ClipboardList,
  BarChart3,
  Coins,
  ThumbsUp,
  ThumbsDown,
  Grid3x3,
  List,
  Maximize2,
  Minimize2,
  Clock,
  Bookmark,
  Filter,
  Star,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";

// Extended help item with category
type HelpItem = {
  id: string;
  title: string;
  icon: any;
  description: string;
  purpose: string;
  actions: string[];
  steps: string[];
  tips: string[];
  category: string;
};

const helpItems: HelpItem[] = [
  {
    id: "dashboard",
    title: "Dashboard",
    icon: LayoutDashboard,
    description: "View your business summary at a glance.",
    purpose: "The dashboard helps users quickly see sales, stock, payments, orders, and alerts.",
    actions: ["View key business totals", "Check low stock alerts", "Monitor recent activity"],
    steps: [
      "Open Dashboard from the main menu",
      "Review summary cards",
      "Check alerts and recent transactions",
    ],
    tips: [
      "Use the dashboard daily to monitor business performance",
      "Pay attention to low stock and pending balances",
    ],
    category: "Overview",
  },
  {
    id: "products",
    title: "Products",
    icon: Package,
    description: "Manage all products in the system.",
    purpose: "Products are the items your business sells or stores in inventory.",
    actions: ["Add new products", "Edit product details", "Set pricing and stock thresholds"],
    steps: [
      "Go to Products",
      "Click Add Product",
      "Enter name, SKU, prices, and unit",
      "Save the product",
    ],
    tips: ["Always use a unique SKU", "Set a low stock threshold for alerts"],
    category: "Inventory",
  },
  {
    id: "inventory",
    title: "Inventory",
    icon: Warehouse,
    description: "Track inventory batches and stock quantities.",
    purpose: "Inventory helps users record incoming stock, monitor remaining stock, and manage expiry dates.",
    actions: ["Add inventory batches", "Track remaining quantity", "Monitor batch cost and expiry"],
    steps: [
      "Go to Inventory",
      "Click Add Stock",
      "Choose product and supplier",
      "Enter quantity, cost, and payment details",
      "Save batch",
    ],
    tips: [
      "Use correct quantity and cost values",
      "Review expiry dates carefully for perishable products",
    ],
    category: "Inventory",
  },
  {
    id: "suppliers",
    title: "Suppliers",
    icon: Truck,
    description: "Manage supplier records and purchase relationships.",
    purpose: "Suppliers are the businesses or people you receive products from.",
    actions: ["Add suppliers", "Edit contact details", "Track supplier balances"],
    steps: ["Go to Suppliers", "Click Add Supplier", "Enter contact information", "Save record"],
    tips: ["Keep supplier phone numbers correct", "Link supplier stock to improve tracking"],
    category: "Purchasing",
  },
  {
    id: "creditors",
    title: "Creditors",
    icon: Receipt,
    description: "Track what your business owes suppliers.",
    purpose: "Creditors helps users know unpaid supplier balances and purchase obligations.",
    actions: ["View outstanding supplier balances", "Track unpaid batches", "Monitor supplier payments"],
    steps: [
      "Go to Creditors",
      "Review supplier balance list",
      "Check unpaid batches and payment history",
    ],
    tips: ["Pay suppliers on time to keep balances healthy", "Use supplier payments to reduce outstanding debt"],
    category: "Finance",
  },
  {
    id: "debtors",
    title: "Debtors",
    icon: UserRound,
    description: "Track customers who still owe money.",
    purpose: "Debtors helps users monitor unpaid customer balances and outstanding invoices.",
    actions: ["View debtors list", "Track invoice balances", "Follow customer payment history"],
    steps: ["Go to Debtors", "Review customer balances", "Check unpaid invoices and payments"],
    tips: ["Follow up on overdue payments early", "Record payments correctly to reduce balances"],
    category: "Finance",
  },
  {
    id: "customers",
    title: "Customers",
    icon: Users,
    description: "Manage customer records and balances.",
    purpose: "Customers are the people or businesses that buy your products or services.",
    actions: ["Add customers", "Edit customer details", "Track balances and history"],
    steps: ["Go to Customers", "Click Add Customer", "Enter name and contact details", "Save the customer"],
    tips: ["Use correct phone numbers for follow-ups", "Assign credit carefully"],
    category: "CRM",
  },
  {
    id: "follow-ups",
    title: "Follow-ups",
    icon: PhoneCall,
    description: "Track customer reminders and pending actions.",
    purpose: "Follow-ups help users manage customer communication and business reminders.",
    actions: ["Create follow-up tasks", "Set due dates", "Mark items completed"],
    steps: ["Go to Follow-ups", "Add a new follow-up", "Choose customer and due date", "Save and review later"],
    tips: ["Use follow-ups for unpaid debtors and pending orders", "Keep notes short and clear"],
    category: "CRM",
  },
  {
    id: "sales",
    title: "Sales",
    icon: ShoppingCart,
    description: "Create and manage sales transactions.",
    purpose: "Sales records what products were sold, to whom, and how much was paid.",
    actions: ["Create sales", "Add sale items", "Track balances"],
    steps: ["Go to Sales", "Click New Sale", "Select customer", "Add products and quantities", "Save the sale"],
    tips: ["Check stock before selling", "Confirm payment status before saving"],
    category: "Transactions",
  },
  {
    id: "payments",
    title: "Payments",
    icon: CreditCard,
    description: "Record money received from customers.",
    purpose: "Payments reduces customer balances and keeps sale accounts up to date.",
    actions: ["Record payments", "Choose payment method", "Link payments to sales"],
    steps: ["Go to Payments", "Choose customer or sale", "Enter amount and method", "Save the payment"],
    tips: ["Make sure payment is linked to the correct sale", "Double-check amount before saving"],
    category: "Transactions",
  },
  {
    id: "expenses",
    title: "Expenses",
    icon: Receipt,
    description: "Track business spending.",
    purpose: "Expenses helps users record money spent by the business.",
    actions: ["Add expenses", "Review expense history", "Approve expenses if needed"],
    steps: ["Go to Expenses", "Click Add Expense", "Enter description and amount", "Save record"],
    tips: ["Use clear descriptions", "Separate personal and business expenses"],
    category: "Finance",
  },
  {
    id: "settlements",
    title: "Settlements",
    icon: Scale,
    description: "Review business financial reconciliation.",
    purpose: "Settlements helps admin compare sales, payments, expenses, debtors, and creditors.",
    actions: ["Review financial summary", "Check transaction details", "Save and approve settlements"],
    steps: [
      "Go to Settlements",
      "Review overview and transaction details",
      "Check balances and notes",
      "Save or approve settlement if allowed",
    ],
    tips: ["Settlements should be reviewed daily or weekly", "Only admin should approve final settlement records"],
    category: "Finance",
  },
  {
    id: "reports",
    title: "Reports",
    icon: BarChart3,
    description: "View analytics across business modules.",
    purpose: "Reports gives business insights from sales, orders, inventory, creditors, debtors, payments, and expenses.",
    actions: ["View totals and charts", "Compare modules", "Review trends and summaries"],
    steps: ["Go to Reports", "Choose the tab you want", "Review totals, tables, and charts"],
    tips: ["Use Reports for management decisions", "Compare payments, expenses, and debt for better planning"],
    category: "Analytics",
  },
  {
    id: "currency",
    title: "Currency",
    icon: Coins,
    description: "Manage exchange rates and currency settings.",
    purpose: "Currency helps users work with multiple currencies and updated rates.",
    actions: ["View rates", "Update currency records", "Use conversions in business logic"],
    steps: ["Go to Currency", "Review current rates", "Update values if needed"],
    tips: ["Always confirm base and target currency", "Keep exchange rates updated"],
    category: "Settings",
  },
];

// Helper: highlight matching text
function highlightText(text: string, query: string) {
  if (!query.trim()) return text;
  const regex = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, i) =>
    regex.test(part) ? <mark key={i} className="bg-yellow-200 dark:bg-yellow-800/50 rounded px-0.5">{part}</mark> : part
  );
}

export default function HelpPage() {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [expandedAll, setExpandedAll] = useState(false);
  const [recentTopics, setRecentTopics] = useState<string[]>([]);
  const [bookmarkedTopics, setBookmarkedTopics] = useState<string[]>([]);
  const [helpfulFeedback, setHelpfulFeedback] = useState<Record<string, boolean | null>>({});

  // Load saved data from localStorage
  useEffect(() => {
    const storedRecent = localStorage.getItem("help-recent-topics");
    if (storedRecent) setRecentTopics(JSON.parse(storedRecent));
    const storedBookmarks = localStorage.getItem("help-bookmarked-topics");
    if (storedBookmarks) setBookmarkedTopics(JSON.parse(storedBookmarks));
    const storedFeedback = localStorage.getItem("help-feedback");
    if (storedFeedback) setHelpfulFeedback(JSON.parse(storedFeedback));
  }, []);

  // Save recent topics when changed
  const addRecentTopic = (id: string) => {
    const updated = [id, ...recentTopics.filter(t => t !== id)].slice(0, 5);
    setRecentTopics(updated);
    localStorage.setItem("help-recent-topics", JSON.stringify(updated));
  };

  const clearRecentTopics = () => {
    setRecentTopics([]);
    localStorage.setItem("help-recent-topics", "[]");
    toast({ title: "Recent topics cleared", description: "Your recent history has been reset." });
  };

  // Bookmark management
  const toggleBookmark = (id: string) => {
    const updated = bookmarkedTopics.includes(id)
      ? bookmarkedTopics.filter(b => b !== id)
      : [...bookmarkedTopics, id];
    setBookmarkedTopics(updated);
    localStorage.setItem("help-bookmarked-topics", JSON.stringify(updated));
    toast({
      title: updated.includes(id) ? "Bookmarked" : "Removed from bookmarks",
      description: updated.includes(id) ? "Added to your favorites." : "Removed from your favorites.",
    });
  };

  const saveFeedback = (id: string, helpful: boolean) => {
    const updated = { ...helpfulFeedback, [id]: helpful };
    setHelpfulFeedback(updated);
    localStorage.setItem("help-feedback", JSON.stringify(updated));
    toast({
      title: helpful ? "Thanks for the feedback!" : "We'll improve this topic",
      description: helpful ? "Glad it was helpful." : "Sorry it wasn't helpful. We'll review it.",
    });
  };

  // Categories derived from helpItems
  const categories = useMemo(() => {
    const cats = new Set(helpItems.map(item => item.category));
    return ["all", ...Array.from(cats).sort()];
  }, []);

  const filteredItems = useMemo(() => {
    let items = helpItems;
    const term = search.trim().toLowerCase();
    if (term) {
      items = items.filter(
        (item) =>
          item.title.toLowerCase().includes(term) ||
          item.description.toLowerCase().includes(term) ||
          item.purpose.toLowerCase().includes(term) ||
          item.actions.some((a) => a.toLowerCase().includes(term)) ||
          item.steps.some((s) => s.toLowerCase().includes(term)) ||
          item.tips.some((t) => t.toLowerCase().includes(term))
      );
    }
    if (selectedCategory !== "all") {
      items = items.filter((item) => item.category === selectedCategory);
    }
    return items;
  }, [search, selectedCategory]);

  // Recent and bookmarked items
  const recentItems = recentTopics
    .map(id => helpItems.find(item => item.id === id))
    .filter(Boolean) as HelpItem[];
  const bookmarkedItems = bookmarkedTopics
    .map(id => helpItems.find(item => item.id === id))
    .filter(Boolean) as HelpItem[];

  const clearSearch = () => setSearch("");

  return (
    <TooltipProvider>
      <div className="space-y-6">
        <PageHeader
          title="Help Center"
          description="Find explanations and guidance for every part of the system"
        />
        <Card className="bg-gradient-to-r from-primary/5 to-primary/10 border-primary/20">
          <CardContent className="py-6 sm:py-8">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-primary/20">
                  <Sparkles className="h-8 w-8 text-primary" />
                </div>
                <div>
                  <h2 className="text-xl font-semibold">Need help?</h2>
                  <p className="text-sm text-muted-foreground">
                    Search topics, browse categories, or bookmark your favorites.
                  </p>
                </div>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search help topics..."
                  className="pl-9 pr-8"
                />
                {search && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6"
                    onClick={clearSearch}
                  >
                    <XCircle className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">Categories:</span>
              <div className="flex flex-wrap gap-2">
                {categories.map((cat) => (
                  <Button
                    key={cat}
                    variant={selectedCategory === cat ? "default" : "outline"}
                    size="sm"
                    className="capitalize"
                    onClick={() => setSelectedCategory(cat)}
                  >
                    {cat === "all" ? "All" : cat}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setExpandedAll(!expandedAll)}
                className="hidden sm:flex"
              >
                {expandedAll ? <Minimize2 className="mr-2 h-4 w-4" /> : <Maximize2 className="mr-2 h-4 w-4" />}
                {expandedAll ? "Collapse All" : "Expand All"}
              </Button>
              <div className="flex items-center border rounded-md">
                <Button
                  variant={viewMode === "grid" ? "default" : "ghost"}
                  size="sm"
                  className="rounded-r-none"
                  onClick={() => setViewMode("grid")}
                >
                  <Grid3x3 className="h-4 w-4" />
                </Button>
                <Button
                  variant={viewMode === "list" ? "default" : "ghost"}
                  size="sm"
                  className="rounded-l-none"
                  onClick={() => setViewMode("list")}
                >
                  <List className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
        <div className="flex-1">
          {filteredItems.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <HelpCircle className="mb-4 h-12 w-12 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground">No help topic matched your search.</p>
                <Button variant="ghost" onClick={clearSearch} className="mt-2">Clear search</Button>
              </CardContent>
            </Card>
          ) : (
            <div className={viewMode === "grid" ? "grid gap-4 md:grid-cols-2 xl:grid-cols-3" : "space-y-4"}>
              {filteredItems.map((item) => {
                const Icon = item.icon;
                const isHelpful = helpfulFeedback[item.id];
                const isBookmarked = bookmarkedTopics.includes(item.id);
                return (
                  <Card
                    key={item.id}
                    id={item.id}
                    className="scroll-mt-20 transition-all hover:shadow-md group relative"
                    onClick={() => addRecentTopic(item.id)}
                  >
                    <CardHeader className="pb-3">
                      <CardTitle className="flex items-start justify-between gap-2 text-lg">
                        <span className="flex items-center gap-2">
                          <Icon className="h-5 w-5 text-primary shrink-0" />
                          {search ? highlightText(item.title, search) : item.title}
                        </span>
                        <div className="flex items-center gap-1">
                          <Badge variant="outline" className="capitalize text-xs">
                            {item.category}
                          </Badge>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleBookmark(item.id);
                                }}
                              >
                                <Star className={`h-3.5 w-3.5 ${isBookmarked ? "fill-yellow-400 text-yellow-500" : ""}`} />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              {isBookmarked ? "Remove from bookmarks" : "Add to bookmarks"}
                            </TooltipContent>
                          </Tooltip>
                        </div>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <p className="text-sm text-muted-foreground">
                        {search ? highlightText(item.description, search) : item.description}
                      </p>

                      <Accordion
                        type="multiple"
                        defaultValue={expandedAll ? ["purpose", "actions", "steps", "tips"] : []}
                        value={expandedAll ? ["purpose", "actions", "steps", "tips"] : undefined}
                      >
                        <AccordionItem value="purpose">
                          <AccordionTrigger>What is this page for?</AccordionTrigger>
                          <AccordionContent>{item.purpose}</AccordionContent>
                        </AccordionItem>
                        <AccordionItem value="actions">
                          <AccordionTrigger>What can users do here?</AccordionTrigger>
                          <AccordionContent>
                            <div className="flex flex-wrap gap-2">
                              {item.actions.map((action, idx) => (
                                <Badge key={idx} variant="secondary">
                                  {action}
                                </Badge>
                              ))}
                            </div>
                          </AccordionContent>
                        </AccordionItem>
                        <AccordionItem value="steps">
                          <AccordionTrigger>How to use it</AccordionTrigger>
                          <AccordionContent>
                            <ol className="list-decimal space-y-2 pl-5 text-sm">
                              {item.steps.map((step, idx) => (
                                <li key={idx}>{step}</li>
                              ))}
                            </ol>
                          </AccordionContent>
                        </AccordionItem>
                        <AccordionItem value="tips">
                          <AccordionTrigger>Tips</AccordionTrigger>
                          <AccordionContent>
                            <ul className="list-disc space-y-2 pl-5 text-sm">
                              {item.tips.map((tip, idx) => (
                                <li key={idx}>{tip}</li>
                              ))}
                            </ul>
                          </AccordionContent>
                        </AccordionItem>
                      </Accordion>
                      <div className="pt-2 border-t flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Was this helpful?</span>
                        <div className="flex gap-1">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className={`h-7 w-7 p-0 ${isHelpful === true ? "text-green-600" : ""}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  saveFeedback(item.id, true);
                                }}
                              >
                                <ThumbsUp className="h-3.5 w-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Yes, it helped</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className={`h-7 w-7 p-0 ${isHelpful === false ? "text-red-600" : ""}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  saveFeedback(item.id, false);
                                }}
                              >
                                <ThumbsDown className="h-3.5 w-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>No, not helpful</TooltipContent>
                          </Tooltip>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
        {(bookmarkedItems.length > 0 || recentItems.length > 0) && (
          <div className="grid gap-6 md:grid-cols-2 pt-6 border-t">
            {bookmarkedItems.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold flex items-center gap-2">
                    <Star className="h-4 w-4" /> Bookmarks
                  </h3>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-auto p-0 text-xs"
                    onClick={() => {
                      setBookmarkedTopics([]);
                      localStorage.setItem("help-bookmarked-topics", "[]");
                      toast({ title: "Bookmarks cleared", description: "All bookmarks have been removed." });
                    }}
                  >
                    Clear all
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {bookmarkedItems.map((item) => (
                    <Button
                      key={item.id}
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        document.getElementById(item.id)?.scrollIntoView({ behavior: "smooth" });
                      }}
                    >
                      {item.title}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {recentItems.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold flex items-center gap-2">
                    <Clock className="h-4 w-4" /> Recently viewed
                  </h3>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-auto p-0 text-xs"
                    onClick={clearRecentTopics}
                  >
                    Clear
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {recentItems.map((item) => (
                    <Button
                      key={item.id}
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        addRecentTopic(item.id);
                        document.getElementById(item.id)?.scrollIntoView({ behavior: "smooth" });
                      }}
                    >
                      {item.title}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}