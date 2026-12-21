"use client";

import { useSyncExternalStore } from "react";

/** Rows per page for every Import table. Default 10; the choice is remembered per browser. */
export const IMPORT_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;
const DEFAULT_PAGE_SIZE = 10;
const STORAGE_KEY = "import.pageSize.v1";

const listeners = new Set<() => void>();
let cached: number | null = null;

function read(): number {
  if (cached !== null) return cached;
  try {
    const value = Number(window.localStorage.getItem(STORAGE_KEY));
    cached = (IMPORT_PAGE_SIZE_OPTIONS as readonly number[]).includes(value)
      ? value
      : DEFAULT_PAGE_SIZE;
  } catch {
    cached = DEFAULT_PAGE_SIZE;
  }
  return cached;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useImportPageSize(): [number, (size: number) => void] {
  const size = useSyncExternalStore(subscribe, read, () => DEFAULT_PAGE_SIZE);
  const setSize = (next: number) => {
    cached = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      // Storage unavailable — applies for this session only.
    }
    listeners.forEach((listener) => listener());
  };
  return [size, setSize];
}

/** "Rows per page" select plus "x–y of N", shown left of Prev / Next. */
export function ImportPageSizeSelect({
  pageSize,
  onChange,
  page,
  total,
}: {
  pageSize: number;
  onChange: (size: number) => void;
  page: number;
  total: number;
}) {
  const from = total ? page * pageSize + 1 : 0;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <div className="mr-auto flex items-center gap-2 text-zinc-500">
      <label className="flex items-center gap-1.5">
        Rows per page
        <select
          value={pageSize}
          onChange={(event) => onChange(Number(event.target.value))}
          className="rounded-lg border border-zinc-200 px-2 py-1 text-xs text-zinc-800 outline-none focus:border-zinc-500"
        >
          {IMPORT_PAGE_SIZE_OPTIONS.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </label>
      <span>
        {from}–{to} of {total}
      </span>
    </div>
  );
}
