import {
  FreightForward,
  ImportBoeChecklist,
  ImportBoeFilingStatus,
} from "@/types/freightForward";
import { hasNamedAttachment } from "@/lib/import/attachments";
import { isImportWorklistJob } from "@/lib/import/linerWorkflow";

export type ImportBoeInCard =
  | "inProcess"
  | "pendingChecklist"
  | "inwardPending"
  | "unfiledBoe"
  | "filedBoe"
  | "completed";

export const BOE_CHECKLIST_ITEMS: {
  key: keyof ImportBoeChecklist;
  label: string;
}[] = [
  { key: "docReceived", label: "Doc received" },
  { key: "checklist", label: "Checklist" },
  { key: "clientConfirmation", label: "Client confirmation" },
  { key: "customsConfirmation", label: "Customs confirmation" },
];

/** IGM inward is tracked as its own Z type section (stored on importBoeChecklist.igmInward). */
export function isBoeIgmInwardDone(item: FreightForward) {
  return item.importBoeChecklist?.igmInward === true;
}

/** Checklist + IGM inward both done — BOE can be filed. */
export function isBoeReadyToFile(item: FreightForward) {
  return isBoeChecklistComplete(item) && isBoeIgmInwardDone(item);
}

export function isBoeChecklistComplete(item: FreightForward) {
  const checklist = item.importBoeChecklist ?? {};
  const itemsDone = BOE_CHECKLIST_ITEMS.every(
    (entry) => checklist[entry.key] === true
  );
  return itemsDone && hasNamedAttachment(item.importBoeChecklistAttachment);
}

export function getBoeFilingStatus(item: FreightForward): ImportBoeFilingStatus {
  return item.importBoeFilingStatus === "filed" ? "filed" : "unfiled";
}

export function isImportBoeInCompleted(item: FreightForward) {
  return item.importBoeInCompleted === true;
}

export function matchesImportBoeInCard(
  item: FreightForward,
  card: ImportBoeInCard
) {
  const completed = isImportBoeInCompleted(item);
  const checklistDone = isBoeChecklistComplete(item);
  const igmInwardDone = isBoeIgmInwardDone(item);
  const filed = getBoeFilingStatus(item) === "filed";

  switch (card) {
    case "inProcess":
      return !completed;
    case "pendingChecklist":
      return !completed && !checklistDone;
    case "inwardPending":
      return !completed && !igmInwardDone;
    case "unfiledBoe":
      return !completed && checklistDone && igmInwardDone && !filed;
    case "filedBoe":
      return !completed && filed;
    case "completed":
      return completed;
  }
}

export function computeImportBoeInCounts(records: FreightForward[]) {
  const completed = records.filter(isImportBoeInCompleted).length;
  return {
    inProcess: records.length - completed,
    pendingChecklist: records.filter((item) =>
      matchesImportBoeInCard(item, "pendingChecklist")
    ).length,
    inwardPending: records.filter((item) =>
      matchesImportBoeInCard(item, "inwardPending")
    ).length,
    unfiledBoe: records.filter((item) =>
      matchesImportBoeInCard(item, "unfiledBoe")
    ).length,
    filedBoe: records.filter((item) =>
      matchesImportBoeInCard(item, "filedBoe")
    ).length,
    completed,
    incomplete: records.length - completed,
  };
}

/** All active import jobs — BOE In runs in parallel with Liner. */
export function getImportBoeInRecords(records: FreightForward[]) {
  return records.filter(isImportWorklistJob);
}
