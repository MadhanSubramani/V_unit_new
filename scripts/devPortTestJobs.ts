/**
 * Test jobs for the port out lookup (functions/src/portOutTracking.ts), on dev_
 * data only: there is no option to run it on live.
 *
 * The first run creates one Import job per case, through the app's own functions,
 * with Z type BE marked completed and the route saved as on the Transport page.
 * Later runs create nothing and show what the lookup has saved on them.
 *
 * Usage (from project root, with .env.local present), after setting
 * SCRIPT_ADMIN_USERNAME / SCRIPT_ADMIN_PASSWORD in the shell:
 *   npx tsx scripts/devPortTestJobs.ts
 * Delete the jobs in the dev app when done (consignee "PORT TRACKING TEST").
 */

process.env.NEXT_PUBLIC_USE_DEV_DB = "true";

import "./loadEnvLocal";

import { getApps } from "firebase/app";
import {
  collection,
  doc,
  getDocsFromServer,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import type { FreightForward, FreightForwardFormData } from "../types/freightForward";
import { signInScriptAdmin } from "./scriptAuth";

const CONSIGNEE = "PORT TRACKING TEST";

type Case = { trucks: { container: string; route: string }[]; expected: string };
const CASES: Case[] = [
  {
    trucks: [{ container: "WHSU7373152", route: "CCTL TO SRICITY" }],
    expected: "Port out, 22-12-2026 16:51",
  },
  {
    trucks: [{ container: "CSGU7620529", route: "CITPL TO SRICITY" }],
    expected: "Port out, 23-12-2026 10:30",
  },
  {
    trucks: [{ container: "MRSU5130831", route: "KATTUPALLI TO SRICITY" }],
    expected: "Port out, 29-12-2026 09:07",
  },
  {
    trucks: [{ container: "MSMU5182985", route: "ENNORE TO SRICITY" }],
    expected: "no change while it is inside the port",
  },
  {
    trucks: [
      { container: "WHSU7373152", route: "CCTL TO SRICITY" },
      { container: "MSMU5182985", route: "ENNORE TO SRICITY" },
    ],
    expected: "port out for WHSU7373152 only; the job when both are out",
  },
  {
    trucks: [{ container: "OOCU8236441", route: "MUNDRA TO SRICITY" }],
    expected: "never looked up",
  },
];

const indianTime = (value: { toDate(): Date }) =>
  value.toDate().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

async function main() {
  // Imported only now, so that they see the dev setting above.
  const { IS_DEV_DB, col } = await import("../lib/firebaseEnv");
  const { db } = await import("../lib/firebase");
  const { createImportLinerJob, saveImportTransportDraft } = await import(
    "../lib/freightForward/freightForward"
  );
  const { getContainerTracking } = await import("../lib/import/portTracking");
  const name = col("freightForward");
  if (!IS_DEV_DB || name !== "dev_freightForward") throw new Error("This is not dev data. Stopped.");
  if (!(await signInScriptAdmin(getApps()[0]))) {
    throw new Error("Set SCRIPT_ADMIN_USERNAME and SCRIPT_ADMIN_PASSWORD first.");
  }
  const user = process.env.SCRIPT_ADMIN_USERNAME!.trim();

  const find = async () =>
    (
      await getDocsFromServer(query(collection(db, name), where("consignmentName", "==", CONSIGNEE)))
    ).docs.filter((row) => !row.get("isDeleted"));

  if (!(await find()).length) {
    for (const [index, { trucks }] of CASES.entries()) {
      const containers = trucks.map(({ container }) => ({ containerNumber: container }));
      const { id, jobNumber } = await createImportLinerJob(
        {
          consignmentName: CONSIGNEE,
          mbl: `PORTTEST${index + 1}`,
          hbl: "",
          containerNumber: containers[0].containerNumber,
          containers,
          shipmentMode: "sea",
          loadType: "fcl",
          eta: "2026-12-29",
          status: "in_process",
        } as FreightForwardFormData,
        user,
        { allowDuplicateMbl: true }
      );
      await updateDoc(doc(db, name, id), {
        importBoeInCompleted: true,
        updatedAt: serverTimestamp(),
      });
      await saveImportTransportDraft(
        id,
        trucks.map(({ container, route }) => ({ containerNumber: container, importRoute: route })),
        user
      );
      console.log(`Created ${jobNumber}`);
    }
  }

  const rows = (await find()).sort((a, b) =>
    String(a.get("mbl")).localeCompare(String(b.get("mbl")))
  );
  console.log(`\nTest jobs in ${name}:`);
  for (const row of rows) {
    const job = row.data() as FreightForward;
    const containers = getContainerTracking(job).map(
      (entry) =>
        `${entry.containerNumber}: ${entry.portDirection ?? "not set"}` +
        (entry.portOutAt ? `, out ${indianTime(entry.portOutAt)}` : "")
    );
    console.log(
      `\n${job.importJobNumber ?? job.jobNumber}  ${(job.importTruckDetails ?? [])
        .map((truck) => `${truck.containerNumber} (${truck.importRoute})`)
        .join(" + ")}\n` +
        `  expected: ${CASES[Number(String(job.mbl).slice(8)) - 1]?.expected ?? "?"}\n` +
        `  now:      ${containers.join(" | ")}; job: ${job.importPortDirection ?? "not set"}; ` +
        `${job.importPortTrackingSince ? "waiting for the lookup" : "not being looked up"}`
    );
  }
  process.exit(0);
}

main().catch((error) => {
  console.error("\nFailed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
