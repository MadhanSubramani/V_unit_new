"use client";

/** Small segmented control, e.g. "Short view | All columns". */
export default function ViewSwitch<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex shrink-0 rounded-[10px] bg-[#dfe7f1] p-1"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            value === option.value
              ? "bg-white text-primary shadow-sm"
              : "text-zinc-600 hover:text-zinc-900"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
