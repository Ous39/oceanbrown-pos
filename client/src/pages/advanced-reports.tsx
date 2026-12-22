import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Loader2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type Summary = {
  revenue: string;
  collected: string;
  expenses: string;
  net: number;
  sales_count: number;
  orders_count: number;
  settlements_count: number;
  from?: string;
  to?: string;
};

const money = (value: unknown) => `D ${Number(value || 0).toFixed(2)}`;

export default function AdvancedReportsPage() {
  const [from, setFrom] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const { data, isLoading } = useQuery<Summary>({ queryKey: [`/api/reports/advanced-summary?from=${from}&to=${to}`] });

  const cards = [
    ["Revenue", Number(data?.revenue || 0)],
    ["Collected", Number(data?.collected || 0)],
    ["Expenses", Number(data?.expenses || 0)],
    ["Net", Number(data?.net || 0)],
  ] as const;

  return (
    <div className="space-y-6">
      <PageHeader title="Advanced Reports" description="Client and branch-aware KPIs for revenue, payments, expenses and settlement health." />
      <Card>
        <CardContent className="flex flex-wrap gap-3 p-4">
          <Input className="w-48" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          <Input className="w-48" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          {isLoading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Refreshing report...</div>}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-4">
        {cards.map(([label, value]) => (
          <Card key={label}>
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="text-2xl font-bold">{money(value)}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><BarChart3 className="h-5 w-5" /> Operational Counts</CardTitle>
          <CardDescription>Totals for the selected period and active branch scope.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border p-4">Sales: <b>{data?.sales_count || 0}</b></div>
          <div className="rounded-lg border p-4">Orders: <b>{data?.orders_count || 0}</b></div>
          <div className="rounded-lg border p-4">Settlements: <b>{data?.settlements_count || 0}</b></div>
        </CardContent>
      </Card>
    </div>
  );
}
