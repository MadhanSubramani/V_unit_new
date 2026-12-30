"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Anchor,
  ArrowLeftRight,
  CalendarCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  FileInput,
  FileOutput,
  PackageOpen,
  Receipt,
  Truck,
  X,
  type LucideIcon,
} from "lucide-react";
import { getImportStageProgress } from "@/lib/import/stages";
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

const SECTION_ICONS: Record<string, LucideIcon> = {
  Liner: Anchor,
  "Z type BE": FileInput,
  Transport: Truck,
  Bookings: CalendarCheck,
  "T type BE": FileOutput,
  "In & Out": ArrowLeftRight,
  Accounts: Receipt,
};

/** The six stages of the job; the one opened here is outlined. */
function StageStrip({ item, section }: { item: FreightForward; section: string }) {
  return (
    <ol className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-zinc-200 bg-white px-4 py-2.5 sm:px-5">
      {getImportStageProgress(item).map((stage) => (
        <li
          key={stage.key}
          aria-current={stage.label === section ? "step" : undefined}
          className={`flex min-w-max flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[12px] font-semibold ${
            stage.done ? "bg-done-light text-[#166534]" : "bg-zinc-50 text-zinc-500"
          } ${
            stage.label === section
              ? stage.done
                ? "border-done"
                : "border-primary !bg-primary-light !text-primary"
              : "border-transparent"
          }`}
        >
          {stage.done ? <Check size={13} strokeWidth={3} /> : null}
          {stage.label}
          <span className="sr-only">{stage.done ? " (done)" : " (open)"}</span>
        </li>
      ))}
    </ol>
  );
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
  const Icon = SECTION_ICONS[section] ?? PackageOpen;
  const subtitle = [item.consignmentName, item.clientName].filter(Boolean).join(" · ");

  return createPortal(
    <>
      <div
        ref={backdropRef}
        aria-hidden
        onClick={onClose}
        className={`fixed inset-0 z-[60] bg-navy/40 backdrop-blur-[1px] ${
          animate ? "animate-fade-in" : ""
        }`}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${section} — ${jobNo}`}
        tabIndex={-1}
        className={`fixed inset-y-0 right-0 z-[61] flex w-full max-w-[920px] flex-col bg-background shadow-2xl outline-none ${
          animate ? "animate-slide-in-right" : ""
        }`}
      >
        <header className="relative flex shrink-0 items-center gap-3 bg-navy px-4 py-3.5 text-white sm:px-5">
          <ProgressBar active={busy} label="Saving" />
          <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 sm:flex">
            <Icon size={21} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-medium text-[#9fb3ca]">
              {section}
            </p>
            <p className="mt-0.5 flex min-w-0 items-baseline gap-2">
              <span className="shrink-0 text-lg font-bold">{jobNo}</span>
              {subtitle ? (
                <span className="truncate text-xs text-[#c3d1e2]" title={subtitle}>
                  {subtitle}
                </span>
              ) : null}
            </p>
          </div>
          {busy ? (
            <span className="shrink-0 text-[12px] font-medium text-white">
              <BusyLabel>Saving…</BusyLabel>
            </span>
          ) : null}
          {nav && nav.total > 1 ? (
            <div className="flex shrink-0 items-center gap-1 rounded-lg border border-navy-line p-0.5">
              <button
                type="button"
                onClick={nav.onPrev}
                disabled={!nav.onPrev}
                title="Previous job (Alt+↑)"
                aria-label="Previous job"
                className="rounded-md p-1.5 text-white hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="min-w-[52px] text-center text-[12px] font-medium tabular-nums text-[#c3d1e2]">
                {nav.position} / {nav.total}
              </span>
              <button
                type="button"
                onClick={nav.onNext}
                disabled={!nav.onNext}
                title="Next job (Alt+↓)"
                aria-label="Next job"
                className="rounded-md p-1.5 text-white hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent"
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
            className="shrink-0 rounded-lg border border-navy-line p-1.5 text-white hover:bg-white/10"
          >
            <X size={16} />
          </button>
        </header>
        <StageStrip item={item} section={section} />
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">{children}</div>
      </div>
    </>,
    document.body
  );
}
