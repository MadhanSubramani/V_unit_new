"use client";

import { useState } from "react";
import { httpsCallable } from "firebase/functions";
import { MailCheck, RefreshCw } from "lucide-react";
import { PRIMARY_BUTTON_CLASS } from "@/components/shared/DrawerParts";
import { BusyLabel } from "@/components/shared/Loader";
import { functions } from "@/lib/firebase";
import { AUTH_ENV } from "@/lib/firebaseEnv";

type UpdateResult = {
  newMails: number;
  /** Mails of the last month still to read. Until it is 0, no mails are tried yet. */
  unread: number;
  /** Job numbers that got new data. */
  jobs: string[];
  /** Jobs whose status was behind the mails they already had. */
  moved: string[];
  /** Mails that were not used, counted by reason. */
  reasons: Record<string, number>;
  /** Mails there was no time for; the function continues with them by itself. */
  left: number;
  failedMailboxes: string[];
};

/** A little longer than the function itself may run (270 seconds). */
const CALL_TIMEOUT = 280 * 1000;
/** Only the first update has a whole month to read, which may take several calls. */
const MAX_CALLS = 15;

const REASON_TEXT: Record<string, string> = {
  job_not_found: "No job has this EZ No or BE number",
  port_mismatch: "The EZ No is on a job of another port",
  multiple_jobs: "More than one job has this EZ No or BE number",
  no_empty_card: "The job has no empty BE entry left",
  no_card: "The job has no entry with this BE number",
  ztype_completed: "Z type BE is already completed",
  ttype_completed: "T type BE is already completed",
  newer_number_entered: "The job already has a newer BE",
  date_mismatch: "The BE date on the job is different",
  mail_not_found: "The mail is no longer in the mailbox",
  mailbox_unavailable: "The mailbox could not be opened",
  no_pdf: "The mail has no PDF",
  sender_not_verified: "The sender could not be verified as ICEGATE",
};

/** The function handles about 150 waiting mails every 5 minutes by itself. */
const minutesFor = (mails: number) => Math.ceil(mails / 150) * 5;

/** Firebase only says "internal" when the function was cut off or cannot be reached. */
function messageOf(error: unknown) {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if (code === "functions/internal" || code === "functions/deadline-exceeded") {
    return "The update was interrupted. Everything done so far is saved. Please press Update now again.";
  }
  return message || "Something went wrong. Please try again.";
}

const mailCount = (count: number) => `${count} ${count === 1 ? "mail" : "mails"}`;

/** Admin: fill Z type BE and T type BE from the waiting ICEGATE mails now. */
export default function IcegateUpdate() {
  const [running, setRunning] = useState(false);
  const [unread, setUnread] = useState(0);
  const [result, setResult] = useState<UpdateResult | null>(null);
  const [error, setError] = useState("");

  const update = async () => {
    if (running) return;
    setRunning(true);
    setError("");
    setResult(null);
    setUnread(0);
    try {
      const call = httpsCallable<unknown, UpdateResult>(functions, "adminIcegateUpdate", {
        timeout: CALL_TIMEOUT,
      });
      let newMails = 0;
      for (let calls = 1; ; calls += 1) {
        const { data } = await call({ env: AUTH_ENV });
        newMails += data.newMails;
        if (!data.unread) {
          setResult({ ...data, newMails });
          break;
        }
        if (calls === MAX_CALLS) {
          throw new Error(`${mailCount(data.unread)} still to read. Press Update now again to go on.`);
        }
        setUnread(data.unread);
      }
    } catch (callError) {
      setError(messageOf(callError));
    } finally {
      setRunning(false);
    }
  };

  const reasons = Object.entries(result?.reasons ?? {}).sort((a, b) => b[1] - a[1]);

  return (
    <section className="mt-6 rounded-xl border border-zinc-200 bg-white p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-light text-primary">
            <MailCheck size={17} />
          </span>
          <div>
            <h3 className="text-base font-bold text-zinc-900">ICEGATE mails</h3>
            <p className="mt-0.5 text-[12px] text-zinc-500">
              Z type BE and T type BE are filled in by themselves within about 5 minutes. Use this to
              check the mails of the last month against all jobs now, for example after entering Z or
              T EZ numbers.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={() => void update()}
          className={`${PRIMARY_BUTTON_CLASS} shrink-0`}
        >
          {running ? (
            <BusyLabel>Updating...</BusyLabel>
          ) : (
            <>
              <RefreshCw size={14} /> Update now
            </>
          )}
        </button>
      </div>

      {AUTH_ENV === "dev" && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          This is the dev site, but the button updates the <strong>live jobs</strong>. Dev jobs are not
          changed.
        </p>
      )}

      {running && (
        <p role="status" className="mt-3 text-[12px] text-zinc-500">
          {unread > 0
            ? `Reading the mails of the last month, ${unread} to go. Keep this page open.`
            : "This can take a few minutes, and longer the first time. Keep this page open."}
        </p>
      )}

      {result && (
        <div role="status" className="mt-4 rounded-lg border border-zinc-200 px-3 py-3 text-[12px]">
          <p className="font-semibold text-zinc-900">
            {result.jobs.length
              ? `${result.jobs.length} ${AUTH_ENV === "dev" ? "live " : ""}${result.jobs.length === 1 ? "job" : "jobs"} updated: ${result.jobs.join(", ")}`
              : "No job needed an update."}
          </p>
          {result.moved.length > 0 && (
            <p className="mt-1 text-zinc-700">
              {result.moved.length} {result.moved.length === 1 ? "job" : "jobs"} moved to Filed BOE or
              Inward OOC: {result.moved.join(", ")}
            </p>
          )}
          <p className="mt-1 text-zinc-500">{mailCount(result.newMails)} read for the first time.</p>
          {reasons.length > 0 && (
            <>
              <p className="mt-3 font-semibold text-zinc-700">Mails not used</p>
              <ul className="mt-1 space-y-0.5 text-zinc-600">
                {reasons.map(([reason, count]) => (
                  <li key={reason}>
                    {REASON_TEXT[reason] ?? "Could not be processed"}: {mailCount(count)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {result.left > 0 && (
            <p className="mt-3 text-amber-800">
              {mailCount(result.left)} left. They are done by themselves in about{" "}
              {minutesFor(result.left)} minutes.
            </p>
          )}
          {result.failedMailboxes.length > 0 && (
            <p className="mt-3 text-red-600">
              {result.failedMailboxes
                .map((id) => (id === "hvs" ? "The HVS mailbox" : "The main mailbox"))
                .join(" and ")}{" "}
              could not be read. New mails from there are missing.
            </p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 text-[12px] text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
