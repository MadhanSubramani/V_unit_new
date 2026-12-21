/**
 * Mobile numbers are stored in international format (+919876543210).
 * Accepts "98765 43210", "098765-43210", "91 9876543210" (India by default)
 * or any "+<country><number>". Returns null when it is not a valid number.
 * KEEP IN SYNC with lib/mobile.ts (web app).
 */
export function normalizeMobile(input: string | null | undefined): string | null {
  const raw = String(input ?? "").trim();
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, "");
  if (raw.startsWith("+")) return /^\d{8,15}$/.test(digits) ? `+${digits}` : null;
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(1)}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  return null;
}

/** "+919876543210" → "+91 98765 43210" for display. */
export function formatMobile(mobile: string | null | undefined): string {
  const value = String(mobile ?? "");
  const match = /^\+91(\d{5})(\d{5})$/.exec(value);
  return match ? `+91 ${match[1]} ${match[2]}` : value;
}
