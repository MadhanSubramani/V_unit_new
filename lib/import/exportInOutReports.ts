import * as XLSX from "xlsx";
import { FreightForward } from "@/types/freightForward";
import { getContainersFromRecord } from "@/lib/freightForward/containers";
import { getImportInOutContainerUnloadingDetails } from "@/lib/import/inOutWorkflow";
import { getImportTruckDetails } from "@/lib/import/transportWorkflow";

type ExportRow = Record<string, string | number>;

const inTime = (item: FreightForward) =>
  item.importInOutInTime ?? item.importInOutUnloadingDateTime ?? "";

export function buildImportSecurityReportRows(records: FreightForward[]) {
  return records.map((item, index) => {
    const containers = getContainersFromRecord(item);
    const unloadingDetails = getImportInOutContainerUnloadingDetails(item);
    const unloadingByContainer = new Map(
      unloadingDetails.map((detail) => [detail.containerNumber, detail])
    );
    const unloaded = unloadingDetails.some((detail) => detail.unloaded);

    return {
      "S No": index + 1,
      "In Date": inTime(item).split("T")[0] ?? "",
      Consignee: item.consignmentName ?? "",
      "Container No": containers
        .map((container) => container.containerNumber.trim())
        .join(", "),
      Type: containers
        .map((container) =>
          [container.containerSize, container.containerType]
            .filter(Boolean)
            .join(" ")
        )
        .join(", "),
      Remarks: unloaded
        ? containers
            .map((container) => {
              const detail = unloadingByContainer.get(
                container.containerNumber.trim()
              );
              if (!detail?.unloaded) return "";
              return detail.unloadingPercentage === undefined
                ? "Unloaded"
                : `Unloaded - ${detail.unloadingPercentage}%`;
            })
            .join(", ")
        : "",
      Team:
        item.importInOutUnloadingHappened === "yes"
          ? item.importInOutUnloadingTeam ?? ""
          : "",
    };
  });
}

export function buildImportLabourReportRows(records: FreightForward[]) {
  return records.map((item, index) => {
    const containers = getContainersFromRecord(item);
    const trucks = getImportTruckDetails(item);
    const transportRows = containers.length
      ? containers.map(
          (container, containerIndex) =>
            trucks.find(
              (truck) =>
                truck.containerNumber?.trim() ===
                container.containerNumber.trim()
            ) ??
            trucks[containerIndex] ??
            {}
        )
      : [trucks[0] ?? {}];
    const containerNumbers = containers.length
      ? containers.map((container) => container.containerNumber.trim())
      : transportRows.map((truck) => truck.containerNumber ?? "");
    const unloadingByContainer = new Map(
      getImportInOutContainerUnloadingDetails(item).map((detail) => [
        detail.containerNumber,
        detail,
      ])
    );
    const inDateTime = inTime(item);
    const outDateTime = item.importInOutOutTime ?? "";

    return {
      "S No": index + 1,
      "Vehicle Number": transportRows
        .map((truck) => truck.importVehicleNo ?? "")
        .join(", "),
      "Container Number": containerNumbers.join(", "),
      "Driver Name": transportRows
        .map((truck) => truck.importDriverName ?? "")
        .join(", "),
      "Driver Number": transportRows
        .map((truck) => truck.importDriverPhone ?? "")
        .join(", "),
      "In Date and Time": inDateTime,
      "Out Date and Time": outDateTime,
      Transporter: transportRows
        .map((truck) => truck.importTransporter ?? "")
        .join(", "),
      "Duration (Hours)": getDurationHours(inDateTime, outDateTime),
      Advance: containerNumbers
        .map((containerNumber) =>
          containerNumber
            ? unloadingByContainer.get(containerNumber)?.advanceAmount ?? ""
            : ""
        )
        .join(", "),
    };
  });
}

export function exportImportSecurityReport(
  records: FreightForward[],
  label: "labour" | "security" = "security"
) {
  downloadReport(
    buildImportSecurityReportRows(records),
    label === "labour" ? "Labour" : "Security",
    `import-in-out-${label}`
  );
}

export function exportImportLabourReport(
  records: FreightForward[],
  label: "labour" | "security" = "labour"
) {
  downloadReport(
    buildImportLabourReportRows(records),
    label === "labour" ? "Labour" : "Security",
    `import-in-out-${label}`
  );
}

function getDurationHours(inDateTime: string, outDateTime: string) {
  if (!inDateTime || !outDateTime) return "";
  const start = Date.parse(inDateTime);
  const end = Date.parse(outDateTime);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "";
  return Number(((end - start) / 3_600_000).toFixed(2));
}

function downloadReport(
  rows: ExportRow[],
  sheetName: string,
  filePrefix: string
) {
  if (!rows.length) return;
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const headers = Object.keys(rows[0]);
  worksheet["!cols"] = headers.map((header) => ({
    wch: Math.min(
      40,
      Math.max(
        header.length,
        ...rows.map((row) => String(row[header] ?? "").length)
      ) + 2
    ),
  }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  const date = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `${filePrefix}-${date}.xlsx`);
}
