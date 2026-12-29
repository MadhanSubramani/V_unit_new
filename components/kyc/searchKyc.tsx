"use client";

import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface Props {
  value: string;
  onSearch: (value: string) => void;
}

export default function KycSearch({
  value,
  onSearch,
}: Props) {
  const [search, setSearch] = useState(value);
  const onSearchRef = useRef(onSearch);

  useEffect(() => {
    onSearchRef.current = onSearch;
  }, [onSearch]);

  useEffect(() => {
    const timer = setTimeout(() => {
      onSearchRef.current(search.trim());
    }, 400);

    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setSearch(value);
  }, [value]);

  return (
    <div className="relative w-full max-w-md">
      <Search
        size={16}
        className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
      />

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search Company, GSTIN or Phone..."
        className="h-10 w-full rounded-[10px] border border-zinc-300 bg-white pl-10 pr-10 text-xs outline-none transition-all placeholder:text-zinc-400 focus:border-primary focus:ring-2 focus:ring-primary-light"
      />

      {search && (
        <button
          onClick={() => setSearch("")}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}
