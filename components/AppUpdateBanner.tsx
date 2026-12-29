"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

const CURRENT_BUILD = process.env.APP_BUILD_ID ?? "dev";
const CHECK_EVERY_MS = 5 * 60_000;

/**
 * Shows "New version available" when a newer build has been deployed while
 * this tab was open. It never reloads by itself, so unsaved form input is safe.
 */
export default function AppUpdateBanner() {
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (CURRENT_BUILD === "dev") return;
    let stopped = false;

    const check = async () => {
      if (stopped || document.visibilityState === "hidden") return;
      try {
        const response = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
        if (!response.ok) return;
        const { buildId } = (await response.json()) as { buildId?: string };
        if (!stopped && buildId && buildId !== CURRENT_BUILD) setUpdateReady(true);
      } catch {
        // Offline or blocked: try again on the next tick.
      }
    };

    const timer = setInterval(check, CHECK_EVERY_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (!updateReady) return null;
  return (
    <div className="flex shrink-0 items-center justify-center gap-3 bg-primary px-4 py-1.5 text-[12px] font-medium text-white">
      A new version of the app is available.
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[12px] font-semibold text-primary hover:bg-primary-light"
      >
        <RefreshCw size={11} />
        Reload
      </button>
      <span className="text-blue-100">Save any open form first.</span>
    </div>
  );
}
