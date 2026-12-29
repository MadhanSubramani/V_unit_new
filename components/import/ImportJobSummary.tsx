"use client";

import { useEffect, useState } from "react";
import { getCfsList } from "@/lib/cfs/cfs";
import { getSezList } from "@/lib/sez/sez";
import { resolveImportLocationCode } from "@/lib/import/location";
import { getImportJobNo, getLinkedFfJobNo } from "@/lib/import/jobNumber";
import { formatContainersDisplay } from "@/lib/freightForward/containers";
import { formatVesselVoyage } from "@/lib/freightForward/vessel";
import { formatHblDisplay } from "@/lib/import/hbl";
import type { Cfs } from "@/types/cfs";
import type { Sez } from "@/types/sez";
import { formatDay } from "@/lib/import/etaGroups";
import type { FreightForward } from "@/types/freightForward";

/**
 * Read-only key facts of the job, shown at the top of every Import expanded
 * panel so users don't need to scroll the wide table to see which job they
 * are working on. Display only — no fields are edited here.
 */
export default function ImportJobSummary({
  item,
  className = "",
}: {
  item: FreightForward;
  className?: string;
}) {
  const [lookups, setLookups] = useState<{ cfs: Cfs[]; sez: Sez[] }>({ cfs: [], sez: [] });
  useEffect(() => {
    let active = true;
    // Both lists are cached app-wide, so this costs no extra reads per panel.
    Promise.all([getCfsList(), getSezList()])
      .then(([cfs, sez]) => active && setLookups({ cfs, sez }))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const hbl = formatHblDisplay(item);
  const ffNo = getLinkedFfJobNo(item);
  const facts: { label: string; value: string; wide?: boolean }[] = [
    { label: "Consignee", value: item.consignmentName || "—", wide: true },
    { label: "Client", value: item.clientName || "—" },
    { label: "Vessel / Voy No", value: formatVesselVoyage(item) || "—" },
    { label: "ETA", value: formatDay(item.eta) },
    { label: "Location", value: resolveImportLocationCode(item, lookups.cfs, lookups.sez) || "—" },
    { label: "MBL", value: item.mbl || "—" },
    { label: "HBL", value: hbl && hbl !== "—" ? hbl : "—" },
    { label: "Containers", value: formatContainersDisplay(item) || "—", wide: true },
  ];

  return (
    <div
      className={`flex min-w-0 flex-wrap items-stretch gap-x-6 gap-y-2 border-b border-zinc-100 bg-white px-4 py-3 ${className}`}
    >
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">Job</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
          <span className="rounded-md bg-primary px-2 py-0.5 font-bold text-[12px] text-white">
            {getImportJobNo(item) || "—"}
          </span>
          {ffNo ? <span className="text-[11px] font-medium text-zinc-400">{/^FF/i.test(ffNo) ? ffNo : `FF ${ffNo}`}</span> : null}
        </p>
      </div>
      {facts.map((fact) => (
        <div
          key={fact.label}
          className={`min-w-0 ${fact.wide ? "max-w-[260px]" : "max-w-[180px]"}`}
          title={fact.value}
        >
          <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">
            {fact.label}
          </p>
          <p className="mt-0.5 truncate text-xs font-medium text-zinc-800">{fact.value}</p>
        </div>
      ))}
    </div>
  );
}
