"use client";

import { useEffect, useState } from "react";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import ImportAuditLine from "@/components/import/ImportAuditLine";
import ImportJobDocumentsPanel from "@/components/import/ImportJobDocumentsPanel";
import ImportSectionRemarks from "@/components/import/ImportSectionRemarks";
import ImportJobSummary from "@/components/import/ImportJobSummary";
import ImportNamedFileField from "@/components/import/ImportNamedFileField";
import {
  addImportSectionRemark,
  changeImportBoeOutVehicle,
  dispatchImportBoeOut,
  updateImportBoeOutNewVehicle,
  updateImportEwayBill,
  updateImportInOutUnloading,
  updateImportInOutMeta,
} from "@/lib/freightForward/freightForward";
import { generateDeliveryChallanPdf } from "@/lib/import/generateDeliveryChallanPdf";
import {
  getImportInOutContainerUnloadingDetails,
  missingDeliveryChallanFields,
} from "@/lib/import/inOutWorkflow";
import {
  canUnlockImportEwaySection,
  isImportBoeOutDispatched,
} from "@/lib/import/boeOutWorkflow";
import { hasNamedAttachment } from "@/lib/import/attachments";
import {
  getImportTruckDetails,
  getImportVehicleChanges,
  isVehicleChangeComplete,
} from "@/lib/import/transportWorkflow";
import {
  FreightForward,
  ImportInOutDocType,
  ImportVehicleChange,
  ImportYesNo,
} from "@/types/freightForward";
import { getImportJobNo } from "@/lib/import/jobNumber";
import StepBadge from "@/components/shared/StepBadge";

const LORRY_TYPES = ["40", "20", "Closed Truck", "Open Truck"];
const DOC_TYPES: ImportInOutDocType[] = ["DTA", "ZONE TO ZONE", "EXPORT"];

type ImportUnloadingDraft = {
  inTime: string;
  happened: ImportYesNo | "";
  team: string;
  containers: {
    containerNumber: string;
    percentage: string;
    advanceAmount: string;
  }[];
};

function getUnloadingDraft(item: FreightForward): ImportUnloadingDraft {
  return {
    inTime: item.importInOutInTime ?? item.importInOutUnloadingDateTime ?? "",
    happened: item.importInOutUnloadingHappened ?? "",
    team: item.importInOutUnloadingTeam ?? "",
    containers: getImportInOutContainerUnloadingDetails(item).map((detail) => ({
      containerNumber: detail.containerNumber,
      percentage:
        detail.unloadingPercentage === undefined
          ? ""
          : String(detail.unloadingPercentage),
      advanceAmount:
        detail.advanceAmount === undefined ? "" : String(detail.advanceAmount),
    })),
  };
}

export default function ImportInOutPanel({
  item,
  busy,
  canAct,
  username,
  onBusy,
  onError,
  onUpdated,
  showDocuments = true,
  showDispatch = false,
}: {
  item: FreightForward;
  busy: boolean;
  canAct: boolean;
  username: string;
  onBusy: (id: string | null) => void;
  onError: (message: string) => void;
  onUpdated: (item: FreightForward) => void;
  showDocuments?: boolean;
  showDispatch?: boolean;
}) {
  const [missing, setMissing] = useState<string[] | null>(null);
  const [vehicleChanges, setVehicleChanges] = useState<ImportVehicleChange[]>(() =>
    getImportVehicleChanges(item)
  );
  const [unloadingDraft, setUnloadingDraft] = useState<ImportUnloadingDraft>(() =>
    getUnloadingDraft(item)
  );
  const [unloadingError, setUnloadingError] = useState("");
  const dutyFinal = canUnlockImportEwaySection(item);
  const dispatched = isImportBoeOutDispatched(item);
  const canEditUnloading = canAct && !dispatched;
  const outTimeValue = dispatched ? item.importInOutOutTime ?? "" : "";
  const trucks = getImportTruckDetails(item);
  const ewayYes = item.importEwayBill === "yes";
  const ewayReady =
    item.importEwayBill === "no" ||
    (ewayYes && hasNamedAttachment(item.importEwayBillAttachment));
  const furtherLocked = !ewayReady;

  // Re-sync only when saved vehicle changes differ (attachment uploads must not wipe drafts).
  const savedVehicleKey = JSON.stringify(getImportVehicleChanges(item));
  useEffect(() => {
    setVehicleChanges(getImportVehicleChanges(item));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, savedVehicleKey]);

  const run = async (task: () => Promise<FreightForward>) => {
    onBusy(item.id ?? null);
    onError("");
    try {
      onUpdated(await task());
    } catch (error) {
      onError(
        error instanceof Error ? error.message : "Unable to update In & Out."
      );
    } finally {
      onBusy(null);
    }
  };

  const tryChallan = () => {
    const gaps = missingDeliveryChallanFields(item);
    if (gaps.length) {
      setMissing(gaps);
      return;
    }
    void generateDeliveryChallanPdf(item);
  };

  const unloadingContainers = unloadingDraft.containers;
  const invalidPercentage = unloadingContainers.some((container) => {
    if (unloadingDraft.happened !== "yes") return false;
    if (!container.percentage) return true;
    const percentage = Number(container.percentage);
    return (
      !Number.isFinite(percentage) || percentage < 0 || percentage > 100
    );
  });
  const invalidAdvanceAmount = unloadingContainers.some((container) => {
    if (!container.advanceAmount) return false;
    const amount = Number(container.advanceAmount);
    return !Number.isFinite(amount) || amount < 0;
  });
  const canSaveUnloading =
    !!unloadingDraft.happened &&
    !invalidAdvanceAmount &&
    !invalidPercentage &&
    (unloadingDraft.happened === "no" ||
      (!!unloadingDraft.inTime &&
        !!unloadingDraft.team.trim() &&
        unloadingContainers.length > 0));

  const saveUnloading = () => {
    const happened = unloadingDraft.happened;
    if (!canSaveUnloading) {
      setUnloadingError(
        !happened
          ? "Select whether unloading happened."
          : invalidAdvanceAmount
            ? "Advance amounts must be zero or greater."
            : invalidPercentage
              ? "Enter a percentage from 0 to 100 for each container."
              : happened === "yes" && !unloadingContainers.length
                ? "Add a container to the job before recording unloading."
              : "Enter the in time and team before saving unloading details."
      );
      return;
    }
    if (!happened) return;
    setUnloadingError("");
    void run(() =>
      updateImportInOutUnloading(
        item.id!,
        {
          inTime: unloadingDraft.inTime,
          happened,
          team: unloadingDraft.team,
          containerDetails: unloadingContainers.map((container) => {
            const percentage = Number(container.percentage);
            const advanceAmount = Number(container.advanceAmount);
            return {
              containerNumber: container.containerNumber,
              ...(happened === "yes" &&
              container.percentage !== ""
                ? { unloadingPercentage: percentage }
                : {}),
              ...(container.advanceAmount !== ""
                ? { advanceAmount }
                : {}),
            };
          }),
        },
        username
      )
    );
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <ImportJobSummary item={item} />
      <div className="space-y-4 p-4 text-xs">
      <h3 className="text-sm font-semibold text-zinc-900">
        {getImportJobNo(item)} — In & Out
      </h3>
      <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <InOutHeading title="In / Out & unloading" />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="block font-medium text-zinc-700">In time</span>
            <input
              type="datetime-local"
              value={unloadingDraft.inTime}
              disabled={busy || !canEditUnloading}
              onChange={(event) => {
                setUnloadingError("");
                setUnloadingDraft((current) => ({
                  ...current,
                  inTime: event.target.value,
                }));
              }}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
            />
          </label>
          <label className="block">
            <span className="block font-medium text-zinc-700">Out time</span>
            <input
              type="datetime-local"
              value={outTimeValue}
              disabled
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary disabled:bg-zinc-100"
            />
            <span className="mt-1 block text-[11px] text-zinc-500">
              {dispatched
                ? "Set at dispatch; cannot be changed."
                : "Filled automatically when the job is dispatched."}
            </span>
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <span className="block font-medium text-zinc-700">
              Unloading happened?
            </span>
            <div className="mt-1 flex gap-2">
              {(["yes", "no"] as ImportYesNo[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={unloadingDraft.happened === value}
                  disabled={busy || !canEditUnloading}
                  onClick={() => {
                    setUnloadingError("");
                    setUnloadingDraft((current) => ({
                      ...current,
                      happened: value,
                      team: value === "no" ? "" : current.team,
                      containers: current.containers.map((container) => ({
                        ...container,
                        percentage:
                          value === "no" ? "" : container.percentage,
                      })),
                    }));
                  }}
                  className={`rounded-full border px-3 py-1 text-[12px] font-semibold capitalize ${
                    unloadingDraft.happened === value
                      ? "border-primary bg-primary text-white"
                      : "border-zinc-300 bg-white text-zinc-600"
                  } disabled:opacity-40`}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>
          {unloadingDraft.happened === "yes" && (
            <label className="block">
              <span className="block font-medium text-zinc-700">
                Team that unloaded
              </span>
              <input
                value={unloadingDraft.team}
                disabled={busy || !canEditUnloading}
                onChange={(event) => {
                  setUnloadingError("");
                  setUnloadingDraft((current) => ({
                    ...current,
                    team: event.target.value,
                  }));
                }}
                placeholder="Enter team name"
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
              />
            </label>
          )}
        </div>
        {unloadingContainers.length ? (
          <div className="space-y-2">
            {unloadingContainers.map((container, index) => (
              <div
                key={container.containerNumber}
                className="space-y-3 rounded-lg border border-zinc-200 p-3"
              >
                <h5 className="text-[12px] font-semibold text-zinc-800">
                  {container.containerNumber}
                </h5>
                <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
                  {unloadingDraft.happened === "yes" && (
                    <label className="block">
                      <span className="block font-medium text-zinc-700">
                        Unloading %
                      </span>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        value={container.percentage}
                        disabled={busy || !canEditUnloading}
                        onChange={(event) => {
                          setUnloadingError("");
                          setUnloadingDraft((current) => ({
                            ...current,
                            containers: current.containers.map((row, rowIndex) =>
                              rowIndex === index
                                ? { ...row, percentage: event.target.value }
                                : row
                            ),
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                      />
                    </label>
                  )}
                  <label className="block">
                    <span className="block font-medium text-zinc-700">
                      Advance amount
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={container.advanceAmount}
                      disabled={busy || !canEditUnloading}
                      onChange={(event) => {
                        setUnloadingError("");
                        setUnloadingDraft((current) => ({
                          ...current,
                          containers: current.containers.map((row, rowIndex) =>
                            rowIndex === index
                              ? { ...row, advanceAmount: event.target.value }
                              : row
                          ),
                        }));
                      }}
                      className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-amber-700">
            Add a container to the job to record unloading and advance details.
          </p>
        )}
        {unloadingError ? (
          <p className="text-[12px] text-red-600">{unloadingError}</p>
        ) : null}
        <button
          type="button"
          disabled={busy || !canEditUnloading}
          onClick={saveUnloading}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-[11px] font-semibold text-zinc-700 disabled:opacity-40"
        >
          Save In / Out details
        </button>
      </section>
      <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <InOutHeading title="Delivery details" />
      <dl className="mt-3 grid gap-x-6 gap-y-3 text-[12px] sm:grid-cols-3">
        <div>
          <dt className="text-zinc-500">Client name</dt>
          <dd className="font-medium">{item.importDoName || "—"}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">Client number</dt>
          <dd className="font-medium">{item.importDoNumber || "—"}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">Place of delivery</dt>
          <dd className="font-medium">{item.importDoPlaceOfDelivery || "—"}</dd>
        </div>
        <div className="sm:col-span-3">
          <dt className="text-zinc-500">Delivery address</dt>
          <dd className="font-medium">{item.importDoAddress || "—"}</dd>
        </div>
      </dl>
      </section>
      <div
        className="space-y-4 text-xs"
        onClick={(event) => event.stopPropagation()}
      >
        <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <InOutHeading step={1} title="E waybill" />
        <div className="flex gap-4">
          {(["yes", "no"] as ImportYesNo[]).map((value) => (
            <label
              key={value}
              className="inline-flex items-center gap-1.5 capitalize"
            >
              <input
                type="radio"
                name={`eway-${item.id}`}
                checked={item.importEwayBill === value}
                disabled={busy || !canAct}
                onChange={() =>
                  void run(() => updateImportEwayBill(item.id!, value, username))
                }
              />
              {value}
            </label>
          ))}
        </div>
        {ewayYes && (
          <ImportNamedFileField
            item={item}
            field="importEwayBillAttachment"
            label="E-waybill attachment"
            folder="import/eway"
            username={username}
            disabled={busy || !canAct}
            onUpdated={onUpdated}
          />
        )}
        {ewayYes && !hasNamedAttachment(item.importEwayBillAttachment) && (
          <p className="text-[12px] text-amber-700">
            Upload the e-waybill attachment before filling further fields.
          </p>
        )}
        <ImportAuditLine audit={item.importEwayBillAudit} />
        </section>
        <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <InOutHeading step={2} title="Delivery challan & dispatch advice" />
        <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="block font-medium text-zinc-700">Doc type</span>
          <select
            value={item.importInOutDocType ?? ""}
            disabled={busy || !canAct || furtherLocked}
            onChange={(event) =>
              void run(() =>
                updateImportInOutMeta(
                  item.id!,
                  {
                    docType: event.target.value,
                    lorryType: item.importInOutLorryType,
                  },
                  username
                )
              )
            }
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
          >
            <option value="">Select</option>
            {DOC_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="block font-medium text-zinc-700">Lorry type</span>
          <select
            value={item.importInOutLorryType ?? ""}
            disabled={busy || !canAct || furtherLocked}
            onChange={(event) =>
              void run(() =>
                updateImportInOutMeta(
                  item.id!,
                  {
                    docType: item.importInOutDocType,
                    lorryType: event.target.value,
                  },
                  username
                )
              )
            }
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
          >
            <option value="">Select</option>
            {LORRY_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        </div>
        <button
          type="button"
          disabled={busy || furtherLocked}
          onClick={tryChallan}
          className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
        >
          Generate delivery challan
        </button>

        <div className="border-t border-zinc-100 pt-3">
        <ImportNamedFileField
          item={item}
          field="importDispatchAdviceAttachment"
          label="Dispatch advice"
          folder="import/dispatch"
          username={username}
          disabled={busy || !canAct || furtherLocked}
          onUpdated={onUpdated}
        />
        </div>
        </section>

        {showDispatch && !furtherLocked && (
          <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <InOutHeading step={3} title="Transport / vehicle" />
            {!dutyFinal ? (
              <p className="text-[12px] text-zinc-500">
                Mark duty as Final before vehicle change or dispatch.
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  {trucks.map((truck, index) => (
                    <div key={index}>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                        Transport {index + 1}
                        {truck.containerNumber ? ` — ${truck.containerNumber}` : ""}
                      </p>
                      <dl className="mt-1 grid gap-1 text-[12px] text-zinc-700 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <dt className="text-zinc-500">Route</dt>
                          <dd className="font-medium">
                            {truck.importRoute?.trim() || "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-zinc-500">Transporter</dt>
                          <dd className="font-medium">
                            {truck.importTransporter?.trim() || "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-zinc-500">Vehicle No</dt>
                          <dd className="font-medium">
                            {truck.importVehicleNo?.trim() || "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-zinc-500">Driver</dt>
                          <dd className="font-medium">
                            {truck.importDriverName?.trim() || "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-zinc-500">Phone</dt>
                          <dd className="font-medium">
                            {truck.importDriverPhone?.trim() || "—"}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  ))}
                </div>

                {!item.importBoeOutVehicleChanged && canAct && !dispatched && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(() => changeImportBoeOutVehicle(item.id!, username))
                    }
                    className="rounded-lg border border-zinc-300 px-3 py-1.5 text-[11px] font-semibold text-zinc-700"
                  >
                    Change of vehicle
                  </button>
                )}

                {item.importBoeOutVehicleChanged && (
                  <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50/50 p-3">
                    <ImportAuditLine audit={item.importBoeOutVehicleChangeAudit} />
                    {vehicleChanges.map((change, index) => (
                      <div
                        key={index}
                        className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3"
                      >
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                          Vehicle {index + 1}
                          {change.containerNumber
                            ? ` — ${change.containerNumber}`
                            : ""}
                        </p>
                        <dl className="grid gap-1 text-[12px] text-zinc-700 sm:grid-cols-2">
                          <div>
                            <dt className="text-zinc-500">Old transporter</dt>
                            <dd className="font-medium">
                              {change.oldTransporter || "—"}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-zinc-500">Old vehicle</dt>
                            <dd className="font-medium">
                              {change.oldVehicleNo || "—"}
                            </dd>
                          </div>
                        </dl>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <label className="block text-xs sm:col-span-2">
                            <span className="font-medium text-zinc-700">
                              New transporter
                            </span>
                            <input
                              value={change.newTransporter ?? ""}
                              disabled={busy || !canAct || dispatched}
                              onChange={(event) =>
                                setVehicleChanges((current) =>
                                  current.map((row, i) =>
                                    i === index
                                      ? {
                                          ...row,
                                          newTransporter: event.target.value,
                                        }
                                      : row
                                  )
                                )
                              }
                              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                            />
                          </label>
                          <label className="block text-xs">
                            <span className="font-medium text-zinc-700">
                              New vehicle No
                            </span>
                            <input
                              value={change.newVehicleNo ?? ""}
                              disabled={busy || !canAct || dispatched}
                              onChange={(event) =>
                                setVehicleChanges((current) =>
                                  current.map((row, i) =>
                                    i === index
                                      ? {
                                          ...row,
                                          newVehicleNo:
                                            event.target.value.toUpperCase(),
                                        }
                                      : row
                                  )
                                )
                              }
                              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                            />
                          </label>
                          <label className="block text-xs">
                            <span className="font-medium text-zinc-700">
                              New driver
                            </span>
                            <input
                              value={change.newDriverName ?? ""}
                              disabled={busy || !canAct || dispatched}
                              onChange={(event) =>
                                setVehicleChanges((current) =>
                                  current.map((row, i) =>
                                    i === index
                                      ? {
                                          ...row,
                                          newDriverName: event.target.value,
                                        }
                                      : row
                                  )
                                )
                              }
                              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                            />
                          </label>
                          <label className="block text-xs sm:col-span-2">
                            <span className="font-medium text-zinc-700">Ph no</span>
                            <input
                              value={change.newDriverPhone ?? ""}
                              disabled={busy || !canAct || dispatched}
                              onChange={(event) =>
                                setVehicleChanges((current) =>
                                  current.map((row, i) =>
                                    i === index
                                      ? {
                                          ...row,
                                          newDriverPhone: event.target.value
                                            .replace(/\D/g, "")
                                            .slice(0, 10),
                                        }
                                      : row
                                  )
                                )
                              }
                              placeholder="10 digits"
                              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                    {canAct && !dispatched && (
                      <button
                        type="button"
                        disabled={
                          busy || !vehicleChanges.every(isVehicleChangeComplete)
                        }
                        onClick={() =>
                          void run(() =>
                            updateImportBoeOutNewVehicle(
                              item.id!,
                              vehicleChanges,
                              username
                            )
                          )
                        }
                        className="rounded-lg border border-zinc-300 px-3 py-1.5 text-[11px] font-semibold text-zinc-700 disabled:opacity-40"
                      >
                        Save new vehicles
                      </button>
                    )}
                  </div>
                )}

                <div className="border-t border-zinc-200 pt-3">
                  <p className="font-medium text-zinc-700">Dispatch</p>
                  {dispatched ? (
                    <p className="mt-2 text-[12px] font-medium text-zinc-700">
                      Dispatched
                    </p>
                  ) : canAct ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(() => dispatchImportBoeOut(item.id!, username))
                      }
                      className="mt-2 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
                    >
                      Dispatch
                    </button>
                  ) : (
                    <p className="mt-2 text-[12px] text-zinc-500">
                      Dispatch is pending.
                    </p>
                  )}
                  <ImportAuditLine
                    audit={item.importBoeOutDispatchAudit}
                    byLabel="Dispatched by"
                    emptyLabel="Not dispatched yet."
                  />
                </div>
              </>
            )}
          </section>
        )}
      </div>
      <ImportSectionRemarks
        variant="card"
        remarks={item.importInOutRemarks ?? []}
        busy={busy}
        canAct={canAct}
        onAdd={(text) =>
          addImportSectionRemark(item.id!, "inout", text, username).then(
            onUpdated
          )
        }
      />
      </div>
      {showDocuments ? (
        <ImportJobDocumentsPanel
          item={item}
          canManage={canAct}
          username={username}
          onUpdated={onUpdated}
        />
      ) : null}
      <ConfirmDialog
        open={!!missing}
        title="Missing delivery challan particulars"
        message="Fill these fields before generating the delivery challan."
        items={missing ?? []}
        confirmLabel="Close"
        variant="default"
        hideCancel
        onCancel={() => setMissing(null)}
        onConfirm={() => setMissing(null)}
      />
    </div>
  );
}

function InOutHeading({ step, title }: { step?: number; title: string }) {
  return (
    <div className="flex items-center gap-2">
      {step ? (
        <StepBadge step={step} />
      ) : null}
      <h4
        className={
          step
            ? "text-sm font-semibold text-zinc-900"
            : "text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500"
        }
      >
        {title}
      </h4>
    </div>
  );
}
