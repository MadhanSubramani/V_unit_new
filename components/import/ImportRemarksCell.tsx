"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquareText, X } from "lucide-react";
import { FreightForward } from "@/types/freightForward";
import { updateImportJobRemarks } from "@/lib/freightForward/freightForward";
import {
  canManageImportSupportingDocs,
  parseImportSessionUser,
} from "@/lib/import/permissions";
import { formatImportAuditDate } from "@/lib/import/auditDisplay";
import { BusyLabel } from "@/components/shared/Loader";

/**
 * Remarks column: shows the job's remarks; clicking opens a popup with an
 * editable text box. Saved text is kept locally so the row updates at once.
 */
export function ImportRemarksCell({ item }: { item: FreightForward }) {
  const [saved, setSaved] = useState<{ text: string; by?: string; at?: unknown } | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [user] = useState(() => parseImportSessionUser());
  const canEdit = canManageImportSupportingDocs(user);

  // A fresh copy of the job from the server replaces the local value.
  useEffect(() => {
    setSaved(null);
  }, [item.id, item.importRemarks]);

  const text = saved ? saved.text : item.importRemarks ?? "";
  const auditBy = saved ? saved.by : item.importRemarksAudit?.updatedBy;
  const auditAt = saved ? saved.at : item.importRemarksAudit?.updatedAt;

  const openPopup = () => {
    setDraft(text);
    setError("");
    setOpen(true);
  };

  const save = async () => {
    if (!item.id) return;
    setBusy(true);
    setError("");
    try {
      const username = user?.username ?? "Unknown";
      const updated = await updateImportJobRemarks(item.id, draft, username);
      setSaved({
        text: updated.importRemarks ?? "",
        by: updated.importRemarksAudit?.updatedBy,
        at: updated.importRemarksAudit?.updatedAt,
      });
      setOpen(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save remarks.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <td className="px-3 py-2.5" onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        onClick={openPopup}
        title={text || "Add remarks"}
        className="flex max-w-[160px] items-center gap-1.5 rounded-md px-1 py-0.5 text-left hover:bg-zinc-100"
      >
        <MessageSquareText size={13} className={text ? "shrink-0 text-zinc-700" : "shrink-0 text-zinc-300"} />
        <span className={`truncate ${text ? "text-zinc-800" : "text-zinc-400"}`}>
          {text || "—"}
        </span>
      </button>
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex animate-fade-in items-center justify-center bg-navy/40 p-4 backdrop-blur-sm"
            onClick={() => !busy && setOpen(false)}
          >
            <div
              className="w-full max-w-lg animate-pop-in rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-zinc-900">Remarks</h3>
                  <p className="mt-0.5 text-[12px] text-zinc-500">
                    {item.importJobNumber || item.jobNumber || "Job"}
                    {auditBy ? ` · last updated by ${auditBy}` : ""}
                    {auditAt ? ` · ${formatImportAuditDate(auditAt)}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={busy}
                  className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100"
                >
                  <X size={16} />
                </button>
              </div>
              <textarea
                autoFocus
                value={draft}
                readOnly={!canEdit}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && canEdit) {
                    event.preventDefault();
                    void save();
                  }
                }}
                rows={7}
                placeholder={canEdit ? "Type remarks…" : "No remarks"}
                className="mt-3 w-full resize-y rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary-light"
              />
              {error && <p className="mt-2 text-[12px] text-red-600">{error}</p>}
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-400">
                  {canEdit ? "Ctrl/⌘ + Enter to save" : "View only"}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    disabled={busy}
                    className="rounded-lg border border-zinc-200 px-3 py-1.5 text-[12px] font-semibold text-zinc-700"
                  >
                    Cancel
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => void save()}
                      disabled={busy || draft.trim() === text.trim()}
                      className="rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-40"
                    >
                      {busy ? <BusyLabel>Saving…</BusyLabel> : "Save"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </td>
  );
}
