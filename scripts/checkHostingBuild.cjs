// Hosting predeploy guard: `node scripts/checkHostingBuild.cjs <dir> <live|dev>`.
// Refuses to deploy a dev-data build to the live site (or the reverse).
// CommonJS on purpose: the Firebase CLI may load predeploy scripts via require().
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const [dir, target] = process.argv.slice(2);
let info;
try {
  info = JSON.parse(readFileSync(join(dir, "version.json"), "utf8"));
} catch {
  console.error(`✖ ${dir}/version.json not found. Build first: ${target === "dev" ? "npm run build:dev" : "npm run build"}`);
  process.exit(1);
}
const wantDev = target === "dev";
if (info.devData !== wantDev) {
  console.error(
    `✖ ${dir} holds a ${info.devData ? "DEV-data" : "LIVE-data"} build; refusing to deploy it to the ${target} site.\n` +
      `  Rebuild with ${wantDev ? "npm run build:dev" : "npm run build"}.`
  );
  process.exit(1);
}
console.log(`✔ ${dir} is a ${wantDev ? "dev" : "live"} build (${info.buildId}) — OK for the ${target} site.`);
