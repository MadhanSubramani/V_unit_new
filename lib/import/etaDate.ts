/**
 * Date-only helpers for ETA values. ETAs are compared by calendar day in the
 * user's local time — never by time of day — whatever format they were stored in.
 */

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function key(y: number, m: number, d: number) {
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function localKey(date: Date) {
  if (Number.isNaN(date.getTime())) return null;
  return key(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** Today's local calendar date as YYYY-MM-DD. */
export function todayDateKey() {
  return localKey(new Date())!;
}

/**
 * Convert an ETA (YYYY-MM-DD, ISO date-time, DD-MM-YYYY, DD/MM/YYYY,
 * DD.MM.YYYY, "13 Dec 2026", Date or Firestore Timestamp) to YYYY-MM-DD.
 * Returns null when empty or unreadable.
 */
export function toEtaDateKey(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return localKey(value);
  if (
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
  ) {
    return localKey((value as { toDate: () => Date }).toDate());
  }
  const text = String(value).trim();
  if (!text) return null;

  // Plain date: keep the calendar day as written (no timezone shift).
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return key(+m[1], +m[2], +m[3]);

  // Date-time: convert to the local calendar day (e.g. 18:30Z → next day in IST).
  if (/^\d{4}-\d{1,2}-\d{1,2}[T ]\d/.test(text)) {
    const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(text);
    if (hasZone) return localKey(new Date(text));
    m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)!;
    return key(+m[1], +m[2], +m[3]);
  }

  // Day-first: 13-12-2026, 13/12/2026, 13.12.2026
  m = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return key(+m[3], +m[2], +m[1]);

  // 13 Dec 2026 / 13-Dec-2026
  m = text.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s-,]+(\d{4})/);
  if (m && MONTHS[m[2].toLowerCase()]) return key(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);

  return localKey(new Date(text));
}
