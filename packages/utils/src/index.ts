export function assertNever(value: never, message = "Unexpected value"): never {
  throw new Error(`${message}: ${String(value)}`);
}

export function formatDate(value: string | Date, timeZone = "UTC"): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(date);
}

export function formatDateTime(value: string | Date, timeZone = "UTC"): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }).format(date);
  }
}

export function formatTime(value: string | Date, timeZone = "UTC"): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }).format(date);
  }
}

export const FX_RATES_FROM_USD: Record<string, number> = {
  USD: 1,
  NGN: 1550,
  GBP: 0.79,
  EUR: 0.92,
  CAD: 1.38,
  KES: 129,
  GHS: 15.2,
  ZAR: 18.1,
};

export function convertCentsBetweenCurrencies(
  amountCents: number,
  fromCurrency = "USD",
  toCurrency = "USD",
): number {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) return Math.round(amountCents);
  const fromRate = FX_RATES_FROM_USD[from] ?? 1;
  const toRate = FX_RATES_FROM_USD[to] ?? 1;
  const usdCents = amountCents / fromRate;
  return Math.round(usdCents * toRate);
}

export function formatCurrencyFromCents(
  amountCents: number,
  currency = "USD",
  options?: { minimumFractionDigits?: number; maximumFractionDigits?: number },
): string {
  const safeCurrency = (currency || "USD").toUpperCase();
  const amount = amountCents / 100;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: safeCurrency,
      minimumFractionDigits: options?.minimumFractionDigits ?? (amount % 1 === 0 ? 0 : 2),
      maximumFractionDigits: options?.maximumFractionDigits ?? 2,
    }).format(amount);
  } catch {
    return `$${amount.toFixed(2)}`;
  }
}

export function formatDualCurrencyFromUsdCents(
  usdCents: number,
  displayCurrency = "USD",
): { primary: string; localApprox: string | null } {
  const primary = formatCurrencyFromCents(usdCents, "USD");
  const target = (displayCurrency || "USD").toUpperCase();
  if (target === "USD" || usdCents === 0) {
    return { primary, localApprox: null };
  }
  const localCents = convertCentsBetweenCurrencies(usdCents, "USD", target);
  return {
    primary,
    localApprox: `≈ ${formatCurrencyFromCents(localCents, target, {
      minimumFractionDigits: target === "NGN" || target === "KES" ? 0 : 2,
    })}`,
  };
}
