"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveImportRecords } from "@/lib/import/importLiveStore";
import {
  Check,
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  LockKeyhole,
} from "lucide-react";
import ModuleHeader from "@/components/ModuleHeader";
import { countCardClass, countCardDotClass } from "@/components/shared/countCard";
import HorizontalDragScroll from "@/components/shared/HorizontalDragScroll";
import ImportSideDrawer, { buildImportDrawerNav, type ImportDrawerNav } from "@/components/import/ImportSideDrawer";
import ImportAuditLine from "@/components/import/ImportAuditLine";
import ImportDoStatusPanel from "@/components/import/ImportDoStatusPanel";
import ImportJobDocumentsPanel from "@/components/import/ImportJobDocumentsPanel";
import ImportSectionProgress from "@/components/import/ImportSectionProgress";
import ImportJobSummary from "@/components/import/ImportJobSummary";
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
import ImportSectionRemarks from "@/components/import/ImportSectionRemarks";
import { formatImportAuditDate } from "@/lib/import/auditDisplay";
import {
  completeImportBoeIn,
  addImportSectionRemark,
  revertImportBoeInAdmin,
  saveImportBoeInInward,
  updateImportBoeChecklist,
  updateImportBoeFiling,
} from "@/lib/freightForward/freightForward";
import ImportNamedFileField from "@/components/import/ImportNamedFileField";
import { hasNamedAttachment } from "@/lib/import/attachments";
import { boeCardTitle, getBoeCardDocs } from "@/lib/import/boeCards";
import {
  BOE_CHECKLIST_ITEMS,
  computeImportBoeInCounts,
  getBoeFilingStatus,
  getImportBoeInRecords,
  ImportBoeInCard,
  isBoeChecklistAllItemsDone,
  isBoeChecklistComplete,
  isBoeIgmInwardDone,
  isImportBoeInCompleted,
  getImportInwardBoeCards,
  matchesImportBoeInCard,
  hasImportPreAllot,
} from "@/lib/import/boeInWorkflow";
import { getImportModuleProgressSteps } from "@/lib/import/sectionProgress";
import { getInwardBoeNoDisplay } from "@/lib/import/linerWorkflow";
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
import {
  FreightForward,
  ImportBoeChecklist,
  ImportBoeClearanceStatus,
  ImportBoeFilingStatus,
  ImportInwardBoeEntry,
  INWARD_BOE_NO_REGEX,
} from "@/types/freightForward";
import { getImportJobNo } from "@/lib/import/jobNumber";
import { useImportZoneFilter } from "@/components/import/ImportZoneFilter";
import { ImportPageSizeSelect, useImportPageSize } from "@/components/import/ImportPageSize";
import { CountSkeleton, TableSkeleton } from "@/components/shared/Loader";


export default function ImportBoeInPage() {
  const { records, setRecords, loading, loadError } = useLiveImportRecords(getImportBoeInRecords);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [activeCard, setActiveCard] = useState<ImportBoeInCard | null>(
    "pendingChecklist"
  );
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [dateField, setDateField] = useState<ImportDateField>("eta");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useImportPageSize();
  const [sortKey, setSortKey] = useState<ImportSortKey>("eta");
  const [sortDir, setSortDir] = useState<ImportSortDir>("asc");
  const [error, setError] = useState("");
  const shownError = error || (loadError ? "Unable to load BOE In jobs." : "");
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [user] = useState(() => parseImportSessionUser());
  const canExpand = canExpandImportRow(user, "ztype");
  const canAct = canActOnImportModule(user, "ztype");

  const handleColumnSort = (key: ImportSortKey) => {
    const next = toggleImportSort(sortKey, sortDir, key);
    setSortKey(next.sortKey);
    setSortDir(next.sortDir);
  };


  const userScoped = useCfsScopedImportRecords(records);
  const { scoped, zoneSelect } = useImportZoneFilter(userScoped, () => setPage(0));
  const counts = useMemo(() => computeImportBoeInCounts(scoped), [scoped]);
  const cards: {
    key: ImportBoeInCard;
    label: string;
    value: string | number;
  }[] = [
    { key: "inProcess", label: "Joblist", value: counts.inProcess },
    {
      key: "pendingChecklist",
      label: "Pending Checklist",
      value: counts.pendingChecklist,
    },
    {
      key: "inwardPending",
      label: "IGM Inward Pending",
      value: counts.inwardPending,
    },
    { key: "unfiledBoe", label: "Unfiled BOE", value: counts.unfiledBoe },
    { key: "filedBoe", label: "Filed BOE", value: counts.filedBoe },
    {
      key: "completed",
      label: "Completed",
      value: counts.completed,
    },
  ];

  const { filtered, totalPages, visibleRows } = useImportTableRows({
    records: scoped,
    module: "ztype",
    search,
    dateFrom,
    dateTo,
    dateField,
    page,
    pageSize,
    sortKey,
    sortDir,
    activeCard,
    matchesCard: matchesImportBoeInCard as (
      item: FreightForward,
      card: string
    ) => boolean,
  });

  const applyUpdated = (updated: FreightForward) => {
    setRecords((current) =>
      current.map((record) => (record.id === updated.id ? updated : record))
    );
  };

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <ModuleHeader
        title="Import — Z type BE"
        description="Import jobs run in parallel with Liner. Complete checklist and IGM inward, file BOE, then capture inward details."
      />

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {cards.map((card) => {
          const selected = activeCard === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setPage(0);
                setActiveCard((current) =>
                  current === card.key ? null : card.key
                );
              }}
              className={countCardClass(selected)}
            >
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                <span className={countCardDotClass(card.label)} />
                {card.label}
              </p>
              <p className="mt-1 text-2xl font-bold text-zinc-900">
                {loading ? <CountSkeleton /> : card.value}
              </p>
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
        filePrefix="import-z-type-be"
      />

      {shownError && (
        <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
          {shownError}
        </p>
      )}

      <HorizontalDragScroll
        scrollRef={tableScrollRef}
        className="mt-4 overflow-x-auto rounded-xl border border-zinc-200"
      >
        <table className="min-w-[1280px] w-full text-left text-xs">
          <thead className={IMPORT_TABLE_HEAD_CLASS}>
            <tr>
              <th className="w-9 px-2 py-2.5" />
              <ImportCoreTableHeaders
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={handleColumnSort}
                extraColumns={[{ key: "currentStatus", label: "Current Status" }, { key: "status", label: "Status" }]}
                scope="ztype"
              />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableSkeleton columns={27} label="Loading BOE In jobs…" />
            ) : visibleRows.length === 0 ? (
              <tr>
                <td colSpan={27} className="px-4 py-10 text-center text-zinc-400">
                  No import jobs found.
                </td>
              </tr>
            ) : (
              visibleRows.map((item) => (
                <BoeRow
                  key={item.id}
                  item={item}
                  expanded={expandedId === item.id}
                  busy={updatingId === item.id}
                  username={user?.username ?? "Unknown"}
                  isAdmin={user?.role === "admin"}
                  canExpand={canExpand}
                  canAct={canAct}
                  nav={buildImportDrawerNav(visibleRows, item.id, setExpandedId)}
                  onToggle={() =>
                    setExpandedId((current) =>
                      current === item.id ? null : item.id ?? null
                    )
                  }
                  onBusy={(id) => setUpdatingId(id)}
                  onError={setError}
                  onUpdated={applyUpdated}
                />
              ))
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
    </div>
  );
}

function BoeRow({
  item,
  expanded,
  busy,
  username,
  isAdmin,
  canExpand,
  canAct,
  nav,
  onToggle,
  onBusy,
  onError,
  onUpdated,
}: {
  item: FreightForward;
  expanded: boolean;
  busy: boolean;
  username: string;
  isAdmin: boolean;
  canExpand: boolean;
  canAct: boolean;
  nav: ImportDrawerNav;
  onToggle: () => void;
  onBusy: (id: string | null) => void;
  onError: (message: string) => void;
  onUpdated: (item: FreightForward) => void;
}) {
  const completed = isImportBoeInCompleted(item);
  const checklistDone = isBoeChecklistComplete(item);
  const igmInwardDone = isBoeIgmInwardDone(item);
  const filed = getBoeFilingStatus(item) === "filed";

  return (
    <>
      <tr
        onClick={canExpand ? onToggle : undefined}
        className={`border-t border-zinc-100 transition-colors ${
          canExpand ? "cursor-pointer hover:bg-zinc-50" : ""
        } ${expanded ? "bg-zinc-50 shadow-[inset_3px_0_0_0_#18181b]" : ""}`}
      >
        <td className="px-2 py-2.5 text-zinc-400">
          {canExpand ? (
            expanded ? (
              <ChevronDown size={15} />
            ) : (
              <ChevronRight size={15} />
            )
          ) : null}
        </td>
        <ImportCoreTableCells
          item={item}
          scope="ztype"
          extraCells={{
            currentStatus: (
              <ImportCurrentStatusCell item={item} module="ztype" />
            ),
            status: (
              <td className="px-3 py-2.5">
                {busy ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-2 py-1 text-[10px] font-semibold text-zinc-600">
                    <LoaderCircle size={12} className="animate-spin" />
                    Updating...
                  </span>
                ) : (
                  <span
                    className={`rounded-full px-2 py-1 text-[10px] font-semibold ${
                      completed
                        ? "bg-zinc-900 text-white"
                        : "bg-zinc-100 text-zinc-600"
                    }`}
                  >
                    {completed ? "Completed" : "In Process"}
                  </span>
                )}
              </td>
            ),
          }}
        />
      </tr>
      {canExpand && expanded && (
        <ImportSideDrawer
          busy={busy}
          section="Z type BE"
          item={item}
          nav={nav}
          onClose={onToggle}
        >
              <BoeExpansion
                item={item}
                busy={busy}
                username={username}
                isAdmin={isAdmin}
                canAct={canAct}
                checklistDone={checklistDone}
                igmInwardDone={igmInwardDone}
                filed={filed}
                completed={completed}
                onBusy={onBusy}
                onError={onError}
                onUpdated={onUpdated}
              />
        </ImportSideDrawer>
      )}
    </>
  );
}

function BoeExpansion({
  item,
  busy,
  username,
  isAdmin,
  canAct,
  checklistDone,
  igmInwardDone,
  filed,
  completed,
  onBusy,
  onError,
  onUpdated,
}: {
  item: FreightForward;
  busy: boolean;
  username: string;
  isAdmin: boolean;
  canAct: boolean;
  checklistDone: boolean;
  igmInwardDone: boolean;
  filed: boolean;
  completed: boolean;
  onBusy: (id: string | null) => void;
  onError: (message: string) => void;
  onUpdated: (item: FreightForward) => void;
}) {
  const [adminEdit, setAdminEdit] = useState(false);
  const locked = completed && !(isAdmin && adminEdit);
  const readOnly = locked || !canAct;
  const checklistAttached = hasNamedAttachment(item.importBoeChecklistAttachment);
  const allItemsDone = isBoeChecklistAllItemsDone(item);
  const readyToFile = allItemsDone && igmInwardDone && checklistAttached;
  const cards = getImportInwardBoeCards(item);

  const run = async (task: () => Promise<FreightForward>) => {
    if (!item.id) return;
    onBusy(item.id);
    onError("");
    try {
      onUpdated(await task());
    } catch (updateError) {
      onError(
        updateError instanceof Error
          ? updateError.message
          : "Unable to update BOE In."
      );
    } finally {
      onBusy(null);
    }
  };

  const toggleCheck = (key: keyof ImportBoeChecklist, checked: boolean) => {
    if (
      key === "docReceived" &&
      checked &&
      !hasImportPreAllot(item)
    ) {
      onError("Upload the Pre allot document before checking Doc received.");
      return;
    }
    const next = {
      ...(item.importBoeChecklist ?? {}),
      [key]: checked,
    };
    void run(() => updateImportBoeChecklist(item.id!, next, username));
  };

  const setFiling = (status: ImportBoeFilingStatus) => {
    void run(() => updateImportBoeFiling(item.id!, status, username));
  };

  const saveCard = (
    cardId: string,
    data: {
      inwardBoeNo: string;
      inwardBoeDate: string;
      importBoeClearanceStatus: ImportBoeClearanceStatus;
    }
  ) => {
    const save =
      data.importBoeClearanceStatus === "open"
        ? saveImportBoeInInward
        : completeImportBoeIn;
    void run(() =>
      save(item.id!, { cardId, ...data }, username, {
        allowCompletedEdit: isAdmin && adminEdit,
      })
    );
  };

  const revertSection = (section: "checklist" | "filing" | "inward") => {
    void run(() => revertImportBoeInAdmin(item.id!, section, username, isAdmin));
  };

  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <div className="border-b border-zinc-200 bg-zinc-50 px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Z type BE workflow
            </p>
            <h3 className="mt-1 text-sm font-semibold text-zinc-900">
              {getImportJobNo(item) || "Import"} — checklist, IGM inward, filing, inward
            </h3>
          </div>
          {isAdmin && (completed || cards.some((card) => card.completed)) && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setAdminEdit((current) => !current);
              }}
              className="rounded-lg border border-zinc-200 px-2.5 py-1 text-[10px] font-semibold text-zinc-700"
            >
              {adminEdit ? "Lock" : "Edit"}
            </button>
          )}
        </div>
      </div>

      <ImportJobSummary item={item} />
      <div className="grid min-w-0 gap-4 p-4">
        <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-zinc-300">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-[11px] font-bold text-white">
              {allItemsDone ? <Check size={14} strokeWidth={3} /> : "1"}
            </span>
            <h3 className="text-sm font-semibold text-zinc-900">Checklist</h3>
          </div>
          <div
            className="mt-3 divide-y divide-zinc-100 rounded-lg border border-zinc-200"
            onClick={(event) => event.stopPropagation()}
          >
            {BOE_CHECKLIST_ITEMS.map((entry) => (
              <div key={entry.key} className="space-y-3 px-3 py-2.5">
              <label
                className="flex items-start gap-2.5 text-xs font-medium text-zinc-800"
              >
                <input
                  type="checkbox"
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-zinc-900"
                  checked={!!item.importBoeChecklist?.[entry.key]}
                  disabled={
                    busy ||
                    readOnly ||
                    (entry.key === "docReceived" &&
                      !item.importBoeChecklist?.docReceived &&
                      !hasImportPreAllot(item))
                  }
                  onChange={(event) =>
                    toggleCheck(entry.key, event.target.checked)
                  }
                />
                <span>
                  {entry.label}
                  {item.importBoeChecklistCheckedAt?.[entry.key] ? (
                    <span className="mt-0.5 block text-[10px] font-normal text-zinc-400">
                      {formatImportAuditDate(
                        item.importBoeChecklistCheckedAt[entry.key]
                      )}
                      {item.importBoeChecklistCheckedBy?.[entry.key]
                        ? ` · ${item.importBoeChecklistCheckedBy[entry.key]}`
                        : ""}
                    </span>
                  ) : null}
                </span>
              </label>
              {entry.key === "docReceived" && (
                <div className="ml-6 grid gap-4 rounded-lg bg-zinc-50 p-3 sm:grid-cols-2">
                  <ImportNamedFileField
                    item={item}
                    field="importCommercialInvoiceAttachment"
                    extraFields={["importPackingListAttachment"]}
                    label="Pre allot"
                    folder="import/pre-allot"
                    username={username}
                    disabled={busy || readOnly}
                    onUpdated={onUpdated}
                  />
                  <div>
                    <ImportNamedFileField
                      item={item}
                      field="importZtypeOtherAttachments"
                      label="Other documents"
                      folder="import/ztype-other"
                      username={username}
                      disabled={busy || readOnly}
                      onUpdated={onUpdated}
                    />
                  </div>
                </div>
              )}
              </div>
            ))}
            <div className="px-3 py-3">
              <ImportNamedFileField
                item={item}
                field="importBoeChecklistAttachment"
                label="Checklist attachment"
                folder="import/checklist"
                username={username}
                disabled={busy || readOnly}
                onUpdated={onUpdated}
              />
              {!hasNamedAttachment(item.importBoeChecklistAttachment) && (
                <p className="mt-1 text-[10px] text-amber-700">
                  Attachment is required before filing.
                </p>
              )}
            </div>
          </div>
          <ImportAuditLine audit={item.importBoeChecklistAudit} />
          {isAdmin && adminEdit && canAct && (
            <button
              type="button"
              disabled={busy}
              onClick={() => revertSection("checklist")}
              className="mt-2 rounded-lg border border-red-200 px-2.5 py-1 text-[10px] font-semibold text-red-600"
            >
              Revert checklist
            </button>
          )}
        </section>

        <section
          className={`rounded-xl border p-4 ${
            checklistDone ? "border-zinc-200 bg-white" : "border-zinc-200 bg-zinc-50/80"
          }`}
        >
          <div className="flex items-center gap-2">
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-lg text-[11px] font-bold ${
                checklistDone || igmInwardDone
                  ? "bg-zinc-900 text-white"
                  : "bg-zinc-200 text-zinc-500"
              }`}
            >
              {igmInwardDone ? (
                <Check size={14} strokeWidth={3} />
              ) : checklistDone ? (
                "2"
              ) : (
                <LockKeyhole size={13} />
              )}
            </span>
            <h3 className="text-sm font-semibold text-zinc-900">IGM Inward</h3>
          </div>
          {!checklistDone && !igmInwardDone ? (
            <p className="mt-3 flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
              <LockKeyhole size={12} />
              Tick Checklist first
            </p>
          ) : (
          <div
            className="mt-3 space-y-2"
            onClick={(event) => event.stopPropagation()}
          >
            <label className="flex items-start gap-2 text-xs text-zinc-700">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={igmInwardDone}
                disabled={busy || readOnly}
                onChange={(event) =>
                  toggleCheck("igmInward", event.target.checked)
                }
              />
              <span>
                IGM inward
                {item.importBoeChecklistCheckedAt?.igmInward ? (
                  <span className="mt-0.5 block text-[10px] text-zinc-400">
                    {formatImportAuditDate(
                      item.importBoeChecklistCheckedAt.igmInward
                    )}
                    {item.importBoeChecklistCheckedBy?.igmInward
                      ? ` · ${item.importBoeChecklistCheckedBy.igmInward}`
                      : ""}
                  </span>
                ) : null}
              </span>
            </label>
            {!igmInwardDone && (
              <p className="text-[10px] text-amber-700">
                IGM inward is required before filing.
              </p>
            )}
          </div>
          )}
          <ImportAuditLine audit={item.importBoeIgmInwardAudit} />
        </section>

        <section
          className={`rounded-xl border p-4 ${
            readyToFile ? "border-zinc-200 bg-white" : "border-zinc-200 bg-zinc-50/80"
          }`}
        >
          <div className="flex items-center gap-2">
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-lg text-[11px] font-bold ${
                readyToFile ? "bg-zinc-900 text-white" : "bg-zinc-200 text-zinc-500"
              }`}
            >
              {filed ? (
                <Check size={14} strokeWidth={3} />
              ) : readyToFile ? (
                "3"
              ) : (
                <LockKeyhole size={13} />
              )}
            </span>
            <h3 className="text-sm font-semibold text-zinc-900">BOE status</h3>
          </div>
          {!readyToFile ? (
            <p className="mt-3 flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
              <LockKeyhole size={12} />
              {!allItemsDone
                ? "Tick all checklist items first"
                : !igmInwardDone
                  ? "Mark IGM inward first"
                  : "Upload checklist attachment first"}
            </p>
          ) : (
            <div
              className="mt-3 space-y-2 text-xs"
              onClick={(event) => event.stopPropagation()}
            >
              {(["unfiled", "filed"] as ImportBoeFilingStatus[]).map(
                (status) => (
                  <label key={status} className="flex items-center gap-2 capitalize">
                    <input
                      type="radio"
                      name={`boe-filing-${item.id}`}
                      checked={getBoeFilingStatus(item) === status}
                      disabled={busy || readOnly}
                      onChange={() => setFiling(status)}
                    />
                    {status}
                  </label>
                )
              )}
            </div>
          )}
          <ImportAuditLine audit={item.importBoeFilingAudit} />
          {isAdmin && adminEdit && canAct && (
            <button
              type="button"
              disabled={busy}
              onClick={() => revertSection("filing")}
              className="mt-2 rounded-lg border border-red-200 px-2.5 py-1 text-[10px] font-semibold text-red-600"
            >
              Revert filing
            </button>
          )}
        </section>

        <section
          className={`rounded-xl border p-4 ${
            filed ? "border-zinc-200 bg-white" : "border-zinc-200 bg-zinc-50/80"
          }`}
        >
          <div className="flex items-center gap-2">
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-lg text-[11px] font-bold ${
                filed ? "bg-zinc-900 text-white" : "bg-zinc-200 text-zinc-500"
              }`}
            >
              {completed ? (
                <Check size={14} strokeWidth={3} />
              ) : filed ? (
                "4"
              ) : (
                <LockKeyhole size={13} />
              )}
            </span>
            <h3 className="text-sm font-semibold text-zinc-900">Inward BOE</h3>
            {filed && (
              <span className="ml-auto text-[10px] font-semibold text-zinc-500">
                {completed
                  ? "Completed"
                  : `${cards.filter((card) => card.completed).length} / ${cards.length} completed`}
              </span>
            )}
          </div>
          {!filed ? (
            <p className="mt-3 flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
              <LockKeyhole size={12} />
              File BOE first
            </p>
          ) : (
            <div
              className="mt-3 space-y-3"
              onClick={(event) => event.stopPropagation()}
            >
              {cards.map((card, index) => (
                <InwardBoeCard
                  key={`${item.id}-${card.id}`}
                  item={item}
                  card={card}
                  isFirst={index === 0}
                  busy={busy}
                  username={username}
                  readOnly={readOnly || (!!card.completed && !(isAdmin && adminEdit))}
                  onSave={(data) => saveCard(card.id, data)}
                  onUpdated={onUpdated}
                />
              ))}
              {item.importBoeInOocCompleted && (
                <p className="text-[11px] font-medium text-zinc-700">OOC completed</p>
              )}
              {isAdmin && adminEdit && canAct && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => revertSection("inward")}
                  className="rounded-lg border border-red-200 px-3 py-1.5 text-[10px] font-semibold text-red-600"
                >
                  Clear inward
                </button>
              )}
            </div>
          )}
          <ImportAuditLine
            audit={item.importBoeInCompleteAudit ?? item.importBoeInInwardSaveAudit}
          />
        </section>
      </div>
      <ImportSectionRemarks
        variant="card"
        className="mx-4 mb-4"
        remarks={item.importBoeInRemarks ?? []}
        busy={busy}
        canAct={canAct && !readOnly}
        onAdd={(text) =>
          run(() => addImportSectionRemark(item.id!, "ztype", text, username))
        }
      />
      <ImportDoStatusPanel item={item} />
      <ImportJobDocumentsPanel
        item={item}
        canManage={canAct}
        username={username}
        onUpdated={onUpdated}
      />
      <ImportSectionProgress steps={getImportModuleProgressSteps(item)} />
    </div>
  );
}

function InwardBoeCard({
  item,
  card,
  isFirst,
  busy,
  username,
  readOnly,
  onSave,
  onUpdated,
}: {
  item: FreightForward;
  card: ImportInwardBoeEntry;
  isFirst: boolean;
  busy: boolean;
  username: string;
  readOnly: boolean;
  onSave: (data: {
    inwardBoeNo: string;
    inwardBoeDate: string;
    importBoeClearanceStatus: ImportBoeClearanceStatus;
  }) => void;
  onUpdated: (item: FreightForward) => void;
}) {
  const [inwardNo, setInwardNo] = useState(card.boeNo);
  const [inwardDate, setInwardDate] = useState(card.boeDate);
  const [clearance, setClearance] = useState<ImportBoeClearanceStatus>(card.clearance);
  const attached =
    getBoeCardDocs(item.importInwardBoeAttachment, card.id, isFirst).length > 0;

  // Re-sync only when saved values change (an attachment upload must not wipe drafts).
  useEffect(() => {
    setInwardNo(card.boeNo);
    setInwardDate(card.boeDate);
    setClearance(card.clearance);
  }, [card.boeNo, card.boeDate, card.clearance]);

  const valid = INWARD_BOE_NO_REGEX.test(inwardNo.trim()) && Boolean(inwardDate);

  return (
    <div className="space-y-2 rounded-lg border border-zinc-200 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 break-all text-[11px] font-semibold text-zinc-900">
          {boeCardTitle(item, card.hblNumber ?? "")}
        </p>
        {card.completed && (
          <span className="rounded-full bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold text-white">
            Completed
          </span>
        )}
      </div>
      <label className="block text-xs">
        <span className="font-medium text-zinc-700">Inward No</span>
        <input
          value={inwardNo}
          maxLength={7}
          disabled={busy || readOnly}
          onChange={(event) =>
            setInwardNo(event.target.value.replace(/\D/g, "").slice(0, 7))
          }
          placeholder="7 digits"
          className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] outline-none focus:border-zinc-500"
        />
      </label>
      <label className="block text-xs">
        <span className="font-medium text-zinc-700">Date</span>
        <input
          type="date"
          value={inwardDate}
          disabled={busy || readOnly}
          onChange={(event) => setInwardDate(event.target.value)}
          className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] outline-none focus:border-zinc-500"
        />
      </label>
      <ImportNamedFileField
        item={item}
        field="importInwardBoeAttachment"
        card={{ id: card.id, isFirst }}
        label="Z type BE attachment"
        folder="import/z-type"
        username={username}
        disabled={busy || readOnly}
        onUpdated={onUpdated}
      />
      <label className="block text-xs">
        <span className="font-medium text-zinc-700">Status</span>
        <select
          value={clearance}
          disabled={busy || readOnly}
          onChange={(event) =>
            setClearance(event.target.value as ImportBoeClearanceStatus)
          }
          className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] outline-none focus:border-zinc-500"
        >
          <option value="rms">RMS</option>
          <option value="open">Open</option>
          <option value="ooc">OOC</option>
        </select>
      </label>
      {!readOnly && (
        <button
          type="button"
          disabled={busy || !valid || (clearance !== "open" && !attached)}
          onClick={() =>
            onSave({
              inwardBoeNo: inwardNo,
              inwardBoeDate: inwardDate,
              importBoeClearanceStatus: clearance,
            })
          }
          className="rounded-lg bg-zinc-900 px-3 py-1.5 text-[10px] font-semibold text-white disabled:opacity-40"
        >
          {clearance === "open" ? "Save" : "Complete"}
        </button>
      )}
    </div>
  );
}
