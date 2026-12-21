import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { col } from "@/lib/firebaseEnv";

export const FREIGHT_JOB_NUMBER_PREFIX = "FF0";
export const FREIGHT_COUNTER_DOC = "freightForward";

export const IMPORT_JOB_NUMBER_PREFIX = "IMP";
export const IMPORT_COUNTER_DOC = "importLiner";

/**
 * Zone-based Import job prefixes. A job's CFS/SEZ (code or name) decides the
 * prefix; each prefix has its own running counter (HVS001, JMF001, NDR001…).
 * Jobs whose zone is not listed here keep the legacy IMP sequence.
 */
export const IMPORT_ZONE_PREFIXES: {
  prefix: string;
  label: string;
  codes: string[];
  names: string[];
}[] = [
  { prefix: "HVS", label: "SRICITY (INTAS6)", codes: ["INTAS6"], names: ["sricity", "sri city"] },
  { prefix: "JMF", label: "J MATADEE (INCJJ6)", codes: ["INCJJ6"], names: ["j matadee", "jmatadee", "j. matadee"] },
  { prefix: "NDR", label: "NDR (INNPK6)", codes: ["INNPK6"], names: ["ndr"] },
];

const IMPORT_PREFIXES = [
  IMPORT_JOB_NUMBER_PREFIX,
  ...IMPORT_ZONE_PREFIXES.map((zone) => zone.prefix),
];
const IMPORT_JOB_NUMBER_REGEX = new RegExp(`^(${IMPORT_PREFIXES.join("|")})(\\d+)$`);

function norm(value?: string | null) {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/** Resolve the Import prefix for a zone code / name (falls back to IMP). */
export function getImportJobPrefixForZone(code?: string | null, name?: string | null) {
  const c = norm(code);
  const n = norm(name);
  for (const zone of IMPORT_ZONE_PREFIXES) {
    if (c && zone.codes.some((entry) => norm(entry) === c)) return zone.prefix;
  }
  for (const zone of IMPORT_ZONE_PREFIXES) {
    if (n && zone.names.some((entry) => n === entry || n.startsWith(`${entry} `))) {
      return zone.prefix;
    }
    if (n && zone.codes.some((entry) => n.split(/\s*[-–|]\s*/)[0] === norm(entry))) {
      return zone.prefix;
    }
  }
  return IMPORT_JOB_NUMBER_PREFIX;
}

export function getImportCounterDoc(prefix: string) {
  return prefix === IMPORT_JOB_NUMBER_PREFIX
    ? IMPORT_COUNTER_DOC
    : `importJob_${prefix}`;
}

/** Prefix of an Import-sequence number (IMP / HVS / JMF / NDR), else null. */
export function getImportJobNumberPrefix(jobNumber?: string | null) {
  const match = (jobNumber ?? "").trim().match(IMPORT_JOB_NUMBER_REGEX);
  return match ? match[1] : null;
}

function parseJobSeq(jobNumber?: string, prefix = FREIGHT_JOB_NUMBER_PREFIX): number {
  if (!jobNumber?.startsWith(prefix)) return 0;
  const seq = parseInt(jobNumber.slice(prefix.length), 10);
  return Number.isNaN(seq) ? 0 : seq;
}

let freightSeedPromise: Promise<void> | null = null;

/** One-time seed from existing records when the counter doc is missing. */
export async function ensureFreightForwardCounterSeeded() {
  const counterRef = doc(db, col("counters"), FREIGHT_COUNTER_DOC);
  const existing = await getDoc(counterRef);
  if (existing.exists()) return;

  if (!freightSeedPromise) {
    freightSeedPromise = (async () => {
      const snapshot = await getDocs(collection(db, col("freightForward")));
      let maxSeq = 0;
      for (const docSnap of snapshot.docs) {
        maxSeq = Math.max(
          maxSeq,
          parseJobSeq(docSnap.data().jobNumber as string | undefined)
        );
      }
      await setDoc(counterRef, { lastSeq: maxSeq }, { merge: true });
    })().finally(() => {
      freightSeedPromise = null;
    });
  }

  await freightSeedPromise;
}

const importSeedPromises = new Map<string, Promise<void>>();

function parseImportSeq(value: unknown, prefix: string) {
  if (typeof value !== "string") return 0;
  const match = value.trim().match(IMPORT_JOB_NUMBER_REGEX);
  if (!match || match[1] !== prefix) return 0;
  const seq = parseInt(match[2], 10);
  return Number.isNaN(seq) ? 0 : seq;
}

/**
 * Seed an Import counter (per prefix) from existing jobs, checking both
 * jobNumber (Import-created jobs) and importJobNumber (FF jobs used for Import).
 */
export async function ensureImportCounterSeeded(prefix: string = IMPORT_JOB_NUMBER_PREFIX) {
  const counterRef = doc(db, col("counters"), getImportCounterDoc(prefix));
  const existing = await getDoc(counterRef);
  if (existing.exists()) return;

  let pending = importSeedPromises.get(prefix);
  if (!pending) {
    pending = (async () => {
      const snapshot = await getDocs(collection(db, col("freightForward")));
      let maxSeq = 0;
      for (const docSnap of snapshot.docs) {
        const data = docSnap.data();
        maxSeq = Math.max(
          maxSeq,
          parseImportSeq(data.jobNumber, prefix),
          parseImportSeq(data.importJobNumber, prefix)
        );
      }
      await setDoc(counterRef, { lastSeq: maxSeq }, { merge: true });
    })().finally(() => {
      importSeedPromises.delete(prefix);
    });
    importSeedPromises.set(prefix, pending);
  }

  await pending;
}

/** Legacy name — seeds the IMP counter. */
export async function ensureImportLinerCounterSeeded() {
  await ensureImportCounterSeeded(IMPORT_JOB_NUMBER_PREFIX);
}

export function formatFreightJobNumber(seq: number): string {
  return `${FREIGHT_JOB_NUMBER_PREFIX}${seq}`;
}

export function formatImportJobNumber(
  seq: number,
  prefix: string = IMPORT_JOB_NUMBER_PREFIX
): string {
  return `${prefix}${String(seq).padStart(3, "0")}`;
}

/**
 * Import-sequence jobs (IMP001 / HVS001 / JMF001 / NDR001…) — Import module
 * only, never FF job list / tiles.
 */
export function isImportJobNumber(jobNumber?: string) {
  const value = jobNumber ?? "";
  return value.startsWith(IMPORT_JOB_NUMBER_PREFIX) || getImportJobNumberPrefix(value) !== null;
}
