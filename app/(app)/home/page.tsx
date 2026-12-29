"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Anchor,
  ArrowLeftRight,
  ArrowRight,
  CircleCheckBig,
  FileInput,
  FileOutput,
  Receipt,
  Truck,
  type LucideIcon,
} from "lucide-react";
import ModuleHeader from "@/components/ModuleHeader";
import { CountSkeleton, TableSkeleton } from "@/components/shared/Loader";
import StatusChip from "@/components/shared/StatusChip";
import { EtaText, StageProgress } from "@/components/import/ImportShortColumns";
import { ImportContainersCell } from "@/components/import/ImportJobTableCells";
import { IMPORT_TABLE_HEAD_CLASS } from "@/components/import/ImportTableExtras";
import { useCfsScopedImportRecords } from "@/components/import/ImportTableState";
import { isImportAccountsCompleted } from "@/lib/import/accountsWorkflow";
import { getImportCurrentStatus } from "@/lib/import/currentStatus";
import { daysUntilEta } from "@/lib/import/etaGroups";
import { useLiveImportRecords } from "@/lib/import/importLiveStore";
import { getImportJobNo } from "@/lib/import/jobNumber";
import { isImportLinerCompleted } from "@/lib/import/linerWorkflow";
import {
  canEditAppModule,
  canViewImportSection,
  hasAppModuleAccess,
  hasImportModuleAccess,
  parseImportSessionUser,
} from "@/lib/import/permissions";
import { getNextImportStage, IMPORT_STAGES, type ImportStageKey } from "@/lib/import/stages";

const STAGE_ICONS: Record<ImportStageKey, LucideIcon> = {
  liner: Anchor,
  ztype: FileInput,
  transport: Truck,
  ttype: FileOutput,
  inout: ArrowLeftRight,
  accounts: Receipt,
};

const linkButton =
  "inline-flex items-center gap-1.5 rounded-[10px] px-4 py-2 text-xs font-semibold transition";

function greeting(hour: number) {
  if (hour < 12) return "Good morning";
  return hour < 17 ? "Good afternoon" : "Good evening";
}

export default function HomePage() {
  const [user] = useState(() => parseImportSessionUser());
  const [now] = useState(() => new Date());
  const showImport = canViewImportSection(user);
  const showFreight = hasAppModuleAccess(user, "freight_forward");
  const name = user?.username ?? "";

  return (
    <div>
      <ModuleHeader
        title={`${greeting(now.getHours())}${name ? `, ${name}` : ""}`}
        description={now.toLocaleDateString("en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        })}
        art="crane"
        action={
          <>
            {showImport && hasImportModuleAccess(user, "worklist") ? (
              <Link
                href="/import/worklist"
                className={`${linkButton} bg-primary text-white hover:bg-primary-hover`}
              >
                Import jobs
                <ArrowRight size={14} />
              </Link>
            ) : null}
            {showFreight ? (
              <Link
                href="/freight-forward"
                className={`${linkButton} border border-[#9db8f5] bg-white text-primary hover:bg-primary-light`}
              >
                {canEditAppModule(user, "freight_forward") ? "Freight Forward jobs" : "View Freight Forward"}
                <ArrowRight size={14} />
              </Link>
            ) : null}
          </>
        }
      />
      {showImport ? (
        <ImportOverview />
      ) : (
        <p className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
          Choose a section from the menu to start.
        </p>
      )}
    </div>
  );
}

/** Import summary, limited to the zones and sections this user may see. */
function ImportOverview() {
  const [user] = useState(() => parseImportSessionUser());
  const { records, loading, loadError } = useLiveImportRecords();
  const scoped = useCfsScopedImportRecords(records);
  const open = useMemo(
    () => scoped.filter((item) => !isImportAccountsCompleted(item)),
    [scoped]
  );
  const stageCounts = useMemo(() => {
    const counts = new Map<ImportStageKey, number>();
    open.forEach((item) => {
      const next = getNextImportStage(item);
      if (next) counts.set(next.key, (counts.get(next.key) ?? 0) + 1);
    });
    return counts;
  }, [open]);
  const arriving = useMemo(
    () =>
      open
        .map((item) => ({ item, days: daysUntilEta(item.eta) }))
        .filter((entry) => entry.days !== null && entry.days >= 0)
        .sort((a, b) => a.days! - b.days!)
        .slice(0, 7)
        .map((entry) => entry.item),
    [open]
  );

  const stages = IMPORT_STAGES.filter((stage) => hasImportModuleAccess(user, stage.key));
  const late = open.filter(
    (item) => (daysUntilEta(item.eta) ?? 0) < 0 && !isImportLinerCompleted(item)
  );
  const count = (label: string) =>
    open.filter((item) => getImportCurrentStatus(item, "worklist") === label).length;
  const attention = [
    { key: "late", label: "Past ETA, Liner not finished", count: late.length, href: "/import/liner", module: "liner" as const, bad: true },
    { key: "truck", label: "Truck details needed", count: count("Transport Pending"), href: "/import/transport", module: "transport" as const },
    { key: "eway", label: "E waybill pending", count: count("E Waybill Pending"), href: "/import/in-out", module: "inout" as const },
    { key: "billing", label: "Billing pending", count: count("Billing Pending"), href: "/import/accounts", module: "accounts" as const },
  ].filter((entry) => hasImportModuleAccess(user, entry.module));
  const waiting = attention.filter((entry) => entry.count > 0);
  const jobsHref = hasImportModuleAccess(user, "worklist") ? "/import/worklist" : stages[0]?.href;

  return (
    <>
      {loadError ? (
        <p className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
          Unable to load Import jobs.
        </p>
      ) : null}

      {stages.length ? (
        <section>
          <h2 className="mb-3 text-base font-bold text-zinc-900">Import jobs by stage</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {stages.map((stage) => {
              const Icon = STAGE_ICONS[stage.key];
              return (
                <Link
                  key={stage.key}
                  href={stage.href}
                  className="rounded-xl border border-zinc-200 bg-white px-4 py-3.5 transition hover:-translate-y-px hover:border-[#9db8f5] hover:shadow-sm"
                >
                  <span className="flex items-center justify-between">
                    <span className="text-2xl font-bold leading-tight tabular-nums text-zinc-900">
                      {loading ? <CountSkeleton /> : (stageCounts.get(stage.key) ?? 0)}
                    </span>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e3ecfd] text-primary">
                      <Icon size={18} />
                    </span>
                  </span>
                  <span className="mt-1 block text-xs font-semibold text-zinc-800">{stage.label}</span>
                  <span className="block text-[12px] text-zinc-500">jobs waiting here</span>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      <div className="mt-6 grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <div className="flex items-center justify-between px-4 py-3.5">
            <h2 className="text-base font-bold text-zinc-900">Arriving next</h2>
            {jobsHref ? (
              <Link href={jobsHref} className="text-xs font-semibold text-primary hover:underline">
                See all jobs
              </Link>
            ) : null}
          </div>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className={IMPORT_TABLE_HEAD_CLASS}>
                <tr>
                  {["ETA", "Job and client", "Containers", "Progress", "Current Status"].map((label) => (
                    <th key={label} className="px-3 py-2.5 font-semibold first:pl-4">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableSkeleton columns={5} rows={5} label="Loading arrivals…" />
                ) : arriving.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-zinc-500">
                      No open jobs with a coming ETA.
                    </td>
                  </tr>
                ) : (
                  arriving.map((item) => (
                    <tr key={item.id} className="border-t border-zinc-100 align-top text-zinc-700">
                      <td className="py-3 pl-4 pr-3">
                        <EtaText eta={item.eta} settled={isImportLinerCompleted(item)} />
                      </td>
                      <td className="px-3 py-3">
                        <span className="block font-bold text-zinc-900">{getImportJobNo(item) || "—"}</span>
                        <span className="mt-0.5 block max-w-[220px] truncate text-[12px] text-zinc-600">
                          {item.clientName || item.consignmentName || "—"}
                        </span>
                      </td>
                      <ImportContainersCell item={item} className="!py-3" />
                      <td className="px-3 py-3">
                        <StageProgress item={item} />
                      </td>
                      <td className="px-3 py-3">
                        <StatusChip label={getImportCurrentStatus(item, "worklist")} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {attention.length ? (
          <section className="rounded-xl border border-zinc-200 bg-white p-4">
            <h2 className="mb-3 text-base font-bold text-zinc-900">Needs attention</h2>
            {loading ? (
              <CountSkeleton />
            ) : waiting.length === 0 ? (
              <p className="flex items-center gap-2 text-xs text-zinc-600">
                <CircleCheckBig size={16} className="text-done" />
                Nothing is waiting right now.
              </p>
            ) : (
              <ul className="space-y-2">
                {waiting.map((entry) => (
                  <li key={entry.key}>
                    <Link
                      href={entry.href}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition hover:brightness-[0.97] ${
                        entry.bad ? "bg-[#fde8e6] text-[#b42318]" : "bg-[#fdefcf] text-[#92400e]"
                      }`}
                    >
                      <span className="min-w-9 text-lg font-bold tabular-nums">{entry.count}</span>
                      <span className="flex-1 text-xs font-semibold">{entry.label}</span>
                      <ArrowRight size={15} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </div>
    </>
  );
}
