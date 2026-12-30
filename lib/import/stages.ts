import { FreightForward } from "@/types/freightForward";
import type { ImportModuleKey } from "@/types/importRoles";
import { isImportLinerCompleted } from "@/lib/import/linerWorkflow";
import { isImportBoeInCompleted } from "@/lib/import/boeInWorkflow";
import { isImportTransportCompleted } from "@/lib/import/transportWorkflow";
import {
  canUnlockImportEwaySection,
  isImportBoeOutDispatched,
} from "@/lib/import/boeOutWorkflow";
import { isImportAccountsCompleted } from "@/lib/import/accountsWorkflow";
import { isImportBookingCreated } from "@/lib/import/bookingWorkflow";

export type ImportStageKey =
  | "liner"
  | "ztype"
  | "transport"
  | "ttype"
  | "inout"
  | "accounts";

/**
 * The six Import stages in order, used for progress bars and the Home page.
 * Completion rules stay in each stage's workflow file; T type BE is done once
 * its duty is final, which is what unlocks In & Out.
 */
export const IMPORT_STAGES: {
  key: ImportStageKey;
  label: string;
  href: string;
  isDone: (item: FreightForward) => boolean;
}[] = [
  { key: "liner", label: "Liner", href: "/import/liner", isDone: isImportLinerCompleted },
  { key: "ztype", label: "Z type BE", href: "/import/boe-in", isDone: isImportBoeInCompleted },
  { key: "transport", label: "Transport", href: "/import/transport", isDone: isImportTransportCompleted },
  {
    key: "ttype",
    label: "T type BE",
    href: "/import/boe-out",
    isDone: (item) => canUnlockImportEwaySection(item) || isImportBoeOutDispatched(item),
  },
  { key: "inout", label: "In & Out", href: "/import/in-out", isDone: isImportBoeOutDispatched },
  { key: "accounts", label: "Accounts", href: "/import/accounts", isDone: isImportAccountsCompleted },
];

export function getImportStageProgress(item: FreightForward) {
  // A finished job counts as fully done, whatever its older stage fields say.
  const finished = isImportAccountsCompleted(item);
  return IMPORT_STAGES.map(({ key, label, isDone }) => ({
    key,
    label,
    done: finished || isDone(item),
  }));
}

/** First stage that is still open, or undefined when the job is finished. */
export function getNextImportStage(item: FreightForward) {
  return getImportStageProgress(item).find((stage) => !stage.done);
}

/** Is this job finished from the point of view of one Import page? */
export function isImportModuleDone(item: FreightForward, module: ImportModuleKey) {
  if (module === "bookings") return isImportBookingCreated(item);
  const stage = IMPORT_STAGES.find((entry) => entry.key === module);
  return stage ? stage.isDone(item) : isImportAccountsCompleted(item);
}
