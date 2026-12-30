import {
  collection,
  doc,
  getDocsFromServer,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { col, IS_DEV_DB } from "@/lib/firebaseEnv";
import { invalidateFreightForwardListCache } from "@/lib/freightForward/freightForward";
import {
  applyFreightForwardCountsDelta,
  freightForwardCountsDelta,
} from "@/lib/freightForward/freightForwardCounts";
import { getImportBookingRows } from "@/lib/import/bookingWorkflow";
import { isImportWorklistJob } from "@/lib/import/linerWorkflow";
import type { FreightForward } from "@/types/freightForward";

/** Live jobs are only read here; everything is written through col(). */
const LIVE_COLLECTION = "freightForward";
const BATCH_SIZE = 200;

/** Dev copy of a job, with the live `updatedAt` it was copied at. */
type CopiedJob = FreightForward & { copiedLiveUpdate?: number };

const updateTime = (job: FreightForward) =>
  (job.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;

/**
 * Copies every real Import job from live to dev data, for trying Bookings out. A job
 * that did not change on live since the last copy is left as it is on dev, and
 * bookings made on dev are always kept. Attachments still point at the live files.
 */
export async function copyRealJobsToDev() {
  if (!IS_DEV_DB) throw new Error("Real jobs can only be copied to dev data.");
  const [liveJobs, devJobs] = await Promise.all([
    getDocsFromServer(collection(db, LIVE_COLLECTION)),
    getDocsFromServer(collection(db, col("freightForward"))),
  ]);
  const live = liveJobs.docs
    .map((row) => ({ id: row.id, ...row.data() }) as FreightForward)
    .filter(isImportWorklistJob);
  const onDev = new Map(devJobs.docs.map((row) => [row.id, row.data() as CopiedJob]));
  const changed = live
    .map((job) => ({ job, before: onDev.get(job.id!) ?? null }))
    .filter(({ job, before }) => !before || before.copiedLiveUpdate !== updateTime(job));

  const delta: Record<string, number> = {};
  for (let start = 0; start < changed.length; start += BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const { job, before } of changed.slice(start, start + BATCH_SIZE)) {
      const copy: Record<string, unknown> = { ...job, copiedLiveUpdate: updateTime(job) };
      delete copy.id;
      // Live already follows this container at the port; dev need not ask again.
      delete copy.importPortTrackingSince;
      delete copy.importBookings;
      if (before?.importBookings) copy.importBookings = before.importBookings;
      batch.set(doc(db, col("freightForward"), job.id!), {
        ...copy,
        updatedAt: serverTimestamp(),
      });
      for (const [key, change] of Object.entries(freightForwardCountsDelta(before, job))) {
        delta[key] = (delta[key] ?? 0) + change;
      }
    }
    await batch.commit();
  }
  if (changed.length) invalidateFreightForwardListCache();
  // The jobs are in; dashboard totals that are off by a few must not look like a failure.
  await applyFreightForwardCountsDelta(delta).catch((error) =>
    console.error("[copyRealJobs] Failed to update the dashboard counters:", error)
  );
  return { found: live.length, copied: changed.length, ready: getImportBookingRows(live).length };
}
