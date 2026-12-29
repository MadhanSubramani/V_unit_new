"use client";

import { usePageSize } from "@/components/shared/usePageSize";

/** Rows per page, shared by every Import table. */
export function useImportPageSize() {
  return usePageSize("import.pageSize.v1");
}
