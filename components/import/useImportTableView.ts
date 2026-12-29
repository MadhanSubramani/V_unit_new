"use client";

import { useSyncExternalStore } from "react";

/**
 * How each Import table is shown, saved per browser and per module:
 * - view "short": related details share one cell, so the table fits the screen
 * - view "all": every column, with sideways scroll
 * - hidden: columns the user switched off in the "all" view
 */
export type ImportTableView = "short" | "all";
type ViewState = { view: ImportTableView; hidden: string[] };

const DEFAULT_STATE: ViewState = { view: "short", hidden: [] };
const storageKey = (scope: string) => `import.tableView.v1.${scope}`;

const listeners = new Set<() => void>();
const cache = new Map<string, ViewState>();

function read(scope: string): ViewState {
  const hit = cache.get(scope);
  if (hit) return hit;
  let state = DEFAULT_STATE;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey(scope)) ?? "null");
    if (parsed && typeof parsed === "object") {
      state = {
        view: parsed.view === "all" ? "all" : "short",
        hidden: Array.isArray(parsed.hidden)
          ? parsed.hidden.filter((key: unknown) => typeof key === "string")
          : [],
      };
    }
  } catch {
    // Unreadable or blocked storage: use the defaults.
  }
  cache.set(scope, state);
  return state;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useImportTableView(scope = "default") {
  const state = useSyncExternalStore(
    subscribe,
    () => read(scope),
    () => DEFAULT_STATE
  );

  const save = (next: ViewState) => {
    cache.set(scope, next);
    try {
      window.localStorage.setItem(storageKey(scope), JSON.stringify(next));
    } catch {
      // Storage unavailable — applies for this session only.
    }
    listeners.forEach((listener) => listener());
  };

  return {
    view: state.view,
    hidden: state.hidden,
    setView: (view: ImportTableView) => save({ ...state, view }),
    toggleColumn: (key: string) =>
      save({
        ...state,
        hidden: state.hidden.includes(key)
          ? state.hidden.filter((entry) => entry !== key)
          : [...state.hidden, key],
      }),
    showAllColumns: () => save({ ...state, hidden: [] }),
  };
}
