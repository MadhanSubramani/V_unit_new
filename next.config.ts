import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

/**
 * Files the BL reader (lib/import/blReader) loads in the browser. They are
 * copied from node_modules so they always match the installed versions.
 */
function copyBlReaderFiles() {
  const modules = join(process.cwd(), "node_modules");
  const target = join(process.cwd(), "public", "bl-reader");
  const pdf = join(modules, "pdfjs-dist");
  const core = join(modules, "tesseract.js-core");
  mkdirSync(target, { recursive: true });
  cpSync(join(pdf, "legacy/build/pdf.worker.min.mjs"), join(target, "pdf.worker.min.mjs"));
  for (const folder of ["cmaps", "standard_fonts", "wasm"]) {
    cpSync(join(pdf, folder), join(target, folder), { recursive: true });
  }
  cpSync(join(modules, "tesseract.js/dist/worker.min.js"), join(target, "ocr-worker.min.js"));
  for (const build of ["", "-simd", "-relaxedsimd"]) {
    const name = `tesseract-core${build}-lstm.wasm.js`;
    cpSync(join(core, name), join(target, name));
  }
  cpSync(
    join(modules, "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"),
    join(target, "eng.traineddata.gz")
  );
}

/**
 * Every production build gets a unique id, baked into the bundle and written
 * to /version.json. Open tabs poll that file and offer a reload when a newer
 * build has been deployed (components/AppUpdateBanner.tsx).
 */
export default function config(phase: string): NextConfig {
  copyBlReaderFiles();
  let buildId = "dev";
  if (phase === PHASE_PRODUCTION_BUILD) {
    // Set once in the main build process; build workers inherit the same value.
    process.env.APP_BUILD_ID ??= Date.now().toString(36);
    buildId = process.env.APP_BUILD_ID;
    // devData lets the hosting predeploy check refuse a dev build for the live site.
    const devData = process.env.NEXT_PUBLIC_USE_DEV_DB === "true";
    writeFileSync(
      join(process.cwd(), "public", "version.json"),
      JSON.stringify({ buildId, devData }) + "\n"
    );
  }

  return {
    output: "export",
    env: { APP_BUILD_ID: buildId },
  };
}
