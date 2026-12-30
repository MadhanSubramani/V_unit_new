import type { Driver } from "@/types/driver";
import type { Vehicle } from "@/types/vehicle";
import type { FreightForward, ImportBooking } from "@/types/freightForward";
import { getContainersFromRecord } from "@/lib/freightForward/containers";
import { getImportTruckDetails } from "@/lib/import/transportWorkflow";
import { IS_DEV_DB } from "@/lib/firebaseEnv";
import { normalizeMobile } from "@/lib/mobile";

/** Set to false to close the module on the live site; dev data always has it. */
const BOOKINGS_ON_LIVE: boolean = true;

/** When false, the site has no Bookings page or permission. */
export const BOOKINGS_ENABLED = IS_DEV_DB || BOOKINGS_ON_LIVE;

export type ImportBookingCard = "pending" | "created";

const normalizeContainer = (value: string | undefined) =>
  (value ?? "").toUpperCase().replace(/\s+/g, "");

/**
 * Position in importBookings of the booking of one truck, or -1. Found by its
 * container; a booking whose container was renamed is found by its position.
 */
export function findBookingIndex(item: FreightForward, truckIndex: number) {
  const bookings = item.importBookings ?? [];
  const containers = getImportTruckDetails(item).map((truck) =>
    normalizeContainer(truck.containerNumber)
  );
  const container = containers[truckIndex];
  const byContainer = container
    ? bookings.findIndex((booking) => normalizeContainer(booking.containerNumber) === container)
    : -1;
  if (byContainer >= 0) return byContainer;
  return bookings.findIndex((booking) => {
    const booked = normalizeContainer(booking.containerNumber);
    return booking.truckIndex === truckIndex && (!booked || !containers.includes(booked));
  });
}

/** The booking of every truck, in the order of the trucks. */
export function getTruckBookings(item: FreightForward): (ImportBooking | undefined)[] {
  return getImportTruckDetails(item).map(
    (_, index) => item.importBookings?.[findBookingIndex(item, index)]
  );
}

/** Every truck of the job is booked. */
export function isImportBookingCreated(item: FreightForward) {
  return Boolean(item.importBookings?.length) && getTruckBookings(item).every(Boolean);
}

export function getImportBookingStatus(item: FreightForward) {
  return isImportBookingCreated(item) ? "Booking Created" : "Booking Pending";
}

export function matchesImportBookingCard(item: FreightForward, card: ImportBookingCard) {
  return isImportBookingCreated(item) === (card === "created");
}

/**
 * One line of Bookings: a job seen as only one of its containers, so that the
 * shared table, search and export show that container. `id` is still the job's;
 * read and save the booking through `job` and `truckIndex`.
 */
export type ImportBookingRow = FreightForward & {
  rowKey: string;
  job: FreightForward;
  truckIndex: number;
};

/**
 * The containers to book. Each is listed on its own, once Transport has its
 * transporter, vehicle and driver (a name, or only the number that WhatsApp gave).
 * A container with a booking stays listed.
 */
export function getImportBookingRows(records: FreightForward[]): ImportBookingRow[] {
  return records.flatMap((job) => {
    const trucks = getImportTruckDetails(job);
    const containers = getContainersFromRecord(job);
    return trucks.flatMap((truck, truckIndex) => {
      const booking = job.importBookings?.[findBookingIndex(job, truckIndex)];
      const filled =
        Boolean(truck.importTransporter?.trim()) &&
        Boolean(truck.importVehicleNo?.trim()) &&
        Boolean(truck.importDriverName?.trim() || truck.importDriverPhone?.trim());
      if (!booking && !filled) return [];
      return {
        ...job,
        ...(trucks.length > 1
          ? {
              containers: [containers[truckIndex]],
              containerNumber: containers[truckIndex].containerNumber,
            }
          : {}),
        importTruckDetails: [truck],
        importBookings: booking
          ? [{ ...booking, containerNumber: truck.containerNumber ?? "", truckIndex: 0 }]
          : [],
        rowKey: `${job.id}-${truckIndex}`,
        job,
        truckIndex,
      };
    });
  });
}

/** "CCTL TO SRICITY TO HYDERABAD" → from CCTL to HYDERABAD, the first and last place. */
export function splitRoute(route: string | undefined) {
  const places = (route ?? "")
    .split(/\s+to\s+|\s*(?:->|→)\s*|\s+[-–—]\s+/i)
    .map((place) => place.trim())
    .filter(Boolean);
  return { pickup: places[0] ?? "", drop: places.length > 1 ? places[places.length - 1] : "" };
}

const lastTenDigits = (phone: string | undefined) => normalizeMobile(phone)?.slice(-10);
/** For comparing names: spacing and capitals do not matter. */
export const squeeze = (value: string | undefined) => (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** Driver master row for the driver of a truck: by phone, else by a name only one driver has. */
export function findDriver(drivers: Driver[], name?: string, phone?: string) {
  const digits = lastTenDigits(phone);
  const byPhone = digits && drivers.find((driver) => lastTenDigits(driver.phone) === digits);
  if (byPhone) return byPhone;
  const wanted = squeeze(name);
  const byName = wanted ? drivers.filter((driver) => squeeze(driver.name) === wanted) : [];
  return byName.length === 1 ? byName[0] : undefined;
}

/** Same name, and the same number unless the master has none for the driver. */
export function isSameDriver(driver: Driver, name: string, phone: string) {
  return squeeze(driver.name) === squeeze(name) && (!driver.phone || driver.phone === phone);
}

/** Letters and digits only, for comparing vehicle numbers and names. */
export const vehicleKey = (value: string | undefined) =>
  (value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Vehicle master row of a number, however it is spaced: "TN04BH7882" is "TN 04BH 7882". */
export function findVehicle(vehicles: Vehicle[], vehicleNo: string | undefined) {
  const key = vehicleKey(vehicleNo);
  return key ? vehicles.find((vehicle) => vehicleKey(vehicle.vehicleNo) === key) : undefined;
}

/** Our own company, as in KYC. */
export const OWN_COMPANY = "V UNIT LOGISTICS INDIA PRIVATE LIMITED";
/** It pays for trips through ND and through Mannur, kept apart by the end of the name. */
export const OWN_COMPANY_CUSTOMERS = [`${OWN_COMPANY}-NDR`, `${OWN_COMPANY}-MANNUR`];

export const isOwnCompany = (name: string) => vehicleKey(name).startsWith("VUNITLOGISTICS");

/**
 * Who pays for a trip through ND (Nandiambakkam, also written NDR) or Mannur; undefined
 * for other routes. A route through both goes by the last of them.
 */
export function getOwnCompanyCustomer(route: string | undefined) {
  const last = (route ?? "").match(/\b(?:NDR?|NANDIA?MB\w*|MANN(?:U|OO)R)\b/gi)?.at(-1);
  if (!last) return undefined;
  return OWN_COMPANY_CUSTOMERS[/^MANN/i.test(last) ? 1 : 0];
}

// ── form ───────────────────────────────────────────────────────────────────

/** What the side panel edits; amounts are kept as typed. */
export type BookingForm = {
  payingCustomer: string;
  consignee: string;
  pickupDate: string;
  driverId: string;
  driverName: string;
  driverPhone: string;
  vehicleNo: string;
  /** A supplier's vehicle is billed by the supplier and comes with its own driver, whom we do not pay. */
  supplierVehicle: boolean;
  supplierName: string;
  material: string;
  pickupAddress: string;
  dropAddress: string;
  driverAdvance: string;
  driverNote: string;
  otherExpenses: { name: string; amount: string }[];
  customerFreight: string;
  supplierFreight: string;
};

/** Lists the form is filled in from. */
export type BookingLookups = {
  drivers: Driver[];
  vehicles: Vehicle[];
  /** Company names from KYC. */
  customers: string[];
};

/** The saved booking of a truck, or a new one filled in from the job and its truck. */
export function getBookingForm(
  item: FreightForward,
  truckIndex: number,
  { drivers, vehicles }: Pick<BookingLookups, "drivers" | "vehicles">
): BookingForm {
  const saved = getTruckBookings(item)[truckIndex];
  if (saved) {
    return {
      ...saved,
      driverId: saved.driverId ?? "",
      supplierVehicle: Boolean(saved.supplierName) || saved.supplierFreight !== undefined,
      supplierName: saved.supplierName ?? "",
      driverAdvance: saved.driverAdvance ? String(saved.driverAdvance) : "",
      otherExpenses: saved.otherExpenses.map(({ name, amount }) => ({ name, amount: String(amount) })),
      customerFreight: String(saved.customerFreight),
      supplierFreight: saved.supplierFreight === undefined ? "" : String(saved.supplierFreight),
    };
  }
  const truck = getImportTruckDetails(item)[truckIndex];
  const found = findDriver(drivers, truck?.importDriverName, truck?.importDriverPhone);
  const foundByPhone =
    Boolean(found?.phone) && lastTenDigits(found?.phone) === lastTenDigits(truck?.importDriverPhone);
  const { pickup, drop } = splitRoute(truck?.importRoute);
  const consignee = item.consignmentName?.trim() ?? "";
  const vehicle = findVehicle(vehicles, truck?.importVehicleNo);
  const transporter = truck?.importTransporter?.trim() ?? "";
  const ownTransporter = vehicleKey(transporter).startsWith("VUNIT");
  // Not in the vehicle master: ours when our driver drives it, known by the number, or
  // we are the transporter. A supplier's driver can have the same name as ours. Our
  // drivers always come with a name, so without one it is not ours.
  const supplierVehicle = vehicle
    ? Boolean(vehicle.supplierName)
    : !foundByPhone && (!truck?.importDriverName?.trim() || !ownTransporter);
  const driver = supplierVehicle && !foundByPhone ? undefined : found;
  const supplierName = vehicle
    ? vehicle.supplierName
    : supplierVehicle && !ownTransporter
      ? transporter
      : "";
  return {
    payingCustomer: getOwnCompanyCustomer(truck?.importRoute) ?? consignee,
    consignee,
    pickupDate: truck?.importPickupDate ?? "",
    driverId: driver?.id ?? "",
    driverName: driver?.name ?? truck?.importDriverName?.trim() ?? "",
    driverPhone: driver?.phone || (truck?.importDriverPhone?.trim() ?? ""),
    vehicleNo: vehicle?.vehicleNo ?? truck?.importVehicleNo?.trim() ?? "",
    supplierVehicle,
    supplierName,
    material: item.descriptionOfGoods?.trim() ?? "",
    pickupAddress: pickup,
    dropAddress: drop,
    driverAdvance: "",
    driverNote: "",
    otherExpenses: [],
    customerFreight: "",
    supplierFreight: "",
  };
}

export const isAmount = (value: string) => /^\d+(\.\d{1,2})?$/.test(value.trim());
export const toAmount = (value: string) => (isAmount(value) ? Number(value) : 0);

/** Message per field that must be corrected before saving. */
export function validateBookingForm(form: BookingForm) {
  const errors: Partial<Record<keyof BookingForm, string>> = {};
  if (!form.payingCustomer.trim()) errors.payingCustomer = "Select the paying customer.";
  if (!form.consignee.trim()) errors.consignee = "Select the consignee.";
  if (!form.pickupDate) errors.pickupDate = "Enter the pickup date.";
  // Suppliers often send only the number of their driver.
  if (!form.supplierVehicle && !form.driverName.trim()) {
    errors.driverName = "Select or type the driver name.";
  }
  // A driver of the master may have no number there.
  const phoneOptional = Boolean(form.driverId) && !form.supplierVehicle && !form.driverPhone.trim();
  if (!phoneOptional && !normalizeMobile(form.driverPhone)) errors.driverPhone = "Enter a valid 10 digit number.";
  if (!form.vehicleNo.trim()) errors.vehicleNo = "Enter the vehicle number.";
  if (form.supplierVehicle && !form.supplierName.trim()) {
    errors.supplierName = "Enter the supplier name.";
  }
  if (!form.pickupAddress.trim()) errors.pickupAddress = "Enter the pickup address.";
  if (!form.dropAddress.trim()) errors.dropAddress = "Enter the drop address.";
  if (!form.supplierVehicle && form.driverAdvance.trim() && !isAmount(form.driverAdvance)) {
    errors.driverAdvance = "Enter a valid advance amount.";
  }
  const expenses = form.otherExpenses.filter((row) => row.name.trim() || row.amount.trim());
  if (expenses.some((row) => !row.name.trim() || !isAmount(row.amount))) {
    errors.otherExpenses = "Every expense needs a name and a valid amount.";
  }
  if (!toAmount(form.customerFreight)) errors.customerFreight = "Enter the customer freight amount.";
  if (form.supplierVehicle && !toAmount(form.supplierFreight)) {
    errors.supplierFreight = "Enter the supplier freight amount.";
  }
  return errors;
}

export function bookingFromForm(
  form: BookingForm
): Omit<ImportBooking, "containerNumber" | "truckIndex" | "createdAudit" | "updatedAudit"> {
  return {
    payingCustomer: form.payingCustomer.trim(),
    consignee: form.consignee.trim(),
    pickupDate: form.pickupDate.slice(0, 10),
    driverId: form.driverId || undefined,
    driverName: form.driverName.trim(),
    driverPhone: form.driverPhone.trim(),
    vehicleNo: form.vehicleNo.trim().toUpperCase(),
    supplierName: form.supplierVehicle ? form.supplierName.trim().toUpperCase() : undefined,
    material: form.material.trim(),
    pickupAddress: form.pickupAddress.trim(),
    dropAddress: form.dropAddress.trim(),
    driverAdvance: form.supplierVehicle ? 0 : toAmount(form.driverAdvance),
    driverNote: form.supplierVehicle ? "" : form.driverNote.trim(),
    otherExpenses: form.otherExpenses
      .filter((row) => row.name.trim() || row.amount.trim())
      .map((row) => ({ name: row.name.trim(), amount: toAmount(row.amount) })),
    customerFreight: toAmount(form.customerFreight),
    supplierFreight: form.supplierVehicle ? toAmount(form.supplierFreight) : undefined,
  };
}

/** Customer freight less supplier freight (when billed), driver expenses and other expenses. */
export function getBookingBreakup(
  booking: Pick<
    ImportBooking,
    "customerFreight" | "supplierFreight" | "driverAdvance" | "otherExpenses"
  >
) {
  const customer = booking.customerFreight;
  const supplier = booking.supplierFreight ?? 0;
  const driver = booking.driverAdvance;
  const other = booking.otherExpenses.reduce((total, row) => total + row.amount, 0);
  return { customer, supplier, driver, other, balance: customer - supplier - driver - other };
}

export function formatRupees(amount: number) {
  return `${amount < 0 ? "− " : ""}₹${Math.abs(amount).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}
