"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useLiveImportRecords } from "@/lib/import/importLiveStore";
import {
  Download,
  LoaderCircle,
} from "lucide-react";
import ModuleHeader from "@/components/ModuleHeader";
import StatCard from "@/components/shared/StatCard";
import HorizontalDragScroll from "@/components/shared/HorizontalDragScroll";
import ImportSideDrawer, { buildImportDrawerNav, type ImportDrawerNav } from "@/components/import/ImportSideDrawer";
import ImportAuditLine from "@/components/import/ImportAuditLine";
import ImportDoStatusPanel from "@/components/import/ImportDoStatusPanel";
import ImportJobDocumentsPanel from "@/components/import/ImportJobDocumentsPanel";
import ImportSectionProgress from "@/components/import/ImportSectionProgress";
import ImportJobSummary from "@/components/import/ImportJobSummary";
import {
  ImportCurrentStatusCell,
  useCfsScopedImportRecords,
  useImportTableRows,
} from "@/components/import/ImportTableState";
import type { ImportDateField } from "@/lib/import/dateFields";
import ImportSectionRemarks from "@/components/import/ImportSectionRemarks";
import FileInputWithClip from "@/components/import/FileInputWithClip";
import ImportDocumentLink from "@/components/import/ImportDocumentLink";
import {
  ImportActionCell,
  ImportActionHeader,
  importRowClass,
  type ImportExtraColumn,
  ImportCoreTableCells,
  ImportCoreTableHeaders,
  ImportSearchDownloadBar,
  IMPORT_TABLE_HEAD_CLASS,
  useImportLocationLookups,
} from "@/components/import/ImportTableExtras";
import {
  exportTransportOverallReport,
  exportTransportReport,
} from "@/lib/import/exportTransportReport";
import type { Cfs } from "@/types/cfs";
import type { Sez } from "@/types/sez";
import {
  completeImportTransport,
  addImportSectionRemark,
  saveImportTransportDraft,
  updateImportContainerTracking,
} from "@/lib/freightForward/freightForward";
import { getInwardBoeNoDisplay } from "@/lib/import/linerWorkflow";
import {
  canTakeTransportAction,
  computeImportTransportCounts,
  getImportTransportRecords,
  getImportTruckDetails,
  ImportTransportCard,
  isImportTransportCompleted,
  matchesImportTransportCard,
} from "@/lib/import/transportWorkflow";
import {
  hasNamedAttachment,
  normalizeAttachments,
} from "@/lib/import/attachments";
import { getContainerTracking } from "@/lib/import/portTracking";
import { formatImportAuditDate } from "@/lib/import/auditDisplay";
import { getImportModuleProgressSteps } from "@/lib/import/sectionProgress";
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
import { uploadDocument } from "@/lib/kyc/uploadDocument";
import { deleteStorageFileByUrl } from "@/lib/freightForward/deleteStorage";
import { FreightForward, ImportCfsReachedStatus, ImportPortDirection, ImportTruckDetail } from "@/types/freightForward";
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

export default function ImportTransportPage() {
  const { records, setRecords, loading, loadError } = useLiveImportRecords(getImportTransportRecords);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [activeCard, setActiveCard] = useState<ImportTransportCard | null>(
    "incomplete"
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
  const shownError = error || (loadError ? "Unable to load Transport jobs." : "");
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [user] = useState(() => parseImportSessionUser());
  const canExpand = canExpandImportRow(user, "transport");
  const canAct = canActOnImportModule(user, "transport");

  const handleColumnSort = (key: ImportSortKey) => {
    const next = toggleImportSort(sortKey, sortDir, key);
    setSortKey(next.sortKey);
    setSortDir(next.sortDir);
  };


  const { cfsList, sezList } = useImportLocationLookups();
  const userScoped = useCfsScopedImportRecords(records);
  const { scoped, zoneSelect, zoneActive, clearZone } = useImportZoneFilter(userScoped, () => setPage(0));
  const counts = useMemo(
    () => computeImportTransportCounts(scoped),
    [scoped]
  );
  const cards: {
    key: ImportTransportCard;
    label: string;
    value: number;
  }[] = [
    { key: "incomplete", label: "Joblist", value: counts.incomplete },
    { key: "boeFiled", label: "BOE Filed", value: counts.boeFiled },
    { key: "boeUnfiled", label: "BOE Unfiled", value: counts.boeUnfiled },
    { key: "completed", label: "Completed", value: counts.completed },
  ];

  const { filtered, totalPages, visibleRows, groupRow } = useImportTableRows({
    records: scoped,
    module: "transport",
    search,
    dateFrom,
    dateTo,
    dateField,
    page,
    pageSize,
    sortKey,
    sortDir,
    activeCard,
    matchesCard: matchesImportTransportCard as (
      item: FreightForward,
      card: string
    ) => boolean,
  });

  return (
    <div>
      <ModuleHeader
        art="truck"
        title="Import — Transport"
        description="All Import jobs. Capture truck details after Z type BE is completed."
      />

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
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
        tableScope="transport"
        tableColumns={TABLE_COLUMNS}
        records={filtered}
        filePrefix="import-transport"
        onDownload={(rows) => exportTransportOverallReport(rows, cfsList, sezList)}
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
                scope="transport"
              />
              <ImportActionHeader />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableSkeleton columns={27} label="Loading Transport jobs…" />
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
                  <TransportRow
                    cfsList={cfsList}
                    sezList={sezList}
                    item={item}
                    expanded={expandedId === item.id}
                    busy={updatingId === item.id}
                    username={user?.username ?? "Unknown"}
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
                    onUpdated={(updated) =>
                      setRecords((current) =>
                        current.map((record) =>
                          record.id === updated.id ? updated : record
                        )
                      )
                    }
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

function TransportRow({
  item,
  expanded,
  busy,
  username,
  canExpand,
  canAct,
  nav,
  onToggle,
  onBusy,
  onError,
  onUpdated,
  cfsList,
  sezList,
}: {
  cfsList: Cfs[];
  sezList: Sez[];
  item: FreightForward;
  expanded: boolean;
  busy: boolean;
  username: string;
  canExpand: boolean;
  canAct: boolean;
  nav: ImportDrawerNav;
  onToggle: () => void;
  onBusy: (id: string | null) => void;
  onError: (message: string) => void;
  onUpdated: (item: FreightForward) => void;
}) {
  const completed = isImportTransportCompleted(item);
  const actionable = canTakeTransportAction(item);

  return (
    <>
      <tr
        onClick={canExpand ? onToggle : undefined}
        className={importRowClass({ clickable: canExpand, expanded })}
      >
        <ImportCoreTableCells
          item={item}
          scope="transport"
          shortCells={["currentStatus"]}
          extraCells={{
            currentStatus: (
              <ImportCurrentStatusCell item={item} module="transport" />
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
          primary={canAct && actionable && !completed}
          label={canExpand ? (canAct && actionable && !completed ? (item.importVehicleNo?.trim() ? "Update" : "Add truck") : "View") : undefined}
        />
      </tr>
      {canExpand && expanded && (
        <ImportSideDrawer
          busy={busy}
          section="Transport"
          item={item}
          nav={nav}
          onClose={onToggle}
        >
              <TruckDetailCard
                item={item}
                busy={busy}
                username={username}
                completed={completed}
                actionable={actionable}
                canAct={canAct}
                onBusy={onBusy}
                onError={onError}
                onUpdated={onUpdated}
                cfsList={cfsList}
                sezList={sezList}
              />
        </ImportSideDrawer>
      )}
    </>
  );
}

function TruckDetailCard({
  item,
  busy,
  username,
  completed,
  actionable,
  canAct,
  onBusy,
  onError,
  onUpdated,
  cfsList,
  sezList,
}: {
  cfsList: Cfs[];
  sezList: Sez[];
  item: FreightForward;
  busy: boolean;
  username: string;
  completed: boolean;
  actionable: boolean;
  canAct: boolean;
  onBusy: (id: string | null) => void;
  onError: (message: string) => void;
  onUpdated: (item: FreightForward) => void;
}) {
  // Transport role (or admin) can re-open a completed Transport to edit it.
  const [editing, setEditing] = useState(false);
  // Stash files being uploaded/removed, per truck; saving waits for them.
  const [stashWork, setStashWork] = useState<number[]>([]);
  const editable = actionable && canAct && (!completed || editing);
  const [trucks, setTrucks] = useState<ImportTruckDetail[]>(() =>
    getImportTruckDetails(item)
  );

  // Re-sync only when saved truck details differ (attachment uploads must not wipe drafts).
  const savedTrucksKey = JSON.stringify(getImportTruckDetails(item));
  useEffect(() => {
    setTrucks(getImportTruckDetails(item));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, savedTrucksKey]);

  const updateTruck = (index: number, patch: Partial<ImportTruckDetail>) => {
    setTrucks((current) =>
      current.map((truck, i) => (i === index ? { ...truck, ...patch } : truck))
    );
  };

  const runStashWork = async (index: number, task: () => Promise<void>) => {
    setStashWork((current) => [...current, index]);
    onError("");
    try {
      await task();
    } catch (stashError) {
      onError(
        stashError instanceof Error ? stashError.message : "Unable to update the status file."
      );
    } finally {
      setStashWork((current) => {
        const at = current.indexOf(index);
        return current.filter((_, i) => i !== at);
      });
    }
  };

  const saveDraft = async () => {
    if (!item.id) return;
    onBusy(item.id);
    onError("");
    try {
      onUpdated(await saveImportTransportDraft(item.id, trucks, username));
    } catch (updateError) {
      onError(
        updateError instanceof Error
          ? updateError.message
          : "Unable to save Transport."
      );
    } finally {
      onBusy(null);
    }
  };

  const complete = async () => {
    if (!item.id) return;
    onBusy(item.id);
    onError("");
    try {
      onUpdated(await completeImportTransport(item.id, trucks, username));
      setEditing(false);
    } catch (updateError) {
      onError(
        updateError instanceof Error
          ? updateError.message
          : "Unable to complete Transport."
      );
    } finally {
      onBusy(null);
    }
  };

  const stashAttachmentsReady = trucks.every(
    (truck) =>
      truck.importTruckStash !== true ||
      hasNamedAttachment(truck.importTruckStashAttachment)
  );

  const allTrucksReady = trucks.every(
    (truck) =>
      Boolean(truck.importTransporter?.trim()) &&
      Boolean(truck.importVehicleNo?.trim()) &&
      Boolean(truck.importDriverName?.trim()) &&
      Boolean(truck.importDriverPhone?.trim()) &&
      (truck.importTruckStash !== true ||
        hasNamedAttachment(truck.importTruckStashAttachment))
  );

  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <div className="border-b border-zinc-200 bg-zinc-50 px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Transport workflow
            </p>
            <h3 className="mt-1 text-sm font-semibold text-zinc-900">
              Truck detail & tracking
            </h3>
          </div>
          <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              exportTransportReport([item], cfsList, sezList);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-primary-hover"
            title="Download container-wise transporter, vehicle and driver report for this job"
          >
            <Download size={12} />
            Transport report
          </button>
          {completed && canAct && actionable && (
            <button
              type="button"
              disabled={busy}
              onClick={(event) => {
                event.stopPropagation();
                if (editing) setTrucks(getImportTruckDetails(item));
                setEditing((current) => !current);
              }}
              className="rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 disabled:opacity-40"
            >
              {editing ? "Cancel" : "Edit"}
            </button>
          )}
          </div>
        </div>
      </div>
      <ImportJobSummary item={item} />
      <section
        className="m-4 space-y-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
        onClick={(event) => event.stopPropagation()}
      >
        {!actionable && !completed && (
          <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            BOE must be filed and Z type BE completed before transport actions are
            available.
          </p>
        )}
        <div className="flex items-center gap-2">
          <StepBadge step={1} done={completed} />
          <h3 className="text-sm font-semibold text-zinc-900">Truck status</h3>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
        {trucks.map((truck, index) => {
          const stashYes = truck.importTruckStash === true;
          const stashDocs = normalizeAttachments(truck.importTruckStashAttachment);
          const stashReady = !stashYes || stashDocs.length > 0;
          const fieldsLocked = busy || !editable || (stashYes && !stashReady);
          return (
          <div key={index} className="rounded-lg border border-zinc-200 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              Truck {index + 1}
              {truck.containerNumber ? ` — ${truck.containerNumber}` : ""}
            </p>
            <div className="mt-3 flex gap-4 text-xs">
              <span className="font-medium text-zinc-700">Status</span>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name={`stash-${item.id}-${index}`}
                  checked={stashYes}
                  disabled={busy || !editable}
                  onChange={() => updateTruck(index, { importTruckStash: true })}
                />
                Yes
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name={`stash-${item.id}-${index}`}
                  checked={!stashYes}
                  disabled={busy || !editable}
                  onChange={() =>
                    updateTruck(index, {
                      importTruckStash: false,
                      importTruckStashAttachment: undefined,
                    })
                  }
                />
                No
              </label>
            </div>
            {stashYes && (
              <div className="mt-3 space-y-2 text-xs">
                <p className="font-medium text-zinc-700">Status attachment</p>
                {stashDocs.map((doc, docIndex) => (
                  <ImportDocumentLink
                    key={`${doc.url}-${docIndex}`}
                    label={`Status file ${stashDocs.length > 1 ? docIndex + 1 : ""}`.trim()}
                    doc={doc}
                    removeDisabled={busy || !editable}
                    onRemove={() =>
                      runStashWork(index, async () => {
                        await deleteStorageFileByUrl(doc.url);
                        const next = stashDocs.filter((row) => row.url !== doc.url);
                        updateTruck(index, {
                          importTruckStashAttachment: next.length ? next : undefined,
                        });
                      })
                    }
                  />
                ))}
                <FileInputWithClip
                  disabled={busy || !editable}
                  uploading={stashWork.includes(index)}
                  multiple
                  onChange={(file) => {
                    if (!file) return;
                    void runStashWork(index, async () => {
                      const uploaded = await uploadDocument(
                        file,
                        "import/transport-stash"
                      );
                      updateTruck(index, {
                        importTruckStashAttachment: [
                          ...stashDocs,
                          { name: file.name, url: uploaded.url },
                        ],
                      });
                    });
                  }}
                />
                {!hasNamedAttachment(truck.importTruckStashAttachment) && (
                  <p className="text-[11px] text-amber-700">
                    Upload stash attachment to unlock further truck fields and
                    Save.
                  </p>
                )}
              </div>
            )}
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block text-xs sm:col-span-2">
                <span className="font-medium text-zinc-700">Route</span>
                <input
                  value={truck.importRoute ?? ""}
                  disabled={fieldsLocked}
                  onChange={(event) =>
                    updateTruck(index, { importRoute: event.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                />
              </label>
              <label className="block text-xs sm:col-span-2">
                <span className="font-medium text-zinc-700">Transporter</span>
                <input
                  value={truck.importTransporter ?? ""}
                  disabled={fieldsLocked}
                  onChange={(event) =>
                    updateTruck(index, { importTransporter: event.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                />
              </label>
              <label className="block text-xs">
                <span className="font-medium text-zinc-700">Vehicle No</span>
                <input
                  value={truck.importVehicleNo ?? ""}
                  disabled={fieldsLocked}
                  onChange={(event) =>
                    updateTruck(index, {
                      importVehicleNo: event.target.value.toUpperCase(),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                />
              </label>
              <label className="block text-xs">
                <span className="font-medium text-zinc-700">Driver name</span>
                <input
                  value={truck.importDriverName ?? ""}
                  disabled={fieldsLocked}
                  onChange={(event) =>
                    updateTruck(index, { importDriverName: event.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                />
              </label>
              <label className="block text-xs">
                <span className="font-medium text-zinc-700">Pickup date</span>
                <input
                  type="date"
                  value={truck.importPickupDate ?? ""}
                  disabled={fieldsLocked}
                  onChange={(event) =>
                    updateTruck(index, { importPickupDate: event.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                />
              </label>
              <label className="block text-xs">
                <span className="font-medium text-zinc-700">Ph no</span>
                <input
                  value={truck.importDriverPhone ?? ""}
                  disabled={fieldsLocked}
                  onChange={(event) =>
                    updateTruck(index, {
                      importDriverPhone: event.target.value.replace(/\D/g, "").slice(0, 10),
                    })
                  }
                  placeholder="10 digits"
                  className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                />
              </label>
            </div>
          </div>
          );
        })}
        </div>
        {completed && editing && canAct && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || stashWork.length > 0 || !allTrucksReady}
              onClick={() => void complete()}
              className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
            >
              Save changes
            </button>
          </div>
        )}
        {!completed && canAct && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || stashWork.length > 0 || !actionable || !stashAttachmentsReady}
              onClick={() => void saveDraft()}
              className="rounded-lg border border-zinc-300 px-3 py-1.5 text-[11px] font-semibold text-zinc-700 disabled:opacity-40"
            >
              Save
            </button>
            <button
              type="button"
              disabled={busy || stashWork.length > 0 || !editable || !allTrucksReady}
              onClick={() => void complete()}
              className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
            >
              Complete
            </button>
          </div>
        )}
        <ImportAuditLine audit={item.importTransportCompleteAudit} />
      </section>
      <TransportTrackingSection
        item={item}
        busy={busy}
        actionable={actionable && canAct}
        username={username}
        onBusy={onBusy}
        onError={onError}
        onUpdated={onUpdated}
      />
      <ImportSectionRemarks
        variant="card"
        className="mx-4 mb-4"
        remarks={item.importTransportRemarks ?? []}
        busy={busy}
        canAct={canAct}
        onAdd={async (text) => {
          if (!item.id) return;
          onBusy(item.id);
          onError("");
          try {
            onUpdated(
              await addImportSectionRemark(item.id, "transport", text, username)
            );
          } catch (updateError) {
            onError(
              updateError instanceof Error
                ? updateError.message
                : "Unable to save remark."
            );
          } finally {
            onBusy(null);
          }
        }}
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

function TransportTrackingSection({
  item,
  busy,
  actionable,
  username,
  onBusy,
  onError,
  onUpdated,
}: {
  item: FreightForward;
  busy: boolean;
  actionable: boolean;
  username: string;
  onBusy: (id: string | null) => void;
  onError: (message: string) => void;
  onUpdated: (item: FreightForward) => void;
}) {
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
          : "Unable to update transport tracking."
      );
    } finally {
      onBusy(null);
    }
  };

  const containers = getContainerTracking(item);

  return (
    <section
      className="mx-4 mb-4 rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
      onClick={(event) => event.stopPropagation()}
    >
      <div className="flex items-center gap-2">
        <StepBadge step={2} />
        <h3 className="text-sm font-semibold text-zinc-900">Port & CFS tracking</h3>
      </div>
      <div className="mt-3 space-y-3">
        {containers.map((row, index) => {
          const container = { index, containerNumber: row.containerNumber };
          return (
            <div
              key={`${index}-${row.containerNumber}`}
              className="rounded-lg border border-zinc-200 p-3"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                Container {index + 1}
                {row.containerNumber ? ` — ${row.containerNumber}` : ""}
              </p>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <label className="block text-xs">
                  <span className="font-medium text-zinc-700">Port</span>
                  <select
                    value={row.portDirection ?? ""}
                    disabled={busy || !actionable}
                    onChange={(event) => {
                      const portDirection = event.target.value as ImportPortDirection | "";
                      void run(() =>
                        updateImportContainerTracking(item.id!, container, { portDirection }, username)
                      );
                    }}
                    className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                  >
                    <option value="">Select</option>
                    <option value="port_in">Port in</option>
                    <option value="port_out">Port out</option>
                  </select>
                  {row.portOutAt && (
                    <p className="mt-1.5 text-[11px] text-zinc-700">
                      <span className="font-medium">Port out date:</span>{" "}
                      {formatImportAuditDate(row.portOutAt)}
                    </p>
                  )}
                  <ImportAuditLine audit={row.portDirectionAudit} emptyLabel="" />
                </label>
                <label className="block text-xs">
                  <span className="font-medium text-zinc-700">CFS</span>
                  <select
                    value={row.cfsReached ?? ""}
                    disabled={busy || !actionable}
                    onChange={(event) => {
                      const cfsReached = event.target.value as ImportCfsReachedStatus | "";
                      void run(() =>
                        updateImportContainerTracking(item.id!, container, { cfsReached }, username)
                      );
                    }}
                    className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                  >
                    <option value="">Select</option>
                    <option value="reached">Reached FTWZ</option>
                    <option value="not_reached">Pending</option>
                  </select>
                  <ImportAuditLine audit={row.cfsReachedAudit} emptyLabel="" />
                </label>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
