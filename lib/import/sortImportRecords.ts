import { FreightForward } from "@/types/freightForward";
import {
  compareCodedNumber,
  FreightSortDir,
  getCreatedTime,
  sortFreightRecords,
} from "@/lib/freightForward/sortRecords";
import { getContainersFromRecord } from "@/lib/freightForward/containers";
import { getImportJobNo } from "@/lib/import/jobNumber";
import { formatHblDisplay } from "@/lib/import/hbl";
import { resolveImportLocationCode } from "@/lib/import/location";
import {
  getImportCompletionCount,
  getImportDoEmptyDisplay,
  getImportDoPlaceOfDelivery,
  getImportDoPortDisplay,
  getImportDoStatusLabel,
} from "@/lib/import/linerWorkflow";
import {
  getTTypeBoeDateDisplay,
  getTTypeBoeNoDisplay,
} from "@/lib/import/boeOutWorkflow";
import { getImportCurrentStatus } from "@/lib/import/currentStatus";
import { getImportStageProgress, isImportModuleDone } from "@/lib/import/stages";
import type { ImportModuleKey } from "@/types/importRoles";

/** Same keys as the table columns, so every column can be sorted. */
export type ImportSortKey =
  | "jobNumber"
  | "eta"
  | "ezNo"
  | "tEzNo"
  | "blType"
  | "tradeTerms"
  | "location"
  | "vessel"
  | "consignee"
  | "client"
  | "mbl"
  | "hbl"
  | "containers"
  | "doStatus"
  | "port"
  | "empty"
  | "placeOfDelivery"
  | "zBeNo"
  | "zBeDate"
  | "tBeNo"
  | "tBeDate"
  | "goods"
  | "remarks"
  | "createdBy"
  | "progress"
  | "done"
  | "completion"
  | "eway"
  | "currentStatus"
  | "status";
export type ImportSortDir = FreightSortDir;

type SortValue = string | number | null | undefined;

const SORT_VALUES: Record<
  Exclude<ImportSortKey, "jobNumber" | "eta">,
  (item: FreightForward, module: ImportModuleKey) => SortValue
> = {
  ezNo: (item) => item.ezRefNumber,
  tEzNo: (item) => item.tEzRefNumber,
  blType: (item) => item.blType,
  tradeTerms: (item) => item.tradeTerms,
  location: (item) => resolveImportLocationCode(item),
  vessel: (item) => item.vesselName,
  consignee: (item) => item.consignmentName,
  client: (item) => item.clientName,
  mbl: (item) => item.mbl,
  hbl: (item) => formatHblDisplay(item),
  containers: (item) => getContainersFromRecord(item)[0]?.containerNumber,
  doStatus: (item) => getImportDoStatusLabel(item),
  port: (item) => getImportDoPortDisplay(item),
  empty: (item) => getImportDoEmptyDisplay(item),
  placeOfDelivery: (item) => getImportDoPlaceOfDelivery(item),
  zBeNo: (item) => item.inwardBoeNo,
  zBeDate: (item) => item.inwardBoeDate,
  tBeNo: (item) => getTTypeBoeNoDisplay(item),
  tBeDate: (item) => getTTypeBoeDateDisplay(item),
  goods: (item) => item.descriptionOfGoods,
  remarks: (item) => item.importRemarks,
  createdBy: (item) => item.createdBy,
  progress: (item) => getImportStageProgress(item).filter((stage) => stage.done).length,
  done: (item) => getImportCompletionCount(item),
  completion: (item) => getImportCompletionCount(item),
  eway: (item) => item.importEwayBill,
  currentStatus: (item, module) => getImportCurrentStatus(item, module),
  status: (item, module) => (isImportModuleDone(item, module) ? 1 : 0),
};

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function isBlank(value: SortValue) {
  return value === null || value === undefined || value === "" || value === "—";
}

export function sortImportRecords(
  records: FreightForward[],
  sortKey: ImportSortKey,
  sortDir: ImportSortDir,
  module: ImportModuleKey = "worklist"
) {
  if (sortKey === "eta") {
    return sortFreightRecords(records, sortKey, sortDir);
  }
  if (sortKey === "jobNumber") {
    // Job No: compare only the running number (HVS001 vs NDR002 → 1 vs 2),
    // never the zone prefix.
    return [...records].sort((a, b) => {
      let compare = compareCodedNumber(getImportJobNo(a), getImportJobNo(b));
      if (compare === 0) {
        compare = getCreatedTime(b.createdAt) - getCreatedTime(a.createdAt);
      }
      return sortDir === "asc" ? compare : -compare;
    });
  }

  const read = SORT_VALUES[sortKey];
  return records
    .map((item) => ({ item, value: read(item, module) }))
    .sort((a, b) => {
      // Empty cells stay at the bottom in both directions.
      const blankA = isBlank(a.value);
      const blankB = isBlank(b.value);
      if (blankA !== blankB) return blankA ? 1 : -1;
      let compare = 0;
      if (!blankA) {
        compare =
          typeof a.value === "number" && typeof b.value === "number"
            ? a.value - b.value
            : collator.compare(String(a.value), String(b.value));
        if (sortDir === "desc") compare = -compare;
      }
      return (
        compare || getCreatedTime(b.item.createdAt) - getCreatedTime(a.item.createdAt)
      );
    })
    .map(({ item }) => item);
}

export function toggleImportSort(
  currentKey: ImportSortKey,
  currentDir: ImportSortDir,
  nextKey: ImportSortKey
): { sortKey: ImportSortKey; sortDir: ImportSortDir } {
  if (currentKey !== nextKey) {
    return { sortKey: nextKey, sortDir: "asc" };
  }
  return {
    sortKey: nextKey,
    sortDir: currentDir === "asc" ? "desc" : "asc",
  };
}
