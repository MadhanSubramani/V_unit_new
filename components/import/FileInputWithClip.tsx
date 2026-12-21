"use client";

import { Paperclip } from "lucide-react";

export default function FileInputWithClip({
  onChange,
  disabled,
  multiple = false,
}: {
  onChange: (file: File | null) => void;
  disabled?: boolean;
  multiple?: boolean;
}) {
  return (
    <label
      className={`inline-flex items-center gap-1.5 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 transition focus-within:border-zinc-500 focus-within:ring-2 focus-within:ring-zinc-200 ${
        disabled
          ? "cursor-not-allowed opacity-50"
          : "cursor-pointer hover:border-zinc-500 hover:bg-white"
      }`}
    >
      <Paperclip size={13} className="shrink-0 text-zinc-500" />
      {multiple ? "Attach files" : "Attach file"}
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
