import { Timestamp } from "firebase/firestore";

export type FreightForwardStatus =
  | "in_process"
  | "momentum"
  | "split_manifest"
  | "billing"
  | "receivable"
  | "payable"
  | "completed";

export const FREIGHT_FORWARD_STATUSES: {
  value: FreightForwardStatus;
  label: string;
  order: number;
}[] = [
  { value: "in_process", label: "IN_PROCESS", order: 1 },
  { value: "momentum", label: "Momentum", order: 2 },
  { value: "split_manifest", label: "Split Manifest", order: 3 },
  { value: "billing", label: "Billing", order: 4 },
  { value: "receivable", label: "Receivable", order: 5 },
  { value: "payable", label: "Payable", order: 6 },
  { value: "completed", label: "Completed", order: 7 },
];

export interface ExpenseItem {
  name: string;
  amount: number;
}

export type ExWorksItem = ExpenseItem;

export interface FreightForwardDocument {
  name: string;
  url: string;
  /** Per-HBL BOE card (Z type / T type) the file was uploaded on. Untagged files belong to the first card. */
  boeRef?: string;
}

/** Single file or multi-file attachment value (legacy single still supported). */
export type ImportAttachmentValue =
  | FreightForwardDocument
  | FreightForwardDocument[];

export interface FreightContainer {
  containerNumber: string;
  containerSize?: string;
  containerType?: string;
}

export type ImportShipmentMode = "air" | "sea";
export type ImportLoadType = "lcl" | "fcl" | "icl";
export type ImportYesNo = "yes" | "no";

export interface ImportHblEntry {
  number: string;
  file?: FreightForwardDocument;
}

export type ImportMovementStatus = "pending" | "accepted" | "completed";
/** Old jobs only: IGM was a Liner step before it moved to Z type. */
export type ImportIgmStatus = "pending" | "posted" | "inward";
/** `eod` is legacy received. `completed` is invoice-file completion. */
export type ImportDoStatus = "pending" | "received" | "eod" | "completed";
export type ImportCmfcPrintStatus = "not_completed" | "completed";
export type ImportInOutDocType = "DTA" | "ZONE TO ZONE" | "EXPORT";
export type ImportWorkflowSection = "movement" | "do";

export type ImportBoeFilingStatus = "unfiled" | "filed";
export type ImportBoeClearanceStatus =
  | "rms"
  | "open"
  | "ooc"
  | "ins"
  | "pcv"
  | "psc"
  | "sup";
export type ImportScanningResult = "clean" | "mismatch";

export interface ImportTTypeStatusEntry {
  status: ImportBoeClearanceStatus;
  date: string;
  updatedBy?: string;
  updatedAt?: Timestamp | Date | unknown;
}

/** One Z type inward BOE, filed against one HBL. */
export interface ImportInwardBoeEntry {
  id: string;
  hblNumber?: string;
  boeNo: string;
  boeDate: string;
  clearance: ImportBoeClearanceStatus;
  completed?: boolean;
  savedBy?: string;
  savedAt?: Timestamp | Date | unknown;
}

export interface ImportTTypeEntry {
  id: string;
  hblNumber?: string;
  boeNo: string;
  boeDate: string;
  weight?: string;
  packages?: string;
  statuses: ImportTTypeStatusEntry[];
  completed?: boolean;
}
export type ImportAccountsBillingStatus = "pending" | "completed";
export type ImportAccountsPaymentStatus = "pending" | "received";
export type ImportDoRemarkCategory =
  | "invoice_pending"
  | "invoice_received"
  | "payment_pending"
  | "payment_done";
export type ImportPortDirection = "port_in" | "port_out";
export type ImportCfsReachedStatus = "reached" | "not_reached";
/** Port & CFS status of one container. */
export interface ImportContainerTracking {
  containerNumber: string;
  portDirection?: ImportPortDirection;
  portDirectionAudit?: ImportAuditStamp;
  /** When it left the port, from the port's tracking website. */
  portOutAt?: Timestamp;
  cfsReached?: ImportCfsReachedStatus;
  cfsReachedAudit?: ImportAuditStamp;
}
export interface ImportTruckDetail {
  containerNumber?: string;
  /** e.g. "CCTL TO SRICITY TO HYDERABAD"; also filled from WhatsApp messages. */
  importRoute?: string;
  importTransporter?: string;
  importTruckStash?: boolean;
  /** Required when stash is Yes before further fields, Save, or Complete. */
  importTruckStashAttachment?: ImportAttachmentValue;
  importVehicleNo?: string;
  importDriverName?: string;
  importDriverPhone?: string;
  /** YYYY-MM-DD. A WhatsApp message fills an empty one with the day it was sent. */
  importPickupDate?: string;
  importScanningEnabled?: boolean;
  importScanningResult?: ImportScanningResult;
}

/** Booking of one truck; a job has one for each of its trucks. */
export interface ImportBooking {
  /** Container and position of the truck, to find the booking again. */
  containerNumber: string;
  truckIndex: number;
  payingCustomer: string;
  consignee: string;
  /** YYYY-MM-DD */
  pickupDate: string;
  /** Row of the driver master; missing for a driver who is not in it. */
  driverId?: string;
  driverName: string;
  driverPhone: string;
  vehicleNo: string;
  /** Set when the vehicle is a supplier's: its driver gets no payment from us. */
  supplierName?: string;
  material: string;
  pickupAddress: string;
  dropAddress: string;
  driverAdvance: number;
  driverNote: string;
  otherExpenses: ExpenseItem[];
  customerFreight: number;
  /** What the supplier bills us; only for a supplier's vehicle. */
  supplierFreight?: number;
  createdAudit: ImportAuditStamp;
  updatedAudit?: ImportAuditStamp;
}

export interface ImportVehicleChange {
  containerNumber?: string;
  oldTransporter?: string;
  oldVehicleNo?: string;
  oldDriverName?: string;
  oldDriverPhone?: string;
  newTransporter?: string;
  newVehicleNo?: string;
  newDriverName?: string;
  newDriverPhone?: string;
}
export interface ImportInOutContainerUnloading {
  containerNumber: string;
  unloaded: boolean;
  unloadingPercentage?: number;
  advanceAmount?: number;
}
export type ImportBoeOutInwardOccStatus = "pending" | "occ";
export type ImportBoeOutDutyStatus = "pending" | "paid" | "final";

export const IMPORT_DO_REMARK_OPTIONS: {
  value: ImportDoRemarkCategory;
  label: string;
}[] = [
  { value: "invoice_pending", label: "Invoice pending" },
  { value: "invoice_received", label: "Invoice received" },
  { value: "payment_pending", label: "Payment pending" },
  { value: "payment_done", label: "Payment done" },
];

export interface ImportAuditStamp {
  updatedBy: string;
  updatedAt?: Timestamp | Date | unknown;
}

export interface ImportRemarkAudit extends ImportAuditStamp {
  remark?: string;
}

export interface ImportDoRemarkEntry {
  category: ImportDoRemarkCategory;
  label: string;
  updatedBy: string;
  updatedAt?: Timestamp | Date | unknown;
}

export interface ImportFreeRemark {
  text: string;
  updatedBy: string;
  updatedAt?: Timestamp | Date | unknown;
}

export type ImportRemarkSection =
  | "movement"
  | "ztype"
  | "cmfc"
  | "transport"
  | "ttype"
  | "inout"
  | "accounts";

export interface ImportBoeChecklist {
  docReceived?: boolean;
  checklist?: boolean;
  clientConfirmation?: boolean;
  igmInward?: boolean;
  customsConfirmation?: boolean;
}

export type ImportWorkflowTimelineEntry =
  | {
      section: "movement";
      status: ImportMovementStatus;
      updatedBy: string;
      updatedAt: Timestamp;
    }
  | {
      section: "igm";
      status: ImportIgmStatus;
      updatedBy: string;
      updatedAt: Timestamp;
    }
  | {
      section: "do";
      status: ImportDoStatus;
      updatedBy: string;
      updatedAt: Timestamp;
    };

export interface FreightForward {
  id?: string;
  jobNumber?: string;
  /**
   * Zone-based Import job number (HVS001 / JMF001 / NDR001 / IMP001).
   * FF jobs keep their FF jobNumber; Import shows this instead when present.
   */
  importJobNumber?: string;
  /** Z EZ No: the EZ ref of the Z type BE (the T type BE has its own below). */
  ezRefNumber?: string;
  /** @deprecated Older jobs only: EZ dates are no longer entered or shown. */
  ezDate?: string;
  /** T EZ No: the EZ ref of the T type BE. */
  tEzRefNumber?: string;
  /** @deprecated See ezDate. */
  tEzDate?: string;
  shipmentMode?: ImportShipmentMode;
  loadType?: ImportLoadType;
  hblEntries?: ImportHblEntry[];
  consignmentName: string;
  clientName?: string;
  descriptionOfGoods?: string;
  tradeTerms?: string;
  mbl: string;
  hbl: string;
  blType?: string;
  mblUrl?: FreightForwardDocument;
  hblUrl?: FreightForwardDocument;
  /** Multiple MBL documents (new); legacy single `mblUrl` kept for older records. */
  mblDocs?: FreightForwardDocument[];
  /** Multiple HBL documents (new); legacy single `hblUrl` kept for older records. */
  hblDocs?: FreightForwardDocument[];
  containerNumber: string;
  containerSize?: string;
  containerType?: string;
  /** New multi-container storage; legacy flat fields kept for older records. */
  containers?: FreightContainer[];
  etd?: string;
  eta?: string;
  /** Vessel with its voyage number: "SNL HAIKOU 2610W". */
  vesselName?: string;
  /** Only on older jobs; the voyage number is now part of vesselName. */
  voyageNo?: string;
  pol?: string;
  pod?: string;
  locationType?: "cfs" | "sez";
  cfs?: string;
  sez?: string;
  liner?: string;
  agent?: string;
  /** Per-container rate entered in the form. */
  oceanFreightPerContainer?: number;
  /** Total ocean freight (per-container rate × container count). */
  oceanFreight?: number;
  exWorks?: ExWorksItem[];
  otherExpenses?: ExpenseItem[];
  debit?: number;
  debitDocuments?: FreightForwardDocument[];
  totalExpenses?: number;
  billedAmount?: number;
  billedAmountUrl?: FreightForwardDocument;
  creditNote?: number;
  creditNoteUrl?: FreightForwardDocument;
  /** @deprecated use billedAmount */
  buildAmount?: number;
  paymentType?: string;
  paymentDate?: string;
  paymentDateUrl?: FreightForwardDocument;
  status: FreightForwardStatus;
  /** Normalized ETA (YYYY-MM-DD) for server-side sorting */
  etaSort?: string;
  pendingMomentum?: boolean;
  pendingSplitManifest?: boolean;
  pendingBilling?: boolean;
  pendingReceivable?: boolean;
  pendingPayable?: boolean;
  workflowCompleted?: boolean;
  /** When true, the same document is listed in Import > Liner. */
  useForImport?: boolean;
  /** Where the job was originally created. Defaults to freight_forward for older records. */
  createdFrom?: "import" | "freight_forward";
  importMovementStatus?: ImportMovementStatus;
  importIgmStatus?: ImportIgmStatus;
  importDoStatus?: ImportDoStatus;
  /** True only when Movement=Completed and DO=Received or Completed. */
  importCompleted?: boolean;
  importWorkflowTimeline?: ImportWorkflowTimelineEntry[];
  /** Remarks shown when a liner stage is still pending. */
  importMovementRemark?: string;
  importIgmRemark?: string;
  importDoRemark?: string;
  importMovementRemarkAudit?: ImportRemarkAudit;
  importIgmRemarkAudit?: ImportRemarkAudit;
  importDoRemarks?: ImportDoRemarkEntry[];
  importMovementRemarks?: ImportFreeRemark[];
  importIgmRemarks?: ImportFreeRemark[];
  importBoeInRemarks?: ImportFreeRemark[];
  /** Job-level remarks shown/edited from the Remarks column in Import tables. */
  importRemarks?: string;
  importRemarksAudit?: ImportAuditStamp;
  importTransportRemarks?: ImportFreeRemark[];
  importBoeOutRemarks?: ImportFreeRemark[];
  importCmfcRemarks?: ImportFreeRemark[];
  importInOutRemarks?: ImportFreeRemark[];
  importAccountsRemarks?: ImportFreeRemark[];
  importIgmAttachment?: ImportAttachmentValue;
  /** Required when DO status is set to received. */
  importDoEmptyValidity?: string;
  /** Port validity date (legacy field name: importDoPostValidity). */
  importDoPostValidity?: string;
  importDoPlaceOfDelivery?: string;
  importDoEmptyAttachment?: ImportAttachmentValue;
  importDoPortAttachment?: ImportAttachmentValue;
  importDoInvoiceAttachment?: ImportAttachmentValue;
  importDoName?: string;
  importDoNumber?: string;
  importDoAddress?: string;
  importCommercialInvoiceAttachment?: ImportAttachmentValue;
  importPackingListAttachment?: ImportAttachmentValue;
  importInwardBoeAttachment?: ImportAttachmentValue;
  /** Z type, per inward BOE card; also filled from ICEGATE mails. */
  importEtranshipmentAttachment?: ImportAttachmentValue;
  importEgatepassAttachment?: ImportAttachmentValue;
  importOccAttachment?: ImportAttachmentValue;
  importTTypeBoeAttachment?: ImportAttachmentValue;
  importEwayBillAttachment?: ImportAttachmentValue;
  importDispatchAdviceAttachment?: ImportAttachmentValue;
  importAccountsTaxInvoiceAttachment?: ImportAttachmentValue;
  importCmfcPrintStatus?: ImportCmfcPrintStatus;
  importCmfcPrintAudit?: ImportAuditStamp;
  importInOutDocType?: ImportInOutDocType;
  importInOutLorryType?: string;
  importInOutInTime?: string;
  importInOutOutTime?: string;
  /** @deprecated Read for existing records; replaced by importInOutInTime. */
  importInOutUnloadingDateTime?: string;
  importInOutUnloadingHappened?: ImportYesNo;
  importInOutUnloadedContainer?: string;
  importInOutUnloadingPercentage?: number;
  importInOutUnloadingTeam?: string;
  importInOutContainerUnloadingDetails?: ImportInOutContainerUnloading[];
  /** Extra named documents captured from Import Add / documents section. */
  otherDocuments?: FreightForwardDocument[];
  /** BOE In — captured after Liner completion. */
  importBoeChecklist?: ImportBoeChecklist;
  importBoeChecklistAudit?: ImportAuditStamp;
  /** Set when IGM inward (Z type, own section) is marked. */
  importBoeIgmInwardAudit?: ImportAuditStamp;
  /** No longer asked for; older jobs may still have files here. */
  importBoeChecklistAttachment?: ImportAttachmentValue;
  /** Other documents uploaded in Z type checklist. */
  importZtypeOtherAttachments?: ImportAttachmentValue;
  importBoeChecklistCheckedAt?: Partial<
    Record<keyof ImportBoeChecklist, Timestamp | Date | unknown>
  >;
  /** Username who ticked each checklist item. */
  importBoeChecklistCheckedBy?: Partial<Record<keyof ImportBoeChecklist, string>>;
  importBoeInOocCompleted?: boolean;
  importBoeInOocCompleteAudit?: ImportAuditStamp;
  importBoeFilingStatus?: ImportBoeFilingStatus;
  importBoeFilingAudit?: ImportAuditStamp;
  /** Per-HBL inward BOEs. inwardBoeNo / Date / clearance below are the job-level summary. */
  importInwardBoeEntries?: ImportInwardBoeEntry[];
  inwardBoeNo?: string;
  /** Same numbers as a list, so ICEGATE mails can find the job by any of them. */
  inwardBoeNos?: string[];
  inwardBoeDate?: string;
  importBoeClearanceStatus?: ImportBoeClearanceStatus;
  importBoeInCompleted?: boolean;
  importBoeInCompleteAudit?: ImportAuditStamp;
  importBoeInInwardSaveAudit?: ImportAuditStamp;
  /** Transport — captured after BOE In completion. */
  importTransporter?: string;
  importTruckStash?: boolean;
  importVehicleNo?: string;
  importDriverName?: string;
  importDriverPhone?: string;
  importScanningEnabled?: boolean;
  importScanningResult?: ImportScanningResult;
  importTruckDetails?: ImportTruckDetail[];
  /** Per container; importPortDirection and importCfsReached sum it up for the job. */
  importContainerTracking?: ImportContainerTracking[];
  importPortDirection?: ImportPortDirection;
  importPortDirectionAudit?: ImportAuditStamp;
  /** Set while the portOutTracking function still has to look up a container. */
  importPortTrackingSince?: Timestamp;
  importCfsReached?: ImportCfsReachedStatus;
  importCfsReachedAudit?: ImportAuditStamp;
  importTransportCompleted?: boolean;
  /** Truck details came from WhatsApp: completing Z type BE completes Transport too. */
  importTransportByWhatsapp?: boolean;
  importTransportCompleteAudit?: ImportAuditStamp;
  importBookings?: ImportBooking[];
  /** Sample job made by bookingTestData.ts, on dev data only. */
  isBookingTest?: boolean;
  /** T type BE (BOE Out) — captured after Transport completion. */
  importBoeOutInwardOccStatus?: ImportBoeOutInwardOccStatus;
  importBoeOutInwardOccAudit?: ImportAuditStamp;
  importTTypeBoeNo?: string;
  importTTypeBoeDate?: string;
  importTTypeBoeClearanceStatus?: ImportBoeClearanceStatus;
  importTTypeBoeSaved?: boolean;
  importTTypeBoeSaveAudit?: ImportAuditStamp;
  /** Every T type No of the job, for lookups. */
  tTypeBoeNos?: string[];
  importTTypeEgatepassAttachment?: ImportAttachmentValue;
  /** Last EZ No update from the T type BE section (before the Z / T split it changed ezRefNumber). */
  importEzRefAudit?: ImportAuditStamp;
  /** Last Z EZ No update from the Z type BE section. */
  importZEzRefAudit?: ImportAuditStamp;
  importTTypeOocCompleted?: boolean;
  importTTypeOocCompleteAudit?: ImportAuditStamp;
  importTTypeEntries?: ImportTTypeEntry[];
  importBoeOutDutyAccValue?: string;
  importBoeOutDutyAmt?: string;
  importEwayBill?: ImportYesNo;
  importEwayBillAudit?: ImportAuditStamp;
  importBoeOutDutyStatus?: ImportBoeOutDutyStatus;
  importBoeOutDutyAudit?: ImportAuditStamp;
  importBoeOutVehicleChanged?: boolean;
  importBoeOutVehicleChangeAudit?: ImportAuditStamp;
  importBoeOutOldTransporter?: string;
  importBoeOutOldVehicleNo?: string;
  importBoeOutOldDriverName?: string;
  importBoeOutOldDriverPhone?: string;
  importBoeOutNewTransporter?: string;
  importBoeOutNewVehicleNo?: string;
  importBoeOutNewDriverName?: string;
  importBoeOutNewDriverPhone?: string;
  importBoeOutVehicleChanges?: ImportVehicleChange[];
  importBoeOutDispatched?: boolean;
  importBoeOutCompleted?: boolean;
  importBoeOutDispatchAudit?: ImportAuditStamp;
  /** Accounts — captured after Transport completion. */
  importAccountsBillingStatus?: ImportAccountsBillingStatus;
  importAccountsBillingRemark?: string;
  importAccountsBillingAudit?: ImportAuditStamp;
  importAccountsPaymentStatus?: ImportAccountsPaymentStatus;
  importAccountsPaymentRemark?: string;
  importAccountsPaymentAudit?: ImportAuditStamp;
  importAccountsCompleted?: boolean;
  importAccountsCompleteAudit?: ImportAuditStamp;
  /** Accounts → "Send mail" to the consignee (written by the sendAccountsMail function). */
  importAccountsMailSentAt?: unknown;
  importAccountsMailSentBy?: string;
  importAccountsMailSentTo?: string[];
  importAccountsMailLog?: {
    sentAt?: unknown;
    sentBy?: string;
    to?: string[];
    subject?: string;
    files?: string[];
  }[];
  /** Lowercase search helpers for scalable filtering/prefix queries. */
  searchText?: string;
  searchJobNumber?: string;
  searchMbl?: string;
  searchHbl?: string;
  searchEzRef?: string;
  searchVessel?: string;
  searchConsignee?: string;
  searchClient?: string;
  searchAgent?: string;
  searchContainer?: string;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: Date;
  updatedAt?: Date;
  statusTimeline?: StatusTimeline[];
  /** Soft-delete flag; missing/false = active job. */
  isDeleted?: boolean;
  deletedBy?: string;
  deletedAt?: Date | Timestamp | unknown;
}

export const CONTAINER_NUMBER_REGEX = /^[A-Z]{4}\d{7}$/;
export const CONTAINER_NUMBER_FORMAT_MESSAGE =
  "Format must be 4 uppercase letters followed by 7 digits (e.g. ABCD1234567).";
export const INWARD_BOE_NO_REGEX = /^\d{7}$/;

export type FreightForwardFormData = Omit<
  FreightForward,
  | "id"
  | "createdAt"
  | "updatedAt"
  | "createdBy"
  | "updatedBy"
  | "isDeleted"
  | "deletedBy"
  | "deletedAt"
>;

export enum FreightForwardStatusObject {
  IN_PROCESS = "in_process",
  MOMENTUM = "momentum",
  SPLIT_MANIFEST = "split_manifest",
  BILLING = "billing",
  RECEIVABLE = "receivable",
  PAYABLE = "payable",
  COMPLETED = "completed",
}

export interface StatusTimeline {
  status: string;
  updatedBy: string;
  updatedAt: Timestamp;
}