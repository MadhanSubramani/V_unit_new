"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useFreightForwardLiveRefresh } from "@/lib/freightForward/useFreightForwardLiveRefresh";
import {
  Plus, Trash2, X, Ship,
  Package,
  Route,
  CreditCard,
  ShieldCheck,
  Paperclip,
  Download,
  FileSpreadsheet,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Search,
} from "lucide-react";
import { DocumentSnapshot, Timestamp } from "firebase/firestore";
import { ETA_GROUP_TONES } from "@/components/import/ImportTableState";
import ModuleHeader from "@/components/ModuleHeader";
import StatCard from "@/components/shared/StatCard";
import StatusChip from "@/components/shared/StatusChip";
import { DrawerFooter, DrawerHeader, FormSection } from "@/components/shared/DrawerParts";
import TablePager from "@/components/shared/TablePager";
import { usePageSize } from "@/components/shared/usePageSize";
import { ImportEzCell } from "@/components/import/ImportEzCell";
import ViewSwitch from "@/components/shared/ViewSwitch";
import ColumnsMenu, {
  TOOLBAR_BUTTON_CLASS,
  TOOLBAR_FIELD_CLASS,
} from "@/components/shared/ColumnsMenu";
import { useImportTableView } from "@/components/import/useImportTableView";
import { importRowClass } from "@/components/import/ImportTableExtras";
import FreightShortCells from "@/components/freightForward/FreightShortCells";
import { DetailSection, Info, MoneyTile } from "@/components/freightForward/DetailParts";
import { ETA_GROUP_LABELS, getEtaGroup } from "@/lib/import/etaGroups";
import ActionMenu from "@/components/shared/ActionMenu";
import HorizontalDragScroll from "@/components/shared/HorizontalDragScroll";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { getCfsList } from "@/lib/cfs/cfs";
import { getConfigByCategory } from "@/lib/configurations/configurations";
import ConfigTypeahead from "@/components/import/ConfigTypeahead";
import { LINER_NAMES } from "@/lib/freightForward/liners";
import {
  createFreightForward,
  softDeleteFreightForward,
  getFreightForwardCardCounts,
  getFreightForwardPaginated,
  invalidateFreightForwardListCache,
  updateFreightForward,
  updateImportLinerStage,
  updateWorkflowStatus,
  getFreightForwardById,
  getFreightForwardForExport,
} from "@/lib/freightForward/freightForward";
import {
  FreightSortDir,
  FreightSortKey,
} from "@/lib/freightForward/sortRecords";
import {
  computeProfitLoss,
  computeTotalExpenses,
  formatDollar,
  getRecordProfitLoss,
  normalizeBilledAmountInput,
  getBilledAmount,
  getRecordTotalExpenses,
  parseAmount,
  sumExpenseItems,
} from "@/lib/freightForward/amounts";
import { exportFreightForwardToExcel } from "@/lib/freightForward/exportFreightForwardExcel";
import {
  emptyContainer,
  getContainersFromRecord,
  getOceanFreightPerContainer,
  getTotalOceanFreight,
} from "@/lib/freightForward/containers";
import { formatVesselVoyage } from "@/lib/freightForward/vessel";
import { canUpdateToStatus, getFreightListStatusLabel } from "@/lib/freightForward/workflowStatus";
import { computePipelineFlags } from "@/lib/freightForward/pipelineFlags";
import { uploadDocument } from "@/lib/kyc/uploadDocument";
import { getSezList } from "@/lib/sez/sez";
import { Cfs } from "@/types/cfs";
import { ConfigItem } from "@/types/configuration";
import {
  CONTAINER_NUMBER_REGEX,
  ExpenseItem,
  ExWorksItem,
  FreightContainer,
  FREIGHT_FORWARD_STATUSES,
  FreightForward,
  FreightForwardDocument,
  FreightForwardFormData,
  FreightForwardStatus,
  FreightForwardStatusObject,
  ImportMovementStatus,
} from "@/types/freightForward";
import { Sez } from "@/types/sez";
import WorkflowTimeline from "@/components/WorkflowTimeline";
import { canEditAppModule, type ImportSessionUser } from "@/lib/import/permissions";
import ProformaDialog from "@/components/freightForward/ProformaDialog";
import { useFreightBlScan } from "@/components/freightForward/useFreightBlScan";
import { ImportContainersCell } from "@/components/import/ImportJobTableCells";
import { getKyc } from "@/lib/kyc/getKyc";
import { Kyc } from "@/types/kyc";
import { BusyLabel, ProgressBar, Spinner, TableSkeleton } from "@/components/shared/Loader";

type FormErrors = Partial<Record<string, string>>;
type CardFilter =
  | "inProcess"
  | "next7Days"
  | "momentum"
  | "split_manifest"
  | "billing"
  | "receivable"
  | "payable"
  | "completed"
  | null;
type DrawerMode = "add" | "edit" | "view" | null;


const emptyExpenseItem = (): ExpenseItem => ({ name: "", amount: 0 });

function formatProfitLossChip(amount: number) {
  const isProfit = amount > 0;
  return {
    label: isProfit ? "Profit" : "Loss",
    value: formatDollar(Math.abs(amount)) || "$0",
    className: isProfit
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
      : "bg-red-50 text-red-700 ring-red-200",
  };
}

function displayDollar(value?: number | string | null) {
  return formatDollar(value) || "—";
}

function getLocationCode(
  item: FreightForward,
  cfsList: Cfs[],
  sezList: Sez[]
): string {
  // Prefer explicit locationType so a leftover sez/cfs field after switching
  // types cannot override what was last saved.
  const locationType =
    item.locationType ?? (item.sez && !item.cfs ? "sez" : "cfs");

  if (locationType === "sez") {
    const stored = item.sez?.trim() ?? "";
    if (!stored) return "—";
    const match = sezList.find(
      (entry) => entry.code === stored || entry.name === stored
    );
    if (match) return match.code;
    return stored.split(/\s*[-–|]\s*/)[0]?.trim() || stored;
  }

  const stored = item.cfs?.trim() ?? "";
  if (!stored) return "—";
  const match = cfsList.find(
    (entry) => entry.code === stored || entry.name === stored
  );
  if (match) return match.code;
  return stored.split(/\s*[-–|]\s*/)[0]?.trim() || stored;
}

const emptyForm = (): FreightForwardFormData => ({
  jobNumber: "",
  ezRefNumber: "",
  ezDate: "",
  tEzRefNumber: "",
  tEzDate: "",
  consignmentName: "",
  clientName: "",
  tradeTerms: "",
  mbl: "",
  hbl: "",
  blType: "",
  containers: [emptyContainer()],
  containerNumber: "",
  containerSize: "",
  containerType: "",
  etd: "",
  eta: "",
  vesselName: "",
  voyageNo: "",
  pol: "",
  pod: "",
  locationType: "cfs",
  cfs: undefined,
  sez: undefined,
  liner: "",
  agent: "",
  oceanFreightPerContainer: undefined,
  oceanFreight: undefined,
  exWorks: [],
  otherExpenses: [],
  totalExpenses: undefined,
  billedAmount: undefined,
  creditNote: undefined,
  paymentType: "",
  paymentDate: "",
  status: "in_process",
  useForImport: false,
});

function formatDate(value?: string) {
  if (!value) return "—";
  return value;
}

function toFormData(item: FreightForward): FreightForwardFormData {
  const containers = getContainersFromRecord(item);
  const normalizedContainers: FreightContainer[] = containers.length
    ? containers.map((c) => ({
        containerNumber: c.containerNumber ?? "",
        containerSize: c.containerSize ?? "",
        containerType: c.containerType ?? "",
      }))
    : [emptyContainer()];

  return {
    jobNumber: item.jobNumber ?? "",
    ezRefNumber: item.ezRefNumber ?? "",
    ezDate: item.ezDate ?? "",
    tEzRefNumber: item.tEzRefNumber ?? "",
    tEzDate: item.tEzDate ?? "",
    consignmentName: item.consignmentName,
    clientName: item.clientName ?? "",
    tradeTerms: item.tradeTerms ?? "",
    mbl: item.mbl,
    hbl: item.hbl,
    blType: item.blType ?? "",
    containers: normalizedContainers,
    containerNumber: normalizedContainers[0]?.containerNumber ?? item.containerNumber,
    containerSize: normalizedContainers[0]?.containerSize ?? item.containerSize ?? "",
    containerType: normalizedContainers[0]?.containerType ?? item.containerType ?? "",
    etd: item.etd ?? "",
    eta: item.eta ?? "",
    vesselName: item.vesselName ?? "",
    voyageNo: item.voyageNo ?? "",
    pol: item.pol ?? "",
    pod: item.pod ?? "",
    locationType: item.locationType ?? (item.sez ? "sez" : "cfs"),
    cfs: item.cfs,
    sez: item.sez,
    liner: item.liner ?? "",
    agent: item.agent ?? "",
    oceanFreightPerContainer: getOceanFreightPerContainer(item),
    oceanFreight: getTotalOceanFreight(item),
    exWorks: item.exWorks ?? [],
    otherExpenses: item.otherExpenses ?? [],
    billedAmount: normalizeBilledAmountInput(
      item.billedAmount ?? item.buildAmount
    ),
    creditNote: parseAmount(item.creditNote),
    totalExpenses: computeTotalExpenses(
      item.exWorks,
      item.otherExpenses,
      getTotalOceanFreight(item),
      item.totalExpenses
    ),
    paymentType: item.paymentType ?? "",
    paymentDate: item.paymentDate ?? "",
    status: item.status ?? "in_process",
    useForImport: item.useForImport ?? false,
  };
}

function removeUndefined<T extends object>(obj: T): T {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  ) as T;
}

function buildPayload(form: FreightForwardFormData): Record<string, unknown> {
  const containers = (form.containers ?? [])
    .map((c) =>
      removeUndefined({
        containerNumber: c.containerNumber.trim().toUpperCase(),
        containerSize: c.containerSize?.trim() || undefined,
        containerType: c.containerType?.trim() || undefined,
      })
    )
    .filter((c) => c.containerNumber);

  const primary = containers[0];
  const perContainer = parseAmount(form.oceanFreightPerContainer);
  const totalOceanFreight = (perContainer ?? 0) * Math.max(1, containers.length);

  const raw: Record<string, unknown> = {
    jobNumber: form.jobNumber?.trim() || undefined,
    ezRefNumber: form.ezRefNumber?.trim() || undefined,
    ezDate: form.ezDate || undefined,
    tEzRefNumber: form.tEzRefNumber?.trim() || undefined,
    tEzDate: form.tEzDate || undefined,
    consignmentName: form.consignmentName.trim(),
    clientName: form.clientName?.trim() || undefined,
    tradeTerms: form.tradeTerms || undefined,
    mbl: form.mbl.trim(),
    hbl: form.hbl.trim(),
    blType: form.blType || undefined,
    containers,
    containerNumber: primary?.containerNumber,
    containerSize: primary?.containerSize,
    containerType: primary?.containerType,
    etd: form.etd || undefined,
    eta: form.eta || undefined,
    vesselName: form.vesselName?.trim() || undefined,
    // Saved even when blank, so a wrong number can be removed.
    voyageNo: form.voyageNo?.trim() ?? "",
    pol: form.pol?.trim() || undefined,
    pod: form.pod?.trim() || undefined,
    liner: form.liner?.trim() || undefined,
    agent: form.agent?.trim() || undefined,
    oceanFreightPerContainer: perContainer,
    oceanFreight: totalOceanFreight || undefined,
    paymentType: form.paymentType || undefined,
    paymentDate: form.paymentDate || undefined,
    totalExpenses:
      sumExpenseItems(form.exWorks) +
      sumExpenseItems(form.otherExpenses) +
      totalOceanFreight,
    billedAmount: normalizeBilledAmountInput(form.billedAmount) ?? 0,
    creditNote: parseAmount(form.creditNote),
    exWorks: (form.exWorks ?? []).filter((i) => i.name.trim() || i.amount),
    otherExpenses: (form.otherExpenses ?? []).filter((i) => i.name.trim() || i.amount),
    locationType: form.locationType,
    cfs: form.locationType === "cfs" && form.cfs ? form.cfs : undefined,
    sez: form.locationType === "sez" && form.sez ? form.sez : undefined,
    status: form.status,
    useForImport: form.useForImport ?? false,
  };
  return removeUndefined(raw);
}

export default function FreightForwardPage() {
  // ── Data ──────────────────────────────────────────────────────────────────
  const [rows, setRows] = useState<FreightForward[]>([]);
  const [loading, setLoading] = useState(true);
  const [countsReady, setCountsReady] = useState(false);
  const [total, setTotal] = useState(0);

  const [page, setPage] = useState(0); // 0-indexed
  const [pageSize, setPageSize] = usePageSize("freight.pageSize.v1");
  const { view, setView, hidden, toggleColumn, showAllColumns } = useImportTableView("freight");
  const [cursors, setCursors] = useState<(DocumentSnapshot | null)[]>([null]);

  // ── Card counts (non-deleted records only) ─────────────────────────────────
  const [cardCounts, setCardCounts] = useState({
    inProcess: 0,
    next7Days: 0,
    momentum: 0,
    split_manifest: 0,
    billing: 0,
    receivable: 0,
    payable: 0,
    completed: 0,
    incomplete: 0,
  });

  // ── Filters ───────────────────────────────────────────────────────────────
  const [activeCard, setActiveCard] = useState<CardFilter>(null);
  const [searchValue, setSearchValue] = useState("");
  const [debouncedSearchValue, setDebouncedSearchValue] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [exporting, setExporting] = useState(false);
  const [sortKey, setSortKey] = useState<FreightSortKey>("eta");
  const [sortDir, setSortDir] = useState<FreightSortDir>("asc");

  const isSearching = debouncedSearchValue.trim().length > 0;

  // Auto-scroll-to-error can fight the user's taps/typing on mobile.
  // Initialize from `window` immediately to avoid a race on the first Save attempt.
  const isCoarsePointerRef = useRef(
    typeof window !== "undefined" &&
      ((window.matchMedia?.("(pointer: coarse)")?.matches ?? false) ||
        (navigator.maxTouchPoints ?? 0) > 0)
  );

  useEffect(() => {
    isCoarsePointerRef.current =
      typeof window !== "undefined" &&
      ((window.matchMedia?.("(pointer: coarse)")?.matches ?? false) ||
        (navigator.maxTouchPoints ?? 0) > 0);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchValue(searchValue);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchValue]);

  // ── Lookups ───────────────────────────────────────────────────────────────
  const [cfsList, setCfsList] = useState<Cfs[]>([]);
  const [sezList, setSezList] = useState<Sez[]>([]);
  const [containerSizes, setContainerSizes] = useState<ConfigItem[]>([]);
  const [containerTypes, setContainerTypes] = useState<ConfigItem[]>([]);
  const [paymentTypes, setPaymentTypes] = useState<ConfigItem[]>([]);
  const [blTypes, setBlTypes] = useState<ConfigItem[]>([]);
  const [tradeTermsList, setTradeTermsList] = useState<ConfigItem[]>([]);
  const [vesselOptions, setVesselOptions] = useState<ConfigItem[]>([]);
  const [kycList, setKycList] = useState<Kyc[]>([]);
  const [proformaOpen, setProformaOpen] = useState(false);
  const [timelinePopupOpen, setTimelinePopupOpen] = useState(false);
  const [timelineRecord, setTimelineRecord] = useState<FreightForward | null>(null);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const rowClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Drawer ────────────────────────────────────────────────────────────────
  const [drawerMode, setDrawerMode] = useState<DrawerMode>(null);
  const [selected, setSelected] = useState<FreightForward | null>(null);

  // ── Form ──────────────────────────────────────────────────────────────────
  const [form, setForm] = useState<FreightForwardFormData>(emptyForm());
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);

  const [mblFiles, setMblFiles] = useState<File[]>([]);
  const [hblFiles, setHblFiles] = useState<File[]>([]);
  const [billedAmountFile, setBilledAmountFile] = useState<File | null>(null);
  const [creditNoteFile, setCreditNoteFile] = useState<File | null>(null);
  const [paymentDateFile, setPaymentDateFile] = useState<File | null>(null);
  const [debitFiles, setDebitFiles] = useState<File[]>([]);
  const [existingMblDocs, setExistingMblDocs] = useState<FreightForwardDocument[]>([]);
  const [existingHblDocs, setExistingHblDocs] = useState<FreightForwardDocument[]>([]);
  const [existingBilledAmountDoc, setExistingBilledAmountDoc] = useState<FreightForwardDocument | undefined>();
  const [existingCreditNoteDoc, setExistingCreditNoteDoc] = useState<FreightForwardDocument | undefined>();
  const [existingPaymentDateDoc, setExistingPaymentDateDoc] = useState<FreightForwardDocument | undefined>();
  const [existingDebitDocs, setExistingDebitDocs] = useState<FreightForwardDocument[]>([]);

  // ── BL scan (new jobs only) ───────────────────────────────────────────────
  const {
    scanning,
    scanStatus,
    isWaitingForScan,
    startScan,
    undoScan,
    resetScans,
    learnScans,
  } = useFreightBlScan({
    form,
    setForm,
    onFilled: () => {
      setErrors({});
      setSubmitError("");
    },
  });

  // ── Delete ────────────────────────────────────────────────────────────────
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // ── Auth ──────────────────────────────────────────────────────────────────
  const [user, setUser] = useState<ImportSessionUser | null>(null);
  const isAdmin = user?.role === "admin";
  /** False when the admin gave this user View-only access to the FF Job List. */
  const canEdit = canEditAppModule(user, "freight_forward");

  type UserRole = "admin" | "user" | "accountant";
  const userRole: UserRole = (user?.role as UserRole) ?? "admin";
  const allowedStatuses: Record<UserRole, FreightForwardStatus[]> = {
    admin: FREIGHT_FORWARD_STATUSES.map((s) => s.value),
    user: [
      FreightForwardStatusObject.IN_PROCESS,
      FreightForwardStatusObject.MOMENTUM,
      FreightForwardStatusObject.SPLIT_MANIFEST,
    ],
    accountant: [
      FreightForwardStatusObject.BILLING,
      FreightForwardStatusObject.RECEIVABLE,
      FreightForwardStatusObject.PAYABLE,
      FreightForwardStatusObject.COMPLETED,
    ],
  };

  const availableStatuses = FREIGHT_FORWARD_STATUSES.filter((status) =>
    allowedStatuses[userRole].includes(status.value)
  );

  const totalExWorksAmount = sumExpenseItems(form.exWorks);
  const totalOtherExpensesAmount = sumExpenseItems(form.otherExpenses);
  const filledContainerCount = Math.max(
    1,
    (form.containers ?? []).filter((c) => c.containerNumber.trim()).length ||
      (form.containers ?? []).length
  );
  const totalOceanFreightAmount =
    (parseAmount(form.oceanFreightPerContainer) ?? 0) * filledContainerCount;
  const totalExpensesAmount =
    totalExWorksAmount + totalOtherExpensesAmount + totalOceanFreightAmount;
  const profitLossAmount = computeProfitLoss(
    form.creditNote,
    form.billedAmount,
    totalExpensesAmount
  );

  const selectedCfs =
    form.locationType === "cfs"
      ? cfsList.find((item) => item.code === form.cfs)
      : undefined;

  const selectedSez =
    form.locationType === "sez"
      ? sezList.find((item) => item.code === form.sez)
      : undefined;

  const selectedLocation = selectedCfs ?? selectedSez;

  const selectedConsigneeKyc = kycList.find(
    (kyc) => kyc.companyName === form.consignmentName
  );

  const handleCardClick = (card: CardFilter) => {
    setActiveStatus(null);
    setCursors([null]);
    setActiveCard((prev) => (prev === card ? null : card));
  };

  const STATUS_CHIPS = [
    { label: "Billing", value: "billing", count: cardCounts.billing },
    { label: "Receivable", value: "receivable", count: cardCounts.receivable },
    { label: "Payable", value: "payable", count: cardCounts.payable },
  ];

  const [activeStatus, setActiveStatus] = useState<string | null>(null);

  const loadStatusRecords = (status: string) => {
    setActiveCard(null);
    // Tapping the selected card again shows all jobs, like the other cards.
    setActiveStatus((current) => (current === status ? null : status));
    setCursors([null]);
    setPage(0);
  };

  const clearStatusFilter = () => {
    setActiveStatus(null);
    setCursors([null]);
    setPage(0);
  };

  const summaryCards = [
    { key: "inProcess" as CardFilter, label: "In Process", count: cardCounts.inProcess },
    { key: "next7Days" as CardFilter, label: "Next 7 Days", count: cardCounts.next7Days },
    { key: "momentum" as CardFilter, label: "Movement", count: cardCounts.momentum },
    { key: "split_manifest" as CardFilter, label: "Split Manifest", count: cardCounts.split_manifest },
    {
      key: "completed" as CardFilter,
      label: "Completed / Incomplete",
      count: cardCounts.completed,
      // Deleted jobs are never included in either number.
      displayCount: `${cardCounts.completed} / ${cardCounts.incomplete}`,
    },
  ];

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // ── Load card counts via getCountFromServer ────────────────────────────────
  const loadCounts = useCallback(async () => {
    try {
      // Counts come from the live synced store; saves mark it for a server check.
      const counts = await getFreightForwardCardCounts();
      setCardCounts(counts);
      setCountsReady(true);
    } catch (error) {
      console.error("Failed to load freight forward counts:", error);
    }
  }, []);

  const loadPage = useCallback(
    async (
      pageIndex: number,
      cursorList?: (DocumentSnapshot | null)[],
      silent = false
    ) => {
      // Silent = live refresh: keep the current rows on screen while reloading.
      if (!silent) setLoading(true);
      try {
        const pageCursors = cursorList ?? cursors;
        const result = await getFreightForwardPaginated({
          activeCard,
          activeStatus,
          etaFrom: dateFrom || undefined,
          etaTo: dateTo || undefined,
          searchField: "all",
          searchValue: debouncedSearchValue,
          sortKey,
          sortDir,
          pageSize,
          pageIndex,
          cursor: pageCursors[pageIndex] ?? null,
        });

        setRows(result.items);
        setTotal(result.total);

        if (result.mode === "server" && result.lastDoc) {
          setCursors((prev) => {
            const next = cursorList ? [...cursorList] : [...prev];
            next[pageIndex + 1] = result.lastDoc;
            return next;
          });
        } else if (result.mode === "client") {
          setCursors([null]);
        }
      } catch (error) {
        console.error("Failed to load freight forward list:", error);
        if (!silent) {
          setRows([]);
          setTotal(0);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [
      activeCard,
      activeStatus,
      cursors,
      dateFrom,
      dateTo,
      debouncedSearchValue,
      pageSize,
      sortKey,
      sortDir,
    ]
  );

  const WORKFLOW = [
    FreightForwardStatusObject.IN_PROCESS,
    FreightForwardStatusObject.MOMENTUM,
    FreightForwardStatusObject.SPLIT_MANIFEST,
    FreightForwardStatusObject.BILLING,
    FreightForwardStatusObject.RECEIVABLE,
    FreightForwardStatusObject.PAYABLE,
    FreightForwardStatusObject.COMPLETED,
  ];

const handleStatusUpdate = async (
  nextStatus: FreightForwardStatus,
  record?: FreightForward
) => {
    const target = record ?? selected;
    if (!target?.id || !user || !canEdit) return;
    if (!canUpdateToStatus(nextStatus, target.statusTimeline)) return;

    await updateWorkflowStatus(
        target.id,
        nextStatus,
        user.username!
    );

    const nextTimeline = [
      ...(target.statusTimeline ?? []),
      {
        status: nextStatus,
        updatedBy: user.username ?? "Unknown",
        updatedAt: Timestamp.now(),
      },
    ];
    const updated = {
      ...target,
      status: nextStatus,
      statusTimeline: nextTimeline,
      ...computePipelineFlags(nextTimeline),
    };

    if (selected?.id === target.id) {
      setSelected(updated);
    }
    if (timelineRecord?.id === target.id) {
      setTimelineRecord(updated);
    }
    await reload();
};

  const handleMovementStatusUpdate = async (
    movementStatus: ImportMovementStatus,
    record?: FreightForward
  ) => {
    const target = record ?? selected;
    if (!target?.id || !user || !canEdit) return;

    const updated = await updateImportLinerStage(
      target.id,
      "movement",
      movementStatus,
      user.username ?? "Unknown"
    );
    if (selected?.id === target.id) setSelected(updated);
    if (timelineRecord?.id === target.id) setTimelineRecord(updated);
    await reload();
  };

  const closeTimelinePopup = () => {
    setTimelinePopupOpen(false);
    setTimelineRecord(null);
  };

  const openTimelinePopup = async (item: FreightForward) => {
    if (!item.id) return;

    setTimelinePopupOpen(true);
    setTimelineRecord(item); // job no. in the header straight away
    setTimelineLoading(true);
    try {
      const latest = await getFreightForwardById(item.id);
      setTimelineRecord(latest ?? item);
    } finally {
      setTimelineLoading(false);
    }
  };

  const handleRowClick = (item: FreightForward) => {
    if (rowClickTimerRef.current) {
      clearTimeout(rowClickTimerRef.current);
    }
    rowClickTimerRef.current = setTimeout(() => {
      openTimelinePopup(item);
      rowClickTimerRef.current = null;
    }, 250);
  };

  const handleRowDoubleClick = (item: FreightForward) => {
    if (rowClickTimerRef.current) {
      clearTimeout(rowClickTimerRef.current);
      rowClickTimerRef.current = null;
    }
    closeTimelinePopup();
    openView(item);
  };

  // Re-fetch from scratch whenever filters change
  useEffect(() => {
    setCursors([null]);
    setPage(0);
    loadCounts();
    loadPage(0, [null]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCard, activeStatus, dateFrom, dateTo, debouncedSearchValue, pageSize, sortKey, sortDir]);

  const reload = async () => {
    await loadPage(page);
    await loadCounts();
  };

  // Any job saved by any user → refresh the current page and cards in place.
  useFreightForwardLiveRefresh(() => {
    void loadPage(page, undefined, true);
    void loadCounts();
  });

  useEffect(() => {
    const stored = sessionStorage.getItem("user");
    if (stored) setUser(JSON.parse(stored));
    loadLookups();
  }, []);

  const loadLookups = async () => {
    const [cfs, sez, sizes, types, payments, blTypeItems, tradeTerms, vessels, kyc] = await Promise.all([
      getCfsList(),
      getSezList(),
      getConfigByCategory("container_size"),
      getConfigByCategory("container_type"),
      getConfigByCategory("payment_type"),
      getConfigByCategory("bl_type"),
      getConfigByCategory("trade_terms"),
      getConfigByCategory("vessel"),
      getKyc(),
    ]);
    setCfsList(cfs);
    setSezList(sez);
    setContainerSizes(sizes);
    setContainerTypes(types);
    setPaymentTypes(payments);
    setBlTypes(blTypeItems);
    setTradeTermsList(tradeTerms);
    setVesselOptions(vessels);
    setKycList(kyc);
  };

  // ── Pagination ────────────────────────────────────────────────────────────
  const goNext = () => {
    const nextPage = page + 1;
    setPage(nextPage);
    loadPage(nextPage);
  };

  const goPrev = () => {
    const prevPage = page - 1;
    setPage(prevPage);
    loadPage(prevPage);
  };

  // ── Drawer helpers ────────────────────────────────────────────────────────
  const closeDrawer = () => {
    setDrawerMode(null);
    setSelected(null);
    setProformaOpen(false);
    setForm(emptyForm());
    setErrors({});
    setSubmitError("");
    resetDocumentFiles();
  };

  const resetDocumentFiles = () => {
    resetScans();
    setMblFiles([]);
    setHblFiles([]);
    setBilledAmountFile(null);
    setCreditNoteFile(null);
    setPaymentDateFile(null);
    setDebitFiles([]);
    setExistingMblDocs([]);
    setExistingHblDocs([]);
    setExistingBilledAmountDoc(undefined);
    setExistingCreditNoteDoc(undefined);
    setExistingPaymentDateDoc(undefined);
    setExistingDebitDocs([]);
  };

  const loadDocumentFiles = (item: FreightForward) => {
    setMblFiles([]);
    setHblFiles([]);
    setBilledAmountFile(null);
    setCreditNoteFile(null);
    setPaymentDateFile(null);
    setDebitFiles([]);
    const mblExisting: FreightForwardDocument[] = item.mblDocs?.length
      ? item.mblDocs
      : item.mblUrl
        ? [item.mblUrl]
        : [];
    const hblExisting: FreightForwardDocument[] = item.hblDocs?.length
      ? item.hblDocs
      : item.hblUrl
        ? [item.hblUrl]
        : [];
    setExistingMblDocs(mblExisting);
    setExistingHblDocs(hblExisting);
    setExistingBilledAmountDoc(item.billedAmountUrl);
    setExistingCreditNoteDoc(item.creditNoteUrl);
    setExistingPaymentDateDoc(item.paymentDateUrl);
    setExistingDebitDocs(item.debitDocuments ?? []);
  };

  const openAdd = () => {
    if (!canEdit) return;
    setSelected(null);
    setErrors({});
    setSubmitError("");
    setDrawerMode("add");
    setForm(emptyForm());
  };

  const openEdit = (item: FreightForward) => {
    if (!canEdit) return;
    setSelected(item);
    setForm(toFormData(item));
    loadDocumentFiles(item);
    setErrors({});
    setSubmitError("");
    setDrawerMode("edit");
  };

  const openView = async (item: FreightForward) => {
      // Open at once with the row's data, then swap in the latest copy.
      setSelected(item);
      setDrawerMode("view");
      const latest = await getFreightForwardById(item.id!);
      if (latest) {
          setSelected((current) => (current?.id === item.id ? latest : current));
      }
  };

  const drawerOpen = drawerMode !== null;

  // ── Form helpers ──────────────────────────────────────────────────────────
  const fieldClass = (key: string) =>
    `w-full rounded-xl border px-3 py-2 text-xs outline-none transition focus:ring-2 ${isWaitingForScan(key) ? "bl-scan-field " : ""}${errors[key]
      ? "border-red-400 focus:ring-red-100"
      : "border-zinc-300 bg-white focus:border-primary focus:ring-primary-light"
    }`;

  const clearError = (key: string) => {
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const scrollReqRef = useRef<number | null>(null);

  const scrollToFirstError = (errorKeys: string[]) => {
    if (!errorKeys.length) return;
    if (isCoarsePointerRef.current) return;
    if (scrollReqRef.current) {
      cancelAnimationFrame(scrollReqRef.current);
    }
    scrollReqRef.current = requestAnimationFrame(() => {
      document
        .querySelector(`[data-field="${errorKeys[0]}"]`)
        ?.scrollIntoView({ behavior: "auto", block: "nearest" });
      scrollReqRef.current = null;
    });
  };

  const clearPendingScroll = () => {
    if (scrollReqRef.current) {
      cancelAnimationFrame(scrollReqRef.current);
      scrollReqRef.current = null;
    }
  };

  const validate = (): boolean => {
    const next: FormErrors = {};

    if (!form.consignmentName.trim()) {
      next.consignmentName = "Consignee Name is required.";
    }
    if (!form.mbl.trim()) {
      next.mbl = "MBL is required.";
    }
    if (!form.hbl.trim()) {
      next.hbl = "HBL is required.";
    }

    const containers = form.containers ?? [];
    let hasValidContainer = false;

    containers.forEach((container, index) => {
      const number = container.containerNumber.trim().toUpperCase();
      if (!number) {
        if (containers.length === 1 || index === 0) {
          next[`containers.${index}.containerNumber`] = "Container Number is required.";
        }
        return;
      }
      if (!CONTAINER_NUMBER_REGEX.test(number)) {
        next[`containers.${index}.containerNumber`] =
          "Format must be 4 uppercase letters followed by 7 digits (e.g. ABCD1234567).";
        return;
      }
      hasValidContainer = true;
    });

    if (!hasValidContainer && !next["containers.0.containerNumber"]) {
      next["containers.0.containerNumber"] = "At least one container is required.";
    }

    setErrors(next);
    const errorKeys = Object.keys(next);
    if (errorKeys.length > 0) {
      setSubmitError("Please correct the required fields highlighted below.");
      scrollToFirstError(errorKeys);
      return false;
    }

    return true;
  };

  const handleSave = async () => {
    if (saving || scanning) return;
    setSubmitError("");
    if (!canEdit) {
      setSubmitError("You have view-only access to Freight Forward.");
      return;
    }
    if (!validate()) return;

    // ── Duplicate check (MBL / HBL / Container No.) ────────────────────────
    // Prevent saving a job with identifiers that already exist in other records.
    const excludeId = selected?.id;
    const normalizedMbl = form.mbl.trim().toLowerCase();
    const normalizedHbl = form.hbl.trim().toLowerCase();
    const containerNumbers = [
      ...(form.containers ?? []),
    ]
      .map((c) => c.containerNumber.trim().toUpperCase())
      .filter(Boolean);

    const uniqueContainerNumbers = Array.from(new Set(containerNumbers));

    const dupErrors: FormErrors = {};
    let dupMessage = "";
    // Check against the latest server data (another user may have just saved).
    invalidateFreightForwardListCache();

    const findCandidates = async (searchField: string, searchValue: string) => {
      const result = await getFreightForwardPaginated({
        activeCard: null,
        activeStatus: null,
        etaFrom: undefined,
        etaTo: undefined,
        searchField,
        searchValue,
        sortKey: "eta",
        sortDir: "asc",
        pageSize: 5000,
        pageIndex: 0,
        cursor: null,
      });
      return result.items;
    };

    // Jobs saved with a duplicate MBL (allowed per user) stay editable.
    const mblUnchanged =
      !!selected && (selected.mbl ?? "").trim().toLowerCase() === normalizedMbl;

    if (normalizedMbl && !mblUnchanged) {
      const candidates = await findCandidates("mbl", form.mbl.trim());
      const conflict = candidates.find(
        (r) =>
          r.id !== excludeId &&
          (r.mbl ?? "").trim().toLowerCase() === normalizedMbl
      );
      if (conflict) {
        dupMessage = `MBL already exists in job ${conflict.jobNumber || "—"}.`;
        dupErrors.mbl = dupMessage;
      }
    }

    if (!dupMessage && normalizedHbl) {
      const candidates = await findCandidates("hbl", form.hbl.trim());
      const conflict = candidates.find(
        (r) =>
          r.id !== excludeId &&
          (r.hbl ?? "").trim().toLowerCase() === normalizedHbl
      );
      if (conflict) {
        dupMessage = `HBL already exists in job ${conflict.jobNumber || "—"}.`;
        dupErrors.hbl = dupMessage;
      }
    }

    if (!dupMessage && uniqueContainerNumbers.length) {
      for (const cNo of uniqueContainerNumbers) {
        const candidates = await findCandidates("containerNumber", cNo);
        const conflict = candidates.find(
          (r) =>
            r.id !== excludeId &&
            getContainersFromRecord(r).some(
              (ct) => (ct.containerNumber ?? "").trim().toUpperCase() === cNo
            )
        );
        if (conflict) {
          dupMessage = `Container ${cNo} already exists in job ${
            conflict.jobNumber || "—"
          }.`;

          // Mark all rows that have this conflicting container number.
          (form.containers ?? []).forEach((row, idx) => {
            const rowNo = row.containerNumber.trim().toUpperCase();
            if (rowNo && rowNo === cNo) {
              dupErrors[`containers.${idx}.containerNumber`] = dupMessage;
            }
          });
          break;
        }
      }
    }

    if (dupMessage) {
      setErrors(dupErrors);
      setSubmitError(dupMessage);
      scrollToFirstError(Object.keys(dupErrors));
      return;
    }

    const username = user?.username ?? "unknown";
    setSaving(true);
    try {
      const uploadIfNeeded = async (
        file: File | null,
        folder: string,
        existing?: FreightForwardDocument
      ) => {
        if (!file) return existing;
        return uploadDocument(file, folder);
      };

      const newMblDocs = await Promise.all(
        mblFiles.map((file) => uploadDocument(file, "freight-forward/mbl"))
      );
      const newHblDocs = await Promise.all(
        hblFiles.map((file) => uploadDocument(file, "freight-forward/hbl"))
      );
      const mblDocs = [...existingMblDocs, ...newMblDocs];
      const hblDocs = [...existingHblDocs, ...newHblDocs];

      const [billedAmountUrl, creditNoteUrl, paymentDateUrl] = await Promise.all([
        uploadIfNeeded(billedAmountFile, "freight-forward/billed-amount", existingBilledAmountDoc),
        uploadIfNeeded(creditNoteFile, "freight-forward/credit-note", existingCreditNoteDoc),
        uploadIfNeeded(paymentDateFile, "freight-forward/payment-date", existingPaymentDateDoc),
      ]);

      const newDebitDocs = await Promise.all(
        debitFiles.map((file) => uploadDocument(file, "freight-forward/debit-note"))
      );

      const payload = removeUndefined({
        ...buildPayload(form),
        mblUrl: mblDocs[0],
        hblUrl: hblDocs[0],
        mblDocs,
        hblDocs,
        billedAmountUrl,
        creditNoteUrl,
        paymentDateUrl,
        debitDocuments: [...existingDebitDocs, ...newDebitDocs],
      });

      if (selected?.id) {
        await updateFreightForward(selected.id, payload as Partial<FreightForwardFormData>, username);
      } else {
        await createFreightForward(payload as FreightForwardFormData, username);
        learnScans(form, username);
      }
      closeDrawer();
      await reload();
    } catch (err) {
      console.error("Save error:", err);
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Unable to save freight forward record. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateReport = async () => {
    if (!dateFrom || !dateTo) return;
    setExporting(true);
    try {
      const data = await getFreightForwardForExport(dateFrom, dateTo);
      if (!data.length) return;
      exportFreightForwardToExcel(data, dateFrom, dateTo);
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId || !canEdit) return;
    await softDeleteFreightForward(deleteId, user?.username ?? "unknown");
    setDeleteId(null);
    await reload();
  };

  const setLocationType = (type: "cfs" | "sez") => {
    setForm({ ...form, locationType: type, cfs: undefined, sez: undefined });
  };

  const addContainer = () =>
    setForm({
      ...form,
      containers: [...(form.containers ?? []), emptyContainer()],
    });

  const updateContainer = (
    index: number,
    field: keyof FreightContainer,
    value: string
  ) => {
    const items = [...(form.containers ?? [])];
    items[index] = {
      ...items[index],
      [field]: field === "containerNumber" ? value.toUpperCase() : value,
    };
    setForm({
      ...form,
      containers: items,
      containerNumber: items[0]?.containerNumber ?? "",
      containerSize: items[0]?.containerSize ?? "",
      containerType: items[0]?.containerType ?? "",
    });
    clearError(`containers.${index}.containerNumber`);
  };

  const removeContainer = (index: number) => {
    const items = [...(form.containers ?? [])];
    if (items.length <= 1) return;
    items.splice(index, 1);
    setForm({
      ...form,
      containers: items,
      containerNumber: items[0]?.containerNumber ?? "",
      containerSize: items[0]?.containerSize ?? "",
      containerType: items[0]?.containerType ?? "",
    });
  };

  const addExWorks = () => setForm({ ...form, exWorks: [...(form.exWorks ?? []), emptyExpenseItem()] });

  const updateExWorks = (index: number, field: keyof ExWorksItem, value: string | number) => {
    const items = [...(form.exWorks ?? [])];
    items[index] = { ...items[index], [field]: value };
    setForm({ ...form, exWorks: items });
  };

  const removeExWorks = (index: number) => {
    const items = [...(form.exWorks ?? [])];
    items.splice(index, 1);
    setForm({ ...form, exWorks: items });
  };

  const addOtherExpenses = () =>
    setForm({ ...form, otherExpenses: [...(form.otherExpenses ?? []), emptyExpenseItem()] });

  const updateOtherExpenses = (index: number, field: keyof ExpenseItem, value: string | number) => {
    const items = [...(form.otherExpenses ?? [])];
    items[index] = { ...items[index], [field]: value };
    setForm({ ...form, otherExpenses: items });
  };

  const removeOtherExpenses = (index: number) => {
    const items = [...(form.otherExpenses ?? [])];
    items.splice(index, 1);
    setForm({ ...form, otherExpenses: items });
  };

  const currencyInputClass = (key: string, extra = "") =>
    `pl-7 ${extra} ${fieldClass(key)}`;

  const handleColumnSort = (key: FreightSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
    setPage(0);
    setCursors([null]);
  };

  type ListColumn = {
    key: string;
    label: string;
    sortKey?: FreightSortKey;
  };

  const allColumns: ListColumn[] = [
    { key: "jobNumber", label: "FF No", sortKey: "jobNumber" },
    { key: "ezNo", label: "Z EZ No", sortKey: "ezRefNumber" },
    { key: "tEzNo", label: "T EZ No" },
    { key: "blType", label: "BL Type" },
    { key: "agent", label: "Agent" },
    { key: "tradeTerms", label: "Trade Terms" },
    { key: "vessel", label: "Vessel / Voy No" },
    { key: "eta", label: "ETA", sortKey: "eta" },
    { key: "location", label: "Location" },
    { key: "consignee", label: "Consignee" },
    { key: "client", label: "Client" },
    { key: "mbl", label: "MBL" },
    { key: "hbl", label: "HBL" },
    { key: "containers", label: "Cont No" },
    { key: "status", label: "Status" },
  ];
  const shortColumns: ListColumn[] = [
    { key: "eta", label: "ETA", sortKey: "eta" },
    { key: "jobNumber", label: "Job, consignee and client", sortKey: "jobNumber" },
    { key: "vessel", label: "Vessel and MBL" },
    { key: "containers", label: "Containers" },
    { key: "progress", label: "Progress" },
    { key: "status", label: "Status" },
  ];
  const listColumns =
    view === "short"
      ? shortColumns
      : allColumns.filter((column) => !hidden.includes(column.key));

  /** Cells of the "All columns" view, keyed like `allColumns`. */
  const renderCell = (key: string, item: FreightForward) => {
    const plain = (value?: string) => <td key={key} className="whitespace-nowrap px-3 py-3">{value || "—"}</td>;
    switch (key) {
      case "jobNumber":
        return (
          <td key={key} className="whitespace-nowrap px-3 py-3 font-bold text-primary">
            {item.jobNumber || "—"}
            {item.useForImport && item.importJobNumber ? (
              <span className="mt-0.5 block text-[12px] font-normal text-zinc-500">
                Import {item.importJobNumber}
              </span>
            ) : null}
          </td>
        );
      case "ezNo":
        return <ImportEzCell key={key} item={item} type="z" />;
      case "tEzNo":
        return <ImportEzCell key={key} item={item} type="t" />;
      case "blType":
        return plain(item.blType);
      case "agent":
        return plain(item.agent);
      case "tradeTerms":
        return plain(item.tradeTerms);
      case "vessel":
        return plain(formatVesselVoyage(item));
      case "eta":
        return plain(formatDate(item.eta));
      case "location":
        return plain(getLocationCode(item, cfsList, sezList));
      case "consignee":
        return (
          <td key={key} className="min-w-[200px] px-3 py-3 font-medium text-zinc-900">
            {item.consignmentName || "—"}
          </td>
        );
      case "client":
        return <td key={key} className="min-w-[160px] px-3 py-3">{item.clientName || "—"}</td>;
      case "mbl":
        return plain(item.mbl);
      case "hbl":
        return plain(item.hbl);
      case "containers":
        return <ImportContainersCell key={key} item={item} className="py-3!" />;
      default:
        return (
          <td key={key} className="px-3 py-3">
            <StatusChip label={getFreightListStatusLabel(item.statusTimeline)} />
          </td>
        );
    }
  };

  // ── Render: form ──────────────────────────────────────────────────────────
  const renderForm = () => (
    <div className="flex min-h-full flex-col bg-background">
      <DrawerHeader
          icon={Ship}
        eyebrow="Freight Forward"
        title={drawerMode === "edit" ? `Edit ${selected?.jobNumber ?? "job"}` : "Add job"}
        subtitle="Fields marked with * are required."
        onClose={closeDrawer}
      />
      <div className="flex-1 p-4 sm:p-5">
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 px-3 py-3">
        <input
          type="checkbox"
          checked={form.useForImport ?? false}
          onChange={(event) =>
            setForm({ ...form, useForImport: event.target.checked })
          }
          className="mt-0.5 h-4 w-4 rounded border-zinc-300 accent-primary"
        />
        <span>
          <span className="block text-xs font-semibold text-zinc-900">
            Use this job for Import
          </span>
          <span className="mt-0.5 block text-[12px] text-zinc-500">
            The same job will appear in Import → Liner. Future FF edits will
            update Import automatically.
          </span>
        </span>
      </label>

      {submitError && (
        <div
          className={`mt-4 rounded-xl border px-3 py-2 text-xs ${
            Object.keys(errors).length > 0
              ? "border-amber-200 bg-amber-50 text-amber-800"
              : "border-red-200 bg-red-50 text-red-600"
          }`}
        >
          {submitError}
        </div>
      )}

      <div className="mt-4 space-y-4">
        <FormSection step={1} title="Bill of Lading" description="MBL, HBL and BL type details.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div data-field="mbl">
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                MBL <span className="text-red-500">*</span>
              </label>
              <input
                value={form.mbl}
                onChange={(e) => {
                  setForm({ ...form, mbl: e.target.value });
                  clearError("mbl");
                }}
                className={fieldClass("mbl")}
              />
              {errors.mbl && <p className="mt-1 text-[12px] text-red-500">{errors.mbl}</p>}
              <div className="mt-2">
                <MultiDocumentFileUpload
                  files={mblFiles}
                  existingFiles={existingMblDocs}
                  onFilesAdd={(f) => {
                    setMblFiles((prev) => [...prev, ...f]);
                    if (drawerMode === "add") f.forEach((file) => void startScan(file, false));
                  }}
                  onFileRemove={(i) => {
                    undoScan(mblFiles[i]);
                    setMblFiles((prev) => prev.filter((_, idx) => idx !== i));
                  }}
                  onExistingRemove={(i) => setExistingMblDocs((prev) => prev.filter((_, idx) => idx !== i))}
                />
              </div>
            </div>
            <div data-field="hbl">
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                HBL <span className="text-red-500">*</span>
              </label>
              <input
                value={form.hbl}
                onChange={(e) => {
                  setForm({ ...form, hbl: e.target.value });
                  clearError("hbl");
                }}
                className={fieldClass("hbl")}
              />
              {errors.hbl && <p className="mt-1 text-[12px] text-red-500">{errors.hbl}</p>}
              <div className="mt-2">
                <MultiDocumentFileUpload
                  files={hblFiles}
                  existingFiles={existingHblDocs}
                  onFilesAdd={(f) => {
                    setHblFiles((prev) => [...prev, ...f]);
                    if (drawerMode === "add") f.forEach((file) => void startScan(file, true));
                  }}
                  onFileRemove={(i) => {
                    undoScan(hblFiles[i]);
                    setHblFiles((prev) => prev.filter((_, idx) => idx !== i));
                  }}
                  onExistingRemove={(i) => setExistingHblDocs((prev) => prev.filter((_, idx) => idx !== i))}
                />
              </div>
            </div>
          </div>

          {drawerMode === "add" && !mblFiles.length && !hblFiles.length && (
            <p className="text-[12px] text-zinc-400">
              Attach the MBL or HBL (PDF or image) and the job details are filled for you.
            </p>
          )}
          {scanStatus}

          <div>
            <label className="mb-1 block text-[12px] font-medium text-zinc-600">BL Type</label>
            <select
              value={form.blType ?? ""}
              onChange={(e) => setForm({ ...form, blType: e.target.value })}
              className={fieldClass("blType")}
            >
              <option value="">Select BL type</option>
              {blTypes.map((item) => (
                <option key={item.id} value={item.value}>
                  {item.value}
                </option>
              ))}
            </select>
          </div>
        </FormSection>

        <FormSection step={2} title="Job Reference" description="Job identity and external reference numbers.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">Job Number</label>
              <input
                value={form.jobNumber ?? ""}
                readOnly
                placeholder={drawerMode === "add" ? "Auto-generated on save" : undefined}
                className={`${fieldClass("jobNumber")} bg-zinc-100 cursor-not-allowed`}
              />
            </div>
            {/* New jobs get their EZ refs in the Z type and T type BE panels. */}
            {drawerMode === "edit" && (
              <>
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-zinc-600">Z EZ No</label>
                  <input value={form.ezRefNumber ?? ""} onChange={(e) => { setForm({ ...form, ezRefNumber: e.target.value }); clearError("ezRefNumber"); }} className={fieldClass("ezRefNumber")} />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-zinc-600">Z EZ Date</label>
                  <input type="date" value={form.ezDate ?? ""} onChange={(e) => setForm({ ...form, ezDate: e.target.value })} className={fieldClass("ezDate")} />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-zinc-600">T EZ No</label>
                  <input value={form.tEzRefNumber ?? ""} onChange={(e) => setForm({ ...form, tEzRefNumber: e.target.value })} className={fieldClass("tEzRefNumber")} />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-zinc-600">T EZ Date</label>
                  <input type="date" value={form.tEzDate ?? ""} onChange={(e) => setForm({ ...form, tEzDate: e.target.value })} className={fieldClass("tEzDate")} />
                </div>
              </>
            )}
          </div>
        </FormSection>

        <FormSection step={3} title="Parties" description="Consignee, client, and trade terms.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div data-field="consignmentName">
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                Consignee Name <span className="text-red-500">*</span>
              </label>
              <select
                value={form.consignmentName}
                onChange={(e) => {
                  setForm({ ...form, consignmentName: e.target.value });
                  clearError("consignmentName");
                }}
                className={fieldClass("consignmentName")}
              >
                <option value="">Select consignee from KYC</option>
                {form.consignmentName &&
                  !kycList.some((k) => k.companyName === form.consignmentName) && (
                    <option value={form.consignmentName}>{form.consignmentName}</option>
                  )}
                {kycList.map((kyc) => (
                  <option key={kyc.id ?? kyc.companyName} value={kyc.companyName}>
                    {kyc.companyName}
                  </option>
                ))}
              </select>
              {errors.consignmentName && (
                <p className="mt-1 text-[12px] text-red-500">{errors.consignmentName}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                Client Name
              </label>
              <input
                value={form.clientName ?? ""}
                onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                className={fieldClass("clientName")}
              />
            </div>
          </div>

          {selectedConsigneeKyc?.billingAddress && (
            <div className="rounded-xl border border-zinc-200 bg-zinc-100 px-3 py-2 text-xs text-zinc-600">
              <span className="font-medium text-zinc-700">Consignee address: </span>
              {selectedConsigneeKyc.billingAddress}
            </div>
          )}

          <div>
            <label className="mb-1 block text-[12px] font-medium text-zinc-600">
              Trade Terms
            </label>
            <select
              value={form.tradeTerms ?? ""}
              onChange={(e) => setForm({ ...form, tradeTerms: e.target.value })}
              className={fieldClass("tradeTerms")}
            >
              <option value="">Select trade terms</option>
              {tradeTermsList.map((item) => (
                <option key={item.id} value={item.value}>
                  {item.value}
                </option>
              ))}
            </select>
          </div>
        </FormSection>

        <FormSection
          step={4}
          title="Containers"
          description="Add one or more container numbers with size and type."
          action={
            <button
              type="button"
              onClick={addContainer}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[12px] text-zinc-600 hover:bg-zinc-50"
            >
              <Plus size={12} /> Add container
            </button>
          }
        >
          <div className="space-y-3">
            {(form.containers ?? []).map((container, index) => (
              <div
                key={index}
                className="rounded-xl border border-zinc-200 bg-white p-3"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[12px] font-medium text-zinc-500">
                    Container {index + 1}
                  </span>
                  {(form.containers ?? []).length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeContainer(index)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-50"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                <div className="space-y-2">
                  <div data-field={`containers.${index}.containerNumber`}>
                    <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                      Container Number <span className="text-red-500">*</span>
                    </label>
                    <input
                      value={container.containerNumber}
                      onChange={(e) =>
                        updateContainer(index, "containerNumber", e.target.value)
                      }
                      placeholder="ABCD1234567"
                      maxLength={11}
                      className={fieldClass(`containers.${index}.containerNumber`)}
                    />
                    {errors[`containers.${index}.containerNumber`] && (
                      <p className="mt-1 text-[12px] text-red-500">
                        {errors[`containers.${index}.containerNumber`]}
                      </p>
                    )}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                        Container Size
                      </label>
                      <select
                        value={container.containerSize ?? ""}
                        onChange={(e) =>
                          updateContainer(index, "containerSize", e.target.value)
                        }
                        className={fieldClass(`containers.${index}.containerSize`)}
                      >
                        <option value="">Select size</option>
                        {containerSizes.map((item) => (
                          <option key={item.id} value={item.value}>
                            {item.value}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                        Container Type
                      </label>
                      <select
                        value={container.containerType ?? ""}
                        onChange={(e) =>
                          updateContainer(index, "containerType", e.target.value)
                        }
                        className={fieldClass(`containers.${index}.containerType`)}
                      >
                        <option value="">Select type</option>
                        {containerTypes.map((item) => (
                          <option key={item.id} value={item.value}>
                            {item.value}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </FormSection>

        <FormSection step={5} title="Voyage & Route" description="Vessel schedule and port movement.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">Vessel Name</label>
              <ConfigTypeahead
                value={form.vesselName ?? ""}
                options={vesselOptions.map((item) => item.value)}
                onChange={(value) => setForm({ ...form, vesselName: value })}
                placeholder="Type vessel name"
                className={fieldClass("vesselName")}
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">Voy No</label>
              <input
                value={form.voyageNo ?? ""}
                onChange={(e) => setForm({ ...form, voyageNo: e.target.value.toUpperCase() })}
                placeholder="e.g. W048"
                className={fieldClass("voyageNo")}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">ETD</label>
              <input type="date" value={form.etd ?? ""} onChange={(e) => setForm({ ...form, etd: e.target.value })} className={fieldClass("etd")} />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">ETA</label>
              <input type="date" value={form.eta ?? ""} onChange={(e) => setForm({ ...form, eta: e.target.value })} className={fieldClass("eta")} />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">POL</label>
              <input value={form.pol ?? ""} onChange={(e) => setForm({ ...form, pol: e.target.value })} className={fieldClass("pol")} />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">POD</label>
              <input value={form.pod ?? ""} onChange={(e) => setForm({ ...form, pod: e.target.value })} className={fieldClass("pod")} />
            </div>
          </div>

          <div>
            <label className="mb-2 block text-[12px] font-medium text-zinc-600">Location</label>
            <div className="flex gap-1 rounded-xl border border-zinc-200 bg-zinc-50 p-1">
              {(["cfs", "sez"] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setLocationType(type)}
                  className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium uppercase transition
                    ${form.locationType === type
                      ? "bg-primary text-white shadow-md"
                      : "text-zinc-500 hover:bg-white hover:text-zinc-900"
                    }`}
                >
                  {type}
                </button>
              ))}
            </div>
            <div className="mt-3">
              {form.locationType === "cfs" ? (
                <select value={form.cfs ?? ""} onChange={(e) => setForm({ ...form, cfs: e.target.value ? e.target.value : undefined })} className={fieldClass("cfs")}>
                  <option value="">Select CFS</option>
                  {cfsList.map((item) => <option key={item.id} value={item.code}>{item.code}</option>)}
                </select>
              ) : (
                <select value={form.sez ?? ""} onChange={(e) => setForm({ ...form, sez: e.target.value ? e.target.value : undefined })} className={fieldClass("sez")}>
                  <option value="">Select SEZ</option>
                  {sezList.map((item) => <option key={item.id} value={item.code}>{item.code}</option>)}
                </select>
              )}
            </div>

            {selectedLocation && (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                    Name
                  </label>
                  <input
                    readOnly
                    value={selectedLocation.name}
                    className={`${fieldClass("location-name")} bg-zinc-100 cursor-not-allowed`}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                    Code
                  </label>
                  <input
                    readOnly
                    value={selectedLocation.code}
                    className={`${fieldClass("location-code")} bg-zinc-100 cursor-not-allowed`}
                  />
                </div>
                {(form.locationType === "cfs" && selectedCfs) && (
                  <>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                        PAN
                      </label>
                      <input
                        readOnly
                        value={selectedCfs.pan || '-'}
                        className={`${fieldClass("location-pan")} bg-zinc-100 cursor-not-allowed`}
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                        Bond
                      </label>
                      <input
                        readOnly
                        value={selectedCfs.bond || '-'}
                        className={`${fieldClass("location-bond")} bg-zinc-100 cursor-not-allowed`}
                      />
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </FormSection>

        <FormSection step={6} title="Carrier" description="Liner and agent details.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">Liner</label>
              <ConfigTypeahead value={form.liner ?? ""} options={LINER_NAMES} onChange={(value) => setForm({ ...form, liner: value })} className={fieldClass("liner")} />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">Agent</label>
              <input value={form.agent ?? ""} onChange={(e) => setForm({ ...form, agent: e.target.value })} className={fieldClass("agent")} />
            </div>
          </div>
        </FormSection>

        <FormSection step={7} title="Charges & Expenses" description="Ocean freight, ex-works and other cost lines.">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-zinc-600">
              Ocean Freight per container
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">$</span>
              <input
                type="number"
                value={form.oceanFreightPerContainer ?? ""}
                onChange={(e) =>
                  setForm({
                    ...form,
                    oceanFreightPerContainer:
                      e.target.value === "" ? undefined : Number(e.target.value),
                  })
                }
                className={currencyInputClass("oceanFreightPerContainer")}
              />
            </div>
            {totalOceanFreightAmount > 0 && (
              <div className="mt-2">
                <span className="inline-flex rounded-full bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-700 ring-1 ring-zinc-200">
                  Total Ocean Freight • {displayDollar(totalOceanFreightAmount)}
                  {filledContainerCount > 1 ? ` (${filledContainerCount} containers)` : ""}
                </span>
              </div>
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-[12px] font-medium text-zinc-600">Ex-Works</label>
              <button type="button" onClick={addExWorks} className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[12px] text-zinc-600 hover:bg-zinc-50">
                <Plus size={12} /> Add row
              </button>
            </div>
            {(form.exWorks ?? []).length === 0 ? (
              <p className="rounded-xl border border-dashed border-zinc-200 bg-white px-3 py-4 text-center text-[12px] text-zinc-400">
                No Ex-Works entries. Click &quot;Add row&quot; to add one.
              </p>
            ) : (
              <div className="space-y-2">
                {(form.exWorks ?? []).map((item, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <input
                      placeholder="Name"
                      value={item.name}
                      onChange={(e) => updateExWorks(index, "name", e.target.value)}
                      className={`w-64 ${fieldClass(`exWorks-name-${index}`)}`}
                    />

                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">$</span>
                      <input
                        type="number"
                        placeholder="Amount"
                        value={item.amount || ""}
                        onChange={(e) =>
                          updateExWorks(
                            index,
                            "amount",
                            e.target.value === "" ? 0 : Number(e.target.value)
                          )
                        }
                        className={currencyInputClass(`exWorks-amount-${index}`, "w-28")}
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => removeExWorks(index)}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-zinc-600">
              Total Ex-Works Amount
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">$</span>
              <input
                type="number"
                value={totalExWorksAmount}
                readOnly
                className={`${currencyInputClass("totalExWorks")} bg-zinc-100 cursor-not-allowed`}
              />
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-[12px] font-medium text-zinc-600">Other Expenses</label>
              <button type="button" onClick={addOtherExpenses} className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[12px] text-zinc-600 hover:bg-zinc-50">
                <Plus size={12} /> Add row
              </button>
            </div>
            {(form.otherExpenses ?? []).length === 0 ? (
              <p className="rounded-xl border border-dashed border-zinc-200 bg-white px-3 py-4 text-center text-[12px] text-zinc-400">
                No Other Expenses entries. Click &quot;Add row&quot; to add one.
              </p>
            ) : (
              <div className="space-y-2">
                {(form.otherExpenses ?? []).map((item, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <input
                      placeholder="Name"
                      value={item.name}
                      onChange={(e) => updateOtherExpenses(index, "name", e.target.value)}
                      className={`w-64 ${fieldClass(`otherExpenses-name-${index}`)}`}
                    />

                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">$</span>
                      <input
                        type="number"
                        placeholder="Amount"
                        value={item.amount || ""}
                        onChange={(e) =>
                          updateOtherExpenses(
                            index,
                            "amount",
                            e.target.value === "" ? 0 : Number(e.target.value)
                          )
                        }
                        className={currencyInputClass(`otherExpenses-amount-${index}`, "w-28")}
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => removeOtherExpenses(index)}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-zinc-600">
              Total Other Expenses Amount
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">$</span>
              <input
                type="number"
                value={totalOtherExpensesAmount}
                readOnly
                className={`${currencyInputClass("totalOtherExpenses")} bg-zinc-100 cursor-not-allowed`}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-zinc-600">
              Debit Note
            </label>
            <MultiDocumentFileUpload
              files={debitFiles}
              existingFiles={existingDebitDocs}
              onFilesAdd={(added) => setDebitFiles((prev) => [...prev, ...added])}
              onFileRemove={(index) =>
                setDebitFiles((prev) => prev.filter((_, i) => i !== index))
              }
              onExistingRemove={(index) =>
                setExistingDebitDocs((prev) => prev.filter((_, i) => i !== index))
              }
            />
          </div>
        </FormSection>

        <FormSection step={8} title="Financial Summary" description="Totals, billing and credit note.">
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-zinc-600">Total Expenses</label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">$</span>
                  <input
                    type="number"
                    value={totalExpensesAmount}
                    readOnly
                    className={`${currencyInputClass("totalExpenses")} h-9 w-full bg-zinc-100 cursor-not-allowed`}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-medium text-zinc-600">Billed Amount</label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">$</span>
                  <input
                    type="number"
                    value={form.billedAmount ?? ""}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        billedAmount: e.target.value === "" ? undefined : Number(e.target.value),
                      })
                    }
                    className={`${currencyInputClass("billedAmount")} h-9 w-full`}
                  />
                </div>
                <DocumentFileUpload
                  file={billedAmountFile}
                  existingFile={existingBilledAmountDoc}
                  onFileChange={(f) => {
                    setBilledAmountFile(f);
                    if (f) setExistingBilledAmountDoc(undefined);
                  }}
                  onRemoveExisting={() => setExistingBilledAmountDoc(undefined)}
                />
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-medium text-zinc-600">Profit / Loss</label>
                <div className="flex h-9 items-center">
                  <ProfitLossChip amount={profitLossAmount} />
                </div>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-zinc-600">Credit Note</label>
            <div className="relative max-w-sm">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">$</span>
              <input
                type="number"
                value={form.creditNote ?? ""}
                onChange={(e) =>
                  setForm({
                    ...form,
                    creditNote: e.target.value === "" ? undefined : Number(e.target.value),
                  })
                }
                className={`${currencyInputClass("creditNote")} h-9 w-full`}
              />
            </div>
            <DocumentFileUpload
              file={creditNoteFile}
              existingFile={existingCreditNoteDoc}
              onFileChange={(f) => {
                setCreditNoteFile(f);
                if (f) setExistingCreditNoteDoc(undefined);
              }}
              onRemoveExisting={() => setExistingCreditNoteDoc(undefined)}
            />
          </div>
        </FormSection>

        <FormSection step={9} title="Payment" description="Payment type and payment date.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">Payment Type</label>
              <select value={form.paymentType ?? ""} onChange={(e) => setForm({ ...form, paymentType: e.target.value })} className={fieldClass("paymentType")}>
                <option value="">Select payment type</option>
                {paymentTypes.map((item) => <option key={item.id} value={item.value}>{item.value}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-zinc-600">Payment Date</label>
              <input type="date" value={form.paymentDate ?? ""} onChange={(e) => setForm({ ...form, paymentDate: e.target.value })} className={fieldClass("paymentDate")} />
              <DocumentFileUpload
                file={paymentDateFile}
                existingFile={existingPaymentDateDoc}
                onFileChange={(f) => {
                  setPaymentDateFile(f);
                  if (f) setExistingPaymentDateDoc(undefined);
                }}
                onRemoveExisting={() => setExistingPaymentDateDoc(undefined)}
              />
            </div>
          </div>
        </FormSection>
      </div>

      </div>
      <DrawerFooter>
        <button type="button" onClick={closeDrawer} className="rounded-[10px] border border-zinc-300 bg-white px-6 py-2.5 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">Cancel</button>
        <button type="button" onClick={handleSave} disabled={saving || scanning} className="rounded-[10px] bg-primary px-8 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50">
          {saving ? <BusyLabel>Saving...</BusyLabel> : scanning ? "Reading BL…" : "Save"}
        </button>
      </DrawerFooter>
    </div>
  );

  // ── Render: view ──────────────────────────────────────────────────────────
  const renderViewDrawer = () => {
    if (!selected) return null;
    const profitLoss = getRecordProfitLoss(selected);
    const chips = (items: ExpenseItem[] | undefined) =>
      (items ?? []).length === 0
        ? "—"
        : (
            <span className="mt-1 flex flex-wrap gap-2">
              {items!.map((item, index) => (
                <span
                  key={`${item.name}-${index}`}
                  className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-700"
                >
                  {item.name} · {displayDollar(item.amount)}
                </span>
              ))}
            </span>
          );

    return (
      <div className="flex min-h-full flex-col bg-background">
        <DrawerHeader
          icon={Ship}
          eyebrow="Freight Forward details"
          title={selected.jobNumber || "—"}
          subtitle={[selected.consignmentName, selected.clientName].filter(Boolean).join(" · ")}
          onClose={closeDrawer}
          badge={<StatusChip label={getFreightListStatusLabel(selected.statusTimeline)} />}
        />

        <div className="grid flex-1 items-start gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_350px]">
          <div className="min-w-0 space-y-4">
            <DetailSection icon={Ship} title="Shipment" tone="blue">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <Info label="Job Number" value={selected.jobNumber} />
                {selected.importJobNumber ? (
                  <Info label="Import Job Number" value={selected.importJobNumber} />
                ) : null}
                <Info label="Z EZ No" value={[selected.ezRefNumber, selected.ezRefNumber && selected.ezDate].filter(Boolean).join(" · ")} />
                <Info label="T EZ No" value={[selected.tEzRefNumber, selected.tEzRefNumber && selected.tEzDate].filter(Boolean).join(" · ")} />
                <Info label="Trade Terms" value={selected.tradeTerms} />
                <Info label="Consignment" value={selected.consignmentName} />
                <Info label="Client Name" value={selected.clientName} />
                <Info label="BL Type" value={selected.blType} />
                <Info label="MBL" value={selected.mbl} />
                <Info label="HBL" value={selected.hbl} />
              </div>
              <div className="mt-4 grid gap-4 border-t border-zinc-100 pt-4 sm:grid-cols-2">
                <MultiDocInfo label="MBL Documents" docs={selected.mblDocs?.length ? selected.mblDocs : selected.mblUrl ? [selected.mblUrl] : []} />
                <MultiDocInfo label="HBL Documents" docs={selected.hblDocs?.length ? selected.hblDocs : selected.hblUrl ? [selected.hblUrl] : []} />
              </div>
            </DetailSection>

            <DetailSection icon={Route} title="Route" tone="teal">
              <div className="flex items-center gap-3 rounded-xl bg-zinc-50 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-[12px] text-zinc-500">POL</div>
                  <div className="text-base font-bold text-zinc-900">{selected.pol || "—"}</div>
                  <div className="text-[12px] text-zinc-500">ETD {formatDate(selected.etd)}</div>
                </div>
                <div aria-hidden className="flex flex-1 items-center gap-2 text-[#0f766e]">
                  <span className="h-0.5 flex-1 rounded bg-[#99d8cd]" />
                  <Ship size={20} />
                  <span className="h-0.5 flex-1 rounded bg-[#99d8cd]" />
                </div>
                <div className="min-w-0 text-right">
                  <div className="text-[12px] text-zinc-500">POD</div>
                  <div className="text-base font-bold text-zinc-900">{selected.pod || "—"}</div>
                  <div className="text-[12px] text-zinc-500">ETA {formatDate(selected.eta)}</div>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Info label="Vessel / Voy No" value={formatVesselVoyage(selected)} />
                <Info label="Liner" value={selected.liner} />
                <Info label="Agent" value={selected.agent} />
                <Info label="Location" value={getLocationCode(selected, cfsList, sezList)} />
              </div>
            </DetailSection>

            <DetailSection icon={Package} title="Containers" tone="green">
              {getContainersFromRecord(selected).length === 0 ? (
                <p className="text-sm text-zinc-500">—</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {getContainersFromRecord(selected).map((container, index) => (
                    <div
                      key={`${container.containerNumber}-${index}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 px-4 py-2.5"
                    >
                      <span className="truncate text-sm font-semibold text-zinc-900">
                        {container.containerNumber || "—"}
                      </span>
                      <span className="shrink-0 text-xs text-zinc-500">
                        {[container.containerSize, container.containerType].filter(Boolean).join(" ") || "—"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </DetailSection>

            <DetailSection
              icon={CreditCard}
              title="Payment"
              tone="amber"
              action={
                <button
                  type="button"
                  onClick={() => setProformaOpen(true)}
                  className="inline-flex items-center gap-2 rounded-[10px] border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50"
                >
                  <FileSpreadsheet size={15} />
                  Freight Certificate
                </button>
              }
            >
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <MoneyTile
                  label="Ocean Freight Total"
                  value={displayDollar(getTotalOceanFreight(selected))}
                  note={`${displayDollar(getOceanFreightPerContainer(selected))} per container`}
                />
                <MoneyTile label="Total Expenses" value={displayDollar(getRecordTotalExpenses(selected))} />
                <MoneyTile label="Billed Amount" value={displayDollar(getBilledAmount(selected))} />
                <MoneyTile label="Credit Note" value={displayDollar(selected.creditNote)} />
                <MoneyTile
                  label={profitLoss > 0 ? "Profit" : "Loss"}
                  value={displayDollar(Math.abs(profitLoss)) === "—" ? "$0" : displayDollar(Math.abs(profitLoss))}
                  tone={profitLoss > 0 ? "profit" : "loss"}
                />
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Info label="Payment Type" value={selected.paymentType} />
                <Info label="Payment Date" value={formatDate(selected.paymentDate)} />
                <Info label="Ex Works" value={chips(selected.exWorks)} full />
                <Info label="Other Expenses" value={chips(selected.otherExpenses)} full />
                <DocInfo label="Billed Amount Document" doc={selected.billedAmountUrl} />
                <DocInfo label="Credit Note Document" doc={selected.creditNoteUrl} />
                <DocInfo label="Payment Date Document" doc={selected.paymentDateUrl} />
                <MultiDocInfo label="Debit Note" docs={selected.debitDocuments ?? []} />
              </div>
            </DetailSection>

            <DetailSection icon={ShieldCheck} title="Audit" tone="grey">
              <div className="grid grid-cols-2 gap-4">
                <Info label="Created By" value={selected.createdBy} />
                <Info label="Updated By" value={selected.updatedBy} />
              </div>
            </DetailSection>
          </div>

          <div className="min-w-0 lg:sticky lg:top-[92px]">
            <WorkflowTimeline
              key={selected.id}
              selected={selected}
              currentUserRole={userRole}
              readOnly={!canEdit}
              onComplete={(nextStatus) => handleStatusUpdate(nextStatus)}
              onMovementStatusChange={(status) => handleMovementStatusUpdate(status)}
            />
          </div>
        </div>

        <DrawerFooter>
          <button
            type="button"
            onClick={closeDrawer}
            className="rounded-[10px] border border-zinc-300 bg-white px-6 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50"
          >
            Close
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => openEdit(selected)}
              className="rounded-[10px] bg-primary px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-primary-hover"
            >
              Edit Details
            </button>
          )}
        </DrawerFooter>
      </div>
    );
  };

  // ── JSX ───────────────────────────────────────────────────────────────────
  const filterLabel = activeStatus
    ? STATUS_CHIPS.find((chip) => chip.value === activeStatus)?.label ?? activeStatus
    : summaryCards.find((card) => card.key === activeCard)?.label;
  const hasFilters = !!(activeStatus || activeCard || searchValue || dateFrom || dateTo);
  const clearFilters = () => {
    clearStatusFilter();
    setActiveCard(null);
    setSearchValue("");
    setDateFrom("");
    setDateTo("");
  };
  const statusCards = STATUS_CHIPS.map((chip) => (
    <StatCard
      key={chip.value}
      label={chip.label}
      value={chip.count}
      loading={!countsReady}
      selected={activeStatus === chip.value}
      tone="pending"
      onClick={() => loadStatusRecords(chip.value)}
    />
  ));
  const topCards = summaryCards.map((card) => (
    <StatCard
      key={card.key}
      label={card.label}
      value={card.displayCount ?? card.count}
      loading={!countsReady}
      selected={activeCard === card.key}
      tone={card.key === "completed" ? "done" : "info"}
      onClick={() => handleCardClick(card.key)}
    />
  ));

  return (
    <>
      <div>
        <ModuleHeader
          title="Freight Forward"
          description="Manage shipments, carriers, and forwarding workflows."
          art="ship"
          action={
            canEdit ? (
              <button
                type="button"
                onClick={openAdd}
                className="inline-flex items-center gap-1.5 rounded-[10px] bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
              >
                <Plus size={15} /> Add job
              </button>
            ) : null
          }
        />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {topCards.slice(0, 4)}
          {statusCards}
          {topCards.slice(4)}
        </div>

        {/* Filters */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-64">
            <Search
              size={15}
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
            />
            <input
              type="text"
              placeholder="Search FF No, EZ No, Consignee, MBL, HBL, Cont No..."
              aria-label="Search jobs"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              className={`${TOOLBAR_FIELD_CLASS} w-full pl-9`}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-zinc-600">
            ETA from
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                if (dateTo && e.target.value > dateTo) {
                  setDateTo("");
                }
              }}
              className={TOOLBAR_FIELD_CLASS}
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-zinc-600">
            to
            <input
              type="date"
              value={dateTo}
              min={dateFrom} // Prevent selecting a date before "From"
              onChange={(e) => setDateTo(e.target.value)}
              className={TOOLBAR_FIELD_CLASS}
            />
          </label>
          {hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex h-10 items-center gap-1 rounded-[10px] px-2.5 text-xs font-semibold text-primary hover:bg-primary-light"
            >
              <X size={14} />
              Clear filters
            </button>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <ViewSwitch
            label="Table view"
            value={view}
            onChange={setView}
            options={[
              { value: "short", label: "Short view" },
              { value: "all", label: "All columns" },
            ]}
          />
          {view === "all" ? (
            <ColumnsMenu
              columns={allColumns}
              hidden={hidden}
              onToggle={toggleColumn}
              onReset={showAllColumns}
              hint="Tick the columns to show."
            />
          ) : null}
          {filterLabel ? (
            <span className="text-xs text-zinc-600">
              Showing: <span className="font-semibold text-zinc-900">{filterLabel}</span>
            </span>
          ) : null}
          <button
            type="button"
            onClick={handleGenerateReport}
            disabled={!dateFrom || !dateTo || exporting}
            title={!dateFrom || !dateTo ? "Choose the ETA from and to dates first" : undefined}
            className={`${TOOLBAR_BUTTON_CLASS} ml-auto`}
          >
            {exporting ? <Spinner size={16} /> : <FileSpreadsheet size={16} />}
            {exporting ? "Generating..." : "Generate Report"}
          </button>
        </div>

        {/* Table */}
        <div className="relative mt-3 overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <ProgressBar active={loading && rows.length > 0} />
          <HorizontalDragScroll>
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead className="sticky top-0 z-[2] bg-zinc-50 text-[12px] text-zinc-500 shadow-[0_1px_0_0_var(--border)]">
                <tr>
                  {listColumns.map((column) => {
                    const isActive = !!column.sortKey && column.sortKey === sortKey;
                    return (
                      <th
                        key={column.key}
                        aria-sort={isActive ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
                        className="whitespace-nowrap px-3 py-3 font-semibold"
                      >
                        {column.sortKey ? (
                          <button
                            type="button"
                            onClick={() => handleColumnSort(column.sortKey!)}
                            className={`inline-flex items-center gap-1 transition hover:text-zinc-900 ${
                              isActive ? "text-primary" : ""
                            }`}
                          >
                            {column.label}
                            {isActive ? (
                              sortDir === "asc" ? (
                                <ArrowUp size={12} />
                              ) : (
                                <ArrowDown size={12} />
                              )
                            ) : (
                              <ArrowUpDown size={12} className="text-zinc-300" />
                            )}
                          </button>
                        ) : (
                          column.label
                        )}
                      </th>
                    );
                  })}
                  <th className="sticky right-0 bg-zinc-50 px-3 py-3 text-right font-semibold">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className={`transition-opacity ${loading && rows.length > 0 ? "opacity-60" : ""}`}>
                {loading && rows.length === 0 ? (
                  <TableSkeleton columns={15} rows={10} label="Loading jobs…" />
                ) : rows.length === 0 ? (
                  <tr><td colSpan={15} className="py-10 text-center text-zinc-500">No freight forward records found.</td></tr>
                ) : (
                  rows.map((item, index) => {
                    const group = sortKey === "eta" ? getEtaGroup(item, false) : null;
                    const newGroup =
                      group && (index === 0 || getEtaGroup(rows[index - 1], false) !== group);
                    return (
                      <Fragment key={item.id}>
                        {newGroup ? (
                          <tr className="border-t border-zinc-200 bg-zinc-50">
                            <td colSpan={15} className="px-3 py-2">
                              <span
                                className={`sticky left-3 inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${ETA_GROUP_TONES[group]}`}
                              >
                                {ETA_GROUP_LABELS[group]}
                              </span>
                            </td>
                          </tr>
                        ) : null}
                        <tr
                          onClick={() => handleRowClick(item)}
                          onDoubleClick={() => handleRowDoubleClick(item)}
                          title="Click for the timeline, double-click for details"
                          className={importRowClass({ clickable: true })}
                        >
                          {view === "short" ? (
                            <>
                              <FreightShortCells
                                item={item}
                                location={getLocationCode(item, cfsList, sezList)}
                              />
                              {renderCell("status", item)}
                            </>
                          ) : (
                            listColumns.map((column) => renderCell(column.key, item))
                          )}
                          <td
                            className="sticky right-0 bg-inherit px-3 py-2 text-right align-middle"
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => e.stopPropagation()}
                          >
                            {canEdit ? null : (
                              <span className="mr-1 text-[12px] text-zinc-500">View only</span>
                            )}
                            <ActionMenu
                              onView={() => openView(item)}
                              showEdit={canEdit}
                              showDelete={canEdit && isAdmin}
                              onEdit={() => openEdit(item)}
                              onDelete={() => setDeleteId(item.id!)}
                            />
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </HorizontalDragScroll>
        </div>

        {/* Keyset-based: pages move one step at a time, total from the synced store */}
        <TablePager
          page={page}
          pageSize={pageSize}
          total={total}
          totalPages={totalPages}
          onPageChange={(next) => (next > page ? goNext() : goPrev())}
          onPageSizeChange={(size) => {
            setPage(0);
            setPageSize(size);
          }}
        />
      </div>

      {/* Workflow timeline popup — single click, bottom-right corner */}
      {timelinePopupOpen && (
        <>
          <div
            className="fixed inset-0 animate-fade-in z-[65] bg-navy/40"
            onClick={closeTimelinePopup}
          />
          <div
            className="fixed bottom-4 right-4 z-[66] flex max-h-[min(85vh,44rem)] w-[min(100vw-2rem,26rem)] animate-pop-in flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between bg-navy px-4 py-3 text-white">
              <div className="min-w-0 pr-2">
                <h2 className="truncate text-sm font-bold">Workflow Timeline</h2>
                <p className="truncate text-[12px] text-[#c3d1e2]">
                  {timelineRecord?.jobNumber || "—"} · {timelineRecord?.consignmentName || "—"}
                </p>
              </div>
              <button
                type="button"
                onClick={closeTimelinePopup}
                aria-label="Close timeline"
                className="shrink-0 rounded-lg border border-navy-line p-1.5 text-white hover:bg-white/10"
              >
                <X size={16} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {timelineLoading ? (
                <p className="p-4 text-xs text-zinc-500">
                  <BusyLabel>Loading workflow…</BusyLabel>
                </p>
              ) : timelineRecord ? (
                <WorkflowTimeline
                  selected={timelineRecord}
                  currentUserRole={userRole}
                  readOnly={!canEdit}
                  compact
                  onComplete={(nextStatus) =>
                    handleStatusUpdate(nextStatus, timelineRecord)
                  }
                  onMovementStatusChange={(status) =>
                    handleMovementStatusUpdate(status, timelineRecord)
                  }
                />
              ) : null}
            </div>
          </div>
        </>
      )}

      {/* Backdrop */}
      {drawerOpen && (
        <div className="fixed inset-0 animate-fade-in z-40 bg-navy/40 backdrop-blur-sm" onClick={closeDrawer} />
      )}

      {/* RIGHT-SIDE Drawer — Add / Edit / View */}
      <div
        className={`fixed right-0 top-0 z-50 h-full overflow-y-auto bg-background shadow-2xl transition-transform duration-300 ${drawerOpen ? "translate-x-0" : "translate-x-full"
          } ${drawerMode === "view" ? "w-full max-w-[1120px]" : "w-full max-w-3xl"}`}
        onFocusCapture={clearPendingScroll}
        onPointerDownCapture={clearPendingScroll}
        onTouchStartCapture={clearPendingScroll}
      >
        {(drawerMode === "add" || drawerMode === "edit") && renderForm()}
        {drawerMode === "view" && renderViewDrawer()}
      </div>

      <ConfirmDialog
        open={!!deleteId}
        title="Move to Trash"
        message="This job will be moved to Trash. You can permanently delete it later from Freight Forward → Trash."
        confirmLabel="Move to Trash"
        onCancel={() => setDeleteId(null)}
        onConfirm={handleDelete}
      />

      {selected && (
        <ProformaDialog
          open={proformaOpen}
          record={selected}
          kycList={kycList}
          onClose={() => setProformaOpen(false)}
        />
      )}
    </>
  );
}

function ProfitLossChip({ amount }: { amount: number }) {
  const chip = formatProfitLossChip(amount);
  return (
    <span
      className={`inline-flex rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ${chip.className}`}
    >
      {chip.label} • {chip.value}
    </span>
  );
}

function DocumentFileChip({
  name,
  onRemove,
  onDownload,
}: {
  name: string;
  onRemove?: () => void;
  onDownload?: () => void;
}) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[12px] text-zinc-700">
      <span className="truncate">{name}</span>
      {onDownload && (
        <button type="button" onClick={onDownload} className="shrink-0 text-zinc-500 hover:text-zinc-900">
          <Download size={12} />
        </button>
      )}
      {onRemove && (
        <button type="button" onClick={onRemove} className="shrink-0 text-zinc-400 hover:text-red-500">
          <X size={12} />
        </button>
      )}
    </span>
  );
}

function FieldWithUpload({
  label,
  required,
  value,
  onChange,
  file,
  existingFile,
  onFileChange,
  onRemoveExisting,
  error,
  fieldClass,
}: {
  label: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  file: File | null;
  existingFile?: FreightForwardDocument;
  onFileChange: (file: File | null) => void;
  onRemoveExisting?: () => void;
  error?: string;
  fieldClass: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div>
      <label className="mb-1 block text-[12px] font-medium text-zinc-600">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      <div className="flex gap-2">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={fieldClass}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="shrink-0 rounded-xl border border-zinc-200 px-2.5 text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900"
        >
          <Paperclip size={16} />
        </button>
        <input
          ref={inputRef}
          hidden
          type="file"
          onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
        />
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {file && <DocumentFileChip name={file.name} onRemove={() => onFileChange(null)} />}
        {existingFile && !file && (
          <DocumentFileChip
            name={existingFile.name}
            onDownload={() => window.open(existingFile.url, "_blank")}
            onRemove={onRemoveExisting}
          />
        )}
      </div>
      {error && <p className="mt-1 text-[12px] text-red-500">{error}</p>}
    </div>
  );
}

function MultiDocumentFileUpload({
  files,
  existingFiles,
  onFilesAdd,
  onFileRemove,
  onExistingRemove,
}: {
  files: File[];
  existingFiles: FreightForwardDocument[];
  onFilesAdd: (files: File[]) => void;
  onFileRemove: (index: number) => void;
  onExistingRemove: (index: number) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[12px] text-zinc-600 hover:bg-zinc-50"
      >
        <Paperclip size={14} />
        Upload files
      </button>
      <input
        ref={inputRef}
        hidden
        multiple
        type="file"
        onChange={(e) => {
          if (e.target.files?.length) onFilesAdd(Array.from(e.target.files));
          e.target.value = "";
        }}
      />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {existingFiles.map((doc, index) => (
          <DocumentFileChip
            key={`existing-${doc.url}-${index}`}
            name={doc.name}
            onDownload={() => window.open(doc.url, "_blank")}
            onRemove={() => onExistingRemove(index)}
          />
        ))}
        {files.map((file, index) => (
          <DocumentFileChip
            key={`new-${file.name}-${index}`}
            name={file.name}
            onRemove={() => onFileRemove(index)}
          />
        ))}
      </div>
    </div>
  );
}

function DocumentFileUpload({
  file,
  existingFile,
  onFileChange,
  onRemoveExisting,
}: {
  file: File | null;
  existingFile?: FreightForwardDocument;
  onFileChange: (file: File | null) => void;
  onRemoveExisting?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[12px] text-zinc-600 hover:bg-zinc-50"
      >
        <Paperclip size={14} />
        Upload document
      </button>
      <input
        ref={inputRef}
        hidden
        type="file"
        onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
      />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {file && <DocumentFileChip name={file.name} onRemove={() => onFileChange(null)} />}
        {existingFile && !file && (
          <DocumentFileChip
            name={existingFile.name}
            onDownload={() => window.open(existingFile.url, "_blank")}
            onRemove={onRemoveExisting}
          />
        )}
      </div>
    </div>
  );
}

function DocInfo({
  label,
  doc,
}: {
  label: string;
  doc?: FreightForwardDocument;
}) {
  return (
    <div>
      <div className="text-[12px] text-zinc-500">{label}</div>
      <div className="mt-2">
        {doc ? (
          <DocumentFileChip
            name={doc.name}
            onDownload={() => window.open(doc.url, "_blank")}
          />
        ) : (
          <span className="text-sm text-zinc-500">—</span>
        )}
      </div>
    </div>
  );
}

function MultiDocInfo({
  label,
  docs,
}: {
  label: string;
  docs: FreightForwardDocument[];
}) {
  return (
    <div>
      <div className="text-[12px] text-zinc-500">{label}</div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {docs.length > 0 ? (
          docs.map((doc, i) => (
            <DocumentFileChip
              key={`${doc.url}-${i}`}
              name={doc.name}
              onDownload={() => window.open(doc.url, "_blank")}
            />
          ))
        ) : (
          <span className="text-sm text-zinc-500">—</span>
        )}
      </div>
    </div>
  );
}