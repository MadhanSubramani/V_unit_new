"use client";

import { FreightForward } from "@/types/freightForward";
import { formatEzDate } from "@/lib/import/hbl";

/** Z or T EZ No with its date below. Without a number there is no date to show. */
export function ImportEzCell({
  item,
  type,
  width = 105,
}: {
  item: FreightForward;
  type: "z" | "t";
  width?: number;
}) {
  const number = (type === "z" ? item.ezRefNumber : item.tEzRefNumber)?.trim();
  const date = type === "z" ? formatEzDate(item) : item.tEzDate;
  return (
    <td className="px-3 py-2.5">
      <span className="block truncate font-medium text-zinc-800" style={{ maxWidth: width }}>
        {number || "—"}
      </span>
      {number ? (
        <span className="mt-0.5 block truncate text-[11px] text-zinc-500">{date || "—"}</span>
      ) : null}
    </td>
  );
}
