import type { Driver } from "@/types/driver";
import type { FreightForward, ImportBooking } from "@/types/freightForward";
import type { Kyc } from "@/types/kyc";
import type { Vehicle } from "@/types/vehicle";
import { getDriverLoan } from "@/lib/drivers/driverLoan";
import {
  findVehicle,
  getBookingBreakup,
  isOwnCompany,
  isSameDriver,
  vehicleKey,
} from "@/lib/import/bookingWorkflow";
import { formatDay } from "@/lib/import/etaGroups";
import { getImportJobNo } from "@/lib/import/jobNumber";

/**
 * Reports of the Bookings page, from one date to another. A trip counts on its
 * pickup date; a booking has no separate date for the advance.
 */

export type BookingTrip = {
  key: string;
  jobNo: string;
  mbl: string;
  booking: ImportBooking;
  /** Customer freight less every expense, as in the booking. */
  amounts: ReturnType<typeof getBookingBreakup>;
};

/** All trips, oldest first. Includes bookings whose container left the job: their advance was paid. */
export function getBookingTrips(records: FreightForward[]): BookingTrip[] {
  return records
    .flatMap((item) =>
      (item.importBookings ?? []).map((booking, index) => ({
        key: `${item.id}-${index}`,
        jobNo: getImportJobNo(item),
        mbl: item.mbl ?? "",
        booking,
        amounts: getBookingBreakup(booking),
      }))
    )
    .sort(
      (a, b) =>
        a.booking.pickupDate.localeCompare(b.booking.pickupDate) || a.jobNo.localeCompare(b.jobNo)
    );
}

/** First and last day (YYYY-MM-DD), both included. */
export type DateRange = { from: string; to: string };

const DAY = /^20\d{2}-\d{2}-\d{2}$/;
export const isDateRange = ({ from, to }: DateRange) => DAY.test(from) && DAY.test(to) && from <= to;

const inRange = (trip: BookingTrip, { from, to }: DateRange) => {
  const day = trip.booking.pickupDate.slice(0, 10);
  return day >= from && day <= to;
};

const daysInMonth = (month: string) =>
  new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();

/** This month when it has trips, else the latest month that does. */
export function getDefaultRange(trips: BookingTrip[], today = new Date()): DateRange {
  const current = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const months = trips.map((trip) => trip.booking.pickupDate.slice(0, 7));
  const month = months.includes(current) ? current : months.at(-1) || current;
  return { from: `${month}-01`, to: `${month}-${daysInMonth(month)}` };
}

export const formatRange = ({ from, to }: DateRange) =>
  from === to ? formatDay(from) : `${formatDay(from)} to ${formatDay(to)}`;

/** Every month (YYYY-MM) with a day in the dates. */
function getMonths({ from, to }: DateRange) {
  const months: string[] = [];
  let [year, month] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))];
  for (;;) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    if (key > to.slice(0, 7)) return months;
    months.push(key);
    if (++month > 12) [year, month] = [year + 1, 1];
  }
}

/**
 * Months whose allowance and loan deduction belong to the dates: those whose 1st is
 * among them, so that two reports that follow each other never count one twice.
 */
export const getPayMonths = (range: DateRange) =>
  getMonths(range).filter((month) => `${month}-01` >= range.from);

const round = (amount: number) => Math.round(amount * 100) / 100;

/** A full month is the salary per month; part of a month is counted by its days. */
export function getSalary(monthlySalary: number, { from, to }: DateRange) {
  return round(
    getMonths({ from, to }).reduce((total, month) => {
      const days = daysInMonth(month);
      const first = from.slice(0, 7) === month ? Number(from.slice(8, 10)) : 1;
      const last = to.slice(0, 7) === month ? Number(to.slice(8, 10)) : days;
      return total + (monthlySalary * (last - first + 1)) / days;
    }, 0)
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 2027-01 → Jan 2027 */
export function formatMonth(month: string) {
  return `${MONTHS[Number(month.slice(5, 7)) - 1] ?? month.slice(5, 7)} ${month.slice(0, 4)}`;
}

const sum = (trips: BookingTrip[], pick: (trip: BookingTrip) => number) =>
  trips.reduce((total, trip) => total + pick(trip), 0);

export type DriverReportRow = {
  key: string;
  name: string;
  phone: string;
  trips: BookingTrip[];
  advance: number;
  /** Missing for a driver who is not in the driver master: no salary is known. */
  pay?: {
    salary: number;
    /** Entered for the months in getPayMonths(). */
    allowance: number;
    loanDeduction: number;
    /** Salary to pay: salary + allowance − advance − loan deduction. */
    left: number;
    /** Of all loans, after the deductions of every month. */
    loanLeft: number;
  };
  driver?: Driver;
};

const normalizeName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Every driver of the master, then the other drivers who had trips on the dates.
 * Drivers of supplier vehicles are left out: their supplier pays them.
 */
export function getDriverReport(
  allTrips: BookingTrip[],
  drivers: Driver[],
  range: DateRange
): DriverReportRow[] {
  const byDriver = new Map<string, BookingTrip[]>();
  for (const trip of allTrips) {
    if (!inRange(trip, range)) continue;
    const { driverId, driverName, driverPhone } = trip.booking;
    const byPhone = driverPhone
      ? drivers.find((driver) => driver.phone === driverPhone)
      : undefined;
    // On a supplier vehicle only the number tells that it is our driver: the name can be
    // shared. Otherwise a driver added to the master after the booking is found too.
    const master = trip.booking.supplierName
      ? byPhone
      : drivers.find((driver) => driver.id === driverId) ??
        byPhone ??
        drivers.find((driver) => isSameDriver(driver, driverName, driverPhone));
    if (!master && trip.booking.supplierName) continue;
    const key = master?.id ?? `${driverPhone}|${normalizeName(driverName)}`;
    byDriver.set(key, [...(byDriver.get(key) ?? []), trip]);
  }

  const payMonths = getPayMonths(range);
  const rows: DriverReportRow[] = drivers.map((driver) => {
    const trips = byDriver.get(driver.id ?? "") ?? [];
    byDriver.delete(driver.id ?? "");
    const advance = sum(trips, (trip) => trip.booking.driverAdvance);
    const paid = payMonths.flatMap((month) => driver.monthPay?.[month] ?? []);
    const allowance = round(paid.reduce((total, pay) => total + pay.allowance, 0));
    const loanDeduction = round(paid.reduce((total, pay) => total + pay.loanDeduction, 0));
    const salary = getSalary(driver.monthlySalary, range);
    return {
      key: driver.id ?? driver.name,
      name: driver.name,
      phone: driver.phone,
      trips,
      advance,
      pay: {
        salary,
        allowance,
        loanDeduction,
        left: round(salary + allowance - advance - loanDeduction),
        loanLeft: getDriverLoan(driver).left,
      },
      driver,
    };
  });
  const others = [...byDriver].map(([key, trips]) => ({
    key,
    name: trips[0].booking.driverName,
    phone: trips[0].booking.driverPhone,
    trips,
    advance: sum(trips, (trip) => trip.booking.driverAdvance),
  }));
  return [...rows, ...others.sort((a, b) => a.name.localeCompare(b.name))];
}

const sumAmounts = (trips: BookingTrip[]): BookingTrip["amounts"] => ({
  customer: sum(trips, (trip) => trip.amounts.customer),
  supplier: sum(trips, (trip) => trip.amounts.supplier),
  driver: sum(trips, (trip) => trip.amounts.driver),
  other: sum(trips, (trip) => trip.amounts.other),
  balance: sum(trips, (trip) => trip.amounts.balance),
});

export type VehicleReportRow = {
  key: string;
  vehicleNo: string;
  /** Empty for our own vehicle. */
  supplierName: string;
  inMaster: boolean;
  trips: BookingTrip[];
  amounts: BookingTrip["amounts"];
};

/** Every vehicle of the master and the others that had trips on the dates, by number. */
export function getVehicleReport(
  allTrips: BookingTrip[],
  vehicles: Vehicle[],
  range: DateRange
): VehicleReportRow[] {
  const byVehicle = new Map<string, BookingTrip[]>(
    vehicles.map((vehicle) => [vehicleKey(vehicle.vehicleNo), []])
  );
  for (const trip of allTrips) {
    if (!inRange(trip, range)) continue;
    const key = vehicleKey(trip.booking.vehicleNo);
    byVehicle.set(key, [...(byVehicle.get(key) ?? []), trip]);
  }
  return [...byVehicle]
    .map(([key, trips]) => {
      const master = findVehicle(vehicles, key);
      const booking = trips.at(-1)?.booking;
      return {
        key,
        vehicleNo: master?.vehicleNo ?? booking?.vehicleNo ?? key,
        supplierName: (master?.supplierName ?? booking?.supplierName ?? "").trim().toUpperCase(),
        inMaster: Boolean(master),
        trips,
        amounts: sumAmounts(trips),
      };
    })
    .sort((a, b) => a.vehicleNo.localeCompare(b.vehicleNo));
}

export type ConsigneeReportRow = {
  key: string;
  name: string;
  trips: BookingTrip[];
  amounts: BookingTrip["amounts"];
};

/**
 * By paying customer, which is the consignee except for trips through ND and Mannur:
 * our own company pays for those, and the consignee must not be billed for them.
 */
export function getConsigneeReport(allTrips: BookingTrip[], range: DateRange): ConsigneeReportRow[] {
  const byCustomer = new Map<string, BookingTrip[]>();
  for (const trip of allTrips) {
    if (!inRange(trip, range)) continue;
    const key = normalizeName(trip.booking.payingCustomer);
    byCustomer.set(key, [...(byCustomer.get(key) ?? []), trip]);
  }
  return [...byCustomer]
    .map(([key, trips]) => ({
      key,
      name: trips[0].booking.payingCustomer,
      trips,
      amounts: sumAmounts(trips),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** KYC of a paying customer; "…-NDR" and "…-MANNUR" are our own company. */
export function findCustomerKyc(kyc: Kyc[], customer: string) {
  return (
    kyc.find((row) => normalizeName(row.companyName) === normalizeName(customer)) ??
    (isOwnCompany(customer) ? kyc.find((row) => isOwnCompany(row.companyName)) : undefined)
  );
}

/** Totals of the tax invoice: the customer keeps back the TDS, so it is taken off the total. */
export function getConsigneeBill(
  taxable: number,
  { gstPercent, tdsPercent, received }: { gstPercent: number; tdsPercent: number; received: number }
) {
  const gst = round((taxable * gstPercent) / 100);
  const tds = round((taxable * tdsPercent) / 100);
  const total = Math.round(taxable + gst - tds);
  return { taxable, gst, tds, total, due: round(total - received) };
}

export const tripRoute = ({ booking }: BookingTrip) =>
  `${booking.pickupAddress} to ${booking.dropAddress}`;
