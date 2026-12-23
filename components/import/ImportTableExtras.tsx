"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Download, GripVertical } from "lucide-react";
import { FreightForward } from "@/types/freightForward";
import { Cfs } from "@/types/cfs";
import { Sez } from "@/types/sez";
import { getCfsList } from "@/lib/cfs/cfs";
import { getSezList } from "@/lib/sez/sez";
import {
  buildImportTableExportRows,
  exportImportTableToExcel,
  ImportTableExportRow,
} from "@/lib/import/exportImportExcel";
import { ImportContainersCell, ImportTableCell } from "@/components/import/ImportJobTableCells";
import ImportDocumentLink from "@/components/import/ImportDocumentLink";
import { normalizeAttachments } from "@/lib/import/attachments";
import { ImportLocationCell } from "@/components/import/ImportLocationCell";
import { formatEzDate, formatHblDisplay } from "@/lib/import/hbl";
import {
  getImportDoEmptyDisplay,
  getImportDoPlaceOfDelivery,
  getImportDoPortDisplay,
  getImportDoStatusLabel,
} from "@/lib/import/linerWorkflow";
import {
  getTTypeBoeDateDisplay,
  getTTypeBoeNoDisplay,
} from "@/lib/import/boeOutWorkflow";
import type { ImportSortDir, ImportSortKey } from "@/lib/import/sortImportRecords";
import {
  IMPORT_DATE_FIELD_OPTIONS,
  type ImportDateField,
} from "@/lib/import/dateFields";
import { getImportJobNo, getLinkedFfJobNo } from "@/lib/import/jobNumber";
import { formatImportAuditDate } from "@/lib/import/auditDisplay";
import { useImportColumnOrder } from "@/components/import/useImportColumnOrder";
import { ImportRemarksCell } from "@/components/import/ImportRemarksCell";
import { Spinner } from "@/components/shared/Loader";

export function ImportDoTableCells({ item }: { item: FreightForward }) {
  return (
    <>
      <td className="px-3 py-2.5">
        <span className="block text-[11px] font-medium text-zinc-800">
          {getImportDoStatusLabel(item)}
        </span>
      </td>
      <td className="px-3 py-2.5">
        <span className="block text-[11px]">{getImportDoPortDisplay(item)}</span>
        {normalizeAttachments(item.importDoPortAttachment).map((doc, index) => (
          <ImportDocumentLink
            key={`port-${doc.url}-${index}`}
            label="Port file"
            doc={doc}
            variant="icon"
          />
        ))}
      </td>
      <td className="px-3 py-2.5">
        <span className="block text-[11px]">{getImportDoEmptyDisplay(item)}</span>
        {normalizeAttachments(item.importDoEmptyAttachment).map((doc, index) => (
          <ImportDocumentLink
            key={`empty-${doc.url}-${index}`}
            label="Empty file"
            doc={doc}
            variant="icon"
          />
        ))}
      </td>
      <ImportTableCell value={getImportDoPlaceOfDelivery(item)} width={140} />
    </>
  );
}

export const IMPORT_DO_TABLE_HEADERS = [
  "DO Status",
  "Port",
  "Empty",
  "Place of delivery",
] as const;

export const IMPORT_CORE_COLUMN_COUNT = 24;
export const IMPORT_TABLE_HEAD_CLASS =
  "sticky top-0 z-[1] whitespace-nowrap bg-zinc-50/95 text-[10px] uppercase tracking-wide text-zinc-500 shadow-[0_1px_0_0_#e4e4e7] backdrop-blur";

type CoreColumn = {
  key: string;
  label: string;
  sortKey?: ImportSortKey;
  cell: (item: FreightForward) => ReactNode;
};

const CORE_COLUMNS: CoreColumn[] = [
  {
    key: "jobNumber",
    label: "Job No",
    sortKey: "jobNumber",
    cell: (item) => (
      <td className="px-3 py-2.5">
        <span className="block truncate font-semibold text-zinc-900" style={{ maxWidth: 105 }}>
          {getImportJobNo(item) || "—"}
        </span>
        {getLinkedFfJobNo(item) ? (
          <span className="mt-0.5 block truncate text-[10px] text-zinc-400">
            FF {getLinkedFfJobNo(item)}
          </span>
        ) : null}
      </td>
    ),
  },
  { key: "ezNo", label: "EZ No", cell: (item) => <ImportTableCell value={item.ezRefNumber} width={105} /> },
  { key: "ezDate", label: "EZ Date", cell: (item) => <ImportTableCell value={formatEzDate(item)} width={90} /> },
  { key: "blType", label: "BL Type", cell: (item) => <ImportTableCell value={item.blType} width={90} /> },
  { key: "tradeTerms", label: "Trade Terms", cell: (item) => <ImportTableCell value={item.tradeTerms} width={110} /> },
  { key: "location", label: "Location", cell: (item) => <ImportLocationCell item={item} /> },
  { key: "vessel", label: "Vessel", cell: (item) => <ImportTableCell value={item.vesselName} /> },
  { key: "eta", label: "ETA", sortKey: "eta", cell: (item) => <ImportTableCell value={item.eta} width={100} /> },
  { key: "consignee", label: "Consignee", cell: (item) => <ImportTableCell value={item.consignmentName} /> },
  { key: "client", label: "Client", cell: (item) => <ImportTableCell value={item.clientName} /> },
  { key: "mbl", label: "MBL", cell: (item) => <ImportTableCell value={item.mbl} width={130} /> },
  { key: "hbl", label: "HBL", cell: (item) => <ImportTableCell value={formatHblDisplay(item)} width={130} /> },
  { key: "containers", label: "Containers", cell: (item) => <ImportContainersCell item={item} /> },
  {
    key: "doStatus",
    label: "DO Status",
    cell: (item) => (
      <td className="px-3 py-2.5">
        <span className="block text-[11px] font-medium text-zinc-800">
          {getImportDoStatusLabel(item)}
        </span>
      </td>
    ),
  },
  {
    key: "port",
    label: "Port",
    cell: (item) => (
      <td className="px-3 py-2.5">
        <span className="block text-[11px]">{getImportDoPortDisplay(item)}</span>
        {normalizeAttachments(item.importDoPortAttachment).map((doc, index) => (
          <ImportDocumentLink key={`port-${doc.url}-${index}`} label="Port file" doc={doc} variant="icon" />
        ))}
      </td>
    ),
  },
  {
    key: "empty",
    label: "Empty",
    cell: (item) => (
      <td className="px-3 py-2.5">
        <span className="block text-[11px]">{getImportDoEmptyDisplay(item)}</span>
        {normalizeAttachments(item.importDoEmptyAttachment).map((doc, index) => (
          <ImportDocumentLink key={`empty-${doc.url}-${index}`} label="Empty file" doc={doc} variant="icon" />
        ))}
      </td>
    ),
  },
  { key: "placeOfDelivery", label: "Place of delivery", cell: (item) => <ImportTableCell value={getImportDoPlaceOfDelivery(item)} width={140} /> },
  { key: "zBeNo", label: "Z type BE No", cell: (item) => <ImportTableCell value={item.inwardBoeNo} width={110} /> },
  { key: "zBeDate", label: "Z type BE Date", cell: (item) => <ImportTableCell value={item.inwardBoeDate} width={100} /> },
  { key: "tBeNo", label: "T type BE No", cell: (item) => <ImportTableCell value={getTTypeBoeNoDisplay(item)} width={110} /> },
  { key: "tBeDate", label: "T type BE Date", cell: (item) => <ImportTableCell value={getTTypeBoeDateDisplay(item)} width={100} /> },
  { key: "goods", label: "Desc of goods", cell: (item) => <ImportTableCell value={item.descriptionOfGoods} width={120} /> },
  { key: "remarks", label: "Remarks", cell: (item) => <ImportRemarksCell item={item} /> },
  {
    key: "createdBy",
    label: "Created By",
    cell: (item) => (
      <td className="px-3 py-2.5">
        <span className="block truncate font-medium text-zinc-800" style={{ maxWidth: 120 }}>
          {item.createdBy || "—"}
        </span>
        <span className="mt-0.5 block truncate text-[10px] text-zinc-400" style={{ maxWidth: 120 }}>
          {item.createdAt ? formatImportAuditDate(item.createdAt) : "—"}
        </span>
      </td>
    ),
  },
];

const CORE_COLUMN_KEYS = CORE_COLUMNS.map((column) => column.key);
const CORE_COLUMN_MAP = new Map(CORE_COLUMNS.map((column) => [column.key, column]));
const DRAG_TYPE = "application/x-import-column";

/** Shared Import columns — drag a header to reorder; order is saved per browser. */
export type ImportExtraColumn = { key: string; label: string };

export function ImportCoreTableHeaders({
  sortKey,
  sortDir,
  onSort,
  extraColumns = [],
  scope,
}: {
  sortKey: ImportSortKey;
  sortDir: ImportSortDir;
  onSort: (key: ImportSortKey) => void;
  /** Page-specific columns (e.g. Current Status, Status) that join the drag order. */
  extraColumns?: ImportExtraColumn[];
  /** Module name — each module saves its own column order. */
  scope?: string;
}) {
  const extraLabels = new Map(extraColumns.map((column) => [column.key, column.label]));
  const { order, moveColumn } = useImportColumnOrder(
    [...CORE_COLUMN_KEYS, ...extraColumns.map((column) => column.key)],
    scope
  );
  const [dragOver, setDragOver] = useState<string | null>(null);

  return (
    <>
      {order.map((key) => {
        const column: Pick<CoreColumn, "label" | "sortKey"> | undefined =
          CORE_COLUMN_MAP.get(key) ??
          (extraLabels.has(key) ? { label: extraLabels.get(key)! } : undefined);
        if (!column) return null;
        const active = column.sortKey && sortKey === column.sortKey;
        const Icon = active ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
        return (
          <th
            key={key}
            draggable
            title="Drag to reorder column"
            onDragStart={(event) => {
              event.dataTransfer.setData(DRAG_TYPE, key);
              event.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              if (dragOver !== key) setDragOver(key);
            }}
            onDragLeave={() => setDragOver((current) => (current === key ? null : current))}
            onDrop={(event) => {
              event.preventDefault();
              setDragOver(null);
              const from = event.dataTransfer.getData(DRAG_TYPE);
              if (from) moveColumn(from, key);
            }}
            onDragEnd={() => setDragOver(null)}
            className={`cursor-grab select-none px-3 py-3 font-semibold active:cursor-grabbing ${
              dragOver === key ? "bg-zinc-200" : ""
            }`}
          >
            <span className="inline-flex items-center gap-1">
              <GripVertical size={11} className="text-zinc-300" />
              {column.sortKey ? (
                <button
                  type="button"
                  onClick={() => onSort(column.sortKey!)}
                  className="inline-flex items-center gap-1 uppercase hover:text-zinc-800"
                >
                  {column.label}
                  <Icon size={12} className={active ? "text-zinc-900" : "text-zinc-400"} />
                </button>
              ) : (
                column.label
              )}
            </span>
          </th>
        );
      })}
    </>
  );
}

export function ImportCoreTableCells({
  item,
  extraCells = {},
  scope,
}: {
  item: FreightForward;
  /** Page-specific cells keyed like the matching extraColumns (same order). */
  extraCells?: Record<string, ReactNode>;
  scope?: string;
}) {
  const { order } = useImportColumnOrder(
    [...CORE_COLUMN_KEYS, ...Object.keys(extraCells)],
    scope
  );
  return (
    <>
      {order.map((key) => {
        const column = CORE_COLUMN_MAP.get(key);
        if (column) return <Fragment key={key}>{column.cell(item)}</Fragment>;
        return key in extraCells ? <Fragment key={key}>{extraCells[key]}</Fragment> : null;
      })}
    </>
  );
}

export function ImportGoodsAndBeHeaders() {
  return (
    <>
      <th className="px-3 py-2.5 font-semibold">Z type BE No</th>
      <th className="px-3 py-2.5 font-semibold">Z type BE Date</th>
      <th className="px-3 py-2.5 font-semibold">T type BE No</th>
      <th className="px-3 py-2.5 font-semibold">T type BE Date</th>
      <th className="px-3 py-2.5 font-semibold">Desc of goods</th>
    </>
  );
}

export function ImportGoodsAndBeCells({ item }: { item: FreightForward }) {
  return (
    <>
      <ImportTableCell value={item.inwardBoeNo} width={110} />
      <ImportTableCell value={item.inwardBoeDate} width={100} />
      <ImportTableCell value={getTTypeBoeNoDisplay(item)} width={110} />
      <ImportTableCell value={getTTypeBoeDateDisplay(item)} width={100} />
      <ImportTableCell value={item.descriptionOfGoods} width={120} />
    </>
  );
}

export function useImportLocationLookups() {
  const [cfsList, setCfsList] = useState<Cfs[]>([]);
  const [sezList, setSezList] = useState<Sez[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([getCfsList(), getSezList()])
      .then(([cfs, sez]) => {
        if (active) {
          setCfsList(cfs);
          setSezList(sez);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return { cfsList, sezList };
}

export function ImportSearchDownloadBar({
  search,
  onSearchChange,
  records,
  filePrefix,
  extraColumns,
  dateFrom = "",
  dateTo = "",
  dateField = "eta",
  onDateFromChange,
  onDateToChange,
  onDateFieldChange,
  beforeFilters,
  extraActions,
  renderDownloadActions,
  onDownload,
  hideDefaultDownload = false,
}: {
  /** Replaces the default table export (e.g. Transport's container-wise report). */
  onDownload?: (records: FreightForward[]) => void;
  /** Extra buttons rendered after "Download report" (e.g. module-specific reports). */
  extraActions?: React.ReactNode;
  /** Render report buttons with access to the existing default table download. */
  renderDownloadActions?: (downloadJob: () => void) => React.ReactNode;
  hideDefaultDownload?: boolean;
  /** Extra controls rendered right after the search box (e.g. zone filter). */
  beforeFilters?: React.ReactNode;
  search: string;
  onSearchChange: (value: string) => void;
  records: FreightForward[];
  filePrefix: string;
  extraColumns?: (item: FreightForward) => ImportTableExportRow;
  dateFrom?: string;
  dateTo?: string;
  dateField?: ImportDateField;
  onDateFromChange?: (value: string) => void;
  onDateToChange?: (value: string) => void;
  onDateFieldChange?: (value: ImportDateField) => void;
}) {
  const { cfsList, sezList } = useImportLocationLookups();
  const [exporting, setExporting] = useState(false);

  const handleDownload = () => {
    if (!records.length) return;
    setExporting(true);
    try {
      if (onDownload) {
        onDownload(records);
      } else {
        exportImportTableToExcel(
          records,
          filePrefix,
          cfsList,
          sezList,
          extraColumns
        );
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="mt-5 flex flex-col gap-2 lg:flex-row lg:items-center">
      <input
        value={search}
        onChange={(event) => onSearchChange(event.target.value)}
        placeholder="Search job no, consignee, inward BOE no, MBL, HBL..."
        className="w-full min-w-0 flex-1 rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
      />
      {beforeFilters}
      <select
        value={dateField}
        onChange={(event) =>
          onDateFieldChange?.(event.target.value as ImportDateField)
        }
        className="w-full truncate rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-zinc-500 lg:w-36 lg:shrink-0"
        title="Date field"
      >
        {IMPORT_DATE_FIELD_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <input
        type="date"
        value={dateFrom}
        onChange={(event) => onDateFromChange?.(event.target.value)}
        className="rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-zinc-500"
        title="From date"
      />
      <input
        type="date"
        value={dateTo}
        onChange={(event) => onDateToChange?.(event.target.value)}
        className="rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-zinc-500"
        title="To date"
      />
      {!hideDefaultDownload ? (
        <button
          type="button"
          disabled={!records.length || exporting}
          onClick={handleDownload}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
        >
          {exporting ? <Spinner size={14} /> : <Download size={14} />}
          {exporting ? "Downloading..." : "Download report"}
        </button>
      ) : null}
      {renderDownloadActions
        ? renderDownloadActions(handleDownload)
        : extraActions}
    </div>
  );
}

export function buildImportExportData(
  records: FreightForward[],
  cfsList: Cfs[],
  sezList: Sez[],
  extraColumns?: (item: FreightForward) => ImportTableExportRow
) {
  return buildImportTableExportRows(records, cfsList, sezList, extraColumns);
}
