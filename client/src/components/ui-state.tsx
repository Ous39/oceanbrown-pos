import { ReactNode } from "react";
import { Link } from "wouter";
import { AlertTriangle, ArrowLeft, FileSearch, Home, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function PageLoading({ message = "Loading, please wait..." }: { message?: string }) {
  return (
    <div className="flex min-h-[55vh] items-center justify-center p-6">
      <Card className="w-full max-w-md border-primary/20 shadow-sm">
        <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
          <div className="rounded-full bg-primary/10 p-4 text-primary">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
          <div>
            <p className="font-medium">{message}</p>
            <p className="mt-1 text-sm text-muted-foreground">Preparing the latest information for this page.</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function EmptyState({
  title = "No records found",
  description = "There is nothing to show here yet.",
  icon,
  action,
  className,
}: {
  title?: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-h-[220px] items-center justify-center rounded-xl border border-dashed bg-muted/20 p-6 text-center", className)}>
      <div className="mx-auto max-w-md">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-background text-muted-foreground shadow-sm">
          {icon ?? <FileSearch className="h-7 w-7" />}
        </div>
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
        {action ? <div className="mt-4">{action}</div> : null}
      </div>
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  description = "The page could not load correctly. Please refresh or go back to the dashboard.",
  showRefresh = true,
  className,
}: {
  title?: string;
  description?: string;
  showRefresh?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex min-h-[55vh] items-center justify-center p-4", className)}>
      <Card className="w-full max-w-lg border-destructive/20 shadow-lg">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle className="h-8 w-8" />
          </div>
          <CardTitle className="text-2xl">{title}</CardTitle>
          <CardDescription className="text-base">{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Button variant="outline" onClick={() => window.history.back()}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Go back
          </Button>
          {showRefresh && (
            <Button variant="outline" onClick={() => window.location.reload()}>
              <RefreshCw className="mr-2 h-4 w-4" /> Refresh
            </Button>
          )}
          <Link href="/dashboard">
            <Button>
              <Home className="mr-2 h-4 w-4" /> Dashboard
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
