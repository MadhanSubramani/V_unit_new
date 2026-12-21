/**
 * Accounts → "Send mail": emails the consignee a zip of the job's documents
 * through the company Zoho mailbox (SMTP).
 *
 * KEEP IN SYNC with lib/import/accountsMail.ts (the app shows the same subject
 * and document list as a preview before sending).
 *
 * Secrets (set once, never in code):
 *   firebase functions:secrets:set ZOHO_SMTP_USER       # e.g. accounts@yourdomain.com
 *   firebase functions:secrets:set ZOHO_SMTP_PASSWORD   # Zoho app-specific password
 * Optional params (functions/.env): ZOHO_SMTP_HOST (default smtp.zoho.in),
 * ZOHO_FROM_NAME (default "V Unit Logistics").
 *
 * Safety: requests for the dev copy never reach customers. A dev send goes to
 * its recipients only if every one is listed in the DEV_TEST_RECIPIENTS secret;
 * otherwise it is redirected to the sender mailbox, marked [DEV], listing who
 * it would have gone to.
 */
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { defineSecret, defineString } from "firebase-functions/params";
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { createHash } from "node:crypto";
import nodemailer from "nodemailer";
import { zipStoredFiles } from "./zip";

const ZOHO_SMTP_USER = defineSecret("ZOHO_SMTP_USER");
const ZOHO_SMTP_PASSWORD = defineSecret("ZOHO_SMTP_PASSWORD");
/** Comma-separated addresses that dev test sends may really go to. */
const DEV_TEST_RECIPIENTS = defineSecret("DEV_TEST_RECIPIENTS");
const ZOHO_SMTP_HOST = defineString("ZOHO_SMTP_HOST", { default: "smtp.zoho.in" });
const ZOHO_FROM_NAME = defineString("ZOHO_FROM_NAME", { default: "V Unit Logistics" });

/** Zoho rejects large messages; keep the zip comfortably under the limit. */
const MAX_ZIP_BYTES = 20 * 1024 * 1024;
const ALLOWED_FILE_HOSTS = [
  "firebasestorage.googleapis.com",
  "storage.googleapis.com",
];

type Env = "dev" | "prod";
type Doc = { name?: string; url?: string };
type Job = Record<string, unknown> & {
  consignmentName?: string;
  mbl?: string;
  hbl?: string;
  inwardBoeNo?: string;
  importTTypeBoeNo?: string;
  importJobNumber?: string;
  jobNumber?: string;
  isDeleted?: boolean;
  importAccountsBillingStatus?: string;
};

const db = () => getFirestore();
const col = (env: Env, name: string) => db().collection(env === "dev" ? `dev_${name}` : name);

// ── job data helpers (mirror the app) ───────────────────────────────────────

function clean(value: unknown) {
  const text = typeof value === "string" ? value.trim() : "";
  return text && text !== "—" ? text : "";
}

function attachments(value: unknown): Doc[] {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.filter((doc): doc is Doc => !!doc && typeof doc === "object" && !!(doc as Doc).url);
}

export function docGroups(job: Job) {
  return [
    {
      label: "Pre allot",
      docs: [
        ...attachments(job.importCommercialInvoiceAttachment),
        ...attachments(job.importPackingListAttachment),
      ],
    },
    { label: "DO invoice", docs: attachments(job.importDoInvoiceAttachment) },
    { label: "T type OOC", docs: attachments(job.importTTypeBoeAttachment) },
    { label: "Z type inward BOE", docs: attachments(job.importInwardBoeAttachment) },
    { label: "Tax invoice", docs: attachments(job.importAccountsTaxInvoiceAttachment) },
  ];
}

function containerNumbers(job: Job) {
  const list = Array.isArray(job.containers) ? (job.containers as { containerNumber?: string }[]) : [];
  const numbers = list.map((c) => clean(c?.containerNumber)).filter(Boolean);
  if (numbers.length) return numbers;
  return [clean(job.containerNumber)].filter(Boolean);
}

function hblNumbers(job: Job) {
  const entries = Array.isArray(job.hblEntries) ? (job.hblEntries as { number?: string }[]) : [];
  const numbers = entries.map((e) => clean(e?.number)).filter(Boolean);
  return numbers.length ? numbers : [clean(job.hbl)].filter(Boolean);
}

function tTypeNumbers(job: Job) {
  const entries = Array.isArray(job.importTTypeEntries)
    ? (job.importTTypeEntries as { boeNo?: string }[])
    : [];
  const numbers = entries.map((e) => clean(e?.boeNo)).filter(Boolean);
  return numbers.length ? numbers : [clean(job.importTTypeBoeNo)].filter(Boolean);
}

export function buildSubject(job: Job) {
  const containers = containerNumbers(job);
  const hbls = hblNumbers(job);
  const tType = tTypeNumbers(job);
  return [
    clean(job.consignmentName),
    clean(job.mbl) && `MBL: ${clean(job.mbl)}`,
    hbls.length && `HBL: ${hbls.join(", ")}`,
    containers.length && `${containers.length} x Container: ${containers.join(", ")}`,
    clean(job.inwardBoeNo) && `Z type BE: ${clean(job.inwardBoeNo)}`,
    tType.length && `T type BE: ${tType.join(", ")}`,
  ]
    .filter(Boolean)
    .join(" | ");
}

function jobNo(job: Job) {
  return clean(job.importJobNumber) || clean(job.jobNumber) || "Job";
}

function safeName(value: string) {
  return value.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim() || "document";
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ── permissions ─────────────────────────────────────────────────────────────

async function assertCanSend(request: CallableRequest, env: Env) {
  const token = request.auth?.token;
  if (!token) throw new HttpsError("unauthenticated", "Please log in again.");
  const sameEnv = token.env === env;
  const liveAdminOnDev = token.env === "prod" && env === "dev" && token.role === "admin";
  if (!sameEnv && !liveAdminOnDev) {
    throw new HttpsError("permission-denied", "You don't have access to this data.");
  }
  const profileSnap = await col(token.env as Env, "users").doc(String(token.userId ?? "")).get();
  const profile = (profileSnap.data() ?? {}) as {
    username?: string;
    importRoles?: string[];
    appModules?: string[];
    moduleAccess?: Record<string, string>;
  };
  const name = clean(profile.username) || clean(token.userId) || "user";
  if (token.role === "admin") return name;
  const roles = profile.importRoles ?? [];
  const canOpen = roles.length ? roles.includes("accounts") : !(profile.appModules ?? []).length;
  const canEdit = profile.moduleAccess?.accounts !== "view";
  if (!canOpen || !canEdit) {
    throw new HttpsError("permission-denied", "You need edit access to Accounts to send this mail.");
  }
  return name;
}

// ── files ───────────────────────────────────────────────────────────────────

async function download(doc: Doc): Promise<Uint8Array> {
  let url: URL;
  try {
    url = new URL(String(doc.url));
  } catch {
    throw new HttpsError("failed-precondition", `"${doc.name ?? "A file"}" has an invalid link.`);
  }
  if (url.protocol !== "https:" || !ALLOWED_FILE_HOSTS.includes(url.hostname)) {
    throw new HttpsError("failed-precondition", `"${doc.name ?? "A file"}" is not stored in the app.`);
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new HttpsError("unavailable", `Could not download "${doc.name ?? "a file"}" (${response.status}).`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function buildZip(job: Job) {
  const entries: { path: string; data: Uint8Array }[] = [];
  const files: string[] = [];
  let total = 0;
  const seen = new Set<string>();
  const groups = docGroups(job);
  for (const [groupIndex, group] of groups.entries()) {
    const groupEntries: { doc: Doc; data: Uint8Array }[] = [];
    for (const doc of group.docs) {
      const data = await download(doc);
      // Same file uploaded twice (e.g. one INV+PL PDF in both old fields): send once.
      const hash = createHash("sha256").update(data).digest("hex");
      if (seen.has(hash)) continue;
      seen.add(hash);
      groupEntries.push({ doc, data });
    }
    for (const [docIndex, { doc, data }] of groupEntries.entries()) {
      total += data.byteLength;
      if (total > MAX_ZIP_BYTES) {
        throw new HttpsError(
          "failed-precondition",
          "The documents are larger than 20 MB, too big to email. Please compress them first."
        );
      }
      const suffix = groupEntries.length > 1 ? ` (${docIndex + 1})` : "";
      const path = `${groupIndex + 1}. ${group.label}${suffix} - ${safeName(doc.name ?? "document")}`;
      entries.push({ path, data });
      files.push(path);
    }
  }
  if (!entries.length) {
    throw new HttpsError("failed-precondition", "No documents to send yet.");
  }
  return { zip: zipStoredFiles(entries), files };
}

/** Subject, bodies and the zip for one job (no sending — used by the callable and tests). */
export async function composeMail(
  job: Job,
  to: string[],
  isDev: boolean,
  fromName: string,
  redirected = isDev
) {
  const { zip, files } = await buildZip(job);
  const subject = buildSubject(job);
  const containers = containerNumbers(job);
  const lines: [string, string][] = [
    ["Job no", jobNo(job)],
    ["Consignee", clean(job.consignmentName)],
    ["MBL", clean(job.mbl)],
    ["HBL", hblNumbers(job).join(", ")],
    ["Containers", containers.length ? `${containers.length} — ${containers.join(", ")}` : ""],
    ["Z type BE no", clean(job.inwardBoeNo)],
    ["T type BE no", tTypeNumbers(job).join(", ")],
  ];
  const filled = lines.filter(([, value]) => value);
  const devNote = redirected
    ? `[DEV TEST — not sent to the customer. Would have gone to: ${to.join(", ")}]\n\n`
    : "";
  const text =
    devNote +
    `Dear Sir/Madam,\n\nPlease find attached the documents for the shipment below.\n\n` +
    filled.map(([label, value]) => `${label}: ${value}`).join("\n") +
    `\n\nAttached (zip):\n` +
    files.map((file) => `  ${file}`).join("\n") +
    `\n\nRegards,\n${fromName}`;
  const html =
    (redirected
      ? `<p style="color:#b45309"><b>DEV TEST — not sent to the customer.</b> Would have gone to: ${escapeHtml(to.join(", "))}</p>`
      : "") +
    `<p>Dear Sir/Madam,</p><p>Please find attached the documents for the shipment below.</p>` +
    `<table cellpadding="4" style="border-collapse:collapse;font-size:13px">` +
    filled
      .map(
        ([label, value]) =>
          `<tr><td style="color:#71717a">${escapeHtml(label)}</td><td><b>${escapeHtml(value)}</b></td></tr>`
      )
      .join("") +
    `</table><p>Attached (zip):</p><ol>` +
    files.map((file) => `<li>${escapeHtml(file.replace(/^\d+\.\s*/, ""))}</li>`).join("") +
    `</ol><p>Regards,<br/>${escapeHtml(fromName)}</p>`;

  return {
    subject: isDev ? `[DEV] ${subject}` : subject,
    plainSubject: subject,
    text,
    html,
    files,
    zip,
    zipName: `${safeName(jobNo(job))} - documents.zip`,
  };
}

// ── callable ────────────────────────────────────────────────────────────────

export const sendAccountsMail = onCall(
  {
    secrets: [ZOHO_SMTP_USER, ZOHO_SMTP_PASSWORD, DEV_TEST_RECIPIENTS],
    timeoutSeconds: 120,
    memory: "512MiB",
  },
  async (request) => {
    const input = (request.data ?? {}) as { env?: unknown; jobId?: unknown; to?: unknown };
    const env: Env = input.env === "dev" ? "dev" : input.env === "prod" ? "prod" : (() => {
      throw new HttpsError("invalid-argument", "Unknown environment.");
    })();
    const sender = await assertCanSend(request, env);

    const jobId = clean(input.jobId);
    if (!jobId) throw new HttpsError("invalid-argument", "Job is required.");
    const jobRef = col(env, "freightForward").doc(jobId);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) throw new HttpsError("not-found", "Job not found.");
    const job = jobSnap.data() as Job;
    if (job.isDeleted) throw new HttpsError("failed-precondition", "This job is in trash.");
    if (job.importAccountsBillingStatus !== "completed") {
      throw new HttpsError("failed-precondition", "Complete billing before sending the mail.");
    }

    // Recipients must be emails saved on this consignee's KYC.
    const consignee = clean(job.consignmentName).toLowerCase();
    const kycSnap = await col(env, "kyc").get();
    const kyc = kycSnap.docs
      .map((d) => d.data() as { companyName?: string; email?: string; emails?: string[] })
      .find((entry) => clean(entry.companyName).toLowerCase() === consignee);
    if (!kyc) throw new HttpsError("failed-precondition", "No KYC found for this consignee.");
    const allowed = new Set(
      (kyc.emails?.length ? kyc.emails : [kyc.email ?? ""])
        .map((email) => clean(email).toLowerCase())
        .filter(Boolean)
    );
    const requested = Array.isArray(input.to) ? input.to.map((v) => clean(v).toLowerCase()) : [];
    const to = [...new Set(requested.filter((email) => allowed.has(email)))];
    if (!to.length || to.length !== new Set(requested).size) {
      throw new HttpsError("invalid-argument", "Choose recipients from the consignee's KYC emails.");
    }

    const smtpUser = ZOHO_SMTP_USER.value();
    const isDev = env === "dev";
    const devTestList = DEV_TEST_RECIPIENTS.value()
      .split(",")
      .map((email) => clean(email).toLowerCase())
      .filter(Boolean);
    const redirected = isDev && !to.every((email) => devTestList.includes(email));
    const deliverTo = redirected ? [smtpUser] : to;
    const fromName = ZOHO_FROM_NAME.value();
    const mail = await composeMail(job, to, isDev, fromName, redirected);

    const transport = nodemailer.createTransport({
      host: ZOHO_SMTP_HOST.value(),
      port: 465,
      secure: true,
      auth: { user: smtpUser, pass: ZOHO_SMTP_PASSWORD.value() },
    });
    try {
      await transport.sendMail({
        from: { name: fromName, address: smtpUser },
        to: deliverTo,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        attachments: [
          {
            filename: mail.zipName,
            content: Buffer.from(mail.zip),
            contentType: "application/zip",
          },
        ],
      });
    } catch (error) {
      console.error("sendAccountsMail SMTP error", error);
      throw new HttpsError("unavailable", "The mail server rejected the message. Please try again.");
    }

    await jobRef.update({
      importAccountsMailSentAt: FieldValue.serverTimestamp(),
      importAccountsMailSentBy: sender,
      importAccountsMailSentTo: to,
      importAccountsMailLog: FieldValue.arrayUnion({
        sentAt: Timestamp.now(),
        sentBy: sender,
        to,
        subject: mail.plainSubject,
        files: mail.files,
        ...(isDev ? { devTest: true, deliveredTo: deliverTo } : {}),
      }),
      // The app's incremental sync relies on updatedAt moving forward.
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: sender,
    });

    return {
      sentTo: to,
      files: mail.files,
      subject: mail.plainSubject,
      sizeBytes: mail.zip.byteLength,
      devTest: isDev,
      redirected,
    };
  }
);
