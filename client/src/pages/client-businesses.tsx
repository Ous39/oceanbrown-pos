import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Building2, Database, Plus, RefreshCcw, Search, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type ClientBusiness = {
  id: number;
  business_name: string;
  business_code: string;
  owner_name?: string;
  owner_phone?: string;
  owner_email?: string;
  status: string;
  isolation_mode?: string;
  database_provisioned?: boolean;
  branch_count: number;
  user_count: number;
  admin_count: number;
  total_revenue: string;
  plan_name?: string;
  subscription_status?: string;
};

function isolationBadge(client: ClientBusiness) {
  if (client.isolation_mode === "database_per_business" || client.database_provisioned) {
    return <Badge className="gap-1"><Database className="h-3 w-3" /> Own DB</Badge>;
  }
  return <Badge variant="outline" className="gap-1"><Database className="h-3 w-3" /> Shared DB</Badge>;
}

export default function ClientBusinessesPage() {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({ businessName: "", businessCode: "", ownerName: "", ownerPhone: "", ownerEmail: "", address: "" });
  const { data: clients = [], isLoading } = useQuery<ClientBusiness[]>({ queryKey: ["/api/client-businesses"] });

  const createMutation = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/client-businesses", form)).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/client-businesses"] });
      setForm({ businessName: "", businessCode: "", ownerName: "", ownerPhone: "", ownerEmail: "", address: "" });
      toast({ title: "Client business created" });
    },
    onError: (error: Error) => toast({ title: "Failed to create client", description: error.message, variant: "destructive" }),
  });

  const provisionMutation = useMutation({
    mutationFn: async (clientId: number) => (await apiRequest("POST", `/api/client-businesses/${clientId}/database/provision`, {})).json(),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/client-businesses"] });
      toast({ title: "Tenant database ready", description: data?.message || "The client now has database-per-business isolation." });
    },
    onError: (error: Error) => toast({ title: "Database provisioning failed", description: error.message, variant: "destructive" }),
  });

  const filtered = clients.filter((c) =>
    [c.business_name, c.business_code, c.owner_name, c.owner_phone, c.owner_email]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(search.toLowerCase())),
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Client Businesses" description="Create and control each rented business account from one owner area." />

      <div className="grid gap-4 md:grid-cols-5">
        <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Clients</p><p className="text-2xl font-bold">{clients.length}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Own DB clients</p><p className="text-2xl font-bold">{clients.filter((c) => c.isolation_mode === "database_per_business" || c.database_provisioned).length}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Branches</p><p className="text-2xl font-bold">{clients.reduce((a,b)=>a+Number(b.branch_count||0),0)}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Users</p><p className="text-2xl font-bold">{clients.reduce((a,b)=>a+Number(b.user_count||0),0)}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Admins</p><p className="text-2xl font-bold">{clients.reduce((a,b)=>a+Number(b.admin_count||0),0)}</p></CardContent></Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Plus className="h-5 w-5" /> Add Client Business</CardTitle>
          <CardDescription>Create a separated business profile first. Then use “Provision own database” for stronger tenant isolation.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          <Input placeholder="Business name" value={form.businessName} onChange={(e)=>setForm({...form,businessName:e.target.value})}/>
          <Input placeholder="Business code" value={form.businessCode} onChange={(e)=>setForm({...form,businessCode:e.target.value})}/>
          <Input placeholder="Owner name" value={form.ownerName} onChange={(e)=>setForm({...form,ownerName:e.target.value})}/>
          <Input placeholder="Owner phone" value={form.ownerPhone} onChange={(e)=>setForm({...form,ownerPhone:e.target.value})}/>
          <Input placeholder="Owner email" value={form.ownerEmail} onChange={(e)=>setForm({...form,ownerEmail:e.target.value})}/>
          <Input placeholder="Address" value={form.address} onChange={(e)=>setForm({...form,address:e.target.value})}/>
          <Button className="md:col-span-3" onClick={()=>createMutation.mutate()} disabled={createMutation.isPending}>Create client business</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2"><Building2 className="h-5 w-5" /> Client List</CardTitle>
            <CardDescription>Performance, license, and database isolation status for all clients.</CardDescription>
          </div>
          <div className="flex gap-2">
            <Input className="w-64" placeholder="Search clients..." value={search} onChange={(e)=>setSearch(e.target.value)}/>
            <Button variant="outline" onClick={()=>queryClient.invalidateQueries({queryKey:["/api/client-businesses"]})}><RefreshCcw className="h-4 w-4"/></Button>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Loading clients...</p>
          ) : filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center"><Search className="mx-auto h-8 w-8 text-muted-foreground"/><p className="mt-2 font-medium">No client businesses found</p></div>
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Business</TableHead><TableHead>Owner</TableHead><TableHead>Plan</TableHead><TableHead>Database</TableHead><TableHead>Branches</TableHead><TableHead>Users</TableHead><TableHead>Revenue</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
              <TableBody>
                {filtered.map((c)=>(
                  <TableRow key={c.id}>
                    <TableCell><div className="font-medium">{c.business_name}</div><div className="text-xs text-muted-foreground">{c.business_code}</div></TableCell>
                    <TableCell><div>{c.owner_name||"—"}</div><div className="text-xs text-muted-foreground">{c.owner_phone||c.owner_email||"No contact"}</div></TableCell>
                    <TableCell>{c.plan_name||"No plan"}</TableCell>
                    <TableCell>{isolationBadge(c)}</TableCell>
                    <TableCell>{c.branch_count}</TableCell>
                    <TableCell>{c.user_count} <span className="text-xs text-muted-foreground">({c.admin_count} admin)</span></TableCell>
                    <TableCell>D {Number(c.total_revenue||0).toFixed(2)}</TableCell>
                    <TableCell><Badge variant={c.status==="active"?"default":"secondary"}><ShieldCheck className="mr-1 h-3 w-3"/>{c.status}</Badge></TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant={c.isolation_mode === "database_per_business" || c.database_provisioned ? "outline" : "default"}
                        disabled={provisionMutation.isPending || c.isolation_mode === "database_per_business" || c.database_provisioned}
                        onClick={() => provisionMutation.mutate(c.id)}
                      >
                        {c.isolation_mode === "database_per_business" || c.database_provisioned ? "Own DB ready" : "Provision own DB"}
                      </Button>
                    </TableCell>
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
