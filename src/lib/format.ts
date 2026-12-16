/**
 * Format an INR amount with Indian digit grouping.
 * Missing/invalid values render as "—" (never ₹0, which looks like a free
 * product), negatives are clamped to ₹0, and paise are shown with exactly
 * two fraction digits when present.
 */
export function formatINR(value: number | string | null | undefined): string {
  if (value == null || (typeof value === "string" && value.trim() === "")) return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  const clamped = Math.max(0, n);
  const fractionDigits = Number.isInteger(clamped) ? 0 : 2;
  return (
    "₹" +
    clamped.toLocaleString("en-IN", {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: 2,
    })
  );
}

/** Format a timestamp consistently in IST (shop timezone) regardless of viewer locale. */
export function formatDateTimeIST(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
}

export function formatDateIST(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
}
