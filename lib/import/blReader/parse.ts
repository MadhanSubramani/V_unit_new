import type { Page, Segment } from "@/lib/import/blReader/layout";
import {
  BUILT_IN_FORMATS,
  type BlFormat,
  findFormLabels,
  labelsMatch,
  round,
  segmentAt,
} from "@/lib/import/blReader/formats";
import { findLiner, LINER_NAMES } from "@/lib/freightForward/liners";
import type { Cfs } from "@/types/cfs";
import type { Kyc } from "@/types/kyc";
import type { Sez } from "@/types/sez";

/** What was read from one document. Blank = not found; never a guess. */
export type BlScanResult = {
  mbl: string;
  hblNumbers: string[];
  shipmentMode: "sea" | "air" | "";
  loadType: "fcl" | "lcl" | "";
  blType: string;
  tradeTerms: string;
  vesselName: string;
  voyageNo: string;
  /** YYYY-MM-DD, only when the document prints an arrival date. */
  eta: string;
  descriptionOfGoods: string;
  containers: { containerNumber: string; containerSize: string; containerType: string }[];
  /** KYC company name, or "" when the party is not in KYC. */
  consignmentName: string;
  consigneeOnDocument: string;
  locationType: "cfs" | "sez" | "";
  locationName: string;
  /** Ports of loading and discharge as printed, e.g. "NINGBO, CHINA". */
  pol: string;
  pod: string;
  /** Shipped-on-board date, YYYY-MM-DD. */
  etd: string;
  /** Freight wording as printed ("FREIGHT AS ARRANGED") and the trade term it stands for. */
  freightOnDocument: string;
  freightTerms: string;
  /** Name from LINERS, by MBL number or the carrier named on the document. */
  liner: string;
  /** The forwarder that issued a house BL, as printed. */
  agent: string;
  notes: string[];
};

export const OWN_COMPANY_ONLY =
  "Only V Unit is named on this document. Attach the HBL to read the consignee, or select it.";

export type BlMasters = {
  containerSizes: string[];
  containerTypes: string[];
  blTypes: string[];
  tradeTerms: string[];
  vessels: string[];
  cfs: Pick<Cfs, "code" | "name">[];
  sez: Pick<Sez, "code" | "name">[];
  kyc: Pick<Kyc, "companyName" | "gstin" | "iec" | "pan">[];
};

const upper = (value: unknown) => (typeof value === "string" ? value.trim().toUpperCase() : "");
const squash = (value: unknown) => upper(value).replace(/[^A-Z0-9]/g, "");

// ── containers ──────────────────────────────────────────────────────────────

/** ISO 6346 check digit: catches almost every misread container number. */
export function isValidContainerNumber(number: string) {
  if (!/^[A-Z]{3}U\d{7}$/.test(number)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    let value: number;
    if (i < 4) {
      // A=10, B=12 … skipping multiples of 11.
      value = number.charCodeAt(i) - 55;
      value += Math.floor((value - 1) / 10);
    } else value = Number(number[i]);
    sum += value * 2 ** i;
  }
  return (sum % 11) % 10 === Number(number[10]);
}

const OCR_DIGITS: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", B: "8", G: "6" };

type FoundContainer = { number: string; valid: boolean; page: number; segment: Segment };

function findContainers(pages: Page[]): FoundContainer[] {
  const found: FoundContainer[] = [];
  pages.forEach((page, index) => {
    const pattern = page.ocr
      ? /(?<![A-Z0-9])([A-Z]{3}U) ?([0-9OQDILZSBG]{6}) ?-?([0-9OQDILZSBG])(?![0-9])/g
      : /(?<![A-Z0-9])([A-Z]{3}U) ?(\d{6}) ?-?(\d)(?!\d)/g;
    for (const segment of page.segments) {
      for (const match of upper(segment.text).matchAll(pattern)) {
        const digits = (match[2] + match[3]).replace(/\D/g, (letter) => OCR_DIGITS[letter] ?? letter);
        const number = match[1] + digits;
        if (found.some((entry) => entry.number === number)) continue;
        found.push({ number, valid: isValidContainerNumber(number), page: index, segment });
      }
    }
  });
  return found;
}

const TYPE_WORDS: [string, RegExp][] = [
  ["HC", /HIGH ?CUBE|HC|HQ|SD ?96/],
  ["RF", /REEFER|RF|RH/],
  ["OT", /OPEN ?TOP|OT/],
  ["FR", /FLAT ?RACK|FR/],
  ["TK", /TANK|TK/],
  ["GP", /GENERAL|STANDARD|DRY|GP|DC|DV|ST|SD/],
];
/** "40HCF" is a full 40HC. */
const SIZE_TYPE = new RegExp(
  `(?<!\\d)(20|40|45) ?['’\`]?(?: ?FT)? ?(${TYPE_WORDS.map(([, p]) => p.source).join("|")})(?=F?(?![A-Z]))|(?<![A-Z])(HC|HQ|GP|DC) ?(20|40|45)(?!\\d)`,
  "g"
);

type SizeType = { size: string; type: string };
const typeKey = (value: string) =>
  TYPE_WORDS.find(([, pattern]) => new RegExp(`^(?:${pattern.source})$`).test(value.trim()))?.[0] ?? "";

function sizeTypes(text: string): SizeType[] {
  return [...upper(text).matchAll(SIZE_TYPE)].map((match) => ({
    size: match[1] ?? match[4],
    type: typeKey(match[2] ?? match[3]),
  }));
}

/** Size printed next to this container, else the only size the document mentions. */
function sizeTypeOf(container: FoundContainer, pages: Page[]): SizeType | undefined {
  const { segments } = pages[container.page];
  const row = segments.filter((s) => Math.abs(s.y - container.segment.y) < 0.006);
  const text = upper(container.segment.text);
  const after = text.slice(text.indexOf(container.number.slice(0, 4)));
  const near = [after, ...row.filter((s) => s !== container.segment).map((s) => s.text)];
  const below = segments.find(
    (s) =>
      s.y > container.segment.y + 0.004 &&
      s.y < container.segment.y + 0.02 &&
      Math.abs(s.x - container.segment.x) < 0.02
  );
  if (below) near.push(below.text);
  for (const entry of near) {
    const [hit] = sizeTypes(entry);
    if (hit) return hit;
  }
  const all = pages.flatMap((page) => page.segments.flatMap((s) => sizeTypes(s.text)));
  const distinct = new Set(all.map((entry) => `${entry.size}/${entry.type}`));
  return distinct.size === 1 ? all[0] : undefined;
}

/** The spelling used in Configurations, e.g. 40 + HC → "40'" and "HQ". */
function sizeOption(found: SizeType, options: string[]) {
  const same = options.filter((option) => upper(option).match(/\d+/)?.[0] === found.size);
  const typed = same.filter((option) => sizeTypes(option)[0]?.type === found.type);
  const plain = same.filter((option) => !sizeTypes(option).length);
  return typed[0] ?? plain[0] ?? "";
}
function typeOption(found: SizeType, options: string[]) {
  return (
    options.find((option) => sizeTypes(option).some((s) => s.type === found.type && s.size === found.size)) ??
    options.find((option) => {
      const text = upper(option).replace(/[^A-Z0-9 ]/g, " ").trim();
      return typeKey(text) === found.type || text.split(/\s+/).some((word) => typeKey(word) === found.type);
    }) ??
    ""
  );
}

// ── labels ──────────────────────────────────────────────────────────────────

/** Text printed after a label: inside it, to its right, or just under it. */
function valuesNear(page: Page, label: Segment, rest: string): string[] {
  const row = page.segments
    .filter((s) => s !== label && Math.abs(s.y - label.y) < 0.006 && s.x > label.x + 0.01)
    .sort((a, b) => a.x - b.x);
  // Words printed close together belong together: "Cost," "Insurance And" "Freight".
  const groups: Segment[][] = [];
  for (const [i, segment] of row.entries()) {
    const before = row[i - 1];
    if (before && segment.x - (before.x + before.w) < 0.02) groups[groups.length - 1].push(segment);
    else groups.push([segment]);
  }
  // Words right against the label may be the rest of it: "Vessel" "Voyage".
  const touching = row.length > 0 && row[0].x - (label.x + label.w) < 0.02;
  const right = [
    ...row.slice(0, 1).map((s) => s.text),
    ...groups.slice(0, touching ? 2 : 1).map((group) => group.map((s) => s.text).join(" ")),
  ];
  const below = page.segments
    .filter(
      (s) =>
        s.y > label.y + 0.005 &&
        s.y < label.y + 0.035 &&
        s.x < label.x + label.w + 0.05 &&
        s.x + s.w > label.x - 0.02
    )
    // A value usually starts under its label, not left of it (that is the next box).
    .sort((a, b) => Number(a.x < label.x - 0.03) - Number(b.x < label.x - 0.03) || a.y - b.y)
    .slice(0, 2);
  return [rest, ...below.map((s) => s.text), ...right]
    .map((value) => value.replace(/^[\s:.;|]+/, "").trim())
    .filter(Boolean);
}

/** Before a label: a box border that OCR reads as "|", and the box number ("8.Port of Discharge"). */
const BEFORE_LABEL = /^[|[\]\s]*(\d{1,2} ?[.,)] ?)?/;

function* labelled(pages: Page[], pattern: RegExp): Generator<string[]> {
  for (const page of pages) {
    for (const segment of page.segments) {
      const text = segment.text.replace(BEFORE_LABEL, "");
      const match = text.match(pattern);
      if (match) yield valuesNear(page, segment, text.slice(match[0].length));
    }
  }
}

// ── numbers ─────────────────────────────────────────────────────────────────

const GSTIN = /\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]/g;
const PAN = /(?<![A-Z0-9])[A-Z]{5}\d{4}[A-Z](?![A-Z0-9])/g;

/** The BL number in a piece of text, or "". */
export function blNumberIn(text: string): string {
  for (const token of upper(text).split(/[\s:;,|]+/)) {
    const value = token.replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, "");
    if (!/^[A-Z0-9][A-Z0-9-]{6,19}$/.test(value)) continue;
    if ((value.match(/\d/g) ?? []).length < 4) continue;
    if (/^[A-Z]{3}U\d{7}$/.test(value) || value.match(GSTIN) || value.match(PAN)) continue;
    if (/^\d{1,2}-?[A-Z]{3}-?\d{2,4}$/.test(value) || /^[\d-]+$/.test(value) && value.length < 9) continue;
    return value;
  }
  return "";
}

const MBL_LABEL = /^M(ASTER)?\.? ?B\/?L ?(NO|NUMBER|#)\.?/i;
const HBL_LABEL = /^H(OUSE)?\.? ?B\/?L ?(NO|NUMBER|#)\.?/i;
const BL_LABEL = /^(SEA ?)?(BILL OF LADING|B ?\/ ?L|BL|WAYBILL) ?(NO|NUMBER|N[°º№]|№|#)\.?/i;

function labelledNumber(pages: Page[], label: RegExp) {
  for (const values of labelled(pages, label)) {
    for (const value of values) {
      const number = blNumberIn(value);
      if (number) return number;
    }
  }
  return "";
}

/** A forwarder's letterhead: this is a house BL. */
const isForwarderPage = (page: Page) =>
  page.segments.some(
    (s) => s.x > 0.45 && s.y < 0.3 && /\b(LOGISTICS|FORWARD(ER|ING)|FREIGHT|TRANSITOS?)\b/.test(upper(s.text))
  );

/**
 * Without labels: the only BL-like number in the top right of page 1. When the
 * booking number is printed there too, the one that starts like a liner's MBL.
 */
function topRightNumber(page: Page) {
  const numbers = new Set(
    page.segments
      .filter((s) => s.x > 0.45 && s.y < 0.16)
      .map((s) => blNumberIn(s.text))
      .filter(Boolean)
  );
  if (numbers.size === 1) return [...numbers][0];
  // A house BL may also mention its MBL number there, which must not be taken for its own.
  const fromLiner = isForwarderPage(page) ? [] : [...numbers].filter((number) => findLiner("", number));
  return fromLiner.length === 1 ? fromLiner[0] : "";
}

/** Company names, not brands: "WAN HAI 353" and "COSCO SHIPPING ROSE" are vessels. */
const CARRIERS: [string, RegExp][] = [
  ["MSC", /MEDITERRANEAN SHIPPING/],
  ["PIL", /PACIFIC INTERNATIONAL LINES/],
  ["CMA CGM", /CMA CGM (S\.?A|THE FRENCH)|CMA[- ]CGM\.COM/],
  ["Wan Hai", /WAN HAI LINES/],
  ["Interasia", /INTERASIA (SHIPPING )?LINES/],
  ["KMTC", /KOREA MARINE TRANSPORT/],
  ["JJ Shipping", /JJSHIPPING|SHANGHAI JINJIANG/],
  ["Namsung", /NAMSUNG SHIPPING/],
  ["Maersk", /MAERSK (A\/S|LINE)/],
  ["COSCO", /COSCO SHIPPING LINES/],
  ["Evergreen", /EVERGREEN (LINE|MARINE)/],
  ["ONE", /OCEAN NETWORK EXPRESS/],
  ["OOCL", /ORIENT OVERSEAS CONTAINER/],
  ["SITC", /SITC CONTAINER/],
  ["Sinokor", /SINOKOR MERCHANT/],
  ["TS Lines", /\bT\.?S\.? LINES/],
  ["RCL", /REGIONAL CONTAINER LINES/],
  ["Emirates", /EMIRATES SHIPPING/],
  ["SNL", /SINOTRANS CONTAINER/],
];
const ANY_CARRIER =
  /CMA CGM|NAMSUNG|SINOKOR|HAPAG|YANG MING|HMM CO/;
const namesCarrier = (text: string) =>
  ANY_CARRIER.test(text) || CARRIERS.some(([, pattern]) => pattern.test(text));

/** By MBL number, else the only carrier named, else the carrier whose layout this is. */
function findLinerName(text: string, mbl: string, formats: BlFormat[]) {
  const byNumber = findLiner("", mbl)?.name;
  if (byNumber) return byNumber;
  const named = CARRIERS.filter(([, pattern]) => pattern.test(text));
  if (named.length) return named.length === 1 ? named[0][0] : "";
  const layout = formats.find((format) => BUILT_IN_FORMATS.includes(format))?.name ?? "";
  return LINER_NAMES.includes(layout) ? layout : "";
}

// ── vessel ──────────────────────────────────────────────────────────────────

export function cleanVessel(text: string) {
  let value = upper(text)
    .replace(/^[^A-Z0-9]+/, "")
    .replace(/\s*\/.*$/, "")
    .replace(/\s+-\s+\S+$/, "")
    .replace(/\bV(OY)?\.? ?(?=\S*\d).*$/, "")
    .trim();
  // A last word like 0523W or W048 is the voyage; plain "WAN HAI 353" is a name.
  value = value.replace(/\s+(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{3,}$/, "").trim();
  if (!/^[A-Z][A-Z0-9 .'&-]{2,34}$/.test(value)) return "";
  if (/\b(PORT|PLACE|VOYAGE|VOY|CHINA|INDIA|CARRIAGE|LOADING|RECEIPT|CLAUSE|FLAG)\b/.test(value)) return "";
  return value;
}

/** A voyage number standing alone: W048, 0523W, "VOY. 2548 W". Never a date, BL or container number. */
export function cleanVoyage(text: string) {
  const value = upper(text)
    .replace(/^[^A-Z0-9]+/, "")
    .replace(/^VOY(AGE)?\b[ .:]*((NO|NUMBER)\b[ .:]*)?/, "")
    .replace(/^V[. ] ?(?=\S*\d)/, "")
    // Both directions printed: "0523W/0524E" is the first one.
    .replace(/\s*\/.*$/, "")
    .replace(/[^A-Z0-9]+$/, "")
    .replace(/^(\S*\d) ([NSEW])$/, "$1$2");
  if (!/^[A-Z0-9][A-Z0-9-]{1,9}$/.test(value)) return "";
  const digits = value.match(/\d/g)?.length ?? 0;
  if (!digits || digits > 6 || (value.length < 3 && digits < 2)) return "";
  if (/^\d{1,4}-?([A-Z]{3}|\d{1,2})-\d{1,4}$|^\d{1,2}[A-Z]{3}\d{2,4}$/.test(value)) return "";
  return value;
}

/** The voyage printed behind a vessel name: exactly what cleanVessel() cuts off. */
export function voyageAfterVessel(text: string) {
  const value = upper(text);
  const behind =
    value.match(/\bV(?:OY)?\.? ?(?=\S*\d)(.+)$/)?.[1] ??
    value.match(/\/(.+)$/)?.[1] ??
    value.match(/\s-\s+(\S+)$/)?.[1] ??
    value.match(/\s((?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{3,})$/)?.[1] ??
    "";
  return cleanVoyage(behind);
}

const VESSEL_LABEL =
  /^(OCEAN ?)?VESSEL( ?\/ ?VOY(AGE)?| AND VOYAGE)?( ?(NAME|NO|NUMBER))*\.?( \(see[^)]*\))?/i;
const VOYAGE_LABEL = /^VOY(AGE)?\b\.?( ?(NO|NUMBER)\b)?\.?/i;

function findVoyage(pages: Page[], vessel: string) {
  const isVessel = (text: string) => !!vessel && cleanVessel(text) === vessel;
  // Same box as the vessel: "WAN HAI 353 / W048".
  const printed = [
    ...pages.flatMap((page) => page.segments.map((s) => s.text)),
    ...[...labelled(pages, VESSEL_LABEL)].flat(),
  ].filter(isVessel);
  for (const text of printed) {
    const voyage = voyageAfterVessel(text);
    if (voyage) return voyage;
  }
  // Its own box.
  for (const values of labelled(pages, VOYAGE_LABEL)) {
    for (const value of values) {
      const voyage = isVessel(value) ? voyageAfterVessel(value) : cleanVoyage(value);
      if (voyage) return voyage;
    }
  }
  // No label: the next text right of the vessel, only when it can't be a plain number.
  for (const page of pages) {
    for (const ship of page.segments.filter((s) => isVessel(s.text))) {
      const [next] = page.segments
        .filter((s) => Math.abs(s.y - ship.y) < 0.006 && s.x > ship.x + 0.01)
        .sort((a, b) => a.x - b.x);
      const voyage = next && next.x - (ship.x + ship.w) < 0.2 ? cleanVoyage(next.text) : "";
      if (/[A-Z]/.test(voyage)) return voyage;
    }
  }
  return "";
}

function findVessel(pages: Page[], vessels: string[]) {
  for (const values of labelled(pages, VESSEL_LABEL)) {
    for (const value of values) {
      const vessel = cleanVessel(value);
      if (vessel) return vessel;
    }
  }
  const known = new Set(vessels.map(squash).filter((name) => name.length > 5));
  for (const segment of pages[0].segments) {
    const vessel = cleanVessel(segment.text);
    if (vessel && known.has(squash(vessel))) return vessel;
  }
  // A new vessel under an unreadable label. Its voyage number gives it away:
  // "SNL HAIKOU 2610W" under "Voyage No" …
  const withVoyage = (text: string) => (voyageAfterVessel(text) ? cleanVessel(text) : "");
  for (const values of labelled(pages, VOYAGE_LABEL)) {
    for (const value of values) if (withVoyage(value)) return withVoyage(value);
  }
  // … or beside the port of loading.
  const { segments } = pages[0];
  const ports = segments.filter((s) => s.y > 0.2 && s.y < 0.55 && FOREIGN_PORTS.test(cleanPort(s.text)));
  const beside = segments.filter(
    (s) => /\d{3,4}[NSEW]$/.test(upper(s.text)) && ports.some((port) => Math.abs(port.y - s.y) < 0.006 && s.x < port.x)
  );
  const names = new Set(beside.map((s) => withVoyage(s.text)).filter(Boolean));
  return names.size === 1 ? [...names][0] : "";
}

// ── ports ───────────────────────────────────────────────────────────────────

const INDIAN_PORTS =
  /^(NHAVA ?SHEVA|JNPT|JAWAHARLAL NEHRU|MUNDRA|PIPAVAV|HAZIRA|KANDLA|MUMBAI|CHENNAI|ENNORE|KATTUPALLI|KOLKATA|CALCUTTA|HALDIA|COCHIN|KOCHI|TUTICORIN|THOOTHUKUDI|VISAKHAPATNAM|VIZAG|KRISHNAPATNAM|MANGALORE|MORMUGAO|VIZHINJAM)\b/;
const FOREIGN_PORTS =
  /^(SHANGHAI|NINGBO|SHENZHEN|YANTIAN|SHEKOU|CHIWAN|DA CHAN BAY|NANSHA|GUANGZHOU|HUANGPU|QINGDAO|TIANJIN|XINGANG|XIAMEN|FUZHOU|DALIAN|LIANYUNGANG|TAICANG|NANJING|ZHANGJIAGANG|WUHAN|SHANTOU|ZHUHAI|ZHONGSHAN|FOSHAN|JIANGMEN|HONG ?KONG|KAOHSIUNG|KEELUNG|TAICHUNG|BUSAN|PUSAN|INCHEON|KWANGYANG|TOKYO|YOKOHAMA|OSAKA|KOBE|NAGOYA|SINGAPORE|PORT KE?LANG|PASIR GUDANG|PENANG|TANJUNG PELEPAS|JAKARTA|SURABAYA|SEMARANG|BELAWAN|BANGKOK|LAEM ?CHABANG|LAT KRABANG|HO CHI MINH|CAT LAI|HAI ?PHONG|DA ?NANG|MANILA|COLOMBO|CHITTAGONG|CHATTOGRAM|KARACHI|JEBEL ALI|DUBAI|ABU DHABI|KHALIFA|DAMMAM|JEDDAH|HAMAD|SOHAR|ROTTERDAM|ANTWERP|HAMBURG|BREMERHAVEN|FELIXSTOWE|SOUTHAMPTON|LE HAVRE|GENOA|LA SPEZIA|VALENCIA|BARCELONA|ALGECIRAS|MERSIN|ISTANBUL|AMBARLI|NEW YORK|LOS ANGELES|LONG BEACH|HOUSTON|SAVANNAH|NORFOLK|DURBAN|MOMBASA|MELBOURNE|SYDNEY)\b/;

/** A port name in a piece of text, or "" when it is another label or a sentence. */
export function cleanPort(text: string) {
  const value = upper(text)
    .replace(/^[^A-Z]+|[^A-Z)]+$/g, "")
    .replace(/\s+,/g, ",");
  if (!/^[A-Z][A-Z .,'()/-]{2,44}$/.test(value)) return "";
  if (
    /\b(PORT OF|PLACE|VESSEL|VOYAGE|VOY|FLAG|DELIVERY|RECEIPT|LOADING|DISCHARGE|CARRIAGE|CARRIER|TRANSHIPMENT|FREIGHT|PAYABLE|FINAL|DESTINATION|NUMBER|MARKS|CONTAINER|SHIPPER|CONSIGNEE|NOTIFY|AGENT|ORIGINAL|MOVEMENT|SERVICE|THE|SHALL)\b/.test(value)
  ) {
    return "";
  }
  return value;
}
/** "NINGBO, CHINA" and "NINGBO" are the same port. */
const portCity = (text: string) => cleanPort(text).split(/[,(/]/)[0].trim();

function labelledPort(pages: Page[], label: RegExp, known: RegExp, vessel: string) {
  for (const values of labelled(pages, label)) {
    const ports = values.map(cleanPort).filter((port) => port && squash(port) !== squash(vessel));
    const port = ports.find((value) => known.test(value)) ?? ports[0];
    if (port) return port;
  }
  return "";
}

/** Without a label: a well-known port in the upper half of page 1, only when there is no doubt. */
function knownPort(page: Page, known: RegExp, vessel: string) {
  const hits = page.segments.filter(
    (s) => s.y > 0.2 && s.y < 0.55 && known.test(cleanPort(s.text))
  );
  // OCR can lose the comma: "CHENNAI" and "CHENNAI INDIA" are the same port.
  if (new Set(hits.map((s) => cleanPort(s.text).match(known)?.[0])).size === 1) return cleanPort(hits[0].text);
  // The port of loading is printed next to the vessel; the place of receipt is not.
  const ship = vessel && page.segments.find((s) => cleanVessel(s.text) === vessel);
  const beside = ship ? hits.filter((s) => Math.abs(s.y - ship.y) < 0.006) : [];
  return beside.length === 1 ? cleanPort(beside[0].text) : "";
}

const ON_BOARD =
  /^(DATE )?((CLEAN )?(SHIPPED|LADEN) ON[- ]?BOARD|ON[- ]?BOARD DATE|DATE OF (SHIPMENT|SAILING)|SAILING DATE|ETD\b)( ?DATE)?/i;

function findEtd(pages: Page[]) {
  for (const values of labelled(pages, ON_BOARD)) {
    for (const value of values) {
      const date = value.length <= 60 ? readDate(value) : "";
      if (date) return date;
    }
  }
  // "10 DEC 2026 SHIPPED ON BOARD"
  for (const { text } of pages.flatMap((page) => page.segments)) {
    if (text.length <= 60 && /ON[- ]?BOARD/i.test(text) && readDate(text)) return readDate(text);
  }
  return "";
}

// ── freight terms ───────────────────────────────────────────────────────────

const FREIGHT_WORDS =
  /\bFREIGHT\b[ :.&A-Z]{0,20}?\b(PRE[- ]?PAID|COLLECT|ARRANGED)\b|\bAS ARRANGED\b/;

/**
 * The team enters all of these as Freight Prepaid: "As arranged", "Freight
 * arranged", "Freight prepaid" and "Freight collect".
 */
function findFreightTerms(pages: Page[], options: string[]) {
  const option = options.find((item) => /PRE[- ]?PAID/.test(upper(item))) ?? "";
  // Long lines are printed conditions, not this shipment's terms.
  const found = pages
    .flatMap((page) => page.segments)
    .map((s) => upper(s.text))
    .filter((text) => text.length <= 60)
    .map((text) => text.match(FREIGHT_WORDS)?.[0] ?? "")
    .filter(Boolean);
  const printed = found.find((words) => !words.includes("COLLECT")) ?? found[0] ?? "";
  return { printed, option: printed ? option : "" };
}

// ── parties ─────────────────────────────────────────────────────────────────

function companyKey(value: unknown) {
  return upper(value)
    .replace(/&/g, " AND ")
    .replace(/[^A-Z0-9]+/g, " ")
    // "LIMITE" is how a cut-off "LIMITED" prints on some notices.
    .replace(/\b(PRIVATE|PVT|LIMITED|LIMITE|LTD|M S)\b/g, " ")
    .replace(/\s+/g, "");
}
const isOwnCompany = (name: string) => companyKey(name).startsWith("VUNITLOGISTICS");

/** Party names down the left of page 1: shipper, consignee, notify party. */
function partyNames(page: Page): string[] {
  const names: string[] = [];
  // OCR may read "2.Consignee" as "iconsignee" or "Consignes".
  const labels = page.ocr
    ? [/^[IL]?CONSIGNE[ES]/i, /^[IL]?NOTIFY PART/i]
    : [/^CONSIGNEE\b/i, /^NOTIFY PART(Y|IES)\b/i];
  for (const pattern of labels) {
    const label = page.segments.find((s) => pattern.test(s.text.replace(BEFORE_LABEL, "")) && s.x < 0.2);
    const name =
      label &&
      page.segments
        .filter((s) => s.y > label.y + 0.004 && s.y < label.y + 0.035 && s.x < 0.12)
        .sort((a, b) => a.y - b.y)[0];
    if (name) names.push(name.text);
  }
  if (names.length) return names;

  // No labels: each party is a block of lines, separated by a wider gap.
  const left = page.segments.filter((s) => s.x < 0.12 && s.y < 0.34).sort((a, b) => a.y - b.y);
  if (left.length < 6) return [];
  const gaps = left.slice(1).map((s, i) => s.y - left[i].y);
  const normal = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  const blocks = left.filter((_, i) => i === 0 || gaps[i - 1] > normal * 1.6);
  return blocks.length >= 3 ? [blocks[1].text, blocks[2].text] : [];
}

function findConsignee(pages: Page[], kyc: BlMasters["kyc"]) {
  const customers = kyc.filter((row) => upper(row.companyName) && !isOwnCompany(row.companyName));
  const named = partyNames(pages[0]).filter((name) => !/^SAME AS/i.test(name));
  const printed = named.find((name) => !isOwnCompany(name) && companyKey(name).length > 3) ?? "";
  const byKey = new Map(customers.map((row) => [companyKey(row.companyName), row.companyName]));

  // The party boxes first, then anywhere on page 1 (a long name may take two lines).
  const inBox = named.map((name) => byKey.get(companyKey(name))).find(Boolean);
  if (inBox) return { name: inBox, printed, onlyOwn: false };
  const left = pages[0].segments.filter((s) => s.x < 0.2).sort((a, b) => a.y - b.y);
  for (const [i, segment] of left.entries()) {
    const next = left[i + 1]?.text ?? "";
    const hit = byKey.get(companyKey(segment.text)) ?? byKey.get(companyKey(`${segment.text} ${next}`));
    if (hit) return { name: hit, printed, onlyOwn: false };
  }

  // GSTIN / IEC / PAN, only when they point to a single company.
  const text = upper(pages.flatMap((page) => page.segments.map((s) => s.text)).join("\n"));
  const ids = new Set([
    ...(text.match(GSTIN) ?? []),
    ...(text.match(GSTIN) ?? []).map((id) => id.slice(2, 12)),
    ...(text.match(PAN) ?? []),
    ...[...text.matchAll(/\bIEC[^A-Z0-9]*(?:NO|CODE)?[^A-Z0-9]*([A-Z0-9]{10})\b/g)].map((m) => m[1]),
  ]);
  const matches = customers.filter((row) =>
    [row.gstin, row.iec, row.pan].some((id) => squash(id).length >= 10 && ids.has(squash(id)))
  );
  const single = new Set(matches.map((row) => row.companyName));
  return {
    name: single.size === 1 ? [...single][0] : "",
    printed,
    onlyOwn: !printed && named.some(isOwnCompany),
  };
}

// ── house BL issuer ─────────────────────────────────────────────────────────

const COMPANY = /\b(CO|LTD|LIMITED|INC|CORP|CORPORATION|LLC|GMBH|PTE|SDN|BHD)\b/;
const FORWARDER =
  /LOGISTIC|FORWARD|FREIGHT|SHIPPING|TRANSPORT|CARGO|SUPPLY ?CHAIN|EXPRESS|CONSOLIDAT|OCEAN|MARITIME|LINES?\b|INTERNATIONAL|INT'?L/;
const SIGNATURE = /^((SIGNED )?FOR (AND )?ON BEHALF OF|SIGNED (FOR|BY)|ON BEHALF OF|ISSUED BY)\b[ :]*(THE CARRIER\b)?[ :]*/i;

/** The company on the letterhead or in the signature, never one of the parties. */
function findIssuer(pages: Page[]) {
  const page = pages[0];
  const companyIn = (text: string) => {
    const value = upper(text)
      .replace(SIGNATURE, "")
      .replace(/^(AS )?(AGENTS? (FOR|OF)|CARRIER)\b[ :]*/, "")
      .replace(/^[^A-Z]+|[\s,;:]+$/g, "");
    if (value.length < 8 || value.length > 80 || !COMPANY.test(value) || !FORWARDER.test(value)) return "";
    return isOwnCompany(value) || namesCarrier(value) ? "" : value;
  };
  // Shipper, consignee and notify party are on the left; the delivery agent is under its own label.
  const agentLabels = page.segments.filter((s) =>
    /DELIVERY AGENT|AGENT AT (DESTINATION|PORT)|(DELIVERY OF (THE )?(GOODS|CARGO)|DELIVERY).{0,20}APPLY|PLEASE APPLY TO|DESTINATION AGENT/i.test(s.text)
  );
  const parties = new Set(partyNames(page).map(companyKey));
  const isParty = (s: Segment) =>
    (s.x < 0.2 && s.y > 0.04 && s.y < 0.34) ||
    parties.has(companyKey(s.text)) ||
    agentLabels.some((label) => s.y >= label.y - 0.004 && s.y < label.y + 0.05 && Math.abs(s.x - label.x) < 0.1);

  const free = page.segments.filter((s) => !isParty(s));
  const letterhead = free.filter((s) => s.y < 0.3).sort((a, b) => b.h - a.h || a.y - b.y);
  const signature = free.filter((s) => s.y > 0.7).sort((a, b) => a.y - b.y);
  for (const segment of [...letterhead, ...signature]) {
    const company = companyIn(segment.text);
    if (company) return company;
  }
  return "";
}

/** "SHENZHEN HANS LOGISTICS CO., LTD" → ["HANS", "LOGISTICS", …]: the city says little. */
function nameWords(company: string) {
  const words = upper(company).replace(/[^A-Z0-9&]+/g, " ").trim().split(" ");
  while (words.length > 1 && (FOREIGN_PORTS.test(words[0]) || /^(CHINA|JIANGSU|ZHEJIANG|GUANGDONG|FUJIAN|SHANDONG)$/.test(words[0]))) {
    words.shift();
  }
  return words;
}

/**
 * The name the team already uses for this company in other jobs ("WIN ASIA" for
 * "WIN ASIA LOGISTICS CO., LTD"), else the name as printed.
 */
export function usualAgentName(company: string, used: string[]) {
  const printed = nameWords(company).join(" ");
  const counts = new Map<string, { name: string; words: string; jobs: number }>();
  for (const name of used) {
    // "V STAR / PROSTAR" names two companies.
    if (name.includes("/")) continue;
    const words = nameWords(name).join(" ");
    if (words.length < 4 || FOREIGN_PORTS.test(words) || INDIAN_PORTS.test(words)) continue;
    if (!`${printed} `.startsWith(`${words} `)) continue;
    const entry = counts.get(words) ?? { name: upper(name), words, jobs: 0 };
    entry.jobs += 1;
    counts.set(words, entry);
  }
  const [best] = [...counts.values()].sort((a, b) => b.words.length - a.words.length || b.jobs - a.jobs);
  return best?.name ?? company;
}

// ── the rest ────────────────────────────────────────────────────────────────

const HS_CODE = /\W*\bHSN?(?:\b|(?=\d))[\s.]*(CODE|NO)?[\s.:]*\d{4,10}.*$/i;
const NOT_GOODS =
  /SHIPPER|LOAD|CONTAIN|COUNT|\bSEAL\b|FREIGHT|CARTON|PACKAGE|PALLET|\bCTNS?\b|\bKGS\b|\bCBM\b|\bC?Y ?- ?C?Y\b|\bFCL\b|N\/M|DESCRIPTION|SEE ATTACH|ATTACHED|<<|\d ?X ?\d{2}|^\W*\d[\d.,]*\W*$|@|\b(TEL|EMAIL|GST|PAN|IEC)\b|SAID TO/i;

/** Goods names are the lines printed just before (or on) each HS code. */
function findGoods(pages: Page[]) {
  const goods: string[] = [];
  const add = (text: string) => {
    const value = text.replace(/^[\W_]+|[\W_]+$/g, "").toUpperCase();
    if (value.length > 2 && !goods.includes(value)) goods.push(value);
  };
  for (const page of pages) {
    for (const code of page.segments) {
      if (!HS_CODE.test(code.text)) continue;
      const own = code.text.replace(HS_CODE, "").trim();
      if (/[A-Z]{3}/i.test(own)) {
        if (!NOT_GOODS.test(own)) add(own);
        continue;
      }
      const above = page.segments
        .filter((s) => Math.abs(s.x - code.x) < 0.015 && s.y < code.y - 0.004 && s.y > code.y - 0.07)
        .sort((a, b) => b.y - a.y);
      const lines: string[] = [];
      let y = code.y;
      for (const line of above) {
        if (y - line.y > 0.02 || NOT_GOODS.test(line.text) || HS_CODE.test(line.text)) break;
        lines.unshift(line.text);
        y = line.y;
      }
      add(lines.join(" "));
    }
  }
  return goods.join(", ").slice(0, 400);
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

export function readDate(text: string): string {
  const value = upper(text);
  let year = 0;
  let month = 0;
  let day = 0;
  let match: RegExpMatchArray | null;
  if ((match = value.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) {
    [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = value.match(/(\d{1,2})[-/. ]*([A-Z]{3})[A-Z]*[-/., ]*(\d{4})/))) {
    [day, month, year] = [Number(match[1]), MONTHS.indexOf(match[2]) + 1, Number(match[3])];
  } else if ((match = value.match(/([A-Z]{3})[A-Z]*[-/., ]*(\d{1,2})[-/., ]+(\d{4})/))) {
    [month, day, year] = [MONTHS.indexOf(match[1]) + 1, Number(match[2]), Number(match[3])];
  } else if ((match = value.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/))) {
    // Day first, as written in India.
    [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  if (!month || month > 12 || !day || day > 31 || year < 2020) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function findEta(pages: Page[]) {
  for (const values of labelled(pages, /^(ETA\b|(EXPECTED |ESTIMATED )?(DATE OF )?ARRIVAL( DATE)?\b)/i)) {
    for (const value of values.slice(0, 2)) {
      const date = readDate(value);
      if (date) return date;
    }
  }
  return "";
}

const INCOTERMS: [string, RegExp][] = [
  ["CIF", /COST,? INSURANCE/],
  ["CFR", /COST AND FREIGHT|\bC&F\b|\bCNF\b/],
  ["FOB", /FREE ON BOARD/],
  ["EXW", /EX[- ]?WORKS?/],
  ["DAP", /DELIVERED AT PLACE/],
  ["DDP", /DELIVERED DUTY PAID/],
  ["FCA", /FREE CARRIER/],
];

function findTradeTerms(pages: Page[], options: string[]) {
  for (const values of labelled(pages, /^(INCO ?TERMS?|TRADE TERMS?|TERMS OF DELIVERY)/i)) {
    for (const value of values) {
      const text = upper(value);
      const code = INCOTERMS.find(([key, words]) => words.test(text) || new RegExp(`\\b${key}\\b`).test(text));
      const option =
        code && options.find((item) => new RegExp(`\\b${code[0]}\\b`).test(upper(item)) || code[1].test(upper(item)));
      if (option) return option;
    }
  }
  return "";
}

function findBlType(pages: Page[], fileName: string, options: string[]) {
  // Long lines are printed conditions, which mention every kind of BL.
  const short = pages[0].segments.map((s) => upper(s.text)).filter((t) => t.length <= 40);
  const says = (pattern: RegExp) => pattern.test(upper(fileName)) || short.some((t) => pattern.test(t));
  const pick = (pattern: RegExp) => options.find((option) => pattern.test(upper(option))) ?? "";
  if (says(/\b(TELEX|TLX)\b/)) return pick(/TELEX|TLX/);
  // Conditions of carriage also say "surrendered", in longer sentences.
  if (says(/^.{0,12}SURRENDERED.{0,6}$/)) return pick(/SURRENDER/);
  if (says(/^SEA ?WAYBILL$/)) return pick(/WAY ?BILL|SEA ?WAY/);
  return "";
}

function findLocation(pages: Page[], masters: BlMasters) {
  const text = upper(pages.flatMap((page) => page.segments.map((s) => s.text)).join("\n"));
  const codes = new Set(text.match(/\bIN[A-Z]{3}\d\b/g) ?? []);
  // The J Matadee zone is usually printed by its short name.
  if (/\bJMFTW?Z\b/.test(text)) codes.add("INCJJ6");
  if (codes.size === 1) {
    const [code] = codes;
    const isHere = (place: { code: string; name: string }) =>
      upper(place.code) === code || upper(place.name).split(/\s*[-–|]\s*/)[0] === code;
    const sez = masters.sez.find(isHere);
    if (sez) return { type: "sez" as const, name: sez.name };
    const cfs = masters.cfs.find(isHere);
    if (cfs) return { type: "cfs" as const, name: cfs.name };
  }
  for (const values of labelled(pages, /^CFS( NAME)?\b/i)) {
    const printed = companyKey(values[0]);
    const cfs = masters.cfs.find((place) => {
      const key = companyKey(place.name);
      return key.length > 4 && printed.length > 4 && (printed.startsWith(key) || key.startsWith(printed));
    });
    if (cfs) return { type: "cfs" as const, name: cfs.name };
  }
  return { type: "" as const, name: "" };
}

// ── everything together ─────────────────────────────────────────────────────

/** Newest learned layouts first: they hold the team's own corrections. */
function matchFormats(page: Page, learned: BlFormat[]) {
  return [...learned, ...BUILT_IN_FORMATS].filter((format) => {
    if (!labelsMatch(page, format)) return false;
    const { mbl, hbl, vesselName } = format.spots;
    return (
      [mbl, hbl].every((spot) => !spot || blNumberIn(segmentAt(page, spot)?.text ?? "")) &&
      (!vesselName || cleanVessel(segmentAt(page, vesselName)?.text ?? ""))
    );
  });
}

export function parseBl(
  pages: Page[],
  masters: BlMasters,
  learned: BlFormat[] = [],
  fileName = ""
): BlScanResult {
  const notes: string[] = [];
  const first = pages[0];
  const text = upper(pages.flatMap((page) => page.segments.map((s) => s.text)).join("\n"));
  const at = (spot?: { x: number; y: number }) => (spot && segmentAt(first, spot)?.text) ?? "";

  const formats = matchFormats(first, learned);
  const format = formats[0];
  // Layouts learned in Import have no ports, so any matching layout may give them.
  const portAt = (key: "pol" | "pod") => {
    for (const { spots } of formats) {
      const port = cleanPort(at(spots[key]));
      if (port) return port;
    }
    return "";
  };
  const voyageAt = () => {
    for (const { spots } of formats) {
      const text = at(spots.voyageNo);
      const voyage = voyageAfterVessel(text) || cleanVoyage(text);
      if (voyage) return voyage;
    }
    return "";
  };
  let mbl = blNumberIn(at(format?.spots.mbl)) || labelledNumber(pages, MBL_LABEL);
  let hbl = blNumberIn(at(format?.spots.hbl)) || labelledNumber(pages, HBL_LABEL);
  if (!mbl && !hbl) {
    const number = labelledNumber(pages, BL_LABEL) || topRightNumber(first);
    const fromLiner = !!findLiner("", number) || namesCarrier(text);
    if (number && !fromLiner && isForwarderPage(first)) {
      hbl = number;
    } else {
      mbl = number;
      if (number && !fromLiner) {
        notes.push(`Check that ${number} is the master BL number and not a house BL.`);
      }
    }
  }

  const found = findContainers(pages);
  const good = found.filter((entry) => entry.valid);
  const containers = (good.length ? good : found).map((entry) => {
    const sizeType = sizeTypeOf(entry, pages);
    return {
      containerNumber: entry.number,
      containerSize: sizeType ? sizeOption(sizeType, masters.containerSizes) : "",
      containerType: sizeType ? typeOption(sizeType, masters.containerTypes) : "",
    };
  });
  for (const entry of found.filter((item) => !item.valid)) {
    notes.push(`Container ${entry.number} does not pass the check-digit test. Please check it.`);
  }

  const consignee = findConsignee(pages, masters.kyc);
  if (!consignee.name && consignee.onlyOwn) {
    notes.push(OWN_COMPANY_ONLY);
  }
  const place = findLocation(pages, masters);
  const vesselName = cleanVessel(at(format?.spots.vesselName)) || findVessel(pages, masters.vessels);
  const freight = findFreightTerms(pages, masters.tradeTerms);
  const air = first.segments.some((s) => /^AIR ?WAY ?BILL\b|^MAWB\b/i.test(s.text));
  if (pages.some((page) => page.ocr)) {
    notes.push("This was read from a picture, so check the numbers letter by letter.");
  }

  return {
    mbl,
    hblNumbers: hbl ? [hbl] : [],
    shipmentMode: air ? "air" : containers.length || /BILL OF LADING/.test(text) ? "sea" : "",
    // OCR may read the slash as a letter: LCLACL.
    loadType: /\bLCL ?\/ ?LCL\b|\bLCL[A-Z1]?CL\b|\bCFS ?[-/] ?CFS\b/.test(text)
      ? "lcl"
      : /\bFCL\b|FCLFCL|\bCY ?[-/] ?CY\b|SHIPPER'?S (PACK )?LOAD|\d ?X ?(20|40|45) ?['’]?(HC|HQ|GP|DC)/.test(text)
        ? "fcl"
        : "",
    blType: findBlType(pages, fileName, masters.blTypes),
    tradeTerms: findTradeTerms(pages, masters.tradeTerms),
    vesselName,
    voyageNo: voyageAt() || findVoyage(pages, vesselName),
    eta: findEta(pages),
    descriptionOfGoods: findGoods(pages),
    containers: air ? [] : containers,
    consignmentName: consignee.name,
    consigneeOnDocument: consignee.printed,
    locationType: place.type,
    locationName: place.name,
    pol:
      portAt("pol") ||
      labelledPort(pages, /^PORT OF LOADING\b|^LOADING PORT\b|^POL\b/i, FOREIGN_PORTS, vesselName) ||
      knownPort(first, FOREIGN_PORTS, vesselName),
    pod:
      portAt("pod") ||
      labelledPort(pages, /^PORT OF DISCHARGE\b|^DISCHARGE PORT\b|^POD\b/i, INDIAN_PORTS, vesselName) ||
      knownPort(first, INDIAN_PORTS, ""),
    etd: findEtd(pages),
    freightOnDocument: freight.printed,
    freightTerms: freight.option,
    liner: findLinerName(text, mbl, formats),
    agent: findIssuer(pages),
    notes,
  };
}

/**
 * Two readings of a picture → one result. A BL number is used only when it was
 * read the same way both times, and a vessel also when it is in the vessel list;
 * other blanks are filled from the second one.
 */
export function mergeReadings(a: BlScanResult, b: BlScanResult, vessels: string[]): BlScanResult {
  const notes = new Set([...a.notes, ...b.notes]);
  const agreed = (one: string, two: string) => {
    if (squash(one) === squash(two)) return one;
    notes.add(`The BL number is not clear (${[one, two].filter(Boolean).join(" or ")}). Please type it.`);
    return "";
  };
  const mbl = agreed(a.mbl, b.mbl);
  const hbl = agreed(a.hblNumbers[0] ?? "", b.hblNumbers[0] ?? "");
  let vesselName = a.vesselName || b.vesselName;
  if (a.vesselName && b.vesselName && squash(a.vesselName) !== squash(b.vesselName)) {
    const known = new Set(vessels.map(squash));
    vesselName = [a.vesselName, b.vesselName].find((name) => known.has(squash(name))) ?? "";
    if (!vesselName) {
      notes.add(`The vessel is not clear (${a.vesselName} or ${b.vesselName}). Please select it.`);
    }
  }
  let voyageNo = a.voyageNo || b.voyageNo;
  if (a.voyageNo && b.voyageNo && squash(a.voyageNo) !== squash(b.voyageNo)) {
    voyageNo = "";
    notes.add(`The voyage number is not clear (${a.voyageNo} or ${b.voyageNo}). Please type it.`);
  }
  // The check digit already proves these, so either reading will do.
  const containers = a.containers.map((item) => {
    const other = b.containers.find((entry) => entry.containerNumber === item.containerNumber);
    return {
      ...item,
      containerSize: item.containerSize || other?.containerSize || "",
      containerType: item.containerType || other?.containerType || "",
    };
  });
  for (const item of b.containers) {
    const known = containers.some((entry) => entry.containerNumber === item.containerNumber);
    if (!known && isValidContainerNumber(item.containerNumber)) containers.push(item);
  }
  const place = a.locationName ? a : b;
  return {
    mbl,
    hblNumbers: hbl ? [hbl] : [],
    shipmentMode: a.shipmentMode || b.shipmentMode,
    loadType: a.loadType || b.loadType,
    blType: a.blType || b.blType,
    tradeTerms: a.tradeTerms || b.tradeTerms,
    vesselName,
    voyageNo,
    eta: a.eta || b.eta,
    descriptionOfGoods: a.descriptionOfGoods || b.descriptionOfGoods,
    containers,
    consignmentName: a.consignmentName || b.consignmentName,
    consigneeOnDocument: a.consigneeOnDocument || b.consigneeOnDocument,
    locationType: place.locationType,
    locationName: place.locationName,
    pol: a.pol || b.pol,
    pod: a.pod || b.pod,
    etd: a.etd || b.etd,
    freightOnDocument: a.freightOnDocument || b.freightOnDocument,
    freightTerms: a.freightTerms || b.freightTerms,
    liner: a.liner || b.liner,
    agent: a.agent || b.agent,
    notes: [...notes],
  };
}

// ── learning ────────────────────────────────────────────────────────────────

/**
 * The layout of a document, taken from the values the user saved. Returns null
 * when the reader already gets these right or they are not printed on it.
 */
export function learnFormat(
  pages: Page[],
  saved: {
    mbl: string;
    hblNumbers: string[];
    vesselName: string;
    voyageNo?: string;
    pol?: string;
    pod?: string;
  },
  read: Pick<BlScanResult, "mbl" | "hblNumbers" | "vesselName" | "voyageNo" | "pol" | "pod">
): BlFormat | null {
  const page = pages[0];
  if (!page) return null;
  const spotOf = (value: string, valueIn: (text: string) => string, minLength = 4) => {
    const wanted = squash(value);
    if (wanted.length < minLength) return undefined;
    const hits = page.segments.filter((s) => squash(valueIn(s.text)) === wanted);
    // Printed twice (e.g. again as booking number): the first one from the top.
    const hit = hits.sort((a, b) => a.y - b.y)[0];
    return hit && { x: round(hit.x), y: round(hit.y) };
  };
  const mbl = spotOf(saved.mbl, blNumberIn);
  const hbl = saved.hblNumbers.map((number) => spotOf(number, blNumberIn)).find(Boolean);
  const vesselName = spotOf(saved.vesselName, cleanVessel);
  const voyageNo = spotOf(
    saved.voyageNo ?? "",
    (text) => voyageAfterVessel(text) || cleanVoyage(text),
    3
  );

  const portSpot = (value = "") => {
    const city = squash(portCity(value));
    const hits = page.segments
      .filter((s) => city.length > 2 && squash(portCity(s.text)) === city)
      .sort((a, b) => a.y - b.y || a.x - b.x);
    // Also printed as place of receipt: the port of loading is the one next to the vessel.
    const hit = hits.find((s) => vesselName && Math.abs(s.y - vesselName.y) < 0.006) ?? hits[0];
    return hit && { x: round(hit.x), y: round(hit.y) };
  };
  const pol = portSpot(saved.pol);
  const pod = portSpot(saved.pod);

  const same = (a: string, b: string) => squash(a) === squash(b);
  const improves =
    (mbl && !same(saved.mbl, read.mbl)) ||
    (hbl && !saved.hblNumbers.some((n) => read.hblNumbers.some((r) => same(n, r)))) ||
    (vesselName && !same(saved.vesselName, read.vesselName)) ||
    (voyageNo && !same(saved.voyageNo ?? "", read.voyageNo)) ||
    (pol && !same(portCity(saved.pol ?? ""), portCity(read.pol))) ||
    (pod && !same(portCity(saved.pod ?? ""), portCity(read.pod)));
  if (!improves || (!mbl && !hbl)) return null;
  return {
    name: "Learned",
    spots: {
      ...(mbl && { mbl }),
      ...(hbl && { hbl }),
      ...(vesselName && { vesselName }),
      ...(voyageNo && { voyageNo }),
      ...(pol && { pol }),
      ...(pod && { pod }),
    },
    labels: findFormLabels(page),
  };
}
