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
import AccountsSendMail from "@/components/import/AccountsSendMail";
import ImportSideDrawer, { buildImportDrawerNav, type ImportDrawerNav } from "@/components/import/ImportSideDrawer";
import ImportAuditLine from "@/components/import/ImportAuditLine";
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
import ImportNamedFileField from "@/components/import/ImportNamedFileField";
import ImportSectionRemarks from "@/components/import/ImportSectionRemarks";
import {
  completeImportAccounts,
  addImportSectionRemark,
  updateImportAccountsBilling,
  // Payment removed from Accounts (kept for reference):
  // updateImportAccountsPayment,
} from "@/lib/freightForward/freightForward";
import { hasNamedAttachment } from "@/lib/import/attachments";
import {
  canTakeAccountsAction,
  computeImportAccountsCounts,
  getImportAccountsBillingStatus,
  // getImportAccountsPaymentStatus,
  getImportAccountsRecords,
  ImportAccountsCard,
  isImportAccountsCompleted,
  matchesImportAccountsCard,
} from "@/lib/import/accountsWorkflow";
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
  ImportAccountsBillingStatus,
  // ImportAccountsPaymentStatus,
} from "@/types/freightForward";
import { getImportJobNo } from "@/lib/import/jobNumber";
import { useImportZoneFilter } from "@/components/import/ImportZoneFilter";
import { ImportPageSizeSelect, useImportPageSize } from "@/components/import/ImportPageSize";


export default function ImportAccountsPage() {
  const { records, setRecords, loading, loadError } = useLiveImportRecords(getImportAccountsRecords);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [activeCard, setActiveCard] = useState<ImportAccountsCard | null>(
    "billingPending"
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
  const shownError = error || (loadError ? "Unable to load Accounts jobs." : "");
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [user] = useState(() => parseImportSessionUser());
  const canExpand = canExpandImportRow(user, "accounts");
  const canAct = canActOnImportModule(user, "accounts");

  const handleColumnSort = (key: ImportSortKey) => {
    const next = toggleImportSort(sortKey, sortDir, key);
    setSortKey(next.sortKey);
    setSortDir(next.sortDir);
  };


  const userScoped = useCfsScopedImportRecords(records);
  const { scoped, zoneSelect } = useImportZoneFilter(userScoped, () => setPage(0));
  const counts = useMemo(() => computeImportAccountsCounts(scoped), [scoped]);
  const cards: {
    key: ImportAccountsCard;
    label: string;
    value: number;
  }[] = [
    { key: "inProcess", label: "Joblist", value: counts.inProcess },
    {
      key: "billingPending",
      label: "Billing Pending",
      value: counts.billingPending,
    },
    // Payment Pending card removed from Accounts (kept for reference):
    // {
    //   key: "paymentPending",
    //   label: "Payment Pending",
    //   value: counts.paymentPending,
    // },
    { key: "completed", label: "Completed", value: counts.completed },
  ];

  const { filtered, totalPages, visibleRows } = useImportTableRows({
    records: scoped,
    module: "accounts",
    search,
    dateFrom,
    dateTo,
    dateField,
    page,
    pageSize,
    sortKey,
    sortDir,
    activeCard,
    matchesCard: matchesImportAccountsCard as (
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
        title="Import — Accounts"
        description="All Import jobs. Billing unlocks after T type BE is dispatched. Jobs stay incomplete until Accounts is completed."
      />

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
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
                {card.value}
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
        filePrefix="import-accounts"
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
                scope="accounts"
              />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={27} className="px-4 py-10 text-center text-zinc-400">
                  Loading Accounts jobs...
                </td>
              </tr>
            ) : visibleRows.length === 0 ? (
              <tr>
                <td colSpan={27} className="px-4 py-10 text-center text-zinc-400">
                  No import jobs found.
                </td>
              </tr>
            ) : (
              visibleRows.map((item) => (
                <AccountsRow
                  key={item.id}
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

function AccountsRow({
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
}: {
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
  const completed = isImportAccountsCompleted(item);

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
          scope="accounts"
          extraCells={{
            currentStatus: (
              <ImportCurrentStatusCell item={item} module="accounts" />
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
          section="Accounts"
          item={item}
          nav={nav}
          onClose={onToggle}
        >
              <AccountsExpansion
                item={item}
                busy={busy}
                username={username}
                canAct={canAct}
                onBusy={onBusy}
                onError={onError}
                onUpdated={onUpdated}
              />
        </ImportSideDrawer>
      )}
    </>
  );
}

function AccountsExpansion({
  item,
  busy,
  username,
  canAct,
  onBusy,
  onError,
  onUpdated,
}: {
  item: FreightForward;
  busy: boolean;
  username: string;
  canAct: boolean;
  onBusy: (id: string | null) => void;
  onError: (message: string) => void;
  onUpdated: (item: FreightForward) => void;
}) {
  const jobCompleted = isImportAccountsCompleted(item);
  const actionable = canTakeAccountsAction(item);
  const readOnly = jobCompleted || !canAct || !actionable;
  const billingStatus = getImportAccountsBillingStatus(item);
  const billingDone = billingStatus === "completed";
  // Payment removed from Accounts — the job can be completed once billing is done.
  // const paymentStatus = getImportAccountsPaymentStatus(item);
  // const paymentReceived = paymentStatus === "received";

  const [billingRemark, setBillingRemark] = useState(
    item.importAccountsBillingRemark ?? ""
  );
  // const [paymentRemark, setPaymentRemark] = useState(
  //   item.importAccountsPaymentRemark ?? ""
  // );

  // Re-sync only when saved values change (an attachment upload must not wipe drafts).
  useEffect(() => {
    setBillingRemark(item.importAccountsBillingRemark ?? "");
  }, [item.id, item.importAccountsBillingRemark]);
  // useEffect(() => {
  //   setPaymentRemark(item.importAccountsPaymentRemark ?? "");
  // }, [item.id, item.importAccountsPaymentRemark]);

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
          : "Unable to update Accounts."
      );
    } finally {
      onBusy(null);
    }
  };

  const setBilling = (status: ImportAccountsBillingStatus) => {
    void run(() =>
      updateImportAccountsBilling(item.id!, status, billingRemark, username)
    );
  };

  // const setPayment = (status: ImportAccountsPaymentStatus) => {
  //   void run(() =>
  //     updateImportAccountsPayment(item.id!, status, paymentRemark, username)
  //   );
  // };

  const completeJob = () => {
    void run(() => completeImportAccounts(item.id!, username));
  };

  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <div className="border-b border-zinc-200 bg-zinc-50 px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
          Accounts workflow
        </p>
        <h3 className="mt-1 text-sm font-semibold text-zinc-900">
          {getImportJobNo(item) || "Import"} — billing, completion
        </h3>
      </div>

      <ImportJobSummary item={item} />

      {!actionable && !jobCompleted && (
        <p className="mx-4 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          Dispatch T type BE before Accounts actions are available.
        </p>
      )}

      <div className="grid min-w-0 gap-4 p-4">
        <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-zinc-300">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-[11px] font-bold text-white">
              {billingDone ? <Check size={14} strokeWidth={3} /> : "1"}
            </span>
            <h3 className="text-sm font-semibold text-zinc-900">
              Billing status
            </h3>
          </div>
          <div
            className="mt-3 space-y-2 text-xs"
            onClick={(event) => event.stopPropagation()}
          >
            {(["pending", "completed"] as ImportAccountsBillingStatus[]).map(
              (status) => (
                <label key={status} className="flex items-center gap-2 capitalize">
                  <input
                    type="radio"
                    name={`billing-${item.id}`}
                    checked={billingStatus === status}
                    disabled={busy || readOnly}
                    onChange={() => {
                      if (status === "completed" && !billingRemark.trim()) return;
                      if (
                        status === "completed" &&
                        !hasNamedAttachment(item.importAccountsTaxInvoiceAttachment)
                      ) {
                        return;
                      }
                      setBilling(status);
                    }}
                  />
                  {status}
                </label>
              )
            )}
            <ImportNamedFileField
              item={item}
              field="importAccountsTaxInvoiceAttachment"
              label="Tax invoice"
              folder="import/tax-invoice"
              username={username}
              disabled={busy || readOnly}
              onUpdated={onUpdated}
            />
            {!hasNamedAttachment(item.importAccountsTaxInvoiceAttachment) && (
              <p className="text-[10px] text-amber-700">
                Tax invoice attachment is required before completing billing.
              </p>
            )}
            <label className="mt-2 block text-xs">
              <span className="font-medium text-zinc-700">
                {billingDone ? "Completion remark" : "Remark"}
              </span>
              <textarea
                value={billingRemark}
                disabled={busy || readOnly}
                rows={2}
                placeholder={
                  billingDone
                    ? "Billing completion remark"
                    : "Required when marking completed"
                }
                onChange={(event) => setBillingRemark(event.target.value)}
                className="mt-1 w-full resize-none rounded-lg border border-zinc-200 px-2.5 py-2 text-[11px] outline-none focus:border-zinc-500"
              />
            </label>
            {!readOnly &&
              billingStatus === "pending" &&
              billingRemark.trim() &&
              hasNamedAttachment(item.importAccountsTaxInvoiceAttachment) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setBilling("completed")}
                  className="rounded-lg bg-zinc-900 px-3 py-1.5 text-[10px] font-semibold text-white disabled:opacity-40"
                >
                  Save billing completed
                </button>
              )}
          </div>
          <ImportAuditLine audit={item.importAccountsBillingAudit} />
          <AccountsSendMail
            item={item}
            billingDone={billingDone}
            canAct={canAct}
            username={username}
            onUpdated={onUpdated}
          />
        </section>

        {/* Payment section removed from Accounts (kept for reference):
        <section
          className={`rounded-xl border p-4 ${
            billingDone ? "border-zinc-200 bg-white" : "border-zinc-200 bg-zinc-50/80"
          }`}
        >
          <div className="flex items-center gap-2">
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-lg text-[11px] font-bold ${
                billingDone ? "bg-zinc-900 text-white" : "bg-zinc-200 text-zinc-500"
              }`}
            >
              {paymentReceived ? (
                <Check size={14} strokeWidth={3} />
              ) : billingDone ? (
                "2"
              ) : (
                <LockKeyhole size={13} />
              )}
            </span>
            <h3 className="text-sm font-semibold text-zinc-900">Payment</h3>
          </div>
          {!billingDone ? (
            <p className="mt-3 flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
              <LockKeyhole size={12} />
              Complete billing first
            </p>
          ) : (
            <div
              className="mt-3 space-y-2 text-xs"
              onClick={(event) => event.stopPropagation()}
            >
              {(["pending", "received"] as ImportAccountsPaymentStatus[]).map(
                (status) => (
                  <label key={status} className="flex items-center gap-2 capitalize">
                    <input
                      type="radio"
                      name={`payment-${item.id}`}
                      checked={paymentStatus === status}
                      disabled={busy || readOnly}
                      onChange={() => {
                        if (!paymentRemark.trim()) return;
                        setPayment(status);
                      }}
                    />
                    {status}
                  </label>
                )
              )}
              <label className="mt-2 block text-xs">
                <span className="font-medium text-zinc-700">Remark</span>
                <textarea
                  value={paymentRemark}
                  disabled={busy || readOnly}
                  rows={2}
                  placeholder="Payment remark"
                  onChange={(event) => setPaymentRemark(event.target.value)}
                  className="mt-1 w-full resize-none rounded-lg border border-zinc-200 px-2.5 py-2 text-[11px] outline-none focus:border-zinc-500"
                />
              </label>
              {!readOnly && paymentRemark.trim() && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPayment(paymentStatus)}
                  className="rounded-lg border border-zinc-200 px-3 py-1.5 text-[10px] font-semibold text-zinc-700 disabled:opacity-40"
                >
                  Save payment remark
                </button>
              )}
            </div>
          )}
          <ImportAuditLine audit={item.importAccountsPaymentAudit} />
        </section>
        */}

        <section
          className={`rounded-xl border p-4 ${
            billingDone ? "border-zinc-200 bg-white" : "border-zinc-200 bg-zinc-50/80"
          }`}
        >
          <div className="flex items-center gap-2">
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-lg text-[11px] font-bold ${
                billingDone ? "bg-zinc-900 text-white" : "bg-zinc-200 text-zinc-500"
              }`}
            >
              {jobCompleted ? (
                <Check size={14} strokeWidth={3} />
              ) : billingDone ? (
                "2"
              ) : (
                <LockKeyhole size={13} />
              )}
            </span>
            <h3 className="text-sm font-semibold text-zinc-900">Job</h3>
          </div>
          {!billingDone ? (
            <p className="mt-3 flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
              <LockKeyhole size={12} />
              Complete billing first
            </p>
          ) : jobCompleted ? (
            <div className="mt-3 space-y-2 text-xs">
              <div>
                <span className="font-medium text-zinc-700">Billing remark: </span>
                <span className="text-zinc-600">
                  {item.importAccountsBillingRemark || "—"}
                </span>
              </div>
              {/* Payment removed from Accounts:
              <div>
                <span className="font-medium text-zinc-700">Payment remark: </span>
                <span className="text-zinc-600">
                  {item.importAccountsPaymentRemark || "—"}
                </span>
              </div>
              */}
            </div>
          ) : (
            <div className="mt-3" onClick={(event) => event.stopPropagation()}>
              {canAct && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={completeJob}
                  className="rounded-lg bg-zinc-900 px-3 py-1.5 text-[10px] font-semibold text-white disabled:opacity-40"
                >
                  Complete job
                </button>
              )}
            </div>
          )}
          <ImportAuditLine audit={item.importAccountsCompleteAudit} />
        </section>
      </div>
      <ImportSectionRemarks
        variant="card"
        className="mx-4 mb-4"
        remarks={item.importAccountsRemarks ?? []}
        busy={busy}
        canAct={canAct}
        onAdd={(text) =>
          run(() => addImportSectionRemark(item.id!, "accounts", text, username))
        }
      />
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
