import { useState, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Search,
  ClipboardList,
  User,
  Calendar,
  Download,
  Plus,
  Pencil,
  Trash2,
  Package,
  Store,
  CreditCard,
  Users,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { format, formatDistanceToNow } from "date-fns";
import type { ActivityLog } from "@shared/schema";

interface ActivityLogWithUser extends ActivityLog {
  userName: string;
}

// Helper: convert to CSV
function convertToCSV(data: ActivityLogWithUser[], filename: string) {
  if (!data.length) return;
  const headers = ["id", "userName", "action", "entityType", "entityId", "details", "createdAt", "ipAddress"];
  const csvRows = [
    headers.join(","),
    ...data.map(row =>
      headers.map(header => {
        let value = row[header as keyof ActivityLogWithUser];
        if (header === "createdAt") value = format(new Date(value as string), "yyyy-MM-dd HH:mm:ss");
        return `"${String(value ?? "").replace(/"/g, '""')}"`;
      }).join(",")
    )
  ];
  const blob = new Blob([csvRows.join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// Map entity type to icon
const getEntityIcon = (entityType: string) => {
  const type = entityType.toLowerCase();
  if (type.includes("user") || type === "admin") return <Users className="h-4 w-4" />;
  if (type.includes("product")) return <Package className="h-4 w-4" />;
  if (type.includes("shop") || type.includes("branch")) return <Store className="h-4 w-4" />;
  if (type.includes("payment") || type.includes("transaction")) return <CreditCard className="h-4 w-4" />;
  return <ClipboardList className="h-4 w-4" />;
};

// Action color and icon
const getActionStyle = (action: string) => {
  const lower = action.toLowerCase();
  if (lower.includes("create") || lower.includes("add")) {
    return { color: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400", icon: <Plus className="h-3 w-3" /> };
  }
  if (lower.includes("update") || lower.includes("edit")) {
    return { color: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400", icon: <Pencil className="h-3 w-3" /> };
  }
  if (lower.includes("delete") || lower.includes("remove")) {
    return { color: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400", icon: <Trash2 className="h-3 w-3" /> };
  }
  return { color: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400", icon: null };
};

export default function ActivityLogPage() {
  // Filter states
  const [search, setSearch] = useState("");
  const [entityFilter, setEntityFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState<Date | undefined>();
  const [dateTo, setDateTo] = useState<Date | undefined>();

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Expandable details
  const [expandedDetailsId, setExpandedDetailsId] = useState<number | null>(null);

  // Load logs
  const { data: logs = [], isLoading, refetch } = useQuery<ActivityLogWithUser[]>({
    queryKey: ["/api/activity-logs"],
  });

  // Entity types for filter dropdown
  const entityTypes = useMemo(() => [...new Set(logs.map((log) => log.entityType))], [logs]);

  // Filter logs
  const filteredLogs = useMemo(() => {
    let result = logs;
    // Search filter
    if (search.trim()) {
      const searchLower = search.toLowerCase();
      result = result.filter(
        (log) =>
          log.action.toLowerCase().includes(searchLower) ||
          log.userName.toLowerCase().includes(searchLower) ||
          log.entityType.toLowerCase().includes(searchLower) ||
          (log.details?.toLowerCase() || "").includes(searchLower)
      );
    }
    // Entity filter
    if (entityFilter !== "all") {
      result = result.filter((log) => log.entityType === entityFilter);
    }
    // Date range filter
    if (dateFrom) {
      result = result.filter((log) => new Date(log.createdAt) >= dateFrom);
    }
    if (dateTo) {
      const endOfDay = new Date(dateTo);
      endOfDay.setHours(23, 59, 59, 999);
      result = result.filter((log) => new Date(log.createdAt) <= endOfDay);
    }
    // Sort by newest first
    result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return result;
  }, [logs, search, entityFilter, dateFrom, dateTo]);

  // Paginated logs
  const paginatedLogs = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, currentPage, pageSize]);

  const totalPages = Math.ceil(filteredLogs.length / pageSize);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, entityFilter, dateFrom, dateTo]);

  // Keyboard shortcut: Ctrl+K focus search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>('input[placeholder*="Search activity"]')?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Export handler
  const handleExport = () => {
    convertToCSV(filteredLogs, `activity-log-${format(new Date(), "yyyy-MM-dd-HHmm")}`);
  };

  // Clear all filters
  const clearFilters = () => {
    setSearch("");
    setEntityFilter("all");
    setDateFrom(undefined);
    setDateTo(undefined);
  };

  // Loading skeleton
  if (isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Activity Log" description="Track all system activity" />
        <div className="space-y-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex gap-4 p-4 border rounded-lg">
              <Skeleton className="h-10 w-10 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-1/4" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <TooltipProvider>
      <div className="space-y-6">
        <PageHeader
          title="Activity Log"
          description="Track all system activity"
          actions={
            <Button onClick={handleExport} variant="outline" size="sm" disabled={filteredLogs.length === 0}>
              <Download className="mr-2 h-4 w-4" /> Export CSV
            </Button>
          }
        />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search activity... (Ctrl+K)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={entityFilter} onValueChange={setEntityFilter}>
            <SelectTrigger className="w-full sm:w-[180px]">
              <SelectValue placeholder="Filter by type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              {entityTypes.map((type) => (
                <SelectItem key={type} value={type} className="capitalize">
                  {type}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="gap-2">
                <Calendar className="h-4 w-4" />
                {dateFrom || dateTo ? (
                  <span>
                    {dateFrom ? format(dateFrom, "MMM d") : "Any"} –{" "}
                    {dateTo ? format(dateTo, "MMM d") : "Any"}
                  </span>
                ) : (
                  "Date range"
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="end">
              <div className="p-3 space-y-3">
                <div>
                  <label className="text-xs font-medium">From</label>
                  <CalendarComponent
                    mode="single"
                    selected={dateFrom}
                    onSelect={setDateFrom}
                    initialFocus
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">To</label>
                  <CalendarComponent
                    mode="single"
                    selected={dateTo}
                    onSelect={setDateTo}
                  />
                </div>
                <Button variant="ghost" size="sm" className="w-full" onClick={clearFilters}>
                  Clear filters
                </Button>
              </div>
            </PopoverContent>
          </Popover>
          {(search || entityFilter !== "all" || dateFrom || dateTo) && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Reset all
            </Button>
          )}
        </div>
        {filteredLogs.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16">
              <ClipboardList className="h-16 w-16 text-muted-foreground/50 mb-4" />
              <h3 className="text-lg font-medium mb-2">No activity found</h3>
              <p className="text-sm text-muted-foreground text-center">
                {search || entityFilter !== "all" || dateFrom || dateTo
                  ? "Try adjusting your filters"
                  : "Activity will appear here as users interact with the system"}
              </p>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="text-sm text-muted-foreground mb-2">
              Showing {paginatedLogs.length} of {filteredLogs.length} entries
            </div>
            <div className="space-y-3">
              {paginatedLogs.map((log) => {
                const actionStyle = getActionStyle(log.action);
                const isExpanded = expandedDetailsId === log.id;
                const detailsText = log.details || "";
                const shouldTruncate = detailsText.length > 120 && !isExpanded;
                return (
                  <div
                    key={log.id}
                    className="flex flex-col sm:flex-row sm:items-start gap-3 p-4 border rounded-lg hover:bg-muted/30 transition-colors"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 shrink-0">
                      {getEntityIcon(log.entityType)}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{log.userName}</span>
                        <span className="text-muted-foreground">{log.action}</span>
                        <Badge variant="outline" className="capitalize">
                          {log.entityType}
                        </Badge>
                        {log.entityId && (
                          <span className="text-xs text-muted-foreground">ID: {log.entityId}</span>
                        )}
                      </div>
                      {detailsText && (
                        <div className="text-sm text-muted-foreground">
                          {shouldTruncate ? `${detailsText.slice(0, 120)}...` : detailsText}
                          {detailsText.length > 120 && (
                            <Button
                              variant="link"
                              size="sm"
                              className="h-auto p-0 ml-1 text-xs"
                              onClick={() => setExpandedDetailsId(isExpanded ? null : log.id)}
                            >
                              {isExpanded ? "Show less" : "Show more"}
                            </Button>
                          )}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground pt-1">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="flex items-center gap-1 cursor-help">
                              <Calendar className="h-3 w-3" />
                              {formatDistanceToNow(new Date(log.createdAt), { addSuffix: true })}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>
                            {format(new Date(log.createdAt), "MMM d, yyyy h:mm:ss a")}
                          </TooltipContent>
                        </Tooltip>
                        {log.ipAddress && <span>IP: {log.ipAddress}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 self-start">
                      <Badge className={`border-transparent ${actionStyle.color} flex items-center gap-1`}>
                        {actionStyle.icon}
                        {log.action.split(" ")[0]}
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between gap-2 pt-4 border-t">
                <div className="text-sm text-muted-foreground">
                  Page {currentPage} of {totalPages}
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                  >
                    Next
                    <ChevronRight className="h-4 w-4 ml-1" />
                  </Button>
                  <Select
                    value={String(pageSize)}
                    onValueChange={(v) => {
                      setPageSize(Number(v));
                      setCurrentPage(1);
                    }}
                  >
                    <SelectTrigger className="w-[100px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="10">10 / page</SelectItem>
                      <SelectItem value="20">20 / page</SelectItem>
                      <SelectItem value="50">50 / page</SelectItem>
                      <SelectItem value="100">100 / page</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </TooltipProvider>
  );
}