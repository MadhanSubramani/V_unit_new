"use client";

import { useState } from "react";
import ImportAuditLine from "@/components/import/ImportAuditLine";
import type { FreightForward } from "@/types/freightForward";

const INPUT_CLASS =
  "mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-primary";

type Props = {
  item: FreightForward;
  /** Which EZ ref of the job: the Z type or the T type one. */
  type: "z" | "t";
  busy: boolean;
  canAct: boolean;
  onSave: (number: string, date: string) => void;
};

/**
 * EZ No and date at the top of the Z type and T type BE panels. Not tied to any
 * step, so it stays editable before the first step and after completion.
 */
export default function EzRefSection(props: Props) {
  const { item, type } = props;
  const number = (type === "z" ? item.ezRefNumber : item.tEzRefNumber) ?? "";
  const date = (type === "z" ? item.ezDate : item.tEzDate) ?? "";
  // The key drops the draft only when the saved value changes, so other updates
  // to the job (an attachment upload) do not wipe what the user has typed.
  return (
    <EzRefForm
      key={`${item.id}|${number}|${date}`}
      {...props}
      savedNumber={number}
      savedDate={date}
    />
  );
}

function EzRefForm({
  item,
  type,
  busy,
  canAct,
  onSave,
  savedNumber,
  savedDate,
}: Props & { savedNumber: string; savedDate: string }) {
  const [number, setNumber] = useState(savedNumber);
  const [date, setDate] = useState(savedDate);
  const label = type === "z" ? "Z EZ" : "T EZ";
  const unchanged = number.trim() === savedNumber.trim() && date === savedDate;

  return (
    <section
      className="rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-zinc-300"
      onClick={(event) => event.stopPropagation()}
    >
      <h3 className="text-sm font-semibold text-zinc-900">{label} No & Date</h3>
      <div className="mt-3 flex items-end gap-2">
        <label className="block min-w-0 flex-1 text-xs">
          <span className="font-medium text-zinc-700">{label} No</span>
          <input
            value={number}
            disabled={busy || !canAct}
            onChange={(event) => setNumber(event.target.value)}
            placeholder={`${label} number`}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block min-w-0 flex-1 text-xs">
          <span className="font-medium text-zinc-700">{label} Date</span>
          <input
            type="date"
            value={date}
            disabled={busy || !canAct}
            onChange={(event) => setDate(event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        {canAct && (
          <button
            type="button"
            disabled={busy || !number.trim() || !date || unchanged}
            onClick={() => onSave(number, date)}
            className="mb-0.5 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
          >
            Save
          </button>
        )}
      </div>
      <ImportAuditLine
        audit={type === "z" ? item.importZEzRefAudit : item.importEzRefAudit}
      />
    </section>
  );
}
