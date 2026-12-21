"use client";

import { useEffect, useRef } from "react";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { col } from "@/lib/firebaseEnv";
import { invalidateFreightForwardListCache } from "@/lib/freightForward/paginatedList";

const DEBOUNCE_MS = 800;

/**
 * Calls `onChange` shortly after any job in the collection is saved — by this
 * user or anyone else — so server-paginated pages can refresh in place.
 *
 * Costs one document read per change: it listens only to the most recently
 * updated job. The `>=` filter keeps only real Timestamp values, so legacy
 * documents with a broken `updatedAt` cannot hide newer changes. While the tab
 * is hidden, a single refresh is deferred until it becomes visible again.
 */
export function useFreightForwardLiveRefresh(onChange: () => void, enabled = true) {
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });

  useEffect(() => {
    if (!enabled) return;
    let baseline: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pendingWhileHidden = false;

    const run = () => {
      invalidateFreightForwardListCache();
      callback.current();
    };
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

    const latestChange = query(
      collection(db, col("freightForward")),
      where("updatedAt", ">=", Timestamp.fromMillis(0)),
      orderBy("updatedAt", "desc"),
      limit(1)
    );
    const unsubscribe = onSnapshot(
      latestChange,
      (snapshot) => {
        const top = snapshot.docs[0];
        const updatedAt = top?.get("updatedAt");
        const key = top
          ? `${top.id}:${updatedAt instanceof Timestamp ? updatedAt.toMillis() : ""}`
          : "";
        if (baseline === null) {
          baseline = key; // first result = what the page just loaded
          return;
        }
        if (key === baseline) return;
        baseline = key;
        schedule();
      },
      (error) => console.warn("Freight Forward live refresh unavailable:", error)
    );
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled]);
}
