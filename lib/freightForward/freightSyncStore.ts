/**
 * One shared, incrementally-synced copy of the freightForward collection.
 *
 * Why: Freight Forward and Import filter, search and sort in the browser over
 * every job. Downloading every job on each visit cost ~10 MB and several
 * seconds per page open. This store keeps the jobs in IndexedDB and only asks
 * Firestore for jobs whose `updatedAt` changed since the last sync.
 *
 * - First visit in a browser: one full download (same as before), saved locally.
 * - Later visits: jobs come from IndexedDB instantly (no reads), then a live
 *   listener on `updatedAt > lastSync` delivers only changed jobs — from this
 *   user or anyone else — in real time.
 * - Safety nets: a 2-read count check catches permanently deleted jobs, a full
 *   re-sync runs in the background once a week (or when SCHEMA changes), and
 *   `markFreightSyncDirty()` + the next read force a server catch-up after this
 *   user's own saves so lists never show pre-save data.
 *
 * Every write to freightForward sets `updatedAt: serverTimestamp()` (the only
 * exceptions only touch fields the app recomputes), which is what makes the
 * incremental query complete.
 */
import {
  collection,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  Timestamp,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe,
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { auth, db } from "@/lib/firebase";
import { col } from "@/lib/firebaseEnv";
import { buildFreightSearchIndex } from "@/lib/freightForward/searchIndex";
import type { FreightForward } from "@/types/freightForward";

/** Bump to force every browser to re-download (e.g. after a data repair script). */
const SCHEMA = 1;
const FULL_RESYNC_MS = 7 * 24 * 60 * 60_000;
/** Re-read a little before the last seen change; duplicates are harmless. */
const OVERLAP_MS = 60_000;
const CHUNK_SIZE = 500;
const IDLE_STOP_MS = 5 * 60_000;
const PERSIST_DEBOUNCE_MS = 1_000;

export type FreightSyncState = {
  /** All jobs, including trashed ones (callers filter as before). */
  records: FreightForward[];
  ready: boolean;
  error: string | null;
};

const EMPTY: FreightSyncState = { records: [], ready: false, error: null };

let state: FreightSyncState = EMPTY;
const byId = new Map<string, FreightForward>();
const subscribers = new Set<() => void>();
let lastSyncMs = 0;
let lastFullMs = 0;
let startPromise: Promise<void> | null = null;
let listener: Unsubscribe | null = null;
let listenerHealthy = false;
let dirty = false;
let fullLoadPromise: Promise<void> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
const pendingPersist = new Set<string>();
const pendingDelete = new Set<string>();
/** Bumped by stop(); async work from an older generation is discarded. */
let generation = 0;

const collectionName = () => col("freightForward");
const ref = () => collection(db, collectionName());

// ── record helpers ──────────────────────────────────────────────────────────

function updatedMsOf(data: { updatedAt?: unknown }): number {
  const value = data.updatedAt;
  return value instanceof Timestamp ? value.toMillis() : 0;
}

function toRecord(docSnap: QueryDocumentSnapshot<DocumentData>): FreightForward {
  const item = { id: docSnap.id, ...(docSnap.data() as Omit<FreightForward, "id">) };
  return item.searchText ? item : { ...item, ...buildFreightSearchIndex(item) };
}

function publish() {
  state = { records: [...byId.values()], ready: true, error: null };
  subscribers.forEach((notify) => notify());
}

function fail(message: string) {
  state = { records: state.records, ready: true, error: message };
  subscribers.forEach((notify) => notify());
}

// ── auth gating ─────────────────────────────────────────────────────────────
// Firestore rules need a signed-in user. Follow the login state so the
// listener is dropped on logout (instead of being rejected with "Missing or
// insufficient permissions") and restarted when someone signs in again.

/** uid the store currently serves; undefined until Auth reports for the first time. */
let authUid: string | null | undefined;
let authHooked = false;

function hookAuth() {
  if (authHooked || typeof window === "undefined") return;
  authHooked = true;
  onAuthStateChanged(auth, (user) => {
    const uid = user?.uid ?? null;
    const previous = authUid;
    authUid = uid;
    if (previous === undefined || previous === uid) return;
    stop();
    subscribers.forEach((notify) => notify());
    if (uid && subscribers.size > 0) void start();
  });
}

const signedIn = () => !!auth.currentUser;

// ── IndexedDB persistence ───────────────────────────────────────────────────

type Meta = { schema: number; lastSyncMs: number; lastFullMs: number };
const DOCS = "docs";
const META = "meta";

function idbAvailable() {
  return typeof indexedDB !== "undefined";
}

function dbName() {
  const project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "app";
  return `vunit-sync-${project}-${collectionName()}`;
}

let idbPromise: Promise<IDBDatabase | null> | null = null;
function openIdb(): Promise<IDBDatabase | null> {
  if (!idbAvailable()) return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    const request = indexedDB.open(dbName(), 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(DOCS)) database.createObjectStore(DOCS);
      if (!database.objectStoreNames.contains(META)) database.createObjectStore(META);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return idbPromise;
}

/** Timestamps lose their class in IndexedDB; store them as tagged tuples. */
function encode(value: unknown): unknown {
  if (value instanceof Timestamp) return { __ts: [value.seconds, value.nanoseconds] };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) out[key] = encode(entry);
    return out;
  }
  return value;
}

function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === "object") {
    const tagged = (value as { __ts?: [number, number] }).__ts;
    if (Array.isArray(tagged) && Object.keys(value).length === 1) {
      return new Timestamp(tagged[0], tagged[1]);
    }
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) out[key] = decode(entry);
    return out;
  }
  return value;
}

async function loadLocal(): Promise<{ meta: Meta; records: FreightForward[] } | null> {
  const database = await openIdb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction([DOCS, META], "readonly");
      const metaReq = tx.objectStore(META).get("meta");
      const docsReq = tx.objectStore(DOCS).getAll();
      tx.oncomplete = () => {
        const meta = metaReq.result as Meta | undefined;
        if (!meta) return resolve(null);
        resolve({
          meta,
          records: (docsReq.result as unknown[]).map((row) => decode(row) as FreightForward),
        });
      };
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeLocal(options: { replaceAll?: boolean } = {}) {
  // Capture everything now: the store may be cleared while IndexedDB opens.
  const ids = options.replaceAll ? [...byId.keys()] : [...pendingPersist];
  const puts: [string, unknown][] = [];
  for (const id of ids) {
    const record = byId.get(id);
    if (record) puts.push([id, encode(record)]);
  }
  const deletes = options.replaceAll ? [] : [...pendingDelete];
  pendingPersist.clear();
  pendingDelete.clear();
  const meta: Meta = { schema: SCHEMA, lastSyncMs, lastFullMs };
  const database = await openIdb();
  if (!database) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = database.transaction([DOCS, META], "readwrite");
      const docs = tx.objectStore(DOCS);
      if (options.replaceAll) docs.clear();
      for (const [id, value] of puts) docs.put(value, id);
      for (const id of deletes) docs.delete(id);
      tx.objectStore(META).put(meta, "meta");
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Save pending changes right away (tab hidden / closing). */
function flushPersist() {
  if (!persistTimer) return;
  clearTimeout(persistTimer);
  persistTimer = null;
  void writeLocal();
}

let flushHooked = false;
function hookFlushOnHide() {
  if (flushHooked || typeof window === "undefined") return;
  flushHooked = true;
  window.addEventListener("pagehide", flushPersist);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPersist();
  });
}

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void writeLocal();
  }, PERSIST_DEBOUNCE_MS);
}

// ── syncing ─────────────────────────────────────────────────────────────────

function applyChanged(docs: QueryDocumentSnapshot<DocumentData>[]) {
  for (const docSnap of docs) {
    const record = toRecord(docSnap);
    byId.set(docSnap.id, record);
    pendingPersist.add(docSnap.id);
    pendingDelete.delete(docSnap.id);
    // Only server-confirmed timestamps move the sync point forward.
    if (!docSnap.metadata.hasPendingWrites) {
      lastSyncMs = Math.max(lastSyncMs, updatedMsOf(record));
    }
  }
}

/** Every job, in chunks (first visit, weekly refresh, or after a missed delete). */
async function fullLoad(): Promise<void> {
  if (fullLoadPromise) return fullLoadPromise;
  const gen = generation;
  fullLoadPromise = (async () => {
    try {
      const fresh = new Map<string, FreightForward>();
      let maxUpdated = 0;
      let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
      for (;;) {
        const snap: QuerySnapshot<DocumentData> = await getDocs(
          query(
            ref(),
            orderBy(documentId()),
            ...(cursor ? [startAfter(cursor)] : []),
            limit(CHUNK_SIZE)
          )
        );
        for (const docSnap of snap.docs) {
          const record = toRecord(docSnap);
          fresh.set(docSnap.id, record);
          maxUpdated = Math.max(maxUpdated, updatedMsOf(record));
        }
        if (snap.docs.length < CHUNK_SIZE) break;
        cursor = snap.docs[snap.docs.length - 1];
      }
      if (gen !== generation) return;
      // Keep any change the live listener delivered while we were reading.
      for (const [id, record] of byId) {
        const loaded = fresh.get(id);
        if (loaded && updatedMsOf(record) > updatedMsOf(loaded)) fresh.set(id, record);
      }
      byId.clear();
      fresh.forEach((record, id) => byId.set(id, record));
      lastSyncMs = Math.max(lastSyncMs, maxUpdated);
      lastFullMs = Date.now();
      publish();
      await writeLocal({ replaceAll: true });
    } finally {
      fullLoadPromise = null;
    }
  })();
  return fullLoadPromise;
}

/** Jobs changed since the last sync, straight from the server. */
async function catchUp(): Promise<void> {
  const since = Timestamp.fromMillis(Math.max(0, lastSyncMs - OVERLAP_MS));
  const snap = await getDocs(query(ref(), where("updatedAt", ">", since)));
  applyChanged(snap.docs);
  publish();
  schedulePersist();
}

/** 2 reads: a different total means a job was permanently deleted elsewhere. */
async function verifyCount() {
  try {
    const total = (await getCountFromServer(ref())).data().count;
    if (total !== byId.size) {
      console.info(`[freightSync] local ${byId.size} vs server ${total} jobs — full re-sync`);
      await fullLoad();
    }
  } catch (error) {
    console.warn("[freightSync] count check failed:", error);
  }
}

function startListener() {
  if (listener) return;
  const gen = generation;
  const since = Timestamp.fromMillis(Math.max(0, lastSyncMs - OVERLAP_MS));
  let first = true;
  listener = onSnapshot(
    query(ref(), where("updatedAt", ">", since)),
    (snapshot) => {
      if (gen !== generation) return;
      listenerHealthy = true;
      const changed: QueryDocumentSnapshot<DocumentData>[] = [];
      for (const change of snapshot.docChanges()) {
        if (change.type === "removed") {
          // Left the query: permanently deleted (or a script moved updatedAt back).
          const id = change.doc.id;
          void getDoc(change.doc.ref)
            .then((latest) => {
              if (gen !== generation) return;
              if (!latest.exists()) {
                byId.delete(id);
                pendingPersist.delete(id);
                pendingDelete.add(id);
                publish();
                schedulePersist();
                flushPersist(); // deletes are rare: save them right away
              }
            })
            .catch(() => undefined);
        } else {
          changed.push(change.doc);
        }
      }
      if (changed.length) {
        applyChanged(changed);
        schedulePersist();
      }
      if (changed.length || first) publish();
      if (first) {
        first = false;
        void verifyCount();
      }
    },
    (error) => {
      listener = null;
      listenerHealthy = false;
      // Signed out / stopped: the rejection is expected, not a failure.
      if (gen !== generation || !signedIn()) return;
      console.error("[freightSync] live listener failed:", error);
      fail(error.message || "Unable to load jobs.");
    }
  );
}

function start(): Promise<void> {
  if (startPromise) return startPromise;
  const gen = generation;
  hookFlushOnHide();
  hookAuth();
  startPromise = (async () => {
    await auth.authStateReady();
    if (gen !== generation) return;
    if (!signedIn()) {
      // Nothing to read until someone signs in; hookAuth() starts us then.
      startPromise = null;
      return;
    }
    const local = await loadLocal();
    if (gen !== generation) return;
    const usable =
      local && local.meta.schema === SCHEMA && local.records.length > 0;
    if (usable) {
      local.records.forEach((record) => record.id && byId.set(record.id, record));
      lastSyncMs = local.meta.lastSyncMs;
      lastFullMs = local.meta.lastFullMs;
      publish(); // instant: jobs from this browser, no reads
      startListener();
      if (Date.now() - lastFullMs > FULL_RESYNC_MS) void fullLoad();
      return;
    }
    await fullLoad();
    if (gen !== generation) return;
    startListener();
  })().catch((error: unknown) => {
    if (gen !== generation) return;
    startPromise = null;
    if (!signedIn()) return; // signed out mid-load: expected
    console.error("[freightSync] start failed:", error);
    fail(error instanceof Error ? error.message : "Unable to load jobs.");
  });
  return startPromise;
}

function stop() {
  generation += 1;
  listener?.();
  listener = null;
  listenerHealthy = false;
  startPromise = null;
  flushPersist();
  byId.clear();
  lastSyncMs = 0;
  lastFullMs = 0;
  dirty = false;
  state = EMPTY;
}

// ── public API ──────────────────────────────────────────────────────────────

/** React-style subscription (keeps the listener alive while anything subscribes). */
export function subscribeFreightSync(notify: () => void) {
  subscribers.add(notify);
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  if (state.error) {
    state = { ...state, error: null };
    startPromise = null;
  }
  void start();
  return () => {
    subscribers.delete(notify);
    if (subscribers.size === 0 && !idleTimer) {
      idleTimer = setTimeout(() => {
        idleTimer = null;
        if (subscribers.size === 0) stop();
      }, IDLE_STOP_MS);
    }
  };
}

export const getFreightSyncState = () => state;
export const getFreightSyncServerState = () => EMPTY;

/** Call after this browser saves a job: the next read checks the server first. */
export function markFreightSyncDirty() {
  dirty = true;
}

/**
 * All jobs (including trashed), current as of now.
 * `fresh: true` always asks the server for changes first (duplicate checks).
 */
export async function getAllFreightRecords(
  options: { fresh?: boolean } = {}
): Promise<FreightForward[]> {
  // Keep the store warm for a while after one-off reads (no subscriber).
  const release = subscribeFreightSync(() => undefined);
  try {
    await start();
    if (!signedIn()) throw new Error("Your session has ended. Please sign in again.");
    if (state.error) throw new Error(state.error);
    if (fullLoadPromise && byId.size === 0) await fullLoadPromise;
    if (options.fresh || dirty || !listenerHealthy) {
      dirty = false;
      await catchUp();
    }
    return state.records;
  } finally {
    release();
  }
}
