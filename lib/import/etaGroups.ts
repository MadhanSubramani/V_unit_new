import { FreightForward } from "@/types/freightForward";

export type EtaGroup = "past" | "next7" | "later" | "none" | "done";

export const ETA_GROUP_LABELS: Record<EtaGroup, string> = {
  past: "Past ETA",
  next7: "Arriving in the next 7 days",
  later: "Later",
  none: "No ETA yet",
  done: "Completed",
};

const DAY_MS = 86_400_000;

function etaDate(eta?: string | null) {
  const match = eta?.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? new Date(+match[1], +match[2] - 1, +match[3]) : null;
}

/** Whole days from today to the ETA (negative = already past), or null. */
export function daysUntilEta(eta?: string | null, now = new Date()) {
  const date = etaDate(eta);
  if (!date) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((date.getTime() - today.getTime()) / DAY_MS);
}

/** Today as YYYY-MM-DD, on the clock of this computer. */
export function localDay(now = new Date()) {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 2026-12-28 → 28 Dec 2026; anything that is not a date is shown as typed. */
export function formatDay(value?: string | null) {
  const date = etaDate(value);
  if (!date) return value?.trim() || "—";
  return `${String(date.getDate()).padStart(2, "0")} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** "In 3 days", "Today", "3 days late" ("3 days ago" once `settled`). */
export function describeEta(eta?: string | null, settled = false) {
  const days = daysUntilEta(eta);
  if (days === null) return "";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days > 0) return `In ${days} days`;
  const unit = days === -1 ? "day" : "days";
  return `${-days} ${unit} ${settled ? "ago" : "late"}`;
}

export function getEtaGroup(item: FreightForward, done: boolean): EtaGroup {
  if (done) return "done";
  const days = daysUntilEta(item.eta);
  if (days === null) return "none";
  if (days < 0) return "past";
  return days <= 7 ? "next7" : "later";
}

/**
 * Keeps the ETA order inside each group and puts finished jobs (and jobs
 * without an ETA) after the ones that still need work.
 */
export function orderByEtaGroup<T extends FreightForward>(
  sorted: T[],
  dir: "asc" | "desc",
  isDone: (item: T) => boolean
): { item: T; group: EtaGroup }[] {
  const order: EtaGroup[] =
    dir === "asc"
      ? ["past", "next7", "later", "none", "done"]
      : ["later", "next7", "past", "none", "done"];
  const buckets = new Map<EtaGroup, { item: T; group: EtaGroup }[]>(
    order.map((group) => [group, []])
  );
  sorted.forEach((item) => {
    const group = getEtaGroup(item, isDone(item));
    buckets.get(group)!.push({ item, group });
  });
  return order.flatMap((group) => buckets.get(group)!);
}
