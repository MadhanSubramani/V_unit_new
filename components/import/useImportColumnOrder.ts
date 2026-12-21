"use client";

import { useSyncExternalStore } from "react";

/**
 * Per-browser order of Import table columns, saved in localStorage so the
 * user's dragged order comes back on the next visit. Each module (scope) keeps
 * its own order; the first time a module has none, the old shared order is used.
 */
const LEGACY_KEY = "import.coreColumnOrder.v1";
const storageKey = (scope: string) => `import.columnOrder.v2.${scope}`;

const listeners = new Set<() => void>();
const cache = new Map<string, { defaults: string; order: string[] }>();

function readList(key: string): string[] | null {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string") : null;
  } catch {
    return null;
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

function notify() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith("import.columnOrder") || event.key === LEGACY_KEY) {
      cache.clear();
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useImportColumnOrder(defaultKeys: string[], scope = "default") {
  const defaultsId = defaultKeys.join("|");
  const order = useSyncExternalStore(
    subscribe,
    () => {
      const hit = cache.get(scope);
      if (hit && hit.defaults === defaultsId) return hit.order;
      const stored = readList(storageKey(scope)) ?? readList(LEGACY_KEY) ?? [];
      const next = { defaults: defaultsId, order: mergeOrder(stored, defaultKeys) };
      cache.set(scope, next);
      return next.order;
    },
    () => defaultKeys
  );

  const save = (next: string[] | null) => {
    cache.set(scope, { defaults: defaultsId, order: next ?? defaultKeys });
    try {
      if (next) window.localStorage.setItem(storageKey(scope), JSON.stringify(next));
      else window.localStorage.removeItem(storageKey(scope));
    } catch {
      // Storage unavailable — order still applies for this session.
    }
    notify();
  };

  const moveColumn = (fromKey: string, toKey: string) => {
    if (fromKey === toKey) return;
    const next = [...order];
    const from = next.indexOf(fromKey);
    const to = next.indexOf(toKey);
    if (from < 0 || to < 0) return;
    next.splice(from, 1);
    next.splice(to, 0, fromKey);
    save(next);
  };

  return { order, moveColumn, resetColumns: () => save(null) };
}
