/**
 * Repair createdAt / updatedAt fields that were stored as the broken map
 * `{ _methodName: "serverTimestamp" }` (old stripUndefined bug, now fixed).
 *
 * The real values come from Firestore's own document metadata on the
 * PRODUCTION collections (read-only REST call): createTime → createdAt,
 * updateTime → updatedAt. Only the broken fields are written; every other
 * field and every healthy document is left untouched.
 *
 * Usage (from project root, with .env.local present):
 *   npm run db:repair-timestamps -- --dry-run                 # dev_ collections, report only
 *   npm run db:repair-timestamps                              # fix dev_ collections
 *   npm run db:repair-timestamps -- --target=prod --dry-run   # production, report only
 *   npm run db:repair-timestamps -- --target=prod --yes-prod  # fix production
 */

import "./loadEnvLocal";

import { initializeApp } from "firebase/app";
import {
  collection,
  doc,
  getDocsFromServer,
  initializeFirestore,
  memoryLocalCache,
  Timestamp,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { DEV_COLLECTION_PREFIX } from "../lib/firebaseEnv";
import { signInScriptAdmin } from "./scriptAuth";

const COLLECTIONS = ["freightForward", "notepad"];
const FIELDS = ["createdAt", "updatedAt"] as const;
const BATCH_LIMIT = 400;

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const target = args.find((arg) => arg.startsWith("--target="))?.split("=")[1] ?? "dev";
const yesProd = args.includes("--yes-prod");

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "";
const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "";

type Meta = { createTime: string; updateTime: string };

function isBrokenSentinel(value: unknown) {
  return (
    typeof value === "object" &&
    value !== null &&
    !(value instanceof Timestamp) &&
    typeof (value as { _methodName?: unknown })._methodName === "string"
  );
}

/** Firestore's own create/update time per document of a production collection. */
async function fetchProdMetadata(name: string) {
  const meta = new Map<string, Meta>();
  let pageToken = "";
  do {
    const url = new URL(
      `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${name}`
    );
    url.searchParams.set("pageSize", "300");
    url.searchParams.set("mask.fieldPaths", "createdAt"); // tiny payload; we only need metadata
    url.searchParams.set("key", apiKey);
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const response = await fetch(url);
    const body = (await response.json()) as {
      documents?: { name: string; createTime: string; updateTime: string }[];
      nextPageToken?: string;
      error?: { message?: string };
    };
    if (!response.ok || body.error) {
      throw new Error(`Metadata read failed for ${name}: ${body.error?.message ?? response.status}`);
    }
    for (const entry of body.documents ?? []) {
      meta.set(entry.name.split("/").pop() ?? "", {
        createTime: entry.createTime,
        updateTime: entry.updateTime,
      });
    }
    pageToken = body.nextPageToken ?? "";
  } while (pageToken);
  return meta;
}

function firstTimelineTime(data: DocumentData): Timestamp | null {
  const first = Array.isArray(data.statusTimeline) ? data.statusTimeline[0] : null;
  return first?.updatedAt instanceof Timestamp ? first.updatedAt : null;
}

async function main() {
  if (!projectId || !apiKey) throw new Error("Missing Firebase config. Check .env.local.");
  if (target !== "dev" && target !== "prod") throw new Error(`Unknown --target=${target}`);
  if (target === "prod" && !dryRun && !yesProd) {
    throw new Error("Writing to production needs --yes-prod (run with --dry-run first).");
  }

  const app = initializeApp({ apiKey, projectId, appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID });
  const db = initializeFirestore(app, { localCache: memoryLocalCache() });
  await signInScriptAdmin(app);
  console.log(`Project: ${projectId}  target: ${target}${dryRun ? "  [DRY RUN]" : ""}`);

  for (const name of COLLECTIONS) {
    const targetName = target === "dev" ? `${DEV_COLLECTION_PREFIX}${name}` : name;
    // Metadata is always read from production first (before any write).
    const meta = await fetchProdMetadata(name);
    const snap = await getDocsFromServer(collection(db, targetName));

    const fixes: { id: string; patch: Record<string, Timestamp> }[] = [];
    let fallback = 0;
    let maxTimelineDriftMs = 0;
    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      const broken = FIELDS.filter((field) => isBrokenSentinel(data[field]));
      if (!broken.length) continue;

      const info = meta.get(docSnap.id);
      const timeline = firstTimelineTime(data);
      const created = info
        ? Timestamp.fromDate(new Date(info.createTime))
        : timeline ?? Timestamp.now();
      const updated = info ? Timestamp.fromDate(new Date(info.updateTime)) : created;
      if (!info) fallback += 1;
      if (info && timeline) {
        maxTimelineDriftMs = Math.max(
          maxTimelineDriftMs,
          Math.abs(created.toMillis() - timeline.toMillis())
        );
      }

      const patch: Record<string, Timestamp> = {};
      if (broken.includes("createdAt")) patch.createdAt = created;
      if (broken.includes("updatedAt")) patch.updatedAt = updated;
      fixes.push({ id: docSnap.id, patch });
    }

    const createdCount = fixes.filter((fix) => fix.patch.createdAt).length;
    const updatedCount = fixes.filter((fix) => fix.patch.updatedAt).length;
    console.log(
      `\n${targetName}: ${snap.size} docs, ${fixes.length} to repair ` +
        `(createdAt ${createdCount}, updatedAt ${updatedCount}); ` +
        `no metadata (timeline fallback): ${fallback}; ` +
        `max createTime vs first timeline entry: ${Math.round(maxTimelineDriftMs / 1000)}s`
    );
    fixes.slice(0, 3).forEach((fix) =>
      console.log(
        `  e.g. ${fix.id}: ` +
          Object.entries(fix.patch)
            .map(([key, value]) => `${key}=${value.toDate().toISOString()}`)
            .join(", ")
      )
    );

    if (dryRun || !fixes.length) continue;
    for (let i = 0; i < fixes.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      fixes.slice(i, i + BATCH_LIMIT).forEach((fix) =>
        batch.update(doc(db, targetName, fix.id), fix.patch)
      );
      await batch.commit();
    }
    console.log(`  repaired ${fixes.length} docs`);
  }
  process.exit(0);
}

main().catch((error) => {
  console.error("\nRepair failed:", error instanceof Error ? error.message : error, (error as { cause?: unknown })?.cause ?? "");
  process.exit(1);
});
