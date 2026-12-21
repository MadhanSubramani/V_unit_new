/**
 * Bulk-move Import Liner jobs from DO "Received" to DO "Completed" when the
 * chosen date is before a cut-off.
 *
 * Writes exactly what the app writes when a user clicks DO → Completed:
 *   importDoStatus = "completed", one importWorkflowTimeline entry
 *   { section: "do", status: "completed", updatedBy, updatedAt },
 *   importCompleted (recomputed; unchanged for these jobs), updatedBy, updatedAt.
 * Nothing else on the job changes. It skips the app's "DO invoice file
 * required" check on purpose (bulk close-out of older jobs).
 *
 * Picks jobs that are: in Import (useForImport), not in trash, DO status
 * "received" (or legacy "eod", which the app shows as Received), and
 *   --by=eta         ETA (etaSort / eta) before --before
 *   --by=doReceived  date DO was marked Received (last timeline entry) before --before
 *
 * Usage (from project root, with .env.local present):
 *   npm run import:complete-do -- --by=eta --before=2026-11-30 --dry-run                  # dev_, report only
 *   npm run import:complete-do -- --by=eta --before=2026-11-30                            # dev_, write
 *   npm run import:complete-do -- --by=eta --before=2026-11-30 --target=prod --dry-run    # prod, report only
 *   npm run import:complete-do -- --by=eta --before=2026-11-30 --target=prod --yes-prod   # prod, write
 * Add --inclusive to include jobs dated exactly on the cut-off day.
 * Set SCRIPT_ADMIN_USERNAME / SCRIPT_ADMIN_PASSWORD to sign in; the username is
 * recorded as updatedBy (otherwise "bulk-update").
 */

import "./loadEnvLocal";

import { writeFileSync } from "node:fs";
import { initializeApp } from "firebase/app";
import {
  collection,
  doc,
  getDocsFromServer,
  initializeFirestore,
  memoryLocalCache,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { DEV_COLLECTION_PREFIX } from "../lib/firebaseEnv";
import { signInScriptAdmin } from "./scriptAuth";

const BATCH_LIMIT = 400;

const args = process.argv.slice(2);
const flag = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1];
const dryRun = args.includes("--dry-run");
const yesProd = args.includes("--yes-prod");
const inclusive = args.includes("--inclusive");
const target = flag("target") ?? "dev";
const by = flag("by");
const before = flag("before") ?? "";

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "";
const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "";

function day(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString().slice(0, 10);
  if (typeof value === "string") return value.trim().slice(0, 10);
  return "";
}

/** When DO was last set to Received (or legacy EOD), from the workflow timeline. */
function doReceivedDay(data: DocumentData): string {
  const entries = Array.isArray(data.importWorkflowTimeline) ? data.importWorkflowTimeline : [];
  const received = entries.filter(
    (entry: DocumentData) =>
      entry?.section === "do" && (entry.status === "received" || entry.status === "eod")
  );
  return received.length ? day(received[received.length - 1].updatedAt) : "";
}

function pickDay(data: DocumentData): string {
  return by === "eta" ? day(data.etaSort) || day(data.eta) : doReceivedDay(data);
}

async function main() {
  if (!projectId || !apiKey) throw new Error("Missing Firebase config. Check .env.local.");
  if (target !== "dev" && target !== "prod") throw new Error(`Unknown --target=${target}`);
  if (by !== "eta" && by !== "doReceived") {
    throw new Error("Pass --by=eta or --by=doReceived (which date to compare).");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(before)) throw new Error("Pass --before=YYYY-MM-DD.");
  if (target === "prod" && !dryRun && !yesProd) {
    throw new Error("Writing to production needs --yes-prod (run with --dry-run first).");
  }

  const app = initializeApp({ apiKey, projectId, appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID });
  const db = initializeFirestore(app, { localCache: memoryLocalCache() });
  await signInScriptAdmin(app);
  const updatedBy = process.env.SCRIPT_ADMIN_USERNAME?.trim() || "bulk-update";

  const name = target === "dev" ? `${DEV_COLLECTION_PREFIX}freightForward` : "freightForward";
  console.log(
    `Project: ${projectId}  collection: ${name}  rule: ${by} ${inclusive ? "<=" : "<"} ${before}` +
      `  updatedBy: ${updatedBy}${dryRun ? "  [DRY RUN]" : ""}`
  );

  const snap = await getDocsFromServer(
    query(collection(db, name), where("importDoStatus", "in", ["received", "eod"]))
  );

  const picked: { id: string; job: string; date: string; data: DocumentData }[] = [];
  let skippedInactive = 0;
  let skippedNoDate = 0;
  let skippedLater = 0;
  for (const docSnap of snap.docs) {
    const data = docSnap.data();
    if (!data.useForImport || data.isDeleted) {
      skippedInactive += 1;
      continue;
    }
    const date = pickDay(data);
    if (!date) {
      skippedNoDate += 1;
      continue;
    }
    if (inclusive ? date > before : date >= before) {
      skippedLater += 1;
      continue;
    }
    picked.push({
      id: docSnap.id,
      job: String(data.importJobNumber || data.jobNumber || docSnap.id),
      date,
      data,
    });
  }
  picked.sort((a, b) => a.date.localeCompare(b.date) || a.job.localeCompare(b.job));

  console.log(
    `\nDO Received/EOD: ${snap.size}  → to complete: ${picked.length}` +
      `  (skipped: trash/not-import ${skippedInactive}, no ${by} date ${skippedNoDate}, on/after cut-off ${skippedLater})`
  );
  console.log(
    `Without DO invoice attachment: ${picked.filter((p) => !p.data.importDoInvoiceAttachment).length}`
  );
  if (picked.length) {
    console.log(`Date range: ${picked[0].date} → ${picked[picked.length - 1].date}`);
    console.log(`Jobs: ${picked.map((p) => p.job).join(", ")}`);
  }

  const reportPath = `bulkCompleteImportDo-${target}-${dryRun ? "dryrun" : "applied"}-${Date.now()}.json`;
  writeFileSync(
    reportPath,
    JSON.stringify(
      picked.map((p) => ({
        id: p.id,
        job: p.job,
        [by]: p.date,
        previousDoStatus: p.data.importDoStatus,
        hasInvoice: Boolean(p.data.importDoInvoiceAttachment),
      })),
      null,
      2
    )
  );
  console.log(`Report: ${reportPath}`);

  if (dryRun || !picked.length) {
    process.exit(0);
  }

  const now = Timestamp.now();
  for (let i = 0; i < picked.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db);
    for (const { id, data } of picked.slice(i, i + BATCH_LIMIT)) {
      const movementCompleted =
        data.importMovementStatus === "completed" ||
        (Array.isArray(data.statusTimeline) &&
          data.statusTimeline.some((entry: DocumentData) => entry?.status === "momentum"));
      batch.update(doc(db, name, id), {
        importDoStatus: "completed",
        importCompleted: movementCompleted && data.importIgmStatus === "inward",
        importWorkflowTimeline: [
          ...(Array.isArray(data.importWorkflowTimeline) ? data.importWorkflowTimeline : []),
          { section: "do", status: "completed", updatedBy, updatedAt: now },
        ],
        updatedBy,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    console.log(`  committed ${Math.min(i + BATCH_LIMIT, picked.length)}/${picked.length}`);
  }
  console.log(`\nDone: ${picked.length} jobs moved to DO Completed.`);
  process.exit(0);
}

main().catch((error) => {
  console.error("\nBulk DO complete failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
