/**
 * Shared look for the tappable count cards at the top of list pages:
 * a mild white → grey gradient (black/grey shades only, no colours).
 * The small dot before the label uses a darker shade for "done" cards and a
 * mid shade for "pending" cards so they are still easy to tell apart.
 * Class names are literal strings so Tailwind can see them.
 */

function dotShade(label: string) {
  const text = label.toLowerCase();
  if (/(pending|unfiled|overdue|not )/.test(text)) return "bg-zinc-500";
  if (/(complete|dispatched|received|done|filed)/.test(text)) return "bg-zinc-900";
  return "bg-zinc-300";
}

export function countCardClass(selected: boolean) {
  return `rounded-xl border bg-linear-to-br px-4 py-3 text-left transition-all duration-200 ease-out ${
    selected
      ? "border-zinc-400 from-white via-zinc-50 to-zinc-200 shadow-md ring-1 ring-zinc-300"
      : "border-zinc-200 from-white to-zinc-100 hover:-translate-y-px hover:border-zinc-300 hover:shadow-sm"
  }`;
}

export function countCardDotClass(label: string) {
  return `inline-block h-1.5 w-1.5 shrink-0 rounded-full ${dotShade(label)}`;
}
