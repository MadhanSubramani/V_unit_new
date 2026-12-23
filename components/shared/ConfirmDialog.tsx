"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { BusyLabel } from "@/components/shared/Loader";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  items?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "default";
  hideCancel?: boolean;
  /**
   * Return the promise of the action (don't `void` it): the dialog then shows a
   * spinner, blocks double clicks, and shows the error if the action fails.
   */
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export default function ConfirmDialog({ open, ...props }: ConfirmDialogProps) {
  // The panel is mounted only while open, so its busy/error state starts fresh.
  if (!open || typeof document === "undefined") return null;
  return createPortal(<ConfirmPanel {...props} />, document.body);
}

function ConfirmPanel({
  title,
  message,
  items,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  variant = "danger",
  hideCancel = false,
  onConfirm,
  onCancel,
}: Omit<ConfirmDialogProps, "open">) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleConfirm = async () => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await onConfirm();
    } catch (confirmError) {
      console.error(`${title}:`, confirmError);
      setError(
        confirmError instanceof Error && confirmError.message
          ? confirmError.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex animate-fade-in items-center justify-center bg-black/30 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md animate-pop-in rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl">
        <h3 className="text-sm font-semibold text-zinc-900">{title}</h3>
        <p className="mt-2 text-xs text-zinc-500">{message}</p>
        {items?.length ? (
          <ul className="mt-3 max-h-56 list-disc space-y-1 overflow-auto pl-5 text-xs text-zinc-800">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ) : null}
        {error && (
          <p role="alert" className="mt-3 text-[11px] text-red-600">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          {!hideCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 disabled:opacity-50"
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={busy}
            className={`rounded-xl px-3 py-1.5 text-xs font-medium text-white disabled:opacity-70 ${
              variant === "danger"
                ? "bg-red-600 hover:bg-red-700"
                : "bg-zinc-900 hover:bg-zinc-800"
            }`}
          >
            {busy ? <BusyLabel>{confirmLabel}</BusyLabel> : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
