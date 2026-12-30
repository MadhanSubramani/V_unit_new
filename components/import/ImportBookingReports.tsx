"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Download, Pencil, Search } from "lucide-react";
import ConsigneePdfDialog from "@/components/import/ConsigneePdfDialog";
import DriverMonthPayForm from "@/components/import/DriverMonthPayForm";
import { TOOLBAR_BUTTON_CLASS, TOOLBAR_FIELD_CLASS } from "@/components/shared/ColumnsMenu";
import { TableSkeleton } from "@/components/shared/Loader";
import ViewSwitch from "@/components/shared/ViewSwitch";
import {
  formatRange,
  getBookingTrips,
  getConsigneeReport,
  getDefaultRange,
  getDriverReport,
  getPayMonths,
  getVehicleReport,
  isDateRange,
  tripRoute,
  type BookingTrip,
  type ConsigneeReportRow,
  type DateRange,
  type DriverReportRow,
  type VehicleReportRow,
} from "@/lib/import/bookingReports";
import { formatRupees, vehicleKey } from "@/lib/import/bookingWorkflow";
import { formatDay } from "@/lib/import/etaGroups";
import {
  downloadBookingReport,
  driverReportSheets,
  reportFileName,
  vehicleReportSheets,
} from "@/lib/import/exportBookingReport";
import type { Driver } from "@/types/driver";
import type { FreightForward } from "@/types/freightForward";
import type { Vehicle } from "@/types/vehicle";

type ReportKind = "driver" | "vehicle" | "consignee";

const KINDS: Record<ReportKind, { title: string; plural: string; headers: string[] }> = {
  driver: {
    title: "Driver",
    plural: "drivers",
    headers: ["Trips", "Salary", "Allowance", "Advance paid", "Loan deducted", "Loan left", "Salary to pay"],
  },
  vehicle: {
    title: "Vehicle",
    plural: "vehicles",
    headers: ["Trips", "Customer freight", "Supplier freight", "Advance to driver", "Other expenses", "Balance"],
  },
  consignee: {
    title: "Paying customer",
    plural: "consignees",
    headers: ["Trips", "Customer freight", "Supplier freight", "Advance to driver", "Other expenses", "Balance"],
  },
};

/** One line of the report table, opened to show its trips. */
type Line = {
  key: string;
  name: string;
  detail?: string;
  trips: BookingTrip[];
  cells: ReactNode[];
  driverRow?: DriverReportRow;
};

const amount = (value: number) => (
  <span className={value < 0 ? "text-[#b42318]" : ""}>{formatRupees(value)}</span>
);

const amountCells = ({ trips, amounts }: VehicleReportRow | ConsigneeReportRow) => [
  trips.length,
  amount(amounts.customer),
  amount(amounts.supplier),
  amount(amounts.driver),
  amount(amounts.other),
  <strong key="balance">{amount(amounts.balance)}</strong>,
];

/** Reports of the bookings for chosen dates: per driver, per vehicle and per paying customer. */
export default function ImportBookingReports({
  records,
  drivers,
  vehicles,
  loading,
  zoneLimited,
  canAct,
  username,
  onDriversChanged,
}: {
  records: FreightForward[];
  drivers: Driver[];
  vehicles: Vehicle[];
  loading: boolean;
  /** The user sees only some zones, so trips are missing from the totals. */
  zoneLimited: boolean;
  canAct: boolean;
  username: string;
  onDriversChanged: () => Promise<void>;
}) {
  const [kind, setKind] = useState<ReportKind>("driver");
  const [chosenRange, setChosenRange] = useState<DateRange | null>(null);
  const [search, setSearch] = useState("");
  /** Vehicles of: "all", "own", "supplier" or the name of one supplier. */
  const [owner, setOwner] = useState("all");
  const [openKey, setOpenKey] = useState<string | null>(null);
  /** Ticked rows; the ticks stay when the dates or the search change. */
  const [ticked, setTicked] = useState<string[]>([]);
  const [pdfRows, setPdfRows] = useState<ConsigneeReportRow[] | null>(null);

  const trips = useMemo(() => getBookingTrips(records), [records]);
  const defaultRange = useMemo(() => getDefaultRange(trips), [trips]);
  const { from, to } = chosenRange ?? defaultRange;
  const validRange = isDateRange({ from, to });
  const rows = useMemo(() => {
    const range = { from, to };
    const none = !isDateRange(range);
    return {
      driver: none ? [] : getDriverReport(trips, drivers, range),
      vehicle: none ? [] : getVehicleReport(trips, vehicles, range),
      consignee: none ? [] : getConsigneeReport(trips, range),
    };
  }, [trips, drivers, vehicles, from, to]);
  const suppliers = useMemo(
    () => [...new Set(rows.vehicle.map((row) => row.supplierName).filter(Boolean))].sort(),
    [rows]
  );

  const { title, plural, headers } = KINDS[kind];
  const vehicleRows = rows.vehicle.filter(({ supplierName }) =>
    owner === "all"
      ? true
      : owner === "own"
        ? !supplierName
        : owner === "supplier"
          ? Boolean(supplierName)
          : supplierName === owner
  );

  const lines: Line[] =
    kind === "driver"
      ? rows.driver.map((row) => ({
          key: row.key,
          name: row.name,
          detail: row.pay ? row.phone || "No phone number" : `${row.phone} · Not in driver master`,
          trips: row.trips,
          cells: [
            row.trips.length,
            row.pay ? amount(row.pay.salary) : "—",
            row.pay ? amount(row.pay.allowance) : "—",
            amount(row.advance),
            row.pay ? amount(row.pay.loanDeduction) : "—",
            row.pay ? amount(row.pay.loanLeft) : "—",
            row.pay ? <strong key="left">{amount(row.pay.left)}</strong> : "—",
          ],
          driverRow: row,
        }))
      : kind === "vehicle"
        ? vehicleRows.map((row) => ({
            key: row.key,
            name: row.vehicleNo,
            detail: `${row.supplierName || "Our vehicle"}${row.inMaster ? "" : " · Not in vehicle master"}`,
            trips: row.trips,
            cells: amountCells(row),
          }))
        : rows.consignee.map((row) => ({
            key: row.key,
            name: row.name,
            trips: row.trips,
            cells: amountCells(row),
          }));

  const wanted = vehicleKey(search);
  const shown = lines.filter((line) => vehicleKey(`${line.name}${line.detail ?? ""}`).includes(wanted));
  // Someone ticked for other dates may have no row now.
  const chosen = lines.filter((line) => ticked.includes(line.key));
  const allShownTicked = shown.length > 0 && shown.every((line) => ticked.includes(line.key));
  const toggle = (key: string) =>
    setTicked((current) =>
      current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key]
    );
  const toggleShown = () => {
    const keys = shown.map((line) => line.key);
    setTicked((current) => [
      ...current.filter((key) => !keys.includes(key)),
      ...(allShownTicked ? [] : keys),
    ]);
  };

  /** The ticked rows, or every row shown when none is ticked. */
  const wholeList = shown.length === lines.length && (!chosen.length || chosen.length === lines.length);
  const downloadLabel = chosen.length && !wholeList
    ? `${chosen.length} selected`
    : !wholeList
      ? `${shown.length} shown`
      : kind !== "vehicle" || owner === "all"
        ? `all ${plural}`
        : owner === "own"
          ? "all our vehicles"
          : owner === "supplier"
            ? "all supplier vehicles"
            : `all of ${owner}`;

  const download = (picked: Line[], only?: string) => {
    const range = { from, to };
    const included = <T extends { key: string }>(all: T[]) =>
      all.filter((row) => picked.some((line) => line.key === row.key));
    if (kind === "consignee") setPdfRows(included(rows.consignee));
    else if (kind === "vehicle") {
      downloadBookingReport(vehicleReportSheets(included(vehicleRows), range), kind, range, only);
    } else downloadBookingReport(driverReportSheets(included(rows.driver), range), kind, range, only);
  };
  const downloadChosen = () => {
    const picked = chosen.length ? chosen : shown;
    const complete = wholeList && (kind !== "vehicle" || owner === "all");
    download(picked, picked.length === 1 ? picked[0].name : complete ? undefined : downloadLabel);
  };

  const changeRange = (patch: Partial<DateRange>) => {
    setChosenRange({ from, to, ...patch });
    setOpenKey(null);
  };
  const columnCount = headers.length + 3;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <ViewSwitch
          label="Report"
          value={kind}
          onChange={(value) => {
            setKind(value);
            setOpenKey(null);
            setTicked([]);
            setSearch("");
          }}
          options={[
            { value: "driver", label: "Drivers" },
            { value: "vehicle", label: "Vehicles" },
            { value: "consignee", label: "Consignee" },
          ]}
        />
        <DateField label="From" value={from} onChange={(value) => changeRange({ from: value })} />
        <DateField label="To" value={to} onChange={(value) => changeRange({ to: value })} />
        {kind === "vehicle" ? (
          <select
            value={owner}
            aria-label="Vehicles of"
            onChange={(event) => {
              setOwner(event.target.value);
              setOpenKey(null);
            }}
            className={TOOLBAR_FIELD_CLASS}
          >
            <option value="all">All vehicles</option>
            <option value="own">Our vehicles</option>
            <option value="supplier">All supplier vehicles</option>
            {/* A supplier may have no vehicle on the dates chosen now. */}
            {[...new Set([...suppliers, ...(["all", "own", "supplier"].includes(owner) ? [] : [owner])])].map(
              (name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              )
            )}
          </select>
        ) : null}
        <label className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={kind === "vehicle" ? "Search vehicle no" : "Search name"}
            aria-label="Search the report"
            className={`${TOOLBAR_FIELD_CLASS} w-44 !pl-8`}
          />
        </label>
        <button
          type="button"
          disabled={loading || !(chosen.length || shown.length)}
          onClick={downloadChosen}
          className={`${TOOLBAR_BUTTON_CLASS} ml-auto`}
        >
          <Download size={14} />
          Download {kind === "consignee" ? "PDF" : "report"} ({downloadLabel})
        </button>
      </div>
      {validRange ? null : (
        <p role="alert" className="mt-2 text-[12px] text-red-600">
          Choose both dates. The From date must not be after the To date.
        </p>
      )}

      <p className="mt-3 text-[12px] text-zinc-500">
        {kind === "driver"
          ? `Salary to pay = salary + allowance − advance paid − loan deducted. Part of a month is counted by days. The allowance and loan deduction of a month count when its 1st is in the dates.${
              canAct ? " Open a driver to enter them." : ""
            }`
          : kind === "vehicle"
            ? "Trips are counted on their pickup date."
            : "Trips are counted on their pickup date, for the customer who pays. The PDF is a tax invoice with only the customer freight, GST and TDS."}{" "}
        Tick rows to download only those.
      </p>
      {zoneLimited ? (
        <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Only trips of the zones assigned to you are counted, so advances may be missing here.
        </p>
      ) : null}

      <div className="mt-3 overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="w-full min-w-[1020px] text-left text-xs">
          <thead className="whitespace-nowrap bg-zinc-50 text-[12px] text-zinc-500">
            <tr>
              <th className="w-10 px-3 py-3">
                <input
                  type="checkbox"
                  aria-label={`Select all ${plural}`}
                  checked={allShownTicked}
                  disabled={loading || !shown.length}
                  ref={(box) => {
                    if (box) box.indeterminate = chosen.length > 0 && !allShownTicked;
                  }}
                  onChange={toggleShown}
                  className="block h-4 w-4 accent-primary"
                />
              </th>
              <th className="px-3 py-3 font-semibold">{title}</th>
              {headers.map((header) => (
                <th key={header} className="px-3 py-3 text-right font-semibold">
                  {header}
                </th>
              ))}
              <th className="px-3 py-3 text-right font-semibold">Report</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableSkeleton columns={columnCount} label="Loading report…" />
            ) : shown.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="px-4 py-10 text-center text-zinc-400">
                  {lines.length || kind !== "consignee"
                    ? `No ${plural} found.`
                    : validRange
                      ? `No bookings from ${formatRange({ from, to })}.`
                      : "Choose the dates."}
                </td>
              </tr>
            ) : (
              shown.map((line) => {
                const open = openKey === line.key;
                return (
                  <Fragment key={line.key}>
                    <tr className={`border-t border-zinc-100 ${open ? "bg-primary-light" : ""}`}>
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          aria-label={`Select ${line.name}`}
                          checked={ticked.includes(line.key)}
                          onChange={() => toggle(line.key)}
                          className="block h-4 w-4 accent-primary"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          aria-expanded={open}
                          title={open ? "Hide trips" : "Show trips"}
                          onClick={() => setOpenKey(open ? null : line.key)}
                          className="flex items-center gap-2 text-left"
                        >
                          <ChevronDown
                            size={14}
                            className={`shrink-0 text-zinc-500 transition-transform ${open ? "" : "-rotate-90"}`}
                          />
                          <span>
                            <span className="block font-semibold text-zinc-900">{line.name}</span>
                            {line.detail ? (
                              <span className="block text-[12px] text-zinc-500">{line.detail}</span>
                            ) : null}
                          </span>
                        </button>
                      </td>
                      {line.cells.map((cell, index) => (
                        <td key={index} className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-zinc-900">
                          {cell}
                        </td>
                      ))}
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        {canAct && line.driverRow?.pay ? (
                          <button
                            type="button"
                            onClick={() => setOpenKey(open ? null : line.key)}
                            aria-label={`Enter allowance and loan deduction of ${line.name}`}
                            title="Enter allowance and loan deduction"
                            className="rounded-lg p-1.5 text-primary hover:bg-primary-light"
                          >
                            <Pencil size={15} />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => download([line], line.name)}
                          aria-label={`Download report of ${line.name}`}
                          title={`Download report of ${line.name}`}
                          className="rounded-lg p-1.5 text-primary hover:bg-primary-light"
                        >
                          <Download size={15} />
                        </button>
                      </td>
                    </tr>
                    {open ? (
                      <tr className="border-t border-zinc-100 bg-zinc-50">
                        <td colSpan={columnCount} className="p-3">
                          {canAct && line.driverRow?.driver && line.driverRow.pay ? (
                            <DriverMonthPayForm
                              driver={line.driverRow.driver}
                              pay={line.driverRow.pay}
                              months={getPayMonths({ from, to })}
                              username={username}
                              onSaved={onDriversChanged}
                            />
                          ) : null}
                          <TripTable trips={line.trips} kind={kind} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {pdfRows ? (
        <ConsigneePdfDialog
          rows={pdfRows}
          range={{ from, to }}
          fileName={reportFileName(
            "consignee",
            { from, to },
            pdfRows.length === 1
              ? pdfRows[0].name
              : pdfRows.length < rows.consignee.length
                ? `${pdfRows.length} selected`
                : undefined
          )}
          onClose={() => setPdfRows(null)}
        />
      ) : null}
    </div>
  );
}

function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-zinc-600">
      {label}
      <input
        type="date"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={TOOLBAR_FIELD_CLASS}
      />
    </label>
  );
}

function TripTable({ trips, kind }: { trips: BookingTrip[]; kind: ReportKind }) {
  if (!trips.length) {
    return <p className="text-xs text-zinc-500">No trips on these dates.</p>;
  }
  const isDriver = kind === "driver";
  return (
    <table className="w-full rounded-lg bg-white text-left text-[12px]">
      <thead className="whitespace-nowrap text-zinc-500">
        <tr>
          {[
            "Date",
            "Job no",
            "Container",
            "Route",
            kind === "vehicle" ? "Material" : "Vehicle",
            "Consignee",
            ...(isDriver ? [] : ["Driver"]),
          ].map(
            (header) => (
              <th key={header} className="px-3 py-2 font-semibold">
                {header}
              </th>
            )
          )}
          {isDriver ? null : <th className="px-3 py-2 text-right font-semibold">Customer freight</th>}
          <th className="px-3 py-2 text-right font-semibold">Advance paid</th>
        </tr>
      </thead>
      <tbody>
        {trips.map((trip) => (
          <tr key={trip.key} className="border-t border-zinc-100 text-zinc-700">
            <td className="whitespace-nowrap px-3 py-2">{formatDay(trip.booking.pickupDate)}</td>
            <td className="whitespace-nowrap px-3 py-2 font-semibold text-primary">{trip.jobNo}</td>
            <td className="px-3 py-2">{trip.booking.containerNumber || "—"}</td>
            <td className="px-3 py-2">{tripRoute(trip)}</td>
            <td className="px-3 py-2">
              {kind === "vehicle" ? trip.booking.material || "—" : trip.booking.vehicleNo}
            </td>
            <td className="px-3 py-2">{trip.booking.consignee}</td>
            {isDriver ? null : <td className="px-3 py-2">{trip.booking.driverName || "—"}</td>}
            {isDriver ? null : (
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                {formatRupees(trip.amounts.customer)}
              </td>
            )}
            <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-zinc-900">
              {formatRupees(trip.booking.driverAdvance)}
              {isDriver && trip.booking.driverNote ? (
                <span className="block text-[11px] font-normal text-zinc-500">{trip.booking.driverNote}</span>
              ) : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
