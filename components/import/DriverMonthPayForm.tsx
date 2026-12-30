"use client";

import { useState } from "react";
import AmountInput from "@/components/shared/AmountInput";
import { PRIMARY_BUTTON_CLASS } from "@/components/shared/DrawerParts";
import { Spinner } from "@/components/shared/Loader";
import { saveDriverMonthPay } from "@/lib/drivers/drivers";
import { formatMonth, type DriverReportRow } from "@/lib/import/bookingReports";
import { formatRupees, isAmount, toAmount } from "@/lib/import/bookingWorkflow";
import type { Driver } from "@/types/driver";

const INPUT_CLASS =
  "w-40 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-primary";

type Props = {
  driver: Driver;
  pay: NonNullable<DriverReportRow["pay"]>;
  username: string;
  onSaved: () => Promise<void>;
};

/** Allowance and loan deduction of one driver, for a month that the report counts. */
export default function DriverMonthPayForm({ months, ...props }: Props & { months: string[] }) {
  const [chosen, setChosen] = useState("");
  const month = months.includes(chosen) ? chosen : months.at(-1);
  if (!month) {
    return (
      <p className="mb-3 text-[12px] text-zinc-500">
        Allowance and loan deduction are entered for a month. Choose dates that include the 1st of
        that month.
      </p>
    );
  }
  return (
    <div className="mb-3 rounded-lg border border-zinc-200 bg-white p-3">
      {months.length > 1 ? (
        <label className="mb-3 flex items-center gap-2 font-medium text-zinc-700">
          Month
          <select value={month} onChange={(event) => setChosen(event.target.value)} className={INPUT_CLASS}>
            {months.map((value) => (
              <option key={value} value={value}>
                {formatMonth(value)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <MonthForm key={month} month={month} {...props} />
    </div>
  );
}

function MonthForm({ driver, pay, month, username, onSaved }: Props & { month: string }) {
  const entered = driver.monthPay?.[month] ?? { allowance: 0, loanDeduction: 0 };
  const [allowance, setAllowance] = useState(entered.allowance ? String(entered.allowance) : "");
  const [deduction, setDeduction] = useState(
    entered.loanDeduction ? String(entered.loanDeduction) : ""
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // What this month already took back may be entered again.
  const loanOpen = pay.loanLeft + entered.loanDeduction;
  const nextAllowance = toAmount(allowance);
  const nextDeduction = toAmount(deduction);
  const changed = nextAllowance !== entered.allowance || nextDeduction !== entered.loanDeduction;
  const valid = [allowance, deduction].every((value) => !value.trim() || isAmount(value));

  /** A message about the amounts goes away when they are changed. */
  const change = (set: (value: string) => void) => (value: string) => {
    setError("");
    set(value);
  };

  const save = async () => {
    if (!valid) return setError("Enter valid amounts.");
    if (nextDeduction > loanOpen) {
      return setError(`Only ${formatRupees(loanOpen)} of the loan is left.`);
    }
    setError("");
    setSaving(true);
    try {
      await saveDriverMonthPay(driver.id!, month, {
        allowance: nextAllowance,
        loanDeduction: nextDeduction,
        updatedBy: username,
      });
      await onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save the amounts.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1.5">
          <span className="block font-medium text-zinc-700">Allowance paid in {formatMonth(month)}</span>
          <AmountInput value={allowance} onChange={change(setAllowance)} className={INPUT_CLASS} />
        </label>
        <label className="space-y-1.5">
          <span className="block font-medium text-zinc-700">
            Deduct from loan{" "}
            <span className="font-normal text-zinc-500">(up to {formatRupees(loanOpen)})</span>
          </span>
          <AmountInput value={deduction} onChange={change(setDeduction)} className={INPUT_CLASS} />
        </label>
        <p className="pb-2 text-zinc-500">
          Salary to pay{" "}
          <strong className="text-sm tabular-nums text-zinc-900">
            {formatRupees(
              pay.left + (nextAllowance - entered.allowance) - (nextDeduction - entered.loanDeduction)
            )}
          </strong>
        </p>
        <button type="submit" disabled={saving || !changed} className={`${PRIMARY_BUTTON_CLASS} ml-auto`}>
          {saving ? <Spinner size={14} /> : null}
          Save
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-[12px] text-red-500">
          {error}
        </p>
      ) : changed ? (
        <p className="mt-2 text-[12px] text-amber-700">Not saved yet. Save before you download the report.</p>
      ) : null}
    </form>
  );
}
