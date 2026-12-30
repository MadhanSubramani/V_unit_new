import * as XLSX from "xlsx";
import { FreightForward } from "@/types/freightForward";
import { formatVesselVoyage } from "@/lib/freightForward/vessel";
import { Cfs } from "@/types/cfs";
import { Sez } from "@/types/sez";
import { resolveImportLocationCode } from "@/lib/import/location";
import { getImportJobNo, getLinkedFfJobNo } from "@/lib/import/jobNumber";
import { formatImportAuditDate } from "@/lib/import/auditDisplay";
import {
  getImportTruckDetails,
  getImportVehicleChanges,
  isImportTransportCompleted,
} from "@/lib/import/transportWorkflow";
import { getContainerTracking } from "@/lib/import/portTracking";
import { buildImportTableExportRows } from "@/lib/import/exportImportExcel";

const PORT_DIRECTION: Record<string, string> = { port_in: "Port In", port_out: "Port Out" };
const CFS_REACHED: Record<string, string> = { reached: "Reached", not_reached: "Not reached" };
const SCAN_RESULT: Record<string, string> = { clean: "Clean", mismatch: "Mismatch" };

/** One row per container / truck: which transporter, vehicle and driver it was allocated to. */
export function buildTransportReportRows(
  records: FreightForward[],
  cfsList: Cfs[] = [],
  sezList: Sez[] = []
) {
  const rows: Record<string, string | number>[] = [];
  for (const item of records) {
    const trucks = getImportTruckDetails(item);
    const changes = getImportVehicleChanges(item);
    const job = {
      "Job No": getImportJobNo(item),
      "FF Job No": getLinkedFfJobNo(item),
      Consignee: item.consignmentName ?? "",
      Client: item.clientName ?? "",
      Location: resolveImportLocationCode(item, cfsList, sezList),
      Vessel: formatVesselVoyage(item),
      ETA: item.eta ?? "",
      MBL: item.mbl ?? "",
    };
    const tracking = {
      "Transport Status": isImportTransportCompleted(item) ? "Completed" : "In Process",
      "Completed By": item.importTransportCompleteAudit?.updatedBy ?? "",
      "Completed At": item.importTransportCompleteAudit?.updatedAt
        ? formatImportAuditDate(item.importTransportCompleteAudit.updatedAt)
        : "",
    };
    const containers = getContainerTracking(item);
    const list = trucks.length ? trucks : [{}];
    list.forEach((truck, index) => {
      const change =
        changes.find(
          (row) => row.containerNumber && row.containerNumber === truck.containerNumber
        ) ?? changes[index];
      const changed = Boolean(
        change?.newVehicleNo?.trim() || change?.newTransporter?.trim() || change?.newDriverName?.trim()
      );
      rows.push({
        ...job,
        "Truck #": trucks.length ? index + 1 : "",
        "Container No": truck.containerNumber ?? "",
        Route: truck.importRoute ?? "",
        Transporter: truck.importTransporter ?? "",
        "Vehicle No": truck.importVehicleNo ?? "",
        "Driver Name": truck.importDriverName ?? "",
        "Driver Phone": truck.importDriverPhone ?? "",
        "Pickup Date": truck.importPickupDate ?? "",
        Status: truck.importTruckStash ? "Yes" : trucks.length ? "No" : "",
        // No longer entered; kept for older jobs.
        Scanning: truck.importScanningEnabled ? "Yes" : "",
        "Scanning Result": SCAN_RESULT[truck.importScanningResult ?? ""] ?? "",
        "Port Direction": PORT_DIRECTION[containers[index]?.portDirection ?? ""] ?? "",
        "Port Out Date": containers[index]?.portOutAt
          ? formatImportAuditDate(containers[index].portOutAt)
          : "",
        "CFS / FTWZ": CFS_REACHED[containers[index]?.cfsReached ?? ""] ?? "",
        ...tracking,
        "Vehicle Changed": changed ? "Yes" : "No",
        "New Transporter": changed ? change?.newTransporter ?? "" : "",
        "New Vehicle No": changed ? change?.newVehicleNo ?? "" : "",
        "New Driver Name": changed ? change?.newDriverName ?? "" : "",
        "New Driver Phone": changed ? change?.newDriverPhone ?? "" : "",
      });
    });
  }
  return rows;
}

/**
 * Overall Transport report: the same container-wise transport columns as the
 * per-job report, for every job given, plus the general Import job columns
 * (EZ No, HBL, DO, BE, Remarks…) the overall download already had.
 */
export function buildTransportOverallRows(
  records: FreightForward[],
  cfsList: Cfs[] = [],
  sezList: Sez[] = []
) {
  const jobRows = buildImportTableExportRows(records, cfsList, sezList);
  return records.flatMap((item, index) =>
    buildTransportReportRows([item], cfsList, sezList).map((row) => ({
      ...jobRows[index],
      ...row,
    }))
  );
}

export function exportTransportOverallReport(
  records: FreightForward[],
  cfsList: Cfs[] = [],
  sezList: Sez[] = []
) {
  const date = new Date().toISOString().slice(0, 10);
  writeTransportWorkbook(
    buildTransportOverallRows(records, cfsList, sezList),
    `import-transport-report-${date}.xlsx`
  );
}

function writeTransportWorkbook(rows: Record<string, string | number>[], fileName: string) {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const headers = rows.length ? Object.keys(rows[0]) : [];
  worksheet["!cols"] = headers.map((header) => ({
    wch: Math.min(
      40,
      Math.max(header.length, ...rows.map((row) => String(row[header] ?? "").length)) + 2
    ),
  }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Transport");
  XLSX.writeFile(workbook, fileName);
}

export function exportTransportReport(
  records: FreightForward[],
  cfsList: Cfs[] = [],
  sezList: Sez[] = []
) {
  const rows = buildTransportReportRows(records, cfsList, sezList);
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const headers = rows.length ? Object.keys(rows[0]) : [];
  worksheet["!cols"] = headers.map((header) => ({
    wch: Math.min(
      40,
      Math.max(header.length, ...rows.map((row) => String(row[header] ?? "").length)) + 2
    ),
  }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Transport");
  const date = new Date().toISOString().slice(0, 10);
  const jobNo =
    records.length === 1 ? getImportJobNo(records[0]).replace(/[^\w-]+/g, "_") : "";
  XLSX.writeFile(
    workbook,
    jobNo
      ? `transport-report-${jobNo}-${date}.xlsx`
      : `import-transport-report-${date}.xlsx`
  );
}
