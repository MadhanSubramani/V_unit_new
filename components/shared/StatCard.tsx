import { createElement, type ReactNode } from "react";
import {
  CircleAlert,
  CircleCheckBig,
  Clock,
  FileText,
  Layers,
  Ship,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { CountSkeleton } from "@/components/shared/Loader";
import { statusTone, type StatusTone } from "@/components/shared/StatusChip";

const ICON_TONES: Record<StatusTone, string> = {
  info: "bg-[#e3ecfd] text-[#1d4ed8]",
  pending: "bg-[#fdefcf] text-[#b45309]",
  done: "bg-[#dcf5e4] text-[#15803d]",
  bad: "bg-[#fde8e6] text-[#b42318]",
  off: "bg-zinc-100 text-zinc-500",
};

function cardIcon(label: string, tone: StatusTone): LucideIcon {
  if (tone === "bad") return CircleAlert;
  if (tone === "done") return CircleCheckBig;
  if (tone === "pending") return Clock;
  const text = label.toLowerCase();
  if (/(vehicle|truck|transport|port|scan)/.test(text)) return Truck;
  if (/(igm|boe|be\b|bill|duty|manifest)/.test(text)) return FileText;
  if (/(movement|vessel|days)/.test(text)) return Ship;
  return Layers;
}

/** Tappable count at the top of a list; tapping filters the list below. */
export default function StatCard({
  label,
  value,
  loading = false,
  selected = false,
  onClick,
  tone,
  icon,
}: {
  label: string;
  value: ReactNode;
  loading?: boolean;
  selected?: boolean;
  onClick?: () => void;
  tone?: StatusTone;
  icon?: LucideIcon;
}) {
  const cardTone = tone ?? statusTone(label);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`relative flex min-w-0 items-center gap-3 overflow-hidden rounded-xl border px-4 py-3 text-left transition-all duration-200 ease-out ${
        selected
          ? "border-primary bg-primary-light ring-1 ring-primary"
          : "border-zinc-200 bg-white hover:-translate-y-px hover:border-[#9db8f5] hover:shadow-sm"
      }`}
    >
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${ICON_TONES[cardTone]}`}
      >
        {createElement(icon ?? cardIcon(label, cardTone), { size: 19 })}
      </span>
      <span className="min-w-0">
        <span className="block text-2xl font-bold leading-tight tabular-nums text-zinc-900">
          {loading ? <CountSkeleton /> : value}
        </span>
        <span className="block text-[12px] font-medium leading-snug text-zinc-500">{label}</span>
      </span>
    </button>
  );
}
