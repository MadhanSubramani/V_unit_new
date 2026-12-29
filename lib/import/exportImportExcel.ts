import * as XLSX from "xlsx";
import { FreightForward } from "@/types/freightForward";
import { formatEzDate, formatHblDisplay } from "@/lib/import/hbl";
import { formatContainersDisplay } from "@/lib/freightForward/containers";
import { Cfs } from "@/types/cfs";
import { Sez } from "@/types/sez";
import { resolveImportLocationCode } from "@/lib/import/location";
import {
  getImportDoEmptyDisplay,
  getImportDoPortDisplay,
  getImportDoStatusLabel,
} from "@/lib/import/linerWorkflow";
import { getTTypeBoeDateDisplay, getTTypeBoeNoDisplay } from "@/lib/import/boeOutWorkflow";
import { getImportJobNo, getLinkedFfJobNo } from "@/lib/import/jobNumber";
import { formatImportAuditDate } from "@/lib/import/auditDisplay";

export type ImportTableExportRow = Record<string, string>;

export function buildImportTableExportRows(
  records: FreightForward[],
  cfsList: Cfs[] = [],
  sezList: Sez[] = [],
  extraColumns?: (item: FreightForward) => ImportTableExportRow
): ImportTableExportRow[] {
  return records.map((item) => ({
    "Job No": getImportJobNo(item),
    "FF Job No": getLinkedFfJobNo(item),
    "Z EZ No": item.ezRefNumber ?? "",
    "Z EZ Date": formatEzDate(item),
    "T EZ No": item.tEzRefNumber ?? "",
    "T EZ Date": item.tEzDate ?? "",
    "BL Type": item.blType ?? "",
    "Trade Terms": item.tradeTerms ?? "",
    Location: resolveImportLocationCode(item, cfsList, sezList),
    Vessel: item.vesselName ?? "",
    "Voy No": item.voyageNo ?? "",
    ETA: item.eta ?? "",
    Consignee: item.consignmentName ?? "",
    Client: item.clientName ?? "",
    MBL: item.mbl ?? "",
    HBL: formatHblDisplay(item) === "—" ? "" : formatHblDisplay(item),
    Containers: formatContainersDisplay(item),
    "DO Status": getImportDoStatusLabel(item),
    Port: getImportDoPortDisplay(item),
    Empty: getImportDoEmptyDisplay(item),
    "Place of delivery": item.importDoPlaceOfDelivery ?? "",
    "Z type BE No": item.inwardBoeNo ?? "",
    "Z type BE Date": item.inwardBoeDate ?? "",
    "T type BE No": getTTypeBoeNoDisplay(item) === "—" ? "" : getTTypeBoeNoDisplay(item),
    "T type BE Date": getTTypeBoeDateDisplay(item) === "—" ? "" : getTTypeBoeDateDisplay(item),
    "Desc of goods": item.descriptionOfGoods ?? "",
    Remarks: item.importRemarks ?? "",
    "Created By": item.createdBy ?? "",
    "Created At": item.createdAt ? formatImportAuditDate(item.createdAt) : "",
    ...(extraColumns ? extraColumns(item) : {}),
  }));
}

export function exportImportTableToExcel(
  records: FreightForward[],
  filePrefix: string,
  cfsList: Cfs[] = [],
  sezList: Sez[] = [],
  extraColumns?: (item: FreightForward) => ImportTableExportRow
) {
  const rows = buildImportTableExportRows(
    records,
    cfsList,
    sezList,
    extraColumns
  );
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Import");
  const date = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `${filePrefix}-${date}.xlsx`);
}
