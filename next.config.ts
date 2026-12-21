import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

/**
 * Every production build gets a unique id, baked into the bundle and written
 * to /version.json. Open tabs poll that file and offer a reload when a newer
 * build has been deployed (components/AppUpdateBanner.tsx).
 */
export default function config(phase: string): NextConfig {
  let buildId = "dev";
  if (phase === PHASE_PRODUCTION_BUILD) {
    // Set once in the main build process; build workers inherit the same value.
    process.env.APP_BUILD_ID ??= Date.now().toString(36);
    buildId = process.env.APP_BUILD_ID;
    writeFileSync(
      join(process.cwd(), "public", "version.json"),
      JSON.stringify({ buildId }) + "\n"
    );
  }

  return {
    output: "export",
    env: { APP_BUILD_ID: buildId },
  };
}
