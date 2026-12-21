/**
 * Copy production Firestore collections into their `dev_` duplicates.
 *
 * Production collections are only READ. Writes go exclusively to collections
 * whose name starts with `dev_` (hard guard below), keeping every document id
 * and field (Timestamps included) unchanged.
 *
 * Usage (from project root, with .env.local present):
 *   npm run db:copy-to-dev -- --dry-run          # show counts only, write nothing
 *   npm run db:copy-to-dev                       # copy into empty dev_ collections
 *   npm run db:copy-to-dev -- --overwrite        # refresh: overwrite same-id dev docs
 *   npm run db:copy-to-dev -- --overwrite --clean  # wipe dev_ collection first, then copy
 *   npm run db:copy-to-dev -- --only=users,cfs   # limit to some collections
 *
 * Storage files are NOT copied: copied jobs keep pointing at the production
 * attachments (read-only in dev mode — see canDeleteStoragePath).
 */

import "./loadEnvLocal";

import { initializeApp } from "firebase/app";
import {
  collection,
  doc,
  documentId,
  getCountFromServer,
  getDocsFromServer,
  initializeFirestore,
  limit,
  memoryLocalCache,
  orderBy,
  query,
  startAfter,
  writeBatch,
  type DocumentData,
  type Firestore,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from "firebase/firestore";
import { DEV_COLLECTION_PREFIX } from "../lib/firebaseEnv";
import { signInScriptAdmin } from "./scriptAuth";

/**
 * Every top-level collection the app uses (lib/** col("...") calls), except
 * users: dev_users holds the dev login profiles and is managed by the Cloud
 * Functions (Users page / `npm run auth:migrate`), so it is never overwritten.
 */
const COLLECTIONS = [
  "configurations",
  "cfs",
  "sez",
  "kyc",
  "counters",
  "stats",
  "notepad",
  "freightForward",
];

const PAGE_SIZE = 300;
const BATCH_LIMIT = 400;

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const overwrite = args.includes("--overwrite");
const clean = args.includes("--clean");
const onlyArg = args.find((arg) => arg.startsWith("--only="));
const only = onlyArg
  ? onlyArg
      .slice("--only=".length)
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean)
  : null;

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

function devName(source: string) {
  return `${DEV_COLLECTION_PREFIX}${source}`;
}

function assertDevTarget(name: string) {
  if (!name.startsWith(DEV_COLLECTION_PREFIX)) {
    throw new Error(`Refusing to write to "${name}": not a ${DEV_COLLECTION_PREFIX} collection.`);
  }
}

async function countDocs(db: Firestore, name: string) {
  return (await getCountFromServer(collection(db, name))).data().count;
}

async function forEachPage(
  db: Firestore,
  name: string,
  handle: (docs: QueryDocumentSnapshot<DocumentData>[]) => Promise<void>
) {
  const ref = collection(db, name);
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  while (true) {
    const snap: QuerySnapshot<DocumentData> = await getDocsFromServer(
      cursor
        ? query(ref, orderBy(documentId()), startAfter(cursor), limit(PAGE_SIZE))
        : query(ref, orderBy(documentId()), limit(PAGE_SIZE))
    );
    if (snap.empty) break;
    await handle(snap.docs);
    cursor = snap.docs[snap.docs.length - 1];
    if (snap.size < PAGE_SIZE) break;
  }
}

async function clearDevCollection(db: Firestore, target: string) {
  assertDevTarget(target);
  let deleted = 0;
  // Re-query from the start each round, since we delete what we read.
  while (true) {
    const snap = await getDocsFromServer(
      query(collection(db, target), orderBy(documentId()), limit(BATCH_LIMIT))
    );
    if (snap.empty) break;
    const batch = writeBatch(db);
    snap.docs.forEach((docSnap) => batch.delete(doc(db, target, docSnap.id)));
    await batch.commit();
    deleted += snap.size;
  }
  return deleted;
}

async function copyCollection(db: Firestore, source: string) {
  const target = devName(source);
  assertDevTarget(target);
  if (source.startsWith(DEV_COLLECTION_PREFIX)) {
    throw new Error(`Source "${source}" is already a dev collection.`);
  }

  const sourceCount = await countDocs(db, source);
  const targetCount = await countDocs(db, target);
  console.log(`\n${source} (${sourceCount} docs) → ${target} (${targetCount} docs now)`);

  if (dryRun) {
    console.log("  dry run: nothing written");
    return;
  }
  if (targetCount > 0 && !overwrite) {
    console.log("  skipped: target already has data (pass --overwrite to refresh)");
    return;
  }
  if (clean && targetCount > 0) {
    console.log(`  cleaned ${await clearDevCollection(db, target)} existing dev docs`);
  }

  let copied = 0;
  await forEachPage(db, source, async (docs) => {
    for (let i = 0; i < docs.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      docs.slice(i, i + BATCH_LIMIT).forEach((docSnap) => {
        batch.set(doc(db, target, docSnap.id), docSnap.data());
      });
      await batch.commit();
    }
    copied += docs.length;
    process.stdout.write(`  copied ${copied}/${sourceCount}\r`);
  });

  const finalCount = await countDocs(db, target);
  const ok = finalCount >= sourceCount;
  console.log(
    `  copied ${copied} docs; ${target} now has ${finalCount} ${ok ? "✓" : "⚠ fewer than source!"}`
  );
}

async function main() {
  const missing = Object.entries(firebaseConfig)
    .filter(([, value]) => !value?.trim())
    .map(([key]) => key);
  if (missing.length) {
    throw new Error(`Missing Firebase config (${missing.join(", ")}). Check .env.local.`);
  }

  const unknown = only?.filter((name) => !COLLECTIONS.includes(name)) ?? [];
  if (unknown.length) {
    throw new Error(`Unknown collection(s): ${unknown.join(", ")}. Known: ${COLLECTIONS.join(", ")}`);
  }

  const app = initializeApp(firebaseConfig);
  const db = initializeFirestore(app, { localCache: memoryLocalCache() });
  await signInScriptAdmin(app);

  console.log(
    `Project: ${firebaseConfig.projectId}${dryRun ? "  [DRY RUN]" : ""}${
      overwrite ? "  [OVERWRITE]" : ""
    }${clean ? "  [CLEAN]" : ""}`
  );
  for (const name of only ?? COLLECTIONS) {
    await copyCollection(db, name);
  }
  console.log("\nDone. Production collections were only read.");
  process.exit(0);
}

main().catch((error) => {
  console.error("\nCopy failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
