import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History, Search } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Audit = {
  id: number;
  action: string;
  entity_type: string;
  entity_id?: number;
  created_at: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  business_name?: string;
  shop_name?: string;
  ip_address?: string;
};

export default function AuditTrailPage() {
  const [search, setSearch] = useState("");
  const { data = [], isLoading } = useQuery<Audit[]>({ queryKey: ["/api/audit-trail"] });

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return data;
    return data.filter((item) =>
      [item.action, item.entity_type, item.email, item.first_name, item.last_name, item.business_name, item.shop_name, item.ip_address]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(keyword)),
    );
  }, [data, search]);

  return (
    <div className="space-y-6">
      <PageHeader title="Audit Trail" description="See who changed what, when, branch, client and device information." />
      <Card>
        <CardHeader className="gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2"><History className="h-5 w-5" /> Recent System Actions</CardTitle>
            <CardDescription>Latest protected actions across clients and branches.</CardDescription>
          </div>
          <div className="relative w-full lg:w-80">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search audit trail..." value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="rounded-lg border p-6 text-sm text-muted-foreground">Loading audit trail...</div>
          ) : filtered.length === 0 ? (
            <div className="rounded-lg border p-6 text-sm text-muted-foreground">No audit records found.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Branch</TableHead>
                  <TableHead>IP</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>{new Date(item.created_at).toLocaleString()}</TableCell>
                    <TableCell>{item.first_name ? `${item.first_name} ${item.last_name || ""}` : item.email || "System"}</TableCell>
                    <TableCell>{item.action}</TableCell>
                    <TableCell>{item.entity_type}{item.entity_id ? ` #${item.entity_id}` : ""}</TableCell>
                    <TableCell>{item.business_name || "—"}</TableCell>
                    <TableCell>{item.shop_name || "—"}</TableCell>
                    <TableCell>{item.ip_address || "—"}</TableCell>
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
