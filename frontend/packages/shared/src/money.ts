const idrFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

export function formatIDR(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return 'Rp 0';
  }
  return `Rp ${idrFormatter.format(Math.round(amount))}`;
}

export function formatNumberID(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '0';
  }
  return idrFormatter.format(value);
}

/** Parses a free-form Rupiah input such as "75.000" or "Rp 75.000" into 75000. */
export function parseAmountInput(input: string): number {
  const digits = input.replace(/[^\d]/g, '');
  if (!digits) return 0;
  return Number.parseInt(digits, 10);
}

/** Mirrors the backend prepaid rule: round(rate_per_hour × billing_minutes / 60). */
export function prepaidAmount(ratePerHour: number, billingMinutes: number): number {
  if (!Number.isFinite(ratePerHour) || !Number.isFinite(billingMinutes)) return 0;
  if (ratePerHour <= 0 || billingMinutes <= 0) return 0;
  return Math.max(0, Math.round((ratePerHour * billingMinutes) / 60));
}

/** Mirrors the backend legacy prorata default: round(rate_per_hour × elapsed_minutes / 60), minimum 1 minute. */
export function estimateSessionAmount(ratePerHour: number, elapsedMinutes: number): number {
  if (!Number.isFinite(ratePerHour) || ratePerHour <= 0) return 0;
  const minutes = Math.max(1, Math.floor(Number.isFinite(elapsedMinutes) ? elapsedMinutes : 1));
  return Math.max(0, Math.round((ratePerHour * minutes) / 60));
}

export function computeChange(amount: number, cashReceived: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(cashReceived)) return 0;
  return Math.max(0, Math.round(cashReceived - amount));
}

export function isCashSufficient(amount: number, cashReceived: number): boolean {
  return Number.isFinite(cashReceived) && cashReceived >= amount;
}
