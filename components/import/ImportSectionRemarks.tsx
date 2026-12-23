"use client";

import { useState } from "react";
import { MessageSquareText, Plus } from "lucide-react";
import { ImportFreeRemark } from "@/types/freightForward";
import { formatImportAuditDate } from "@/lib/import/auditDisplay";
import { Spinner } from "@/components/shared/Loader";

export default function ImportSectionRemarks({
  title = "Remarks",
  remarks,
  busy,
  canAct,
  onAdd,
  className = "",
  variant = "inline",
}: {
  title?: string;
  remarks: ImportFreeRemark[];
  busy: boolean;
  canAct: boolean;
  onAdd: (text: string) => Promise<void> | void;
  className?: string;
  /** "inline" sits inside a step card; "card" is a standalone module card. */
  variant?: "inline" | "card";
}) {
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const canSubmit = !busy && !adding && !!draft.trim();

  const submit = async () => {
    const text = draft.trim();
    if (!text || busy || adding) return;
    setAdding(true);
    try {
      await onAdd(text);
      setDraft("");
    } finally {
      setAdding(false);
    }
  };

  const shell =
    variant === "card"
      ? "space-y-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
      : "mt-3 space-y-2";

  return (
    <div className={`${shell} ${className}`} onClick={(event) => event.stopPropagation()}>
      <div className="flex items-center gap-2">
        {variant === "card" ? (
          <MessageSquareText size={14} className="shrink-0 text-zinc-400" />
        ) : null}
        <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
          {title}
        </p>
        {remarks.length > 0 ? (
          <span className="rounded-full bg-zinc-100 px-1.5 text-[10px] font-semibold leading-4 text-zinc-600">
            {remarks.length}
          </span>
        ) : null}
      </div>
      {canAct && (
        <div className="flex items-stretch gap-2">
          <textarea
            value={draft}
            disabled={busy}
            rows={2}
            placeholder="Add remark..."
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void submit();
              }
            }}
            className="min-w-0 flex-1 resize-none rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-[11px] outline-none focus:border-zinc-500"
          />
          <button
            type="button"
            disabled={!canSubmit}
            title="Add remark (Ctrl/⌘ + Enter)"
            onClick={() => void submit()}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-zinc-900 px-3 text-[11px] font-semibold text-white disabled:opacity-40"
          >
            {adding ? <Spinner size={13} /> : <Plus size={13} />}
            {adding ? "Adding…" : "Add"}
          </button>
        </div>
      )}
      {remarks.length === 0 ? (
        <p className="text-[11px] text-zinc-400">No remarks yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {remarks.map((entry, index) => (
            <li
              key={`${entry.updatedAt ?? index}-${index}`}
              className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px]"
            >
              <p className="whitespace-pre-wrap break-words font-medium text-zinc-800">
                {entry.text}
              </p>
              <p className="mt-0.5 text-[10px] text-zinc-500">
                {entry.updatedBy} · {formatImportAuditDate(entry.updatedAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
