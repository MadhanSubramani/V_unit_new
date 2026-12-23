"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { getImportJobNo } from "@/lib/import/jobNumber";
import type { FreightForward } from "@/types/freightForward";
import { BusyLabel, ProgressBar } from "@/components/shared/Loader";

export type ImportDrawerNav = {
  position: number;
  total: number;
  onPrev?: () => void;
  onNext?: () => void;
};

/** Prev/next navigation across the rows currently shown in the table. */
export function buildImportDrawerNav(
  rows: FreightForward[],
  id: string | undefined,
  open: (id: string | null) => void
): ImportDrawerNav {
  const index = rows.findIndex((row) => row.id === id);
  const prev = index > 0 ? rows[index - 1] : undefined;
  const next = index >= 0 && index < rows.length - 1 ? rows[index + 1] : undefined;
  return {
    position: index + 1,
    total: rows.length,
    onPrev: prev ? () => open(prev.id ?? null) : undefined,
    onNext: next ? () => open(next.id ?? null) : undefined,
  };
}

// Prev/next swaps one row's drawer for another's in the same commit. While a
// drawer is already mounted, the next one skips the slide-in so switching jobs
// doesn't flicker.
let mountedDrawers = 0;

/**
 * Right-side panel that hosts an Import job's workflow (replaces the old
 * inline expanded table row). It only wraps the existing panel content, so
 * every field and action stays exactly as it was.
 */
export default function ImportSideDrawer({
  section,
  item,
  busy = false,
  nav,
  onClose,
  children,
}: {
  section: string;
  item: FreightForward;
  /** A change to this job is being saved. */
  busy?: boolean;
  nav?: ImportDrawerNav;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const [animate] = useState(() => mountedDrawers === 0);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  const navRef = useRef(nav);
  useEffect(() => {
    closeRef.current = onClose;
    navRef.current = nav;
  });

  useEffect(() => {
    mountedDrawers += 1;
    const previousFocus = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      // Leave keys alone while another overlay (confirm dialog, remarks
      // popup, edit drawer) is open on top of this panel.
      const otherOverlay = Array.from(
        document.querySelectorAll<HTMLElement>(".fixed.inset-0")
      ).some((el) => el !== backdropRef.current && el.getClientRects().length > 0);
      if (otherOverlay) return;
      if (event.key === "Escape") {
        closeRef.current();
        return;
      }
      const target = event.target as HTMLElement | null;
      const typing = !!target?.closest("input, textarea, select, [contenteditable='true']");
      if (typing || !event.altKey) return;
      if (event.key === "ArrowUp") navRef.current?.onPrev?.();
      if (event.key === "ArrowDown") navRef.current?.onNext?.();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      mountedDrawers -= 1;
      document.removeEventListener("keydown", onKey);
      if (mountedDrawers === 0 && previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  if (typeof document === "undefined") return null;
  const jobNo = getImportJobNo(item) || "—";
  const subtitle = [item.consignmentName, item.clientName].filter(Boolean).join(" · ");

  return createPortal(
    <>
      <div
        ref={backdropRef}
        aria-hidden
        onClick={onClose}
        className={`fixed inset-0 z-[60] bg-zinc-950/25 backdrop-blur-[1px] ${
          animate ? "animate-fade-in" : ""
        }`}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${section} — ${jobNo}`}
        tabIndex={-1}
        className={`fixed inset-y-0 right-0 z-[61] flex w-full max-w-[920px] flex-col bg-zinc-50 shadow-2xl outline-none ${
          animate ? "animate-slide-in-right" : ""
        }`}
      >
        <header className="relative flex shrink-0 items-center gap-3 border-b border-zinc-200 bg-white px-5 py-3">
          <ProgressBar active={busy} label="Saving" />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              {section}
            </p>
            <p className="mt-0.5 flex min-w-0 items-baseline gap-2">
              <span className="shrink-0 text-base font-semibold text-zinc-900">{jobNo}</span>
              {subtitle ? (
                <span className="truncate text-xs text-zinc-500" title={subtitle}>
                  {subtitle}
                </span>
              ) : null}
            </p>
          </div>
          {busy ? (
            <span className="shrink-0 text-[11px] font-medium text-zinc-500">
              <BusyLabel>Saving…</BusyLabel>
            </span>
          ) : null}
          {nav && nav.total > 1 ? (
            <div className="flex shrink-0 items-center gap-1 rounded-lg border border-zinc-200 bg-white p-0.5">
              <button
                type="button"
                onClick={nav.onPrev}
                disabled={!nav.onPrev}
                title="Previous job (Alt+↑)"
                aria-label="Previous job"
                className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="min-w-[52px] text-center text-[11px] font-medium tabular-nums text-zinc-500">
                {nav.position} / {nav.total}
              </span>
              <button
                type="button"
                onClick={nav.onNext}
                disabled={!nav.onNext}
                title="Next job (Alt+↓)"
                aria-label="Next job"
                className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close"
            className="shrink-0 rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100"
          >
            <X size={16} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">{children}</div>
      </div>
    </>,
    document.body
  );
}
