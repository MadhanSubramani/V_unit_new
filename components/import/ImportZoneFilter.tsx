"use client";

import { useMemo, useState, type ReactNode } from "react";
import { FreightForward } from "@/types/freightForward";
import { useImportLocationLookups } from "@/components/import/ImportTableExtras";
import { isImportAdmin, parseImportSessionUser } from "@/lib/import/permissions";
import { buildImportZoneOptions, matchesImportZone } from "@/lib/import/zoneFilter";

/**
 * Zone dropdown shared by every Import module. Filters the given (already
 * user-scoped) records; pages use the result for both cards and table.
 * - Admin: every CFS / SEZ master is listed.
 * - Other users: only zones that appear in the jobs they can already see
 *   (dropdown hidden when they only have one zone).
 */
export function useImportZoneFilter<T extends FreightForward>(
  records: T[],
  onChange?: () => void
): { scoped: T[]; zoneSelect: ReactNode; zoneActive: boolean; clearZone: () => void } {
  const [user] = useState(() => parseImportSessionUser());
  const isAdmin = isImportAdmin(user);
  const [zoneId, setZoneId] = useState("all");
  const { cfsList, sezList } = useImportLocationLookups();
  const allZones = useMemo(
    () => buildImportZoneOptions(cfsList, sezList),
    [cfsList, sezList]
  );
  const zoneOptions = useMemo(
    () =>
      isAdmin
        ? allZones
        : allZones.filter((zone) =>
            records.some((item) => matchesImportZone(item, zone.id, allZones))
          ),
    [isAdmin, allZones, records]
  );

  const scoped = useMemo(
    () =>
      zoneId === "all"
        ? records
        : records.filter((item) => matchesImportZone(item, zoneId, allZones)),
    [records, zoneId, allZones]
  );

  const showSelect = isAdmin ? zoneOptions.length > 0 : zoneOptions.length > 1;
  const zoneSelect = showSelect ? (
    <select
      value={zoneId}
      onChange={(event) => {
        setZoneId(event.target.value);
        onChange?.();
      }}
      className="h-10 w-40 truncate rounded-[10px] border border-zinc-300 bg-white px-3 text-xs text-zinc-800 outline-none focus:border-primary focus:ring-2 focus:ring-primary-light"
      title="Zone"
    >
      <option value="all">All zones</option>
      {zoneOptions.map((zone) => (
        <option key={zone.id} value={zone.id}>
          {zone.name || zone.code}
          {zone.code && zone.name ? ` (${zone.code})` : ""} · {zone.kind.toUpperCase()}
        </option>
      ))}
    </select>
  ) : null;

  const clearZone = () => {
    setZoneId("all");
    onChange?.();
  };

  return { scoped, zoneSelect, zoneActive: zoneId !== "all", clearZone };
}
