"use client";

import { useMemo, useState } from "react";
import {
  canUpdateToStatus,
  getMissingPrerequisites,
  getNextAllowedStatus,
  getStatusDropdownOptions,
  getVisitedStatuses,
  statusLabel,
  timelineStepLabel,
  WORKFLOW_STEPS,
} from "@/lib/freightForward/workflowStatus";

import {
  FreightForward,
  FreightForwardStatus,
  ImportMovementStatus,
  StatusTimeline,
} from "@/types/freightForward";
import { getImportMovementStatus } from "@/lib/import/linerWorkflow";
import { Check } from "lucide-react";
import { BusyLabel } from "@/components/shared/Loader";

const WORKFLOW = WORKFLOW_STEPS.map((step) => ({
  ...step,
  role:
    step.key === "billing" ||
    step.key === "receivable" ||
    step.key === "payable" ||
    step.key === "completed"
      ? ("accountant" as const)
      : ("operations" as const),
}));

type Props = {
  selected: FreightForward;
  currentUserRole: string;
  /** View-only access: show the workflow without any update controls. */
  readOnly?: boolean;
  compact?: boolean;
  onComplete: (nextStatus: FreightForwardStatus) => Promise<void>;
  onMovementStatusChange?: (
    status: ImportMovementStatus
  ) => Promise<void>;
};

function getStepState(
  stepKey: FreightForwardStatus,
  currentStatus: FreightForwardStatus,
  timeline?: StatusTimeline[]
) {
  const visited = getVisitedStatuses(timeline);

  const current = currentStatus === stepKey;
  const completed = visited.has(stepKey) && !current;

  return { current, completed, history: timeline?.find((x) => x.status === stepKey) };
}

function formatTimelineDate(value: unknown) {
  if (!value) return "";
  if (
    typeof value === "object" &&
    value !== null &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate().toLocaleString();
  }
  if (value instanceof Date) return value.toLocaleString();
  return String(value);
}

export default function WorkflowTimeline({
  selected,
  currentUserRole,
  readOnly = false,
  compact = false,
  onComplete,
  onMovementStatusChange,
}: Props) {
  const dropdownOptions = useMemo(
    () =>
      getStatusDropdownOptions(currentUserRole, selected.statusTimeline).map(
        (option) =>
          selected.useForImport && option.value === "momentum"
            ? { ...option, disabled: false }
            : option
      ),
    [currentUserRole, selected.statusTimeline, selected.useForImport]
  );

  const [jumpStatus, setJumpStatus] = useState<FreightForwardStatus>(
    dropdownOptions.find((option) => !option.disabled)?.value ?? selected.status
  );
  const [updating, setUpdating] = useState(false);
  const [jumpError, setJumpError] = useState("");
  const [movementStatus, setMovementStatus] = useState<ImportMovementStatus>(
    getImportMovementStatus(selected)
  );
  const effectiveJumpStatus =
    dropdownOptions.find(
      (option) => option.value === jumpStatus && !option.disabled
    )?.value ??
    dropdownOptions.find((option) => !option.disabled)?.value ??
    dropdownOptions[0]?.value ??
    jumpStatus;

  const missingForJump = useMemo(
    () => getMissingPrerequisites(effectiveJumpStatus, selected.statusTimeline),
    [effectiveJumpStatus, selected.statusTimeline]
  );

  const canJumpStatus =
    !readOnly &&
    (currentUserRole === "admin" ||
      currentUserRole === "accountant" ||
      currentUserRole === "user");

  const selectedOption = dropdownOptions.find(
    (option) => option.value === effectiveJumpStatus
  );
  const isImportMovementUpdate =
    effectiveJumpStatus === "momentum" &&
    selected.useForImport &&
    !!onMovementStatusChange;
  const canSubmitJump =
    !!selectedOption &&
    !selectedOption.disabled &&
    (isImportMovementUpdate
      ? movementStatus !== getImportMovementStatus(selected)
      : effectiveJumpStatus !== selected.status) &&
    canUpdateToStatus(effectiveJumpStatus, selected.statusTimeline);

  const handleJump = async () => {
    setJumpError("");
    if (!isImportMovementUpdate && effectiveJumpStatus === selected.status) return;
    if (!canUpdateToStatus(effectiveJumpStatus, selected.statusTimeline)) {
      setJumpError(
        `Update these statuses first: ${missingForJump.map(statusLabel).join(", ")}`
      );
      return;
    }
    setUpdating(true);
    try {
      if (isImportMovementUpdate) {
        await onMovementStatusChange(movementStatus);
      } else {
        await onComplete(effectiveJumpStatus);
      }
    } finally {
      setUpdating(false);
    }
  };

  const nextStatus = getNextAllowedStatus(selected.status, selected.statusTimeline);
  const nextStep = nextStatus
    ? WORKFLOW.find((step) => step.key === nextStatus)
    : undefined;

  const canCompleteNext =
    !readOnly &&
    currentUserRole === "user" &&
    nextStep &&
    nextStep.role === "operations" &&
    nextStatus !== null &&
    canUpdateToStatus(nextStatus, selected.statusTimeline);
  const isNextImportMovement =
    nextStatus === "momentum" &&
    selected.useForImport &&
    !!onMovementStatusChange;

  const handleNextStage = async () => {
    if (!nextStatus) return;
    setUpdating(true);
    try {
      if (isNextImportMovement) {
        await onMovementStatusChange(movementStatus);
      } else {
        await onComplete(nextStatus);
      }
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div
      className={
        compact
          ? "p-1"
          : "mb-6 rounded-xl border bg-white p-5 shadow-xl"
      }
    >
      {!compact && <h3 className="mb-5 text-base font-semibold">Workflow Timeline</h3>}

      {canJumpStatus && dropdownOptions.length > 0 && (
        <div
          className={`rounded-xl border border-zinc-200 bg-zinc-50 ${
            compact ? "mb-3 p-3" : "mb-5 p-4"
          }`}
        >
          <p className="mb-2 text-xs font-medium text-zinc-600">Update status</p>
          <div
            className={
              isImportMovementUpdate
                ? "grid grid-cols-1 gap-2 sm:grid-cols-2"
                : "flex flex-col gap-2 sm:flex-row"
            }
          >
            <select
              value={effectiveJumpStatus}
              onChange={(e) => {
                setJumpError("");
                setJumpStatus(e.target.value as FreightForwardStatus);
              }}
              className="flex-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
            >
              {dropdownOptions.map((option) => (
                <option key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                  {option.disabled ? " (unavailable)" : ""}
                </option>
              ))}
            </select>
            {effectiveJumpStatus === "momentum" && selected.useForImport && (
              <select
                value={movementStatus}
                onChange={(event) =>
                  setMovementStatus(
                    event.target.value as ImportMovementStatus
                  )
                }
                className="flex-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
              >
                <option value="pending">Pending</option>
                <option value="accepted">Requested</option>
                <option value="completed">Accepted</option>
              </select>
            )}
            <button
              type="button"
              onClick={handleJump}
              disabled={updating || !canSubmitJump}
              className={`rounded-xl bg-black px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40 ${
                isImportMovementUpdate ? "w-full sm:col-span-2" : ""
              }`}
            >
              {updating
                ? <BusyLabel>Updating...</BusyLabel>
                : effectiveJumpStatus === "momentum" && selected.useForImport
                  ? "Update Movement"
                  : "Complete Status"}
            </button>
          </div>
          {jumpError && (
            <p className="mt-2 text-[11px] text-red-500">{jumpError}</p>
          )}
          {selectedOption?.disabled &&
            effectiveJumpStatus === "completed" &&
            missingForJump.length > 0 &&
            !jumpError && (
              <p className="mt-2 text-[11px] text-amber-600">
                Complete all stages first: {missingForJump.map(statusLabel).join(", ")}
              </p>
            )}
        </div>
      )}

      {canCompleteNext && nextStatus && (
        <div
          className={`rounded-xl border border-zinc-200 bg-zinc-50 ${
            compact ? "mb-3 p-3" : "mb-5 p-4"
          }`}
        >
          <p className="mb-2 text-xs text-zinc-600">
            Next stage:{" "}
            <span className="font-medium text-zinc-900">{nextStep?.label}</span>
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            {isNextImportMovement && (
              <select
                value={movementStatus}
                onChange={(event) =>
                  setMovementStatus(
                    event.target.value as ImportMovementStatus
                  )
                }
                className="flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
              >
                <option value="pending">Pending</option>
                <option value="accepted">Requested</option>
                <option value="completed">Accepted</option>
              </select>
            )}
            <button
              type="button"
              onClick={handleNextStage}
              disabled={
                updating ||
                (isNextImportMovement &&
                  movementStatus === getImportMovementStatus(selected))
              }
              className="rounded-lg bg-black px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40"
            >
              {updating
                ? <BusyLabel>Updating...</BusyLabel>
                : isNextImportMovement
                  ? "Update Movement"
                  : "Complete Stage"}
            </button>
          </div>
        </div>
      )}

      {WORKFLOW.map((step, index) => {
        const { current, completed, history } = getStepState(
          step.key,
          selected.status,
          selected.statusTimeline
        );

        return (
          <div key={step.key} className="flex gap-4">
            <div className="flex flex-col items-center">
              <div
                className={`relative flex h-7 w-7 items-center justify-center rounded-full transition-all ${
                  completed
                    ? "bg-black text-white"
                    : current
                      ? "bg-black text-white ring-4 ring-zinc-200"
                      : "border-2 border-zinc-300 bg-white"
                }`}
              >
                {completed && <Check size={15} strokeWidth={3} />}
                {current && <Check size={15} strokeWidth={3} />}
                {!completed && !current && (
                  <div className="h-2.5 w-2.5 rounded-full bg-zinc-300" />
                )}
              </div>

              {index !== WORKFLOW.length - 1 && (
                <div
                  className={`mt-1 w-0.5 flex-1 ${completed ? "bg-black" : "bg-zinc-300"}`}
                  style={{ minHeight: compact ? 36 : 52 }}
                />
              )}
            </div>

            <div className={`flex-1 ${compact ? "pb-4" : "pb-8"}`}>
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-zinc-900">{timelineStepLabel(step.key)}</h4>

                {completed && (
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700">
                    Completed
                  </span>
                )}

                {current && (
                  <span className="rounded-full bg-black px-2 py-0.5 text-[10px] font-medium text-white">
                    Last updated
                  </span>
                )}
              </div>

              {step.key === "in_process" && (completed || current) && (
                <>
                  <p className="mt-2 text-xs text-zinc-500">
                    Created by{" "}
                    <span className="font-medium">
                      {history?.updatedBy ?? selected.createdBy ?? "—"}
                    </span>
                  </p>
                  <p className="text-xs text-zinc-400">
                    {formatTimelineDate(history?.updatedAt ?? selected.createdAt)}
                  </p>
                </>
              )}

              {step.key !== "in_process" && history && (
                <>
                  <p className="mt-2 text-xs text-zinc-500">
                    Updated by{" "}
                    <span className="font-medium">{history.updatedBy}</span>
                  </p>
                  <p className="text-xs text-zinc-400">
                    {formatTimelineDate(history.updatedAt)}
                  </p>
                </>
              )}

              {!completed && !current && (
                <p className="mt-2 text-xs text-zinc-400">Waiting...</p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
