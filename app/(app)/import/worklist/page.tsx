"use client";

import { Fragment, useState } from "react";
import { useLiveImportRecords } from "@/lib/import/importLiveStore";
import { Plus } from "lucide-react";
import ModuleHeader from "@/components/ModuleHeader";
import StatCard from "@/components/shared/StatCard";
import ImportJobEditDrawer from "@/components/import/ImportJobEditDrawer";
import ImportLinerDrawer from "@/components/import/ImportLinerDrawer";
import ActionMenu from "@/components/shared/ActionMenu";
import HorizontalDragScroll from "@/components/shared/HorizontalDragScroll";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import {
  softDeleteFreightForward,
} from "@/lib/freightForward/freightForward";
import { isImportAccountsCompleted } from "@/lib/import/accountsWorkflow";
import { getImportCompletionCount } from "@/lib/import/linerWorkflow";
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
  ImportCurrentStatusCell,
  useCfsScopedImportRecords,
  useImportTableRows,
} from "@/components/import/ImportTableState";
import type { ImportDateField } from "@/lib/import/dateFields";
import {
  canActOnImportModule,
  isImportAdmin,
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
import StatusChip from "@/components/shared/StatusChip";
import { TableSkeleton } from "@/components/shared/Loader";


type WorklistCard = "inProgress" | "completed";

/** Same rule as the card counts and the row's Completed / In Process badge. */
function matchesWorklistCard(item: FreightForward, card: WorklistCard) {
  const completed = isImportAccountsCompleted(item);
  return card === "completed" ? completed : !completed;
}

/** Page-specific columns, added to the shared Import columns. */
const TABLE_COLUMNS: ImportExtraColumn[] = [
  { key: "completion", label: "Completion", sortKey: "completion" },
  { key: "currentStatus", label: "Current Status", sortKey: "currentStatus", short: true },
  { key: "status", label: "Status", sortKey: "status" },
];

export default function ImportWorklistPage() {
  const { records, setRecords, loading, loadError } = useLiveImportRecords();
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [dateField, setDateField] = useState<ImportDateField>("eta");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useImportPageSize();
  const [sortKey, setSortKey] = useState<ImportSortKey>("eta");
  const [sortDir, setSortDir] = useState<ImportSortDir>("asc");
  /** Tapping a card filters the list; tapping it again shows all jobs. */
  const [activeCard, setActiveCard] = useState<WorklistCard | null>(null);
  const [error, setError] = useState("");
  const shownError = error || (loadError ? "Unable to load Import job list." : "");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeItem, setActiveItem] = useState<FreightForward | null>(null);
  const [drawerMode, setDrawerMode] = useState<"edit" | "view" | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [user] = useState(() => parseImportSessionUser());
  const canAct = canActOnImportModule(user, "worklist");
  const canDelete = isImportAdmin(user);

  const handleColumnSort = (key: ImportSortKey) => {
    const next = toggleImportSort(sortKey, sortDir, key);
    setSortKey(next.sortKey);
    setSortDir(next.sortDir);
  };


  const userScoped = useCfsScopedImportRecords(records);
  const { scoped, zoneSelect, zoneActive, clearZone } = useImportZoneFilter(userScoped, () => setPage(0));
  const completedCount = scoped.filter(isImportAccountsCompleted).length;
  const inProgressCount = scoped.length - completedCount;

  const { filtered, totalPages, visibleRows, groupRow } = useImportTableRows({
    records: scoped,
    module: "worklist",
    search,
    dateFrom,
    dateTo,
    dateField,
    page,
    pageSize,
    sortKey,
    sortDir,
    activeCard,
    matchesCard: matchesWorklistCard as (item: FreightForward, card: string) => boolean,
  });

  const cards: { key: WorklistCard; label: string; value: number }[] = [
    { key: "inProgress", label: "In Progress", value: inProgressCount },
    { key: "completed", label: "Completed", value: completedCount },
  ];

  const closeDetailDrawer = () => {
    setActiveItem(null);
    setDrawerMode(null);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await softDeleteFreightForward(deleteId, user?.username ?? "Unknown");
      setDeleteId(null);
      // The live listener drops the trashed job from the list.
    } catch {
      setDeleteId(null);
      setError("Unable to move job to trash.");
    }
  };

  return (
    <div>
      <ModuleHeader
      art="ship"
        title="Import — Job List"
        description="All Import jobs (HVS / JMF / NDR zone sequences) and Freight Forward jobs enabled for Import."
        action={
          canAct ? (
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
            >
              <Plus size={15} />
              Add job
            </button>
          ) : null
        }
      />

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-2">
        {cards.map((card) => (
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
        onDateFromChange={(value) => {
          setPage(0);
          setDateFrom(value);
        }}
        onDateToChange={(value) => {
          setPage(0);
          setDateTo(value);
        }}
        dateField={dateField}
        onDateFieldChange={(value) => {
          setPage(0);
          setDateField(value);
        }}
        beforeFilters={zoneSelect}
        zoneActive={zoneActive}
        onClearZone={clearZone}
        tableScope="worklist"
        tableColumns={TABLE_COLUMNS}
        records={filtered}
        filePrefix="import-job-list"
      />

      {shownError && (
        <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
          {shownError}
        </p>
      )}

      <HorizontalDragScroll className="mt-3 rounded-xl border border-zinc-200 bg-white">
        <table className="w-full min-w-[980px] text-left text-xs">
          <thead className={IMPORT_TABLE_HEAD_CLASS}>
            <tr>
              <ImportCoreTableHeaders
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={handleColumnSort}
                extraColumns={TABLE_COLUMNS}
                scope="worklist"
              />
              <ImportActionHeader />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableSkeleton columns={28} label="Loading job list…" />
            ) : visibleRows.length === 0 ? (
              <tr>
                <td colSpan={28} className="px-4 py-10 text-center text-zinc-400">
                  No jobs found. Use Add job, or enable “Use this job for Import” in
                  Freight Forward.
                </td>
              </tr>
            ) : (
              visibleRows.map((item, index) => {
                const done = getImportCompletionCount(item);
                const jobCompleted = isImportAccountsCompleted(item);
                return (
                  <Fragment key={item.id}>
                    {groupRow(index)}
                    <tr className={importRowClass()}>
                      <ImportCoreTableCells
                        item={item}
                        scope="worklist"
                        shortCells={["currentStatus"]}
                        extraCells={{
                          completion: (
                            <td className="px-3 py-2.5 text-zinc-700">{done} / 2</td>
                          ),
                          currentStatus: (
                            <ImportCurrentStatusCell item={item} module="worklist" />
                          ),
                          status: (
                            <td className="px-3 py-2.5">
                              <StatusChip label={jobCompleted ? "Completed" : "In Process"} />
                            </td>
                          ),
                        }}
                      />
                      <ImportActionCell
                        menu={
                          <ActionMenu
                            showDelete={canDelete}
                            showEdit={canAct}
                            onView={() => {
                              setActiveItem(item);
                              setDrawerMode("view");
                            }}
                            onEdit={() => {
                              setActiveItem(item);
                              setDrawerMode("edit");
                            }}
                            onDelete={() => setDeleteId(item.id ?? null)}
                          />
                        }
                      />
                    </tr>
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

      {drawerOpen ? (
        <ImportLinerDrawer
          onClose={() => setDrawerOpen(false)}
          // The live listener adds the new job to the list.
          onSaved={() => undefined}
          username={user?.username ?? "Unknown"}
        />
      ) : null}

      {activeItem && drawerMode ? (
        <ImportJobEditDrawer
          item={activeItem}
          mode={drawerMode}
          onClose={closeDetailDrawer}
          onSaved={(updated) => {
            setRecords((current) =>
              current.map((record) =>
                record.id === updated.id ? updated : record
              )
            );
            closeDetailDrawer();
          }}
          username={user?.username ?? "Unknown"}
        />
      ) : null}

      <ConfirmDialog
        open={!!deleteId}
        title="Move to trash?"
        message="This Import job will move to Import Trash. You can recover it later."
        confirmLabel="Move to trash"
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}
