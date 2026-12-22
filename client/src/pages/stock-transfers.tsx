import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Loader2, Search } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type Shop = { id: number; name: string; isActive?: boolean };
type Product = { id: number; name: string; sku: string };
type Transfer = {
  id: number;
  transfer_number: string;
  from_shop_name: string;
  to_shop_name: string;
  product_name: string;
  quantity: string;
  status: string;
  notes?: string | null;
};

const statusVariant = (status: string) => {
  if (status === "received") return "default";
  if (status === "cancelled") return "destructive";
  return "secondary";
};

export default function StockTransfersPage() {
  const { toast } = useToast();
  const [form, setForm] = useState({ fromShopId: "", toShopId: "", productId: "", quantity: "", notes: "" });
  const [search, setSearch] = useState("");

  const { data: shops = [] } = useQuery<Shop[]>({ queryKey: ["/api/shops"] });
  const { data: products = [] } = useQuery<Product[]>({ queryKey: ["/api/products"] });
  const { data: transfers = [], isLoading } = useQuery<Transfer[]>({ queryKey: ["/api/stock-transfers"] });

  const activeShops = shops.filter((shop) => shop.isActive !== false);
  const filteredTransfers = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return transfers;
    return transfers.filter((transfer) =>
      [transfer.transfer_number, transfer.from_shop_name, transfer.to_shop_name, transfer.product_name, transfer.status]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(keyword)),
    );
  }, [transfers, search]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/stock-transfers", form);
      return response.json();
    },
    onSuccess: () => {
      setForm({ fromShopId: "", toShopId: "", productId: "", quantity: "", notes: "" });
      queryClient.invalidateQueries({ queryKey: ["/api/stock-transfers"] });
      toast({ title: "Transfer requested", description: "The stock transfer request was saved." });
    },
    onError: (error: Error) => toast({ title: "Failed to request transfer", description: error.message, variant: "destructive" }),
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: number; status: string }) => {
      const response = await apiRequest("PATCH", `/api/stock-transfers/${id}/status`, { status });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stock-transfers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/inventory"] });
      toast({ title: "Transfer updated" });
    },
    onError: (error: Error) => toast({ title: "Failed to update transfer", description: error.message, variant: "destructive" }),
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Branch Stock Transfers" description="Move stock safely between warehouse/shop branches with approval, dispatch and receipt tracking." />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ArrowLeftRight className="h-5 w-5" /> Request Transfer</CardTitle>
          <CardDescription>Use this instead of manually editing stock when goods move between branches.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-5">
          <Select value={form.fromShopId} onValueChange={(value) => setForm({ ...form, fromShopId: value })}>
            <SelectTrigger><SelectValue placeholder="From branch" /></SelectTrigger>
            <SelectContent>{activeShops.map((shop) => <SelectItem key={shop.id} value={String(shop.id)}>{shop.name}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={form.toShopId} onValueChange={(value) => setForm({ ...form, toShopId: value })}>
            <SelectTrigger><SelectValue placeholder="To branch" /></SelectTrigger>
            <SelectContent>{activeShops.map((shop) => <SelectItem key={shop.id} value={String(shop.id)}>{shop.name}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={form.productId} onValueChange={(value) => setForm({ ...form, productId: value })}>
            <SelectTrigger><SelectValue placeholder="Product" /></SelectTrigger>
            <SelectContent>{products.map((product) => <SelectItem key={product.id} value={String(product.id)}>{product.name} ({product.sku})</SelectItem>)}</SelectContent>
          </Select>
          <Input placeholder="Quantity" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} />
          <Button onClick={() => createMutation.mutate()} disabled={createMutation.isPending || !form.fromShopId || !form.toShopId || !form.productId || !form.quantity}>
            {createMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Request
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle>Transfer History</CardTitle>
            <CardDescription>Receiving a transfer will deduct stock from the source branch and add it to the destination branch.</CardDescription>
          </div>
          <div className="relative w-full lg:w-80">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search transfers..." value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="rounded-lg border p-6 text-sm text-muted-foreground">Loading transfers...</div>
          ) : filteredTransfers.length === 0 ? (
            <div className="rounded-lg border p-6 text-sm text-muted-foreground">No stock transfers found.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>No.</TableHead>
                  <TableHead>From</TableHead>
                  <TableHead>To</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Qty</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredTransfers.map((transfer) => (
                  <TableRow key={transfer.id}>
                    <TableCell className="font-medium">{transfer.transfer_number}</TableCell>
                    <TableCell>{transfer.from_shop_name}</TableCell>
                    <TableCell>{transfer.to_shop_name}</TableCell>
                    <TableCell>{transfer.product_name}</TableCell>
                    <TableCell>{transfer.quantity}</TableCell>
                    <TableCell><Badge variant={statusVariant(transfer.status) as any}>{transfer.status}</Badge></TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        {["approved", "dispatched", "received", "cancelled"].map((status) => (
                          <Button key={status} size="sm" variant="outline" disabled={statusMutation.isPending || transfer.status === "received" || transfer.status === "cancelled"} onClick={() => statusMutation.mutate({ id: transfer.id, status })}>
                            {status}
                          </Button>
                        ))}
                      </div>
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
