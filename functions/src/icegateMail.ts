/**
 * ICEGATE mails → Import "Z type BE" and "T type BE" fields.
 * Pure functions only (no Firebase, no mailbox), used by icegateInbox.ts.
 *
 *   Sender          Subject                                          Attachment
 *   devfilingtest@  Job number 2594_CACHI01_Success                  .ack file
 *   noreply@        Electronic first copy of BoE for Bill of Entry ...  PDF
 *   noreply@        Electronic Final OOC copy of BoE for Bill of
 *                     Entry No5723589Dt15122026                      PDF
 *   noreply@        Electronic eTranshipment copy of BoE for ...     PDF
 *   noreply@        Electronic eGatepass copy of BoE for ...         PDF
 *
 * Both BEs of a job get the same kinds of mail. An .ack goes to the section whose
 * EZ No (Z or T) it carries, a PDF to the section that has its BE number.
 *
 * The first copy fills an empty BE attachment (Z type BE, or T BE OOC); the Final
 * OOC replaces it.
 *
 * The job number is our EZ ref. Each port has its own running numbers, so the
 * same EZ ref exists at two ports: the port must always agree with the job.
 *
 * The .ack file is text with fields split by the hidden character \x1d. A filed
 * BOE is a line like: F, port, EZ ref, EZ date, inward no, inward date, ...
 *
 * KEEP IN SYNC with lib/import/boeInWorkflow.ts (getImportInwardBoeCards),
 * lib/import/boeCards.ts (alignBoeEntries), lib/freightForward/freightForward.ts
 * (saveImportBoeInInward, saveImportTTypeBoe), lib/import/boeOutWorkflow.ts
 * (getImportTTypeCards) and lib/freightForward/generateJobNumber.ts
 * (IMPORT_ZONE_PREFIXES).
 */

// ── parsing ────────────────────────────────────────────────────────────────

export type PdfKind = "first" | "ooc" | "etranshipment" | "egatepass";
export type MailSubject = { kind: "ack" } | { kind: PdfKind; boeNo: string; boeDate: string };

export type AckRecord = {
  port: string;
  ezRef: string;
  boeNo: string;
  /** YYYY-MM-DD */
  boeDate: string;
};

/** 15122026 → 2026-12-15, or "" when it is not a real date. */
export function isoDate(ddmmyyyy: string): string {
  const match = /^(\d{2})(\d{2})(\d{4})$/.exec(ddmmyyyy.trim());
  if (!match) return "";
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : "";
}

const PDF_SUBJECT =
  /\b(first|final\s*ooc|e-?\s*trans?shipment|e-?\s*gate\s*pass)\s+copy\s+of\s+boe\b.*?\bno\.?\s*(\d{7})\s*dt\.?\s*(\d{8})(?!\d)/i;

/** The real address of each mail (all at icegate.gov.in). */
export const MAIL_SENDER: Record<MailSubject["kind"], string> = {
  ack: "devfilingtest@icegate.gov.in",
  first: "noreply@icegate.gov.in",
  ooc: "noreply@icegate.gov.in",
  etranshipment: "noreply@icegate.gov.in",
  egatepass: "noreply@icegate.gov.in",
};

/** What the mail is about, or null when it is not one of the five mails. */
export function parseSubject(subject: string): MailSubject | null {
  const text = subject.replace(/\s+/g, " ").trim();
  const pdf = PDF_SUBJECT.exec(text);
  if (pdf) {
    const boeDate = isoDate(pdf[3]);
    if (!boeDate) return null;
    const name = pdf[1].toLowerCase();
    const kind: PdfKind =
      name === "first"
        ? "first"
        : name.includes("ooc")
          ? "ooc"
          : name.includes("gate")
            ? "egatepass"
            : "etranshipment";
    return { kind, boeNo: pdf[2], boeDate };
  }
  // CACHI01 is the Bill of Entry message; CHCAE01 is a Shipping Bill.
  return /^job number \d+_CACHI01_success$/i.test(text) ? { kind: "ack" } : null;
}

/** Filed BOEs in an .ack file. Empty when the file is something else. */
export function parseAck(text: string): AckRecord[] {
  const records = new Map<string, AckRecord>();
  for (const line of text.split(/\r?\n/)) {
    const [type, port = "", ezRef = "", , boeNo = "", date = ""] = line
      .split("\x1d")
      .map((value) => value.trim());
    const boeDate = isoDate(date);
    if (
      type === "F" &&
      /^IN[A-Z]{3}\d$/.test(port) &&
      /^\d{1,10}$/.test(ezRef) &&
      /^\d{7}$/.test(boeNo) &&
      boeDate
    ) {
      records.set(`${port}-${ezRef}-${boeNo}`, { port, ezRef, boeNo, boeDate });
    }
  }
  return [...records.values()];
}

/**
 * True when Gmail itself confirmed the mail came from the domain. `header` must
 * be the topmost Authentication-Results header: the one Gmail added on arrival.
 * A From address alone proves nothing, anyone can type it.
 */
export function isVerifiedSender(header: string | undefined, domain: string): boolean {
  if (!header) return false;
  // Quoted text and comments may hold anything the sender chose; drop them first.
  const [server, ...results] = header
    .replace(/^authentication-results:/i, "")
    .replace(/"(?:\\.|[^"\\])*"/g, "x")
    .replace(/\([^()]*\)/g, " ")
    .split(";")
    .map((part) => part.trim().toLowerCase());
  if (server !== "mx.google.com") return false;

  const property: Record<string, string[]> = {
    dmarc: ["header.from"],
    dkim: ["header.i", "header.d"],
    spf: ["smtp.mailfrom"],
  };
  return results.some((result) => {
    const [verdict = "", ...tokens] = result.split(/\s+/);
    const [method, value] = verdict.split("=");
    if (value !== "pass" || !property[method]) return false;
    return tokens.some((token) => {
      const at = token.indexOf("=");
      if (!property[method].includes(token.slice(0, at))) return false;
      const host = token.slice(token.lastIndexOf("@") > at ? token.lastIndexOf("@") + 1 : at + 1);
      return host === domain || host.endsWith(`.${domain}`);
    });
  });
}

// ── job matching ───────────────────────────────────────────────────────────

export type InwardCard = Record<string, unknown> & {
  id: string;
  hblNumber?: string;
  boeNo: string;
  boeDate: string;
  clearance: string;
  completed?: boolean;
};

/** One T type card (ImportTTypeEntry in the app). */
export type TTypeCard = {
  id: string;
  hblNumber?: string;
  boeNo: string;
  boeDate: string;
  weight?: string;
  packages?: string;
  statuses?: { status?: string; date?: string }[];
  completed?: boolean;
};

/** Which BE of the job: Z type or T type. */
export type Section = "z" | "t";

export type StoredDoc = { name?: string; url?: string; boeRef?: string };

export type ZtypeJob = Record<string, unknown> & {
  jobNumber?: string;
  importJobNumber?: string;
  /** Z EZ No. */
  ezRefNumber?: string;
  tEzRefNumber?: string;
  locationType?: string;
  cfs?: string;
  sez?: string;
  hblEntries?: { number?: string }[];
  hbl?: string;
  importInwardBoeEntries?: InwardCard[];
  inwardBoeNo?: string;
  inwardBoeDate?: string;
  importBoeClearanceStatus?: string;
  importBoeInCompleted?: boolean;
  importTTypeEntries?: TTypeCard[];
  importTTypeBoeNo?: string;
  importTTypeBoeDate?: string;
  importTTypeBoeSaved?: boolean;
  importTTypeBoeClearanceStatus?: string;
  importBoeOutCompleted?: boolean;
  searchText?: string;
};

const ZONES = [
  { prefix: "HVS", port: "INTAS6", names: ["sricity", "sri city"] },
  { prefix: "JMF", port: "INCJJ6", names: ["j matadee", "jmatadee", "j. matadee"] },
  { prefix: "NDR", port: "INNPK6", names: ["ndr"] },
];

/** Port of the job: its zone's (from the job number, else the CFS / SEZ), else the CFS / SEZ code when that is a port code. */
export function jobPort(job: ZtypeJob): string | undefined {
  for (const value of [job.importJobNumber, job.jobNumber]) {
    const prefix = /^([A-Z]{3})\d+$/.exec(String(value ?? "").trim())?.[1];
    const zone = ZONES.find((entry) => entry.prefix === prefix);
    if (zone) return zone.port;
  }
  const type = job.locationType ?? (job.sez && !job.cfs ? "sez" : "cfs");
  const place = String((type === "sez" ? job.sez : job.cfs) ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const code = place.split(/\s*[-–|]\s*/)[0];
  const zone = ZONES.find(
    (entry) =>
      code === entry.port.toLowerCase() ||
      entry.names.some((name) => place === name || place.startsWith(`${name} `))
  );
  return zone?.port ?? (/^in[a-z]{3}\d$/.test(code) ? code.toUpperCase() : undefined);
}

/**
 * The job must be at the port in the mail. A job whose port is not known never
 * matches: its EZ ref alone could belong to another port.
 */
export function portMatchesJob(job: ZtypeJob, port: string): boolean {
  return jobPort(job) === port;
}

/** The ways staff may have typed EZ ref 2594 (Firestore can only search for exact text). */
export function ezRefVariants(ezRef: string): string[] {
  const plain = ezRef.replace(/^0+(?=\d)/, "");
  return [
    ...new Set([
      ezRef,
      plain,
      `0${plain}`,
      `00${plain}`,
      `EZ${plain}`,
      `EZ ${plain}`,
      `EZ-${plain}`,
      `EZ0${plain}`,
    ]),
  ];
}

/**
 * The mails a job may be waiting for: its EZ refs as a mail may write them, and
 * its BE numbers. Only used to pick waiting mails; findJob() still decides.
 */
export function jobMailKeys(job: ZtypeJob): { ezRefs: string[]; boeNos: string[] } {
  const ezRefs = [job.ezRefNumber, job.tEzRefNumber].flatMap((value) => {
    const typed = /^(?:EZ[ -]?)?(\d{1,10})$/.exec(String(value ?? "").trim())?.[1] ?? "";
    const plain = typed.replace(/^0+/, "");
    return plain ? [typed, plain, `0${plain}`, `00${plain}`] : [];
  });
  const boeNos = [job.inwardBoeNo, job.inwardBoeNos, job.importTTypeBoeNo, job.tTypeBoeNos]
    .flat()
    .flatMap((value) => String(value ?? "").match(/(?<!\d)\d{7}(?!\d)/g) ?? []);
  return { ezRefs: [...new Set(ezRefs)], boeNos: [...new Set(boeNos)] };
}

/** The sections of the job that were filed under this EZ ref. */
export function ezSections(job: ZtypeJob, ezRef: string): Section[] {
  const variants = ezRefVariants(ezRef);
  const has = (value?: string) => variants.includes(String(value ?? "").trim());
  return [
    ...(has(job.ezRefNumber) ? (["z"] as const) : []),
    ...(has(job.tEzRefNumber) ? (["t"] as const) : []),
  ];
}

/** Still open for a new BE number. */
export const isSectionOpen = (job: ZtypeJob, section: Section) =>
  section === "z" ? job.importBoeInCompleted !== true : job.importBoeOutCompleted !== true;

function hblNumbers(job: ZtypeJob): string[] {
  const numbers = (
    Array.isArray(job.hblEntries) && job.hblEntries.length
      ? job.hblEntries.map((entry) => String(entry?.number ?? ""))
      : String(job.hbl ?? "").split(",")
  )
    .map((value) => value.trim())
    .filter(Boolean);
  return numbers.length ? numbers : [""];
}

/** Pairs saved cards with the job's HBLs, as alignBoeEntries in the app does. */
function alignCards<T extends { id: string; hblNumber?: string }>(
  job: ZtypeJob,
  stored: T[],
  prefix: string,
  empty: (id: string, hblNumber: string) => T
) {
  const hbls = hblNumbers(job);
  const used = new Set<T>();
  const take = (match: (entry: T) => boolean) => {
    const found = stored.find((entry) => !used.has(entry) && match(entry));
    if (found) used.add(found);
    return found;
  };
  const byNumber = hbls.map((number) =>
    number ? take((entry) => entry.hblNumber === number) : undefined
  );
  const slots = hbls.map(
    (_, index) =>
      byNumber[index] ?? take((entry) => !entry.hblNumber || !hbls.includes(entry.hblNumber))
  );
  const ids = new Set(stored.map((entry) => entry.id));
  const cards = slots.map((entry, index) => {
    const hblNumber = hbls[index];
    if (entry) return { ...entry, hblNumber };
    let n = index + 1;
    while (ids.has(`${prefix}-${n}`)) n += 1;
    ids.add(`${prefix}-${n}`);
    return empty(`${prefix}-${n}`, hblNumber);
  });
  return { cards, extra: stored.filter((entry) => !used.has(entry)) };
}

/** Same cards, in the same order, as getImportInwardBoeCards in the app. */
export function inwardCards(job: ZtypeJob): InwardCard[] {
  let stored: InwardCard[] = [];
  if (Array.isArray(job.importInwardBoeEntries) && job.importInwardBoeEntries.length) {
    stored = job.importInwardBoeEntries;
  } else if (String(job.inwardBoeNo ?? "").trim()) {
    stored = [
      {
        id: "z-1",
        boeNo: String(job.inwardBoeNo),
        boeDate: job.inwardBoeDate ?? "",
        clearance: job.importBoeClearanceStatus ?? "rms",
        completed: job.importBoeInCompleted === true,
      },
    ];
  }

  return alignCards(job, stored, "z", (id, hblNumber) => ({
    id,
    hblNumber,
    boeNo: "",
    boeDate: "",
    clearance: "rms",
    completed: false,
  })).cards;
}

/** Same cards, in the same order, as getImportTTypeCards in the app. */
export function tTypeCards(job: ZtypeJob): TTypeCard[] {
  let stored: TTypeCard[] = [];
  if (Array.isArray(job.importTTypeEntries) && job.importTTypeEntries.length) {
    stored = job.importTTypeEntries;
  } else if (job.importTTypeBoeSaved || String(job.importTTypeBoeNo ?? "").trim()) {
    const status = job.importTTypeBoeClearanceStatus;
    const boeDate = job.importTTypeBoeDate ?? "";
    stored = [
      {
        id: "legacy",
        boeNo: String(job.importTTypeBoeNo ?? ""),
        boeDate,
        statuses: status ? [{ status, date: boeDate }] : [],
      },
    ];
  }
  const { cards, extra } = alignCards(
    job,
    stored.map((entry) => ({
      ...entry,
      statuses: entry.statuses ?? [],
      completed: Boolean(entry.completed) || (entry.statuses ?? []).some((row) => row.status === "ooc"),
    })),
    "tt",
    (id, hblNumber): TTypeCard => ({
      id,
      hblNumber,
      boeNo: "",
      boeDate: "",
      weight: "",
      packages: "",
      statuses: [],
      completed: false,
    })
  );
  return [...cards, ...extra.map((entry) => ({ ...entry, hblNumber: "" }))];
}

const sectionCards = (job: ZtypeJob, section: Section) =>
  section === "z" ? inwardCards(job) : tTypeCards(job);

/** The section that already has this BE number. */
export function boeSection(job: ZtypeJob, boeNo: string): Section | undefined {
  return (["z", "t"] as const).find((section) =>
    sectionCards(job, section).some((card) => card.boeNo.trim() === boeNo)
  );
}

// ── job update ─────────────────────────────────────────────────────────────

export type SkipReason =
  | "no_empty_card"
  | "ztype_completed"
  | "ttype_completed"
  | "no_card"
  | "newer_number_entered"
  | "date_mismatch";
/** `fields` is empty when the job already has everything in the mail. */
export type Update =
  | {
      ok: true;
      section: Section;
      cardId: string;
      fields: Record<string, unknown>;
      /** The different number that was on the card before. */
      replaced?: string;
    }
  | { ok: false; reason: SkipReason };

/** Cards plus the job-level summary, as saveImportBoeInInward writes them. */
function cardFields(job: ZtypeJob, cards: InwardCard[]) {
  const entered = cards.filter((card) => card.boeNo);
  const numbers = entered.map((card) => card.boeNo);
  const fields: Record<string, unknown> = {
    importInwardBoeEntries: cards,
    inwardBoeNo: numbers.join(", "),
    inwardBoeNos: numbers,
    inwardBoeDate: entered.map((card) => card.boeDate).sort().at(-1) ?? "",
  };
  // Without searchText the app builds it itself; the next save in the app rebuilds it.
  const missing = numbers.filter((number) => !String(job.searchText ?? "").includes(number));
  if (job.searchText && missing.length) {
    fields.searchText = [job.searchText, ...missing].join(" ");
  }
  return fields;
}

/** Cards plus the job-level summary, as saveImportTTypeBoe writes them. */
function tTypeFields(cards: TTypeCard[]) {
  const entries = cards
    .filter(
      (card) =>
        card.boeNo || card.boeDate || card.weight || card.packages || card.statuses?.length
    )
    .map(({ hblNumber, ...card }) => (hblNumber ? { ...card, hblNumber } : card));
  return {
    importTTypeEntries: entries,
    tTypeBoeNos: entries.map((entry) => entry.boeNo).filter(Boolean),
    importTTypeBoeNo: entries[0].boeNo,
    importTTypeBoeDate: entries[0].boeDate,
    importTTypeBoeSaved: true,
  };
}

/** T type No and Date on the first empty T type card. */
function applyTTypeAck(
  job: ZtypeJob,
  record: Pick<AckRecord, "boeNo" | "boeDate">
): Update {
  const cards = tTypeCards(job);
  const existing = cards.find((card) => card.boeNo.trim() === record.boeNo);
  if (existing && (existing.boeDate || existing.completed)) {
    return { ok: true, section: "t", cardId: existing.id, fields: {} };
  }
  // A new open card would reopen a dispatched job.
  if (!isSectionOpen(job, "t")) return { ok: false, reason: "ttype_completed" };
  const target = existing ?? cards.find((card) => !card.boeNo.trim() && !card.completed);
  if (!target) return { ok: false, reason: "no_empty_card" };
  Object.assign(target, { boeNo: record.boeNo, boeDate: record.boeDate });
  return { ok: true, section: "t", cardId: target.id, fields: tTypeFields(cards) };
}

/**
 * BE number and date for the section(s) filed under this EZ ref. When the Z and
 * the T EZ No are the same, Z comes first and T takes what Z cannot. Without an
 * empty card, a different number is replaced (see replaceBoe).
 */
export function applyAck(
  job: ZtypeJob,
  record: Pick<AckRecord, "boeNo" | "boeDate">,
  saved: { savedBy: string; savedAt: unknown },
  sections: Section[] = ["z"]
): Update {
  const entered = boeSection(job, record.boeNo);
  let result: Update = { ok: false, reason: "no_empty_card" };
  for (const section of entered ? [entered] : sections) {
    result = section === "z" ? applyInwardAck(job, record, saved) : applyTTypeAck(job, record);
    if (result.ok) return result;
  }
  if (entered) return result;
  const filled = sections
    .filter((section) => isSectionOpen(job, section))
    .flatMap((section) =>
      sectionCards(job, section)
        .filter((card) => card.boeNo.trim() && !card.completed)
        .map((card) => ({ section, cardId: card.id }))
    );
  // With several numbers on the job, nothing says which of them is the wrong one.
  return filled.length === 1 ? replaceBoe(job, record, saved, filled[0]) : result;
}

/**
 * Puts the mail's number in place of a different one. An older BE never replaces a
 * newer one: ICEGATE repeats mails, and a BE may have been filed again.
 */
function replaceBoe(
  job: ZtypeJob,
  record: Pick<AckRecord, "boeNo" | "boeDate">,
  saved: { savedBy: string; savedAt: unknown },
  { section, cardId }: { section: Section; cardId: string }
): Update {
  const inward = inwardCards(job);
  const tType = tTypeCards(job);
  const cards: (InwardCard | TTypeCard)[] = section === "z" ? inward : tType;
  const card = cards.find((entry) => entry.id === cardId);
  if (!card) return { ok: false, reason: "no_card" };
  const old = card.boeNo.trim();
  const oldDate = String(card.boeDate ?? "").slice(0, 10);
  const byMail =
    section === "z"
      ? (card as InwardCard).savedBy === saved.savedBy
      : (job.importTTypeBoeSaveAudit as { updatedBy?: string } | undefined)?.updatedBy === saved.savedBy;
  if (oldDate > record.boeDate || (oldDate === record.boeDate && byMail && old > record.boeNo)) {
    return { ok: false, reason: "newer_number_entered" };
  }

  Object.assign(card, {
    boeNo: record.boeNo,
    boeDate: record.boeDate,
    ...(section === "z" ? saved : {}),
  });
  const searchText = job.searchText?.split(" ").filter((word) => word !== old).join(" ");
  const fields: Record<string, unknown> =
    section === "z" ? cardFields({ ...job, searchText }, inward) : tTypeFields(tType);
  // PDFs mailed for the old number go with it; files uploaded by staff stay.
  if (/^\d{7}$/.test(old)) {
    for (const field of new Set(Object.values(PDF_FIELD[section]))) {
      const docs = storedDocs(job[field]);
      const kept = docs.filter(
        (doc) =>
          !doc.url?.includes(pdfFilePrefix("first", old)) && !doc.url?.includes(pdfFilePrefix("ooc", old))
      );
      if (kept.length !== docs.length) fields[field] = kept;
    }
  }
  return { ok: true, section, cardId, fields, replaced: old };
}

/** Inward No and Date on the first empty card. */
function applyInwardAck(
  job: ZtypeJob,
  record: Pick<AckRecord, "boeNo" | "boeDate">,
  saved: { savedBy: string; savedAt: unknown }
): Update {
  const cards = inwardCards(job);
  const existing = cards.find((card) => card.boeNo.trim() === record.boeNo);
  if (existing && (existing.boeDate || existing.completed)) {
    return { ok: true, section: "z", cardId: existing.id, fields: {} };
  }
  if (!existing && job.importBoeInCompleted === true) {
    return { ok: false, reason: "ztype_completed" };
  }
  const target = existing ?? cards.find((card) => !card.boeNo.trim() && !card.completed);
  if (!target) return { ok: false, reason: "no_empty_card" };
  Object.assign(target, { boeNo: record.boeNo, boeDate: record.boeDate, ...saved });
  return { ok: true, section: "z", cardId: target.id, fields: cardFields(job, cards) };
}

/** Where a PDF goes. T type has no field for an eTranshipment. */
const PDF_FIELD: Record<Section, Partial<Record<PdfKind, string>>> = {
  z: {
    first: "importInwardBoeAttachment",
    ooc: "importInwardBoeAttachment",
    etranshipment: "importEtranshipmentAttachment",
    egatepass: "importEgatepassAttachment",
  },
  t: {
    first: "importTTypeBoeAttachment",
    ooc: "importTTypeBoeAttachment",
    egatepass: "importTTypeEgatepassAttachment",
  },
};

/** False when the section does not keep this kind of PDF, so it need not be downloaded. */
export const keepsPdf = (section: Section, kind: PdfKind) => Boolean(PDF_FIELD[section][kind]);

/** Start of the stored file name. It is how a first copy is recognised later. */
export const pdfFilePrefix = (kind: PdfKind, boeNo: string) =>
  kind === "first" ? `icegate-first-${boeNo}-` : `icegate-${boeNo}-`;

const storedDocs = (value: unknown) =>
  ((Array.isArray(value) ? value : [value]) as (StoredDoc | null | undefined)[]).filter(
    (doc): doc is StoredDoc => Boolean(doc?.url)
  );

const isFirstCopy = (doc: StoredDoc, boeNo: string) =>
  Boolean(doc.url?.includes(pdfFilePrefix("first", boeNo)));

/**
 * The steps a mail proves, for a job that already has the mail's data:
 * - Z type BE is Filed: ICEGATE gave it a number.
 * - Inward OOC (the first step of T type BE) is done: every Z type BE has its Final OOC.
 *
 * Both hold even when the checklist or Transport, which the app asks for first, is not
 * finished yet. A status that somebody set by hand is changed only by a mail that just
 * `arrived` with something new. Completing a section always stays with staff.
 */
export function mailStatus(
  job: ZtypeJob,
  saved: { savedBy: string; savedAt: unknown },
  arrived?: "ack" | "ooc"
): Record<string, unknown> {
  const audit = { updatedBy: saved.savedBy, updatedAt: saved.savedAt };
  const cards = inwardCards(job);
  const docs = storedDocs(job.importInwardBoeAttachment);
  const mailed = (card: InwardCard, kind: PdfKind) => {
    const boeNo = card.boeNo.trim();
    return Boolean(boeNo) && docs.some((doc) => doc.url?.includes(pdfFilePrefix(kind, boeNo)));
  };
  const fields: Record<string, unknown> = {};

  const filing = job.importBoeFilingStatus;
  if (
    filing !== "filed" &&
    (!filing || arrived === "ack") &&
    job.importBoeInCompleted !== true &&
    cards.some(
      (card) =>
        card.boeNo.trim() &&
        (card.savedBy === saved.savedBy || mailed(card, "first") || mailed(card, "ooc"))
    )
  ) {
    fields.importBoeFilingStatus = "filed";
    fields.importBoeFilingAudit = audit;
  }

  const inwardOoc = job.importBoeOutInwardOccStatus;
  if (
    inwardOoc !== "occ" &&
    (!inwardOoc || arrived === "ooc") &&
    job.importBoeOutCompleted !== true &&
    cards.some((card) => mailed(card, "ooc")) &&
    cards.every((card) => card.boeNo.trim() && (card.clearance === "ooc" || mailed(card, "ooc")))
  ) {
    fields.importBoeOutInwardOccStatus = "occ";
    fields.importBoeOutInwardOccAudit = audit;
  }
  return fields;
}

/** Adds the PDFs to the card with this BE number. */
export function applyPdf(
  job: ZtypeJob,
  mail: { kind: PdfKind; boeNo: string; boeDate: string },
  files: { name: string; url: string }[],
  saved: { savedBy: string; savedAt: unknown }
): Update {
  const section = boeSection(job, mail.boeNo) ?? "z";
  const inward = inwardCards(job);
  const tType = tTypeCards(job);
  const cards: (InwardCard | TTypeCard)[] = section === "z" ? inward : tType;
  const card = cards.find((entry) => entry.boeNo.trim() === mail.boeNo);
  if (!card) return { ok: false, reason: "no_card" };
  const field = PDF_FIELD[section][mail.kind];
  if (!field) return { ok: true, section, cardId: card.id, fields: {} };
  if (card.boeDate && card.boeDate.slice(0, 10) !== mail.boeDate) {
    return { ok: false, reason: "date_mismatch" };
  }

  const docs = storedDocs(job[field]);
  // As getBoeCardDocs(): files without a card belong to the first one.
  const onCard = docs.some((doc) => (doc.boeRef ? doc.boeRef === card.id : card === cards[0]));
  const kept = mail.kind === "ooc" ? docs.filter((doc) => !isFirstCopy(doc, mail.boeNo)) : docs;
  const added =
    mail.kind === "first" && onCard
      ? []
      : files.filter((file) => !kept.some((doc) => doc.url === file.url));
  const fields: Record<string, unknown> = {};
  if (added.length || kept.length !== docs.length) {
    fields[field] = [...kept, ...added.map((file) => ({ ...file, boeRef: card.id }))];
  }
  if (mail.kind === "ooc" && !card.boeDate && !card.completed) {
    if (section === "z") {
      Object.assign(card, { boeDate: mail.boeDate, ...saved });
      Object.assign(fields, cardFields(job, inward));
    } else {
      card.boeDate = mail.boeDate;
      Object.assign(fields, tTypeFields(tType));
    }
  }
  return { ok: true, section, cardId: card.id, fields };
}
