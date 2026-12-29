"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, Columns3 } from "lucide-react";

export const TOOLBAR_BUTTON_CLASS =
  "inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-zinc-300 bg-white px-3.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-40";

export const TOOLBAR_FIELD_CLASS =
  "h-10 rounded-[10px] border border-zinc-300 bg-white px-3 text-xs text-zinc-800 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary-light";

/** "Columns" button with a tick list of the columns to show in a table. */
export default function ColumnsMenu({
  columns,
  hidden,
  onToggle,
  onReset,
  hint,
  resetLabel = "Show all columns",
}: {
  columns: { key: string; label: string }[];
  hidden: string[];
  onToggle: (key: string) => void;
  onReset: () => void;
  hint: string;
  resetLabel?: string;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button" className={TOOLBAR_BUTTON_CLASS}>
          <Columns3 size={15} />
          Columns
          {hidden.length ? (
            <span className="rounded-full bg-primary-light px-1.5 text-[11px] text-primary">
              {hidden.length} hidden
            </span>
          ) : null}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          className="z-[80] flex max-h-[min(70vh,480px)] w-64 animate-pop-in flex-col rounded-xl border border-zinc-200 bg-white shadow-xl"
        >
          <p className="border-b border-zinc-100 px-3 py-2 text-[12px] text-zinc-500">{hint}</p>
          <div className="min-h-0 flex-1 overflow-y-auto p-1">
            {columns.map(({ key, label }) => {
              const shown = !hidden.includes(key);
              return (
                <DropdownMenu.CheckboxItem
                  key={key}
                  checked={shown}
                  onCheckedChange={() => onToggle(key)}
                  onSelect={(event) => event.preventDefault()}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-zinc-800 outline-none data-[highlighted]:bg-zinc-100"
                >
                  <span
                    aria-hidden
                    className={`flex h-4 w-4 items-center justify-center rounded border ${
                      shown ? "border-primary bg-primary text-white" : "border-zinc-300 bg-white"
                    }`}
                  >
                    {shown ? <Check size={12} strokeWidth={3} /> : null}
                  </span>
                  {label}
                </DropdownMenu.CheckboxItem>
              );
            })}
          </div>
          <DropdownMenu.Item
            onSelect={onReset}
            className="cursor-pointer border-t border-zinc-100 px-3 py-2.5 text-xs font-semibold text-primary outline-none data-[highlighted]:bg-primary-light"
          >
            {resetLabel}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
