"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FreightForward } from "@/types/freightForward";

import { resolveImportLocationCode } from "@/lib/import/location";
import { getContainersFromRecord } from "@/lib/freightForward/containers";
import { Cfs } from "@/types/cfs";
import { Sez } from "@/types/sez";

/** @deprecated Use ImportLocationCell or resolveImportLocationCode */
export function importLocationLabel(
  item: FreightForward,
  cfsList: Cfs[] = [],
  sezList: Sez[] = []
) {
  return resolveImportLocationCode(item, cfsList, sezList);
}

export function ImportTableCell({
  value,
  width = 150,
  className = "",
  display,
  tooltipLines,
  selectableTooltip = false,
}: {
  value: unknown;
  width?: number;
  className?: string;
  /** Custom cell content (defaults to the value text). */
  display?: React.ReactNode;
  /** When set, hovering always shows these lines (not only when truncated). */
  tooltipLines?: string[];
  /** Keep tooltip open while the pointer moves over its selectable text. */
  selectableTooltip?: boolean;
}) {
  const text = String(value || "—");
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [tooltip, setTooltip] = useState<{ left: number; top: number } | null>(
    null
  );
  const hideTooltipTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHideTooltipTimeout = () => {
    if (hideTooltipTimeout.current) clearTimeout(hideTooltipTimeout.current);
    hideTooltipTimeout.current = null;
  };
  const hideTooltip = () => {
    clearHideTooltipTimeout();
    if (!selectableTooltip) {
      setTooltip(null);
      return;
    }
    hideTooltipTimeout.current = setTimeout(() => setTooltip(null), 200);
  };

  useEffect(
    () => () => {
      clearHideTooltipTimeout();
    },
    []
  );

  const showTooltip = (cell: HTMLElement) => {
    const content = textRef.current;
    if (text === "—" || !content) return;
    if (!tooltipLines?.length && content.scrollWidth - content.clientWidth < 1) return;

    const rect = cell.getBoundingClientRect();
    const tooltipWidth = Math.min(320, window.innerWidth - 16);
    setTooltip({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - tooltipWidth - 8)),
      top: rect.bottom + 6,
    });
  };

  return (
    <td
      className={`px-3 py-2.5 ${className}`}
      onMouseEnter={(event) => {
        clearHideTooltipTimeout();
        showTooltip(event.currentTarget);
      }}
      onMouseLeave={hideTooltip}
    >
      <span
        ref={textRef}
        className="block truncate whitespace-nowrap"
        style={{ maxWidth: width }}
      >
        {display ?? text}
      </span>
      {tooltip &&
        createPortal(
          <span
            className={`fixed z-[9999] max-w-80 whitespace-normal break-words rounded-md bg-navy px-2.5 py-1.5 text-[12px] leading-4 text-white shadow-lg ${
              selectableTooltip
                ? "pointer-events-auto cursor-text select-text"
                : "pointer-events-none"
            }`}
            style={{ left: tooltip.left, top: tooltip.top }}
            onMouseEnter={selectableTooltip ? clearHideTooltipTimeout : undefined}
            onMouseLeave={selectableTooltip ? hideTooltip : undefined}
            // Selecting text here must not count as a click on the table row.
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            {tooltipLines?.length
              ? tooltipLines.map((line, index) => (
                  <span key={index} className="block">
                    {line}
                  </span>
                ))
              : text}
          </span>,
          document.body
        )}
    </td>
  );
}

/**
 * Container numbers for one job. Shows the first number plus a "+N" badge;
 * the remaining numbers stay in the cell as visually hidden text and the badge
 * is CSS-generated, so selecting and copying the row copies every container
 * number (comma separated) and never the "+N".
 */
export function ContainerNumbers({ item }: { item: FreightForward }) {
  const numbers = getContainerNumbers(item);
  if (!numbers.length) return <>—</>;
  const [first, ...rest] = numbers;
  return (
    <>
      {first}
      {rest.length ? (
        <>
          <span className="sr-only">{`, ${rest.join(", ")}`}</span>
          <span
            aria-hidden
            data-more={`+${rest.length}`}
            className="ml-1.5 inline-block rounded-full bg-zinc-100 px-1.5 py-px align-[1px] text-[11px] font-semibold leading-4 text-zinc-600 select-none after:content-[attr(data-more)]"
          />
        </>
      ) : null}
    </>
  );
}

function getContainerNumbers(item: FreightForward) {
  return getContainersFromRecord(item)
    .map((container) => container.containerNumber?.trim())
    .filter((number): number is string => !!number);
}

/** Containers table cell: hover lists every container with size/type. */
export function ImportContainersCell({
  item,
  width = 170,
  className,
  display,
}: {
  item: FreightForward;
  width?: number;
  className?: string;
  /** Custom cell content (defaults to the container numbers). */
  display?: React.ReactNode;
}) {
  const containers = getContainersFromRecord(item).filter((container) =>
    container.containerNumber?.trim()
  );
  const all = containers.map((container) => container.containerNumber.trim());
  const lines =
    containers.length > 1
      ? [
          `${containers.length} containers`,
          ...containers.map((container) =>
            [container.containerNumber.trim(), container.containerSize, container.containerType]
              .filter(Boolean)
              .join(" · ")
          ),
        ]
      : undefined;
  return (
    <ImportTableCell
      value={all.join(", ")}
      width={width}
      className={className}
      display={display ?? <ContainerNumbers item={item} />}
      tooltipLines={lines}
      selectableTooltip={!!lines}
    />
  );
}
