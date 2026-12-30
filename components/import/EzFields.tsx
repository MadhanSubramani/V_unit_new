"use client";

import type { FreightForwardFormData } from "@/types/freightForward";

type EzForm = Pick<
  Partial<FreightForwardFormData>,
  "ezRefNumber" | "tEzRefNumber"
>;

const FIELDS: { key: keyof EzForm; label: string }[] = [
  { key: "ezRefNumber", label: "Z EZ No" },
  { key: "tEzRefNumber", label: "T EZ No" },
];

/** EZ No of the Z type and the T type BE, in the Import job edit form. New jobs get them in the Z / T type panels. */
export default function EzFields({
  form,
  onChange,
  fieldClass,
}: {
  form: EzForm;
  onChange: (patch: EzForm) => void;
  fieldClass: (key: string) => string;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {FIELDS.map(({ key, label }) => (
        <label key={key} className="block space-y-1.5 text-xs">
          <span className="font-medium text-zinc-700">{label}</span>
          <input
            value={form[key] ?? ""}
            onChange={(event) => onChange({ [key]: event.target.value })}
            className={fieldClass(key)}
          />
        </label>
      ))}
    </div>
  );
}
