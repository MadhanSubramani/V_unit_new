import { getCfsList } from "@/lib/cfs/cfs";
import { getConfigByCategory } from "@/lib/configurations/configurations";
import { formatVesselVoyage } from "@/lib/freightForward/vessel";
import { extractReadings } from "@/lib/import/blReader/extract";
import { getLearnedFormats, saveLearnedFormat } from "@/lib/import/blReader/formatStore";
import type { Page } from "@/lib/import/blReader/layout";
import {
  type BlMasters,
  type BlScanResult,
  learnFormat,
  mergeReadings,
  OWN_COMPANY_ONLY,
  parseBl,
} from "@/lib/import/blReader/parse";
import { cleanVessel, voyageAfterVessel } from "@/lib/import/blReader/parse";
import { getKyc } from "@/lib/kyc/getKyc";
import { getSezList } from "@/lib/sez/sez";
import type { FreightContainer, FreightForwardFormData } from "@/types/freightForward";
import type { HblDraft } from "@/components/import/ImportJobShipmentBlock";

/**
 * Reads a BL to fill the Add Import Job form. Everything happens in the
 * browser: no AI service, and the document is not sent anywhere.
 */
export type { BlScanResult };
export type BlScan = { result: BlScanResult; pages: Page[] };

type JobForm = Partial<FreightForwardFormData>;

export function canScanBl(file: File) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name) || file.type.startsWith("image/");
}

async function loadMasters(): Promise<BlMasters> {
  const values = async (category: Parameters<typeof getConfigByCategory>[0]) =>
    (await getConfigByCategory(category)).map((item) => item.value);
  const [containerSizes, containerTypes, blTypes, tradeTerms, vessels, cfs, sez, kyc] =
    await Promise.all([
      values("container_size"),
      values("container_type"),
      values("bl_type"),
      values("trade_terms"),
      values("vessel"),
      getCfsList(),
      getSezList(),
      getKyc(),
    ]);
  return { containerSizes, containerTypes, blTypes, tradeTerms, vessels, cfs, sez, kyc };
}

export async function scanBl(file: File): Promise<BlScan> {
  const [readings, masters, formats] = await Promise.all([
    extractReadings(file),
    loadMasters(),
    getLearnedFormats(),
  ]);
  if (!readings[0].some((page) => page.segments.length)) {
    throw new Error("No text could be read from this file.");
  }
  const results = readings.map((pages) => parseBl(pages, masters, formats, file.name));
  const result = results.reduce((a, b) => mergeReadings(a, b, masters.vessels));
  // The forms keep both in one field: "SNL HAIKOU 2610W".
  if (result.vesselName) result.vesselName = formatVesselVoyage(result);
  return { result, pages: readings[0] };
}

/** The vessel field back in its two parts, as they may be printed in separate boxes. */
function splitVessel(text: string, voyageNo: string) {
  const value = text.trim();
  if (voyageNo && value.toUpperCase().endsWith(` ${voyageNo}`)) {
    return { vesselName: value.slice(0, -voyageNo.length - 1).trim(), voyageNo };
  }
  return { vesselName: cleanVessel(value) || value, voyageNo: voyageAfterVessel(value) };
}

/**
 * After a job is created: when the user had to type or correct a number that is
 * printed on the BL, remember where it is printed for the next BL of that kind.
 */
export async function learnFromJob(
  { pages, result }: BlScan,
  saved: Parameters<typeof learnFormat>[1],
  username: string
) {
  const format = learnFormat(
    pages,
    { ...saved, ...splitVessel(saved.vesselName, result.voyageNo) },
    { ...result, ...splitVessel(result.vesselName, result.voyageNo) }
  );
  if (format) await saveLearnedFormat(format, username);
}

// ── filling the form ────────────────────────────────────────────────────────

const TEXT_FIELDS = [
  ["mbl", "MBL"],
  ["blType", "BL type"],
  ["tradeTerms", "Trade terms"],
  ["vesselName", "Vessel / Voy No"],
  ["eta", "ETA"],
  ["consignmentName", "Consignee"],
  ["descriptionOfGoods", "Description of goods"],
] as const;

const filledContainers = (form: JobForm) =>
  (form.containers ?? []).filter((item) => item.containerNumber.trim());

function withContainers(form: JobForm, containers: FreightContainer[]): JobForm {
  const items = containers.length
    ? containers
    : [{ containerNumber: "", containerSize: "", containerType: "" }];
  return {
    ...form,
    containers: items,
    containerNumber: items[0].containerNumber,
    containerSize: items[0].containerSize ?? "",
    containerType: items[0].containerType ?? "",
  };
}

/** Fill what is still blank; anything already entered is kept. */
export function applyBlScan(form: JobForm, scan: BlScanResult): JobForm {
  let next: JobForm = { ...form };
  for (const [key] of TEXT_FIELDS) {
    if (scan[key] && !next[key]?.trim()) next[key] = scan[key];
  }
  // Sea and LCL are the form's defaults, so only the other choice was made by hand.
  if (scan.shipmentMode && form.shipmentMode !== "air") next.shipmentMode = scan.shipmentMode;
  if (scan.loadType && form.loadType !== "fcl") next.loadType = scan.loadType;
  if (scan.locationType && !form.cfs && !form.sez) {
    next.locationType = scan.locationType;
    next[scan.locationType] = scan.locationName;
  }
  if (scan.containers.length && !filledContainers(form).length) {
    next = withContainers(next, scan.containers);
  }
  return next;
}

/** Take back what a removed file filled in, unless it was changed since. */
export function removeBlScan(form: JobForm, scan: BlScanResult): JobForm {
  let next: JobForm = { ...form };
  for (const [key] of TEXT_FIELDS) {
    if (scan[key] && next[key] === scan[key]) next[key] = "";
  }
  if (scan.shipmentMode === "air" && form.shipmentMode === "air") next.shipmentMode = "sea";
  if (scan.loadType === "fcl" && form.loadType === "fcl") next.loadType = "lcl";
  if (scan.locationType && form[scan.locationType] === scan.locationName) {
    next[scan.locationType] = "";
  }
  if (scan.containers.length) {
    const scanned = new Set(scan.containers.map((item) => item.containerNumber));
    const kept = (form.containers ?? []).filter((item) => !scanned.has(item.containerNumber));
    if (kept.length !== (form.containers ?? []).length) next = withContainers(next, kept);
  }
  return next;
}

export function consigneeOnly(scan: BlScanResult): BlScanResult {
  return {
    mbl: "",
    hblNumbers: [],
    shipmentMode: "",
    loadType: "",
    blType: "",
    tradeTerms: "",
    vesselName: "",
    voyageNo: "",
    eta: "",
    descriptionOfGoods: "",
    containers: [],
    consignmentName: scan.consignmentName,
    consigneeOnDocument: scan.consigneeOnDocument,
    locationType: "",
    locationName: "",
    pol: "",
    pod: "",
    etd: "",
    freightOnDocument: "",
    freightTerms: "",
    liner: "",
    agent: "",
    notes: [],
  };
}

/** From a house BL only its number and consignee are used; the MBL gives the rest. */
export function houseBlOnly(scan: BlScanResult): BlScanResult {
  // Without an "HBL" label the number is read as a plain BL number.
  const number = scan.hblNumbers[0] || scan.mbl;
  return {
    ...consigneeOnly(scan),
    hblNumbers: number ? [number] : [],
    notes: scan.notes.filter((note) => note.startsWith("The BL number is not clear")),
  };
}

const sameNumber = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function applyHblScan(drafts: HblDraft[], scan: BlScanResult): HblDraft[] {
  const missing = scan.hblNumbers.filter(
    (number) => !drafts.some((draft) => sameNumber(draft.number, number))
  );
  return missing.length
    ? [...drafts, ...missing.map((number) => ({ number, file: null }))]
    : drafts;
}

/** Put the number read from an HBL file in that file's own row. */
export function applyHouseBlNumber(drafts: HblDraft[], file: File, scan: BlScanResult): HblDraft[] {
  const [number] = scan.hblNumbers;
  const row = drafts.find((draft) => draft.file === file);
  if (!number || !row || row.number.trim()) return drafts;
  return drafts
    // The MBL may have listed the same HBL already, in a row without a file.
    .filter((draft) => draft === row || draft.file || !sameNumber(draft.number, number))
    .map((draft) => (draft === row ? { ...draft, number } : draft));
}

export function describeHblScan(form: JobForm, draftNumber: string, scan: BlScanResult) {
  const [number] = scan.hblNumbers;
  const filled: string[] = [];
  const notes = [...scan.notes];
  if (number && sameNumber(draftNumber, number)) filled.push("HBL number");
  if (scan.consignmentName && form.consignmentName === scan.consignmentName) filled.push("Consignee");
  if (!number && !notes.length && !draftNumber.trim()) {
    notes.push(
      "The HBL number could not be found. Type it; the app remembers the format when you create the job."
    );
  }
  if (number && draftNumber.trim() && !sameNumber(draftNumber, number)) {
    notes.push(`This document shows ${number}, which differs from the HBL number entered.`);
  }
  if (number && form.mbl?.trim() && sameNumber(form.mbl, number)) {
    notes.push(`${number} is also the MBL number. Please check that this file is the HBL.`);
  }
  if (!form.consignmentName) {
    notes.push(
      scan.consigneeOnDocument && !scan.consignmentName
        ? `"${scan.consigneeOnDocument}" was not found in KYC. Please select the consignee.`
        : "No consignee could be read from this HBL. Please select it."
    );
  }
  return { filled, notes };
}

export function removeHblScan(drafts: HblDraft[], scan: BlScanResult): HblDraft[] {
  return drafts.filter(
    (draft) => draft.file || !scan.hblNumbers.some((number) => sameNumber(draft.number, number))
  );
}

/** Which form fields now hold this scan's values, and what needs attention. */
export function describeBlScan(form: JobForm, drafts: HblDraft[], scan: BlScanResult) {
  const filled: string[] = TEXT_FIELDS.filter(
    ([key]) => scan[key] && form[key] === scan[key]
  ).map(([, label]) => label);
  if (scan.locationType && form[scan.locationType] === scan.locationName) {
    filled.push(scan.locationType.toUpperCase());
  }
  if (scan.loadType && form.loadType === scan.loadType) filled.push("Load type");
  if (drafts.some((draft) => scan.hblNumbers.some((n) => sameNumber(n, draft.number)))) {
    filled.push("HBL");
  }
  const count = filledContainers(form).filter((item) =>
    scan.containers.some((entry) => entry.containerNumber === item.containerNumber)
  ).length;
  if (count) filled.push(count === 1 ? "Container" : `${count} containers`);

  const notes = scan.notes.filter((note) => note !== OWN_COMPANY_ONLY || !form.consignmentName);
  if (scan.mbl && form.mbl?.trim() && !sameNumber(form.mbl, scan.mbl)) {
    notes.push(`This document shows MBL ${scan.mbl}, which differs from the one entered.`);
  }
  if (!scan.mbl && scan.hblNumbers.length && !form.mbl?.trim()) {
    notes.push("This looks like a house BL, so its number went to HBL. Please enter the MBL.");
  }
  const unclear = scan.notes.some((note) => note.includes("is not clear"));
  if (!unclear && ((!scan.mbl && !scan.hblNumbers.length) || !scan.vesselName)) {
    notes.push(
      "This BL format is new. Fill in the missing details; the app remembers the format when you create the job."
    );
  }
  if (scan.consigneeOnDocument && !scan.consignmentName && !form.consignmentName) {
    notes.push(`"${scan.consigneeOnDocument}" was not found in KYC. Please select the consignee.`);
  }
  if (!form.eta) notes.push("No ETA on this document. Please enter it.");
  return { filled, notes };
}
