"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

const stepClass =
  "inline-flex items-center gap-1 rounded-[10px] border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-40 disabled:hover:bg-white";

/** Rows per page, "1–10 of 42", Prev / Next. `page` starts at 0. */
export default function TablePager({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const from = total ? page * pageSize + 1 : 0;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-600">
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2">
          Rows per page
          <select
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
            className="rounded-[10px] border border-zinc-300 bg-white px-2 py-1.5 text-xs font-medium text-zinc-800 outline-none focus:border-primary"
          >
            {PAGE_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
        <span className="tabular-nums">
          {from}–{to} of {total}
        </span>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={page === 0}
          onClick={() => onPageChange(Math.max(0, page - 1))}
          className={stepClass}
        >
          <ChevronLeft size={14} />
          Prev
        </button>
        <span className="tabular-nums">
          Page {page + 1} of {totalPages}
        </span>
        <button
          type="button"
          disabled={page + 1 >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages - 1, page + 1))}
          className={stepClass}
        >
          Next
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
