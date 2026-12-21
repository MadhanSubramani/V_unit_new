"use client";

import { useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import {
  getFreightSyncState,
  subscribeFreightSync,
  type FreightSyncState,
} from "@/lib/freightForward/freightSyncStore";
import { normalizeEtaSort } from "@/lib/freightForward/etaSort";
import { FreightForward } from "@/types/freightForward";

/**
 * Live Import jobs (`useForImport == true`, not trashed), derived from the
 * shared freightForward sync store.
 *
 * - Every Import page reads from it, so a change saved by any user shows up on
 *   every open screen within a second or two, without reloading.
 * - Jobs come from this browser's saved copy first; Firestore only sends jobs
 *   that changed since the last visit (see freightSyncStore).
 * - Unchanged jobs keep the same object identity between updates, so expanded
 *   rows and their draft forms are not disturbed by unrelated changes.
 */

type LiveState = {
  records: FreightForward[];
  ready: boolean;
  error: string | null;
};

const EMPTY: LiveState = { records: [], ready: false, error: null };

/** Same order getImportLinerRecords() has always returned: ETA, then job number. */
function sortImportLiner(records: FreightForward[]) {
  return records.sort((a, b) => {
    const etaCompare = normalizeEtaSort(a.eta).localeCompare(normalizeEtaSort(b.eta));
    return etaCompare || (a.jobNumber ?? "").localeCompare(b.jobNumber ?? "");
  });
}

let derivedFrom: FreightSyncState | null = null;
let derived: LiveState = EMPTY;

function getSnapshot(): LiveState {
  const source = getFreightSyncState();
  if (source === derivedFrom) return derived;
  derivedFrom = source;
  derived = {
    records: source.ready
      ? sortImportLiner(source.records.filter((item) => item.useForImport && !item.isDeleted))
      : [],
    ready: source.ready,
    error: source.error,
  };
  return derived;
}

const getServerSnapshot = (): LiveState => EMPTY;

/** Latest live Import jobs if the store is loaded and healthy, else null. */
export function getLiveImportRecordsIfReady(): FreightForward[] | null {
  const live = getSnapshot();
  return live.ready && !live.error ? live.records : null;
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
  const live = useSyncExternalStore(subscribeFreightSync, getSnapshot, getServerSnapshot);
  const [records, setRecords] = useState<T[]>([]);
  const [syncedFrom, setSyncedFrom] = useState<FreightForward[] | null>(null);

  // Adopt each new live snapshot (React "adjust state on prop change" pattern).
  if (live.ready && live.records !== syncedFrom) {
    setSyncedFrom(live.records);
    setRecords(select ? select(live.records) : (live.records as T[]));
  }

  return { records, setRecords, loading: !live.ready, loadError: live.error };
}
