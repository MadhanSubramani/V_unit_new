"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, FileArchive, LoaderCircle, Mail, X } from "lucide-react";
import { getKyc } from "@/lib/kyc/getKyc";
import { IS_DEV_DB } from "@/lib/firebaseEnv";
import { formatImportAuditDate } from "@/lib/import/auditDisplay";
import {
  buildAccountsMailSubject,
  getAccountsMailDocGroups,
  getConsigneeEmails,
  sendAccountsMail,
} from "@/lib/import/accountsMail";
import type { FreightForward } from "@/types/freightForward";

/**
 * Accounts → Billing: "Send mail" to the consignee with a zip of the job's
 * documents. Enabled once billing is completed.
 */
export default function AccountsSendMail({
  item,
  billingDone,
  canAct,
  username,
  onUpdated,
}: {
  item: FreightForward;
  billingDone: boolean;
  canAct: boolean;
  username: string;
  onUpdated: (item: FreightForward) => void;
}) {
  const [open, setOpen] = useState(false);
  const enabled = billingDone && canAct && !!item.id;
  const sentTo = item.importAccountsMailSentTo ?? [];

  return (
    <div className="mt-3 border-t border-zinc-100 pt-3" onClick={(event) => event.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!enabled}
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
        >
          <Mail size={13} />
          {item.importAccountsMailSentAt ? "Resend mail" : "Send mail"}
        </button>
        {!billingDone && (
          <span className="text-[10px] text-zinc-500">Available after billing is completed.</span>
        )}
      </div>
      {item.importAccountsMailSentAt ? (
        <div className="mt-1.5 space-y-1">
          <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
            Mail sent
          </span>
          <p className="text-[10px] text-zinc-500">
            Mailed to {sentTo.join(", ") || "consignee"} by {item.importAccountsMailSentBy || "—"} ·{" "}
            {formatImportAuditDate(item.importAccountsMailSentAt)}
          </p>
        </div>
      ) : null}
      {open && (
        <SendMailDialog
          item={item}
          onClose={() => setOpen(false)}
          onSent={(to) => {
            const sentAt = new Date();
            onUpdated({
              ...item,
              importAccountsMailSentAt: sentAt,
              importAccountsMailSentBy: username,
              importAccountsMailSentTo: to,
              importAccountsCompleted: true,
              importAccountsCompleteAudit: item.importAccountsCompleteAudit ?? {
                updatedBy: username,
                updatedAt: sentAt,
              },
            });
          }}
        />
      )}
    </div>
  );
}

function SendMailDialog({
  item,
  onClose,
  onSent,
}: {
  item: FreightForward;
  onClose: () => void;
  onSent: (to: string[]) => void;
}) {
  const [emails, setEmails] = useState<string[] | null>(null);
  const [kycFound, setKycFound] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ to: string[]; redirected: boolean } | null>(null);

  const subject = buildAccountsMailSubject(item);
  const groups = getAccountsMailDocGroups(item);
  const fileCount = groups.reduce((sum, group) => sum + group.docs.length, 0);

  useEffect(() => {
    let active = true;
    getKyc()
      .then((list) => {
        if (!active) return;
        const { kyc, emails: found } = getConsigneeEmails(item, list);
        setKycFound(!!kyc);
        setEmails(found);
        setSelected(new Set(found));
      })
      .catch(() => {
        if (!active) return;
        setEmails([]);
        setError("Unable to load the consignee's KYC emails.");
      });
    return () => {
      active = false;
    };
  }, [item]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !sending) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  const send = async () => {
    if (!item.id || !selected.size) return;
    setSending(true);
    setError("");
    try {
      const result = await sendAccountsMail(item.id, [...selected]);
      setDone({ to: result.sentTo, redirected: !!result.redirected });
      onSent(result.sentTo);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Unable to send the mail.");
    } finally {
      setSending(false);
    }
  };

  const toggle = (email: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(email)) next.delete(email);
      else next.add(email);
      return next;
    });

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex animate-fade-in items-center justify-center bg-black/30 p-4 backdrop-blur-sm"
      onClick={() => !sending && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Send mail to consignee"
        className="flex max-h-[90vh] w-full max-w-xl animate-pop-in flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-zinc-100 px-5 py-4">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">Send documents to consignee</h3>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Sent from the company Zoho mailbox with a zip of the documents below.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            aria-label="Close"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-40"
          >
            <X size={15} />
          </button>
        </div>

        {done ? (
          <div className="space-y-3 px-5 py-8 text-center">
            <CheckCircle2 size={28} className="mx-auto text-zinc-900" />
            <p className="text-sm font-semibold text-zinc-900">
              {done.redirected ? "Test mail sent to the company mailbox" : IS_DEV_DB ? "Test mail sent" : "Mail sent"}
            </p>
            <p className="text-[11px] text-zinc-500">
              {done.redirected ? "Would have gone to: " : "To: "}
              {done.to.join(", ")}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 rounded-lg border border-zinc-200 px-4 py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Close
            </button>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
              {IS_DEV_DB && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  Dev site: mail only reaches approved test addresses; anything else is redirected to the company mailbox, never to the customer.
                </p>
              )}

              <section>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">To</p>
                {emails === null ? (
                  <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                    <LoaderCircle size={13} className="animate-spin" /> Loading consignee emails…
                  </p>
                ) : emails.length === 0 ? (
                  <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                    <AlertTriangle size={13} className="mt-px shrink-0" />
                    {kycFound
                      ? `No email saved on ${item.consignmentName || "the consignee"}'s KYC. Add one in KYC first.`
                      : `No KYC found for ${item.consignmentName || "this consignee"}. Add the consignee in KYC first.`}
                  </p>
                ) : (
                  <div className="space-y-1.5 rounded-lg border border-zinc-200 p-2.5">
                    {emails.map((email) => (
                      <label key={email} className="flex items-center gap-2 text-[11px] text-zinc-800">
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 accent-zinc-900"
                          checked={selected.has(email)}
                          disabled={sending}
                          onChange={() => toggle(email)}
                        />
                        {email}
                      </label>
                    ))}
                  </div>
                )}
              </section>

              <section>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">Subject</p>
                <p className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] font-medium text-zinc-800">
                  {subject || "—"}
                </p>
              </section>

              <section>
                <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                  <FileArchive size={12} /> Zip attachment · {fileCount} file{fileCount === 1 ? "" : "s"}
                </p>
                <ol className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
                  {groups.map((group, index) => (
                    <li key={group.label} className="flex items-start gap-2.5 px-3 py-2">
                      <span className="mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded bg-zinc-900 text-[9px] font-bold text-white">
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11px] font-medium text-zinc-800">{group.label}</span>
                        {group.docs.length ? (
                          group.docs.map((doc, docIndex) => (
                            <span key={`${doc.url}-${docIndex}`} className="block truncate text-[10px] text-zinc-500">
                              {doc.name || "file"}
                            </span>
                          ))
                        ) : (
                          <span className="block text-[10px] text-amber-700">Not uploaded — will be skipped</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>

              {error && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-600">
                  {error}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-100 px-5 py-3">
              <button
                type="button"
                onClick={onClose}
                disabled={sending}
                className="rounded-lg border border-zinc-200 px-3 py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void send()}
                disabled={sending || !selected.size || !fileCount}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
              >
                {sending ? <LoaderCircle size={13} className="animate-spin" /> : <Mail size={13} />}
                {sending ? "Sending…" : `Send to ${selected.size || 0}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
