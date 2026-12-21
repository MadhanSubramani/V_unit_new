"use client";

import { useEffect, useRef } from "react";
import {
  getFreightSyncState,
  subscribeFreightSync,
} from "@/lib/freightForward/freightSyncStore";

const DEBOUNCE_MS = 800;

/**
 * Calls `onChange` shortly after any job in the collection is saved — by this
 * user or anyone else — so the Freight Forward list refreshes in place.
 *
 * Uses the shared freightForward sync store (one live listener that only
 * receives changed jobs), so no extra reads. While the tab is hidden, a single
 * refresh is deferred until it becomes visible again.
 */
export function useFreightForwardLiveRefresh(onChange: () => void, enabled = true) {
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });

  useEffect(() => {
    if (!enabled) return;
    let baseline = getFreightSyncState().ready ? getFreightSyncState().records : null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pendingWhileHidden = false;

    const run = () => callback.current();
    const schedule = () => {
      if (document.visibilityState === "hidden") {
        pendingWhileHidden = true;
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, DEBOUNCE_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible" && pendingWhileHidden) {
        pendingWhileHidden = false;
        schedule();
      }
    };

    const unsubscribe = subscribeFreightSync(() => {
      const current = getFreightSyncState();
      if (!current.ready || current.error) return;
      if (baseline === null) {
        baseline = current.records; // first load = what the page is loading now
        return;
      }
      if (current.records === baseline) return;
      baseline = current.records;
      schedule();
    });
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled]);
}
