/**
 * Truck allocation messages received on WhatsApp → Import "Truck status" fields.
 * Pure functions only (no Firebase), used by whatsappWebhook.ts.
 *
 * Expected message:
 *
 *   CCTL TO SRICITY TO HYDERABAD      route
 *   DECOPARK/VARAHI                   ignored
 *   CON:WHSU8683070                   container, finds the job and truck
 *            :TN 04BH 7882            vehicle no
 *            :+919514528615           driver mobile (driver name may be on the
 *                                     same line or the line above / below)
 *   TRANS ZEENATH                     transporter
 *
 * KEEP IN SYNC with lib/import/transportWorkflow.ts (truck slots),
 * lib/import/linerWorkflow.ts (isImportWorklistJob) and
 * lib/freightForward/freightForward.ts (trucksToLegacyPatch).
 */
import { normalizeMobile } from "./mobile";

// ── parsing ────────────────────────────────────────────────────────────────

export type TruckMessage = {
  containerNumber: string;
  vehicleNo: string;
  route?: string;
  transporter?: string;
  driverName?: string;
  /** 10 digits, as stored by the Transport page. */
  driverPhone?: string;
};

export type ParseFailure =
  | "no_container"
  | "multiple_containers"
  | "no_vehicle"
  | "multiple_vehicles";

export type ParseResult =
  | { ok: true; data: TruckMessage }
  | { ok: false; reason: ParseFailure };

const STATE_CODES =
  "AN|AP|AR|AS|BR|CG|CH|DD|DL|DN|GA|GJ|HP|HR|JH|JK|KA|KL|LA|LD|MH|ML|MN|MP|MZ|NL|OD|OR|PB|PY|RJ|SK|TG|TN|TR|TS|UA|UK|UP|WB";

/** ABCD1234567, or "ABCU 1234567" (a spaced one must end in U/J/Z to avoid ordinary words). */
const CONTAINER = /\b(?:[A-Z]{4}\d{7}|[A-Z]{3}[UJZ][\s-]+\d{7})\b/g;
/** "TN 04BH 7882", "TN04BH7882", "TN-04-BH-7882" and BH series "22 BH 1234 AA". */
const VEHICLE = new RegExp(
  `\\b(?:(?:${STATE_CODES})[\\s-]*\\d{1,2}[\\s-]*[A-Z]{0,3}[\\s-]*\\d{4}|\\d{2}[\\s-]*BH[\\s-]*\\d{4}[\\s-]*[A-Z]{1,2})\\b`,
  "g"
);
const PHONE = /(?<!\d)(?:\+?91[\s-]*|0)?[6-9](?:[\s-]*\d){9}(?!\d)/g;
const TRANSPORTER = /^TRANS(?:PORT(?:ER|S)?)?(?:\s*NAME)?(?:\s*[:.\-]+\s*|\s+)(.+)$/;
const FIELD_LABELS =
  /\b(?:DRIVER|DRV|NAME|MOBILE|MOB|PHONE|PH|CONTACT|CELL|NUMBER|NO|NUM|VEHICLE|VEH|TRUCK|LORRY|CONTAINER|CONT|CON)\b\.?/g;
/** Company or chatter lines that must not be taken as a driver name. */
const NOT_A_NAME =
  /\b(?:TRANS|TRANSPORTS?|TRANSPORTERS?|LOGISTICS|ROADWAYS|CARRIERS?|URGENT|THANKS|THANK|PLEASE|PLS|KINDLY|NOTE|OK|SIR|LOADED|EMPTY|TO)\b/;

const squeeze = (value: string) => value.replace(/\s+/g, " ").trim();

/** Remove everything recognised as something else; what is left may be a name. */
function nameFrom(line: string): string | undefined {
  const rest = squeeze(
    line
      .replace(CONTAINER, " ")
      .replace(VEHICLE, " ")
      .replace(PHONE, " ")
      .replace(FIELD_LABELS, " ")
      .replace(/[:;,()\-–_*]+/g, " ")
  );
  if (!/^\p{L}[\p{L}\p{M} .']{1,39}$/u.test(rest)) return undefined;
  if (rest.split(" ").length > 4 || NOT_A_NAME.test(rest)) return undefined;
  return rest;
}

export function parseTruckMessage(text: string): ParseResult {
  const lines = text
    .normalize("NFKC")
    .toUpperCase()
    // Invisible direction marks WhatsApp adds around pasted phone numbers.
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .split(/\r?\n/)
    .map((line) => squeeze(line.replace(/^[\s:;*•\-–]+/, "").replace(/\*+$/, "")))
    .filter(Boolean);

  const find = (pattern: RegExp) => lines.flatMap((line) => line.match(pattern) ?? []);
  const compact = (value: string) => value.replace(/[\s-]+/g, "");

  const containers = [...new Set(find(CONTAINER).map(compact))];
  if (!containers.length) return { ok: false, reason: "no_container" };
  if (containers.length > 1) return { ok: false, reason: "multiple_containers" };

  const vehicles = find(VEHICLE);
  if (!vehicles.length) return { ok: false, reason: "no_vehicle" };
  if (new Set(vehicles.map(compact)).size > 1) return { ok: false, reason: "multiple_vehicles" };

  const data: TruckMessage = {
    containerNumber: containers[0],
    vehicleNo: squeeze(vehicles[0]),
  };

  const containerLine = lines.findIndex((line) => line.match(CONTAINER));
  const route = lines.slice(0, containerLine).find((line) => /\S\s+TO\s+\S/.test(line));
  if (route) data.route = squeeze(route.replace(/^ROUTE\s*[:\-]*\s*/, ""));

  for (const line of lines) {
    const name = squeeze(TRANSPORTER.exec(line)?.[1] ?? "");
    if (name) {
      data.transporter = name;
      break;
    }
  }

  const phoneLine = lines.findIndex((line) => line.match(PHONE));
  if (phoneLine >= 0) {
    const mobile = normalizeMobile(lines[phoneLine].match(PHONE)?.[0].replace(/\D/g, ""));
    if (mobile) data.driverPhone = mobile.slice(-10);
  }

  const labelled = lines.find((line) => /^(?:DRIVER|DRV)\b/.test(line) && nameFrom(line));
  // The header lines above the container (route, DECOPARK/VARAHI) are never the driver.
  const nearby =
    phoneLine < 0
      ? []
      : [phoneLine, phoneLine - 1, phoneLine + 1]
          .filter((index) => index > containerLine && index < lines.length)
          .map((index) => lines[index]);
  const driverName = [labelled, ...nearby]
    .map((line) => (line ? nameFrom(line) : undefined))
    .find(Boolean);
  if (driverName) data.driverName = driverName;

  return { ok: true, data };
}

// ── job update ─────────────────────────────────────────────────────────────

export type Truck = Record<string, unknown> & {
  containerNumber?: string;
  importDriverPhone?: string;
};

export type TruckJob = Record<string, unknown> & {
  jobNumber?: string;
  useForImport?: boolean;
  isDeleted?: boolean;
  shipmentMode?: string;
  containers?: { containerNumber?: string }[];
  containerNumber?: string;
  importTruckDetails?: Truck[];
  importTransportCompleted?: boolean;
  importTransportCompleteAudit?: { updatedBy?: string; updatedAt?: { toMillis(): number } };
  importBoeInCompleted?: boolean;
  importBoeOutDutyStatus?: string;
  importBoeOutVehicleChanged?: boolean;
  importBoeOutCompleted?: boolean;
};

export const normalizeContainer = (value: unknown) =>
  String(value ?? "").toUpperCase().replace(/\s+/g, "");

export function jobContainers(job: TruckJob): string[] {
  if (Array.isArray(job.containers) && job.containers.length) {
    return job.containers.map((row) => String(row?.containerNumber ?? ""));
  }
  return String(job.containerNumber ?? "").trim() ? [String(job.containerNumber)] : [];
}

/** Active Import job, same rule as isImportWorklistJob in the app. */
export function isImportJob(job: TruckJob): boolean {
  if (job.isDeleted) return false;
  if (job.useForImport) return true;
  const number = String(job.jobNumber ?? "");
  return number.startsWith("IMP") || /^(?:HVS|JMF|NDR)\d+$/.test(number.trim());
}

export function jobHasContainer(job: TruckJob, containerNumber: string): boolean {
  return jobContainers(job).some((value) => normalizeContainer(value) === containerNumber);
}

/** Same slots, in the same order, as getImportTruckDetails in the app. */
export function truckSlots(job: TruckJob): Truck[] {
  const containers = jobContainers(job);
  const count = job.shipmentMode === "air" ? 1 : Math.max(1, containers.length);
  const stored = Array.isArray(job.importTruckDetails) ? job.importTruckDetails : [];
  return Array.from({ length: count }, (_, index) => {
    const containerNumber = containers[index] ?? "";
    const empty: Truck = {
      containerNumber,
      importRoute: "",
      importTransporter: "",
      importTruckStash: false,
      importVehicleNo: "",
      importDriverName: "",
      importDriverPhone: "",
      importPickupDate: "",
      importScanningEnabled: false,
    };
    const saved = stored[index];
    if (saved) {
      return { ...empty, ...saved, containerNumber: saved.containerNumber || containerNumber };
    }
    if (index === 0 && !stored.length) {
      const legacy: Truck = {
        ...empty,
        importTransporter: job.importTransporter ?? "",
        importTruckStash: job.importTruckStash ?? false,
        importVehicleNo: job.importVehicleNo ?? "",
        importDriverName: job.importDriverName ?? "",
        importDriverPhone: String(job.importDriverPhone ?? ""),
        importScanningEnabled: job.importScanningEnabled ?? false,
      };
      if (job.importScanningResult) legacy.importScanningResult = job.importScanningResult;
      return legacy;
    }
    return empty;
  });
}

/** Name written on jobs changed by a message; the app shows it as "updated by". */
export const WHATSAPP_USER = "WhatsApp";
/** How long after completing a job a corrected message may still change it. */
const CORRECTION_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * Every container has its truck. The driver name is not needed: messages often
 * leave it out. KEEP IN SYNC with isTransportReadyFromWhatsapp in the app.
 */
export function trucksReady(trucks: Truck[]): boolean {
  const filled = (value: unknown) => String(value ?? "").trim() !== "";
  return trucks.every((truck) => {
    const files = truck.importTruckStashAttachment;
    return (
      filled(truck.importTransporter) &&
      filled(truck.importVehicleNo) &&
      filled(truck.importDriverPhone) &&
      (truck.importTruckStash !== true || (Array.isArray(files) ? files.length > 0 : Boolean(files)))
    );
  });
}

/**
 * Open jobs take messages. A job that a message completed can still be corrected
 * for a short time, until T type BE relies on the vehicle. Jobs completed by
 * staff are never changed.
 */
export function acceptsMessage(job: TruckJob, now: number): boolean {
  if (job.importTransportCompleted !== true) return true;
  const audit = job.importTransportCompleteAudit;
  return (
    audit?.updatedBy === WHATSAPP_USER &&
    now - (audit.updatedAt?.toMillis() ?? 0) < CORRECTION_MS &&
    job.importBoeOutDutyStatus !== "final" &&
    job.importBoeOutVehicleChanged !== true &&
    job.importBoeOutCompleted !== true
  );
}

/**
 * Fields to write for this message, or null when the job has no truck for the
 * container. Only that truck changes; its status, files and scanning are kept.
 * `sentOn` (YYYY-MM-DD) becomes the pickup date of a truck without one.
 */
export function buildTruckPatch(job: TruckJob, message: TruckMessage, sentOn: string) {
  const trucks = truckSlots(job);
  const matches = (value: unknown) => normalizeContainer(value) === message.containerNumber;
  let index = trucks.findIndex((truck) => matches(truck.containerNumber));
  // The job's container was renamed after the truck was saved: use its position.
  if (index < 0) index = jobContainers(job).findIndex(matches);
  const truck = trucks[index];
  if (!truck) return null;

  const next: Truck = {
    ...truck,
    containerNumber: matches(truck.containerNumber) ? truck.containerNumber : message.containerNumber,
    importVehicleNo: message.vehicleNo,
  };
  if (message.route) next.importRoute = message.route;
  if (message.transporter) next.importTransporter = message.transporter;
  if (message.driverPhone) {
    // Never leave the previous driver's name beside a new number.
    if (normalizeMobile(truck.importDriverPhone)?.slice(-10) !== message.driverPhone) {
      next.importDriverName = "";
    }
    next.importDriverPhone = message.driverPhone;
  }
  if (message.driverName) next.importDriverName = message.driverName;
  if (!String(truck.importPickupDate ?? "").trim()) next.importPickupDate = sentOn;
  trucks[index] = next;

  const first = trucks[0];
  return {
    truckIndex: index,
    fields: {
      importTruckDetails: trucks,
      importTransporter: first.importTransporter ?? "",
      importTruckStash: first.importTruckStash ?? false,
      importVehicleNo: first.importVehicleNo ?? "",
      importDriverName: first.importDriverName ?? "",
      importDriverPhone: first.importDriverPhone ?? "",
      importScanningEnabled: first.importScanningEnabled ?? false,
    },
  };
}
