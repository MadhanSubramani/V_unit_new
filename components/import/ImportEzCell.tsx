"use client";

import { FreightForward } from "@/types/freightForward";

/** Z or T EZ No. */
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
  return (
    <td className="px-3 py-2.5">
      <span className="block truncate font-medium text-zinc-800" style={{ maxWidth: width }}>
        {number || "—"}
      </span>
    </td>
  );
}
