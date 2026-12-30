import { db } from "../firebase";
import {
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  orderBy,
  runTransaction,
  query,
  QueryConstraint,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  FreightForward,
  FreightForwardDocument,
  FreightForwardFormData,
  FreightForwardStatus,
  ImportAuditStamp,
  ImportAccountsBillingStatus,
  ImportAccountsPaymentStatus,
  ImportBoeChecklist,
  ImportBoeClearanceStatus,
  ImportBoeFilingStatus,
  ImportBoeOutDutyStatus,
  ImportBoeOutInwardOccStatus,
  ImportBooking,
  ImportCfsReachedStatus,
  ImportTTypeEntry,
  ImportInwardBoeEntry,
  ImportInOutContainerUnloading,
  ImportTruckDetail,
  ImportVehicleChange,
  ImportDoRemarkCategory,
  ImportDoStatus,
  ImportFreeRemark,
  ImportMovementStatus,
  ImportContainerTracking,
  ImportPortDirection,
  ImportRemarkSection,
  ImportYesNo,
  ImportWorkflowSection,
  ImportWorkflowTimelineEntry,
  INWARD_BOE_NO_REGEX,
  IMPORT_DO_REMARK_OPTIONS,
} from "@/types/freightForward";
import {
  hasNamedAttachment,
  normalizeAttachments,
} from "@/lib/import/attachments";
import { getContainersFromRecord } from "@/lib/freightForward/containers";
import { formatVesselVoyage } from "@/lib/freightForward/vessel";
import {
  ensureFreightForwardCounterSeeded,
  ensureImportCounterSeeded,
  formatFreightJobNumber,
  formatImportJobNumber,
  FREIGHT_COUNTER_DOC,
  getImportCounterDoc,
  getImportJobNumberPrefix,
  getImportJobPrefixForZone,
  IMPORT_JOB_NUMBER_PREFIX,
  isImportJobNumber,
} from "./generateJobNumber";
import { getCfsList } from "@/lib/cfs/cfs";
import { getSezList } from "@/lib/sez/sez";
import { computePipelineFlags } from "./pipelineFlags";
import { normalizeEtaSort } from "./etaSort";
import {
  getFreightForwardCardCountsFromServer,
  getFreightForwardPaginated,
  invalidateFreightForwardListCache,
} from "./paginatedList";
import {
  seedFreightForwardCountsDoc,
  syncFreightForwardCounts,
} from "./freightForwardCounts";
import { usesBalanceCardFilter } from "./statusBalance";
import { fetchAllImportLinerRecords, fetchAllFreightForwardRecords } from "./chunkedFetch";
import { buildFreightSearchIndex } from "./searchIndex";
import {
  canUpdateImportDo,
  getImportDoStatus,
  getImportMovementStatus,
  isImportDoCompleted,
  isImportLinerCompleted,
  isImportWorklistJob,
} from "@/lib/import/linerWorkflow";
import { getHblEntries, serializeHblEntries } from "@/lib/import/hbl";
import { getBoeCardDocs } from "@/lib/import/boeCards";
import { findDuplicateBlConflict } from "@/lib/import/uniqueBls";
import {
  isBoeChecklistAllItemsDone,
  isBoeChecklistComplete,
  isBoeIgmInwardDone,
  getImportInwardBoeCards,
  isImportBoeInCompleted,
} from "@/lib/import/boeInWorkflow";
import {
  getImportTruckDetails,
  getImportVehicleChanges,
  isImportTransportCompleted,
  isTransportReadyFromWhatsapp,
  isVehicleChangeComplete,
} from "@/lib/import/transportWorkflow";
import {
  bookingFromForm,
  findBookingIndex,
  validateBookingForm,
  type BookingForm,
} from "@/lib/import/bookingWorkflow";
import {
  getContainerTracking,
  needsPortTracking,
  summarizeContainerTracking,
} from "@/lib/import/portTracking";
import {
  canUnlockImportDutySection,
  canUnlockImportEwaySection,
  canUnlockImportTTypeSection,
  getImportBoeOutDutyStatus,
  isImportBoeOutDispatched,
  isImportBoeOutInwardOccDone,
  isImportTTypeBoeSaved,
  isImportTTypeSectionCompleted,
  getImportTTypeCards,
  isTTypeEntryCompleted,
  T_TYPE_CLEARANCE_VALUES,
} from "@/lib/import/boeOutWorkflow";
import { deleteStorageFileByUrl } from "@/lib/freightForward/deleteStorage";
import { col } from "@/lib/firebaseEnv";

const REF = () => collection(db, col("freightForward"));

/**
 * Only literal objects (`{}`) count. Firestore values — serverTimestamp(),
 * deleteField(), arrayUnion(), Timestamp, DocumentReference — are class
 * instances and must reach Firestore untouched; rebuilding them as plain maps
 * stored `{ _methodName: "serverTimestamp" }` instead of the real time.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Firestore rejects `undefined` at any depth (including inside arrays). */
function stripUndefinedDeep(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (value instanceof Timestamp || value instanceof Date) return value;
  if (Array.isArray(value)) {
    return value
      .map(stripUndefinedDeep)
      .filter((item) => item !== undefined);
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .map(([key, entry]) => [key, stripUndefinedDeep(entry)] as const)
        .filter(([, entry]) => entry !== undefined)
    );
  }
  return value;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return stripUndefinedDeep(obj) as Partial<T>;
}

export { usesBalanceCardFilter };
export {
  getFreightForwardPaginated,
  invalidateFreightForwardListCache,
  type FreightListPage,
  type FreightListRequest,
} from "./paginatedList";

// ── Card counts (server-side count queries or stats doc) ─────────────────
export async function getFreightForwardCardCounts() {
  const counted = await getFreightForwardCardCountsFromServer();
  // Keep stats doc aligned with FF-only jobs (IMP* never counted).
  void seedFreightForwardCountsDoc(counted).catch((error) => {
    console.warn("[freightForwardCounts] Auto-seed failed:", error);
  });
  return counted;
}

export { getFreightForwardCardCountsFromCounters } from "./freightForwardCounts";

// ── Client-side text search helper (used only when search is active) ───────
export async function getFreightForwardSearch({
  activeCard,
  etaFrom,
  etaTo,
  searchField,
  searchValue,
}: {
  activeCard?: import("./statusBalance").BalanceCardFilter | null;
  etaFrom?: string;
  etaTo?: string;
  searchField: string;
  searchValue: string;
}) {
  const result = await getFreightForwardPaginated({
    activeCard,
    etaFrom,
    etaTo,
    searchField,
    searchValue,
    sortKey: "eta",
    sortDir: "asc",
    pageSize: 2000,
    pageIndex: 0,
  });
  return result.items;
}

// ── Import job numbering (zone based) ─────────────────────────────────────

function sameZoneValue(a?: string | null, b?: string | null) {
  return (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
}

/** Resolve HVS / JMF / NDR (or legacy IMP) from the job's CFS / SEZ. */
async function resolveImportJobPrefix(
  record: Pick<FreightForward, "locationType" | "cfs" | "sez">
): Promise<string> {
  const locationType =
    record.locationType ?? (record.sez && !record.cfs ? "sez" : "cfs");
  const stored = (locationType === "sez" ? record.sez : record.cfs)?.trim() ?? "";
  if (!stored) return IMPORT_JOB_NUMBER_PREFIX;
  try {
    const list: { code?: string; name?: string }[] =
      locationType === "sez" ? await getSezList() : await getCfsList();
    const storedCode = stored.split(/\s*[-–|]\s*/)[0]?.trim() ?? stored;
    const match = list.find(
      (entry) =>
        sameZoneValue(entry.code, stored) ||
        sameZoneValue(entry.name, stored) ||
        sameZoneValue(entry.code, storedCode)
    );
    if (match) return getImportJobPrefixForZone(match.code, match.name);
  } catch {
    // Fall back to matching the stored value directly.
  }
  return getImportJobPrefixForZone(stored, stored);
}

/** Allocate the next number from a zone's Import counter. */
async function allocateImportJobNumber(prefix: string) {
  await ensureImportCounterSeeded(prefix);
  const counterRef = doc(db, col("counters"), getImportCounterDoc(prefix));
  return runTransaction(db, async (transaction) => {
    const counterSnap = await transaction.get(counterRef);
    const lastSeq = counterSnap.exists()
      ? (counterSnap.data().lastSeq as number)
      : 0;
    const next = lastSeq + 1;
    transaction.set(counterRef, { lastSeq: next }, { merge: true });
    return formatImportJobNumber(next, prefix);
  });
}

// ── CRUD ───────────────────────────────────────────────────────────────────
export async function createFreightForward(
  data: FreightForwardFormData,
  createdBy: string
) {
  await ensureFreightForwardCounterSeeded();

  const { jobNumber: _ignored, ...recordData } = data;
  const timeline = [
    {
      status: "in_process",
      updatedBy: createdBy,
      updatedAt: Timestamp.now(),
    },
  ];
  const flags = computePipelineFlags(timeline);
  const importDefaults = data.useForImport
    ? {
        useForImport: true,
        createdFrom: data.createdFrom ?? ("freight_forward" as const),
        importMovementStatus:
          data.importMovementStatus ?? ("pending" as const),
        importDoStatus: data.importDoStatus ?? ("pending" as const),
        importCompleted: false,
      }
    : {
        createdFrom: data.createdFrom ?? ("freight_forward" as const),
      };

  const newDocRef = doc(collection(db, col("freightForward")));
  const counterRef = doc(db, col("counters"), FREIGHT_COUNTER_DOC);
  const importPrefix = data.useForImport
    ? await resolveImportJobPrefix(recordData)
    : null;
  if (importPrefix) await ensureImportCounterSeeded(importPrefix);
  const importCounterRef = importPrefix
    ? doc(db, col("counters"), getImportCounterDoc(importPrefix))
    : null;
  let importJobNumber: string | undefined;

  const jobNumber = await runTransaction(db, async (transaction) => {
    const counterSnap = await transaction.get(counterRef);
    const importCounterSnap = importCounterRef
      ? await transaction.get(importCounterRef)
      : null;
    const lastSeq = counterSnap.exists() ? (counterSnap.data().lastSeq as number) : 0;
    const next = lastSeq + 1;
    const allocated = formatFreightJobNumber(next);

    transaction.set(counterRef, { lastSeq: next }, { merge: true });
    importJobNumber = undefined;
    if (importPrefix && importCounterRef) {
      const importLast = importCounterSnap?.exists()
        ? (importCounterSnap.data().lastSeq as number)
        : 0;
      importJobNumber = formatImportJobNumber(importLast + 1, importPrefix);
      transaction.set(importCounterRef, { lastSeq: importLast + 1 }, { merge: true });
    }
    transaction.set(
      newDocRef,
      stripUndefinedDeep({
        ...recordData,
        jobNumber: allocated,
        importJobNumber,
        etaSort: normalizeEtaSort(data.eta),
        ...flags,
        ...importDefaults,
        ...buildFreightSearchIndex({
          ...recordData,
          jobNumber: allocated,
          importJobNumber,
        }),
        status: data.status ?? "in_process",
        statusTimeline: timeline,
        createdBy,
        updatedBy: createdBy,
        isDeleted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }) as Record<string, unknown>
    );

    return allocated;
  });

  invalidateFreightForwardListCache();

  const createdRecord: FreightForward = {
    id: newDocRef.id,
    ...(stripUndefinedDeep({
      ...recordData,
      jobNumber,
      importJobNumber,
      etaSort: normalizeEtaSort(data.eta),
      ...flags,
      ...importDefaults,
      ...buildFreightSearchIndex({ ...recordData, jobNumber, importJobNumber }),
      status: data.status ?? "in_process",
      statusTimeline: timeline,
      createdBy,
      updatedBy: createdBy,
      isDeleted: false,
    }) as Omit<FreightForward, "id">),
  };
  await syncFreightForwardCounts(null, createdRecord);

  return { id: newDocRef.id, jobNumber };
}

/**
 * Creates an Import-originated job on the shared freightForward collection
 * with IMP001-style numbering. Listed only in the Import module.
 */
export async function createImportLinerJob(
  data: FreightForwardFormData,
  createdBy: string,
  options?: { allowDuplicateMbl?: boolean }
) {
  const duplicate = await findDuplicateBlConflict({
    allowDuplicateMbl: options?.allowDuplicateMbl,
    mbl: data.mbl,
    hbl: data.hbl,
    hblEntries: data.hblEntries,
  });
  if (duplicate) throw new Error(duplicate);

  const { jobNumber: _ignored, ...recordData } = data;
  const importPrefix = await resolveImportJobPrefix(recordData);
  await ensureImportCounterSeeded(importPrefix);
  const timeline = [
    {
      status: "in_process",
      updatedBy: createdBy,
      updatedAt: Timestamp.now(),
    },
  ];
  const flags = computePipelineFlags(timeline);
  const importDefaults = {
    useForImport: true,
    createdFrom: "import" as const,
    importMovementStatus:
      data.importMovementStatus ?? ("pending" as const),
    importDoStatus: data.importDoStatus ?? ("pending" as const),
    importCompleted: false,
  };

  const newDocRef = doc(collection(db, col("freightForward")));
  const counterRef = doc(db, col("counters"), getImportCounterDoc(importPrefix));

  const jobNumber = await runTransaction(db, async (transaction) => {
    const counterSnap = await transaction.get(counterRef);
    const lastSeq = counterSnap.exists()
      ? (counterSnap.data().lastSeq as number)
      : 0;
    const next = lastSeq + 1;
    const allocated = formatImportJobNumber(next, importPrefix);

    transaction.set(counterRef, { lastSeq: next }, { merge: true });
    transaction.set(
      newDocRef,
      stripUndefinedDeep({
        ...recordData,
        jobNumber: allocated,
        importJobNumber: allocated,
        etaSort: normalizeEtaSort(data.eta),
        ...flags,
        ...importDefaults,
        ...buildFreightSearchIndex({
          ...recordData,
          jobNumber: allocated,
          importJobNumber: allocated,
        }),
        status: data.status ?? "in_process",
        statusTimeline: timeline,
        createdBy,
        updatedBy: createdBy,
        isDeleted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }) as Record<string, unknown>
    );

    return allocated;
  });

  invalidateFreightForwardListCache();

  const createdRecord: FreightForward = {
    id: newDocRef.id,
    ...(stripUndefinedDeep({
      ...recordData,
      jobNumber,
      importJobNumber: jobNumber,
      etaSort: normalizeEtaSort(data.eta),
      ...flags,
      ...importDefaults,
      ...buildFreightSearchIndex({ ...recordData, jobNumber, importJobNumber: jobNumber }),
      status: data.status ?? "in_process",
      statusTimeline: timeline,
      createdBy,
      updatedBy: createdBy,
      isDeleted: false,
    }) as Omit<FreightForward, "id">),
  };
  await syncFreightForwardCounts(null, createdRecord);

  return { id: newDocRef.id, jobNumber };
}

export async function updateFreightForward(
  id: string,
  data: Partial<FreightForwardFormData>,
  updatedBy: string
) {
  const docRef = doc(db, col("freightForward"), id);
  const beforeSnap = await getDoc(docRef);
  const beforeRecord = beforeSnap.exists()
    ? ({ id: beforeSnap.id, ...(beforeSnap.data() as Omit<FreightForward, "id">) } as FreightForward)
    : null;

  if (
    data.mbl !== undefined ||
    data.hbl !== undefined ||
    data.hblEntries !== undefined
  ) {
    const creatingImport =
      data.createdFrom === "import" && beforeRecord?.createdFrom !== "import";
    if (creatingImport) {
      const duplicate = await findDuplicateBlConflict({
        mbl: data.mbl ?? beforeRecord?.mbl,
        hbl: data.hbl ?? beforeRecord?.hbl,
        hblEntries: data.hblEntries ?? beforeRecord?.hblEntries,
        excludeId: id,
      });
      if (duplicate) throw new Error(duplicate);
    }
  }

  const patch: Record<string, unknown> = {
    ...data,
    updatedBy,
    updatedAt: serverTimestamp(),
  };

  if (data.eta !== undefined) {
    patch.etaSort = normalizeEtaSort(data.eta);
  }

  if (data.useForImport === true && !beforeRecord?.useForImport) {
    patch.importMovementStatus = beforeRecord
      ? getImportMovementStatus(beforeRecord)
      : "pending";
    patch.importDoStatus = beforeRecord
      ? getImportDoStatus(beforeRecord)
      : "pending";
    patch.importCompleted = beforeRecord
      ? isImportLinerCompleted(beforeRecord)
      : false;
  }

  // Zone-based Import job number:
  // - assigned when an FF job is first enabled for Import
  // - re-assigned when the zone changes to one with a different prefix
  // Legacy jobs without an importJobNumber are left untouched.
  let nextImportJobNumber: string | undefined;
  let nextJobNumber: string | undefined;
  if (beforeRecord) {
    const merged: FreightForward = { ...beforeRecord, ...data };
    if (data.locationType === "cfs") merged.sez = undefined;
    if (data.locationType === "sez") merged.cfs = undefined;
    const zoneTouched =
      data.locationType !== undefined ||
      data.cfs !== undefined ||
      data.sez !== undefined;
    const currentImportNo = beforeRecord.importJobNumber?.trim();
    const enabling = data.useForImport === true && !beforeRecord.useForImport;
    if (merged.useForImport && enabling && !currentImportNo) {
      nextImportJobNumber = await allocateImportJobNumber(
        await resolveImportJobPrefix(merged)
      );
    } else if (merged.useForImport && currentImportNo && zoneTouched) {
      const prefix = await resolveImportJobPrefix(merged);
      if (getImportJobNumberPrefix(currentImportNo) !== prefix) {
        nextImportJobNumber = await allocateImportJobNumber(prefix);
      }
    }
    if (nextImportJobNumber) {
      patch.importJobNumber = nextImportJobNumber;
      // Import-created jobs use the Import number as their job number too.
      if (currentImportNo && beforeRecord.jobNumber === currentImportNo) {
        nextJobNumber = nextImportJobNumber;
        patch.jobNumber = nextImportJobNumber;
      }
    }
  }

  const mergedForSearch: FreightForward = {
    ...(beforeRecord ?? ({} as FreightForward)),
    ...data,
    jobNumber: nextJobNumber ?? data.jobNumber ?? beforeRecord?.jobNumber,
    importJobNumber: nextImportJobNumber ?? beforeRecord?.importJobNumber,
  };
  Object.assign(patch, buildFreightSearchIndex(mergedForSearch));

  const cleaned: Record<string, unknown> = stripUndefined(patch);
  if ("mblUrl" in data && !data.mblUrl) cleaned.mblUrl = deleteField();
  if ("hblUrl" in data && !data.hblUrl) cleaned.hblUrl = deleteField();

  // When switching CFS ↔ SEZ, clear the unused field. Omitting it leaves the
  // old value in Firestore, so view/list keep showing the previous location.
  // Apply deleteField after stripUndefined so the sentinel is not corrupted.
  if (data.locationType === "cfs") {
    cleaned.cfs = data.cfs ?? deleteField();
    cleaned.sez = deleteField();
  } else if (data.locationType === "sez") {
    cleaned.sez = data.sez ?? deleteField();
    cleaned.cfs = deleteField();
  }

  await updateDoc(docRef, cleaned);
  invalidateFreightForwardListCache();

  if (beforeRecord) {
    const afterRecord: FreightForward = {
      ...beforeRecord,
      ...data,
      ...(nextImportJobNumber ? { importJobNumber: nextImportJobNumber } : {}),
      ...(nextJobNumber ? { jobNumber: nextJobNumber } : {}),
      id,
      updatedBy,
    };
    if (data.eta !== undefined) {
      afterRecord.etaSort = normalizeEtaSort(data.eta);
    }
    if (data.locationType === "cfs") {
      afterRecord.cfs = data.cfs ?? beforeRecord.cfs;
      afterRecord.sez = undefined;
    } else if (data.locationType === "sez") {
      afterRecord.sez = data.sez ?? beforeRecord.sez;
      afterRecord.cfs = undefined;
    }
    await syncFreightForwardCounts(beforeRecord, afterRecord);
  }
}

export async function updateWorkflowStatus(
  id: string,
  nextStatus: FreightForwardStatus,
  updatedBy: string
) {
  const docRef = doc(db, col("freightForward"), id);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return;

  const beforeRecord = {
    id: snap.id,
    ...(snap.data() as Omit<FreightForward, "id">),
  } as FreightForward;

  const existing = snap.data();
  const newEntry = {
    status: nextStatus,
    updatedBy,
    updatedAt: Timestamp.now(),
  };
  const timeline = [...(existing.statusTimeline ?? []), newEntry];
  const flags = computePipelineFlags(timeline);
  const shouldSyncImportMovement =
    nextStatus === "momentum" &&
    beforeRecord.useForImport &&
    getImportMovementStatus(beforeRecord) !== "completed";
  const importEntry = shouldSyncImportMovement
    ? {
        section: "movement" as const,
        status: "completed" as const,
        updatedBy,
        updatedAt: Timestamp.now(),
      }
    : null;
  const importPatch = shouldSyncImportMovement
    ? {
        importMovementStatus: "completed" as const,
        importCompleted: isImportDoCompleted(beforeRecord),
        ...(importEntry
          ? { importWorkflowTimeline: arrayUnion(importEntry) }
          : {}),
      }
    : {};

  await updateDoc(docRef, {
    status: nextStatus,
    updatedBy,
    updatedAt: serverTimestamp(),
    ...flags,
    ...importPatch,
    statusTimeline: arrayUnion(newEntry),
  });
  invalidateFreightForwardListCache();

  const afterRecord: FreightForward = {
    ...beforeRecord,
    status: nextStatus,
    statusTimeline: timeline,
    updatedBy,
    ...flags,
    ...(shouldSyncImportMovement
      ? {
          importMovementStatus: "completed" as const,
          importCompleted: isImportDoCompleted(beforeRecord),
          importWorkflowTimeline: importEntry
            ? [...(beforeRecord.importWorkflowTimeline ?? []), importEntry]
            : beforeRecord.importWorkflowTimeline,
        }
      : {}),
  };
  await syncFreightForwardCounts(beforeRecord, afterRecord);
}

export async function getFreightForwardById(id: string) {
  const snap = await getDoc(doc(db, col("freightForward"), id));
  if (!snap.exists()) return null;
  const item = {
    id: snap.id,
    ...(snap.data() as Omit<FreightForward, "id">),
  } as FreightForward;
  const flags = computePipelineFlags(item.statusTimeline);
  const drifted =
    item.pendingMomentum !== flags.pendingMomentum ||
    item.pendingSplitManifest !== flags.pendingSplitManifest ||
    item.pendingBilling !== flags.pendingBilling ||
    item.pendingReceivable !== flags.pendingReceivable ||
    item.pendingPayable !== flags.pendingPayable ||
    item.workflowCompleted !== flags.workflowCompleted;

  if (drifted) {
    await updateDoc(doc(db, col("freightForward"), id), flags);
    invalidateFreightForwardListCache();
  }

  return { ...item, ...flags };
}

export async function getImportLinerRecords() {
  const records = await fetchAllImportLinerRecords();
  return records.sort((a, b) => {
    const etaCompare = normalizeEtaSort(a.eta).localeCompare(
      normalizeEtaSort(b.eta)
    );
    return etaCompare || (a.jobNumber ?? "").localeCompare(b.jobNumber ?? "");
  });
}

type ImportLinerStatus =
  | ImportMovementStatus
  | ImportDoStatus;

function isValidImportStatus(
  section: ImportWorkflowSection,
  status: ImportLinerStatus
) {
  if (section === "movement") {
    return ["pending", "accepted", "completed"].includes(status);
  }
  return ["pending", "received", "eod", "completed"].includes(status);
}

/**
 * Updates an Import Liner stage on the shared Freight Forward document.
 * Movement=completed also completes the FF Movement stage, preserving one source of truth.
 */
export async function updateImportLinerStage(
  id: string,
  section: ImportWorkflowSection,
  status: ImportLinerStatus,
  updatedBy: string,
  doDates?: {
    importDoEmptyValidity: string;
    importDoPostValidity: string;
    importDoPlaceOfDelivery?: string;
  }
) {
  if (!isValidImportStatus(section, status)) {
    throw new Error(`Invalid ${section} status: ${status}`);
  }

  const docRef = doc(db, col("freightForward"), id);
  const result = await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(docRef);
    if (!snap.exists()) throw new Error("Freight Forward job not found.");

    const before = {
      id: snap.id,
      ...(snap.data() as Omit<FreightForward, "id">),
    } as FreightForward;
    if (!before.useForImport || before.isDeleted) {
      throw new Error("This job is not active in Import Liner.");
    }

    const movementBefore = getImportMovementStatus(before);
    const doBefore = getImportDoStatus(before);
    const currentStatus = section === "movement" ? movementBefore : doBefore;

    if (currentStatus === status) {
      return { before, after: before };
    }

    if (section === "do" && !canUpdateImportDo(before)) {
      throw new Error("Complete Movement before updating DO.");
    }

    if (section === "do" && status === "received") {
      const emptyValidity = doDates?.importDoEmptyValidity?.trim().slice(0, 10);
      const postValidity = doDates?.importDoPostValidity?.trim().slice(0, 10);
      const place = doDates?.importDoPlaceOfDelivery?.trim();
      if (!emptyValidity || !postValidity) {
        throw new Error("Empty validity and Port validity dates are required.");
      }
      if (!place) {
        throw new Error("Place of delivery is required.");
      }
      if (
        !hasNamedAttachment(before.importDoEmptyAttachment) ||
        !hasNamedAttachment(before.importDoPortAttachment)
      ) {
        throw new Error("Upload Empty and Port attachments before Received.");
      }
    }
    if (section === "do" && status === "completed") {
      const ready =
        doBefore === "received" ||
        doBefore === "eod" ||
        doBefore === "completed";
      if (!ready) {
        throw new Error("Mark DO Received before Completed.");
      }
      if (!hasNamedAttachment(before.importDoInvoiceAttachment)) {
        throw new Error("Upload the DO invoice file before Completing DO.");
      }
    }

    const now = Timestamp.now();
    const importEntry =
      section === "movement"
        ? {
            section: "movement" as const,
            status: status as ImportMovementStatus,
            updatedBy,
            updatedAt: now,
          }
        : {
            section: "do" as const,
            status: status as ImportDoStatus,
            updatedBy,
            updatedAt: now,
          };
    const nextMovement =
      section === "movement" ? (status as ImportMovementStatus) : movementBefore;
    let nextDo = section === "do" ? (status as ImportDoStatus) : doBefore;
    const importEntries: ImportWorkflowTimelineEntry[] = [importEntry];

    if (
      section === "movement" &&
      nextMovement !== "completed" &&
      nextDo !== "pending"
    ) {
      nextDo = "pending";
      importEntries.push({
        section: "do",
        status: "pending",
        updatedBy,
        updatedAt: now,
      });
    }

    const importCompleted =
      nextMovement === "completed" &&
      (nextDo === "received" || nextDo === "eod" || nextDo === "completed");

    const patch: Record<string, unknown> = {
      importMovementStatus: nextMovement,
      importDoStatus: nextDo,
      importCompleted,
      importWorkflowTimeline: [
        ...(before.importWorkflowTimeline ?? []),
        ...importEntries,
      ],
      updatedBy,
      updatedAt: serverTimestamp(),
    };

    if (section === "do" && status === "received") {
      patch.importDoEmptyValidity = doDates!.importDoEmptyValidity
        .trim()
        .slice(0, 10);
      patch.importDoPostValidity = doDates!.importDoPostValidity
        .trim()
        .slice(0, 10);
      patch.importDoPlaceOfDelivery =
        doDates!.importDoPlaceOfDelivery?.trim() ?? "";
    } else if (section === "do" && status === "pending") {
      patch.importDoEmptyValidity = deleteField();
      patch.importDoPostValidity = deleteField();
      patch.importDoPlaceOfDelivery = deleteField();
    } else if (section === "movement" && nextMovement !== "completed") {
      if (nextDo === "pending") {
        patch.importDoEmptyValidity = deleteField();
        patch.importDoPostValidity = deleteField();
      }
    }

    let nextTimeline = before.statusTimeline ?? [];
    if (section === "movement") {
      if (
        status === "completed" &&
        !nextTimeline.some((entry) => entry.status === "momentum")
      ) {
        nextTimeline = [
          ...nextTimeline,
          {
            status: "momentum" as const,
            updatedBy,
            updatedAt: now,
          },
        ];
      } else if (status !== "completed") {
        nextTimeline = nextTimeline.filter((entry) => entry.status !== "momentum");
      }

      const latestFreightStatus =
        nextTimeline.length > 0
          ? (nextTimeline[nextTimeline.length - 1].status as FreightForwardStatus)
          : ("in_process" as const);
      Object.assign(patch, computePipelineFlags(nextTimeline), {
        status:
          status === "completed" && before.status === "in_process"
            ? "momentum"
            : status !== "completed" && before.status === "momentum"
              ? latestFreightStatus
              : before.status,
        statusTimeline: nextTimeline,
      });
    }

    transaction.update(docRef, patch);

    const after: FreightForward = {
      ...before,
      importMovementStatus: nextMovement,
      importDoStatus: nextDo,
      importCompleted,
      importWorkflowTimeline: [
        ...(before.importWorkflowTimeline ?? []),
        ...importEntries,
      ],
      updatedBy,
      status: (patch.status as FreightForwardStatus | undefined) ?? before.status,
      statusTimeline: nextTimeline,
      ...computePipelineFlags(nextTimeline),
    };
    if (section === "do" && status === "received") {
      after.importDoEmptyValidity = doDates!.importDoEmptyValidity
        .trim()
        .slice(0, 10);
      after.importDoPostValidity = doDates!.importDoPostValidity
        .trim()
        .slice(0, 10);
    } else if (nextDo === "pending") {
      after.importDoEmptyValidity = undefined;
      after.importDoPostValidity = undefined;
    }
    return { before, after };
  });

  invalidateFreightForwardListCache();
  if (result.before !== result.after) {
    await syncFreightForwardCounts(result.before, result.after);
  }
  return result.after;
}

export async function updateImportLinerRemark(
  id: string,
  section: ImportWorkflowSection,
  remark: string,
  updatedBy: string
) {
  const docRef = doc(db, col("freightForward"), id);
  const snap = await getDoc(docRef);
  if (!snap.exists()) throw new Error("Freight Forward job not found.");

  const before = {
    id: snap.id,
    ...(snap.data() as Omit<FreightForward, "id">),
  } as FreightForward;
  if (!before.useForImport || before.isDeleted) {
    throw new Error("This job is not active in Import Liner.");
  }

  const field =
    section === "movement"
      ? "importMovementRemark"
      : "importDoRemark";
  const auditField =
    section === "movement"
      ? "importMovementRemarkAudit"
      : null;

  const trimmed = remark.trim();
  const patch: Record<string, unknown> = {
    [field]: trimmed,
    updatedBy,
    updatedAt: serverTimestamp(),
  };
  if (auditField) {
    patch[auditField] = {
      remark: trimmed,
      updatedBy,
      updatedAt: Timestamp.now(),
    };
  }

  await updateDoc(docRef, patch);
  invalidateFreightForwardListCache();

  return {
    ...before,
    [field]: trimmed,
    ...(auditField ? { [auditField]: patch[auditField] } : {}),
    updatedBy,
  } as FreightForward;
}

export async function addImportDoRemark(
  id: string,
  category: ImportDoRemarkCategory,
  updatedBy: string
) {
  const option = IMPORT_DO_REMARK_OPTIONS.find((entry) => entry.value === category);
  if (!option) throw new Error("Invalid DO remark type.");

  const { docRef, before } = await loadActiveImportJob(id);
  const entry = {
    category,
    label: option.label,
    updatedBy,
    updatedAt: Timestamp.now(),
  };

  await updateDoc(docRef, {
    importDoRemarks: arrayUnion(entry),
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  return {
    ...before,
    importDoRemarks: [...(before.importDoRemarks ?? []), entry],
    updatedBy,
  } as FreightForward;
}

async function loadActiveImportJob(id: string) {
  const docRef = doc(db, col("freightForward"), id);
  const snap = await getDoc(docRef);
  if (!snap.exists()) throw new Error("Freight Forward job not found.");
  const before = {
    id: snap.id,
    ...(snap.data() as Omit<FreightForward, "id">),
  } as FreightForward;
  if (!before.useForImport || before.isDeleted) {
    throw new Error("This job is not active in Import.");
  }
  return { docRef, before };
}

function stamp(updatedBy: string): ImportAuditStamp {
  return { updatedBy, updatedAt: Timestamp.now() };
}

export async function updateImportBoeChecklist(
  id: string,
  checklist: ImportBoeChecklist,
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);

  const next: ImportBoeChecklist = {
    docReceived: !!checklist.docReceived,
    checklist: !!checklist.checklist,
    clientConfirmation: !!checklist.clientConfirmation,
    igmInward: !!checklist.igmInward,
    customsConfirmation: !!checklist.customsConfirmation,
  };
  const complete = isBoeChecklistComplete({
    ...before,
    importBoeChecklist: next,
  });
  if (next.igmInward && !before.importBoeChecklist?.igmInward && !complete) {
    throw new Error("Tick Checklist before marking IGM inward.");
  }
  const allItemsDone = isBoeChecklistAllItemsDone({
    ...before,
    importBoeChecklist: next,
  });
  const audit = allItemsDone ? stamp(updatedBy) : before.importBoeChecklistAudit;
  const igmInwardChanged = next.igmInward !== !!before.importBoeChecklist?.igmInward;
  const igmInwardAudit = igmInwardChanged
    ? next.igmInward
      ? stamp(updatedBy)
      : undefined
    : before.importBoeIgmInwardAudit;
  const checkedAt = {
    ...(before.importBoeChecklistCheckedAt ?? {}),
  };
  const checkedBy: Partial<Record<keyof ImportBoeChecklist, string>> = {
    ...(before.importBoeChecklistCheckedBy ?? {}),
  };
  (Object.keys(next) as (keyof ImportBoeChecklist)[]).forEach((key) => {
    if (next[key] && !before.importBoeChecklist?.[key]) {
      checkedAt[key] = Timestamp.now();
      checkedBy[key] = updatedBy;
    }
    if (!next[key]) {
      delete checkedAt[key];
      delete checkedBy[key];
    }
  });

  await updateDoc(docRef, {
    importBoeChecklist: next,
    importBoeChecklistCheckedAt: checkedAt,
    importBoeChecklistCheckedBy: checkedBy,
    ...(audit ? { importBoeChecklistAudit: audit } : {}),
    ...(igmInwardChanged
      ? { importBoeIgmInwardAudit: igmInwardAudit ?? deleteField() }
      : {}),
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  return {
    ...before,
    importBoeChecklist: next,
    importBoeChecklistCheckedAt: checkedAt,
    importBoeChecklistCheckedBy: checkedBy,
    importBoeChecklistAudit: audit,
    importBoeIgmInwardAudit: igmInwardAudit,
    updatedBy,
  } as FreightForward;
}

export async function updateImportBoeFiling(
  id: string,
  filingStatus: ImportBoeFilingStatus,
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  if (!isBoeChecklistAllItemsDone(before)) {
    throw new Error("Tick all checklist items before updating BOE status.");
  }
  if (!isBoeIgmInwardDone(before)) {
    throw new Error("Mark IGM inward before updating BOE status.");
  }

  const audit = stamp(updatedBy);
  const patch: Record<string, unknown> = {
    importBoeFilingStatus: filingStatus,
    importBoeFilingAudit: audit,
    updatedBy,
    updatedAt: serverTimestamp(),
  };
  // Un-filing reopens the inward BOE cards so they can be completed again.
  const reopened =
    filingStatus !== "filed"
      ? before.importInwardBoeEntries?.map((entry) => ({ ...entry, completed: false }))
      : undefined;
  if (filingStatus !== "filed") {
    patch.importBoeInCompleted = false;
    if (reopened) patch.importInwardBoeEntries = reopened;
  }

  await updateDoc(docRef, patch);
  invalidateFreightForwardListCache();

  return {
    ...before,
    importBoeFilingStatus: filingStatus,
    importBoeFilingAudit: audit,
    ...(reopened ? { importInwardBoeEntries: reopened } : {}),
    importBoeInCompleted:
      filingStatus === "filed" ? before.importBoeInCompleted : false,
    updatedBy,
  } as FreightForward;
}

/** Saves one HBL's inward BOE. The job completes only when every HBL's is RMS or OOC. */
export async function saveImportBoeInInward(
  id: string,
  data: {
    cardId: string;
    inwardBoeNo: string;
    inwardBoeDate: string;
    importBoeClearanceStatus: ImportBoeClearanceStatus;
  },
  updatedBy: string,
  options?: { allowCompletedEdit?: boolean }
) {
  const { docRef, before } = await loadActiveImportJob(id);
  if (!isBoeChecklistAllItemsDone(before)) {
    throw new Error("Tick all checklist items before saving inward BOE.");
  }
  if (!isBoeIgmInwardDone(before)) {
    throw new Error("Mark IGM inward before saving inward BOE.");
  }
  if (before.importBoeFilingStatus !== "filed") {
    throw new Error("Mark BOE as Filed before saving inward BOE.");
  }

  const cards = getImportInwardBoeCards(before);
  const index = cards.findIndex((card) => card.id === data.cardId);
  if (index < 0) {
    throw new Error("This HBL has changed. Reopen the job and try again.");
  }
  if (
    (before.importBoeInCompleted || cards[index].completed) &&
    !options?.allowCompletedEdit
  ) {
    throw new Error("This inward BOE is already completed.");
  }

  const boeNo = data.inwardBoeNo.trim();
  if (!INWARD_BOE_NO_REGEX.test(boeNo)) {
    throw new Error("Inward No must be 7 digits.");
  }
  const boeDate = data.inwardBoeDate.trim().slice(0, 10);
  if (!boeDate) throw new Error("Date is required.");
  const clearance = data.importBoeClearanceStatus;
  if (!["rms", "open", "ooc"].includes(clearance)) {
    throw new Error("Select RMS, Open, or OOC.");
  }
  const cardDone = clearance !== "open";
  if (
    cardDone &&
    !getBoeCardDocs(before.importInwardBoeAttachment, data.cardId, index === 0).length
  ) {
    throw new Error("Upload the Z type BE attachment before Complete.");
  }

  const saveAudit = stamp(updatedBy);
  cards[index] = {
    ...cards[index],
    boeNo,
    boeDate,
    clearance,
    completed: cardDone,
    savedBy: updatedBy,
    savedAt: Timestamp.now(),
  };

  const entered = cards.filter((card) => card.boeNo);
  const complete = cards.every((card) => card.completed);
  const allOoc = complete && cards.every((card) => card.clearance === "ooc");
  const inwardBoeNos = entered.map((card) => card.boeNo);
  const inwardBoeNo = inwardBoeNos.join(", ");
  const inwardBoeDate = entered.map((card) => card.boeDate).sort().at(-1) ?? "";
  const summaryClearance: ImportBoeClearanceStatus = entered.some(
    (card) => card.clearance === "open"
  )
    ? "open"
    : allOoc
      ? "ooc"
      : "rms";
  const entries = stripUndefinedDeep(cards) as ImportInwardBoeEntry[];

  const patch: Record<string, unknown> = {
    importInwardBoeEntries: entries,
    inwardBoeNo,
    inwardBoeNos,
    inwardBoeDate,
    importBoeClearanceStatus: summaryClearance,
    importBoeInCompleted: complete,
    ...buildFreightSearchIndex({ ...before, inwardBoeNo }),
    updatedBy,
    updatedAt: serverTimestamp(),
  };
  if (complete) {
    patch.importBoeInCompleteAudit = saveAudit;
    patch.importBoeInInwardSaveAudit = deleteField();
  } else {
    patch.importBoeInInwardSaveAudit = saveAudit;
    patch.importBoeInCompleteAudit = deleteField();
  }
  // The truck details already came by WhatsApp and only waited for Z type BE.
  const transportDone =
    complete && !isImportTransportCompleted(before) && isTransportReadyFromWhatsapp(before)
      ? { importTransportCompleted: true, importTransportCompleteAudit: stamp("WhatsApp") }
      : {};
  Object.assign(patch, transportDone);
  patch.importBoeInOocCompleted = allOoc ? true : deleteField();
  patch.importBoeInOocCompleteAudit = allOoc ? saveAudit : deleteField();

  await updateDoc(docRef, patch);
  invalidateFreightForwardListCache();

  return {
    ...before,
    importInwardBoeEntries: entries,
    inwardBoeNo,
    inwardBoeNos,
    inwardBoeDate,
    importBoeClearanceStatus: summaryClearance,
    importBoeInCompleted: complete,
    importBoeInCompleteAudit: complete ? saveAudit : undefined,
    importBoeInInwardSaveAudit: complete ? undefined : saveAudit,
    importBoeInOocCompleted: allOoc ? true : undefined,
    ...transportDone,
    importBoeInOocCompleteAudit: allOoc ? saveAudit : undefined,
    updatedBy,
  } as FreightForward;
}

export async function completeImportBoeIn(
  id: string,
  data: {
    cardId: string;
    inwardBoeNo: string;
    inwardBoeDate: string;
    importBoeClearanceStatus: ImportBoeClearanceStatus;
  },
  updatedBy: string,
  options?: { allowCompletedEdit?: boolean }
) {
  if (
    data.importBoeClearanceStatus !== "rms" &&
    data.importBoeClearanceStatus !== "ooc"
  ) {
    throw new Error("Use Save for Open status. Complete is for RMS or OOC.");
  }
  return saveImportBoeInInward(id, data, updatedBy, options);
}

export async function revertImportBoeInAdmin(
  id: string,
  section: "checklist" | "filing" | "inward",
  updatedBy: string,
  isAdmin: boolean
) {
  if (!isAdmin) throw new Error("Admin access required.");

  const { docRef, before } = await loadActiveImportJob(id);
  const patch: Record<string, unknown> = {
    updatedBy,
    updatedAt: serverTimestamp(),
  };

  if (section === "checklist") {
    patch.importBoeChecklist = {
      docReceived: false,
      checklist: false,
      clientConfirmation: false,
      igmInward: false,
      customsConfirmation: false,
    };
    patch.importBoeChecklistAudit = deleteField();
    patch.importBoeIgmInwardAudit = deleteField();
    patch.importBoeChecklistCheckedAt = deleteField();
    patch.importBoeChecklistCheckedBy = deleteField();
    patch.importZtypeOtherAttachments = deleteField();
    patch.importBoeFilingStatus = "unfiled";
    patch.importBoeFilingAudit = deleteField();
    patch.importInwardBoeEntries = deleteField();
    patch.inwardBoeNo = deleteField();
    patch.inwardBoeNos = deleteField();
    patch.inwardBoeDate = deleteField();
    patch.importBoeClearanceStatus = deleteField();
    patch.importBoeInCompleted = false;
    patch.importBoeInCompleteAudit = deleteField();
    patch.importBoeInInwardSaveAudit = deleteField();
  } else if (section === "filing") {
    patch.importBoeFilingStatus = "unfiled";
    patch.importBoeFilingAudit = deleteField();
    patch.importInwardBoeEntries = deleteField();
    patch.inwardBoeNo = deleteField();
    patch.inwardBoeNos = deleteField();
    patch.inwardBoeDate = deleteField();
    patch.importBoeClearanceStatus = deleteField();
    patch.importBoeInCompleted = false;
    patch.importBoeInCompleteAudit = deleteField();
    patch.importBoeInInwardSaveAudit = deleteField();
  } else {
    patch.importInwardBoeEntries = deleteField();
    patch.inwardBoeNo = deleteField();
    patch.inwardBoeNos = deleteField();
    patch.inwardBoeDate = deleteField();
    patch.importBoeClearanceStatus = deleteField();
    patch.importBoeInCompleted = false;
    patch.importBoeInCompleteAudit = deleteField();
    patch.importBoeInInwardSaveAudit = deleteField();
  }

  await updateDoc(docRef, patch);
  invalidateFreightForwardListCache();

  const refreshed = await getDoc(docRef);
  return {
    id: refreshed.id,
    ...(refreshed.data() as Omit<FreightForward, "id">),
  } as FreightForward;
}

/** Port or CFS status of one container; an empty value clears it. */
export async function updateImportContainerTracking(
  id: string,
  container: { index: number; containerNumber: string },
  change: { portDirection: ImportPortDirection | "" } | { cfsReached: ImportCfsReachedStatus | "" },
  updatedBy: string
) {
  const { docRef } = await loadActiveImportJob(id);
  const audit = stamp(updatedBy);
  // In a transaction: the port out lookup writes the same list.
  const updated = await runTransaction(db, async (transaction) => {
    const before = {
      id,
      ...(await transaction.get(docRef)).data(),
    } as FreightForward;
    if (!isImportBoeInCompleted(before)) {
      throw new Error("Complete BOE In before updating transport tracking.");
    }
    const rows = getContainerTracking(before);
    if (rows[container.index]?.containerNumber !== container.containerNumber) {
      throw new Error("The containers of this job have changed. Please try again.");
    }
    rows[container.index] = {
      ...rows[container.index],
      ...("portDirection" in change
        ? { portDirection: change.portDirection || undefined, portDirectionAudit: audit }
        : { cfsReached: change.cfsReached || undefined, cfsReachedAudit: audit }),
    };
    const { importPortDirection, importCfsReached } = summarizeContainerTracking(rows);
    const importContainerTracking = rows.map(
      (row) => stripUndefinedDeep(row) as ImportContainerTracking
    );
    const jobAudit =
      "portDirection" in change
        ? { importPortDirectionAudit: audit }
        : { importCfsReachedAudit: audit };
    transaction.update(docRef, {
      importContainerTracking,
      importPortDirection: importPortDirection ?? deleteField(),
      importCfsReached: importCfsReached ?? deleteField(),
      ...jobAudit,
      updatedBy,
      updatedAt: serverTimestamp(),
    });
    return {
      ...before,
      importContainerTracking,
      importPortDirection,
      importCfsReached,
      ...jobAudit,
      updatedBy,
    } as FreightForward;
  });
  invalidateFreightForwardListCache();
  return updated;
}

function normalizeOneTruck(
  data: ImportTruckDetail,
  requireComplete: boolean,
  index: number
): ImportTruckDetail {
  const importVehicleNo = (data.importVehicleNo ?? "").trim();
  const importDriverName = (data.importDriverName ?? "").trim();
  const importDriverPhone = (data.importDriverPhone ?? "").trim();
  const importTransporter = (data.importTransporter ?? "").trim();
  const importScanningEnabled = data.importScanningEnabled ?? false;
  const importScanningResult = importScanningEnabled
    ? data.importScanningResult === "clean" || data.importScanningResult === "mismatch"
      ? data.importScanningResult
      : undefined
    : undefined;

  const stashYes = data.importTruckStash === true;
  const stashAttachments = normalizeAttachments(data.importTruckStashAttachment);
  const label = `Truck ${index + 1}`;

  if (stashYes && !stashAttachments.length) {
    throw new Error(`${label}: Upload stash attachment before saving.`);
  }

  if (requireComplete) {
    if (!importTransporter) throw new Error(`${label}: Transporter is required.`);
    if (!importVehicleNo) throw new Error(`${label}: Vehicle No is required.`);
    if (!importDriverName) throw new Error(`${label}: Driver name is required.`);
    if (!importDriverPhone) throw new Error(`${label}: Phone number is required.`);
  }

  const truck: ImportTruckDetail = {
    containerNumber: data.containerNumber ?? "",
    importRoute: (data.importRoute ?? "").trim(),
    importTransporter,
    importTruckStash: stashYes,
    importVehicleNo,
    importDriverName,
    importDriverPhone,
    importPickupDate: (data.importPickupDate ?? "").trim().slice(0, 10),
    importScanningEnabled,
  };
  if (stashAttachments.length) {
    truck.importTruckStashAttachment = stashAttachments;
  }
  if (importScanningResult) {
    truck.importScanningResult = importScanningResult;
  }
  return truck;
}

function trucksToLegacyPatch(trucks: ImportTruckDetail[]) {
  const first = trucks[0] ?? {};
  return {
    importTruckDetails: trucks.map(
      (truck) => stripUndefinedDeep(truck) as ImportTruckDetail
    ),
    importTransporter: first.importTransporter ?? "",
    importTruckStash: first.importTruckStash ?? false,
    importVehicleNo: first.importVehicleNo ?? "",
    importDriverName: first.importDriverName ?? "",
    importDriverPhone: first.importDriverPhone ?? "",
    importScanningEnabled: first.importScanningEnabled ?? false,
    importScanningResult: first.importScanningResult,
  };
}

/** Starts the port out lookup when a saved route needs it. */
function portTrackingPatch(
  before: FreightForward,
  patch: Pick<FreightForward, "importTruckDetails">
): Pick<FreightForward, "importPortTrackingSince"> {
  return !before.importPortTrackingSince && needsPortTracking({ ...before, ...patch })
    ? { importPortTrackingSince: Timestamp.now() }
    : {};
}

export async function saveImportTransportDraft(
  id: string,
  trucks: ImportTruckDetail[],
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  if (!isImportBoeInCompleted(before)) {
    throw new Error("Complete BOE In before updating Transport.");
  }
  if (isImportTransportCompleted(before)) {
    throw new Error("Transport is already completed.");
  }

  const normalized = trucks.map((truck, index) =>
    normalizeOneTruck(truck, false, index)
  );
  const patch = trucksToLegacyPatch(normalized);
  await updateDoc(docRef, {
    ...patch,
    ...portTrackingPatch(before, patch),
    importScanningResult: patch.importScanningResult ?? deleteField(),
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();
  return {
    ...before,
    ...patch,
    updatedBy,
  } as FreightForward;
}

export async function completeImportTransport(
  id: string,
  trucks: ImportTruckDetail[],
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  if (!isImportBoeInCompleted(before)) {
    throw new Error("Complete BOE In before updating Transport.");
  }

  const normalized = trucks.map((truck, index) =>
    normalizeOneTruck(truck, true, index)
  );
  const patch = trucksToLegacyPatch(normalized);
  const audit = stamp(updatedBy);
  await updateDoc(docRef, {
    ...patch,
    ...portTrackingPatch(before, patch),
    importScanningResult: patch.importScanningResult ?? deleteField(),
    importTransportCompleted: true,
    importTransportCompleteAudit: audit,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  return {
    ...before,
    ...patch,
    importTransportCompleted: true,
    importTransportCompleteAudit: audit,
    updatedBy,
  } as FreightForward;
}

/** Creates the booking of one truck, or changes it when `editing`. */
export async function saveImportBooking(
  id: string,
  truck: { index: number; containerNumber: string },
  form: BookingForm,
  updatedBy: string,
  editing: boolean
) {
  const problem = Object.values(validateBookingForm(form))[0];
  if (problem) throw new Error(problem);
  const { docRef } = await loadActiveImportJob(id);
  const audit = stamp(updatedBy);
  // In a transaction: the bookings of all trucks are one list.
  const updated = await runTransaction(db, async (transaction) => {
    const before = {
      id,
      ...(await transaction.get(docRef)).data(),
    } as FreightForward;
    const slot = getImportTruckDetails(before)[truck.index];
    if (!slot || (slot.containerNumber ?? "") !== truck.containerNumber) {
      throw new Error("The containers of this job have changed. Please open it again.");
    }
    const bookings = [...(before.importBookings ?? [])];
    const at = findBookingIndex(before, truck.index);
    if (at >= 0 && !editing) {
      throw new Error(
        `${bookings[at].createdAudit.updatedBy} has already created this booking. Please open the job again.`
      );
    }
    const booking = {
      ...bookingFromForm(form),
      containerNumber: truck.containerNumber,
      truckIndex: truck.index,
      createdAudit: at >= 0 ? bookings[at].createdAudit : audit,
      ...(at >= 0 ? { updatedAudit: audit } : {}),
    };
    bookings.splice(at >= 0 ? at : bookings.length, at >= 0 ? 1 : 0, booking);
    const importBookings = stripUndefinedDeep(bookings) as ImportBooking[];
    transaction.update(docRef, {
      importBookings,
      updatedBy,
      updatedAt: serverTimestamp(),
    });
    return { ...before, importBookings, updatedBy } as FreightForward;
  });
  invalidateFreightForwardListCache();
  return updated;
}

function requireImportTransportCompleted(before: FreightForward) {
  if (!isImportTransportCompleted(before)) {
    throw new Error("Complete Transport before updating T type BE.");
  }
}

export async function updateImportBoeOutInwardOcc(
  id: string,
  status: ImportBoeOutInwardOccStatus,
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  requireImportTransportCompleted(before);
  if (isImportBoeOutDispatched(before)) {
    throw new Error("T type BE job is already dispatched.");
  }
  if (!["pending", "occ"].includes(status)) {
    throw new Error("Invalid inward OCC status.");
  }
  const audit = status === "occ" ? stamp(updatedBy) : undefined;
  const patch: Record<string, unknown> = {
    importBoeOutInwardOccStatus: status,
    updatedBy,
    updatedAt: serverTimestamp(),
  };
  if (audit) {
    patch.importBoeOutInwardOccAudit = audit;
  }

  await updateDoc(docRef, patch);
  invalidateFreightForwardListCache();

  return {
    ...before,
    importBoeOutInwardOccStatus: status,
    importBoeOutInwardOccAudit: audit ?? before.importBoeOutInwardOccAudit,
    updatedBy,
  } as FreightForward;
}

export async function saveImportTTypeBoe(
  id: string,
  entries: ImportTTypeEntry[],
  updatedBy: string,
  options?: { allowCompletedEdit?: boolean }
) {
  const { docRef, before } = await loadActiveImportJob(id);
  requireImportTransportCompleted(before);
  if (isImportBoeOutDispatched(before) && !options?.allowCompletedEdit) {
    throw new Error("T type BE job is already dispatched.");
  }
  if (isImportTTypeSectionCompleted(before) && !options?.allowCompletedEdit) {
    throw new Error("T type BE is already completed.");
  }
  if (!canUnlockImportTTypeSection(before)) {
    throw new Error("Mark Inward OCC before saving T type BE.");
  }

  const cleaned: ImportTTypeEntry[] = [];
  for (const entry of entries) {
    const boeNo = entry.boeNo.trim();
    const boeDate = entry.boeDate.trim().slice(0, 10);
    const weight = entry.weight?.trim() ?? "";
    const packages = entry.packages?.trim() ?? "";
    const statuses = (entry.statuses ?? []).map((row) => {
      const status =
        row.status === "psc" ? "pcv" : row.status;
      if (!(T_TYPE_CLEARANCE_VALUES as readonly string[]).includes(status)) {
        throw new Error("Select a valid T type status.");
      }
      const rowPatch: Record<string, unknown> = {
        status,
        date: (row.date || boeDate).trim().slice(0, 10),
        updatedBy: row.updatedBy || updatedBy,
        updatedAt: row.updatedAt ?? Timestamp.now(),
      };
      return stripUndefinedDeep(rowPatch) as ImportTTypeEntry["statuses"][number];
    });
    if (!boeNo && !boeDate && !weight && !packages && !statuses.length) {
      continue;
    }
    if (!INWARD_BOE_NO_REGEX.test(boeNo)) {
      throw new Error("T type No must be 7 digits.");
    }
    if (!boeDate) throw new Error("Date is required.");
    const completed = isTTypeEntryCompleted({
      ...entry,
      boeNo,
      boeDate,
      statuses,
    });
    cleaned.push({
      id: entry.id || `tt-${Date.now().toString(36)}`,
      ...(entry.hblNumber ? { hblNumber: entry.hblNumber } : {}),
      boeNo,
      boeDate,
      weight,
      packages,
      statuses,
      completed,
    });
  }

  if (!cleaned.length) {
    throw new Error("Add at least one T type BE.");
  }

  const first = cleaned[0];
  const lastStatus = first.statuses.at(-1)?.status;
  const allCompleted = isImportTTypeSectionCompleted({
    ...before,
    importTTypeEntries: cleaned,
  });
  const audit = stamp(updatedBy);
  const tTypeBoeNos = cleaned.map((entry) => entry.boeNo);
  const payload = stripUndefinedDeep({
    importTTypeEntries: cleaned,
    tTypeBoeNos,
    importTTypeBoeNo: first.boeNo,
    importTTypeBoeDate: first.boeDate,
    importTTypeBoeSaved: true,
    importTTypeBoeSaveAudit: audit,
    updatedBy,
    updatedAt: serverTimestamp(),
  }) as Record<string, unknown>;
  if (lastStatus) {
    payload.importTTypeBoeClearanceStatus = lastStatus;
  } else {
    payload.importTTypeBoeClearanceStatus = deleteField();
  }
  // Save (non-OOC) works without the attachment; completing OOC requires it.
  const firstCardId = getImportTTypeCards(before)[0]?.id;
  for (const entry of cleaned) {
    if (
      isTTypeEntryCompleted(entry) &&
      !getBoeCardDocs(before.importTTypeBoeAttachment, entry.id, entry.id === firstCardId)
        .length
    ) {
      throw new Error(
        `Upload the T BE OOC attachment for T type ${entry.boeNo} before completing OOC.`
      );
    }
  }
  if (allCompleted) {
    payload.importTTypeOocCompleted = true;
    payload.importTTypeOocCompleteAudit = audit;
  } else {
    payload.importTTypeOocCompleted = deleteField();
  }

  await updateDoc(docRef, payload);
  invalidateFreightForwardListCache();

  return {
    ...before,
    importTTypeEntries: cleaned,
    tTypeBoeNos,
    importTTypeBoeNo: first.boeNo,
    importTTypeBoeDate: first.boeDate,
    importTTypeBoeClearanceStatus: lastStatus,
    importTTypeBoeSaved: true,
    importTTypeBoeSaveAudit: audit,
    importTTypeOocCompleted: allCompleted ? true : undefined,
    updatedBy,
  } as FreightForward;
}

/** Job-level remarks (Remarks column in every Import table). */
export async function updateImportJobRemarks(
  id: string,
  remarks: string,
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  const value = remarks.trim();
  const audit = stamp(updatedBy);
  await updateDoc(docRef, {
    importRemarks: value || deleteField(),
    importRemarksAudit: audit,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();
  return {
    ...before,
    importRemarks: value || undefined,
    importRemarksAudit: audit,
    updatedBy,
  } as FreightForward;
}

/** Save the Z or T EZ No from its own section. The other one is not touched. */
export async function updateImportEzRef(
  id: string,
  type: "z" | "t",
  ezNumber: string,
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  const label = type === "z" ? "Z EZ" : "T EZ";
  const number = ezNumber.trim();
  if (!number) throw new Error(`${label} No is required.`);
  const audit = stamp(updatedBy);
  const fields =
    type === "z"
      ? { ezRefNumber: number, importZEzRefAudit: audit }
      : { tEzRefNumber: number, importEzRefAudit: audit };
  const patch = {
    ...fields,
    ...buildFreightSearchIndex({ ...before, ...fields }),
    updatedBy,
  };
  await updateDoc(docRef, { ...patch, updatedAt: serverTimestamp() });
  invalidateFreightForwardListCache();
  return { ...before, ...patch } as FreightForward;
}

export async function updateImportDoParty(
  id: string,
  data: { name?: string; number?: string; address?: string },
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  const importDoName = data.name?.trim() ?? before.importDoName ?? "";
  const importDoNumber = data.number?.trim() ?? before.importDoNumber ?? "";
  const importDoAddress = data.address?.trim() ?? before.importDoAddress ?? "";
  await updateDoc(docRef, {
    importDoName,
    importDoNumber,
    importDoAddress,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();
  return {
    ...before,
    importDoName,
    importDoNumber,
    importDoAddress,
    updatedBy,
  } as FreightForward;
}

export async function updateImportInOutMeta(
  id: string,
  data: { docType?: string; lorryType?: string },
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  await updateDoc(docRef, {
    importInOutDocType: data.docType ?? before.importInOutDocType ?? "",
    importInOutLorryType: data.lorryType ?? before.importInOutLorryType ?? "",
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();
  return {
    ...before,
    importInOutDocType: data.docType ?? before.importInOutDocType,
    importInOutLorryType: data.lorryType ?? before.importInOutLorryType,
    updatedBy,
  } as FreightForward;
}

export async function updateImportInOutUnloading(
  id: string,
  data: {
    inTime: string;
    happened: ImportYesNo;
    team: string;
    containerDetails: Omit<ImportInOutContainerUnloading, "unloaded">[];
  },
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  if (isImportBoeOutDispatched(before)) {
    throw new Error("In & Out details cannot be changed after dispatch.");
  }
  if (data.happened !== "yes" && data.happened !== "no") {
    throw new Error("Select whether unloading happened.");
  }

  const inTime = data.inTime.trim();
  const containers = getContainersFromRecord(before)
    .map((container) => container.containerNumber.trim())
    .filter(Boolean);
  const detailByContainer = new Map<
    string,
    Omit<ImportInOutContainerUnloading, "unloaded">
  >();

  if (data.happened === "yes") {
    if (!inTime) {
      throw new Error("Enter the in time.");
    }
    if (!containers.length) {
      throw new Error("Add a container to the job before recording unloading.");
    }
    if (!data.team.trim()) {
      throw new Error("Enter the team that unloaded the containers.");
    }
  }

  for (const detail of data.containerDetails) {
    const containerNumber = detail.containerNumber.trim();
    if (!containers.includes(containerNumber)) {
      throw new Error(`Container ${containerNumber || "(blank)"} is not on this job.`);
    }
    if (detailByContainer.has(containerNumber)) {
      throw new Error(`Container ${containerNumber} is listed more than once.`);
    }
    if (
      detail.advanceAmount !== undefined &&
      (!Number.isFinite(detail.advanceAmount) || detail.advanceAmount < 0)
    ) {
      throw new Error("Advance amounts must be zero or greater.");
    }
    if (
      data.happened === "yes" &&
      (detail.unloadingPercentage === undefined ||
        !Number.isFinite(detail.unloadingPercentage) ||
        detail.unloadingPercentage < 0 ||
        detail.unloadingPercentage > 100)
    ) {
      throw new Error("Enter an unloading percentage from 0 to 100 for each container.");
    }
    detailByContainer.set(containerNumber, detail);
  }

  if (
    data.happened === "yes" &&
    detailByContainer.size !== containers.length
  ) {
    throw new Error("Enter an unloading percentage for every container.");
  }

  const unloadingDetails = containers.map((containerNumber) => {
    const detail = detailByContainer.get(containerNumber);
    const unloadingPercentage =
      data.happened === "yes" ? detail?.unloadingPercentage : undefined;
    const unloaded =
      unloadingPercentage !== undefined && unloadingPercentage > 0;
    return {
      containerNumber,
      unloaded,
      ...(unloadingPercentage !== undefined
        ? { unloadingPercentage }
        : {}),
      ...(detail?.advanceAmount !== undefined
        ? { advanceAmount: detail.advanceAmount }
        : {}),
    };
  });
  const unloadingTeam = data.happened === "yes" ? data.team.trim() : "";
  await updateDoc(docRef, {
    importInOutInTime: inTime || deleteField(),
    importInOutOutTime: deleteField(),
    importInOutUnloadingDateTime: deleteField(),
    importInOutUnloadingHappened: data.happened,
    importInOutUnloadingTeam: unloadingTeam || deleteField(),
    importInOutContainerUnloadingDetails: unloadingDetails,
    importInOutUnloadedContainer: deleteField(),
    importInOutUnloadingPercentage: deleteField(),
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();
  return {
    ...before,
    importInOutInTime: inTime || undefined,
    importInOutOutTime: undefined,
    importInOutUnloadingDateTime: undefined,
    importInOutUnloadingHappened: data.happened,
    importInOutUnloadingTeam: unloadingTeam || undefined,
    importInOutContainerUnloadingDetails: unloadingDetails,
    importInOutUnloadedContainer: undefined,
    importInOutUnloadingPercentage: undefined,
    updatedBy,
  } as FreightForward;
}

export async function updateImportEwayBill(
  id: string,
  value: ImportYesNo,
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  requireImportTransportCompleted(before);
  if (!isImportTTypeBoeSaved(before)) {
    throw new Error("Save T type before updating e waybill.");
  }
  if (!["yes", "no"].includes(value)) {
    throw new Error("Select Yes or No for e waybill.");
  }
  const audit = stamp(updatedBy);
  await updateDoc(docRef, {
    importEwayBill: value,
    importEwayBillAudit: audit,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();
  return {
    ...before,
    importEwayBill: value,
    importEwayBillAudit: audit,
    updatedBy,
  } as FreightForward;
}

const IMPORT_REMARK_FIELDS: Record<
  ImportRemarkSection,
  keyof FreightForward
> = {
  movement: "importMovementRemarks",
  ztype: "importBoeInRemarks",
  transport: "importTransportRemarks",
  ttype: "importBoeOutRemarks",
  cmfc: "importCmfcRemarks",
  inout: "importInOutRemarks",
  accounts: "importAccountsRemarks",
};

export async function addImportSectionRemark(
  id: string,
  section: ImportRemarkSection,
  text: string,
  updatedBy: string
) {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Remark is required.");
  const field = IMPORT_REMARK_FIELDS[section];
  if (!field) throw new Error("Invalid remark section.");

  const { docRef, before } = await loadActiveImportJob(id);
  const entry: ImportFreeRemark = {
    text: trimmed,
    updatedBy,
    updatedAt: Timestamp.now(),
  };
  await updateDoc(docRef, {
    [field]: arrayUnion(entry),
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();
  const existing = (before[field] as ImportFreeRemark[] | undefined) ?? [];
  return {
    ...before,
    [field]: [...existing, entry],
    updatedBy,
  } as FreightForward;
}

export async function updateImportBoeOutDuty(
  id: string,
  status: ImportBoeOutDutyStatus,
  updatedBy: string,
  extras?: { accValue?: string; dutyAmt?: string }
) {
  const { docRef, before } = await loadActiveImportJob(id);
  requireImportTransportCompleted(before);
  if (isImportBoeOutDispatched(before)) {
    throw new Error("T type BE job is already dispatched.");
  }
  if (!canUnlockImportDutySection(before)) {
    throw new Error("Save a T type status other than Open before updating duty.");
  }
  if (!["pending", "paid", "final"].includes(status)) {
    throw new Error("Invalid duty status.");
  }

  const accValue = (extras?.accValue ?? before.importBoeOutDutyAccValue ?? "").trim();
  const dutyAmt = (extras?.dutyAmt ?? before.importBoeOutDutyAmt ?? "").trim();
  if (status === "final" && (!accValue || !dutyAmt)) {
    throw new Error("Enter Acc value and Duty amt before marking Final.");
  }

  const audit = stamp(updatedBy);
  await updateDoc(docRef, {
    importBoeOutDutyStatus: status,
    importBoeOutDutyAudit: audit,
    importBoeOutDutyAccValue: accValue || deleteField(),
    importBoeOutDutyAmt: dutyAmt || deleteField(),
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  return {
    ...before,
    importBoeOutDutyStatus: status,
    importBoeOutDutyAudit: audit,
    importBoeOutDutyAccValue: accValue || undefined,
    importBoeOutDutyAmt: dutyAmt || undefined,
    updatedBy,
  } as FreightForward;
}

export async function changeImportBoeOutVehicle(id: string, updatedBy: string) {
  const { docRef, before } = await loadActiveImportJob(id);
  requireImportTransportCompleted(before);
  if (isImportBoeOutDispatched(before)) {
    throw new Error("T type BE job is already dispatched.");
  }
  if (!canUnlockImportEwaySection(before)) {
    throw new Error("Mark duty as Final before changing vehicle.");
  }
  if (before.importBoeOutVehicleChanged) {
    throw new Error("Vehicle change is allowed only once.");
  }
  const trucks = getImportTruckDetails(before);
  if (!trucks.some((truck) => truck.importVehicleNo?.trim())) {
    throw new Error("Transport vehicle details are missing.");
  }

  const changes: ImportVehicleChange[] = trucks.map((truck) => ({
    containerNumber: truck.containerNumber ?? "",
    oldTransporter: truck.importTransporter ?? "",
    oldVehicleNo: truck.importVehicleNo ?? "",
    oldDriverName: truck.importDriverName ?? "",
    oldDriverPhone: truck.importDriverPhone ?? "",
    newTransporter: "",
    newVehicleNo: "",
    newDriverName: "",
    newDriverPhone: "",
  }));
  const first = changes[0];

  const audit = stamp(updatedBy);
  await updateDoc(docRef, {
    importBoeOutVehicleChanged: true,
    importBoeOutVehicleChangeAudit: audit,
    importBoeOutVehicleChanges: changes,
    importBoeOutOldTransporter: first?.oldTransporter ?? "",
    importBoeOutOldVehicleNo: first?.oldVehicleNo ?? "",
    importBoeOutOldDriverName: first?.oldDriverName ?? "",
    importBoeOutOldDriverPhone: first?.oldDriverPhone ?? "",
    importBoeOutNewTransporter: "",
    importBoeOutNewVehicleNo: "",
    importBoeOutNewDriverName: "",
    importBoeOutNewDriverPhone: "",
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  const refreshed = await getDoc(docRef);
  return {
    id: refreshed.id,
    ...(refreshed.data() as Omit<FreightForward, "id">),
  } as FreightForward;
}

export async function updateImportBoeOutNewVehicle(
  id: string,
  changes: ImportVehicleChange[],
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  requireImportTransportCompleted(before);
  if (isImportBoeOutDispatched(before)) {
    throw new Error("T type BE job is already dispatched.");
  }
  if (!before.importBoeOutVehicleChanged) {
    throw new Error("Start vehicle change first.");
  }

  const cleaned = changes.map((change, index) => {
    const row: ImportVehicleChange = {
      containerNumber: change.containerNumber ?? "",
      oldTransporter: change.oldTransporter ?? "",
      oldVehicleNo: change.oldVehicleNo ?? "",
      oldDriverName: change.oldDriverName ?? "",
      oldDriverPhone: change.oldDriverPhone ?? "",
      newTransporter: (change.newTransporter ?? "").trim(),
      newVehicleNo: (change.newVehicleNo ?? "").trim(),
      newDriverName: (change.newDriverName ?? "").trim(),
      newDriverPhone: (change.newDriverPhone ?? "").trim(),
    };
    if (!isVehicleChangeComplete(row)) {
      throw new Error(`Vehicle ${index + 1}: complete new vehicle details.`);
    }
    return row;
  });
  const first = cleaned[0];

  await updateDoc(docRef, {
    importBoeOutVehicleChanges: cleaned,
    importBoeOutNewTransporter: first?.newTransporter ?? "",
    importBoeOutNewVehicleNo: first?.newVehicleNo ?? "",
    importBoeOutNewDriverName: first?.newDriverName ?? "",
    importBoeOutNewDriverPhone: first?.newDriverPhone ?? "",
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  return {
    ...before,
    importBoeOutVehicleChanges: cleaned,
    importBoeOutNewTransporter: first?.newTransporter ?? "",
    importBoeOutNewVehicleNo: first?.newVehicleNo ?? "",
    importBoeOutNewDriverName: first?.newDriverName ?? "",
    importBoeOutNewDriverPhone: first?.newDriverPhone ?? "",
    updatedBy,
  } as FreightForward;
}

export async function dispatchImportBoeOut(id: string, updatedBy: string) {
  const { docRef, before } = await loadActiveImportJob(id);
  requireImportTransportCompleted(before);
  if (isImportBoeOutDispatched(before)) {
    throw new Error("T type BE job is already dispatched.");
  }
  if (!isImportBoeOutInwardOccDone(before)) {
    throw new Error("Complete Inward OCC before dispatch.");
  }
  if (!isImportTTypeSectionCompleted(before)) {
    throw new Error("Complete all T type BEs before dispatch.");
  }
  if (getImportBoeOutDutyStatus(before) !== "final") {
    throw new Error("Mark duty as Final before dispatch.");
  }
  if (
    before.importBoeOutVehicleChanged &&
    !getImportVehicleChanges(before).every(isVehicleChangeComplete)
  ) {
    throw new Error("Complete new vehicle details before dispatch.");
  }

  const dispatchAt = Timestamp.now();
  const audit = { updatedBy, updatedAt: dispatchAt };
  const dispatchDate = dispatchAt.toDate();
  const dispatchedAt = new Date(
    dispatchDate.getTime() - dispatchDate.getTimezoneOffset() * 60_000
  )
    .toISOString()
    .slice(0, 16);
  await updateDoc(docRef, {
    importBoeOutDispatched: true,
    importBoeOutCompleted: true,
    importBoeOutDispatchAudit: audit,
    importInOutOutTime: dispatchedAt,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  return {
    ...before,
    importBoeOutDispatched: true,
    importBoeOutCompleted: true,
    importBoeOutDispatchAudit: audit,
    importInOutOutTime: dispatchedAt,
    updatedBy,
  } as FreightForward;
}

export async function updateImportAccountsBilling(
  id: string,
  status: ImportAccountsBillingStatus,
  remark: string,
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  if (!isImportBoeOutDispatched(before)) {
    throw new Error("Dispatch T type BE before updating Accounts.");
  }
  if (before.importAccountsCompleted) {
    throw new Error("Accounts job is already completed.");
  }
  if (!["pending", "completed"].includes(status)) {
    throw new Error("Invalid billing status.");
  }
  const importAccountsBillingRemark = remark.trim();
  if (status === "completed" && !importAccountsBillingRemark) {
    throw new Error("Completion remark is required.");
  }
  if (
    status === "completed" &&
    !hasNamedAttachment(before.importAccountsTaxInvoiceAttachment)
  ) {
    throw new Error("Upload the tax invoice attachment before completing billing.");
  }

  const audit = stamp(updatedBy);
  await updateDoc(docRef, {
    importAccountsBillingStatus: status,
    importAccountsBillingRemark,
    importAccountsBillingAudit: audit,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  return {
    ...before,
    importAccountsBillingStatus: status,
    importAccountsBillingRemark,
    importAccountsBillingAudit: audit,
    updatedBy,
  } as FreightForward;
}

export async function updateImportAccountsPayment(
  id: string,
  status: ImportAccountsPaymentStatus,
  remark: string,
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  if (!isImportBoeOutDispatched(before)) {
    throw new Error("Dispatch T type BE before updating Accounts.");
  }
  if (before.importAccountsCompleted) {
    throw new Error("Accounts job is already completed.");
  }
  if (before.importAccountsBillingStatus !== "completed") {
    throw new Error("Complete billing before updating payment.");
  }
  if (!["pending", "received"].includes(status)) {
    throw new Error("Invalid payment status.");
  }
  const importAccountsPaymentRemark = remark.trim();
  if (!importAccountsPaymentRemark) {
    throw new Error("Payment remark is required.");
  }

  const audit = stamp(updatedBy);
  await updateDoc(docRef, {
    importAccountsPaymentStatus: status,
    importAccountsPaymentRemark,
    importAccountsPaymentAudit: audit,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  return {
    ...before,
    importAccountsPaymentStatus: status,
    importAccountsPaymentRemark,
    importAccountsPaymentAudit: audit,
    updatedBy,
  } as FreightForward;
}

export async function completeImportAccounts(id: string, updatedBy: string) {
  const { docRef, before } = await loadActiveImportJob(id);
  if (!isImportBoeOutDispatched(before)) {
    throw new Error("Dispatch T type BE before completing Accounts.");
  }
  if (before.importAccountsBillingStatus !== "completed") {
    throw new Error("Complete billing before completing the job.");
  }
  if (!before.importAccountsMailSentAt) {
    throw new Error("Send the consignee mail before completing the job.");
  }
  // Payment removed from Accounts — completing no longer needs payment received.
  // if (before.importAccountsPaymentStatus !== "received") {
  //   throw new Error("Mark payment as received before completing the job.");
  // }

  const audit = stamp(updatedBy);
  await updateDoc(docRef, {
    importAccountsCompleted: true,
    importAccountsCompleteAudit: audit,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  return {
    ...before,
    importAccountsCompleted: true,
    importAccountsCompleteAudit: audit,
    updatedBy,
  } as FreightForward;
}

export async function appendImportOtherDocuments(
  id: string,
  documents: FreightForwardDocument[],
  updatedBy: string
) {
  if (!documents.length) {
    const existing = await getFreightForwardById(id);
    if (!existing) throw new Error("Freight Forward job not found.");
    return existing;
  }

  const docRef = doc(db, col("freightForward"), id);
  const snap = await getDoc(docRef);
  if (!snap.exists()) throw new Error("Freight Forward job not found.");

  const before = {
    id: snap.id,
    ...(snap.data() as Omit<FreightForward, "id">),
  } as FreightForward;
  if (before.isDeleted) throw new Error("This job is in trash.");

  const otherDocuments = [...(before.otherDocuments ?? []), ...documents];
  await updateDoc(docRef, {
    otherDocuments,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  return { ...before, otherDocuments, updatedBy };
}

export async function setImportOtherDocuments(
  id: string,
  documents: FreightForwardDocument[],
  updatedBy: string
) {
  const docRef = doc(db, col("freightForward"), id);
  const snap = await getDoc(docRef);
  if (!snap.exists()) throw new Error("Freight Forward job not found.");
  const before = {
    id: snap.id,
    ...(snap.data() as Omit<FreightForward, "id">),
  } as FreightForward;
  if (before.isDeleted) throw new Error("This job is in trash.");

  await updateDoc(docRef, {
    otherDocuments: documents,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();
  return { ...before, otherDocuments: documents, updatedBy };
}

export async function removeImportJobDocument(
  id: string,
  url: string,
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  if (!url?.trim()) throw new Error("Document is missing.");
  await deleteStorageFileByUrl(url);

  const patch: Record<string, unknown> = {
    updatedBy,
    updatedAt: serverTimestamp(),
  };
  const after = { ...before, updatedBy };

  const named = [
    "importIgmAttachment",
    "importBoeChecklistAttachment",
    "importZtypeOtherAttachments",
    "importDoEmptyAttachment",
    "importDoPortAttachment",
    "importDoInvoiceAttachment",
    "importCommercialInvoiceAttachment",
    "importPackingListAttachment",
    "importInwardBoeAttachment",
    "importEtranshipmentAttachment",
    "importEgatepassAttachment",
    "importOccAttachment",
    "importTTypeBoeAttachment",
    "importTTypeEgatepassAttachment",
    "importEwayBillAttachment",
    "importDispatchAdviceAttachment",
    "importAccountsTaxInvoiceAttachment",
    "mblUrl",
    "hblUrl",
  ] as const;
  for (const field of named) {
    const current = normalizeAttachments(
      before[field] as FreightForwardDocument | FreightForwardDocument[] | undefined
    );
    if (!current.some((doc) => doc.url === url)) continue;
    const next = current.filter((doc) => doc.url !== url);
    if (next.length) {
      patch[field] = next;
      Object.assign(after, { [field]: next });
    } else {
      patch[field] = deleteField();
      Object.assign(after, { [field]: undefined });
    }
  }

  if ((before.importTruckDetails ?? []).some((truck) =>
    normalizeAttachments(truck.importTruckStashAttachment).some((doc) => doc.url === url)
  )) {
    const importTruckDetails = (before.importTruckDetails ?? []).map((truck) => {
      const next = normalizeAttachments(truck.importTruckStashAttachment).filter(
        (doc) => doc.url !== url
      );
      return {
        ...truck,
        importTruckStashAttachment: next.length ? next : undefined,
      };
    });
    patch.importTruckDetails = importTruckDetails;
    after.importTruckDetails = importTruckDetails;
  }

  if ((before.mblDocs ?? []).some((doc) => doc.url === url)) {
    const mblDocs = (before.mblDocs ?? []).filter((doc) => doc.url !== url);
    patch.mblDocs = mblDocs;
    after.mblDocs = mblDocs;
    if (before.mblUrl?.url === url) {
      patch.mblUrl = mblDocs[0] ?? deleteField();
      after.mblUrl = mblDocs[0];
    }
  }

  const hblEntries = getHblEntries(before).map((entry) =>
    entry.file?.url === url ? { ...entry, file: undefined } : entry
  );
  if (getHblEntries(before).some((entry) => entry.file?.url === url)) {
    const payload = serializeHblEntries(hblEntries);
    patch.hblEntries = payload.hblEntries;
    patch.hbl = payload.hbl;
    patch.hblDocs = payload.hblDocs;
    patch.hblUrl = payload.hblUrl ?? deleteField();
    Object.assign(after, payload);
  }

  if ((before.otherDocuments ?? []).some((doc) => doc.url === url)) {
    const otherDocuments = (before.otherDocuments ?? []).filter(
      (doc) => doc.url !== url
    );
    patch.otherDocuments = otherDocuments;
    after.otherDocuments = otherDocuments;
  }

  await updateDoc(docRef, patch);
  invalidateFreightForwardListCache();
  return after as FreightForward;
}

export type ImportNamedAttachmentField =
  | "importIgmAttachment"
  | "importDoEmptyAttachment"
  | "importDoPortAttachment"
  | "importDoInvoiceAttachment"
  | "importZtypeOtherAttachments"
  | "importCommercialInvoiceAttachment"
  | "importPackingListAttachment"
  | "importInwardBoeAttachment"
  | "importEtranshipmentAttachment"
  | "importEgatepassAttachment"
  | "importOccAttachment"
  | "importTTypeBoeAttachment"
  | "importTTypeEgatepassAttachment"
  | "importEwayBillAttachment"
  | "importDispatchAdviceAttachment"
  | "importAccountsTaxInvoiceAttachment";

export async function clearImportNamedAttachment(
  id: string,
  field: ImportNamedAttachmentField,
  updatedBy: string,
  url?: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  const existing = normalizeAttachments(before[field]);
  const targetUrl = url ?? existing[0]?.url;
  if (targetUrl) await deleteStorageFileByUrl(targetUrl);
  const next = existing.filter((doc) => doc.url !== targetUrl);
  await updateDoc(docRef, {
    [field]: next.length ? next : deleteField(),
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();
  return {
    ...before,
    [field]: next.length ? next : undefined,
    updatedBy,
  } as FreightForward;
}

export async function saveImportNamedAttachment(
  id: string,
  field: ImportNamedAttachmentField,
  file: FreightForwardDocument,
  updatedBy: string
) {
  const { docRef, before } = await loadActiveImportJob(id);
  const next = [...normalizeAttachments(before[field]), file];
  await updateDoc(docRef, {
    [field]: next,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();
  return { ...before, [field]: next, updatedBy } as FreightForward;
}

/** Import worklist / ETA scope: IMP* or useForImport jobs. */
export async function findImportJobsByVesselName(vesselName: string) {
  const needle = vesselName.trim().toLowerCase();
  if (!needle) return [] as FreightForward[];

  const records = await fetchAllFreightForwardRecords();
  return records
    .filter(
      (item) =>
        isImportWorklistJob(item) &&
        formatVesselVoyage(item).toLowerCase().includes(needle)
    )
    .sort((a, b) => (a.jobNumber ?? "").localeCompare(b.jobNumber ?? ""));
}

export async function updateImportEtaByVesselName(
  vesselName: string,
  eta: string,
  updatedBy: string,
  jobIds?: string[]
) {
  let matches = await findImportJobsByVesselName(vesselName);
  if (jobIds?.length) {
    const allowed = new Set(jobIds);
    matches = matches.filter((item) => item.id && allowed.has(item.id));
  }
  if (!matches.length) return { updated: 0 };

  const etaValue = eta.trim().slice(0, 10);
  for (const item of matches) {
    if (!item.id) continue;
    await updateFreightForward(
      item.id,
      { eta: etaValue } as Partial<FreightForwardFormData>,
      updatedBy
    );
  }
  return { updated: matches.length };
}

export async function getFreightForwardForExport(etaFrom: string, etaTo: string) {
  const ref = REF();
  const constraints: QueryConstraint[] = [];
  if (etaFrom) constraints.push(where("etaSort", ">=", etaFrom));
  if (etaTo) constraints.push(where("etaSort", "<=", etaTo));
  const snap = await getDocs(query(ref, ...constraints, orderBy("etaSort", "asc")));
  return snap.docs
    .map((d) => ({
      id: d.id,
      ...(d.data() as Omit<FreightForward, "id">),
    }))
    .filter((item) => !item.isDeleted && !isImportJobNumber(item.jobNumber));
}

/** Active (non-deleted) jobs whose vessel name partially matches (case-insensitive). */
export async function findFreightByVesselName(vesselName: string) {
  const needle = vesselName.trim().toLowerCase();
  if (!needle) return [] as FreightForward[];

  const records = await fetchAllFreightForwardRecords();
  return records
    .filter(
      (item) =>
        !item.isDeleted &&
        !isImportJobNumber(item.jobNumber) &&
        formatVesselVoyage(item).toLowerCase().includes(needle)
    )
    .sort((a, b) => (a.jobNumber ?? "").localeCompare(b.jobNumber ?? ""));
}

/** Set the same ETA on matching freight jobs (optionally limited to jobIds). */
export async function updateEtaByVesselName(
  vesselName: string,
  eta: string,
  updatedBy: string,
  jobIds?: string[]
) {
  let matches = await findFreightByVesselName(vesselName);
  if (jobIds?.length) {
    const allowed = new Set(jobIds);
    matches = matches.filter((item) => item.id && allowed.has(item.id));
  }
  if (!matches.length) return { updated: 0 };

  const etaValue = eta.trim().slice(0, 10);

  for (const item of matches) {
    if (!item.id) continue;
    await updateFreightForward(
      item.id,
      { eta: etaValue } as Partial<FreightForwardFormData>,
      updatedBy
    );
  }

  return { updated: matches.length };
}

/** Soft-delete: hide from main list; keep data for Trash. */
export async function softDeleteFreightForward(id: string, deletedBy: string) {
  const docRef = doc(db, col("freightForward"), id);
  const beforeSnap = await getDoc(docRef);
  const beforeRecord = beforeSnap.exists()
    ? ({ id: beforeSnap.id, ...(beforeSnap.data() as Omit<FreightForward, "id">) } as FreightForward)
    : null;

  await updateDoc(docRef, {
    isDeleted: true,
    deletedBy,
    deletedAt: serverTimestamp(),
    updatedBy: deletedBy,
    updatedAt: serverTimestamp(),
  });
  invalidateFreightForwardListCache();

  if (beforeRecord) {
    const afterRecord: FreightForward = { ...beforeRecord, isDeleted: true, deletedBy };
    await syncFreightForwardCounts(beforeRecord, afterRecord);
  }
}

/** Recover soft-deleted jobs back to the main list. */
export async function restoreFreightForwards(ids: string[], restoredBy: string) {
  await Promise.all(
    ids.map(async (id) => {
      const docRef = doc(db, col("freightForward"), id);
      const beforeSnap = await getDoc(docRef);
      const beforeRecord = beforeSnap.exists()
        ? ({ id: beforeSnap.id, ...(beforeSnap.data() as Omit<FreightForward, "id">) } as FreightForward)
        : null;

      await updateDoc(docRef, {
        isDeleted: false,
        deletedBy: deleteField(),
        deletedAt: deleteField(),
        updatedBy: restoredBy,
        updatedAt: serverTimestamp(),
      });

      if (beforeRecord) {
        const afterRecord: FreightForward = {
          ...beforeRecord,
          isDeleted: false,
          deletedBy: undefined,
          deletedAt: undefined,
          updatedBy: restoredBy,
        };
        await syncFreightForwardCounts(beforeRecord, afterRecord);
      }
    })
  );
  invalidateFreightForwardListCache();
}

export async function getTrashedFreightForwards(): Promise<FreightForward[]> {
  try {
    const snap = await getDocs(
      query(REF(), where("isDeleted", "==", true), orderBy("deletedAt", "desc"))
    );
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<FreightForward, "id">),
    }));
  } catch {
    // Fallback when deletedAt index is missing.
    const snap = await getDocs(query(REF(), where("isDeleted", "==", true)));
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<FreightForward, "id">),
      }))
      .sort((a, b) => {
        const timeA =
          a.deletedAt &&
          typeof a.deletedAt === "object" &&
          a.deletedAt !== null &&
          "toMillis" in a.deletedAt
            ? (a.deletedAt as { toMillis: () => number }).toMillis()
            : 0;
        const timeB =
          b.deletedAt &&
          typeof b.deletedAt === "object" &&
          b.deletedAt !== null &&
          "toMillis" in b.deletedAt
            ? (b.deletedAt as { toMillis: () => number }).toMillis()
            : 0;
        return timeB - timeA;
      });
  }
}

export async function getTrashedFreightForwardJobs(): Promise<FreightForward[]> {
  const trashed = await getTrashedFreightForwards();
  return trashed.filter((item) => !isImportJobNumber(item.jobNumber));
}

export async function getTrashedImportLinerRecords(): Promise<FreightForward[]> {
  const trashed = await getTrashedFreightForwards();
  return trashed.filter(
    (item) => item.useForImport || isImportJobNumber(item.jobNumber)
  );
}

/** Permanently delete docs and attached Storage files. */
export async function permanentlyDeleteFreightForwards(ids: string[]) {
  const { deleteFreightForwardStorageFiles } = await import("./deleteStorage");

  for (const id of ids) {
    const docRef = doc(db, col("freightForward"), id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) continue;
    const beforeRecord = {
      id: snap.id,
      ...(snap.data() as Omit<FreightForward, "id">),
    } as FreightForward;
    const item = beforeRecord;
    await deleteFreightForwardStorageFiles(item);
    await deleteDoc(docRef);
    await syncFreightForwardCounts(beforeRecord, null);
  }

  invalidateFreightForwardListCache();
}

/** @deprecated use softDeleteFreightForward — kept for compatibility */
export async function deleteFreightForward(id: string) {
  await softDeleteFreightForward(id, "unknown");
}
