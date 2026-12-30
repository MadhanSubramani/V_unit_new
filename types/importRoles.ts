export type ImportModuleKey =
  | "worklist"
  | "liner"
  | "ztype"
  /** Legacy: CMFC module was removed; kept so stored roles still type-check. */
  | "cmfc"
  | "transport"
  | "bookings"
  | "ttype"
  | "inout"
  | "accounts"
  | "eta";

export type AppModuleKey =
  | "kyc"
  | "export"
  | "notepad"
  | "operations_cfs"
  | "operations_sez"
  | "operations_config"
  | "freight_forward"
  | "freight_eta";

export const IMPORT_MODULE_OPTIONS: {
  value: ImportModuleKey;
  label: string;
}[] = [
  { value: "worklist", label: "Job List" },
  { value: "liner", label: "Liner" },
  { value: "ztype", label: "Z type BE" },
  { value: "transport", label: "Transport" },
  { value: "bookings", label: "Bookings" },
  { value: "ttype", label: "T type BE" },
  { value: "inout", label: "In & Out" },
  { value: "accounts", label: "Accounts" },
  { value: "eta", label: "ETA Updater" },
];

export const APP_MODULE_OPTIONS: {
  value: AppModuleKey;
  label: string;
  group: string;
}[] = [
  { value: "kyc", label: "KYC", group: "Core" },
  { value: "export", label: "Export", group: "Core" },
  { value: "notepad", label: "Notepad", group: "Core" },
  { value: "operations_cfs", label: "CFS Master", group: "Operations" },
  { value: "operations_sez", label: "SEZ Master", group: "Operations" },
  { value: "operations_config", label: "Configurations", group: "Operations" },
  { value: "freight_forward", label: "Job List", group: "Freight Forward" },
  { value: "freight_eta", label: "ETA Updater", group: "Freight Forward" },
];

/**
 * Tabs of Bookings that show salaries and loans. Unlike a module they are open
 * only to admins and to users with a level for them in `moduleAccess`.
 */
export type BookingTabKey = "booking_reports" | "booking_masters";

export const BOOKING_TAB_OPTIONS: { value: BookingTabKey; label: string }[] = [
  { value: "booking_reports", label: "Reports" },
  { value: "booking_masters", label: "Masters (driver, vehicle)" },
];

/** Per-module access level. A checked module with no level = "edit" (legacy). */
export type ModuleAccessLevel = "view" | "edit";
export type ModuleAccessKey = AppModuleKey | ImportModuleKey | BookingTabKey;
export type ModuleAccessMap = Partial<Record<ModuleAccessKey, ModuleAccessLevel>>;

export interface ImportSessionUser {
  username?: string;
  role?: string;
  importRoles?: ImportModuleKey[];
  appModules?: AppModuleKey[];
  /** "view" makes that module read-only for the user; missing = "edit". */
  moduleAccess?: ModuleAccessMap;
  /** CFS names this user may act on in Import. Empty = all CFS (legacy). */
  importCfsNames?: string[];
  /** SEZ names this user may act on in Import. Empty = all SEZ (legacy). */
  importSezNames?: string[];
  /** May create Import jobs with an MBL that another job already has. */
  allowDuplicateMbl?: boolean;
}
