/**
 * Reads ICEGATE mails from the company Gmail mailboxes every 5 minutes and fills
 * in Import → Z type BE and T type BE (number, date and PDFs). The mail formats and the
 * rules for a job are in icegateMail.ts.
 *
 * There are two mailboxes (see MAILBOXES): the main one gets the mails of J Matadee
 * (INCJJ6) and NDR (INNPK6), the HVS one those of Sri City (INTAS6). They are read
 * the same way; the port in the mail decides the job, not the mailbox. When one
 * cannot be opened, the other is still read.
 *
 * Secrets (set once, never in code):
 *   firebase functions:secrets:set ICEGATE_MAIL_USER           # the main Gmail address
 *   firebase functions:secrets:set ICEGATE_MAIL_PASSWORD       # its Google app password
 *   firebase functions:secrets:set ICEGATE_HVS_MAIL_USER       # the HVS Gmail address
 *   firebase functions:secrets:set ICEGATE_HVS_MAIL_PASSWORD   # its Google app password
 * Params (functions/.env):
 *   ICEGATE_ENV             dev (default) or prod: which data mails update
 *   ICEGATE_LOOKBACK_DAYS   how far back the very first run reads
 *
 * The mailboxes are opened read-only: mails stay unread and are never moved.
 *
 * A PDF is downloaded only once its job is found: many BOEs in the mailboxes are
 * not jobs of the app.
 *
 * A mail is tried when it arrives. When it fits no job yet it waits, and is tried
 * again as soon as a job with its EZ No or BE number is saved (updatedAt moves).
 * Trying every waiting mail on a timer costs far too many reads, so that is only
 * a daily safety net.
 *
 * icegateMails/{id} logs every mail with its result:
 *   applied   the job was updated (or already had the data)
 *   waiting   no single matching job yet, see `reason`; kept for 30 days
 *   expired   still no match after 30 days
 *   failed    cannot be used, see `reason`
 * icegateMails/_state (main) and _state_hvs hold the last mail read of each
 * mailbox. Delete one to read its look-back days again; mails already logged are not repeated.
 * icegateMails/_state_jobs holds up to when changed jobs were looked at.
 */
import { FieldValue, Filter, Timestamp, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import * as logger from "firebase-functions/logger";
import { defineSecret, defineString } from "firebase-functions/params";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { ImapFlow, type FetchMessageObject } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import { createHash, randomUUID } from "node:crypto";
import {
  applyAck,
  applyPdf,
  boeSection,
  ezSections,
  ezRefVariants,
  isVerifiedSender,
  MAIL_SENDER,
  isSectionOpen,
  jobMailKeys,
  jobPort,
  keepsPdf,
  parseAck,
  parseSubject,
  pdfFilePrefix,
  portMatchesJob,
  type AckRecord,
  type MailSubject,
  type PdfKind,
  type Section,
  type SkipReason,
  type ZtypeJob,
} from "./icegateMail";
import { isImportJob, type TruckJob } from "./truckMessage";

const ICEGATE_MAIL_USER = defineSecret("ICEGATE_MAIL_USER");
const ICEGATE_MAIL_PASSWORD = defineSecret("ICEGATE_MAIL_PASSWORD");
const ICEGATE_HVS_MAIL_USER = defineSecret("ICEGATE_HVS_MAIL_USER");
const ICEGATE_HVS_MAIL_PASSWORD = defineSecret("ICEGATE_HVS_MAIL_PASSWORD");
const ICEGATE_ENV = defineString("ICEGATE_ENV", { default: "dev" });
const ICEGATE_LOOKBACK_DAYS = defineString("ICEGATE_LOOKBACK_DAYS", { default: "7" });

type MailboxId = "main" | "hvs";
const MAILBOXES = [
  { id: "main", user: ICEGATE_MAIL_USER, password: ICEGATE_MAIL_PASSWORD, stateDoc: "_state" },
  {
    id: "hvs",
    user: ICEGATE_HVS_MAIL_USER,
    password: ICEGATE_HVS_MAIL_PASSWORD,
    stateDoc: "_state_hvs",
  },
] as const satisfies { id: MailboxId; [key: string]: unknown }[];
type Mailbox = (typeof MAILBOXES)[number];
/** The mailboxes that could be opened in this run. */
type Clients = Map<MailboxId, ImapFlow>;

const SENDER_DOMAIN = "icegate.gov.in";
const UPDATED_BY = "ICEGATE mail";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
/** Mails listed, and waiting mails tried, in one run. The rest wait for the next run. */
const MAX_MAILS_PER_RUN = 500;
const MAX_TRIES_PER_RUN = 150;
/** Changed jobs looked at in one run. The rest wait for the next run. */
const MAX_CHANGED_JOBS = 300;
/** A job saved just before the last look may have become visible just after it. */
const CHANGED_OVERLAP = 10 * 1000;
/** Firestore's limit for one "in" search. */
const MAX_IN = 30;
/** Start nothing new after this long; the function itself stops at 270 seconds. */
const RUN_TIME = 3.5 * MINUTE;
/** A mail that keeps failing to load is logged and skipped, so it cannot block later mails. */
const MAX_READ_ATTEMPTS = 12;
const WAIT_DAYS = 30;
/** EZ ref numbers can come round again; jobs untouched for longer are not considered. */
const JOB_LOOKBACK_DAYS = 180;

const FOLDER: Record<PdfKind, string> = {
  first: "import/z-type",
  ooc: "import/z-type",
  etranshipment: "import/etranshipment",
  egatepass: "import/egatepass",
};

type Env = "dev" | "prod";
type StoredFile = { name: string; url: string };
type FailReason = "sender_not_verified" | "unreadable_ack" | "no_pdf" | "mail_not_readable";
type WaitReason =
  | SkipReason
  | "job_not_found"
  | "port_mismatch"
  | "multiple_jobs"
  | "mail_not_found"
  | "mailbox_unavailable";

/** What a log entry asks for. */
type Task = ({ kind: "ack" } & AckRecord) | { kind: PdfKind; boeNo: string; boeDate: string };
type LogEntry = Task & {
  status: string;
  messageId: string;
  receivedAt: Timestamp;
  /** Where the mail is. Entries from before there were two mailboxes have none: main. */
  mailbox?: MailboxId;
};

/** Raise when another kind of mail is added: the look-back days are then read again, once. */
const MAIL_KINDS_VERSION = 2;
type State = { version?: number; uidValidity?: string; lastUid?: number; failedUid?: number; attempts?: number };

const db = () => getFirestore();
const col = (env: Env, name: string) => db().collection(env === "dev" ? `dev_${name}` : name);
const mails = (env: Env) => col(env, "icegateMails");
const mailId = (messageId: string) =>
  createHash("sha256").update(messageId).digest("hex").slice(0, 40);

function currentEnv(): Env {
  const env = ICEGATE_ENV.value().trim();
  if (env === "dev" || env === "prod") return env;
  throw new Error(`ICEGATE_ENV must be "dev" or "prod", not "${env}".`);
}

// ── mailbox → log ──────────────────────────────────────────────────────────

/** Gmail's check of the sender: the topmost header, as Gmail adds it on arrival. */
const authResults = (mail: ParsedMail) =>
  mail.headerLines.find((header) => header.key === "authentication-results")?.line;

function isFromIcegate(mail: ParsedMail, kind: MailSubject["kind"]) {
  const from = mail.from?.value ?? [];
  return (
    from.length === 1 &&
    from[0].address?.toLowerCase() === MAIL_SENDER[kind] &&
    isVerifiedSender(authResults(mail), SENDER_DOMAIN)
  );
}

const isPdf = (content: Buffer) => content.subarray(0, 1024).includes("%PDF-");

async function download(client: ImapFlow, uid: number): Promise<ParsedMail | null> {
  const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
  return message && message.source ? simpleParser(message.source) : null;
}

/** One log entry per BOE in the mail, all created together. */
async function logMail(
  env: Env,
  mail: {
    mailbox: MailboxId;
    messageId: string;
    subject: string;
    receivedAt: Timestamp;
    auth?: string;
  },
  result: { tasks: Task[] } | { fail: FailReason }
) {
  const id = mailId(mail.messageId);
  const common = {
    mailbox: mail.mailbox,
    messageId: mail.messageId,
    subject: mail.subject.slice(0, 500),
    receivedAt: mail.receivedAt,
    loggedAt: FieldValue.serverTimestamp(),
  };
  const first = mails(env).doc(id);
  await db().runTransaction(async (tx) => {
    if ((await tx.get(first)).exists) return;
    if ("fail" in result) {
      tx.create(first, {
        ...common,
        status: "failed",
        reason: result.fail,
        // Shows why Gmail's check did not pass.
        authResults: (mail.auth ?? "").slice(0, 1000),
      });
      return;
    }
    result.tasks.forEach((task, index) => {
      tx.create(index ? mails(env).doc(`${id}-${index + 1}`) : first, {
        ...common,
        ...task,
        status: "waiting",
        // Oldest first: the .ack comes before the PDFs of the same BOE.
        nextTryAt: mail.receivedAt,
      });
    });
  });
}

/** An .ack is read at once; a PDF mail says everything needed in its subject. */
async function readTasks(client: ImapFlow, uid: number, subject: MailSubject) {
  if (subject.kind !== "ack") return { result: { tasks: [subject] } };
  const mail = await download(client, uid);
  if (!mail) throw new Error("The mail has no content.");
  const auth = authResults(mail);
  if (!isFromIcegate(mail, "ack")) return { auth, result: { fail: "sender_not_verified" as const } };
  const records = mail.attachments.flatMap((file) => parseAck(file.content.toString("latin1")));
  if (!records.length) return { auth, result: { fail: "unreadable_ack" as const } };
  return { auth, result: { tasks: records.map((record) => ({ kind: "ack" as const, ...record })) } };
}

async function logNewMails(
  env: Env,
  mailbox: Mailbox,
  client: ImapFlow,
  folder: string,
  deadline: number
) {
  const stateRef = mails(env).doc(mailbox.stateDoc);
  const state = ((await stateRef.get()).data() ?? {}) as State;
  const uidValidity = client.mailbox ? `${folder}:${client.mailbox.uidValidity}` : folder;
  const lastUid =
    state.uidValidity === uidValidity && state.version === MAIL_KINDS_VERSION
      ? (state.lastUid ?? 0)
      : 0;
  const lookback = Number(ICEGATE_LOOKBACK_DAYS.value()) || 7;
  const senders = [...new Set(Object.values(MAIL_SENDER))].map((from) => ({ from }));
  const found = await client.search(
    lastUid
      ? { or: senders, uid: `${lastUid + 1}:*` }
      : { or: senders, since: new Date(Date.now() - lookback * DAY) },
    { uid: true }
  );
  // "n:*" always includes the newest mail, even when it is older than n.
  const uids = (found || [])
    .filter((uid) => uid > lastUid)
    .sort((a, b) => a - b)
    .slice(0, MAX_MAILS_PER_RUN);
  if (!uids.length) return;

  const query = { uid: true, envelope: true, internalDate: true } as const;
  const listed = new Map<number, FetchMessageObject>();
  for (const item of await client.fetchAll(uids.join(","), query, { uid: true })) {
    // When someone reads a mail meanwhile, Gmail adds entries without a subject,
    // also for mails that were not asked for.
    if (item.envelope) listed.set(item.uid, item);
  }

  let done = lastUid;
  let logged = 0;
  let failed: State = {};
  try {
    for (const uid of uids) {
      if (Date.now() > deadline) break;
      const item = listed.get(uid) ?? (await client.fetchOne(String(uid), query, { uid: true }));
      // Deleted since the search.
      if (!item) {
        done = uid;
        continue;
      }
      const { subject: text = "", from, messageId } = item.envelope ?? {};
      const subject = parseSubject(text);
      const wanted =
        subject && from?.[0]?.address?.toLowerCase() === MAIL_SENDER[subject.kind] ? subject : null;
      if (wanted || !item.envelope) {
        const info = {
          mailbox: mailbox.id,
          messageId:
            messageId || `${mailbox.id === "main" ? "" : `${mailbox.id}:`}${uidValidity}:${uid}`,
          subject: text,
          receivedAt: Timestamp.fromDate(new Date(item.internalDate ?? Date.now())),
        };
        try {
          if (!wanted) throw new Error("The mail came without its subject.");
          // Known from an earlier reading; do not download it again.
          if ((await mails(env).doc(mailId(info.messageId)).get()).exists) {
            done = uid;
            continue;
          }
          const { auth, result } = await readTasks(client, uid, wanted);
          await logMail(env, { ...info, auth }, result);
        } catch (error) {
          const attempts = state.failedUid === uid ? (state.attempts ?? 0) + 1 : 1;
          if (attempts < MAX_READ_ATTEMPTS) {
            failed = { failedUid: uid, attempts };
            throw error;
          }
          logger.error("ICEGATE mail skipped", { mailbox: mailbox.id, uid, error });
          await logMail(env, info, { fail: "mail_not_readable" });
        }
        logged += 1;
      }
      done = uid;
    }
  } finally {
    await stateRef.set({ version: MAIL_KINDS_VERSION, uidValidity, lastUid: done, ...failed });
    logger.info("ICEGATE mailbox read", { env, mailbox: mailbox.id, listed: uids.length, logged });
  }
}

// ── log → job ──────────────────────────────────────────────────────────────

/**
 * Stored under ICEGATE's own file name, which is unique for a BOE and moment.
 * ICEGATE often mails the same file twice; both then give the same URL, and the
 * job gets it once.
 */
async function storePdf(
  env: Env,
  task: Task & { kind: PdfKind },
  section: Section,
  name: string,
  content: Buffer
) {
  const folder = section === "t" && task.kind !== "egatepass" ? "import/t-type" : FOLDER[task.kind];
  const bucket = getStorage().bucket();
  const safeName = name.replace(/[^\w.\-() ]+/g, "_").slice(-120);
  const path = `${env === "dev" ? "dev/" : ""}${folder}/${pdfFilePrefix(task.kind, task.boeNo)}${safeName}`;
  const file = bucket.file(path);
  let token = "";
  if ((await file.exists())[0]) {
    const [metadata] = await file.getMetadata();
    token = String(metadata.metadata?.firebaseStorageDownloadTokens ?? "").split(",")[0];
  }
  if (!token) {
    token = randomUUID();
    await file.save(content, {
      resumable: false,
      contentType: "application/pdf",
      metadata: { metadata: { firebaseStorageDownloadTokens: token } },
    });
  }
  return {
    name,
    url: `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`,
  };
}

async function fetchPdfs(
  env: Env,
  clients: Clients,
  entry: LogEntry & { kind: PdfKind },
  section: Section
): Promise<{ files: StoredFile[] } | { fail: FailReason } | { reason: WaitReason }> {
  const client = clients.get(entry.mailbox ?? "main");
  if (!client?.usable) return { reason: "mailbox_unavailable" };
  const uids = await client.search({ header: { "message-id": entry.messageId } }, { uid: true });
  const mail = uids && uids.length ? await download(client, uids[0]) : null;
  if (!mail) return { reason: "mail_not_found" };
  if (!isFromIcegate(mail, entry.kind)) return { fail: "sender_not_verified" };
  const pdfs = mail.attachments.filter((attachment) => isPdf(attachment.content));
  if (!pdfs.length) return { fail: "no_pdf" };
  const files: StoredFile[] = [];
  for (const pdf of pdfs) {
    const name = pdf.filename?.trim() || `${entry.kind}.pdf`;
    files.push(await storePdf(env, entry, section, name, pdf.content));
  }
  return { files };
}

/** The one job of the mail. For a PDF also the section that has its BE number. */
async function findJob(
  env: Env,
  task: Task
): Promise<{ id: string; section?: Section } | { reason: WaitReason }> {
  // One search, not one per field: each search costs a read even when it finds nothing.
  const snap = await col(env, "freightForward")
    .where(
      task.kind === "ack"
        ? Filter.or(
            Filter.where("ezRefNumber", "in", ezRefVariants(task.ezRef)),
            Filter.where("tEzRefNumber", "in", ezRefVariants(task.ezRef))
          )
        : Filter.or(
            Filter.where("inwardBoeNo", "==", task.boeNo),
            Filter.where("inwardBoeNos", "array-contains", task.boeNo),
            Filter.where("importTTypeBoeNo", "==", task.boeNo),
            Filter.where("tTypeBoeNos", "array-contains", task.boeNo)
          )
    )
    .get();

  const since = Date.now() - JOB_LOOKBACK_DAYS * DAY;
  const found = new Map<string, ZtypeJob>();
  for (const docSnap of snap.docs) {
    const job = docSnap.data() as ZtypeJob;
    const updatedAt = docSnap.get("updatedAt");
    if (!isImportJob(job as TruckJob)) continue;
    if (updatedAt instanceof Timestamp && updatedAt.toMillis() < since) continue;
    found.set(docSnap.id, job);
  }

  let matches = [...found];
  if (task.kind === "ack" && matches.length) {
    // Shows which jobs share the EZ No and which of them is at the mail's port.
    logger.info("ICEGATE port check", {
      env,
      ezRef: task.ezRef,
      mailPort: task.port,
      boeNo: task.boeNo,
      jobs: matches.map(([, job]) => ({
        job: job.importJobNumber || job.jobNumber || "",
        port: jobPort(job) ?? "unknown",
        ezIn: ezSections(job, task.ezRef).join("+"),
      })),
    });
    matches = matches.filter(([, job]) => portMatchesJob(job, task.port));
    if (!matches.length) return { reason: "port_mismatch" };
    // A repeated mail, or a number staff already typed: stay with that job.
    const entered = matches.filter(([, job]) => boeSection(job, task.boeNo));
    if (entered.length) matches = entered;
    else if (matches.length > 1) {
      const open = matches.filter(([, job]) =>
        ezSections(job, task.ezRef).some((section) => isSectionOpen(job, section))
      );
      if (open.length) matches = open;
    }
  } else if (task.kind !== "ack") {
    matches = matches.filter(([, job]) => boeSection(job, task.boeNo));
  }
  if (!matches.length) return { reason: "job_not_found" };
  if (matches.length > 1) return { reason: "multiple_jobs" };
  const [id, job] = matches[0];
  return { id, section: boeSection(job, task.boeNo) };
}

/**
 * The safety net for waiting mails: once a day, and after three days every third
 * day. A saved job brings its mails back at once, see mailsOfChangedJobs().
 */
function nextTry(receivedAt: Timestamp, reason: string | undefined) {
  if (reason === "mailbox_unavailable") return Timestamp.fromMillis(Date.now() + 4 * MINUTE);
  // The job that is corrected may no longer have the number of the mail.
  if (reason === "multiple_jobs") return Timestamp.fromMillis(Date.now() + 60 * MINUTE);
  const age = Date.now() - receivedAt.toMillis();
  return Timestamp.fromMillis(Date.now() + (age > 3 * DAY ? 3 * DAY : DAY));
}

async function applyEntry(
  env: Env,
  clients: Clients,
  logRef: FirebaseFirestore.DocumentReference,
  entry: LogEntry
) {
  let found = await findJob(env, entry);
  let files: StoredFile[] = [];
  if ("id" in found && entry.kind !== "ack" && keepsPdf(found.section ?? "z", entry.kind)) {
    const pdfs = await fetchPdfs(env, clients, entry, found.section ?? "z");
    if ("fail" in pdfs) {
      await logRef.update({
        status: "failed",
        reason: pdfs.fail,
        nextTryAt: FieldValue.delete(),
      });
      logger.warn("ICEGATE mail rejected", { env, id: logRef.id, reason: pdfs.fail });
      return pdfs.fail;
    }
    if ("reason" in pdfs) found = pdfs;
    else files = pdfs.files;
  }
  const target = found;
  const outcome = await db().runTransaction(async (tx) => {
    if ((await tx.get(logRef)).get("status") !== "waiting") return "already_done";

    let reason: WaitReason | undefined = "reason" in target ? target.reason : undefined;
    if ("id" in target) {
      const jobRef = col(env, "freightForward").doc(target.id);
      const job = (await tx.get(jobRef)).data() as ZtypeJob | undefined;
      const saved = { savedBy: UPDATED_BY, savedAt: Timestamp.now() };
      const sections = job && entry.kind === "ack" ? ezSections(job, entry.ezRef) : [];
      const update =
        !job || !isImportJob(job as TruckJob)
          ? null
          : entry.kind === "ack"
            ? sections.length && portMatchesJob(job, entry.port)
              ? applyAck(job, entry, saved, sections)
              : null
            : applyPdf(job, entry, files, saved);
      if (update?.ok) {
        const changed = Object.keys(update.fields);
        if (changed.length) {
          tx.update(jobRef, {
            ...update.fields,
            ...(changed.includes("importInwardBoeEntries")
              ? { importBoeInInwardSaveAudit: { updatedBy: UPDATED_BY, updatedAt: saved.savedAt } }
              : {}),
            ...(changed.includes("importTTypeEntries")
              ? { importTTypeBoeSaveAudit: { updatedBy: UPDATED_BY, updatedAt: saved.savedAt } }
              : {}),
            updatedBy: UPDATED_BY,
            // The app's incremental sync relies on updatedAt moving forward.
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        tx.update(logRef, {
          status: "applied",
          jobId: target.id,
          section: update.section,
          cardId: update.cardId,
          changedFields: changed,
          // Kept so that a wrong replacement can be put back.
          ...(update.replaced ? { replacedBoeNo: update.replaced } : {}),
          appliedAt: FieldValue.serverTimestamp(),
          reason: FieldValue.delete(),
          nextTryAt: FieldValue.delete(),
        });
        if (update.replaced) {
          logger.warn("ICEGATE number replaced", {
            env,
            job: job?.importJobNumber || job?.jobNumber || "",
            section: update.section,
            oldBoeNo: update.replaced,
            newBoeNo: entry.boeNo,
          });
        }
        return "applied";
      }
      reason = update ? update.reason : "job_not_found";
    }

    const expired = Date.now() - entry.receivedAt.toMillis() > WAIT_DAYS * DAY;
    tx.update(logRef, {
      status: expired ? "expired" : "waiting",
      reason,
      jobId: "id" in target ? target.id : FieldValue.delete(),
      nextTryAt: expired ? FieldValue.delete() : nextTry(entry.receivedAt, reason),
    });
    return reason;
  });
  logger.info("ICEGATE mail processed", {
    env,
    mailbox: entry.mailbox ?? "main",
    id: logRef.id,
    kind: entry.kind,
    boeNo: entry.boeNo,
    ...(entry.kind === "ack" ? { ezRef: entry.ezRef, mailPort: entry.port } : {}),
    outcome,
  });
  return outcome;
}

/** PDFs of a BOE that were waiting for its inward number, oldest first. */
async function waitingPdfs(env: Env, boeNo: string) {
  const snap = await mails(env).where("boeNo", "==", boeNo).get();
  return snap.docs
    .filter((docSnap) => docSnap.get("status") === "waiting" && docSnap.get("kind") !== "ack")
    .sort((a, b) => a.get("receivedAt").toMillis() - b.get("receivedAt").toMillis());
}

type MailDoc = FirebaseFirestore.QueryDocumentSnapshot;

/**
 * Waiting mails with the EZ No or BE number of a job saved since the last look.
 * `done` moves the look forward; call it once the mails are dealt with.
 */
async function mailsOfChangedJobs(
  env: Env
): Promise<{ docs: MailDoc[]; done: () => Promise<unknown> }> {
  const stateRef = mails(env).doc("_state_jobs");
  const seen = (await stateRef.get()).get("jobsSeen") as Timestamp | undefined;
  const save = (jobsSeen: Timestamp) => stateRef.set({ jobsSeen });
  const now = Timestamp.fromMillis(Date.now() - CHANGED_OVERLAP);
  // The first run: every waiting mail still has a try of its own coming.
  if (!seen) return { docs: [], done: () => save(now) };

  const changed = await col(env, "freightForward")
    .where("updatedAt", ">", seen)
    .orderBy("updatedAt")
    .limit(MAX_CHANGED_JOBS)
    .get();
  if (changed.empty) return { docs: [], done: async () => undefined };

  const keys = changed.docs
    .map((docSnap) => docSnap.data())
    .filter((job) => isImportJob(job as TruckJob))
    .map((job) => jobMailKeys(job as ZtypeJob));
  const search = async (field: "ezRef" | "boeNo", all: string[]) => {
    const values = [...new Set(all)];
    const found: MailDoc[] = [];
    for (let start = 0; start < values.length; start += MAX_IN) {
      const snap = await mails(env)
        .where("status", "==", "waiting")
        .where(field, "in", values.slice(start, start + MAX_IN))
        .get();
      found.push(...snap.docs);
    }
    return found;
  };
  const acks = await search("ezRef", keys.flatMap((key) => key.ezRefs));
  // An .ack is matched by its EZ No only.
  const pdfs = (await search("boeNo", keys.flatMap((key) => key.boeNos))).filter(
    (docSnap) => docSnap.get("kind") !== "ack"
  );
  const last = changed.docs[changed.docs.length - 1].get("updatedAt") as Timestamp;
  return {
    docs: [...acks, ...pdfs].sort(
      (a, b) => a.get("receivedAt").toMillis() - b.get("receivedAt").toMillis()
    ),
    done: () => save(changed.size < MAX_CHANGED_JOBS ? now : last),
  };
}

async function applyWaiting(env: Env, clients: Clients, deadline: number) {
  // When this fails, new mails are still handled and the same jobs are looked at next time.
  const changed = await mailsOfChangedJobs(env).catch((error) => {
    logger.error("ICEGATE changed jobs could not be read", { env, error });
    return null;
  });
  const snap = await mails(env)
    .where("nextTryAt", "<=", Timestamp.now())
    .orderBy("nextTryAt")
    .limit(MAX_TRIES_PER_RUN)
    .get();
  // One at a time and in order: several .ack mails may fill cards of one job.
  const queue = [
    ...new Map(
      [...(changed?.docs ?? []), ...snap.docs].map((docSnap) => [docSnap.id, docSnap])
    ).values(),
  ];
  /** Mails of changed jobs that were not tried yet. */
  const open = new Map(changed?.docs.map((docSnap) => [docSnap.id, docSnap.ref]));
  const appliedIds = new Set<string>();
  for (let docSnap = queue.shift(); docSnap; docSnap = queue.shift()) {
    if (Date.now() > deadline) break;
    if (appliedIds.has(docSnap.id)) continue;
    try {
      const entry = docSnap.data() as LogEntry;
      const outcome = await applyEntry(env, clients, docSnap.ref, entry);
      open.delete(docSnap.id);
      if (outcome !== "applied") continue;
      appliedIds.add(docSnap.id);
      // The inward number is on the job now, so its PDFs need not wait for their next try.
      if (entry.kind === "ack") queue.unshift(...(await waitingPdfs(env, entry.boeNo)));
    } catch (error) {
      logger.error("ICEGATE mail could not be applied", { env, id: docSnap.id, error });
    }
  }
  if (!changed) return;
  // Out of time, or failed: these come first in the next run.
  for (const ref of open.values()) await ref.update({ nextTryAt: Timestamp.now() });
  await changed.done();
  if (changed.docs.length) {
    logger.info("ICEGATE changed jobs checked", { env, mails: changed.docs.length, left: open.size });
  }
}

async function openMailbox(mailbox: Mailbox) {
  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: {
      user: mailbox.user.value().trim(),
      // Google shows app passwords in groups of four.
      pass: mailbox.password.value().replace(/\s+/g, ""),
    },
    logger: false,
  });
  // Without a listener a dropped connection would crash the whole run.
  client.on("error", (error: unknown) =>
    logger.warn("ICEGATE mailbox connection error", { mailbox: mailbox.id, error })
  );
  try {
    await client.connect();
    // All Mail also has mails that were archived or filed under a label.
    const folders = await client.list();
    const folder = folders.find((entry) => entry.specialUse === "\\All")?.path ?? "INBOX";
    // Held until the client is closed.
    await client.getMailboxLock(folder, { readOnly: true });
    return { mailbox, client, folder };
  } catch (error) {
    client.close();
    throw error;
  }
}

async function run(env: Env) {
  const deadline = Date.now() + RUN_TIME;
  // A mailbox that fails must not hold up the other one, nor the mails already logged.
  const errors: unknown[] = [];
  const failed = (mailbox: Mailbox, error: unknown) => {
    logger.error("ICEGATE mailbox could not be read", { mailbox: mailbox.id, error });
    errors.push(error);
  };
  const results = await Promise.all(
    MAILBOXES.map((mailbox) => openMailbox(mailbox).catch((error) => failed(mailbox, error)))
  );
  const open = results.flatMap((result) => (result ? [result] : []));
  try {
    await Promise.all(
      open.map(({ mailbox, client, folder }) =>
        logNewMails(env, mailbox, client, folder, deadline).catch((error) => failed(mailbox, error))
      )
    );
    await applyWaiting(
      env,
      new Map(open.map(({ mailbox, client }) => [mailbox.id, client])),
      deadline
    );
  } finally {
    await Promise.all(open.map(({ client }) => client.logout().catch(() => client.close())));
  }
  // Marks the run as failed in the function's log.
  if (errors.length) throw errors[0];
}

export const icegateInbox = onSchedule(
  {
    schedule: "every 5 minutes",
    region: "us-central1",
    maxInstances: 1,
    timeoutSeconds: 270,
    memory: "512MiB",
    secrets: MAILBOXES.flatMap((mailbox) => [mailbox.user, mailbox.password]),
  },
  async () => {
    await run(currentEnv());
  }
);
