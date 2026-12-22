import { useQuery } from "@tanstack/react-query";
import type { CurrencyRate } from "@shared/schema";

interface CurrencyDisplayProps {
  amount: number | string;
  currency?: string;
  showConversion?: boolean;
  className?: string;
}

export function CurrencyDisplay({
  amount,
  currency = "GMD",
  showConversion = false,
  className,
}: CurrencyDisplayProps) {
  const { data: rates = [] } = useQuery<CurrencyRate[]>({
    queryKey: ["/api/currency-rates"],
    enabled: showConversion && currency !== "GMD",
  });

  const numAmount = typeof amount === "string" ? parseFloat(amount) : amount;

  const formatCurrency = (value: number, curr: string) => {
    return new Intl.NumberFormat("en-GM", {
      style: "currency",
      currency: curr === "GMD" ? "GMD" : curr,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  };

  if (!showConversion || currency === "GMD") {
    return (
      <span className={className} data-testid="currency-display">
        {formatCurrency(numAmount, "GMD")}
      </span>
    );
  }

  const rate = rates.find((r) => r.fromCurrency === currency);
  const convertedAmount = rate ? numAmount * parseFloat(rate.rate) : null;

  return (
    <span className={className} data-testid="currency-display">
      {formatCurrency(numAmount, "GMD")}
      {convertedAmount !== null && (
        <span className="text-muted-foreground text-sm ml-1">
          ({formatCurrency(convertedAmount, currency)})
        </span>
      )}
    </span>
  );
}

export function formatGMD(amount: number | string): string {
  const numAmount = typeof amount === "string" ? parseFloat(amount) : amount;
  return new Intl.NumberFormat("en-GM", {
    style: "currency",
    currency: "GMD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numAmount);
}
