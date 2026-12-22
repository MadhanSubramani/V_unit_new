import {
  FreightForward,
  ImportInOutContainerUnloading,
} from "@/types/freightForward";
import { getContainersFromRecord } from "@/lib/freightForward/containers";
import { hasNamedAttachment } from "@/lib/import/attachments";
import {
  getTTypeBoeDateDisplay,
  getTTypeBoeNoDisplay,
  isImportTTypeBoeSaved,
  isImportTTypeSectionCompleted,
} from "@/lib/import/boeOutWorkflow";
import { formatEzDate } from "@/lib/import/hbl";
import { isImportWorklistJob } from "@/lib/import/linerWorkflow";
import { getImportTruckDetails } from "@/lib/import/transportWorkflow";
import { getImportJobNo } from "@/lib/import/jobNumber";

export type ImportInOutCard =
  | "pending"
  | "ewayDone"
  | "loadingUnloading"
  | "dispatched";

export function canTakeInOutAction(item: FreightForward) {
  return isImportTTypeBoeSaved(item) || isImportTTypeSectionCompleted(item);
}

export function matchesImportInOutCard(item: FreightForward, card: ImportInOutCard) {
  const ewayDone = item.importEwayBill === "yes" || item.importEwayBill === "no";
  const unloadingRecorded =
    item.importInOutUnloadingHappened === "yes" ||
    item.importInOutUnloadingHappened === "no";

  switch (card) {
    case "dispatched":
      return item.importBoeOutCompleted === true;
    case "ewayDone":
      return ewayDone;
    case "loadingUnloading":
      return ewayDone && !unloadingRecorded;
    case "pending":
      return canTakeInOutAction(item) && !item.importEwayBill;
  }
}

export function computeImportInOutCounts(records: FreightForward[]) {
  const actionable = records.filter(canTakeInOutAction);
  return {
    pending: actionable.filter((item) => matchesImportInOutCard(item, "pending")).length,
    ewayDone: actionable.filter((item) => matchesImportInOutCard(item, "ewayDone")).length,
    loadingUnloading: actionable.filter((item) =>
      matchesImportInOutCard(item, "loadingUnloading")
    ).length,
    dispatched: actionable.filter((item) => matchesImportInOutCard(item, "dispatched"))
      .length,
  };
}

export function getImportInOutRecords(records: FreightForward[]) {
  return records.filter((item) => isImportWorklistJob(item) && canTakeInOutAction(item));
}

export function getImportInOutContainerUnloadingDetails(
  item: FreightForward
): ImportInOutContainerUnloading[] {
  const storedDetails = item.importInOutContainerUnloadingDetails ?? [];
  const detailsByContainer = new Map(
    storedDetails.map((detail) => [detail.containerNumber, detail])
  );

  return getContainersFromRecord(item)
    .map((container) => container.containerNumber.trim())
    .filter(Boolean)
    .map((containerNumber) => {
      const stored = detailsByContainer.get(containerNumber);
      if (stored) {
        return {
          ...stored,
          containerNumber,
          unloaded: stored.unloaded === true,
        };
      }

      const legacyUnloaded =
        item.importInOutUnloadingHappened === "yes" &&
        item.importInOutUnloadedContainer === containerNumber;
      return {
        containerNumber,
        unloaded: legacyUnloaded,
        unloadingPercentage: legacyUnloaded
          ? item.importInOutUnloadingPercentage
          : undefined,
      };
    });
}

export function missingDeliveryChallanFields(item: FreightForward) {
  const truck = getImportTruckDetails(item)[0];
  const missing: string[] = [];
  const tNo = getTTypeBoeNoDisplay(item);
  const tDate = getTTypeBoeDateDisplay(item);
  const containers = getContainersFromRecord(item)
    .map((row) => row.containerNumber)
    .filter(Boolean);
  const packages = (item.importTTypeEntries ?? [])
    .map((entry) => entry.packages?.trim())
    .filter(Boolean)
    .join(", ");

  if (!item.consignmentName?.trim()) missing.push("Consignee name");
  if (!item.importDoAddress?.trim()) missing.push("Delivery address");
  if (!getImportJobNo(item)) missing.push("Job / DC number");
  if (!item.inwardBoeNo?.trim()) missing.push("Z type BE No");
  if (!item.inwardBoeDate?.trim()) missing.push("Z type BE Date");
  if (!tNo || tNo === "—") missing.push("T type BE No");
  if (!tDate || tDate === "—") missing.push("T type BE Date");
  if (!item.importInOutDocType) missing.push("Doc type (DTA / Zone to Zone / Export)");
  if (!item.importInOutLorryType?.trim()) missing.push("Lorry type");
  if (!(truck?.importTransporter ?? item.importTransporter)?.trim()) {
    missing.push("Transport name");
  }
  if (!(truck?.importVehicleNo ?? item.importVehicleNo)?.trim()) {
    missing.push("Vehicle No");
  }
  if (!(truck?.importDriverName ?? item.importDriverName)?.trim()) {
    missing.push("Driver name");
  }
  if (!(truck?.importDriverPhone ?? item.importDriverPhone)?.trim()) {
    missing.push("Phone No");
  }
  if (!item.clientName?.trim()) missing.push("Job client");
  if (!item.importDoName?.trim()) missing.push("Client name");
  if (!item.importDoNumber?.trim()) missing.push("Client number");
  if (!item.importDoPlaceOfDelivery?.trim()) missing.push("Place of delivery");
  if (!item.ezRefNumber?.trim()) missing.push("EZ Ref");
  if (!item.ezDate?.trim() && !formatEzDate(item)) missing.push("EZ Date");
  if (!item.importEwayBill) missing.push("E waybill (Yes / No)");
  if (
    item.importEwayBill === "yes" &&
    !hasNamedAttachment(item.importEwayBillAttachment)
  ) {
    missing.push("E-waybill attachment");
  }
  if (!item.descriptionOfGoods?.trim()) missing.push("Description of goods");
  if (!packages) missing.push("No. of packages");
  if (!containers.length && !item.containerNumber?.trim()) {
    missing.push("Container No");
  }
  return missing;
}
