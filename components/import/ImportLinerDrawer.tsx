"use client";

import { useEffect, useRef, useState } from "react";
import { PackagePlus, Plus, X } from "lucide-react";
import {
  DrawerFooter,
  DrawerHeader,
  FormSection,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from "@/components/shared/DrawerParts";
import FileInputWithClip from "@/components/import/FileInputWithClip";
import {
  HblDraft,
  ImportHblField,
  ImportJobShipmentBlock,
  ImportMblField,
} from "@/components/import/ImportJobShipmentBlock";
import { BlScanDone, BlScanning } from "@/components/import/BlScanStatus";
import {
  applyBlScan,
  applyHblScan,
  applyHouseBlNumber,
  type BlScan,
  canScanBl,
  consigneeOnly,
  describeBlScan,
  describeHblScan,
  houseBlOnly,
  learnFromJob,
  removeBlScan,
  removeHblScan,
  scanBl,
} from "@/lib/import/blScan";
import { createImportLinerJob } from "@/lib/freightForward/freightForward";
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
import { getKyc } from "@/lib/kyc/getKyc";
import { uploadDocument } from "@/lib/kyc/uploadDocument";
import { Cfs } from "@/types/cfs";
import { ConfigItem } from "@/types/configuration";
import {
  FreightContainer,
  FreightForwardDocument,
  FreightForwardFormData,
} from "@/types/freightForward";
import { Kyc } from "@/types/kyc";
import { Sez } from "@/types/sez";
import {
  getLoadType,
  getShipmentMode,
  serializeHblEntries,
} from "@/lib/import/hbl";
import { BusyLabel } from "@/components/shared/Loader";

type OtherDocDraft = {
  name: string;
  file: File | null;
};

type FileScan = {
  file: File;
  /** A house BL: only its number and consignee are used. */
  hbl: boolean;
  /** Missing while the file is still being read. */
  scan?: BlScan;
  error?: string;
};

type Props = {
  onClose: () => void;
  onSaved: () => void;
  username: string;
};

const SCANNED_FIELDS = new Set([
  "mbl",
  "blType",
  "tradeTerms",
  "vesselName",
  "voyageNo",
  "eta",
  "consignmentName",
  "descriptionOfGoods",
]);

const emptyForm = (): Partial<FreightForwardFormData> => ({
  consignmentName: "",
  clientName: "",
  tradeTerms: "",
  blType: "",
  mbl: "",
  hbl: "",
  shipmentMode: "sea",
  loadType: "lcl",
  hblEntries: [],
  vesselName: "",
  voyageNo: "",
  eta: "",
  locationType: "cfs",
  cfs: "",
  sez: "",
  containers: [emptyContainer()],
  containerNumber: "",
  status: "in_process",
  useForImport: true,
  createdFrom: "import",
});

export default function ImportLinerDrawer({
  onClose,
  onSaved,
  username,
}: Props) {
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [mblFiles, setMblFiles] = useState<File[]>([]);
  const [hblDrafts, setHblDrafts] = useState<HblDraft[]>([]);
  const [scans, setScans] = useState<FileScan[]>([]);
  /** Files being read; one taken out (skipped or removed) has its result ignored. */
  const activeScans = useRef(new Set<File>());
  const pendingScans = scans.filter((entry) => !entry.scan && !entry.error);
  const scanning = pendingScans.length > 0;
  const scanningMbl = pendingScans.some((entry) => !entry.hbl);
  const [otherDocs, setOtherDocs] = useState<OtherDocDraft[]>([
    { name: "", file: null },
  ]);

  const [cfsList, setCfsList] = useState<Cfs[]>([]);
  const [sezList, setSezList] = useState<Sez[]>([]);
  const [blTypes, setBlTypes] = useState<ConfigItem[]>([]);
  const [tradeTermsList, setTradeTermsList] = useState<ConfigItem[]>([]);
  const [containerSizes, setContainerSizes] = useState<ConfigItem[]>([]);
  const [containerTypes, setContainerTypes] = useState<ConfigItem[]>([]);
  const [vesselOptions, setVesselOptions] = useState<ConfigItem[]>([]);
  const [kycList, setKycList] = useState<Kyc[]>([]);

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

  /** Blank fields the scan may fill; they shimmer while it runs. */
  const isWaitingForScan = (key: string) => {
    if (key.startsWith("hbl.")) {
      const draft = hblDrafts[Number(key.slice(4))];
      return !draft?.number && pendingScans.some((entry) => entry.file === draft?.file);
    }
    if (!scanningMbl && key !== "consignmentName") return false;
    if (key === "location") return !form.cfs && !form.sez;
    if (key.startsWith("container")) {
      return !form.containers?.some((item) => item.containerNumber);
    }
    return SCANNED_FIELDS.has(key) && !form[key as keyof FreightForwardFormData];
  };

  const fieldClass = (key: string) =>
    `w-full rounded-xl border px-3 py-2 text-xs outline-none transition focus:ring-2 ${
      scanning && isWaitingForScan(key) ? "bl-scan-field " : ""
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

  const startScan = async (file: File, hbl = false) => {
    if (!canScanBl(file)) return;
    activeScans.current.add(file);
    setScans((current) => [...current, { file, hbl }]);
    let outcome: Omit<FileScan, "file" | "hbl">;
    try {
      const scan = await scanBl(file);
      outcome = { scan: hbl ? { ...scan, result: houseBlOnly(scan.result) } : scan };
    } catch (error) {
      console.error("scanBl", error);
      outcome = {
        error: error instanceof Error && error.message ? error.message : "Unable to read this file.",
      };
    }
    // Skipped or removed while it was being read.
    if (!activeScans.current.delete(file)) return;
    const result = outcome.scan?.result;
    if (result) {
      setForm((current) => applyBlScan(current, result));
      setHblDrafts((current) =>
        hbl ? applyHouseBlNumber(current, file, result) : applyHblScan(current, result)
      );
      setErrors((current) => {
        if (!hbl) return {};
        const next = { ...current };
        if (result.consignmentName) delete next.consignmentName;
        return next;
      });
    }
    setScans((current) =>
      current.map((entry) => (entry.file === file ? { ...entry, ...outcome } : entry))
    );
  };

  const dropScan = (file: File) => {
    activeScans.current.delete(file);
    setScans((current) => current.filter((entry) => entry.file !== file));
  };

  /** Take a file's scan away, with what it filled in. */
  const undoScan = (file: File) => {
    const undone = scans.find((entry) => entry.file === file);
    const result = undone?.scan?.result;
    if (result) {
      const others = scans.flatMap((entry) =>
        entry.file !== file && entry.scan ? [consigneeOnly(entry.scan.result)] : []
      );
      // Another attached BL may name the same consignee.
      setForm((current) => others.reduce(applyBlScan, removeBlScan(current, result)));
      if (!undone?.hbl) setHblDrafts((current) => removeHblScan(current, result));
    }
    dropScan(file);
  };

  const removeMblFile = (index: number) => {
    undoScan(mblFiles[index]);
    setMblFiles((current) => current.filter((_, i) => i !== index));
  };

  const renderScans = (hbl: boolean) =>
    scans
      .filter((entry) => entry.hbl === hbl)
      .map(({ file, scan, error }, index) => {
        if (scan) {
          const summary = hbl
            ? describeHblScan(
                form,
                hblDrafts.find((draft) => draft.file === file)?.number ?? "",
                scan.result
              )
            : describeBlScan(form, hblDrafts, scan.result);
          return <BlScanDone key={index} {...summary} />;
        }
        if (error) {
          return (
            <p key={index} className="text-[12px] text-amber-700">
              {file.name}: {error} Please fill in the details yourself.
            </p>
          );
        }
        return <BlScanning key={index} fileName={file.name} onSkip={() => dropScan(file)} />;
      });

  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.consignmentName?.trim()) {
      next.consignmentName = "Consignee is required.";
    }
    if (!form.mbl?.trim()) next.mbl = "MBL is required.";
    if (!mblFiles.length) next.mblFile = "MBL file is required.";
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
    if (!validate()) return;
    setSaving(true);
    try {
      const allowDuplicateMbl = readSessionProfile()?.allowDuplicateMbl === true;
      const duplicate = await findDuplicateBlConflict({
        allowDuplicateMbl,
        mbl: form.mbl,
        hblEntries: hblDrafts.map((draft) => ({ number: draft.number })),
      });
      if (duplicate) {
        setErrors({ form: duplicate });
        return;
      }

      const uploadedHbls = [];
      for (const draft of hblDrafts) {
        if (!draft.number.trim() && !draft.file) continue;
        const file = draft.file
          ? await uploadDocument(draft.file, "freight-forward/hbl")
          : undefined;
        uploadedHbls.push({ number: draft.number.trim(), file });
      }
      const hblPayload = serializeHblEntries(uploadedHbls);

      const mblDocs: FreightForwardDocument[] = [];
      for (const file of mblFiles) {
        const uploaded = await uploadDocument(file, "freight-forward/mbl");
        mblDocs.push({ name: file.name, url: uploaded.url });
      }
      const mblUrl = mblDocs[0];

      const otherDocuments: FreightForwardDocument[] = [];
      for (const draft of otherDocs) {
        if (!draft.name.trim() || !draft.file) continue;
        const uploaded = await uploadDocument(
          draft.file,
          "freight-forward/other-documents"
        );
        otherDocuments.push({
          name: draft.name.trim(),
          url: uploaded.url,
        });
      }

      const payload: FreightForwardFormData = {
        ...(form as FreightForwardFormData),
        consignmentName: form.consignmentName!.trim(),
        mbl: form.mbl!.trim(),
        voyageNo: form.voyageNo?.trim() ?? "",
        ...hblPayload,
        shipmentMode: getShipmentMode(form),
        loadType: getLoadType(form),
        containers:
          getShipmentMode(form) === "air"
            ? []
            : containers.map((item) => ({
                ...item,
                containerNumber: normalizeContainerNumber(item.containerNumber),
              })),
        containerNumber:
          getShipmentMode(form) === "air"
            ? ""
            : normalizeContainerNumber(containers[0]?.containerNumber),
        mblUrl,
        mblDocs,
        hblUrl: hblPayload.hblUrl,
        otherDocuments,
        useForImport: true,
        createdFrom: "import",
        status: "in_process",
        importMovementStatus: "pending",
        importDoStatus: "pending",
        importCompleted: false,
      };

      await createImportLinerJob(payload, username || "Unknown", {
        allowDuplicateMbl,
      });
      // Runs on after the form closes; a failure here must not affect the job.
      const learnedBy = username || "Unknown";
      for (const { file, scan, hbl } of scans) {
        if (!scan) continue;
        const draft = hblDrafts.find((item) => item.file === file);
        const saved = hbl
          ? { mbl: "", hblNumbers: draft ? [draft.number] : [], vesselName: "" }
          : {
              mbl: payload.mbl,
              hblNumbers: hblDrafts.map((item) => item.number),
              vesselName: payload.vesselName ?? "",
              voyageNo: payload.voyageNo ?? "",
            };
        void learnFromJob(scan, saved, learnedBy).catch((error) =>
          console.error("learnFromJob", error)
        );
      }
      onSaved();
      onClose();
    } catch (error) {
      console.error(error);
      setErrors({
        form:
          error instanceof Error
            ? error.message
            : "Unable to create Import job. Please try again.",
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
          icon={PackagePlus}
          eyebrow="Import"
          title="Add Import Job"
          subtitle="Shared with Freight Forward."
          onClose={onClose}
        />

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {errors.form && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
              {errors.form}
            </p>
          )}

          <FormSection step={1} title="Bill of Lading" description="Attach the BL and the details are filled for you.">
            <div className="space-y-2">
              <ImportMblField
                mode={getShipmentMode(form)}
                mbl={form.mbl ?? ""}
                mblFiles={mblFiles}
                errors={errors}
                fieldClass={fieldClass}
                requireMblFile
                onMblChange={(value) => {
                  setForm({ ...form, mbl: value });
                  clearError("mbl");
                }}
                onRemoveMblFile={removeMblFile}
                onMblFileChange={(file) => {
                  if (file) {
                    setMblFiles((current) => [...current, file]);
                    void startScan(file);
                  }
                  clearError("mblFile");
                }}
              />
              {!mblFiles.length && (
                <p className="text-[12px] text-zinc-400">
                  Attach the BL (PDF or image) and the details below are filled for you.
                </p>
              )}
              {renderScans(false)}
            </div>

            <ImportHblField
              mode={getShipmentMode(form)}
              hblDrafts={hblDrafts}
              fieldClass={fieldClass}
              onHblChange={(index, next) => {
                const items = [...hblDrafts];
                const previous = items[index].file;
                items[index] = next;
                if (next.file !== previous && previous) {
                  // A number read from the replaced file goes with it.
                  const read = scans.find((entry) => entry.file === previous)?.scan?.result;
                  if (read?.hblNumbers[0] === next.number) items[index] = { ...next, number: "" };
                  undoScan(previous);
                }
                setHblDrafts(items);
                if (next.file && next.file !== previous) void startScan(next.file, true);
              }}
              onAddHbl={() =>
                setHblDrafts((current) => [...current, { number: "", file: null }])
              }
              onRemoveHbl={(index) => {
                const { file } = hblDrafts[index];
                setHblDrafts((current) => current.filter((_, i) => i !== index));
                if (file) undoScan(file);
              }}
            />
            {renderScans(true)}
          </FormSection>

          <FormSection step={2} title="Job details" description="Reference, vessel, ETA and location.">
            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-zinc-700">Job No</span>
              <input
                disabled
                value="Auto by zone (HVS001 / JMF001 / NDR001…)"
                className={`${fieldClass("jobNumber")} cursor-not-allowed bg-zinc-100`}
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-zinc-700">BL Type</span>
                <select
                  value={form.blType ?? ""}
                  onChange={(e) => setForm({ ...form, blType: e.target.value })}
                  className={fieldClass("blType")}
                >
                  <option value="">Select</option>
                  {blTypes.map((item) => (
                    <option key={item.id} value={item.value}>
                      {item.value}
                    </option>
                  ))}
                </select>
              </label>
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
                  {tradeTermsList.map((item) => (
                    <option key={item.id} value={item.value}>
                      {item.value}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-zinc-700">Vessel</span>
                <ConfigTypeahead
                  value={form.vesselName ?? ""}
                  options={vesselOptions.map((item) => item.value)}
                  onChange={(value) => setForm({ ...form, vesselName: value })}
                  placeholder="Type vessel name"
                  className={fieldClass("vesselName")}
                />
              </label>
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-zinc-700">Voy No</span>
                <input
                  value={form.voyageNo ?? ""}
                  onChange={(e) => setForm({ ...form, voyageNo: e.target.value.toUpperCase() })}
                  placeholder="e.g. W048"
                  className={fieldClass("voyageNo")}
                />
              </label>
            </div>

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

            <div className="space-y-2 rounded-xl border border-zinc-200 p-3">
              <p className="text-xs font-medium text-zinc-700">
                Location <span className="text-red-500">*</span>
              </p>
              <div className="flex gap-3 text-xs">
                {(["cfs", "sez"] as const).map((type) => (
                  <label key={type} className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={form.locationType === type}
                      onChange={() =>
                        setForm({
                          ...form,
                          locationType: type,
                          cfs: "",
                          sez: "",
                        })
                      }
                    />
                    {type.toUpperCase()}
                  </label>
                ))}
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
                  {cfsList.map((item) => (
                    <option key={item.id} value={item.name}>
                      {item.name}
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
                  {sezList.map((item) => (
                    <option key={item.id} value={item.name}>
                      {item.name}
                    </option>
                  ))}
                </select>
              )}
              {errors.location && (
                <span className="text-[12px] text-red-500">{errors.location}</span>
              )}
            </div>
          </FormSection>

          <FormSection step={3} title="Parties and goods" description="Consignee, client and description.">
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
                  {kycList.map((item) => (
                    <option key={item.id} value={item.companyName}>
                      {item.companyName}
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
                onChange={(e) =>
                  setForm({ ...form, descriptionOfGoods: e.target.value })
                }
                className={fieldClass("descriptionOfGoods")}
              />
            </label>
          </FormSection>

          <FormSection step={4} title="Shipment and containers" description="Mode, load type and container details.">
            <ImportJobShipmentBlock
              mode={getShipmentMode(form)}
              loadType={getLoadType(form)}
              containers={containers}
              containerSizes={containerSizes}
              containerTypes={containerTypes}
              errors={errors}
              fieldClass={fieldClass}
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
            />
          </FormSection>

          <FormSection
            step={5}
            title="Documents"
            description="Other files for this job."
            action={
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
            }
          >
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
          </FormSection>
        </div>

        <DrawerFooter>
          <button
            type="button"
            onClick={onClose}
            className={SECONDARY_BUTTON_CLASS}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || scanning}
            onClick={() => void handleSave()}
            className={PRIMARY_BUTTON_CLASS}
          >
            {saving ? <BusyLabel>Saving...</BusyLabel> : scanning ? "Reading BL…" : "Create Import Job"}
          </button>
        </DrawerFooter>
      </div>
    </>
  );
}
