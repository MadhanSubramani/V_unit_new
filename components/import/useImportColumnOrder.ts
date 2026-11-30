"use client";

import { useSyncExternalStore } from "react";

/**
 * Per-browser order of the shared Import table columns. Saved in
 * localStorage so the user's dragged order comes back on the next visit.
 */
const STORAGE_KEY = "import.coreColumnOrder.v1";

const listeners = new Set<() => void>();
let cached: { defaults: string; order: string[] } | null = null;

function readStored(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** Stored order, minus removed columns, plus any new columns at their default spot. */
function mergeOrder(stored: string[], defaults: string[]) {
  const known = stored.filter((key) => defaults.includes(key));
  defaults.forEach((key, index) => {
    if (known.includes(key)) return;
    const before = defaults[index - 1];
    const at = before ? known.indexOf(before) + 1 : 0;
    known.splice(at, 0, key);
  });
  return known;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      cached = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useImportColumnOrder(defaultKeys: string[]) {
  const defaultsId = defaultKeys.join("|");
  const order = useSyncExternalStore(
    subscribe,
    () => {
      if (!cached || cached.defaults !== defaultsId) {
        cached = { defaults: defaultsId, order: mergeOrder(readStored(), defaultKeys) };
      }
      return cached.order;
    },
    () => defaultKeys
  );

  const moveColumn = (fromKey: string, toKey: string) => {
    if (fromKey === toKey) return;
    const next = [...order];
    const from = next.indexOf(fromKey);
    const to = next.indexOf(toKey);
    if (from < 0 || to < 0) return;
    next.splice(from, 1);
    next.splice(to, 0, fromKey);
    cached = { defaults: defaultsId, order: next };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable — order still applies for this session.
    }
    listeners.forEach((listener) => listener());
  };

  const resetColumns = () => {
    cached = { defaults: defaultsId, order: defaultKeys };
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    listeners.forEach((listener) => listener());
  };

  return { order, moveColumn, resetColumns };
}
