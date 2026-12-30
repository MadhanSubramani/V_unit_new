import {
  FreightForward,
  ImportBoeChecklist,
  ImportBoeFilingStatus,
  ImportInwardBoeEntry,
} from "@/types/freightForward";
import { alignBoeEntries, getBoeHblNumbers, newBoeCardId } from "@/lib/import/boeCards";
import { normalizeAttachments } from "@/lib/import/attachments";
import { isImportWorklistJob } from "@/lib/import/linerWorkflow";

export type ImportBoeInCard =
  | "inProcess"
  | "docsPending"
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

/**
 * "Pre allot" (Z type → Checklist → Doc received). New files are stored in
 * importCommercialInvoiceAttachment; jobs saved before Invoice and Packing
 * list were merged may also have files in importPackingListAttachment.
 */
export function getImportPreAllotDocs(item: FreightForward) {
  return [
    ...normalizeAttachments(item.importCommercialInvoiceAttachment),
    ...normalizeAttachments(item.importPackingListAttachment),
  ];
}

export function hasImportPreAllot(item: FreightForward) {
  return getImportPreAllotDocs(item).length > 0;
}

/** Until the Pre allot is uploaded and "Doc received" is ticked; both are needed. */
export function isBoeDocsPending(item: FreightForward) {
  return item.importBoeChecklist?.docReceived !== true || !hasImportPreAllot(item);
}

/** IGM inward is tracked as its own Z type section (stored on importBoeChecklist.igmInward). */
export function isBoeIgmInwardDone(item: FreightForward) {
  return item.importBoeChecklist?.igmInward === true;
}

/** All checklist checkboxes ticked (required before filing). */
export function isBoeChecklistAllItemsDone(item: FreightForward) {
  const checklist = item.importBoeChecklist ?? {};
  return BOE_CHECKLIST_ITEMS.every((entry) => checklist[entry.key] === true);
}

/** All checklist items + IGM inward — BOE can be filed. */
export function isBoeReadyToFile(item: FreightForward) {
  return isBoeChecklistAllItemsDone(item) && isBoeIgmInwardDone(item);
}

/**
 * Checklist stage is done once the "Checklist" checkbox is ticked (saved on
 * tick). The job then moves from Pending Checklist to Inward Pending.
 */
export function isBoeChecklistComplete(item: FreightForward) {
  return item.importBoeChecklist?.checklist === true;
}

export function getBoeFilingStatus(item: FreightForward): ImportBoeFilingStatus {
  return item.importBoeFilingStatus === "filed" ? "filed" : "unfiled";
}

/** Saved inward BOEs. Jobs saved before per-HBL cards have one, on the job itself. */
function getStoredInwardBoeEntries(item: FreightForward): ImportInwardBoeEntry[] {
  if (item.importInwardBoeEntries?.length) return item.importInwardBoeEntries;
  if (!item.inwardBoeNo?.trim()) return [];
  return [
    {
      id: "z-1",
      boeNo: item.inwardBoeNo,
      boeDate: item.inwardBoeDate ?? "",
      clearance: item.importBoeClearanceStatus ?? "rms",
      completed: item.importBoeInCompleted === true,
    },
  ];
}

/** One inward BOE card per HBL, saved values filled in. */
export function getImportInwardBoeCards(item: FreightForward): ImportInwardBoeEntry[] {
  const stored = getStoredInwardBoeEntries(item);
  const { slots } = alignBoeEntries(getBoeHblNumbers(item), stored);
  const taken = new Set(stored.map((entry) => entry.id));
  return slots.map(({ hblNumber, entry }, index) =>
    entry
      ? { ...entry, hblNumber }
      : {
          id: newBoeCardId("z", index, taken),
          hblNumber,
          boeNo: "",
          boeDate: "",
          clearance: "rms",
          completed: false,
        }
  );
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
    // Sequential stages — a job sits in exactly one card at a time:
    // Docs Pending → Pending Checklist → Inward Pending → Unfiled BOE → Filed BOE → Completed
    case "docsPending":
      return !completed && !filed && !checklistDone && isBoeDocsPending(item);
    case "pendingChecklist":
      return !completed && !filed && !checklistDone && !isBoeDocsPending(item);
    case "inwardPending":
      return !completed && !filed && checklistDone && !igmInwardDone;
    case "unfiledBoe":
      return !completed && !filed && checklistDone && igmInwardDone;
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
    docsPending: records.filter((item) =>
      matchesImportBoeInCard(item, "docsPending")
    ).length,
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
