import type { ReactNode } from "react";

export type StatusTone = "info" | "pending" | "done" | "bad" | "off";

/** Class names are literal strings so Tailwind can see them. */
const TONES: Record<StatusTone, { chip: string; dot: string }> = {
  info: { chip: "bg-[#e3ecfd] text-[#1e40af]", dot: "bg-[#2563eb]" },
  pending: { chip: "bg-[#fdefcf] text-[#92400e]", dot: "bg-[#f59e0b]" },
  done: { chip: "bg-[#dcf5e4] text-[#166534]", dot: "bg-[#15803d]" },
  bad: { chip: "bg-[#fde8e6] text-[#b42318]", dot: "bg-[#dc2626]" },
  off: { chip: "bg-zinc-100 text-zinc-500", dot: "bg-zinc-400" },
};

/** Colour by meaning: amber = waiting, green = finished, blue = under way. */
export function statusTone(label: string): StatusTone {
  const text = label.toLowerCase();
  if (/(overdue|error|failed)/.test(text)) return "bad";
  if (/(pending|incomplete|unfiled|waiting|\bnot\b|waybill no|payable|receivable)/.test(text)) {
    return "pending";
  }
  if (/(complete|dispatched|received|reached|\bfiled\b|\bdone\b)/.test(text)) return "done";
  return "info";
}

export default function StatusChip({
  label,
  tone,
  icon,
  maxWidth,
}: {
  label: string;
  /** Defaults to the tone that matches the label's wording. */
  tone?: StatusTone;
  /** Replaces the dot (e.g. a spinner). */
  icon?: ReactNode;
  maxWidth?: number;
}) {
  const { chip, dot } = TONES[tone ?? statusTone(label)];
  return (
    <span
      title={label}
      style={maxWidth ? { maxWidth } : undefined}
      className={`inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold ${chip}`}
    >
      {icon ?? <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />}
      <span className="truncate">{label}</span>
    </span>
  );
}
