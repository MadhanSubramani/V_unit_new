/**
 * Permanently delete the old Z type checklist attachments: the files in Storage
 * and the `importBoeChecklistAttachment` field on the jobs. The app stopped
 * asking for this attachment on 2026-12-30.
 *
 * THIS CANNOT BE UNDONE. Run it with --dry-run first.
 *
 * A file is deleted only when it is in the folder of this field
 * (`import/checklist/`, or `dev/import/checklist/` for files uploaded from dev)
 * and no other field on any job of the same collection points at it. For each job
 * the files go first and then the field, so a run that stops can be repeated. A
 * job whose file could not be deleted, or which changed meanwhile, keeps its field.
 *
 * Only `updatedAt` is changed besides the field, so that browsers get the change;
 * `updatedBy` stays as it was. Trashed jobs are included.
 *
 * Usage (from project root, with .env.local present):
 *   npm run db:remove-checklist-files -- --dry-run                 # dev_, report only
 *   npm run db:remove-checklist-files                              # dev_, delete
 *   npm run db:remove-checklist-files -- --target=prod --dry-run   # prod, report only
 *   npm run db:remove-checklist-files -- --target=prod --yes-prod  # prod, delete
 * Staff also put other documents in this slot. --only=<file.json> (an array of file
 * URLs) deletes just the files on that list; the others stay in Storage and on the job.
 * With --target=dev only files uploaded from dev are deleted; copied jobs just lose
 * the field, because their files belong to production. dev_ needs
 * SCRIPT_ADMIN_USERNAME / SCRIPT_ADMIN_PASSWORD. --limit=N handles only N jobs.
 */

import "./loadEnvLocal";

import { readFileSync, writeFileSync } from "node:fs";
import { initializeApp } from "firebase/app";
import {
  collection,
  deleteField,
  doc,
  getDocsFromServer,
  initializeFirestore,
  memoryLocalCache,
  runTransaction,
  serverTimestamp,
  type DocumentData,
} from "firebase/firestore";
import { deleteObject, getMetadata, getStorage, ref } from "firebase/storage";
import { DEV_COLLECTION_PREFIX, DEV_STORAGE_PREFIX } from "../lib/firebaseEnv";
import { signInScriptAdmin } from "./scriptAuth";

const FIELD = "importBoeChecklistAttachment";
const FOLDER = "import/checklist/";
const PARALLEL = 8;

const args = process.argv.slice(2);
const flag = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1];
const dryRun = args.includes("--dry-run");
const target = flag("target") ?? "dev";
const max = Number(flag("limit") ?? Infinity);
const onlyFile = flag("only");

type Job = { id: string; job: string; value: unknown; urls: string[]; names: string[] };

const errorCode = (error: unknown) => (error as { code?: string })?.code ?? String(error);

function urlsIn(value: unknown): string[] {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value])
    .map((file: DocumentData) => file?.url)
    .filter((url): url is string => typeof url === "string" && Boolean(url.trim()));
}

/** Every Storage path that a value points at, in any field at any depth. */
function pathsIn(value: unknown, pathOf: (url: string) => string | null, out = new Set<string>()) {
  if (typeof value === "string") {
    const path = value.startsWith("http") || value.startsWith("gs://") ? pathOf(value) : null;
    if (path) out.add(path);
  } else if (value && typeof value === "object") {
    Object.values(value).forEach((entry) => pathsIn(entry, pathOf, out));
  }
  return out;
}

async function inParallel<T>(items: T[], work: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    })
  );
}

async function main() {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "";
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "";
  const storageBucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "";
  if (!projectId || !apiKey || !storageBucket) {
    throw new Error("Missing Firebase config. Check .env.local.");
  }
  if (target !== "dev" && target !== "prod") throw new Error(`Unknown --target=${target}`);
  if (!(max > 0)) throw new Error("--limit must be a number above 0.");
  if (target === "prod" && !dryRun && !args.includes("--yes-prod")) {
    throw new Error("Deleting from production needs --yes-prod (run with --dry-run first).");
  }

  const app = initializeApp({
    apiKey,
    projectId,
    storageBucket,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  });
  const db = initializeFirestore(app, { localCache: memoryLocalCache() });
  const storage = getStorage(app);
  storage.maxOperationRetryTime = 20_000;
  await signInScriptAdmin(app);

  const name = target === "dev" ? `${DEV_COLLECTION_PREFIX}freightForward` : "freightForward";
  const folder = target === "dev" ? `${DEV_STORAGE_PREFIX}${FOLDER}` : FOLDER;
  console.log(`Project: ${projectId}  collection: ${name}${dryRun ? "  [DRY RUN]" : "  [DELETE]"}`);

  const pathOf = (url: string) => {
    try {
      const file = ref(storage, url);
      return file.bucket === storageBucket ? file.fullPath : null;
    } catch {
      return null;
    }
  };

  const snap = await getDocsFromServer(collection(db, name));
  const jobs: Job[] = [];
  /** Files that another field of some job points at. */
  const usedElsewhere = new Set<string>();
  for (const docSnap of snap.docs) {
    const { [FIELD]: value, ...rest } = docSnap.data();
    pathsIn(rest, pathOf, usedElsewhere);
    if (value === undefined) continue;
    jobs.push({
      id: docSnap.id,
      job: String(rest.importJobNumber || rest.jobNumber || docSnap.id),
      value,
      urls: urlsIn(value),
      names: (Array.isArray(value) ? value : [value]).map((file) => String(file?.name ?? "")),
    });
  }

  const only = onlyFile
    ? new Set<string>(JSON.parse(readFileSync(onlyFile, "utf8")) as string[])
    : null;
  const files = new Map<string, { status: string; bytes: number }>();
  const kept: { job: string; url: string; why: string }[] = [];
  for (const job of jobs) {
    for (const url of job.urls) {
      const path = pathOf(url);
      if (!path?.startsWith(folder)) kept.push({ job: job.job, url, why: "outside the folder" });
      else if (usedElsewhere.has(path)) kept.push({ job: job.job, url, why: "used elsewhere" });
      else if (only && !only.has(url)) kept.push({ job: job.job, url, why: "not on the list" });
      else files.set(path, { status: "found", bytes: 0 });
    }
  }
  await inParallel([...files.keys()], async (path) => {
    try {
      files.set(path, { status: "found", bytes: (await getMetadata(ref(storage, path))).size });
    } catch (error) {
      files.set(path, { status: errorCode(error), bytes: 0 });
    }
  });

  /** Entries of the field that stay on the job. */
  const restOf = (job: Job) =>
    (Array.isArray(job.value) ? job.value : [job.value]).filter((file) =>
      urlsIn(file).some((url) => !files.has(pathOf(url) ?? ""))
    );
  const work = jobs.filter((job) => restOf(job).length < Math.max(1, job.urls.length));

  const statuses: Record<string, number> = {};
  let bytes = 0;
  for (const file of files.values()) {
    statuses[file.status] = (statuses[file.status] ?? 0) + 1;
    bytes += file.bytes;
  }
  console.log(`Jobs read: ${snap.size}  with the field: ${jobs.length}  to change: ${work.length}`);
  console.log(`Files to delete: ${files.size} (${(bytes / 1048576).toFixed(1)} MB)`, statuses);
  console.log(`Files kept in Storage: ${kept.length}`, kept.map((file) => `${file.job}: ${file.why}`));

  const results: Record<string, string> = {};
  const report = () => {
    const path = `removeChecklistAttachments-${target}-${dryRun ? "dryrun" : "applied"}-${started}.json`;
    writeFileSync(path, JSON.stringify({ jobs, files: [...files], kept, results }, null, 2));
    return path;
  };
  const started = Date.now();
  console.log(`Report: ${report()}`);
  if (dryRun) return;

  await inParallel(work.slice(0, max), async (job) => {
    try {
      for (const url of job.urls) {
        const path = pathOf(url);
        if (!path || !files.has(path)) continue;
        await deleteObject(ref(storage, path)).catch((error) => {
          if (errorCode(error) !== "storage/object-not-found") throw error;
        });
      }
      results[job.id] = await runTransaction(db, async (tx) => {
        const jobRef = doc(db, name, job.id);
        const now = await tx.get(jobRef);
        if (!now.exists()) return "job is gone";
        // By URL: the order of the keys in a file entry differs between two reads.
        if (urlsIn(now.get(FIELD)).join("\n") !== job.urls.join("\n")) return "changed meanwhile, field kept";
        const rest = restOf(job);
        tx.update(jobRef, { [FIELD]: rest.length ? rest : deleteField(), updatedAt: serverTimestamp() });
        return rest.length ? "done, other files stay" : "done";
      });
    } catch (error) {
      results[job.id] = `failed: ${errorCode(error)}`;
    }
  });

  const totals: Record<string, number> = {};
  Object.values(results).forEach((result) => (totals[result] = (totals[result] ?? 0) + 1));
  console.log("Jobs:", totals);
  console.log(`Report: ${report()}`);
  if (Object.keys(totals).some((result) => !result.startsWith("done"))) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error("\nRemoving checklist files failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
