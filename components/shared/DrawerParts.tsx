import type { ReactNode } from "react";
import { X, type LucideIcon } from "lucide-react";
import StepBadge from "@/components/shared/StepBadge";

export const PRIMARY_BUTTON_CLASS =
  "inline-flex items-center justify-center gap-2 rounded-[10px] bg-primary px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-primary-hover disabled:opacity-50";

export const SECONDARY_BUTTON_CLASS =
  "inline-flex items-center justify-center gap-2 rounded-[10px] border border-zinc-300 bg-white px-5 py-2.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50";

/** Navy title bar of a side panel. */
export function DrawerHeader({
  icon: Icon,
  eyebrow,
  title,
  subtitle,
  badge,
  onClose,
}: {
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  onClose: () => void;
}) {
  return (
    <header className="sticky top-0 z-10 flex shrink-0 items-center gap-3 bg-navy px-4 py-3.5 text-white sm:px-5">
      <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 sm:flex">
        <Icon size={21} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium text-[#9fb3ca]">{eyebrow}</p>
        <h2 className="mt-0.5 flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="text-lg font-bold">{title}</span>
          {subtitle ? (
            <span className="truncate text-xs font-normal text-[#c3d1e2]">{subtitle}</span>
          ) : null}
        </h2>
      </div>
      {badge}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="shrink-0 rounded-lg border border-navy-line p-1.5 text-white hover:bg-white/10"
      >
        <X size={17} />
      </button>
    </header>
  );
}

export function DrawerFooter({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 flex shrink-0 justify-end gap-3 border-t border-zinc-200 bg-white px-4 py-3 sm:px-5">
      {children}
    </div>
  );
}

/** White card with a numbered title, for one part of a form. */
export function FormSection({
  step,
  title,
  description,
  children,
  action,
}: {
  step: number;
  title: string;
  description?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <StepBadge step={step} />
          <div>
            <h3 className="text-sm font-bold text-zinc-900">{title}</h3>
            {description ? (
              <p className="mt-0.5 text-[12px] text-zinc-500">{description}</p>
            ) : null}
          </div>
        </div>
        {action}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}
