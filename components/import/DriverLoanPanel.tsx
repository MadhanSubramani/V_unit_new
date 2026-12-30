"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { MASTER_INPUT_CLASS } from "@/components/import/MasterRowActions";
import AmountInput from "@/components/shared/AmountInput";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { Spinner } from "@/components/shared/Loader";
import { getDriverLoan } from "@/lib/drivers/driverLoan";
import { addDriverLoan, removeDriverLoan } from "@/lib/drivers/drivers";
import { formatMonth } from "@/lib/import/bookingReports";
import { formatRupees, isAmount } from "@/lib/import/bookingWorkflow";
import { formatDay, localDay } from "@/lib/import/etaGroups";
import type { Driver, DriverLoan } from "@/types/driver";

/** Loans of one driver and what each salary month took back. */
export default function DriverLoanPanel({
  driver,
  canEdit,
  username,
  onChanged,
}: {
  driver: Driver;
  canEdit: boolean;
  username: string;
  onChanged: () => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => localDay());
  const [note, setNote] = useState("");
  const [removing, setRemoving] = useState<DriverLoan | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { given, deducted, left } = getDriverLoan(driver);
  const entries = [
    ...(driver.loans ?? []).map((loan) => ({
      key: loan.id,
      sort: loan.date,
      label: formatDay(loan.date),
      text: loan.note || "Loan given",
      by: loan.addedBy,
      amount: formatRupees(loan.amount),
      loan,
    })),
    ...Object.entries(driver.monthPay ?? {})
      .filter(([, month]) => month.loanDeduction)
      .map(([month, pay]) => ({
        key: month,
        sort: `${month}-99`,
        label: formatMonth(month),
        text: "Deducted from salary",
        by: pay.updatedBy,
        amount: `− ${formatRupees(pay.loanDeduction)}`,
        loan: null,
      })),
  ].sort((a, b) => a.sort.localeCompare(b.sort));

  const add = async () => {
    if (!isAmount(amount) || !Number(amount)) return setError("Enter a valid loan amount.");
    if (!date) return setError("Enter the date of the loan.");
    setError("");
    setSaving(true);
    try {
      await addDriverLoan(driver.id!, {
        amount: Number(amount),
        date,
        note: note.trim(),
        addedBy: username,
      });
      setAmount("");
      setNote("");
      await onChanged();
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : "Unable to save the loan.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg bg-white p-4">
      <div className="flex flex-wrap gap-x-8 gap-y-1">
        <span>
          Loan given <strong className="tabular-nums text-zinc-900">{formatRupees(given)}</strong>
        </span>
        <span>
          Deducted <strong className="tabular-nums text-zinc-900">{formatRupees(deducted)}</strong>
        </span>
        <span>
          Loan left <strong className="tabular-nums text-zinc-900">{formatRupees(left)}</strong>
        </span>
      </div>

      {entries.length ? (
        <ul className="divide-y divide-zinc-100 border-y border-zinc-100">
          {entries.map((entry) => (
            <li key={entry.key} className="flex items-center gap-4 py-2">
              <span className="w-24 shrink-0">{entry.label}</span>
              <span className="min-w-0 flex-1">
                {entry.text} <span className="text-zinc-500">· {entry.by}</span>
              </span>
              <span className="font-semibold tabular-nums text-zinc-900">{entry.amount}</span>
              <span className="w-7">
                {entry.loan && canEdit ? (
                  <button
                    type="button"
                    title="Remove loan"
                    onClick={() => setRemoving(entry.loan)}
                    className="rounded-lg p-1.5 text-red-500 hover:bg-red-50"
                  >
                    <Trash2 size={14} />
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-zinc-500">No loan given yet.</p>
      )}

      {canEdit ? (
        <form
          className="grid gap-2 sm:grid-cols-[1fr_1fr_2fr_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <AmountInput
            value={amount}
            label="Loan amount"
            placeholder="Loan amount"
            onChange={setAmount}
            className={MASTER_INPUT_CLASS}
          />
          <input
            type="date"
            value={date}
            aria-label="Loan date"
            onChange={(event) => setDate(event.target.value)}
            className={MASTER_INPUT_CLASS}
          />
          <input
            value={note}
            placeholder="Note (optional)"
            aria-label="Loan note"
            onChange={(event) => setNote(event.target.value)}
            className={MASTER_INPUT_CLASS}
          />
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-medium text-white hover:bg-primary-hover disabled:opacity-50"
          >
            {saving ? <Spinner size={14} /> : <Plus size={14} />}
            Add loan
          </button>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="text-[12px] text-red-500">
          {error}
        </p>
      ) : null}

      <ConfirmDialog
        open={!!removing}
        title="Remove loan"
        message={`Remove the loan of ${formatRupees(removing?.amount ?? 0)} given to ${driver.name}? Use this only for a loan entered by mistake.`}
        confirmLabel="Remove"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          await removeDriverLoan(driver.id!, removing!.id);
          setRemoving(null);
          await onChanged();
        }}
      />
    </div>
  );
}
