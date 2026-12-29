"use client";

import { Paperclip } from "lucide-react";
import { Spinner } from "@/components/shared/Loader";

export default function FileInputWithClip({
  onChange,
  disabled: disabledProp,
  uploading = false,
  multiple = false,
}: {
  onChange: (file: File | null) => void;
  disabled?: boolean;
  /** Shows a spinner and blocks picking another file. */
  uploading?: boolean;
  multiple?: boolean;
}) {
  const disabled = disabledProp || uploading;
  return (
    <label
      className={`inline-flex items-center gap-1.5 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-2.5 py-1.5 text-[12px] font-medium text-zinc-700 transition focus-within:border-primary focus-within:ring-2 focus-within:ring-primary-light ${
        disabled
          ? "cursor-not-allowed opacity-50"
          : "cursor-pointer hover:border-zinc-500 hover:bg-white"
      }`}
    >
      {uploading ? (
        <Spinner size={13} className="text-zinc-500" />
      ) : (
        <Paperclip size={13} className="shrink-0 text-zinc-500" />
      )}
      {uploading ? "Uploading…" : multiple ? "Attach files" : "Attach file"}
      <input
        type="file"
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => {
          const files = e.target.files;
          if (!files?.length) {
            onChange(null);
            return;
          }
          // Call once per selected file so multi-upload appends each file.
          Array.from(files).forEach((file) => onChange(file));
          e.target.value = "";
        }}
        className="sr-only"
      />
    </label>
  );
}
