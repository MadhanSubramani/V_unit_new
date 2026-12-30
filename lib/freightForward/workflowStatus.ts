import {
  FREIGHT_FORWARD_STATUSES,
  FreightForward,
  FreightForwardStatus,
  StatusTimeline,
} from "@/types/freightForward";

/**
 * Steps shown for a job. Billing, Receivable and Payable are no longer used;
 * older jobs still have them in their timeline.
 */
export const WORKFLOW_STEPS: {
  key: FreightForwardStatus;
  label: string;
}[] = [
  { key: "in_process", label: "In Process" },
  { key: "momentum", label: "Movement" },
  { key: "split_manifest", label: "Split Manifest" },
  { key: "completed", label: "Completed" },
];

export function getVisitedStatuses(timeline?: StatusTimeline[]) {
  return new Set(
    (timeline ?? []).map((entry) => entry.status as FreightForwardStatus)
  );
}

export function statusLabel(status: FreightForwardStatus) {
  return (
    WORKFLOW_STEPS.find((step) => step.key === status)?.label ??
    FREIGHT_FORWARD_STATUSES.find((item) => item.value === status)?.label ??
    status
  );
}

/**
 * A job is completed once Movement and Split Manifest are done (In Process is
 * done when the job is created). Nobody sets it by hand; the "completed" entry
 * of older jobs still counts.
 */
export function isWorkflowCompleted(timeline?: StatusTimeline[]) {
  const visited = getVisitedStatuses(timeline);
  return visited.has("completed") || (visited.has("momentum") && visited.has("split_manifest"));
}

/** Entry that completed the job: the later of Movement and Split Manifest. */
export function getCompletionEntry(timeline?: StatusTimeline[]) {
  if (!isWorkflowCompleted(timeline)) return undefined;
  const last = (statuses: string[]) =>
    (timeline ?? []).filter((entry) => statuses.includes(entry.status)).at(-1);
  return last(["completed"]) ?? last(["momentum", "split_manifest"]);
}

/** Status of a job, whatever older or no longer used status is stored on it. */
export function getCurrentFreightStatus(
  item: Pick<FreightForward, "status" | "statusTimeline">
): FreightForwardStatus {
  if (isWorkflowCompleted(item.statusTimeline)) return "completed";
  if (WORKFLOW_STEPS.some((step) => step.key === item.status)) return item.status;
  const visited = getVisitedStatuses(item.statusTimeline);
  return WORKFLOW_STEPS.filter((step) => visited.has(step.key)).at(-1)?.key ?? "in_process";
}

/** Admins and operations users update the steps; Completed follows by itself. */
function getRoleCandidates(role: string): FreightForwardStatus[] {
  return role === "admin" || role === "user" ? ["momentum", "split_manifest"] : [];
}

export type StatusDropdownOption = {
  value: FreightForwardStatus;
  label: string;
  disabled: boolean;
};

export function getStatusDropdownOptions(
  role: string,
  timeline?: StatusTimeline[]
): StatusDropdownOption[] {
  const visited = getVisitedStatuses(timeline);

  return getRoleCandidates(role).map((status) => ({
    value: status,
    label: statusLabel(status),
    disabled: visited.has(status),
  }));
}

export function getNextAllowedStatus(
  currentStatus: FreightForwardStatus,
  timeline?: StatusTimeline[]
): FreightForwardStatus | null {
  const visited = getVisitedStatuses(timeline);
  const currentIndex = WORKFLOW_STEPS.findIndex((step) => step.key === currentStatus);
  if (currentIndex < 0) return null;

  for (let index = currentIndex + 1; index < WORKFLOW_STEPS.length; index++) {
    const candidate = WORKFLOW_STEPS[index].key;
    if (candidate !== "completed" && !visited.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

/** List/table badge: In Process until a step is done; then the next open step. */
export function getFreightListStatusLabel(timeline?: StatusTimeline[]) {
  if (isWorkflowCompleted(timeline)) return "Completed";
  const visited = getVisitedStatuses(timeline);
  if (!visited.has("momentum") && !visited.has("split_manifest")) return "In Process";
  return statusLabel(visited.has("momentum") ? "split_manifest" : "momentum");
}
