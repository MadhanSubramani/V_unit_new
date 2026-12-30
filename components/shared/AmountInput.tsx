"use client";

/** Rupee amount, kept as typed. */
export default function AmountInput({
  value,
  label,
  placeholder = "0",
  className,
  onChange,
}: {
  value: string;
  label?: string;
  placeholder?: string;
  className: string;
  onChange: (value: string) => void;
}) {
  return (
    <span className="relative block">
      <span aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400">
        ₹
      </span>
      <input
        value={value}
        inputMode="decimal"
        aria-label={label}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value.replace(/[^\d.]/g, ""))}
        className={`${className} !pl-7 tabular-nums`}
      />
    </span>
  );
}
