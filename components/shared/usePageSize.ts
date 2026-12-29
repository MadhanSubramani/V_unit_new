"use client";

import { useSyncExternalStore } from "react";
import { PAGE_SIZE_OPTIONS } from "@/components/shared/TablePager";

const DEFAULT_PAGE_SIZE = 10;
const listeners = new Set<() => void>();
const cache = new Map<string, number>();

function read(key: string): number {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let size = DEFAULT_PAGE_SIZE;
  try {
    const value = Number(window.localStorage.getItem(key));
    if ((PAGE_SIZE_OPTIONS as readonly number[]).includes(value)) size = value;
  } catch {
    // Storage unavailable: use the default.
  }
  cache.set(key, size);
  return size;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Rows per page of one list. Default 10; the choice is remembered per browser. */
export function usePageSize(storageKey: string): [number, (size: number) => void] {
  const size = useSyncExternalStore(
    subscribe,
    () => read(storageKey),
    () => DEFAULT_PAGE_SIZE
  );
  const setSize = (next: number) => {
    cache.set(storageKey, next);
    try {
      window.localStorage.setItem(storageKey, String(next));
    } catch {
      // Storage unavailable — applies for this session only.
    }
    listeners.forEach((listener) => listener());
  };
  return [size, setSize];
}
