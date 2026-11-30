import { FreightForward } from "@/types/freightForward";
import {
  compareCodedNumber,
  FreightSortDir,
  getCreatedTime,
  sortFreightRecords,
} from "@/lib/freightForward/sortRecords";
import { getImportJobNo } from "@/lib/import/jobNumber";

export type ImportSortKey = "jobNumber" | "eta";
export type ImportSortDir = FreightSortDir;

export function sortImportRecords(
  records: FreightForward[],
  sortKey: ImportSortKey,
  sortDir: ImportSortDir
) {
  if (sortKey !== "jobNumber") {
    return sortFreightRecords(records, sortKey, sortDir);
  }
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
