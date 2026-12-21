"use client";

import { useEffect, useMemo, useState } from "react";
import { FreightForward } from "@/types/freightForward";
import { getImportCurrentStatus } from "@/lib/import/currentStatus";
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
    list = sortImportRecords(list, sortKey, sortDir) as T[];
    const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    const visibleRows = list.slice(page * pageSize, (page + 1) * pageSize);
    return { filtered: list, totalPages, visibleRows };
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
  width = 130,
}: {
  item: FreightForward;
  module: ImportModuleKey;
  width?: number;
}) {
  const label = getImportCurrentStatus(item, module);
  const completed = label === "Completed";
  return (
    <td className="px-3 py-2.5">
      <span
        className={`inline-block max-w-[130px] truncate rounded-full px-2 py-0.5 text-[10px] font-medium ${
          completed
            ? "bg-zinc-900 font-semibold text-white"
            : "bg-zinc-100 text-zinc-700"
        }`}
        style={{ maxWidth: width }}
        title={label}
      >
        {label}
      </span>
    </td>
  );
}
