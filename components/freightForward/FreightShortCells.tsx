"use client";

import { FreightForward } from "@/types/freightForward";
import {
  getVisitedStatuses,
  timelineStepLabel,
  WORKFLOW_STEPS,
} from "@/lib/freightForward/workflowStatus";
import { formatVesselVoyage } from "@/lib/freightForward/vessel";
import { ContainerNumbers, ImportContainersCell } from "@/components/import/ImportJobTableCells";
import { EtaText, ShortNames, summarizeContainers } from "@/components/import/ImportShortColumns";

/** Seven small bars, one per workflow step, with the next open step below. */
export function FreightProgress({ item }: { item: FreightForward }) {
  const visited = getVisitedStatuses(item.statusTimeline);
  const finished = visited.has("completed");
  const next = finished ? undefined : WORKFLOW_STEPS.find((step) => !visited.has(step.key));
  return (
    <>
      <span className="flex w-[140px] gap-1" aria-hidden>
        {WORKFLOW_STEPS.map((step) => (
          <span
            key={step.key}
            className={`h-1.5 flex-1 rounded-full ${
              finished || visited.has(step.key)
                ? "bg-done"
                : step.key === next?.key
                  ? "bg-[#f59e0b]"
                  : "bg-zinc-200"
            }`}
          />
        ))}
      </span>
      <span className="mt-1.5 block whitespace-nowrap text-[12px] text-zinc-500">
        {next ? `Next: ${timelineStepLabel(next.key)}` : "All steps done"}
      </span>
    </>
  );
}

/** Cells of the Freight Forward "Short view" (ETA … Progress). */
export default function FreightShortCells({
  item,
  location,
}: {
  item: FreightForward;
  location: string;
}) {
  const moved = getVisitedStatuses(item.statusTimeline).has("momentum");
  return (
    <>
      <td className="px-3 py-3">
        <EtaText eta={item.eta} settled={moved} />
      </td>
      <td className="px-3 py-3">
        <span className="flex items-baseline gap-2 whitespace-nowrap">
          <span className="font-bold text-primary">{item.jobNumber || "—"}</span>
          {item.useForImport && item.importJobNumber ? (
            <span className="text-[12px] text-zinc-500">Import {item.importJobNumber}</span>
          ) : null}
        </span>
        <ShortNames item={item} />
      </td>
      <td className="px-3 py-3">
        <span className="block max-w-[190px] truncate font-medium text-zinc-900" title={formatVesselVoyage(item)}>
          {formatVesselVoyage(item) || "—"}
        </span>
        <span className="mt-0.5 block max-w-[190px] truncate text-[12px] text-zinc-500" title={item.mbl}>
          {item.mbl || "—"}
        </span>
      </td>
      <ImportContainersCell
        item={item}
        width={190}
        className="!py-3"
        display={
          <>
            <span className="font-medium text-zinc-900">
              <ContainerNumbers item={item} />
            </span>
            <span className="mt-0.5 block truncate text-[12px] text-zinc-500">
              {[summarizeContainers(item), location === "—" ? "" : location]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </>
        }
      />
      <td className="px-3 py-3">
        <FreightProgress item={item} />
      </td>
    </>
  );
}
