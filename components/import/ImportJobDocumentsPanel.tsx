"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import ImportDocumentLink from "@/components/import/ImportDocumentLink";
import FileInputWithClip from "@/components/import/FileInputWithClip";
import {
  downloadMergedImportDocuments,
  DownloadFormat,
  getImportJobDocuments,
} from "@/lib/import/mergeDocuments";
import DownloadFormatMenu from "@/components/shared/DownloadFormatMenu";
import {
  appendImportOtherDocuments,
  removeImportJobDocument,
  setImportOtherDocuments,
} from "@/lib/freightForward/freightForward";
import { uploadDocument } from "@/lib/kyc/uploadDocument";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { deleteStorageFileByUrl } from "@/lib/freightForward/deleteStorage";
import { FreightForward, FreightForwardDocument } from "@/types/freightForward";
import { getImportJobNo } from "@/lib/import/jobNumber";
import { BusyLabel, Spinner } from "@/components/shared/Loader";

export default function ImportJobDocumentsPanel({
  item,
  canManage = false,
  username = "Unknown",
  onUpdated,
  collectDocuments = getImportJobDocuments,
  downloadLabel,
}: {
  item: FreightForward;
  canManage?: boolean;
  username?: string;
  onUpdated?: (item: FreightForward) => void;
  collectDocuments?: (item: FreightForward) => FreightForwardDocument[];
  downloadLabel?: string;
}) {
  const documents = collectDocuments(item);
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [confirmIndex, setConfirmIndex] = useState<number | null>(null);
  const supporting = item.otherDocuments ?? [];

  const addDoc = async () => {
    if (!item.id || !name.trim() || !file) return;
    setBusy(true);
    setAdding(true);
    setError("");
    try {
      const uploaded = await uploadDocument(file, "freight-forward/other-documents");
      const updated = await appendImportOtherDocuments(
        item.id,
        [{ name: name.trim(), url: uploaded.url }],
        username
      );
      setName("");
      setFile(null);
      onUpdated?.(updated);
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : "Unable to add document.");
    } finally {
      setBusy(false);
      setAdding(false);
    }
  };

  const removeListed = async (url: string) => {
    if (!item.id) return;
    setBusy(true);
    setError("");
    try {
      const updated = await removeImportJobDocument(item.id, url, username);
      onUpdated?.(updated);
    } catch (removeError) {
      setError(
        removeError instanceof Error ? removeError.message : "Unable to delete document."
      );
    } finally {
      setBusy(false);
      setConfirmIndex(null);
    }
  };

  const removeSupporting = async (index: number) => {
    if (!item.id) return;
    const target = supporting[index];
    setBusy(true);
    setError("");
    try {
      await deleteStorageFileByUrl(target?.url);
      const next = supporting.filter((_, i) => i !== index);
      const updated = await setImportOtherDocuments(item.id, next, username);
      onUpdated?.(updated);
    } catch (removeError) {
      setError(
        removeError instanceof Error ? removeError.message : "Unable to delete document."
      );
    } finally {
      setBusy(false);
      setConfirmIndex(null);
    }
  };

  return (
    <div className="border-t border-zinc-200 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
          Documents
        </p>
        <DocumentsDownloadAll
          item={item}
          documents={documents}
          disabled={!documents.length}
          downloadLabel={downloadLabel}
        />
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {documents.length === 0 ? (
          <p className="text-[12px] text-zinc-400">No documents uploaded.</p>
        ) : (
          documents.map((doc, index) => (
            <ImportDocumentLink
              key={`${doc.url}-${index}`}
              label={doc.name || `Document ${index + 1}`}
              doc={doc}
              removeDisabled={busy || !canManage}
              onRemove={
                canManage
                  ? () => removeListed(doc.url)
                  : undefined
              }
            />
          ))
        )}
      </div>

      {canManage && (
        <div
          className="mt-3 space-y-2 rounded-xl border border-zinc-200 p-3"
          onClick={(event) => event.stopPropagation()}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
            Supporting documents
          </p>
          {supporting.map((doc, index) => (
            <div key={`${doc.url}-${index}`} className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <ImportDocumentLink label={doc.name || `Document ${index + 1}`} doc={doc} />
              </div>
              <button
                type="button"
                disabled={busy}
                title="Remove file"
                onClick={() => setConfirmIndex(index)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
              >
                <X size={12} />
              </button>
            </div>
          ))}
          <div className="flex gap-2">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Document name"
              className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
            />
            <button
              type="button"
              onClick={() => void addDoc()}
              disabled={busy || !name.trim() || !file}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-40"
            >
              {adding ? <Spinner size={12} /> : <Plus size={12} />}
              {adding ? "Uploading…" : "Add"}
            </button>
          </div>
          <FileInputWithClip onChange={setFile} disabled={busy} />
          {error && <p className="text-[11px] text-red-500">{error}</p>}
        </div>
      )}
      <ConfirmDialog
        open={confirmIndex !== null}
        title="Remove supporting document"
        message="Remove this file from the job and delete it from storage?"
        confirmLabel="Remove"
        onCancel={() => setConfirmIndex(null)}
        onConfirm={() => {
          if (confirmIndex !== null) return removeSupporting(confirmIndex);
        }}
      />
    </div>
  );
}

function DocumentsDownloadAll({
  item,
  documents,
  disabled,
  downloadLabel = "Download all",
}: {
  item: FreightForward;
  documents: FreightForwardDocument[];
  disabled: boolean;
  downloadLabel?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleDownload = async (format: DownloadFormat) => {
    setBusy(true);
    setError("");
    try {
      await downloadMergedImportDocuments(
        item,
        getImportJobNo(item) ? `${getImportJobNo(item)}-documents` : undefined,
        documents,
        format
      );
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "Unable to download documents."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="text-right" onClick={(event) => event.stopPropagation()}>
      <DownloadFormatMenu
        disabled={busy || disabled}
        onSelect={(format) => void handleDownload(format)}
        trigger={
          <button
            type="button"
            disabled={busy || disabled}
            className="rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
          >
            {busy ? <BusyLabel>Preparing...</BusyLabel> : downloadLabel}
          </button>
        }
      />
      {error && <p className="mt-1 text-[11px] text-red-500">{error}</p>}
    </div>
  );
}
