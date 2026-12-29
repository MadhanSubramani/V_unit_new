"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useLiveImportRecords } from "@/lib/import/importLiveStore";
import {
  LoaderCircle,
  LockKeyhole,
} from "lucide-react";
import ModuleHeader from "@/components/ModuleHeader";
import StatCard from "@/components/shared/StatCard";
import HorizontalDragScroll from "@/components/shared/HorizontalDragScroll";
import ImportSideDrawer, { buildImportDrawerNav, type ImportDrawerNav } from "@/components/import/ImportSideDrawer";
import EzRefSection from "@/components/import/EzRefSection";
import ImportAuditLine from "@/components/import/ImportAuditLine";
import ImportDoStatusPanel from "@/components/import/ImportDoStatusPanel";
import ImportJobDocumentsPanel from "@/components/import/ImportJobDocumentsPanel";
import ImportSectionProgress from "@/components/import/ImportSectionProgress";
import ImportJobSummary from "@/components/import/ImportJobSummary";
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
import ImportSectionRemarks from "@/components/import/ImportSectionRemarks";
import { formatImportAuditDate } from "@/lib/import/auditDisplay";
import {
  completeImportBoeIn,
  addImportSectionRemark,
  revertImportBoeInAdmin,
  saveImportBoeInInward,
  updateImportBoeChecklist,
  updateImportBoeFiling,
  updateImportEzRef,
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
import { useImportPageSize } from "@/components/import/ImportPageSize";
import TablePager from "@/components/shared/TablePager";
import StatusChip from "@/components/shared/StatusChip";
import { TableSkeleton } from "@/components/shared/Loader";
import StepBadge from "@/components/shared/StepBadge";


/** Page-specific columns, added to the shared Import columns. */
const TABLE_COLUMNS: ImportExtraColumn[] = [
  { key: "currentStatus", label: "Current Status", sortKey: "currentStatus", short: true },
  { key: "status", label: "Status", sortKey: "status" },
];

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
  const { scoped, zoneSelect, zoneActive, clearZone } = useImportZoneFilter(userScoped, () => setPage(0));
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

  const { filtered, totalPages, visibleRows, groupRow } = useImportTableRows({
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
    <div>
      <ModuleHeader
        art="docs"
        title="Import — Z type BE"
        description="Import jobs run in parallel with Liner. Complete checklist and IGM inward, file BOE, then capture inward details."
      />

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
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
        tableScope="ztype"
        tableColumns={TABLE_COLUMNS}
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
        className="mt-3 rounded-xl border border-zinc-200 bg-white"
      >
        <table className="w-full min-w-[980px] text-left text-xs">
          <thead className={IMPORT_TABLE_HEAD_CLASS}>
            <tr>
              <ImportCoreTableHeaders
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={handleColumnSort}
                extraColumns={TABLE_COLUMNS}
                scope="ztype"
              />
              <ImportActionHeader />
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
              visibleRows.map((item, index) => (
                <Fragment key={item.id}>
                  {groupRow(index)}
                  <BoeRow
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
                </Fragment>
              ))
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
  const filed = getBoeFilingStatus(item) === "filed";

  return (
    <>
      <tr
        onClick={canExpand ? onToggle : undefined}
        className={importRowClass({ clickable: canExpand, expanded })}
      >
        <ImportCoreTableCells
          item={item}
          scope="ztype"
          shortCells={["currentStatus"]}
          extraCells={{
            currentStatus: (
              <ImportCurrentStatusCell item={item} module="ztype" />
            ),
            status: (
              <td className="px-3 py-2.5">
                {busy ? (
                  <StatusChip label="Updating..." icon={<LoaderCircle size={12} className="animate-spin" />} />
                ) : (
                  <StatusChip label={completed ? "Completed" : "In Process"} />
                )}
              </td>
            ),
          }}
        />
        <ImportActionCell
          busy={busy}
          primary={canAct && !completed}
          label={canExpand ? (canAct && !completed ? "Update" : "View") : undefined}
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
  const checklistDone = isBoeChecklistComplete(item);
  const igmInwardDone = isBoeIgmInwardDone(item);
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
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Z type BE workflow
            </p>
            <h3 className="mt-1 text-sm font-semibold text-zinc-900">
              {getImportJobNo(item) || "Import"} — EZ ref, checklist, IGM inward, filing, inward
            </h3>
          </div>
          {isAdmin && (completed || cards.some((card) => card.completed)) && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setAdminEdit((current) => !current);
              }}
              className="rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-zinc-700"
            >
              {adminEdit ? "Lock" : "Edit"}
            </button>
          )}
        </div>
      </div>

      <ImportJobSummary item={item} />
      <div className="grid min-w-0 gap-4 p-4">
        <EzRefSection
          item={item}
          type="z"
          busy={busy}
          canAct={canAct}
          onSave={(number, date) =>
            void run(() => updateImportEzRef(item.id!, "z", number, date, username))
          }
        />

        <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-zinc-300">
          <div className="flex items-center gap-2">
            <StepBadge step={1} done={allItemsDone} />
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
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-primary"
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
                    <span className="mt-0.5 block text-[11px] font-normal text-zinc-400">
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
                <p className="mt-1 text-[11px] text-amber-700">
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
              className="mt-2 rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-600"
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
            <StepBadge step={2} done={igmInwardDone} locked={!checklistDone} />
            <h3 className="text-sm font-semibold text-zinc-900">IGM Inward</h3>
          </div>
          {!checklistDone && !igmInwardDone ? (
            <p className="mt-3 flex items-center gap-1.5 text-[12px] font-medium text-zinc-500">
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
                  <span className="mt-0.5 block text-[11px] text-zinc-400">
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
              <p className="text-[11px] text-amber-700">
                IGM inward is required before filing.
              </p>
            )}
          </div>
          )}
          <div className="mt-3" onClick={(event) => event.stopPropagation()}>
            <ImportNamedFileField
              item={item}
              field="importIgmAttachment"
              label="IGM attachment"
              folder="import/igm"
              username={username}
              disabled={busy || !canAct}
              onUpdated={onUpdated}
            />
          </div>
          <ImportAuditLine audit={item.importBoeIgmInwardAudit} />
        </section>

        <section
          className={`rounded-xl border p-4 ${
            readyToFile ? "border-zinc-200 bg-white" : "border-zinc-200 bg-zinc-50/80"
          }`}
        >
          <div className="flex items-center gap-2">
            <StepBadge step={3} done={filed} locked={!readyToFile} />
            <h3 className="text-sm font-semibold text-zinc-900">BOE status</h3>
          </div>
          {!readyToFile ? (
            <p className="mt-3 flex items-center gap-1.5 text-[12px] font-medium text-zinc-500">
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
              className="mt-2 rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-600"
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
            <StepBadge step={4} done={completed} locked={!filed} />
            <h3 className="text-sm font-semibold text-zinc-900">Inward BOE</h3>
            {filed && (
              <span className="ml-auto text-[11px] font-semibold text-zinc-500">
                {completed
                  ? "Completed"
                  : `${cards.filter((card) => card.completed).length} / ${cards.length} completed`}
              </span>
            )}
          </div>
          {!filed ? (
            <p className="mt-3 flex items-center gap-1.5 text-[12px] font-medium text-zinc-500">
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
                <p className="text-[12px] font-medium text-zinc-700">OOC completed</p>
              )}
              {isAdmin && adminEdit && canAct && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => revertSection("inward")}
                  className="rounded-lg border border-red-200 px-3 py-1.5 text-[11px] font-semibold text-red-600"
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
        <p className="min-w-0 break-all text-[12px] font-semibold text-zinc-900">
          {boeCardTitle(item, card.hblNumber ?? "")}
        </p>
        {card.completed && (
          <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-white">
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
          className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
        />
      </label>
      <label className="block text-xs">
        <span className="font-medium text-zinc-700">Date</span>
        <input
          type="date"
          value={inwardDate}
          disabled={busy || readOnly}
          onChange={(event) => setInwardDate(event.target.value)}
          className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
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
      <ImportNamedFileField
        item={item}
        field="importEtranshipmentAttachment"
        card={{ id: card.id, isFirst }}
        label="eTranshipment attachment"
        folder="import/etranshipment"
        username={username}
        disabled={busy || readOnly}
        onUpdated={onUpdated}
      />
      <ImportNamedFileField
        item={item}
        field="importEgatepassAttachment"
        card={{ id: card.id, isFirst }}
        label="eGatepass attachment"
        folder="import/egatepass"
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
          className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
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
          className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
        >
          {clearance === "open" ? "Save" : "Complete"}
        </button>
      )}
    </div>
  );
}
