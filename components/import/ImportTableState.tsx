"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { FreightForward } from "@/types/freightForward";
import { getImportCurrentStatus } from "@/lib/import/currentStatus";
import {
  ETA_GROUP_LABELS,
  orderByEtaGroup,
  type EtaGroup,
} from "@/lib/import/etaGroups";
import { isImportModuleDone } from "@/lib/import/stages";
import StatusChip from "@/components/shared/StatusChip";
import type { ImportModuleKey } from "@/types/importRoles";
import { matchesImportSearch, matchesImportDateRange } from "@/lib/import/searchRecords";
import type { ImportDateField } from "@/lib/import/dateFields";
import {
  ImportSortDir,
  ImportSortKey,
  sortImportRecords,
} from "@/lib/import/sortImportRecords";
import {
  filterImportRecordsByUserCfs,
  parseImportSessionUser,
  type ImportZoneLookup,
} from "@/lib/import/permissions";
import { getCfsList } from "@/lib/cfs/cfs";
import { getSezList } from "@/lib/sez/sez";

export function useCfsScopedImportRecords(records: FreightForward[]) {
  const user = parseImportSessionUser();
  const [zones, setZones] = useState<ImportZoneLookup>({});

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

  return useMemo(
    () => filterImportRecordsByUserCfs(records, user, zones),
    [records, user, zones]
  );
}

export const ETA_GROUP_TONES: Record<EtaGroup, string> = {
  past: "bg-[#fde8e6] text-[#b42318]",
  next7: "bg-[#fdefcf] text-[#92400e]",
  later: "bg-[#e3ecfd] text-[#1e40af]",
  none: "bg-zinc-100 text-zinc-600",
  done: "bg-[#dcf5e4] text-[#166534]",
};

/**
 * Search, filters, sorting and paging of one Import table. While the list is
 * sorted by ETA the rows are grouped (Past ETA, next 7 days, later, no ETA,
 * completed); render `groupRow(index)` before each visible row.
 */
export function useImportTableRows<T extends FreightForward>({
  records,
  module,
  search,
  page,
  pageSize = 10,
  sortKey,
  sortDir,
  activeCard,
  matchesCard,
  excludeFromList,
  dateFrom,
  dateTo,
  dateField = "eta",
}: {
  records: T[];
  module: ImportModuleKey;
  search: string;
  page: number;
  pageSize?: number;
  sortKey: ImportSortKey;
  sortDir: ImportSortDir;
  activeCard?: string | null;
  matchesCard?: (item: T, card: string) => boolean;
  excludeFromList?: (item: T, activeCard: string | null) => boolean;
  dateFrom?: string;
  dateTo?: string;
  dateField?: ImportDateField;
}) {
  return useMemo(() => {
    let list = records.filter((item) => {
      if (excludeFromList?.(item, activeCard ?? null)) return false;
      if (activeCard && matchesCard && !matchesCard(item, activeCard)) return false;
      if (!matchesImportDateRange(item, dateFrom, dateTo, dateField)) return false;
      return matchesImportSearch(item, search, module);
    });
    list = sortImportRecords(list, sortKey, sortDir, module) as T[];
    const groups: EtaGroup[] = [];
    if (sortKey === "eta") {
      const ordered = orderByEtaGroup(list, sortDir, (item) => isImportModuleDone(item, module));
      list = ordered.map((entry) => entry.item);
      ordered.forEach((entry) => groups.push(entry.group));
    }
    const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    const start = page * pageSize;
    const visibleRows = list.slice(start, start + pageSize);
    const groupRow = (index: number): ReactNode => {
      const group = groups[start + index];
      if (!group || (index > 0 && groups[start + index - 1] === group)) return null;
      const count = groups.filter((entry) => entry === group).length;
      return (
        <tr className="border-t border-zinc-200 bg-zinc-50">
          <td colSpan={40} className="px-3 py-2">
            <span
              className={`sticky left-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${ETA_GROUP_TONES[group]}`}
            >
              {ETA_GROUP_LABELS[group]}
              <span className="font-bold tabular-nums">{count}</span>
            </span>
          </td>
        </tr>
      );
    };
    return { filtered: list, totalPages, visibleRows, groupRow };
  }, [
    records,
    module,
    search,
    page,
    pageSize,
    sortKey,
    sortDir,
    activeCard,
    matchesCard,
    excludeFromList,
    dateFrom,
    dateTo,
    dateField,
  ]);
}

export function ImportCurrentStatusCell({
  item,
  module,
  width = 190,
}: {
  item: FreightForward;
  module: ImportModuleKey;
  width?: number;
}) {
  const label = getImportCurrentStatus(item, module);
  return (
    <td className="px-3 py-2.5">
      <StatusChip label={label} maxWidth={width} />
    </td>
  );
}
