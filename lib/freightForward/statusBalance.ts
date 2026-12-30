import { FreightForward, FreightForwardStatus } from "@/types/freightForward";
import { getCurrentFreightStatus, isWorkflowCompleted } from "@/lib/freightForward/workflowStatus";

export type BalanceCardFilter =
  | "inProcess"
  | "next7Days"
  | "momentum"
  | "split_manifest"
  | "completed";

function formatLocalDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getNext7DayEtaRange() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = new Date(today);
  end.setDate(end.getDate() + 7);
  return {
    from: formatLocalDate(today),
    to: formatLocalDate(end),
  };
}

/** True when ETA (YYYY-MM-DD) falls from today through the next 7 days (local time). */
export function isEtaInNext7Days(eta?: string | null) {
  if (!eta?.trim()) return false;
  const etaDate = eta.trim().slice(0, 10);
  const { from, to } = getNext7DayEtaRange();
  return etaDate >= from && etaDate <= to;
}

export function hasStatusInTimeline(
  item: FreightForward,
  status: FreightForwardStatus
) {
  return (item.statusTimeline ?? []).some((entry) => entry.status === status);
}

/** Records that have not yet been updated to this workflow status. */
export function isStatusPending(
  item: FreightForward,
  status: FreightForwardStatus
) {
  return !hasStatusInTimeline(item, status);
}

export function matchesBalanceCard(
  item: FreightForward,
  activeCard: BalanceCardFilter
) {
  switch (activeCard) {
    case "inProcess":
      return getCurrentFreightStatus(item) === "in_process";
    case "momentum":
      return isStatusPending(item, "momentum");
    case "split_manifest":
      return isStatusPending(item, "split_manifest");
    case "completed":
      return isWorkflowCompleted(item.statusTimeline);
    case "next7Days":
      return isEtaInNext7Days(item.eta) && !isWorkflowCompleted(item.statusTimeline);
    default:
      return true;
  }
}

/** Card counts: workflow steps count pending records; Completed counts updated records. */
export function computeBalanceCounts(records: FreightForward[]) {
  const completed = records.filter((item) => matchesBalanceCard(item, "completed")).length;
  // Active jobs that are not completed (deleted records must be excluded by caller).
  const incomplete = records.length - completed;

  return {
    inProcess: records.filter((item) => matchesBalanceCard(item, "inProcess")).length,
    next7Days: records.filter((item) => matchesBalanceCard(item, "next7Days")).length,
    momentum: records.filter((item) => matchesBalanceCard(item, "momentum")).length,
    split_manifest: records.filter((item) =>
      matchesBalanceCard(item, "split_manifest")
    ).length,
    completed,
    incomplete,
  };
}

export function usesBalanceCardFilter(
  activeCard?: BalanceCardFilter | null
): activeCard is BalanceCardFilter {
  if (!activeCard) return false;
  return activeCard !== "inProcess";
}
