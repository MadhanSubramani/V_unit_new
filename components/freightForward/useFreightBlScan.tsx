"use client";

import { type Dispatch, type SetStateAction, useRef, useState } from "react";
import { BlScanDone, BlScanning } from "@/components/import/BlScanStatus";
import { getCfsList } from "@/lib/cfs/cfs";
import { getAllFreightRecords } from "@/lib/freightForward/freightSyncStore";
import {
  applyBlScan,
  type BlScan,
  type BlScanResult,
  canScanBl,
  consigneeOnly,
  describeBlScan,
  describeHblScan,
  houseBlOnly,
  learnFromJob,
  removeBlScan,
  scanBl,
} from "@/lib/import/blScan";
import { usualAgentName } from "@/lib/import/blReader/parse";
import { getSezList } from "@/lib/sez/sez";
import type { FreightForwardFormData } from "@/types/freightForward";

type FileScan = {
  file: File;
  /** A house BL: only its number, consignee, trade terms and agent are used. */
  hbl: boolean;
  /** Missing while the file is still being read. */
  scan?: BlScan;
  error?: string;
};

const SCANNED_FIELDS = new Set([
  "mbl",
  "hbl",
  "blType",
  "tradeTerms",
  "vesselName",
  "voyageNo",
  "eta",
  "consignmentName",
  "liner",
  "agent",
  "pol",
  "pod",
  "etd",
]);
/** What an HBL is read for; the MBL gives everything else. */
const HBL_FIELDS = new Set(["hbl", "consignmentName", "tradeTerms", "agent"]);
const FREIGHT_FIELDS = [
  ["liner", "Liner"],
  ["agent", "Agent"],
  ["pol", "POL"],
  ["pod", "POD"],
  ["etd", "ETD"],
] as const;

const sameNumber = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The short name used for this forwarder in other jobs; the printed name if there is none. */
async function agentName(company: string) {
  if (!company) return "";
  try {
    const jobs = await getAllFreightRecords();
    return usualAgentName(company, jobs.flatMap((job) => (job.agent?.trim() ? [job.agent] : [])));
  } catch (error) {
    console.error("agentName", error);
    return company;
  }
}

/** This form has no sea/air, FCL/LCL or goods field, and keeps the CFS/SEZ code instead of the name. */
async function forFreightForm(read: BlScanResult, hbl: boolean): Promise<BlScanResult> {
  if (hbl) {
    const { freightTerms, freightOnDocument } = read;
    const agent = await agentName(read.agent);
    const scan = { ...houseBlOnly(read), tradeTerms: freightTerms, freightOnDocument, agent };
    if (agent !== read.agent) {
      scan.notes = [...scan.notes, `Agent ${agent} was matched from "${read.agent}". Please check it.`];
    }
    if (freightTerms && freightOnDocument.includes("COLLECT")) {
      scan.notes = [
        ...scan.notes,
        `This HBL says "${freightOnDocument}". It is entered as ${freightTerms}; change it if needed.`,
      ];
    }
    return scan;
  }
  // Trade terms and agent come from the HBL only.
  const scan = { ...read, tradeTerms: "", agent: "" };
  const places =
    scan.locationType === "cfs"
      ? await getCfsList()
      : scan.locationType === "sez"
        ? await getSezList()
        : [];
  const code = places.find((place) => place.name === scan.locationName)?.code ?? "";
  return {
    ...scan,
    shipmentMode: "",
    loadType: "",
    descriptionOfGoods: "",
    locationType: code ? scan.locationType : "",
    locationName: code,
  };
}

/** Fill what is still blank; anything already entered is kept. */
function applyScan(form: FreightForwardFormData, scan: BlScanResult): FreightForwardFormData {
  const next = applyBlScan(form, scan) as FreightForwardFormData;
  if (!next.hbl.trim() && scan.hblNumbers[0]) next.hbl = scan.hblNumbers[0];
  for (const [key] of FREIGHT_FIELDS) {
    if (scan[key] && !next[key]?.trim()) next[key] = scan[key];
  }
  return next;
}

function removeScan(form: FreightForwardFormData, scan: BlScanResult): FreightForwardFormData {
  const next = removeBlScan(form, scan) as FreightForwardFormData;
  if (scan.hblNumbers.some((number) => sameNumber(number, next.hbl))) next.hbl = "";
  for (const [key] of FREIGHT_FIELDS) {
    if (scan[key] && next[key] === scan[key]) next[key] = "";
  }
  return next;
}

/** Reads the BLs attached to a new Freight Forward job and fills the form from them. */
export function useFreightBlScan({
  form,
  setForm,
  onFilled,
}: {
  form: FreightForwardFormData;
  setForm: Dispatch<SetStateAction<FreightForwardFormData>>;
  onFilled: () => void;
}) {
  const [scans, setScans] = useState<FileScan[]>([]);
  /** Files being read; one taken out (skipped, removed, form closed) has its result ignored. */
  const activeScans = useRef(new Set<File>());
  const pending = scans.filter((entry) => !entry.scan && !entry.error);

  const startScan = async (file: File, hbl: boolean) => {
    if (!canScanBl(file)) return;
    activeScans.current.add(file);
    setScans((current) => [...current, { file, hbl }]);
    let outcome: Omit<FileScan, "file" | "hbl">;
    try {
      const scan = await scanBl(file);
      const result = await forFreightForm(scan.result, hbl);
      outcome = { scan: { ...scan, result } };
    } catch (error) {
      console.error("scanBl", error);
      outcome = {
        error: error instanceof Error && error.message ? error.message : "Unable to read this file.",
      };
    }
    if (!activeScans.current.delete(file)) return;
    const result = outcome.scan?.result;
    if (result) {
      setForm((current) => applyScan(current, result));
      onFilled();
    }
    setScans((current) =>
      current.map((entry) => (entry.file === file ? { ...entry, ...outcome } : entry))
    );
  };

  const dropScan = (file: File) => {
    activeScans.current.delete(file);
    setScans((current) => current.filter((entry) => entry.file !== file));
  };

  /** Take a removed file's scan away, with what it filled in. */
  const undoScan = (file: File) => {
    const result = scans.find((entry) => entry.file === file)?.scan?.result;
    if (result) {
      // Another attached BL may show the same consignee, HBL number, trade terms or agent.
      const others = scans.flatMap((entry) =>
        entry.file !== file && entry.scan
          ? [
              {
                ...consigneeOnly(entry.scan.result),
                hblNumbers: entry.scan.result.hblNumbers,
                tradeTerms: entry.scan.result.tradeTerms,
                agent: entry.scan.result.agent,
              },
            ]
          : []
      );
      setForm((current) => others.reduce(applyScan, removeScan(current, result)));
    }
    dropScan(file);
  };

  const resetScans = () => {
    activeScans.current.clear();
    setScans([]);
  };

  /** Remember new BL layouts from the saved values; a failure must not affect the job. */
  const learnScans = (saved: FreightForwardFormData, username: string) => {
    for (const { scan, hbl } of scans) {
      if (!scan) continue;
      void learnFromJob(
        scan,
        {
          mbl: hbl ? "" : saved.mbl,
          hblNumbers: [saved.hbl],
          vesselName: hbl ? "" : (saved.vesselName ?? ""),
          voyageNo: hbl ? "" : (saved.voyageNo ?? ""),
          ...(!hbl && { pol: saved.pol, pod: saved.pod }),
        },
        username
      ).catch((error) => console.error("learnFromJob", error));
    }
  };

  /** Blank fields a running scan may fill; they shimmer meanwhile. */
  const isWaitingForScan = (key: string) => {
    if (!pending.length) return false;
    const readingMbl = pending.some((entry) => !entry.hbl);
    if (!readingMbl && !HBL_FIELDS.has(key)) return false;
    if ((key === "tradeTerms" || key === "agent") && !pending.some((entry) => entry.hbl)) return false;
    if (key === "cfs" || key === "sez") return !form.cfs && !form.sez;
    if (key.startsWith("containers.")) {
      return !form.containers?.some((item) => item.containerNumber);
    }
    return SCANNED_FIELDS.has(key) && !form[key as keyof FreightForwardFormData];
  };

  const describe = (scan: BlScanResult, hbl: boolean) => {
    const extra = FREIGHT_FIELDS.filter(([key]) => scan[key] && form[key] === scan[key]).map(
      ([, label]) => label
    );
    if (hbl) {
      const { filled, notes } = describeHblScan(form, form.hbl, scan);
      if (!scan.tradeTerms && !form.tradeTerms) {
        notes.push("No freight terms could be read from this HBL. Please select the trade terms.");
      }
      if (!scan.agent && !form.agent?.trim()) {
        notes.push("The agent could not be read from this HBL. Please enter it.");
      }
      const terms = scan.tradeTerms && form.tradeTerms === scan.tradeTerms ? ["Trade terms"] : [];
      return { filled: [...filled, ...terms, ...extra], notes };
    }
    const { filled, notes } = describeBlScan(form, [{ number: form.hbl, file: null }], scan);
    if (!scan.liner && !form.liner?.trim()) {
      notes.push("The liner could not be read from this MBL. Please select it.");
    }
    return { filled: [...filled, ...extra], notes };
  };

  const scanStatus = scans.map(({ file, hbl, scan, error }, index) => {
    if (scan) return <BlScanDone key={index} {...describe(scan.result, hbl)} />;
    if (error) {
      return (
        <p key={index} className="text-[12px] text-amber-700">
          {file.name}: {error} Please fill in the details yourself.
        </p>
      );
    }
    return <BlScanning key={index} fileName={file.name} onSkip={() => dropScan(file)} />;
  });

  return {
    scanning: pending.length > 0,
    scanStatus,
    isWaitingForScan,
    startScan,
    undoScan,
    resetScans,
    learnScans,
  };
}
