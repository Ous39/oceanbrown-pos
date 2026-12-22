import { ShieldCheck, Wrench, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth-context";
import { useLocation } from "wouter";

type Props = {
  moduleKey: string;
  moduleLabel: string;
  tables: string[];
};

export function BackDeskModuleTools({ moduleKey, moduleLabel, tables }: Props) {
  const { isBackDesk } = useAuth();
  const [, setLocation] = useLocation();

  if (!isBackDesk) return null;

  return (
    <Card className="border-primary/20 bg-primary/5">
      <CardContent className="p-4 space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-medium">
              <ShieldCheck className="h-4 w-4" />
              Back Desk advanced controls: {moduleLabel}
            </div>
            <p className="text-sm text-muted-foreground">
              Use the Back Desk tools on this module to correct complaints, update mistakes, inspect linked records, and use safer delete rules.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setLocation(`/backdesk-console?module=${moduleKey}`)}>
              <Wrench className="mr-2 h-4 w-4" /> Open module tools
            </Button>
            {tables[0] && (
              <Button size="sm" variant="outline" onClick={() => setLocation(`/backdesk-console?module=${moduleKey}&table=${tables[0]}`)}>
                Open main table
              </Button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {tables.map((table) => (
            <Badge key={table} variant="secondary" className="cursor-pointer" onClick={() => setLocation(`/backdesk-console?module=${moduleKey}&table=${table}`)}>
              {table}
            </Badge>
          ))}
        </div>
        <div className="flex items-start gap-2 rounded-md border bg-background/60 p-3 text-xs text-muted-foreground">
          <AlertTriangle className="mt-0.5 h-4 w-4" />
          <span>
            Hard delete may be blocked when a record is already linked to sales, payments, orders, or other history. In that case, use the safer Back Desk correction mode instead of removing history.
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
