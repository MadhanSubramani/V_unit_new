"use client";

import { Fragment, useMemo, useRef, useState } from "react";
import { useLiveImportRecords } from "@/lib/import/importLiveStore";
import { Download } from "lucide-react";
import ModuleHeader from "@/components/ModuleHeader";
import StatCard from "@/components/shared/StatCard";
import HorizontalDragScroll from "@/components/shared/HorizontalDragScroll";
import ImportSideDrawer, { buildImportDrawerNav } from "@/components/import/ImportSideDrawer";
import ImportInOutPanel from "@/components/import/ImportInOutPanel";
import {
  ImportCurrentStatusCell,
  useCfsScopedImportRecords,
  useImportTableRows,
} from "@/components/import/ImportTableState";
import {
  ImportActionCell,
  ImportActionHeader,
  importRowClass,
  type ImportExtraColumn,
  ImportCoreTableCells,
  ImportCoreTableHeaders,
  ImportSearchDownloadBar,
  IMPORT_TABLE_HEAD_CLASS,
} from "@/components/import/ImportTableExtras";
import {
  computeImportInOutCounts,
  getImportInOutRecords,
  ImportInOutCard,
  matchesImportInOutCard,
} from "@/lib/import/inOutWorkflow";
import type { ImportDateField } from "@/lib/import/dateFields";
import {
  canActOnImportModule,
  canExpandImportRow,
  parseImportSessionUser,
} from "@/lib/import/permissions";
import {
  ImportSortDir,
  ImportSortKey,
  toggleImportSort,
} from "@/lib/import/sortImportRecords";
import { FreightForward } from "@/types/freightForward";
import { useImportZoneFilter } from "@/components/import/ImportZoneFilter";
import { useImportPageSize } from "@/components/import/ImportPageSize";
import TablePager from "@/components/shared/TablePager";
import { isImportBoeOutDispatched } from "@/lib/import/boeOutWorkflow";
import {
  exportImportLabourReport,
  exportImportSecurityReport,
} from "@/lib/import/exportInOutReports";
import { TableSkeleton } from "@/components/shared/Loader";


/** Page-specific columns, added to the shared Import columns. */
const TABLE_COLUMNS: ImportExtraColumn[] = [
  { key: "eway", label: "E way", sortKey: "eway", short: true },
  { key: "currentStatus", label: "Current Status", sortKey: "currentStatus", short: true },
];

export default function ImportInOutPage() {
  const { records, setRecords, loading, loadError } = useLiveImportRecords(getImportInOutRecords);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [activeCard, setActiveCard] = useState<ImportInOutCard | null>("pending");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [dateField, setDateField] = useState<ImportDateField>("eta");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useImportPageSize();
  const [sortKey, setSortKey] = useState<ImportSortKey>("eta");
  const [sortDir, setSortDir] = useState<ImportSortDir>("asc");
  const [error, setError] = useState("");
  const shownError = error || (loadError ? "Unable to load In & Out jobs." : "");
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [user] = useState(() => parseImportSessionUser());
  const canExpand = canExpandImportRow(user, "inout");
  const canAct = canActOnImportModule(user, "inout");


  const userScoped = useCfsScopedImportRecords(records);
  const { scoped, zoneSelect, zoneActive, clearZone } = useImportZoneFilter(userScoped, () => setPage(0));
  const counts = useMemo(() => computeImportInOutCounts(scoped), [scoped]);
  const { filtered, totalPages, visibleRows, groupRow } = useImportTableRows({
    records: scoped,
    module: "inout",
    search,
    dateFrom,
    dateTo,
    dateField,
    page,
    pageSize,
    sortKey,
    sortDir,
    activeCard,
    matchesCard: matchesImportInOutCard as (item: FreightForward, card: string) => boolean,
  });

  const applyUpdated = (updated: FreightForward) => {
    setRecords((current) =>
      current.map((row) => (row.id === updated.id ? updated : row))
    );
  };

  return (
    <div>
      <ModuleHeader
        art="house"
        title="Import — In & Out"
        description="E waybill, delivery challan, vehicle change, and dispatch after duty is final."
      />
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(
          [
            { key: "pending", label: "E way pending", value: counts.pending },
            { key: "ewayDone", label: "E way done", value: counts.ewayDone },
            {
              key: "loadingUnloading",
              label: "Loading / unloading",
              value: counts.loadingUnloading,
            },
            { key: "dispatched", label: "Dispatched", value: counts.dispatched },
          ] as { key: ImportInOutCard; label: string; value: number }[]
        ).map((card) => (
          <StatCard
            key={card.key}
            label={card.label}
            value={card.value}
            loading={loading}
            selected={activeCard === card.key}
            onClick={() => {
              setPage(0);
              setActiveCard((current) => (current === card.key ? null : card.key));
            }}
          />
        ))}
      </div>
      <ImportSearchDownloadBar
        search={search}
        onSearchChange={(value) => {
          setPage(0);
          setSearch(value);
        }}
        dateFrom={dateFrom}
        dateTo={dateTo}
        dateField={dateField}
        onDateFromChange={(value) => {
          setPage(0);
          setDateFrom(value);
        }}
        onDateToChange={(value) => {
          setPage(0);
          setDateTo(value);
        }}
        onDateFieldChange={setDateField}
        beforeFilters={zoneSelect}
        zoneActive={zoneActive}
        onClearZone={clearZone}
        tableScope="inout"
        tableColumns={TABLE_COLUMNS}
        records={filtered}
        filePrefix="import-in-out"
        hideDefaultDownload
        renderDownloadActions={(downloadJob) => (
          <div
            role="group"
            aria-label="Download report"
            className="inline-flex shrink-0 items-center rounded-full border border-zinc-200 bg-zinc-50 p-1"
          >
            <button
              type="button"
              disabled={!filtered.length}
              onClick={() => exportImportSecurityReport(filtered, "labour")}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-white disabled:opacity-40"
            >
              <Download size={13} />
              Labour
            </button>
            <button
              type="button"
              disabled={!filtered.length}
              onClick={() => exportImportLabourReport(filtered, "security")}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-white disabled:opacity-40"
            >
              <Download size={13} />
              Security
            </button>
            <button
              type="button"
              disabled={!filtered.length}
              onClick={downloadJob}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-white disabled:opacity-40"
            >
              <Download size={13} />
              Job
            </button>
          </div>
        )}
      />
      {shownError && (
        <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
          {shownError}
        </p>
      )}
      <HorizontalDragScroll
        scrollRef={tableScrollRef}
        className="mt-3 rounded-xl border border-zinc-200 bg-white"
      >
        <table className="w-full min-w-[980px] text-left text-xs">
          <thead className={IMPORT_TABLE_HEAD_CLASS}>
            <tr>
              <ImportCoreTableHeaders
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={(key) => {
                  const next = toggleImportSort(sortKey, sortDir, key);
                  setSortKey(next.sortKey);
                  setSortDir(next.sortDir);
                }}
                extraColumns={TABLE_COLUMNS}
                scope="inout"
              />
              <ImportActionHeader />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableSkeleton columns={27} label="Loading In & Out…" />
            ) : visibleRows.length === 0 ? (
              <tr>
                <td colSpan={27} className="px-4 py-10 text-center text-zinc-400">No T type jobs yet.</td>
              </tr>
            ) : (
              visibleRows.map((item, index) => {
                const expanded = expandedId === item.id;
                const busy = updatingId === item.id;
                return (
                  <Fragment key={item.id}>
                    {groupRow(index)}
                    <tr
                      onClick={
                        canExpand
                          ? () => setExpandedId(expanded ? null : item.id ?? null)
                          : undefined
                      }
                      className={importRowClass({ clickable: canExpand, expanded })}
                    >
                      <ImportCoreTableCells
                        item={item}
                        scope="inout"
                        shortCells={["eway", "currentStatus"]}
                      extraCells={{
                          eway: (
                            <td className="px-3 py-2.5 uppercase">{item.importEwayBill || "—"}</td>
                          ),
                          currentStatus: (
                            <ImportCurrentStatusCell item={item} module="inout" />
                          ),
                        }}
                      />
                      <ImportActionCell
                        busy={busy}
                        primary={canAct && !isImportBoeOutDispatched(item)}
                        label={
                          canExpand
                            ? canAct && !isImportBoeOutDispatched(item)
                              ? "Update"
                              : "View"
                            : undefined
                        }
                      />
                    </tr>
                    {canExpand && expanded && (
                      <ImportSideDrawer
                        busy={busy}
                        section="In & Out"
                        item={item}
                        nav={buildImportDrawerNav(visibleRows, item.id, setExpandedId)}
                        onClose={() => setExpandedId(null)}
                      >
                            <ImportInOutPanel
                              item={item}
                              busy={busy}
                              canAct={canAct}
                              username={user?.username ?? "Unknown"}
                              onBusy={setUpdatingId}
                              onError={setError}
                              onUpdated={applyUpdated}
                              showDispatch
                            />
                      </ImportSideDrawer>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </HorizontalDragScroll>
      <TablePager
        page={page}
        pageSize={pageSize}
        total={filtered.length}
        totalPages={totalPages}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPage(0);
          setPageSize(size);
        }}
      />
    </div>
  );
}
