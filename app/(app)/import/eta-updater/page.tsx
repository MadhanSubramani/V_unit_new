"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import ModuleHeader from "@/components/ModuleHeader";
import { TOOLBAR_FIELD_CLASS } from "@/components/shared/ColumnsMenu";
import { PRIMARY_BUTTON_CLASS } from "@/components/shared/DrawerParts";
import HorizontalDragScroll from "@/components/shared/HorizontalDragScroll";
import {
  findImportJobsByVesselName,
  updateImportEtaByVesselName,
} from "@/lib/freightForward/freightForward";
import { getContainersFromRecord } from "@/lib/freightForward/containers";
import { ContainerNumbers } from "@/components/import/ImportJobTableCells";
import { formatVesselVoyage } from "@/lib/freightForward/vessel";
import { FreightForward } from "@/types/freightForward";
import {
  canActOnImportModule,
  filterImportRecordsByUserZones,
  parseImportSessionUser,
  type ImportZoneLookup,
} from "@/lib/import/permissions";
import { getCfsList } from "@/lib/cfs/cfs";
import { getSezList } from "@/lib/sez/sez";
import { getImportJobNo } from "@/lib/import/jobNumber";
import { todayDateKey, toEtaDateKey } from "@/lib/import/etaDate";
import { BusyLabel, Spinner, TableSkeleton } from "@/components/shared/Loader";

/**
 * Only jobs whose current ETA is today or later, compared by calendar date
 * only (time of day ignored). Jobs with no / unreadable ETA are kept.
 */
function onlyTodayOrFutureEta(rows: FreightForward[]) {
  const today = todayDateKey();
  return rows.filter((item) => {
    const eta = toEtaDateKey(item.eta);
    return eta === null || eta >= today;
  });
}

export default function ImportEtaUpdaterPage() {
  const [vesselName, setVesselName] = useState("");
  const [etaDate, setEtaDate] = useState("");
  const [matches, setMatches] = useState<FreightForward[]>([]);
  const [searching, setSearching] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [user, setUser] = useState<ReturnType<typeof parseImportSessionUser>>(null);
  const [zones, setZones] = useState<ImportZoneLookup>({});
  const canAct = canActOnImportModule(user, "eta");

  useEffect(() => {
    const stored = sessionStorage.getItem("user");
    if (stored) {
      try {
        setUser(JSON.parse(stored));
      } catch {
        setUser(null);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([getCfsList(), getSezList()])
      .then(([cfsList, sezList]) => {
        if (!cancelled) setZones({ cfsList, sezList });
      })
      .catch(() => {
        if (!cancelled) setZones({});
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const searchVessel = useCallback(async (name: string) => {
    const trimmed = name.trim();
    setMessage("");
    setError("");
    if (!trimmed) {
      setMatches([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    try {
      const rows = await findImportJobsByVesselName(trimmed);
      setMatches(onlyTodayOrFutureEta(filterImportRecordsByUserZones(rows, user, zones)));
    } catch {
      setError("Unable to search Import jobs for this vessel.");
      setMatches([]);
    } finally {
      setSearching(false);
    }
  }, [user, zones]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void searchVessel(vesselName);
    }, 350);
    return () => window.clearTimeout(handle);
  }, [vesselName, searchVessel]);

  const handleUpdate = async () => {
    setMessage("");
    setError("");
    const name = vesselName.trim();
    const eta = etaDate.trim();
    if (!canAct) {
      setError("You do not have access to update ETA.");
      return;
    }
    if (!name) {
      setError("Enter a vessel name.");
      return;
    }
    if (!eta) {
      setError("Select an ETA date.");
      return;
    }
    if (!matches.length) {
      setError("No Import jobs found for this vessel name.");
      return;
    }

    setUpdating(true);
    try {
      const result = await updateImportEtaByVesselName(
        name,
        eta,
        user?.username ?? "unknown",
        matches.map((item) => item.id).filter((id): id is string => Boolean(id))
      );
      setMessage(`Updated ETA to ${eta} on ${result.updated} Import job(s).`);
      const rows = await findImportJobsByVesselName(name);
      setMatches(onlyTodayOrFutureEta(filterImportRecordsByUserZones(rows, user, zones)));
    } catch {
      setError("Unable to update ETA. Please try again.");
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div>
      <ModuleHeader
        title="Import — ETA Updater"
        description="Find IMP and Import-enabled Freight Forward jobs by vessel name and update ETA for all matches."
        art="ship"
      />

      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-zinc-600">
              Vessel Name
            </label>
            <input
              type="text"
              value={vesselName}
              onChange={(e) => {
                setVesselName(e.target.value);
                // Searching starts after a short typing pause; don't show "no jobs" meanwhile.
                setSearching(!!e.target.value.trim());
              }}
              placeholder="Type vessel name to filter"
              className={`${TOOLBAR_FIELD_CLASS} w-full`}
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-zinc-600">
              ETA Date
            </label>
            <input
              type="date"
              value={etaDate}
              onChange={(e) => setEtaDate(e.target.value)}
              className={`${TOOLBAR_FIELD_CLASS} w-full`}
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleUpdate()}
            disabled={updating || !canAct || !vesselName.trim() || !etaDate || !matches.length}
            className={PRIMARY_BUTTON_CLASS}
          >
            {updating ? <Spinner size={14} /> : <CalendarClock size={14} />}
            {updating ? "Updating..." : "Update ETA for all matching jobs"}
          </button>
          {searching && (
            <span className="text-[12px] text-zinc-500">
              <BusyLabel>Searching jobs…</BusyLabel>
            </span>
          )}
          {!searching && vesselName.trim() && (
            <span className="text-[12px] text-zinc-500">
              {matches.length} Import job(s) matched
            </span>
          )}
        </div>

        {error && <p className="mt-4 rounded-[10px] bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}
        {message && <p className="mt-4 rounded-[10px] bg-done-light px-3 py-2 text-xs font-medium text-[#166534]">{message}</p>}
      </section>

      <HorizontalDragScroll className="mt-4 overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="min-w-full text-left text-xs">
          <thead className="bg-zinc-50 text-[12px] text-zinc-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Job No</th>
              <th className="px-4 py-3 font-semibold">Consignee</th>
              <th className="px-4 py-3 font-semibold">Vessel</th>
              <th className="px-4 py-3 font-semibold">Current ETA</th>
              <th className="px-4 py-3 font-semibold">Containers</th>
              <th className="px-4 py-3 font-semibold">MBL</th>
            </tr>
          </thead>
          <tbody>
            {!vesselName.trim() ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-zinc-500">
                  Enter a vessel name to list matching Import jobs.
                </td>
              </tr>
            ) : searching ? (
              <TableSkeleton columns={6} rows={4} label="Searching jobs…" />
            ) : matches.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-zinc-500">
                  No active Import jobs found for this vessel name.
                </td>
              </tr>
            ) : (
              matches.map((item) => (
                <tr key={item.id} className="border-t border-zinc-100">
                  <td className="px-4 py-3 font-bold text-zinc-900">
                    {getImportJobNo(item) || "—"}
                  </td>
                  <td className="px-4 py-3 text-zinc-700">
                    {item.consignmentName}
                  </td>
                  <td className="px-4 py-3 text-zinc-700">
                    {formatVesselVoyage(item) || "—"}
                  </td>
                  <td className="px-4 py-3 text-zinc-700">{item.eta || "—"}</td>
                  <td className="px-4 py-3 text-zinc-700" title={getContainersFromRecord(item).map((c) => c.containerNumber).filter(Boolean).join("\n")}>
                    <ContainerNumbers item={item} />
                  </td>
                  <td className="px-4 py-3 text-zinc-700">{item.mbl || "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </HorizontalDragScroll>
    </div>
  );
}
