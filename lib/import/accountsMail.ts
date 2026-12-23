import { httpsCallable } from "firebase/functions";
import { functions } from "@/lib/firebase";
import { IS_DEV_DB } from "@/lib/firebaseEnv";
import { getContainersFromRecord } from "@/lib/freightForward/containers";
import { normalizeAttachments } from "@/lib/import/attachments";
import { getImportPreAllotDocs } from "@/lib/import/boeInWorkflow";
import { getTTypeBoeNoDisplay } from "@/lib/import/boeOutWorkflow";
import { getHblEntries } from "@/lib/import/hbl";
import type { FreightForward, FreightForwardDocument } from "@/types/freightForward";
import type { Kyc } from "@/types/kyc";

/**
 * Accounts → "Send mail": what goes to the consignee.
 * KEEP IN SYNC with functions/src/accountsMail.ts (the server builds the real
 * mail from the job; this copy is only for the preview in the dialog).
 */

export type AccountsMailDocGroup = {
  label: string;
  docs: FreightForwardDocument[];
};

/** Preview: hide repeats of the same file (the server also skips identical content). */
function uniqueDocs(docs: FreightForwardDocument[]) {
  const seen = new Set<string>();
  return docs.filter((doc) => {
    const keys = [doc.url, (doc.name ?? "").trim().toLowerCase()].filter(Boolean);
    if (keys.some((key) => seen.has(key))) return false;
    keys.forEach((key) => seen.add(key));
    return true;
  });
}

/** Zip order: Pre alert, DO invoice, T BE OOC, Z BE (inward BOE), Tax invoice. */
export function getAccountsMailDocGroups(item: FreightForward): AccountsMailDocGroup[] {
  return [
    { label: "Pre alert", docs: uniqueDocs(getImportPreAllotDocs(item)) },
    { label: "DO invoice", docs: normalizeAttachments(item.importDoInvoiceAttachment) },
    { label: "T type OOC", docs: normalizeAttachments(item.importTTypeBoeAttachment) },
    { label: "Z type inward BOE", docs: normalizeAttachments(item.importInwardBoeAttachment) },
    { label: "Tax invoice", docs: normalizeAttachments(item.importAccountsTaxInvoiceAttachment) },
  ];
}

function clean(value: string | undefined | null) {
  const text = (value ?? "").trim();
  return text && text !== "—" ? text : "";
}

function hblNumbers(item: FreightForward) {
  const fromEntries = getHblEntries(item)
    .map((entry) => clean(entry.number))
    .filter(Boolean);
  return fromEntries.length ? fromEntries : [clean(item.hbl)].filter(Boolean);
}

export function buildAccountsMailSubject(item: FreightForward) {
  const containers = getContainersFromRecord(item)
    .map((container) => {
      const number = clean(container.containerNumber);
      const size = clean(container.containerSize);
      return number ? `${number}${size ? ` - ${size}` : ""}` : "";
    })
    .filter(Boolean);
  const parts = [
    clean(item.consignmentName),
    clean(item.mbl) && `MBL: ${clean(item.mbl)}`,
    hblNumbers(item).length && `HBL: ${hblNumbers(item).join(", ")}`,
    containers.length && `${containers.length} x Container: ${containers.join(", ")}`,
    clean(item.inwardBoeNo) && `Z type BE: ${clean(item.inwardBoeNo)}`,
    clean(getTTypeBoeNoDisplay(item)) && `T type BE: ${clean(getTTypeBoeNoDisplay(item))}`,
  ];
  return parts.filter(Boolean).join(" | ");
}

/** Consignee emails from KYC (matched on company name, as the job form does). */
export function getConsigneeEmails(item: FreightForward, kycList: Kyc[]) {
  const name = clean(item.consignmentName).toLowerCase();
  const kyc = kycList.find((entry) => clean(entry.companyName).toLowerCase() === name);
  if (!kyc) return { kyc: null, emails: [] as string[] };
  const emails = (kyc.emails?.length ? kyc.emails : [kyc.email])
    .map((email) => clean(email))
    .filter((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  return { kyc, emails: [...new Set(emails)] };
}

export type SendAccountsMailResult = {
  sentTo: string[];
  files: string[];
  subject: string;
  sizeBytes: number;
  devTest?: boolean;
  /** Dev only: true when the mail went to the company mailbox instead. */
  redirected?: boolean;
};

export async function sendAccountsMail(jobId: string, to: string[]) {
  const call = httpsCallable<
    { env: "dev" | "prod"; jobId: string; to: string[] },
    SendAccountsMailResult
  >(functions, "sendAccountsMail", { timeout: 120_000 });
  const result = await call({ env: IS_DEV_DB ? "dev" : "prod", jobId, to });
  return result.data;
}
