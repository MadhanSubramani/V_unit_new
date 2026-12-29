"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  GripVertical,
  Search,
  X,
} from "lucide-react";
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
import { formatVesselVoyage } from "@/lib/freightForward/vessel";
import { formatHblDisplay } from "@/lib/import/hbl";
import { ImportEzCell } from "@/components/import/ImportEzCell";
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
import { useImportTableView } from "@/components/import/useImportTableView";
import { SHORT_COLUMNS } from "@/components/import/ImportShortColumns";
import ViewSwitch from "@/components/shared/ViewSwitch";
import ColumnsMenu, {
  TOOLBAR_BUTTON_CLASS,
  TOOLBAR_FIELD_CLASS as fieldClass,
} from "@/components/shared/ColumnsMenu";
import { BusyLabel, Spinner } from "@/components/shared/Loader";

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
  "sticky top-0 z-[2] whitespace-nowrap bg-zinc-50 text-[12px] text-zinc-500 shadow-[0_1px_0_0_var(--border)]";

/** Row look shared by every Import table. */
export function importRowClass({
  clickable = false,
  expanded = false,
}: {
  clickable?: boolean;
  expanded?: boolean;
} = {}) {
  return `border-t border-zinc-100 align-top text-zinc-700 transition-colors ${
    expanded
      ? "bg-primary-light shadow-[inset_3px_0_0_0_var(--primary)]"
      : `bg-white ${clickable ? "hover:bg-zinc-50" : ""}`
  } ${clickable ? "cursor-pointer" : ""}`;
}

/** Header of the action column, which stays visible while scrolling sideways. */
export function ImportActionHeader() {
  return (
    <th className="sticky right-0 z-[1] bg-zinc-50 px-3 py-3 text-right font-semibold">
      Action
    </th>
  );
}

/**
 * Last cell of a row. The button needs no handler: the click bubbles to the
 * row, which opens the side panel. `menu` holds the View / Edit / Delete menu.
 */
export function ImportActionCell({
  label,
  primary = false,
  busy = false,
  menu,
}: {
  label?: string;
  /** Filled button for work that is waiting on this page. */
  primary?: boolean;
  busy?: boolean;
  menu?: ReactNode;
}) {
  return (
    <td className="sticky right-0 bg-inherit px-3 py-2 align-middle">
      <span className="flex items-center justify-end gap-1.5">
        {busy ? (
          <span className="text-[12px] font-medium text-primary">
            <BusyLabel>Updating…</BusyLabel>
          </span>
        ) : label ? (
          <button
            type="button"
            className={`whitespace-nowrap rounded-[10px] border px-3 py-1.5 text-[12px] font-semibold transition ${
              primary
                ? "border-primary bg-primary text-white hover:bg-primary-hover"
                : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"
            }`}
          >
            {label}
          </button>
        ) : null}
        {menu ? <span onClick={(event) => event.stopPropagation()}>{menu}</span> : null}
      </span>
    </td>
  );
}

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
        <span className="block truncate font-bold text-primary" style={{ maxWidth: 105 }}>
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
  { key: "ezNo", label: "Z EZ No", sortKey: "ezNo", cell: (item) => <ImportEzCell item={item} type="z" /> },
  { key: "tEzNo", label: "T EZ No", sortKey: "tEzNo", cell: (item) => <ImportEzCell item={item} type="t" /> },
  { key: "blType", label: "BL Type", sortKey: "blType", cell: (item) => <ImportTableCell value={item.blType} width={90} /> },
  { key: "tradeTerms", label: "Trade Terms", sortKey: "tradeTerms", cell: (item) => <ImportTableCell value={item.tradeTerms} width={110} /> },
  { key: "location", label: "Location", sortKey: "location", cell: (item) => <ImportLocationCell item={item} /> },
  { key: "vessel", label: "Vessel / Voy No", sortKey: "vessel", cell: (item) => <ImportTableCell value={formatVesselVoyage(item)} /> },
  { key: "eta", label: "ETA", sortKey: "eta", cell: (item) => <ImportTableCell value={item.eta} width={100} /> },
  { key: "consignee", label: "Consignee", sortKey: "consignee", cell: (item) => <ImportTableCell value={item.consignmentName} /> },
  { key: "client", label: "Client", sortKey: "client", cell: (item) => <ImportTableCell value={item.clientName} /> },
  { key: "mbl", label: "MBL", sortKey: "mbl", cell: (item) => <ImportTableCell value={item.mbl} width={130} /> },
  { key: "hbl", label: "HBL", sortKey: "hbl", cell: (item) => <ImportTableCell value={formatHblDisplay(item)} width={130} /> },
  { key: "containers", label: "Containers", sortKey: "containers", cell: (item) => <ImportContainersCell item={item} /> },
  {
    key: "doStatus",
    label: "DO Status",
    sortKey: "doStatus",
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
    sortKey: "port",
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
    sortKey: "empty",
    cell: (item) => (
      <td className="px-3 py-2.5">
        <span className="block text-[11px]">{getImportDoEmptyDisplay(item)}</span>
        {normalizeAttachments(item.importDoEmptyAttachment).map((doc, index) => (
          <ImportDocumentLink key={`empty-${doc.url}-${index}`} label="Empty file" doc={doc} variant="icon" />
        ))}
      </td>
    ),
  },
  { key: "placeOfDelivery", label: "Place of delivery", sortKey: "placeOfDelivery", cell: (item) => <ImportTableCell value={getImportDoPlaceOfDelivery(item)} width={140} /> },
  { key: "zBeNo", label: "Z type BE No", sortKey: "zBeNo", cell: (item) => <ImportTableCell value={item.inwardBoeNo} width={110} /> },
  { key: "zBeDate", label: "Z type BE Date", sortKey: "zBeDate", cell: (item) => <ImportTableCell value={item.inwardBoeDate} width={100} /> },
  { key: "tBeNo", label: "T type BE No", sortKey: "tBeNo", cell: (item) => <ImportTableCell value={getTTypeBoeNoDisplay(item)} width={110} /> },
  { key: "tBeDate", label: "T type BE Date", sortKey: "tBeDate", cell: (item) => <ImportTableCell value={getTTypeBoeDateDisplay(item)} width={100} /> },
  { key: "goods", label: "Desc of goods", sortKey: "goods", cell: (item) => <ImportTableCell value={item.descriptionOfGoods} width={120} /> },
  { key: "remarks", label: "Remarks", sortKey: "remarks", cell: (item) => <ImportRemarksCell item={item} /> },
  {
    key: "createdBy",
    label: "Created By",
    sortKey: "createdBy",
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
export type ImportExtraColumn = {
  key: string;
  label: string;
  sortKey?: ImportSortKey;
  /** Also shown in the short view. */
  short?: boolean;
};

function ariaSort(
  key: ImportSortKey | undefined,
  activeKey: ImportSortKey,
  dir: ImportSortDir
) {
  if (!key || key !== activeKey) return undefined;
  return dir === "asc" ? "ascending" : "descending";
}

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
  const extras = new Map(extraColumns.map((column) => [column.key, column]));
  const { view, hidden } = useImportTableView(scope);
  const { order, moveColumn } = useImportColumnOrder(
    [...CORE_COLUMN_KEYS, ...extraColumns.map((column) => column.key)],
    scope
  );
  const [dragOver, setDragOver] = useState<string | null>(null);

  const heading = (column: Pick<CoreColumn, "label" | "sortKey">) => {
    if (!column.sortKey) return column.label;
    const active = sortKey === column.sortKey;
    const Icon = active ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
      <button
        type="button"
        onClick={() => onSort(column.sortKey!)}
        title={`Sort by ${column.label}`}
        className={`inline-flex items-center gap-1 hover:text-zinc-900 ${active ? "text-primary" : ""}`}
      >
        {column.label}
        <Icon size={12} className={active ? "text-primary" : "text-zinc-300"} />
      </button>
    );
  };

  if (view === "short") {
    return (
      <>
        {[...SHORT_COLUMNS, ...extraColumns.filter((column) => column.short)].map((column) => (
          <th
            key={column.key}
            aria-sort={ariaSort(column.sortKey, sortKey, sortDir)}
            className="px-3 py-3 font-semibold"
          >
            {heading(column)}
          </th>
        ))}
      </>
    );
  }

  return (
    <>
      {order.map((key) => {
        const column = CORE_COLUMN_MAP.get(key) ?? extras.get(key);
        if (!column || hidden.includes(key)) return null;
        return (
          <th
            key={key}
            draggable
            title="Drag to move this column"
            aria-sort={ariaSort(column.sortKey, sortKey, sortDir)}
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
              dragOver === key ? "bg-primary-light" : ""
            }`}
          >
            <span className="inline-flex items-center gap-1">
              <GripVertical size={11} className="text-zinc-300" />
              {heading(column)}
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
  shortCells = [],
  scope,
}: {
  item: FreightForward;
  /** Page-specific cells keyed like the matching extraColumns (same order). */
  extraCells?: Record<string, ReactNode>;
  /** Keys of the extraCells that the short view shows too. */
  shortCells?: string[];
  scope?: string;
}) {
  const { view, hidden } = useImportTableView(scope);
  const { order } = useImportColumnOrder(
    [...CORE_COLUMN_KEYS, ...Object.keys(extraCells)],
    scope
  );
  if (view === "short") {
    return (
      <>
        {SHORT_COLUMNS.map((column) => (
          <Fragment key={column.key}>{column.cell(item)}</Fragment>
        ))}
        {shortCells.map((key) => (
          <Fragment key={key}>{extraCells[key]}</Fragment>
        ))}
      </>
    );
  }
  return (
    <>
      {order.map((key) => {
        if (hidden.includes(key)) return null;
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

/** Short / all columns switch plus the list of columns to show. */
function ImportColumnControls({
  scope,
  extraColumns,
}: {
  scope: string;
  extraColumns: ImportExtraColumn[];
}) {
  const extras = new Map(extraColumns.map((column) => [column.key, column.label]));
  const { view, setView, hidden, toggleColumn, showAllColumns } = useImportTableView(scope);
  const { order, resetColumns } = useImportColumnOrder(
    [...CORE_COLUMN_KEYS, ...extraColumns.map((column) => column.key)],
    scope
  );
  return (
    <>
      <ViewSwitch
        label="Table view"
        value={view}
        onChange={setView}
        options={[
          { value: "short", label: "Short view" },
          { value: "all", label: "All columns" },
        ]}
      />
      {view === "all" ? (
        <ColumnsMenu
          columns={order.flatMap((key) => {
            const label = CORE_COLUMN_MAP.get(key)?.label ?? extras.get(key);
            return label ? [{ key, label }] : [];
          })}
          hidden={hidden}
          onToggle={toggleColumn}
          onReset={() => {
            showAllColumns();
            resetColumns();
          }}
          hint="Tick the columns to show. Drag a column heading in the table to move it."
          resetLabel="Show all and reset order"
        />
      ) : null}
    </>
  );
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
  tableScope,
  tableColumns = [],
  zoneActive = false,
  onClearZone,
}: {
  /** Shows the short / all columns switch for this table. */
  tableScope?: string;
  tableColumns?: ImportExtraColumn[];
  /** The zone filter in `beforeFilters` is set; Clear filters resets it too. */
  zoneActive?: boolean;
  onClearZone?: () => void;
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

  const filtered = !!search || !!dateFrom || !!dateTo || zoneActive;
  const clearFilters = () => {
    if (search) onSearchChange("");
    if (dateFrom) onDateFromChange?.("");
    if (dateTo) onDateToChange?.("");
    if (zoneActive) onClearZone?.();
  };

  return (
    <div className="mt-5 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full min-w-0 flex-1 basis-64">
          <Search
            size={15}
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
          />
          <input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search job no, consignee, inward BOE no, MBL, HBL..."
            aria-label="Search jobs"
            className={`${fieldClass} w-full pl-9`}
          />
        </div>
        {beforeFilters}
        <select
          value={dateField}
          onChange={(event) =>
            onDateFieldChange?.(event.target.value as ImportDateField)
          }
          className={`${fieldClass} w-36 truncate`}
          title="Date to filter by"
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
          className={fieldClass}
          title="From date"
          aria-label="From date"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(event) => onDateToChange?.(event.target.value)}
          className={fieldClass}
          title="To date"
          aria-label="To date"
        />
        {filtered ? (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex h-10 items-center gap-1 rounded-[10px] px-2.5 text-xs font-semibold text-primary hover:bg-primary-light"
          >
            <X size={14} />
            Clear filters
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {tableScope ? (
          <ImportColumnControls scope={tableScope} extraColumns={tableColumns} />
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!hideDefaultDownload ? (
            <button
              type="button"
              disabled={!records.length || exporting}
              onClick={handleDownload}
              className={TOOLBAR_BUTTON_CLASS}
            >
              {exporting ? <Spinner size={14} /> : <Download size={14} />}
              {exporting ? "Downloading..." : "Download report"}
            </button>
          ) : null}
          {renderDownloadActions
            ? renderDownloadActions(handleDownload)
            : extraActions}
        </div>
      </div>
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
