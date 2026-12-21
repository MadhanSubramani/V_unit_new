"use client";

import { useState } from "react";
import { useLiveImportRecords } from "@/lib/import/importLiveStore";
import { Plus } from "lucide-react";
import ModuleHeader from "@/components/ModuleHeader";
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
import { ImportPageSizeSelect, useImportPageSize } from "@/components/import/ImportPageSize";


type WorklistCard = "inProgress" | "completed";

/** Same rule as the card counts and the row's Completed / In Process badge. */
function matchesWorklistCard(item: FreightForward, card: WorklistCard) {
  const completed = isImportAccountsCompleted(item);
  return card === "completed" ? completed : !completed;
}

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
  const { scoped, zoneSelect } = useImportZoneFilter(userScoped, () => setPage(0));
  const completedCount = scoped.filter(isImportAccountsCompleted).length;
  const inProgressCount = scoped.length - completedCount;

  const { filtered, totalPages, visibleRows } = useImportTableRows({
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
      setError("Unable to move job to trash.");
    }
  };

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <ModuleHeader
          title="Import — Job List"
          description="All Import jobs (HVS / JMF / NDR zone sequences) and Freight Forward jobs enabled for Import."
        />
        {canAct ? (
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-zinc-900 px-3 py-2 text-xs font-medium text-white"
        >
          <Plus size={14} />
          Add
        </button>
        ) : null}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-2">
        {cards.map((card) => {
          const selected = activeCard === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setPage(0);
                setActiveCard((current) => (current === card.key ? null : card.key));
              }}
              className={`rounded-xl border px-4 py-3 text-left transition ${
                selected
                  ? "border-zinc-400 bg-white shadow-md ring-1 ring-zinc-300"
                  : "border-zinc-200 bg-zinc-50 hover:bg-white hover:shadow-sm"
              }`}
            >
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                {card.label}
              </p>
              <p className="mt-1 text-2xl font-bold text-zinc-900">{card.value}</p>
            </button>
          );
        })}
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
        records={filtered}
        filePrefix="import-job-list"
      />

      {shownError && (
        <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
          {shownError}
        </p>
      )}

      <HorizontalDragScroll className="mt-4 overflow-x-auto rounded-xl border border-zinc-200">
        <table className="min-w-[1100px] w-full text-left text-xs">
          <thead className={IMPORT_TABLE_HEAD_CLASS}>
            <tr>
              <th className="px-3 py-3 font-semibold">Actions</th>
              <ImportCoreTableHeaders
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={handleColumnSort}
                extraColumns={[{ key: "completion", label: "Completion" }, { key: "currentStatus", label: "Current Status" }, { key: "status", label: "Status" }]}
                scope="worklist"
              />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={28} className="px-4 py-10 text-center text-zinc-400">
                  Loading job list...
                </td>
              </tr>
            ) : visibleRows.length === 0 ? (
              <tr>
                <td colSpan={28} className="px-4 py-10 text-center text-zinc-400">
                  No jobs found. Use Add, or enable “Use this job for Import” in
                  Freight Forward.
                </td>
              </tr>
            ) : (
              visibleRows.map((item) => {
                const done = getImportCompletionCount(item);
                const jobCompleted = isImportAccountsCompleted(item);
                return (
                  <tr key={item.id} className="border-t border-zinc-100">
                    <td className="px-3 py-3 text-center">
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
                    </td>
                    <ImportCoreTableCells
                      item={item}
                      scope="worklist"
                      extraCells={{
                        completion: (
                          <td className="px-3 py-3 text-zinc-700">{done} / 3</td>
                        ),
                        currentStatus: (
                          <ImportCurrentStatusCell item={item} module="worklist" />
                        ),
                        status: (
                          <td className="px-3 py-3">
                            <span
                              className={`rounded-full px-2 py-1 text-[10px] font-semibold ${
                                jobCompleted
                                  ? "bg-zinc-900 text-white"
                                  : "bg-zinc-100 text-zinc-600"
                              }`}
                            >
                              {jobCompleted ? "Completed" : "In Process"}
                            </span>
                          </td>
                        ),
                      }}
                    />
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </HorizontalDragScroll>

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2 text-xs">
        <ImportPageSizeSelect
          pageSize={pageSize}
          page={page}
          total={filtered.length}
          onChange={(size) => {
            setPage(0);
            setPageSize(size);
          }}
        />
        <button
          type="button"
          disabled={page === 0}
          onClick={() => setPage((current) => Math.max(0, current - 1))}
          className="rounded-lg border border-zinc-200 px-3 py-1.5 disabled:opacity-40"
        >
          Prev
        </button>
        <span className="text-zinc-500">
          {page + 1} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page + 1 >= totalPages}
          onClick={() =>
            setPage((current) => Math.min(totalPages - 1, current + 1))
          }
          className="rounded-lg border border-zinc-200 px-3 py-1.5 disabled:opacity-40"
        >
          Next
        </button>
      </div>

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
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}
