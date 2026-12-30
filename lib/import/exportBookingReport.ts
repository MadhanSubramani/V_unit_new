import * as XLSX from "xlsx";
import {
  formatRange,
  tripRoute,
  type BookingTrip,
  type DateRange,
  type DriverReportRow,
  type VehicleReportRow,
} from "@/lib/import/bookingReports";
import { formatDay, localDay } from "@/lib/import/etaGroups";

type Cell = string | number;

const TRIP_HEADERS = ["Date", "Job No", "MBL", "Container No", "Route", "Material", "Vehicle No"];
const tripCells = (trip: BookingTrip): Cell[] => [
  formatDay(trip.booking.pickupDate),
  trip.jobNo,
  trip.mbl,
  trip.booking.containerNumber,
  tripRoute(trip),
  trip.booking.material,
  trip.booking.vehicleNo,
];

/** Trips and, at the end, the salary of each driver. */
export function driverReportSheets(rows: DriverReportRow[], range: DateRange): Record<string, Cell[][]> {
  const label = formatRange(range);
  // The loan is what is left today, whichever dates the report is for.
  const loanLabel = `Loan left on ${formatDay(localDay())}`;
  const headers = [...TRIP_HEADERS, "Consignee", "Note", "Advance paid (₹)"];
  /** Label and amount under the last two columns of the trips. */
  const total = (text: string, amount: Cell): Cell[] => [
    ...Array<Cell>(headers.length - 2).fill(""),
    text,
    amount,
  ];
  const trips = rows.flatMap((row): Cell[][] => [
    [`Driver: ${row.name}`, "", `Phone: ${row.phone || "—"}`, "", `Dates: ${label}`],
    headers,
    ...(row.trips.length
      ? row.trips.map((trip) => [
          ...tripCells(trip),
          trip.booking.consignee,
          trip.booking.driverNote,
          trip.booking.driverAdvance,
        ])
      : [["No trips on these dates"]]),
    total("Total advance paid", row.advance),
    ...(row.pay
      ? [
          total("Salary", row.pay.salary),
          total("Allowance", row.pay.allowance),
          total("Loan deducted", row.pay.loanDeduction),
          total(`Salary to pay for ${label}`, row.pay.left),
          ...(row.pay.loanLeft || row.pay.loanDeduction ? [total(loanLabel, row.pay.loanLeft)] : []),
        ]
      : [total("Salary", "Not in driver master")]),
    [],
  ]);
  const summary: Cell[][] = [
    [
      "Driver",
      "Phone",
      "Dates",
      "Trips",
      "Salary (₹)",
      "Allowance (₹)",
      "Advance paid (₹)",
      "Loan deducted (₹)",
      "Salary to pay (₹)",
      `${loanLabel} (₹)`,
    ],
    ...rows.map((row): Cell[] => [
      row.name,
      row.phone,
      label,
      row.trips.length,
      row.pay?.salary ?? "Not in driver master",
      row.pay?.allowance ?? "",
      row.advance,
      row.pay?.loanDeduction ?? "",
      row.pay?.left ?? "",
      row.pay?.loanLeft ?? "",
    ]),
  ];
  return rows.length > 1 ? { Summary: summary, Trips: trips } : { Trips: trips };
}

/** How the shipments of each vehicle were done, with the amounts of every trip. */
export function vehicleReportSheets(rows: VehicleReportRow[], range: DateRange): Record<string, Cell[][]> {
  const label = formatRange(range);
  const owner = (row: VehicleReportRow) => row.supplierName || "Our vehicle";
  const amountHeaders = [
    "Customer freight (₹)",
    "Supplier freight (₹)",
    "Advance paid to driver (₹)",
    "Other expenses (₹)",
    "Balance (₹)",
  ];
  const amountCells = ({ customer, supplier, driver, other, balance }: BookingTrip["amounts"]) => [
    customer,
    supplier,
    driver,
    other,
    balance,
  ];
  const headers = [
    ...TRIP_HEADERS,
    "Consignee",
    "Paying customer",
    "Driver",
    "Driver phone",
    ...amountHeaders,
  ];
  const trips = rows.flatMap((row): Cell[][] => [
    [`Vehicle: ${row.vehicleNo}`, "", `Vehicle of: ${owner(row)}`, "", `Dates: ${label}`],
    headers,
    ...(row.trips.length
      ? row.trips.map((trip) => [
          ...tripCells(trip),
          trip.booking.consignee,
          trip.booking.payingCustomer,
          trip.booking.driverName,
          trip.booking.driverPhone,
          ...amountCells(trip.amounts),
        ])
      : [["No trips on these dates"]]),
    [...Array<Cell>(headers.length - amountHeaders.length - 1).fill(""), "Total", ...amountCells(row.amounts)],
    [],
  ]);
  const total = (pick: (row: VehicleReportRow) => number) =>
    rows.reduce((sum, row) => sum + pick(row), 0);
  const summary: Cell[][] = [
    ["Vehicle No", "Vehicle of", "Dates", "Trips", ...amountHeaders],
    ...rows.map((row) => [row.vehicleNo, owner(row), label, row.trips.length, ...amountCells(row.amounts)]),
    [
      "Total",
      "",
      "",
      total((row) => row.trips.length),
      total((row) => row.amounts.customer),
      total((row) => row.amounts.supplier),
      total((row) => row.amounts.driver),
      total((row) => row.amounts.other),
      total((row) => row.amounts.balance),
    ],
  ];
  return rows.length > 1 ? { Summary: summary, Trips: trips } : { Trips: trips };
}

export function reportFileName(kind: string, { from, to }: DateRange, only?: string) {
  const suffix = only ? `-${only.trim().replace(/[^\w-]+/g, "_").slice(0, 60)}` : "";
  return `${kind}-report-${from}-to-${to}${suffix}`;
}

export function downloadBookingReport(
  sheets: Record<string, Cell[][]>,
  kind: "driver" | "vehicle",
  range: DateRange,
  /** What the report is limited to, for the name of the file. */
  only?: string
) {
  const workbook = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    const columns = Math.max(...rows.map((row) => row.length));
    sheet["!cols"] = Array.from({ length: columns }, (_, column) => ({
      wch: Math.min(40, Math.max(10, ...rows.map((row) => String(row[column] ?? "").length + 2))),
    }));
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  }
  XLSX.writeFile(workbook, `${reportFileName(kind, range, only)}.xlsx`);
}
