import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Plus, Search, Truck, Calendar, DollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/page-header";
import { BackDeskModuleTools } from "@/components/backdesk-module-tools";
import { DataTable } from "@/components/data-table";
import { StatusBadge } from "@/components/status-badge";
import { formatGMD } from "@/components/currency-display";
import { format } from "date-fns";
import type { Shipment } from "@shared/schema";

interface ShipmentWithSupplier extends Shipment {
  supplierName: string;
  itemCount: number;
}

export default function ShipmentsPage() {
  const [, setLocation] = useLocation();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const { data: shipments = [], isLoading } = useQuery<ShipmentWithSupplier[]>({
    queryKey: ["/api/shipments"],
  });

  const filteredShipments = shipments.filter((shipment) => {
    const matchesSearch =
      shipment.referenceNumber.toLowerCase().includes(search.toLowerCase()) ||
      shipment.supplierName.toLowerCase().includes(search.toLowerCase());
    const matchesStatus =
      statusFilter === "all" || shipment.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const getTotalCost = (shipment: ShipmentWithSupplier) => {
    const shipping = parseFloat(shipment.shippingCost || "0");
    const customs = parseFloat(shipment.customsCost || "0");
    const other = parseFloat(shipment.otherCosts || "0");
    return shipping + customs + other;
  };

  const columns = [
    {
      key: "referenceNumber",
      header: "Reference",
      render: (shipment: ShipmentWithSupplier) => (
        <span className="font-medium">{shipment.referenceNumber}</span>
      ),
    },
    {
      key: "supplier",
      header: "Supplier",
      render: (shipment: ShipmentWithSupplier) => shipment.supplierName,
    },
    {
      key: "status",
      header: "Status",
      render: (shipment: ShipmentWithSupplier) => (
        <StatusBadge status={shipment.status} />
      ),
    },
    {
      key: "items",
      header: "Items",
      render: (shipment: ShipmentWithSupplier) => (
        <Badge variant="outline">{shipment.itemCount} items</Badge>
      ),
    },
    {
      key: "cost",
      header: "Total Cost",
      render: (shipment: ShipmentWithSupplier) => formatGMD(getTotalCost(shipment)),
    },
    {
      key: "expectedArrival",
      header: "Expected Arrival",
      render: (shipment: ShipmentWithSupplier) =>
        shipment.expectedArrival ? (
          format(new Date(shipment.expectedArrival), "MMM d, yyyy")
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
    },
    {
      key: "createdAt",
      header: "Created",
      render: (shipment: ShipmentWithSupplier) =>
        format(new Date(shipment.createdAt), "MMM d, yyyy"),
    },
  ];

  const pendingCount = shipments.filter((s) => s.status === "pending").length;
  const inTransitCount = shipments.filter((s) => s.status === "in_transit").length;
  const delayedCount = shipments.filter((s) => s.status === "delayed").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shipments"
        description="Track imports and deliveries"
        action={{
          label: "New Shipment",
          onClick: () => setLocation("/shipments/new"),
          icon: Plus,
        }}
      />
      <BackDeskModuleTools moduleKey="suppliers" moduleLabel="Suppliers & Shipments" tables={['shipments', 'shipment_items', 'suppliers']} />


      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-yellow-100 dark:bg-yellow-900/30">
                <Calendar className="h-6 w-6 text-yellow-600 dark:text-yellow-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Pending</p>
                <p className="text-2xl font-bold">{pendingCount}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900/30">
                <Truck className="h-6 w-6 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">In Transit</p>
                <p className="text-2xl font-bold">{inTransitCount}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-red-100 dark:bg-red-900/30">
                <Truck className="h-6 w-6 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Delayed</p>
                <p className="text-2xl font-bold">{delayedCount}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search shipments..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            data-testid="input-search-shipments"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-[180px]" data-testid="select-status-filter">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="in_transit">In Transit</SelectItem>
            <SelectItem value="customs">Customs</SelectItem>
            <SelectItem value="delayed">Delayed</SelectItem>
            <SelectItem value="delivered">Delivered</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {!isLoading && filteredShipments.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Truck className="h-16 w-16 text-muted-foreground/50 mb-4" />
            <h3 className="text-lg font-medium mb-2">No shipments found</h3>
            <p className="text-sm text-muted-foreground mb-4">
              {search || statusFilter !== "all"
                ? "Try adjusting your search or filters"
                : "Create your first shipment"}
            </p>
            {!search && statusFilter === "all" && (
              <Button onClick={() => setLocation("/shipments/new")}>
                <Plus className="h-4 w-4 mr-2" />
                New Shipment
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <DataTable
          data={filteredShipments}
          columns={columns}
          isLoading={isLoading}
          onRowClick={(shipment) => setLocation(`/shipments/${shipment.id}`)}
          getRowId={(shipment) => shipment.id}
          emptyMessage="No shipments found"
        />
      )}
    </div>
  );
}
