"use client";

import { useEffect, useState } from "react";
import { ClipboardList, Plus, X } from "lucide-react";
import {
  DrawerFooter,
  DrawerHeader,
  FormSection,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from "@/components/shared/DrawerParts";
import EzFields from "@/components/import/EzFields";
import FileInputWithClip from "@/components/import/FileInputWithClip";
import {
  HblDraft,
  ImportHblField,
  ImportJobShipmentBlock,
  ImportMblField,
} from "@/components/import/ImportJobShipmentBlock";
import {
  appendImportOtherDocuments,
  setImportOtherDocuments,
  updateFreightForward,
} from "@/lib/freightForward/freightForward";
import { findDuplicateBlConflict } from "@/lib/import/uniqueBls";
import { readSessionProfile } from "@/lib/auth";
import {
  emptyContainer,
  getContainersFromRecord,
  normalizeContainerNumber,
  validateFreightContainers,
} from "@/lib/freightForward/containers";
import { getCfsList } from "@/lib/cfs/cfs";
import { getSezList } from "@/lib/sez/sez";
import { getConfigByCategory } from "@/lib/configurations/configurations";
import ConfigTypeahead from "@/components/import/ConfigTypeahead";
import { LINER_NAMES } from "@/lib/freightForward/liners";
import { getKyc } from "@/lib/kyc/getKyc";
import { deleteStorageFileByUrl } from "@/lib/freightForward/deleteStorage";
import { uploadDocument } from "@/lib/kyc/uploadDocument";
import { Cfs } from "@/types/cfs";
import { ConfigItem } from "@/types/configuration";
import {
  FreightContainer,
  FreightForward,
  FreightForwardDocument,
  FreightForwardFormData,
} from "@/types/freightForward";
import { Kyc } from "@/types/kyc";
import { Sez } from "@/types/sez";
import {
  getHblEntries,
  getLoadType,
  getShipmentMode,
  serializeHblEntries,
} from "@/lib/import/hbl";
import { getImportJobNo } from "@/lib/import/jobNumber";
import { formatImportAuditDate } from "@/lib/import/auditDisplay";
import { BusyLabel } from "@/components/shared/Loader";

type OtherDocDraft = {
  name: string;
  file: File | null;
};

type Props = {
  item: FreightForward;
  mode?: "edit" | "view";
  onClose: () => void;
  onSaved: (updated: FreightForward) => void;
  username: string;
};

/** Saved MBL files: mblDocs (all) or the single legacy mblUrl. */
function existingMblDocs(item: FreightForward): FreightForwardDocument[] {
  if (item.mblDocs?.length) return item.mblDocs;
  return item.mblUrl ? [item.mblUrl] : [];
}

export default function ImportJobEditDrawer({
  item,
  mode = "edit",
  onClose,
  onSaved,
  username,
}: Props) {
  const readOnly = mode === "view";
  const [form, setForm] = useState<Partial<FreightForwardFormData>>({
    ezRefNumber: item.ezRefNumber ?? "",
    consignmentName: item.consignmentName ?? "",
    clientName: item.clientName ?? "",
    descriptionOfGoods: item.descriptionOfGoods ?? "",
    tradeTerms: item.tradeTerms ?? "",
    blType: item.blType ?? "",
    mbl: item.mbl ?? "",
    hbl: item.hbl ?? "",
    shipmentMode: getShipmentMode(item),
    loadType: getLoadType(item),
    ezDate: item.ezDate ?? "",
    tEzRefNumber: item.tEzRefNumber ?? "",
    tEzDate: item.tEzDate ?? "",
    vesselName: item.vesselName ?? "",
    voyageNo: item.voyageNo ?? "",
    eta: item.eta ?? "",
    locationType: item.locationType ?? "cfs",
    cfs: item.cfs ?? "",
    sez: item.sez ?? "",
    containers: getContainersFromRecord(item),
    containerNumber: item.containerNumber ?? "",
    liner: item.liner ?? "",
    agent: item.agent ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [mblFiles, setMblFiles] = useState<File[]>([]);
  const [mblDocs, setMblDocs] = useState<FreightForwardDocument[]>(() =>
    existingMblDocs(item)
  );
  const [hblDrafts, setHblDrafts] = useState<HblDraft[]>(() =>
    getHblEntries(item).map((entry) => ({
      number: entry.number,
      file: null,
      existing: entry.file,
    }))
  );
  const [otherDocs, setOtherDocs] = useState<OtherDocDraft[]>([
    { name: "", file: null },
  ]);
  const [existingOtherDocs, setExistingOtherDocs] = useState(
    item.otherDocuments ?? []
  );

  const [cfsList, setCfsList] = useState<Cfs[]>([]);
  const [sezList, setSezList] = useState<Sez[]>([]);
  const [blTypes, setBlTypes] = useState<ConfigItem[]>([]);
  const [tradeTermsList, setTradeTermsList] = useState<ConfigItem[]>([]);
  const [containerSizes, setContainerSizes] = useState<ConfigItem[]>([]);
  const [containerTypes, setContainerTypes] = useState<ConfigItem[]>([]);
  const [vesselOptions, setVesselOptions] = useState<ConfigItem[]>([]);
  const [kycList, setKycList] = useState<Kyc[]>([]);

  useEffect(() => {
    setMblFiles([]);
    setMblDocs(existingMblDocs(item));
    setHblDrafts(
      getHblEntries(item).map((entry) => ({
        number: entry.number,
        file: null,
        existing: entry.file,
      }))
    );
  }, [item]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      getCfsList(),
      getSezList(),
      getConfigByCategory("bl_type"),
      getConfigByCategory("trade_terms"),
      getConfigByCategory("container_size"),
      getConfigByCategory("container_type"),
      getConfigByCategory("vessel"),
      getKyc(),
    ]).then(
      ([cfs, sez, blTypeItems, tradeTerms, sizes, types, vessels, kyc]) => {
        if (!active) return;
        setCfsList(cfs);
        setSezList(sez);
        setBlTypes(blTypeItems);
        setTradeTermsList(tradeTerms);
        setContainerSizes(sizes);
        setContainerTypes(types);
        setVesselOptions(vessels);
        setKycList(kyc);
      }
    );
    return () => {
      active = false;
    };
  }, []);

  const fieldClass = (key: string) =>
    `w-full rounded-xl border px-3 py-2 text-xs outline-none transition focus:ring-2 ${
      readOnly ? "cursor-default bg-zinc-50 text-zinc-700 " : ""
    }${
      errors[key]
        ? "border-red-400 focus:ring-red-100"
        : "border-zinc-300 bg-white focus:border-primary focus:ring-primary-light"
    }`;

  const clearError = (key: string) => {
    if (!errors[key]) return;
    setErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const containers = (() => {
    const items = getContainersFromRecord({
      containers: form.containers,
      containerNumber: form.containerNumber ?? "",
    });
    return items.length ? items : [emptyContainer()];
  })();

  const setContainerError = (index: number, value: string) => {
    const key = `containers.${index}.containerNumber`;
    const number = normalizeContainerNumber(value);
    setErrors((current) => {
      const next = { ...current };
      if (!number) {
        delete next[key];
        return next;
      }
      const fromList = validateFreightContainers(
        containers.map((item, i) =>
          i === index ? { ...item, containerNumber: number } : item
        )
      )[key];
      if (fromList) next[key] = fromList;
      else delete next[key];
      return next;
    });
  };

  const updateContainer = (
    index: number,
    field: keyof FreightContainer,
    value: string
  ) => {
    const items = [...containers];
    items[index] = {
      ...items[index],
      [field]:
        field === "containerNumber"
          ? normalizeContainerNumber(value).slice(0, 11)
          : value,
    };
    setForm({
      ...form,
      containers: items,
      containerNumber: items[0]?.containerNumber ?? "",
      containerSize: items[0]?.containerSize ?? "",
      containerType: items[0]?.containerType ?? "",
    });
    if (field === "containerNumber") setContainerError(index, value);
  };

  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.consignmentName?.trim()) {
      next.consignmentName = "Consignee is required.";
    }
    if (!form.mbl?.trim()) next.mbl = "MBL is required.";
    if (!form.eta?.trim()) next.eta = "ETA is required.";
    if (form.locationType === "cfs" && !form.cfs?.trim()) {
      next.location = "CFS is required.";
    }
    if (form.locationType === "sez" && !form.sez?.trim()) {
      next.location = "SEZ is required.";
    }
    if (getShipmentMode(form) !== "air") {
      Object.assign(next, validateFreightContainers(containers));
    }
    otherDocs.forEach((doc, index) => {
      if (doc.file && !doc.name.trim()) {
        next[`otherDocs.${index}`] = "Document name is required.";
      }
      if (doc.name.trim() && !doc.file) {
        next[`otherDocs.${index}`] = "Document file is required.";
      }
    });
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSave = async () => {
    if (readOnly || !item.id || !validate()) return;
    setSaving(true);
    try {
      // An MBL that is not being changed never blocks the save.
      const mblUnchanged =
        form.mbl?.trim().toLowerCase() === (item.mbl ?? "").trim().toLowerCase();
      const duplicate = await findDuplicateBlConflict({
        allowDuplicateMbl:
          mblUnchanged || readSessionProfile()?.allowDuplicateMbl === true,
        mbl: form.mbl,
        hblEntries: hblDrafts.map((draft) => ({ number: draft.number })),
        excludeId: item.id,
      });
      if (duplicate) {
        setErrors({ form: duplicate });
        return;
      }

      const allMblDocs: FreightForwardDocument[] = [...mblDocs];
      for (const file of mblFiles) {
        const uploaded = await uploadDocument(file, "freight-forward/mbl");
        allMblDocs.push({ name: file.name, url: uploaded.url });
      }
      const mblUrl = allMblDocs[0];
      const uploadedHbls = [];
      for (const draft of hblDrafts) {
        if (!draft.number.trim() && !draft.file && !draft.existing) continue;
        const file = draft.file
          ? await uploadDocument(draft.file, "freight-forward/hbl")
          : draft.existing;
        uploadedHbls.push({ number: draft.number.trim(), file });
      }
      const hblPayload = serializeHblEntries(uploadedHbls);

      const payload: Partial<FreightForwardFormData> = {
        ezRefNumber: form.ezRefNumber?.trim() ?? "",
        ezDate: form.ezDate ?? "",
        tEzRefNumber: form.tEzRefNumber?.trim() ?? "",
        tEzDate: form.tEzDate ?? "",
        consignmentName: form.consignmentName!.trim(),
        clientName: form.clientName?.trim() ?? "",
        descriptionOfGoods: form.descriptionOfGoods?.trim() ?? "",
        tradeTerms: form.tradeTerms ?? "",
        blType: form.blType ?? "",
        mbl: form.mbl!.trim(),
        ...hblPayload,
        shipmentMode: getShipmentMode(form),
        loadType: getLoadType(form),
        vesselName: form.vesselName?.trim() ?? "",
        voyageNo: form.voyageNo?.trim() ?? "",
        eta: form.eta!.trim(),
        locationType: form.locationType ?? "cfs",
        cfs: form.cfs ?? "",
        sez: form.sez ?? "",
        containers:
          getShipmentMode(form) === "air"
            ? []
            : containers.map((entry) => ({
                ...entry,
                containerNumber: normalizeContainerNumber(entry.containerNumber),
              })),
        containerNumber:
          getShipmentMode(form) === "air"
            ? ""
            : normalizeContainerNumber(containers[0]?.containerNumber),
        containerSize: containers[0]?.containerSize ?? "",
        containerType: containers[0]?.containerType ?? "",
        liner: form.liner?.trim() ?? "",
        agent: form.agent?.trim() ?? "",
        mblUrl,
        mblDocs: allMblDocs,
        hblUrl: hblPayload.hblUrl,
      };

      await updateFreightForward(item.id, payload, username || "Unknown");

      const uploaded: FreightForwardDocument[] = [];
      for (const draft of otherDocs) {
        if (!draft.name.trim() || !draft.file) continue;
        const file = await uploadDocument(
          draft.file,
          "freight-forward/other-documents"
        );
        uploaded.push({ name: draft.name.trim(), url: file.url });
      }

      const otherDocuments = [...existingOtherDocs, ...uploaded];
      await setImportOtherDocuments(
        item.id,
        otherDocuments,
        username || "Unknown"
      );

      onSaved({
        ...item,
        ...payload,
        mblUrl,
        hblUrl: hblPayload.hblUrl,
        otherDocuments,
        updatedBy: username || "Unknown",
      });
      onClose();
    } catch (error) {
      console.error(error);
      setErrors({
        form:
          error instanceof Error
            ? error.message
            : "Unable to update job. Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[70] animate-fade-in bg-navy/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="fixed right-0 top-0 z-[71] flex h-screen w-full max-w-3xl animate-slide-in-right flex-col bg-background shadow-2xl">
        <DrawerHeader
          icon={ClipboardList}
          eyebrow={readOnly ? "View Import Job" : "Edit Import Job"}
          title={getImportJobNo(item) || "Job"}
          subtitle={`Created by ${item.createdBy || "—"}${
            item.createdAt ? ` · ${formatImportAuditDate(item.createdAt)}` : ""
          }`}
          onClose={onClose}
        />

        <div
          className={`min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5 ${
            readOnly
              ? "[&_button]:pointer-events-none [&_input]:pointer-events-none [&_select]:pointer-events-none [&_textarea]:pointer-events-none [&_a]:pointer-events-auto"
              : ""
          }`}
        >
          {errors.form && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
              {errors.form}
            </p>
          )}

          <FormSection step={1} title="Job details" description="Reference, vessel, ETA and location.">
            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-zinc-700">Job No</span>
              <input
                disabled
                value={
                  getImportJobNo(item)
                    ? item.importJobNumber && item.jobNumber && item.importJobNumber !== item.jobNumber
                      ? `${getImportJobNo(item)} (FF ${item.jobNumber})`
                      : getImportJobNo(item)
                    : "—"
                }
                className={`${fieldClass("jobNumber")} cursor-not-allowed bg-zinc-100`}
              />
            </label>

            <EzFields form={form} onChange={(patch) => setForm({ ...form, ...patch })} fieldClass={fieldClass} />

            <div>
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-zinc-700">BL Type</span>
                <select
                  value={form.blType ?? ""}
                  onChange={(e) => setForm({ ...form, blType: e.target.value })}
                  className={fieldClass("blType")}
                >
                  <option value="">Select</option>
                  {blTypes.map((entry) => (
                    <option key={entry.id} value={entry.value}>
                      {entry.value}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-zinc-700">Trade Terms</span>
                <select
                  value={form.tradeTerms ?? ""}
                  onChange={(e) =>
                    setForm({ ...form, tradeTerms: e.target.value })
                  }
                  className={fieldClass("tradeTerms")}
                >
                  <option value="">Select</option>
                  {tradeTermsList.map((entry) => (
                    <option key={entry.id} value={entry.value}>
                      {entry.value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-zinc-700">
                  ETA <span className="text-red-500">*</span>
                </span>
                <input
                  type="date"
                  value={form.eta ?? ""}
                  onChange={(e) => {
                    setForm({ ...form, eta: e.target.value });
                    clearError("eta");
                  }}
                  className={fieldClass("eta")}
                />
                {errors.eta && (
                  <span className="text-[12px] text-red-500">{errors.eta}</span>
                )}
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-zinc-700">Vessel</span>
                <ConfigTypeahead
                  value={form.vesselName ?? ""}
                  options={vesselOptions.map((entry) => entry.value)}
                  onChange={(value) => setForm({ ...form, vesselName: value })}
                  disabled={readOnly}
                  placeholder="Type vessel name"
                  className={fieldClass("vesselName")}
                />
              </label>
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-zinc-700">Voy No</span>
                <input
                  value={form.voyageNo ?? ""}
                  onChange={(e) => setForm({ ...form, voyageNo: e.target.value.toUpperCase() })}
                  disabled={readOnly}
                  placeholder="e.g. W048"
                  className={fieldClass("voyageNo")}
                />
              </label>
            </div>

            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-zinc-700">Liner</span>
              <ConfigTypeahead
                value={form.liner ?? ""}
                options={LINER_NAMES}
                onChange={(value) => setForm({ ...form, liner: value })}
                disabled={readOnly}
                className={fieldClass("liner")}
              />
            </label>

            <div className="space-y-1.5 text-xs">
              <span className="font-medium text-zinc-700">Location</span>
              <div className="flex gap-3">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="radio"
                    checked={form.locationType === "cfs"}
                    onChange={() =>
                      setForm({ ...form, locationType: "cfs", sez: "" })
                    }
                  />
                  CFS
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="radio"
                    checked={form.locationType === "sez"}
                    onChange={() =>
                      setForm({ ...form, locationType: "sez", cfs: "" })
                    }
                  />
                  SEZ
                </label>
              </div>
              {form.locationType === "cfs" ? (
                <select
                  value={form.cfs ?? ""}
                  onChange={(e) => {
                    setForm({ ...form, cfs: e.target.value });
                    clearError("location");
                  }}
                  className={fieldClass("location")}
                >
                  <option value="">Select CFS</option>
                  {cfsList.map((entry) => (
                    <option key={entry.id} value={entry.name}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={form.sez ?? ""}
                  onChange={(e) => {
                    setForm({ ...form, sez: e.target.value });
                    clearError("location");
                  }}
                  className={fieldClass("location")}
                >
                  <option value="">Select SEZ</option>
                  {sezList.map((entry) => (
                    <option key={entry.id} value={entry.name}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              )}
              {errors.location && (
                <span className="text-[12px] text-red-500">{errors.location}</span>
              )}
            </div>
          </FormSection>

          <FormSection step={2} title="Parties and goods" description="Consignee, client and description.">
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-zinc-700">
                  Consignee <span className="text-red-500">*</span>
                </span>
                <select
                  value={form.consignmentName ?? ""}
                  onChange={(e) => {
                    setForm({ ...form, consignmentName: e.target.value });
                    clearError("consignmentName");
                  }}
                  className={fieldClass("consignmentName")}
                >
                  <option value="">Select</option>
                  {kycList.map((entry) => (
                    <option key={entry.id} value={entry.companyName}>
                      {entry.companyName}
                    </option>
                  ))}
                </select>
                {errors.consignmentName && (
                  <span className="text-[12px] text-red-500">
                    {errors.consignmentName}
                  </span>
                )}
              </label>
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-zinc-700">Client</span>
                <input
                  value={form.clientName ?? ""}
                  onChange={(e) =>
                    setForm({ ...form, clientName: e.target.value })
                  }
                  className={fieldClass("clientName")}
                />
              </label>
            </div>

            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-zinc-700">Description of goods</span>
              <textarea
                rows={2}
                value={form.descriptionOfGoods ?? ""}
                disabled={readOnly}
                onChange={(e) =>
                  setForm({ ...form, descriptionOfGoods: e.target.value })
                }
                className={fieldClass("descriptionOfGoods")}
              />
            </label>
          </FormSection>

          <FormSection step={3} title="Shipment and containers" description="Mode, containers and BL numbers.">
            <ImportJobShipmentBlock
              mode={getShipmentMode(form)}
              loadType={getLoadType(form)}
              containers={containers}
              containerSizes={containerSizes}
              containerTypes={containerTypes}
              errors={errors}
              fieldClass={fieldClass}
              readOnly={readOnly}
              onModeChange={(shipmentMode) => setForm({ ...form, shipmentMode })}
              onLoadTypeChange={(loadType) => setForm({ ...form, loadType })}
              onContainerChange={updateContainer}
              onAddContainer={() =>
                setForm({
                  ...form,
                  containers: [...containers, emptyContainer()],
                })
              }
              onRemoveContainer={(index) => {
                const items = containers.filter((_, i) => i !== index);
                setForm({
                  ...form,
                  containers: items.length ? items : [emptyContainer()],
                  containerNumber: items[0]?.containerNumber ?? "",
                });
              }}
              onContainerBlur={(index, value) => setContainerError(index, value)}
            >
              <ImportMblField
                mode={getShipmentMode(form)}
                mbl={form.mbl ?? ""}
                mblFiles={mblFiles}
                mblDocs={mblDocs}
                errors={errors}
                fieldClass={fieldClass}
                readOnly={readOnly}
                onMblChange={(value) => {
                  setForm({ ...form, mbl: value });
                  clearError("mbl");
                }}
                onMblFileChange={(file) => {
                  if (file) setMblFiles((current) => [...current, file]);
                }}
                onRemoveMblFile={(index) =>
                  setMblFiles((current) => current.filter((_, i) => i !== index))
                }
                onClearMblDoc={(url) => {
                  void deleteStorageFileByUrl(url);
                  setMblDocs((current) => current.filter((doc) => doc.url !== url));
                }}
              />
              <ImportHblField
                mode={getShipmentMode(form)}
                hblDrafts={hblDrafts}
                fieldClass={fieldClass}
                readOnly={readOnly}
                onHblChange={(index, next) => {
                  const items = [...hblDrafts];
                  items[index] = next;
                  setHblDrafts(items);
                }}
                onAddHbl={() =>
                  setHblDrafts((current) => [...current, { number: "", file: null }])
                }
                onRemoveHbl={(index) =>
                  setHblDrafts((current) => current.filter((_, i) => i !== index))
                }
                onClearHblFile={(index) => {
                  const items = [...hblDrafts];
                  void deleteStorageFileByUrl(items[index]?.existing?.url);
                  items[index] = { ...items[index], existing: undefined, file: null };
                  setHblDrafts(items);
                }}
              />
            </ImportJobShipmentBlock>
          </FormSection>

          <FormSection step={4} title="Documents" description="Supporting files for this job.">
            {existingOtherDocs.length > 0 && (
              <div className="space-y-2 rounded-xl border border-zinc-200 p-3">
                <p className="text-xs font-medium text-zinc-700">
                  Supporting documents
                </p>
                {existingOtherDocs.map((doc, index) => (
                  <div key={`${doc.url}-${index}`} className="flex items-center gap-2">
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block min-w-0 flex-1 truncate text-[12px] text-zinc-700 underline"
                    >
                      {doc.name || `Document ${index + 1}`}
                    </a>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = existingOtherDocs[index];
                          void deleteStorageFileByUrl(target?.url);
                          setExistingOtherDocs((current) =>
                            current.filter((_, i) => i !== index)
                          );
                        }}
                        className="rounded-lg border border-zinc-200 px-2 py-1 text-[12px] text-zinc-500"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {!readOnly && (
              <div className="space-y-2 rounded-xl border border-zinc-200 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-zinc-700">
                    Add other documents
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setOtherDocs([...otherDocs, { name: "", file: null }])
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-[12px] text-zinc-600"
                  >
                    <Plus size={12} />
                    Add Document
                  </button>
                </div>
                {otherDocs.map((doc, index) => (
                  <div key={index} className="space-y-1">
                    <div className="flex gap-2">
                      <input
                        value={doc.name}
                        placeholder="Document name"
                        onChange={(e) => {
                          const next = [...otherDocs];
                          next[index] = { ...next[index], name: e.target.value };
                          setOtherDocs(next);
                          clearError(`otherDocs.${index}`);
                        }}
                        className={fieldClass(`otherDocs.${index}`)}
                      />
                      {otherDocs.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setOtherDocs(otherDocs.filter((_, i) => i !== index))
                          }
                          className="rounded-lg border border-zinc-200 px-2 text-zinc-500"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                    <FileInputWithClip
                      onChange={(file) => {
                        const next = [...otherDocs];
                        next[index] = {
                          ...next[index],
                          file,
                        };
                        setOtherDocs(next);
                        clearError(`otherDocs.${index}`);
                      }}
                    />
                    {errors[`otherDocs.${index}`] && (
                      <span className="text-[12px] text-red-500">
                        {errors[`otherDocs.${index}`]}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </FormSection>

        </div>

        <DrawerFooter>
          <button
            type="button"
            onClick={onClose}
            className={SECONDARY_BUTTON_CLASS}
          >
            {readOnly ? "Close" : "Cancel"}
          </button>
          {!readOnly && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className={PRIMARY_BUTTON_CLASS}
            >
              {saving ? <BusyLabel>Saving...</BusyLabel> : "Save Changes"}
            </button>
          )}
        </DrawerFooter>
      </div>
    </>
  );
}

function DocumentSlot({
  label,
  doc,
  file,
  readOnly,
  onFileChange,
  onClearExisting,
}: {
  label: string;
  doc?: FreightForwardDocument;
  file: File | null;
  readOnly: boolean;
  onFileChange: (file: File | null) => void;
  onClearExisting: () => void;
}) {
  if (doc?.url) {
    return (
      <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2">
        <p className="text-[11px] uppercase tracking-wide text-zinc-500">
          {label}
        </p>
        <div className="mt-1 flex items-center gap-2">
          <a
            href={doc.url}
            target="_blank"
            rel="noreferrer"
            className="min-w-0 flex-1 truncate text-[12px] font-medium text-zinc-800 underline"
          >
            {doc.name || "View file"}
          </a>
          {!readOnly && (
            <button
              type="button"
              onClick={onClearExisting}
              className="shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"
              title="Remove document"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>
    );
  }

  if (readOnly) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-200 px-2.5 py-2 text-[12px] text-zinc-400">
        {label}: not uploaded
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <p className="text-[11px] uppercase tracking-wide text-zinc-500">
        {label}
      </p>
      <FileInputWithClip
        disabled={readOnly}
        onChange={onFileChange}
      />
      {file && (
        <p className="truncate text-[12px] text-zinc-600">{file.name}</p>
      )}
    </div>
  );
}
