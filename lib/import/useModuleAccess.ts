"use client";

import { useSyncExternalStore } from "react";
import type { AppModuleKey } from "@/types/importRoles";
import { canEditAppModule, parseImportSessionUser } from "./permissions";

const noSubscribe = () => () => undefined;

/**
 * False when the admin gave the signed-in user View-only access to `module`.
 * Reads the session profile (kept current by AppShell); false during prerender.
 */
export function useCanEditAppModule(module: AppModuleKey) {
  return useSyncExternalStore(
    noSubscribe,
    () => canEditAppModule(parseImportSessionUser(), module),
    () => false
  );
}
