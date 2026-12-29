/**
 * Mobile numbers allowed to update trucks by WhatsApp, kept in
 * whatsappSettings/allowlist. Admins manage them on the Users page
 * (adminWhatsappSenders in index.ts); browsers cannot read or write the document.
 * Until a list is saved, WHATSAPP_ALLOWED_SENDERS in functions/.env is used.
 * A saved empty list means nobody.
 */
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { defineString } from "firebase-functions/params";
import { normalizeMobile } from "./mobile";

const WHATSAPP_ENV = defineString("WHATSAPP_ENV", { default: "dev" });
const WHATSAPP_ALLOWED_SENDERS = defineString("WHATSAPP_ALLOWED_SENDERS", { default: "" });

/** Kept low while messages go to Meta's test number, which allows 5 phones in all. */
export const MAX_SENDERS = 3;

type Env = "dev" | "prod";

/** Which data the messages update. */
export function whatsappEnv(): Env {
  const env = WHATSAPP_ENV.value().trim();
  if (env === "dev" || env === "prod") return env;
  throw new Error(`WHATSAPP_ENV must be "dev" or "prod", not "${env}".`);
}

const settingsRef = (env: Env) =>
  getFirestore()
    .collection(env === "dev" ? "dev_whatsappSettings" : "whatsappSettings")
    .doc("allowlist");

const clean = (values: unknown[]) =>
  values
    .map((value) => normalizeMobile(String(value ?? "")))
    .filter((value): value is string => value !== null);

export async function allowedSenders(env: Env): Promise<{ numbers: string[]; updatedBy: string }> {
  const snap = await settingsRef(env).get();
  const saved: unknown = snap.get("numbers");
  if (Array.isArray(saved)) {
    return { numbers: clean(saved), updatedBy: String(snap.get("updatedBy") ?? "") };
  }
  return { numbers: clean(WHATSAPP_ALLOWED_SENDERS.value().split(",")), updatedBy: "" };
}

export async function saveAllowedSenders(env: Env, numbers: string[], updatedBy: string) {
  await settingsRef(env).set({ numbers, updatedBy, updatedAt: FieldValue.serverTimestamp() });
}
