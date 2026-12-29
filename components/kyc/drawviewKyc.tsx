"use client";

import { useState } from "react";
import {
  Building2,
  Download,
  FileCheck2,
  Files,
  FileText,
  IdCard,
  MessageSquareText,
  Phone,
} from "lucide-react";
import { Kyc, KycDocument } from "@/types/kyc";
import { normalizeDocArray } from "@/lib/kyc/normalizeKyc";
import { isGstActive } from "@/lib/gst/parseGstStatus";
import {
  collectKycDocuments,
  downloadKycDocument,
  downloadMergedKycDocuments,
} from "@/lib/kyc/kycDocuments";
import DownloadFormatMenu from "@/components/shared/DownloadFormatMenu";
import { DownloadFormat } from "@/lib/import/mergeDocuments";
import { BusyLabel } from "@/components/shared/Loader";
import { DetailSection, Info } from "@/components/freightForward/DetailParts";
import { DrawerHeader, PRIMARY_BUTTON_CLASS } from "@/components/shared/DrawerParts";
import StatusChip from "@/components/shared/StatusChip";

interface Props {
  open: boolean;
  onClose: () => void;
  kyc?: Kyc | null;
}

export default function KycViewDrawer({ open, onClose, kyc }: Props) {
  if (!open || !kyc) return null;

  const aadharDocs = normalizeDocArray(kyc.directorAadhar);
  const panDocs = normalizeDocArray(kyc.directorPan);
  const supportingDocs = normalizeDocArray(kyc.supportingDocuments);

  return (
    <>
      <div onClick={onClose} className="fixed inset-0 z-40 animate-fade-in bg-navy/40 backdrop-blur-sm" />

      <div className="fixed right-0 top-0 z-50 flex h-screen w-full max-w-2xl animate-slide-in-right flex-col bg-background shadow-2xl">
        <DrawerHeader
          icon={IdCard}
          eyebrow={kyc.fileNo ? `KYC details · File ${kyc.fileNo}` : "KYC details"}
          title={kyc.companyName || "KYC"}
          badge={kyc.gstStatus ? <GstStatusChip status={kyc.gstStatus} /> : undefined}
          onClose={onClose}
        />

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <DetailSection icon={Building2} title="Company" tone="blue">
            <div className="grid grid-cols-2 gap-x-5 gap-y-4">
              <Info label="File No" value={kyc.fileNo} />
              <Info label="Company Name" value={kyc.companyName} />
              <div className="col-span-full">
                <FieldWithDoc label="GSTIN" value={kyc.gstin} doc={kyc.gstinDocument} />
              </div>
              <Info label="Billing Address" value={kyc.billingAddress} full />
              <div className="col-span-full">
                <p className="text-[12px] text-zinc-500">Branch Addresses</p>
                {kyc.branchAddresses?.length ? (
                  <ul className="mt-1.5 space-y-2">
                    {kyc.branchAddresses.map((addr, i) => (
                      <li
                        key={i}
                        className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-800"
                      >
                        {addr}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-0.5 text-sm font-semibold text-zinc-900">—</p>
                )}
              </div>
            </div>
          </DetailSection>

          <DetailSection icon={FileCheck2} title="Registration" tone="teal">
            <div className="grid grid-cols-2 gap-x-5 gap-y-4">
              <FieldWithDoc label="PAN" value={kyc.pan ?? ""} doc={kyc.panDocument} />
              <FieldWithDoc label="IEC" value={kyc.iec ?? ""} doc={kyc.iecDocument} />
              <FieldWithDoc label="AD Code" value={kyc.adCode ?? ""} doc={kyc.adCodeDocument} />
            </div>
          </DetailSection>

          <DetailSection icon={FileText} title="Letter of intent" tone="amber">
            <div className="grid grid-cols-2 gap-x-5 gap-y-4">
              <Info label="LOI No" value={kyc.loiNo} />
              <Info label="LOI Date" value={kyc.loiDate} />
              <FieldWithDoc label="LOI Document" doc={kyc.loiDocument} />
            </div>
          </DetailSection>

          <DetailSection icon={Phone} title="Contact" tone="green">
            <div className="grid grid-cols-2 gap-x-5 gap-y-4">
              <Info
                label="Email"
                value={(kyc.emails?.length ? kyc.emails : [kyc.email]).filter(Boolean).join(", ")}
              />
              <Info
                label="Phone"
                value={(kyc.phones?.length ? kyc.phones : [kyc.phone]).filter(Boolean).join(", ")}
              />
            </div>
          </DetailSection>

          <DetailSection icon={Files} title="Documents" tone="blue">
            <div className="space-y-4">
              <MultiDocField label="Director Aadhaar" docs={aadharDocs} />
              <MultiDocField label="Director PAN" docs={panDocs} />
              <MultiDocField label="Supporting Documents" docs={supportingDocs} />
            </div>
          </DetailSection>

          <DetailSection icon={MessageSquareText} title="Remarks" tone="grey">
            {(kyc.remarks ?? []).length === 0 ? (
              <p className="text-xs text-zinc-500">No remarks yet.</p>
            ) : (
              <div className="space-y-2">
                {(kyc.remarks ?? []).map((entry, index) => (
                  <div
                    key={`${entry.text}-${index}`}
                    className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs"
                  >
                    <p className="font-medium text-zinc-800">{entry.text}</p>
                    <p className="mt-0.5 text-zinc-500">{entry.updatedBy}</p>
                  </div>
                ))}
              </div>
            )}
          </DetailSection>
        </div>

        <KycDownloadAllFooter kyc={kyc} />
      </div>
    </>
  );
}

function EmptyValue() {
  return (
    <div className="rounded-xl border border-dashed border-zinc-200 px-3 py-2 text-xs text-zinc-500">
      No data
    </div>
  );
}

function FileChip({ doc }: { doc: KycDocument }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-1 text-[12px] text-zinc-700">
      <span className="truncate">{doc.name}</span>
      <button
        type="button"
        className="shrink-0 text-zinc-500 hover:text-zinc-900"
        title="Open"
        onClick={() => downloadKycDocument(doc)}
      >
        <Download size={12} />
      </button>
    </span>
  );
}

function FieldWithDoc({
  label,
  value,
  doc,
}: {
  label: string;
  value?: string;
  doc?: KycDocument;
}) {
  return (
    <div>
      <p className="text-[12px] text-zinc-500">{label}</p>
      {value !== undefined && (
        <div className="mt-0.5 break-words text-sm font-semibold text-zinc-900">
          {value || "—"}
        </div>
      )}
      {doc ? (
        <div className={value !== undefined ? "mt-2" : ""}>
          <FileChip doc={doc} />
        </div>
      ) : (
        <p className={`${value !== undefined ? "mt-1.5" : ""} text-[12px] text-zinc-500`}>
          No file uploaded
        </p>
      )}
    </div>
  );
}

function GstStatusChip({ status }: { status: string }) {
  const active = isGstActive(status);
  if (active === true) return <StatusChip label="GST Active" tone="done" />;
  if (active === false) return <StatusChip label="GST Inactive" tone="bad" />;
  return <StatusChip label={status} tone="off" />;
}

function MultiDocField({ label, docs }: { label: string; docs: KycDocument[] }) {
  return (
    <div>
      <p className="mb-1.5 text-[12px] text-zinc-500">{label}</p>
      {docs.length ? (
        <div className="flex flex-wrap gap-1.5">
          {docs.map((doc, i) => (
            <FileChip key={`${doc.url}-${i}`} doc={doc} />
          ))}
        </div>
      ) : (
        <EmptyValue />
      )}
    </div>
  );
}

function KycDownloadAllFooter({ kyc }: { kyc: Kyc }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const documents = collectKycDocuments(kyc);

  const handleDownload = async (format: DownloadFormat) => {
    setBusy(true);
    setError("");
    try {
      await downloadMergedKycDocuments(kyc, format);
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
    <div className="shrink-0 border-t border-zinc-200 bg-white px-4 py-3 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-zinc-900">
            Documents
          </p>
          <p className="mt-0.5 text-[12px] text-zinc-600">
            {documents.length
              ? `${documents.length} file${documents.length === 1 ? "" : "s"} uploaded`
              : "No files uploaded"}
          </p>
        </div>
        <DownloadFormatMenu
          disabled={busy || !documents.length}
          onSelect={(format) => void handleDownload(format)}
          trigger={
            <button
              type="button"
              disabled={busy || !documents.length}
              className={PRIMARY_BUTTON_CLASS}
            >
              {busy ? <BusyLabel>Preparing...</BusyLabel> : "Download all"}
            </button>
          }
        />
      </div>
      {error && <p className="mt-2 text-[12px] text-red-500">{error}</p>}
    </div>
  );
}
