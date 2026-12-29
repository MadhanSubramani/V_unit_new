"use client";

import type { ReactNode } from "react";
import { useLinkStatus } from "next/link";
import { LoaderCircle, type LucideIcon } from "lucide-react";

/**
 * Shared loading indicators. Which one to use:
 * - PageLoader      nothing can be shown yet (login being restored)
 * - TableSkeleton   first load of a list, inside <tbody>
 * - ProgressBar     refreshing content that is already on screen (keep the old
 *                   content visible); the parent must be `relative`
 * - CountSkeleton   a number that is not known yet (never show a false 0)
 * - BusyLabel       label of a button while its action runs
 */

export function Spinner({ size = 14, className = "" }: { size?: number; className?: string }) {
  return (
    <LoaderCircle
      size={size}
      aria-hidden
      className={`loader-motion shrink-0 animate-spin ${className}`}
    />
  );
}

export function BusyLabel({ children }: { children: ReactNode }) {
  return (
    <span role="status" className="inline-flex items-center justify-center gap-1.5">
      <Spinner size={13} />
      {children}
    </span>
  );
}

export function PageLoader({ label = "Loading…" }: { label?: string }) {
  return (
    <div
      role="status"
      className="flex h-screen animate-fade-in flex-col items-center justify-center gap-4 bg-background"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/v-unit-logo.svg" alt="" className="h-12 w-12" />
      <span className="flex items-center gap-2 text-xs font-medium text-zinc-500">
        <Spinner />
        {label}
      </span>
    </div>
  );
}

/** Thin moving line along the top edge of its `relative` parent. */
export function ProgressBar({ active, label = "Loading" }: { active: boolean; label?: string }) {
  if (!active) return null;
  return (
    <div
      role="progressbar"
      aria-label={label}
      className="pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 animate-fade-in overflow-hidden bg-zinc-200"
    >
      <div className="loader-motion h-full w-1/3 animate-progress rounded-full bg-primary" />
    </div>
  );
}

const BAR_WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-5/6", "w-3/5"];
/** Wide tables scroll sideways; more bars than this adds nothing. */
const MAX_BARS = 14;

/** Placeholder rows for a <tbody>. `columns` is the table's column count. */
export function TableSkeleton({
  columns,
  rows = 8,
  label = "Loading…",
}: {
  columns: number;
  rows?: number;
  label?: string;
}) {
  const bars = Math.min(columns, MAX_BARS);
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <tr key={row} className="border-t border-zinc-100">
          <td colSpan={columns} className="px-4 py-3.5">
            {row === 0 ? (
              <span role="status" className="sr-only">
                {label}
              </span>
            ) : null}
            <div aria-hidden className="flex animate-pulse items-center gap-6">
              {Array.from({ length: bars }, (_, bar) => (
                <div key={bar} className="min-w-0 flex-1">
                  <div
                    className={`h-2.5 rounded-full bg-zinc-200/80 ${
                      BAR_WIDTHS[(row + bar) % BAR_WIDTHS.length]
                    }`}
                  />
                </div>
              ))}
            </div>
          </td>
        </tr>
      ))}
    </>
  );
}

/** Same height as the big number on the count cards, so nothing jumps. */
export function CountSkeleton() {
  return (
    <span
      role="status"
      aria-label="Loading"
      className="inline-block h-[0.8em] w-10 animate-pulse rounded-md bg-zinc-200 align-middle"
    />
  );
}

/** Menu icon that turns into a spinner while its <Link> is navigating. */
export function LinkIcon({
  icon: Icon,
  size,
  strokeWidth = 2,
}: {
  icon: LucideIcon;
  size: number;
  strokeWidth?: number;
}) {
  const { pending } = useLinkStatus();
  return pending ? <Spinner size={size} /> : <Icon size={size} strokeWidth={strokeWidth} />;
}
