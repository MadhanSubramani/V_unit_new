import { Check, LockKeyhole } from "lucide-react";

/** Number square of a workflow step: green tick = done, blue = open, grey = locked. */
export default function StepBadge({
  step,
  done = false,
  locked = false,
}: {
  step: number | string;
  done?: boolean;
  locked?: boolean;
}) {
  return (
    <span
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
        done
          ? "bg-done text-white"
          : locked
            ? "bg-zinc-200 text-zinc-500"
            : "bg-primary text-white"
      }`}
    >
      {done ? <Check size={16} strokeWidth={3} /> : locked ? <LockKeyhole size={14} /> : step}
    </span>
  );
}
