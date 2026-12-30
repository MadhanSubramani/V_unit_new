"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import AmountInput from "@/components/shared/AmountInput";
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from "@/components/shared/DrawerParts";
import { BusyLabel } from "@/components/shared/Loader";
import {
  findCustomerKyc,
  formatRange,
  getConsigneeBill,
  type ConsigneeReportRow,
  type DateRange,
} from "@/lib/import/bookingReports";
import { formatRupees, isAmount, toAmount } from "@/lib/import/bookingWorkflow";
import { localDay } from "@/lib/import/etaGroups";
import { getKyc } from "@/lib/kyc/getKyc";
import type { Kyc } from "@/types/kyc";

const INPUT_CLASS =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-primary";

/** An invoice is due a week after its date. */
function weekAfter(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return day ? localDay(new Date(year, month - 1, date + 7)) : "";
}

const isPercent = (value: string) => isAmount(value) && Number(value) <= 100;

/** Asks for the details of the tax invoices before their PDF is made. */
export default function ConsigneePdfDialog({
  rows,
  range,
  fileName,
  onClose,
}: {
  rows: ConsigneeReportRow[];
  range: DateRange;
  fileName: string;
  onClose: () => void;
}) {
  const [kyc, setKyc] = useState<Kyc[] | null>(null);
  const [date, setDate] = useState(() => localDay());
  const [chosenDue, setChosenDue] = useState<string | null>(null);
  const [gst, setGst] = useState("18");
  const [tds, setTds] = useState("2");
  /** By row key. */
  const [received, setReceived] = useState<Record<string, string>>({});
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getKyc()
      .then(setKyc)
      .catch(() => {
        setKyc([]);
        setError("Unable to load the KYC details. The PDF would have no address or GST number.");
      });
  }, []);

  const dueDate = chosenDue ?? weekAfter(date);
  const percentsValid = isPercent(gst) && isPercent(tds);
  const invoices = rows.map((row) => {
    const amount = toAmount(received[row.key] ?? "");
    return {
      row,
      kyc: findCustomerKyc(kyc ?? [], row.name),
      received: amount,
      bill: percentsValid
        ? getConsigneeBill(row.amounts.customer, {
            gstPercent: Number(gst),
            tdsPercent: Number(tds),
            received: amount,
          })
        : null,
    };
  });

  const findMistake = () => {
    if (!date || !dueDate) return "Enter the invoice date and the due date.";
    if (dueDate < date) return "The due date must not be before the invoice date.";
    if (!percentsValid) return "Enter the GST and TDS percentages. Enter 0 when there is none.";
    if (Object.values(received).some((value) => value.trim() && !isAmount(value))) {
      return "Enter a valid received amount.";
    }
    const over = invoices.find(({ bill }) => bill && bill.due < 0);
    return over ? `The received amount of ${over.row.name} is more than its total.` : "";
  };

  const generate = async () => {
    const mistake = findMistake();
    setError(mistake);
    if (mistake) return;
    setGenerating(true);
    try {
      const { generateConsigneePdf } = await import("@/lib/import/generateConsigneePdf");
      await generateConsigneePdf(
        invoices,
        { date, dueDate, gstPercent: Number(gst), tdsPercent: Number(tds) },
        fileName
      );
      onClose();
    } catch {
      setError("Unable to make the PDF. Please try again.");
      setGenerating(false);
    }
  };

  const percentField = (label: string, value: string, onChange: (value: string) => void) => (
    <label className="space-y-1.5 text-xs font-medium text-zinc-700">
      <span className="block">{label}</span>
      <input
        value={value}
        inputMode="decimal"
        onChange={(event) => onChange(event.target.value.replace(/[^\d.]/g, ""))}
        className={INPUT_CLASS}
      />
    </label>
  );

  return createPortal(
    <div className="fixed inset-0 z-[80] flex animate-fade-in items-center justify-center bg-navy/40 p-4 backdrop-blur-sm">
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Tax invoice"
        onSubmit={(event) => {
          event.preventDefault();
          void generate();
        }}
        className="flex max-h-full w-full max-w-2xl animate-pop-in flex-col rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl"
      >
        <h3 className="text-base font-bold text-zinc-900">Tax invoice</h3>
        <p className="mt-1 text-xs text-zinc-500">
          Trips from {formatRange(range)}. Check the details before the PDF is made.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="space-y-1.5 text-xs font-medium text-zinc-700">
            <span className="block">Invoice date</span>
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className={INPUT_CLASS}
            />
          </label>
          <label className="space-y-1.5 text-xs font-medium text-zinc-700">
            <span className="block">Due date</span>
            <input
              type="date"
              value={dueDate}
              onChange={(event) => setChosenDue(event.target.value)}
              className={INPUT_CLASS}
            />
          </label>
          {percentField("GST %", gst, setGst)}
          {percentField("TDS %", tds, setTds)}
        </div>

        <ul className="mt-4 min-h-0 flex-1 space-y-2 overflow-auto">
          {invoices.map(({ row, kyc: found, received: paid, bill }) => (
            <li key={row.key} className="rounded-xl border border-zinc-200 p-3 text-xs">
              <p className="font-semibold text-zinc-900">{row.name}</p>
              {found ? (
                <>
                  <p className="mt-0.5 text-[12px] text-zinc-500">{found.billingAddress}</p>
                  <p className="mt-0.5 text-[12px] text-zinc-700">GST {found.gstin || "—"}</p>
                </>
              ) : (
                <p className="mt-0.5 text-[12px] text-amber-700">
                  {kyc ? "Not in KYC: no address or GST number in the PDF." : "Loading KYC details…"}
                </p>
              )}
              <label className="mt-2 block max-w-60 space-y-1.5 font-medium text-zinc-700">
                <span className="block">Received amount</span>
                <AmountInput
                  value={received[row.key] ?? ""}
                  onChange={(value) => setReceived({ ...received, [row.key]: value })}
                  className={INPUT_CLASS}
                />
              </label>
              <p className="mt-2 tabular-nums text-zinc-700">
                {row.trips.length} {row.trips.length === 1 ? "trip" : "trips"} · Freight{" "}
                {formatRupees(row.amounts.customer)}
                {bill ? (
                  <>
                    {" "}
                    + GST {formatRupees(bill.gst)} − TDS {formatRupees(bill.tds)}
                    {paid ? ` − Received ${formatRupees(paid)}` : ""} · Amount due{" "}
                    <strong className="text-zinc-900">{formatRupees(bill.due)}</strong>
                  </>
                ) : null}
              </p>
            </li>
          ))}
        </ul>

        {error ? (
          <p role="alert" className="mt-3 text-[12px] text-red-600">
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={generating} className={SECONDARY_BUTTON_CLASS}>
            Cancel
          </button>
          <button type="submit" disabled={generating || !kyc} className={PRIMARY_BUTTON_CLASS}>
            {generating ? <BusyLabel>Making the PDF…</BusyLabel> : "Download PDF"}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
