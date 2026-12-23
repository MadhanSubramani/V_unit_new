"use client";

import { useState } from "react";
import { Download, FileText, X } from "lucide-react";
import { FreightForwardDocument } from "@/types/freightForward";
import { downloadImportDocument } from "@/lib/import/mergeDocuments";
import ConfirmDialog from "@/components/shared/ConfirmDialog";

export default function ImportDocumentLink({
  label,
  doc,
  variant = "full",
  onRemove,
  removeDisabled,
}: {
  label: string;
  doc?: FreightForwardDocument;
  variant?: "full" | "icon";
  /** Return the promise so the confirm dialog can show progress. */
  onRemove?: () => void | Promise<void>;
  removeDisabled?: boolean;
}) {
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  if (!doc?.url) {
    if (variant === "icon") return null;
    return (
      <div className="rounded-lg border border-dashed border-zinc-200 px-3 py-2 text-[11px] text-zinc-400">
        {label}: not uploaded
      </div>
    );
  }

  const handleClick = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setError("");
    try {
      downloadImportDocument(doc);
    } catch (openError) {
      setError(
        openError instanceof Error
          ? openError.message
          : "Unable to open document."
      );
    }
  };

  const removeButton = onRemove ? (
    <button
      type="button"
      disabled={removeDisabled}
      title="Remove file"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setConfirmRemove(true);
      }}
      className={
        variant === "icon"
          ? "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 hover:bg-zinc-50 disabled:opacity-40"
          : "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-zinc-400"
      }
    >
      <X size={13} />
    </button>
  ) : null;

  const dialog = (
    <ConfirmDialog
      open={confirmRemove}
      title={`Remove ${label}`}
      message="Remove this file and delete it from storage so a new file can be uploaded in its place?"
      confirmLabel="Remove"
      onCancel={() => setConfirmRemove(false)}
      onConfirm={async () => {
        await onRemove?.();
        setConfirmRemove(false);
      }}
    />
  );

  if (variant === "icon") {
    return (
      <span className="inline-flex items-center gap-1">
        <button
          type="button"
          title={`${label}: ${doc.name || "Open"}`}
          onClick={handleClick}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
        >
          <Download size={14} />
        </button>
        {removeButton}
        {dialog}
      </span>
    );
  }

  // The documents list passes the file name as the label; don't show it twice.
  const showLabel =
    label.trim().toLowerCase() !== (doc.name ?? "").trim().toLowerCase();

  return (
    <div className="flex min-w-0 items-center rounded-lg border border-zinc-200 bg-zinc-50 transition hover:border-zinc-300 hover:bg-white">
      <button
        type="button"
        onClick={handleClick}
        title={doc.name || label}
        className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-[11px] font-medium text-zinc-800"
      >
        <FileText size={14} className="shrink-0 text-zinc-400" />
        <span className="min-w-0 flex-1">
          {showLabel ? (
            <span className="block truncate text-[10px] uppercase tracking-wide text-zinc-500">
              {label}
            </span>
          ) : null}
          <span className={`block truncate ${showLabel ? "mt-0.5" : ""}`}>
            {doc.name || "Open file"}
          </span>
          {error && <span className="mt-1 block text-[10px] text-red-500">{error}</span>}
        </span>
      </button>
      {removeButton ? <span className="shrink-0 pr-1.5">{removeButton}</span> : null}
      {dialog}
    </div>
  );
}
