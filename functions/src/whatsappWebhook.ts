/**
 * WhatsApp (Meta Cloud API) webhook: a truck allocation message sent to the
 * company number fills in the Truck status of the matching Import job.
 * The message format is described in truckMessage.ts.
 *
 * Secrets (set once, never in code):
 *   firebase functions:secrets:set WHATSAPP_APP_SECRET     # Meta app → Settings → Basic
 *   firebase functions:secrets:set WHATSAPP_VERIFY_TOKEN   # any long random text; also typed into Meta
 * Params (functions/.env):
 *   WHATSAPP_ENV               dev (default) or prod: which data messages update
 *   WHATSAPP_NUMBER            number that receives the messages
 *   WHATSAPP_ALLOWED_SENDERS   comma-separated mobiles; empty = nobody
 *
 * Every text message is logged in whatsappMessages/{messageId} with its result.
 * The log also makes Meta's repeat deliveries harmless.
 */
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { defineSecret, defineString } from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import { onRequest } from "firebase-functions/v2/https";
import { createHmac, timingSafeEqual } from "node:crypto";
import { normalizeMobile } from "./mobile";
import {
  buildTruckPatch,
  isImportJob,
  jobHasContainer,
  parseTruckMessage,
  type ParseFailure,
  type TruckJob,
  type TruckMessage,
} from "./truckMessage";

const WHATSAPP_APP_SECRET = defineSecret("WHATSAPP_APP_SECRET");
const WHATSAPP_VERIFY_TOKEN = defineSecret("WHATSAPP_VERIFY_TOKEN");
const WHATSAPP_ENV = defineString("WHATSAPP_ENV", { default: "dev" });
const WHATSAPP_NUMBER = defineString("WHATSAPP_NUMBER", { default: "919280077166" });
const WHATSAPP_ALLOWED_SENDERS = defineString("WHATSAPP_ALLOWED_SENDERS", { default: "" });

/** Jobs untouched for longer than this are not considered. */
const JOB_LOOKBACK_DAYS = 180;
const MAX_LOGGED_TEXT = 2000;

type Env = "dev" | "prod";
type Result =
  | "applied"
  | "sender_not_allowed"
  | ParseFailure
  | "job_not_found"
  | "multiple_jobs"
  | "transport_completed";

type IncomingMessage = {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
};
type WebhookBody = {
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { display_phone_number?: string };
        messages?: IncomingMessage[];
        statuses?: unknown[];
      };
    }[];
  }[];
};

const db = () => getFirestore();
const col = (env: Env, name: string) => db().collection(env === "dev" ? `dev_${name}` : name);

function currentEnv(): Env {
  const env = WHATSAPP_ENV.value().trim();
  if (env === "dev" || env === "prod") return env;
  throw new Error(`WHATSAPP_ENV must be "dev" or "prod", not "${env}".`);
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function hasValidSignature(rawBody: Buffer | undefined, header: string | undefined) {
  const secret = WHATSAPP_APP_SECRET.value().trim();
  if (!secret || !rawBody || !header) return false;
  return safeEqual(header, `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`);
}

/** Digits with country code; also works for Meta's US test number, which normalizeMobile rejects. */
function receiverDigits(value: string | undefined) {
  return (normalizeMobile(value) ?? value ?? "").replace(/\D/g, "");
}

function isAllowedSender(from: string | undefined) {
  const sender = normalizeMobile(from);
  return (
    sender !== null &&
    WHATSAPP_ALLOWED_SENDERS.value()
      .split(",")
      .some((entry) => normalizeMobile(entry) === sender)
  );
}

/**
 * The one open job carrying the container. Firestore cannot query inside the
 * containers list, so recent jobs are read (needed fields only) and compared.
 */
async function findJob(
  env: Env,
  containerNumber: string
): Promise<{ id: string } | { result: Result }> {
  const since = Timestamp.fromMillis(Date.now() - JOB_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  const snap = await col(env, "freightForward")
    .where("updatedAt", ">=", since)
    .select(
      "containers",
      "containerNumber",
      "jobNumber",
      "useForImport",
      "isDeleted",
      "importTransportCompleted"
    )
    .get();
  const jobs = snap.docs.filter((docSnap) => {
    const job = docSnap.data() as TruckJob;
    return isImportJob(job) && jobHasContainer(job, containerNumber);
  });
  const open = jobs.filter((docSnap) => docSnap.get("importTransportCompleted") !== true);
  if (open.length === 1) return { id: open[0].id };
  if (open.length > 1) return { result: "multiple_jobs" };
  return { result: jobs.length ? "transport_completed" : "job_not_found" };
}

async function handleMessage(env: Env, message: IncomingMessage) {
  const text = message.text?.body ?? "";
  // Message ids are base64 and may contain "/", which a document id cannot.
  const logRef = col(env, "whatsappMessages").doc(String(message.id).replace(/\//g, "_"));
  if ((await logRef.get()).exists) return;

  let parsed: TruckMessage | undefined;
  let jobId: string | undefined;
  let result: Result | undefined;

  if (!isAllowedSender(message.from)) {
    result = "sender_not_allowed";
  } else {
    const parse = parseTruckMessage(text);
    if (!parse.ok) {
      result = parse.reason;
    } else {
      parsed = parse.data;
      const found = await findJob(env, parsed.containerNumber);
      if ("id" in found) jobId = found.id;
      else result = found.result;
    }
  }

  const outcome = await db().runTransaction(async (tx) => {
    if ((await tx.get(logRef)).exists) return "duplicate";
    let final = result;
    let truckIndex: number | undefined;

    if (!final && parsed && jobId) {
      const jobRef = col(env, "freightForward").doc(jobId);
      const job = (await tx.get(jobRef)).data() as TruckJob | undefined;
      const patch =
        job && isImportJob(job) && jobHasContainer(job, parsed.containerNumber)
          ? buildTruckPatch(job, parsed)
          : null;
      if (!job || !patch) {
        final = "job_not_found";
      } else if (job.importTransportCompleted === true) {
        final = "transport_completed";
      } else {
        final = "applied";
        truckIndex = patch.truckIndex;
        tx.update(jobRef, {
          ...patch.fields,
          importScanningResult:
            patch.fields.importTruckDetails[0].importScanningResult ?? FieldValue.delete(),
          updatedBy: "WhatsApp",
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    tx.create(logRef, {
      from: message.from ?? "",
      text: text.slice(0, MAX_LOGGED_TEXT),
      sentAt: Number(message.timestamp) ? Timestamp.fromMillis(Number(message.timestamp) * 1000) : null,
      receivedAt: FieldValue.serverTimestamp(),
      result: final,
      parsed: parsed ?? null,
      jobId: jobId ?? null,
      truckIndex: truckIndex ?? null,
    });
    return final;
  });
  logger.info("WhatsApp truck message", { env, messageId: logRef.id, outcome, jobId });
}

export const whatsappWebhook = onRequest(
  { invoker: "public", secrets: [WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN] },
  async (req, res) => {
    // Meta checks the URL once, when it is saved in the app settings.
    if (req.method === "GET") {
      const token = WHATSAPP_VERIFY_TOKEN.value().trim();
      const given = String(req.query["hub.verify_token"] ?? "");
      if (req.query["hub.mode"] === "subscribe" && token && safeEqual(given, token)) {
        res.type("text/plain").send(String(req.query["hub.challenge"] ?? ""));
      } else {
        res.sendStatus(403);
      }
      return;
    }
    if (req.method !== "POST") {
      res.sendStatus(405);
      return;
    }
    if (!hasValidSignature(req.rawBody, req.get("x-hub-signature-256"))) {
      res.sendStatus(401);
      return;
    }

    try {
      const env = currentEnv();
      const number = receiverDigits(WHATSAPP_NUMBER.value());
      for (const entry of (req.body as WebhookBody)?.entry ?? []) {
        for (const change of entry.changes ?? []) {
          const receiver = receiverDigits(change.value?.metadata?.display_phone_number);
          const messages = change.value?.messages ?? [];
          const forUs = change.field === "messages" && number !== "" && receiver === number;
          const texts = forUs ? messages.filter((m) => m.id && m.type === "text") : [];
          if (texts.length < messages.length || !messages.length) {
            // No message text or full numbers here: just enough to see why nothing happened.
            logger.info("WhatsApp event ignored", {
              field: change.field ?? "",
              receiverMatches: receiver === number,
              receiverEnding: receiver.slice(-4),
              messageTypes: messages.map((m) => m.type ?? "unknown"),
              statusUpdates: change.value?.statuses?.length ?? 0,
            });
          }
          for (const message of texts) await handleMessage(env, message);
        }
      }
      res.sendStatus(200);
    } catch (error) {
      // Meta sends the message again after an error; the log prevents repeats.
      logger.error("WhatsApp webhook failed", error);
      res.sendStatus(500);
    }
  }
);
