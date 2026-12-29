"use client";

import type { ReactNode } from "react";
import { FreightForward } from "@/types/freightForward";
import { getContainersFromRecord } from "@/lib/freightForward/containers";
import { formatVesselVoyage } from "@/lib/freightForward/vessel";
import { isImportLinerCompleted } from "@/lib/import/linerWorkflow";
import { daysUntilEta, describeEta, formatDay } from "@/lib/import/etaGroups";
import { getImportJobNo, getLinkedFfJobNo } from "@/lib/import/jobNumber";
import { getImportStageProgress } from "@/lib/import/stages";
import type { ImportSortKey } from "@/lib/import/sortImportRecords";
import { ContainerNumbers, ImportContainersCell } from "@/components/import/ImportJobTableCells";

/** 2 × 40 HC, 1 × 20 GP */
export function summarizeContainers(item: FreightForward) {
  const counts = new Map<string, number>();
  getContainersFromRecord(item).forEach((container) => {
    const label = [container.containerSize, container.containerType].filter(Boolean).join(" ");
    counts.set(label, (counts.get(label) ?? 0) + 1);
  });
  return [...counts]
    .map(([label, count]) => (label ? `${count} × ${label}` : `${count} container${count > 1 ? "s" : ""}`))
    .join(", ");
}

/**
 * ETA with the days to go. A past ETA is only "late" (red) while the job is not
 * settled; once the shipment has been handled it simply reads "3 days ago".
 */
export function EtaText({ eta, settled }: { eta?: string | null; settled: boolean }) {
  const days = daysUntilEta(eta);
  const tone =
    days === null || (settled && days < 0)
      ? "text-zinc-500"
      : days < 0
        ? "font-semibold text-[#b42318]"
        : days <= 7
          ? "font-semibold text-[#92400e]"
          : "text-zinc-500";
  return (
    <>
      <span className="block whitespace-nowrap font-semibold tabular-nums text-zinc-900">
        {formatDay(eta)}
      </span>
      {days !== null ? (
        <span className={`mt-0.5 block whitespace-nowrap text-[12px] ${tone}`}>
          {describeEta(eta, settled)}
        </span>
      ) : null}
    </>
  );
}

/** Six small bars, one per Import stage, with the next open stage below. */
export function StageProgress({ item }: { item: FreightForward }) {
  const stages = getImportStageProgress(item);
  const next = stages.find((stage) => !stage.done);
  const done = stages.filter((stage) => stage.done).length;
  return (
    <div title={stages.map((stage) => `${stage.label}: ${stage.done ? "done" : "open"}`).join("\n")}>
      <div className="flex w-[132px] gap-1" aria-hidden>
        {stages.map((stage) => (
          <span
            key={stage.key}
            className={`h-1.5 flex-1 rounded-full ${
              stage.done
                ? "bg-done"
                : stage.key === next?.key
                  ? "bg-[#f59e0b]"
                  : "bg-zinc-200"
            }`}
          />
        ))}
      </div>
      <span className="mt-1.5 block whitespace-nowrap text-[12px] text-zinc-500">
        <span className="sr-only">{`${done} of ${stages.length} stages done. `}</span>
        {next ? `Next: ${next.label}` : "All stages done"}
      </span>
    </div>
  );
}

/** "Mukesh Raj" → "Mukesh". A leading "M/s" is not a name, so it is skipped. */
function firstWord(name?: string) {
  return (name ?? "").trim().replace(/^(m\/s|messrs)(\.\s*|\s+)/i, "").split(/\s+/)[0];
}

/** Consignee and client by their first word; hovering shows the full names. */
export function ShortNames({ item }: { item: FreightForward }) {
  const client = item.clientName?.trim();
  const consignee = item.consignmentName?.trim();
  const names = client === consignee ? [consignee] : [consignee, client];
  return (
    <span
      className="mt-0.5 block max-w-[210px] truncate text-[12px] text-zinc-600"
      title={[consignee && `Consignee: ${consignee}`, client && `Client: ${client}`]
        .filter(Boolean)
        .join("\n")}
    >
      {names.map(firstWord).filter(Boolean).join(" · ") || "—"}
    </span>
  );
}

function TwoLines({
  main,
  sub,
  width,
}: {
  main: string;
  sub?: string;
  width: number;
}) {
  return (
    <td className="px-3 py-3">
      <span className="block truncate font-medium text-zinc-900" style={{ maxWidth: width }} title={main}>
        {main || "—"}
      </span>
      {sub ? (
        <span className="mt-0.5 block truncate text-[12px] text-zinc-500" style={{ maxWidth: width }} title={sub}>
          {sub}
        </span>
      ) : null}
    </td>
  );
}

export type ShortColumn = {
  key: string;
  label: string;
  sortKey: ImportSortKey;
  cell: (item: FreightForward) => ReactNode;
};

/** The "Short view" of every Import table; each page adds its own status cells. */
export const SHORT_COLUMNS: ShortColumn[] = [
  {
    key: "short:eta",
    label: "ETA",
    sortKey: "eta",
    cell: (item) => (
      <td className="px-3 py-3">
        <EtaText eta={item.eta} settled={isImportLinerCompleted(item)} />
      </td>
    ),
  },
  {
    key: "short:job",
    label: "Job, consignee and client",
    sortKey: "jobNumber",
    cell: (item) => (
      <td className="px-3 py-3">
        <span className="flex items-baseline gap-2 whitespace-nowrap">
          <span className="font-bold text-primary">{getImportJobNo(item) || "—"}</span>
          {getLinkedFfJobNo(item) ? (
            <span className="text-[12px] text-zinc-500">{getLinkedFfJobNo(item)}</span>
          ) : null}
        </span>
        <ShortNames item={item} />
      </td>
    ),
  },
  {
    key: "short:vessel",
    label: "Vessel and MBL",
    sortKey: "vessel",
    cell: (item) => <TwoLines main={formatVesselVoyage(item)} sub={item.mbl ?? ""} width={190} />,
  },
  {
    key: "short:containers",
    label: "Containers",
    sortKey: "containers",
    cell: (item) => (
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
              {summarizeContainers(item)}
            </span>
          </>
        }
      />
    ),
  },
  {
    key: "short:progress",
    label: "Progress",
    sortKey: "progress",
    cell: (item) => (
      <td className="px-3 py-3">
        <StageProgress item={item} />
      </td>
    ),
  },
];
