"use client";

import { useState } from "react";
import FileInputWithClip from "@/components/import/FileInputWithClip";
import ImportDocumentLink from "@/components/import/ImportDocumentLink";
import {
  clearImportNamedAttachment,
  saveImportNamedAttachment,
  type ImportNamedAttachmentField,
} from "@/lib/freightForward/freightForward";
import { normalizeAttachments } from "@/lib/import/attachments";
import { getBoeCardDocs } from "@/lib/import/boeCards";
import { uploadDocument } from "@/lib/kyc/uploadDocument";
import { FreightForward } from "@/types/freightForward";

export default function ImportNamedFileField({
  item,
  field,
  label,
  folder,
  username,
  disabled,
  onUpdated,
  extraFields = [],
  card,
}: {
  item: FreightForward;
  field: ImportNamedAttachmentField;
  /** Older fields whose files are shown (and removable) here too; uploads go to `field`. */
  extraFields?: ImportNamedAttachmentField[];
  label: string;
  folder: string;
  username: string;
  disabled?: boolean;
  onUpdated: (item: FreightForward) => void;
  /** Show and upload only one BOE card's files (see getBoeCardDocs). */
  card?: { id: string; isFirst: boolean };
}) {
  const [uploads, setUploads] = useState(0);
  const [error, setError] = useState("");

  const upload = async (file: File) => {
    if (!item.id) return;
    setUploads((count) => count + 1);
    setError("");
    try {
      const uploaded = await uploadDocument(file, folder);
      onUpdated(
        await saveImportNamedAttachment(
          item.id,
          field,
          { name: file.name, url: uploaded.url, ...(card ? { boeRef: card.id } : {}) },
          username
        )
      );
    } catch (uploadError) {
      setError(
        uploadError instanceof Error ? uploadError.message : `Unable to upload ${file.name}.`
      );
    } finally {
      setUploads((count) => count - 1);
    }
  };

  const remove = async (source: ImportNamedAttachmentField, url: string) => {
    if (!item.id || disabled) return;
    setError("");
    try {
      onUpdated(await clearImportNamedAttachment(item.id, source, username, url));
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Unable to remove file.");
    }
  };

  const docs = [field, ...extraFields].flatMap((source) =>
    (card
      ? getBoeCardDocs(item[source], card.id, card.isFirst)
      : normalizeAttachments(item[source])
    ).map((doc) => ({ ...doc, source }))
  );

  return (
    <div className="space-y-2 text-xs">
      <p className="font-medium text-zinc-700">{label}</p>
      {docs.length > 0 && (
        <div className="space-y-2">
          {docs.map((doc, index) => (
            <ImportDocumentLink
              key={`${doc.url}-${index}`}
              label={`${label} ${docs.length > 1 ? index + 1 : ""}`.trim()}
              doc={doc}
              removeDisabled={disabled}
              onRemove={() => remove(doc.source, doc.url)}
            />
          ))}
        </div>
      )}
      <FileInputWithClip
        disabled={disabled}
        uploading={uploads > 0}
        multiple
        onChange={(file) => {
          if (file) void upload(file);
        }}
      />
      {error && <p className="text-[10px] text-red-500">{error}</p>}
    </div>
  );
}
