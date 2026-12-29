import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

const TONES = {
  blue: "bg-[#e3ecfd] text-[#1d4ed8]",
  teal: "bg-[#d5f5ef] text-[#0f766e]",
  green: "bg-[#dcf5e4] text-[#15803d]",
  amber: "bg-[#fdefcf] text-[#b45309]",
  grey: "bg-zinc-100 text-zinc-600",
} as const;

/** One coloured block of the job details (Shipment, Route, Payment …). */
export function DetailSection({
  icon: Icon,
  title,
  tone,
  action,
  children,
}: {
  icon: LucideIcon;
  title: string;
  tone: keyof typeof TONES;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5">
      <div className="mb-4 flex items-center gap-3">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${TONES[tone]}`}>
          <Icon size={19} />
        </span>
        <h3 className="flex-1 text-base font-bold text-zinc-900">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Info({
  label,
  value,
  full = false,
}: {
  label: string;
  value?: ReactNode;
  full?: boolean;
}) {
  return (
    <div className={`min-w-0 ${full ? "col-span-full" : ""}`}>
      <div className="text-[12px] text-zinc-500">{label}</div>
      <div className="mt-0.5 break-words text-sm font-semibold text-zinc-900">{value || "—"}</div>
    </div>
  );
}

/** Large amount in the Payment section. */
export function MoneyTile({
  label,
  value,
  note,
  tone = "plain",
}: {
  label: string;
  value: string;
  note?: string;
  tone?: "plain" | "profit" | "loss";
}) {
  const colours = {
    plain: "border-zinc-200 bg-zinc-50 text-zinc-900",
    profit: "border-transparent bg-[#dcf5e4] text-[#166534]",
    loss: "border-transparent bg-[#fde8e6] text-[#b42318]",
  }[tone];
  return (
    <div className={`min-w-0 rounded-xl border px-4 py-3 ${colours}`}>
      <div className="text-[12px] font-medium opacity-80">{label}</div>
      <div className="mt-0.5 truncate text-xl font-bold tabular-nums" title={value}>
        {value}
      </div>
      {note ? <div className="text-[12px] opacity-80">{note}</div> : null}
    </div>
  );
}
