import { FreightForward } from "@/types/freightForward";
import {
  getImportJobNumberPrefix,
  getImportJobPrefixForZone,
  IMPORT_JOB_NUMBER_PREFIX,
} from "@/lib/freightForward/generateJobNumber";

/**
 * Job number to show inside the Import module: the zone-based Import number
 * (HVS001 / JMF001 / NDR001) when present, else the legacy jobNumber.
 */
export function getImportJobNo(item: Pick<FreightForward, "jobNumber" | "importJobNumber">) {
  return item.importJobNumber?.trim() || item.jobNumber?.trim() || "";
}

/** FF job number for FF-originated Import jobs (shown as a secondary label). */
export function getLinkedFfJobNo(item: Pick<FreightForward, "jobNumber" | "importJobNumber">) {
  const importNo = item.importJobNumber?.trim();
  const jobNo = item.jobNumber?.trim();
  if (!importNo || !jobNo || importNo === jobNo) return "";
  return jobNo;
}

/**
 * Zone prefix (HVS / JMF / NDR / IMP) for a job: taken from its Import job
 * number when zone-based, else resolved from its CFS / SEZ via the masters.
 */
export function getImportZonePrefixForItem(
  item: Pick<FreightForward, "jobNumber" | "importJobNumber" | "locationType" | "cfs" | "sez">,
  cfsList: { code?: string; name?: string }[] = [],
  sezList: { code?: string; name?: string }[] = []
) {
  const fromNumber = getImportJobNumberPrefix(getImportJobNo(item));
  if (fromNumber && fromNumber !== IMPORT_JOB_NUMBER_PREFIX) return fromNumber;

  const locationType = item.locationType ?? (item.sez && !item.cfs ? "sez" : "cfs");
  const stored = (locationType === "sez" ? item.sez : item.cfs)?.trim() ?? "";
  if (!stored) return fromNumber ?? IMPORT_JOB_NUMBER_PREFIX;
  const lower = stored.toLowerCase();
  const storedCode = lower.split(/\s*[-–|]\s*/)[0]?.trim() ?? lower;
  const list = locationType === "sez" ? sezList : cfsList;
  const match = list.find((entry) => {
    const code = (entry.code ?? "").trim().toLowerCase();
    const name = (entry.name ?? "").trim().toLowerCase();
    return lower === code || lower === name || storedCode === code;
  });
  return match
    ? getImportJobPrefixForZone(match.code, match.name)
    : getImportJobPrefixForZone(stored, stored);
}
