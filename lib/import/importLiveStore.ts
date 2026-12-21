"use client";

import { useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import {
  collection,
  onSnapshot,
  query,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { col } from "@/lib/firebaseEnv";
import { normalizeEtaSort } from "@/lib/freightForward/etaSort";
import { buildFreightSearchIndex } from "@/lib/freightForward/searchIndex";
import { FreightForward } from "@/types/freightForward";

/**
 * One shared real-time listener on all Import jobs (`useForImport == true`).
 *
 * - Every Import page reads from it, so a change saved by any user shows up on
 *   every open screen within a second or two, without reloading.
 * - With the persistent Firestore cache, re-opening the app reads from the
 *   browser first and only downloads jobs that changed.
 * - Unchanged jobs keep the same object identity between updates, so expanded
 *   rows and their draft forms are not disturbed by unrelated changes.
 */

type LiveState = {
  records: FreightForward[];
  ready: boolean;
  error: string | null;
};

const EMPTY: LiveState = { records: [], ready: false, error: null };
/** Keep listening this long after the last page unsubscribes (page-to-page navigation). */
const IDLE_STOP_MS = 5 * 60_000;

let state: LiveState = EMPTY;
let unsubscribe: Unsubscribe | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
const byId = new Map<string, FreightForward>();
const subscribers = new Set<() => void>();

function emit() {
  subscribers.forEach((notify) => notify());
}

function toRecord(docSnap: QueryDocumentSnapshot<DocumentData>): FreightForward {
  const item = { id: docSnap.id, ...(docSnap.data() as Omit<FreightForward, "id">) };
  return item.searchText ? item : { ...item, ...buildFreightSearchIndex(item) };
}

/** Same order getImportLinerRecords() has always returned: ETA, then job number. */
function sortImportLiner(records: FreightForward[]) {
  return records.sort((a, b) => {
    const etaCompare = normalizeEtaSort(a.eta).localeCompare(normalizeEtaSort(b.eta));
    return etaCompare || (a.jobNumber ?? "").localeCompare(b.jobNumber ?? "");
  });
}

function start() {
  if (unsubscribe) return;
  const importJobs = query(
    collection(db, col("freightForward")),
    where("useForImport", "==", true)
  );
  unsubscribe = onSnapshot(
    importJobs,
    (snapshot) => {
      for (const change of snapshot.docChanges()) {
        if (change.type === "removed") byId.delete(change.doc.id);
        else byId.set(change.doc.id, toRecord(change.doc));
      }
      state = {
        records: sortImportLiner([...byId.values()].filter((item) => !item.isDeleted)),
        ready: true,
        error: null,
      };
      emit();
    },
    (error) => {
      console.error("Import live listener failed:", error);
      unsubscribe = null;
      byId.clear();
      state = { records: [], ready: true, error: error.message || "Unable to load Import jobs." };
      emit();
    }
  );
}

function stop() {
  unsubscribe?.();
  unsubscribe = null;
  byId.clear();
  state = EMPTY;
}

function subscribe(notify: () => void) {
  subscribers.add(notify);
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  // A failed listener is retried when a page subscribes again.
  if (state.error) state = EMPTY;
  start();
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

const getSnapshot = () => state;
const getServerSnapshot = () => EMPTY;

/** Latest live Import jobs if the listener is running and healthy, else null. */
export function getLiveImportRecordsIfReady(): FreightForward[] | null {
  return unsubscribe && state.ready && !state.error ? state.records : null;
}

/**
 * Live Import jobs for a page.
 *
 * `records` / `setRecords` behave like the page's old local state: pages can
 * still patch a job right after saving it, and every live update from
 * Firestore (from this user or anyone else) replaces the list again.
 */
export function useLiveImportRecords<T extends FreightForward = FreightForward>(
  select?: (items: FreightForward[]) => T[]
): {
  records: T[];
  setRecords: Dispatch<SetStateAction<T[]>>;
  loading: boolean;
  loadError: string | null;
} {
  const live = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [records, setRecords] = useState<T[]>([]);
  const [syncedFrom, setSyncedFrom] = useState<FreightForward[] | null>(null);

  // Adopt each new live snapshot (React "adjust state on prop change" pattern).
  if (live.ready && live.records !== syncedFrom) {
    setSyncedFrom(live.records);
    setRecords(select ? select(live.records) : (live.records as T[]));
  }

  return { records, setRecords, loading: !live.ready, loadError: live.error };
}
