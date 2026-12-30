"use client";

import type { ReactNode } from "react";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { Spinner } from "@/components/shared/Loader";

export const MASTER_INPUT_CLASS =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary-light disabled:bg-zinc-50 disabled:text-zinc-400";

/** Last cell of a master table: edit and delete, or save and cancel while the row is edited. */
export default function MasterRowActions({
  canEdit,
  editing,
  saving,
  onEdit,
  onSave,
  onCancel,
  onDelete,
  children,
}: {
  canEdit: boolean;
  editing: boolean;
  saving: boolean;
  onEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: () => void;
  /** Further buttons, shown in front of edit and delete. */
  children?: ReactNode;
}) {
  return (
    <td className="px-4 py-2.5">
      <div className="flex items-center justify-center gap-1">
        {editing ? (
          <>
            <button
              type="button"
              title="Save"
              disabled={saving}
              onClick={onSave}
              className="rounded-lg p-1.5 text-green-600 hover:bg-green-50 disabled:opacity-60"
            >
              {saving ? <Spinner size={14} /> : <Check size={14} />}
            </button>
            <button
              type="button"
              title="Cancel"
              onClick={onCancel}
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100"
            >
              <X size={14} />
            </button>
          </>
        ) : (
          <>
            {children}
            {canEdit ? (
              <>
                <button
                  type="button"
                  title="Edit"
                  onClick={onEdit}
                  className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  title="Delete"
                  onClick={onDelete}
                  className="rounded-lg p-1.5 text-red-500 hover:bg-red-50"
                >
                  <Trash2 size={14} />
                </button>
              </>
            ) : children ? null : (
              <span className="text-[11px] text-zinc-400">View only</span>
            )}
          </>
        )}
      </div>
    </td>
  );
}
