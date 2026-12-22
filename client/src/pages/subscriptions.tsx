import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CalendarClock, CreditCard, Loader2, Search } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type Client = {
  id: number;
  business_name: string;
  plan_name?: string | null;
  subscription_status?: string | null;
  subscription_expires_at?: string | null;
  user_count: number;
  branch_count: number;
};

type Plan = {
  id: number;
  name: string;
  max_branches: number;
  max_users: number;
  max_admins: number;
  monthly_price?: string;
};

export default function SubscriptionsPage() {
  const { toast } = useToast();
  const [clientBusinessId, setClientBusinessId] = useState("");
  const [planId, setPlanId] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("paid");
  const [search, setSearch] = useState("");

  const { data: clients = [], isLoading: loadingClients } = useQuery<Client[]>({ queryKey: ["/api/client-businesses"] });
  const { data: plans = [] } = useQuery<Plan[]>({ queryKey: ["/api/subscription-plans"] });

  const filteredClients = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return clients;
    return clients.filter((client) =>
      [client.business_name, client.plan_name, client.subscription_status]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(keyword)),
    );
  }, [clients, search]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/client-businesses/${clientBusinessId}/subscription`, {
        planId: Number(planId),
        expiresAt: expiresAt || null,
        paymentStatus,
        status: "active",
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/client-businesses"] });
      toast({ title: "Subscription saved", description: "The client license was updated successfully." });
    },
    onError: (error: Error) => toast({ title: "Failed to save subscription", description: error.message, variant: "destructive" }),
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Subscriptions & License Control" description="Control client plan, expiry, allowed users, branches and modules from one clean screen." />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><CreditCard className="h-5 w-5" /> Assign Subscription</CardTitle>
          <CardDescription>Select a client business, choose a plan, and save the active license.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-4">
          <Select value={clientBusinessId} onValueChange={setClientBusinessId}>
            <SelectTrigger><SelectValue placeholder="Select client" /></SelectTrigger>
            <SelectContent>{clients.map((client) => <SelectItem key={client.id} value={String(client.id)}>{client.business_name}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={planId} onValueChange={setPlanId}>
            <SelectTrigger><SelectValue placeholder="Select plan" /></SelectTrigger>
            <SelectContent>
              {plans.map((plan) => (
                <SelectItem key={plan.id} value={String(plan.id)}>
                  {plan.name} — {plan.max_users} users / {plan.max_branches} branches
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input type="date" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} />
          <Select value={paymentStatus} onValueChange={setPaymentStatus}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="paid">Paid</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="overdue">Overdue</SelectItem>
            </SelectContent>
          </Select>
          <Button className="md:col-span-4" disabled={!clientBusinessId || !planId || saveMutation.isPending} onClick={() => saveMutation.mutate()}>
            {saveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save subscription
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5" /> Client License Status</CardTitle>
            <CardDescription>Review plan, limits and expiry for every business account.</CardDescription>
          </div>
          <div className="relative w-full lg:w-80">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search client or plan..." value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
        </CardHeader>
        <CardContent>
          {loadingClients ? (
            <div className="rounded-lg border p-6 text-sm text-muted-foreground">Loading subscriptions...</div>
          ) : filteredClients.length === 0 ? (
            <div className="rounded-lg border p-6 text-sm text-muted-foreground">No client subscription records found.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Client</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead>Users</TableHead>
                  <TableHead>Branches</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Expires</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredClients.map((client) => (
                  <TableRow key={client.id}>
                    <TableCell className="font-medium">{client.business_name}</TableCell>
                    <TableCell>{client.plan_name || "—"}</TableCell>
                    <TableCell>{client.user_count}</TableCell>
                    <TableCell>{client.branch_count}</TableCell>
                    <TableCell><Badge variant={client.subscription_status === "active" ? "default" : "secondary"}>{client.subscription_status || "No license"}</Badge></TableCell>
                    <TableCell>{client.subscription_expires_at ? new Date(client.subscription_expires_at).toLocaleDateString() : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
