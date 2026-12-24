"use client";

import { useEffect, useState } from "react";

const STEPS = [
  "Reading the document…",
  "Finding BL numbers…",
  "Checking containers and vessel…",
  "Matching consignee and location…",
];

/** Four-point sparkle with the scan gradient. */
export function ScanSparkle({ size = 18, active = false }: { size?: number; active?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      className={`shrink-0 ${active ? "bl-scan-sparkle loader-motion" : ""}`}
    >
      <defs>
        <linearGradient id="bl-scan-gradient" x1="0" y1="24" x2="24" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#4285f4" />
          <stop offset="0.55" stopColor="#9b72cb" />
          <stop offset="1" stopColor="#d96570" />
        </linearGradient>
      </defs>
      <path
        fill="url(#bl-scan-gradient)"
        d="M12 0C12.9 6.6 17.4 11.1 24 12C17.4 12.9 12.9 17.4 12 24C11.1 17.4 6.6 12.9 0 12C6.6 11.1 11.1 6.6 12 0Z"
      />
    </svg>
  );
}

/** Shown under the MBL file while a BL is being read. */
export function BlScanning({ fileName, onSkip }: { fileName: string; onSkip: () => void }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(
      () => setStep((current) => Math.min(current + 1, STEPS.length - 1)),
      2800
    );
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="bl-scan-frame animate-pop-in rounded-xl p-[1.5px]">
      <div className="relative rounded-[10.5px] bg-white p-3">
        <div className="flex items-center gap-2.5">
          <ScanSparkle active size={20} />
          <div className="min-w-0 flex-1">
            <p role="status" className="bl-scan-text text-xs font-semibold">
              {STEPS[step]}
            </p>
            <p className="truncate text-[11px] text-zinc-500">{fileName}</p>
          </div>
          <button
            type="button"
            onClick={onSkip}
            className="rounded-lg px-2 py-1 text-[11px] text-zinc-500 hover:bg-zinc-100"
          >
            Skip
          </button>
        </div>
        <div aria-hidden className="mt-3 space-y-1.5">
          <div className="bl-scan-line h-2 w-full rounded-full" />
          <div className="bl-scan-line h-2 w-4/5 rounded-full [animation-delay:150ms]" />
          <div className="bl-scan-line h-2 w-3/5 rounded-full [animation-delay:300ms]" />
        </div>
      </div>
    </div>
  );
}

export function BlScanDone({ filled, notes }: { filled: string[]; notes: string[] }) {
  return (
    <div className="animate-pop-in space-y-1.5 rounded-xl border border-violet-200 bg-violet-50/60 p-3 text-[11px]">
      <p className="flex items-start gap-2 text-zinc-700">
        <ScanSparkle size={14} />
        <span>
          {filled.length ? (
            <>
              <span className="font-semibold">Filled from the document:</span> {filled.join(", ")}.
              Please check before creating the job.
            </>
          ) : (
            "No new details were filled from this document."
          )}
        </span>
      </p>
      {notes.map((note) => (
        <p key={note} className="pl-[22px] text-amber-700">
          {note}
        </p>
      ))}
    </div>
  );
}
