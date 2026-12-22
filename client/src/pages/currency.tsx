import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { RefreshCw, CircleDollarSign, TrendingUp, Clock, Pencil, Check, X, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/page-header";
import { BackDeskModuleTools } from "@/components/backdesk-module-tools";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import type { CurrencyRate } from "@shared/schema";

const currencies = [
  { code: "USD", name: "US Dollar", symbol: "$" },
  { code: "EUR", name: "Euro", symbol: "€" },
  { code: "GBP", name: "British Pound", symbol: "£" },
  { code: "XOF", name: "West African CFA", symbol: "CFA" },
  { code: "NGN", name: "Nigerian Naira", symbol: "₦" },
];

export default function CurrencyPage() {
  const [amount, setAmount] = useState("100");
  const [fromCurrency, setFromCurrency] = useState("USD");
  const [editingCurrency, setEditingCurrency] = useState<string | null>(null);
  const [editRate, setEditRate] = useState("");
  const { toast } = useToast();

  const { data: rates = [], isLoading } = useQuery<CurrencyRate[]>({
    queryKey: ["/api/currency-rates"],
  });

  const refreshMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/currency-rates/refresh");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/currency-rates"] });
      toast({ title: "Exchange rates updated" });
    },
    onError: () => {
      toast({ variant: "destructive", title: "Failed to update rates" });
    },
  });

  const updateRateMutation = useMutation({
    mutationFn: async ({ currency, rate }: { currency: string; rate: string }) => {
      const res = await apiRequest("PUT", `/api/currency-rates/${currency}`, { rate });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || "Failed to update rate");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/currency-rates"] });
      setEditingCurrency(null);
      setEditRate("");
      toast({ title: "Exchange rate updated successfully" });
    },
    onError: (error: Error) => {
      toast({ variant: "destructive", title: error.message || "Failed to update rate" });
    },
  });

  const getRate = (currency: string) => {
    const rate = rates.find((r) => r.fromCurrency === currency);
    return rate ? parseFloat(rate.rate) : null;
  };

  const convertToGMD = (amount: number, currency: string) => {
    const rate = getRate(currency);
    if (!rate) return null;
    return amount * rate;
  };

  const selectedRate = getRate(fromCurrency);
  const convertedAmount = selectedRate ? parseFloat(amount) * selectedRate : null;

  const lastUpdated = rates[0]?.lastUpdated;

  const handleEditClick = (currencyCode: string, currentRate: number | null) => {
    setEditingCurrency(currencyCode);
    setEditRate(currentRate?.toString() || "");
  };

  const handleSaveRate = (currencyCode: string) => {
    if (!editRate || parseFloat(editRate) <= 0) {
      toast({ variant: "destructive", title: "Please enter a valid rate" });
      return;
    }
    updateRateMutation.mutate({ currency: currencyCode, rate: editRate });
  };

  const handleCancelEdit = () => {
    setEditingCurrency(null);
    setEditRate("");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Currency"
        description="Exchange rates and currency converter (GMD base)"
      >
        <Button
          variant="outline"
          onClick={() => refreshMutation.mutate()}
          disabled={refreshMutation.isPending}
          data-testid="button-refresh-rates"
        >
          <RefreshCw className={`h-4 w-4 mr-2 ${refreshMutation.isPending ? "animate-spin" : ""}`} />
      <BackDeskModuleTools moduleKey="currency" moduleLabel="Currency" tables={['currency_rates']} />

          Refresh Rates
        </Button>
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CircleDollarSign className="h-5 w-5" />
              Currency Converter
            </CardTitle>
            <CardDescription>Convert foreign currency to GMD</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium">Amount</label>
                <Input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="Enter amount"
                  data-testid="input-amount"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">From Currency</label>
                <Select value={fromCurrency} onValueChange={setFromCurrency}>
                  <SelectTrigger data-testid="select-currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {currencies.map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.symbol} {c.code} - {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {selectedRate && convertedAmount !== null && (
              <div className="p-6 rounded-lg bg-primary/5 border border-primary/20">
                <div className="text-center">
                  <p className="text-sm text-muted-foreground mb-1">
                    {amount} {fromCurrency} =
                  </p>
                  <p className="text-3xl font-bold text-primary" data-testid="text-converted-amount">
                    {new Intl.NumberFormat("en-GM", {
                      style: "currency",
                      currency: "GMD",
                    }).format(convertedAmount)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-2">
                    Rate: 1 {fromCurrency} = {selectedRate.toFixed(4)} GMD
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5" />
                  Current Rates
                </CardTitle>
                <CardDescription>GMD exchange rates (click edit to set manually)</CardDescription>
              </div>
              {lastUpdated && (
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Clock className="h-3 w-3" />
                  {format(new Date(lastUpdated), "MMM d, h:mm a")}
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="space-y-4">
                {currencies.map((c) => (
                  <div key={c.code} className="h-12 bg-muted rounded animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {currencies.map((currency) => {
                  const rate = getRate(currency.code);
                  const isEditing = editingCurrency === currency.code;
                  
                  return (
                    <div
                      key={currency.code}
                      className="flex items-center justify-between p-4 rounded-lg border"
                      data-testid={`rate-${currency.code}`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted font-medium">
                          {currency.symbol}
                        </div>
                        <div>
                          <p className="font-medium">{currency.code}</p>
                          <p className="text-xs text-muted-foreground">{currency.name}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {isEditing ? (
                          <>
                            <Input
                              type="number"
                              step="0.0001"
                              value={editRate}
                              onChange={(e) => setEditRate(e.target.value)}
                              className="w-24 h-8 text-right"
                              data-testid={`input-rate-${currency.code}`}
                              autoFocus
                            />
                            <span className="text-sm text-muted-foreground">GMD</span>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => handleSaveRate(currency.code)}
                              disabled={updateRateMutation.isPending}
                              data-testid={`button-save-rate-${currency.code}`}
                            >
                              <Check className="h-4 w-4 text-green-600" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={handleCancelEdit}
                              data-testid={`button-cancel-rate-${currency.code}`}
                            >
                              <X className="h-4 w-4 text-red-600" />
                            </Button>
                          </>
                        ) : (
                          <>
                            <div className="text-right mr-2">
                              {rate ? (
                                <>
                                  <p className="font-medium">{rate.toFixed(2)} GMD</p>
                                  <p className="text-xs text-muted-foreground">per 1 {currency.code}</p>
                                </>
                              ) : (
                                <p className="text-muted-foreground">No rate</p>
                              )}
                            </div>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => handleEditClick(currency.code, rate)}
                              data-testid={`button-edit-rate-${currency.code}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>About Exchange Rates</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-2">
          <p>
            Exchange rates can be set manually by clicking the edit button next to each currency.
            Use the Refresh Rates button to reset to default values.
          </p>
          <p>
            All prices in the system are stored in GMD (Gambian Dalasi) as the base currency.
            Currency conversion is provided for reference when dealing with international suppliers.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
