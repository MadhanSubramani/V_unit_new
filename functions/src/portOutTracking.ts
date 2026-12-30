/**
 * Looks up containers whose truck route names CCTL, CITPL, Ennore or Kattupalli on
 * the port's own tracking page every 30 minutes (CCTL refreshes it that often). When a container
 * has left, its port out date is saved and its status in Import → Transport → Port
 * becomes "Port out"; the job counts as out when all its containers are.
 *
 * CCTL takes many containers in one request, the others one. When a site refuses a
 * request, it is left alone until the next run. CITPL is behind Cloudflare, and
 * Adani uses a captcha on its other forms, not on the tracking one. Should either
 * start to block this, do not try to get past it; ask the port for access instead.
 *
 * Only jobs with importPortTrackingSince are read. It is set when the route is
 * saved (whatsappWebhook.ts, and the Transport page in the app) and removed here
 * once nothing is left to look up. The rules are in portTracking.ts.
 *
 * Runs in Mumbai, as Indian port sites may refuse visitors from abroad.
 */
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import { onSchedule } from "firebase-functions/v2/scheduler";
import type { IncomingHttpHeaders } from "node:http";
import { request } from "node:https";
import {
  containerTracking,
  GIVE_UP_MS,
  jobPortDirection,
  parseAdaniPage,
  parseCctlPage,
  parseCitplAnswer,
  portOutOf,
  waitingForPortOut,
  type Port,
  type PortRow,
  type Waiting,
} from "./portTracking";
import { isImportJob, type TruckJob } from "./truckMessage";

const CCTL_URL = "https://122.252.230.102/DPWCCTTracking/multitest.php";
const CITPL_URL = "https://cp.citpl.co.in/enquiry/containerreport/ctrtracker";
const ADANI_URL = "https://www.adaniports.com/ports-and-terminals/ennore-terminal";
const ADANI_RESULT_URL = "https://www.adaniports.com/ContainerTrackingResult";
/** Containers asked for in one request to CCTL. */
const PER_REQUEST = 25;
/** Pause between searches on the sites that take one container at a time. */
const PAUSE_MS = 1000;
const REQUEST_MS = 40 * 1000;
/** Ask nothing new after this long; the function itself stops at 540 seconds. */
const RUN_MS = 7 * 60 * 1000;

type Env = "dev" | "prod";
type TrackedJob = TruckJob & {
  importPortTrackingSince?: Timestamp;
};

const db = () => getFirestore();
const jobs = (env: Env) => db().collection(env === "dev" ? "dev_freightForward" : "freightForward");

const keyOf = ({ container, port }: Waiting) => `${port}:${container}`;

type Answer = { status: number; headers: IncomingHttpHeaders; text: string };

/** A GET, or a form POST when there are fields. */
function send(
  url: string,
  options: { fields?: Record<string, string>; cookie?: string; rejectUnauthorized?: boolean } = {}
): Promise<Answer> {
  const { fields, cookie, ...tls } = options;
  const body = fields && new URLSearchParams(fields).toString();
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        ...tls,
        method: body === undefined ? "GET" : "POST",
        headers: {
          "User-Agent": "container-tracking/1.0",
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined
            ? {}
            : {
                "Content-Type": "application/x-www-form-urlencoded",
                "Content-Length": Buffer.byteLength(body),
              }),
        },
        signal: AbortSignal.timeout(REQUEST_MS),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text: Buffer.concat(chunks).toString("utf8"),
          })
        );
      }
    );
    req.on("error", reject);
    req.end(body);
  });
}

function textOf(answer: Answer): string {
  if (answer.status !== 200) throw new Error(`The port answered ${answer.status}.`);
  return answer.text;
}

const pause = () => new Promise((done) => setTimeout(done, PAUSE_MS));

type Search = (containers: string[]) => Promise<PortRow[]>;

const searchCctl: Search = async (containers) => {
  const answer = await send(CCTL_URL, {
    fields: { McontainerNo: containers.join(","), submit: " Search " },
    // The port serves this page on a bare IP address with an incomplete
    // certificate chain, so it cannot be verified (browsers show "Not secure").
    // Only container numbers are sent, and only public data comes back.
    rejectUnauthorized: false,
  });
  return parseCctlPage(textOf(answer));
};

const searchCitpl: Search = async ([container]) => {
  const answer = await send(CITPL_URL, { fields: { ctrNo: container } });
  const row = parseCitplAnswer(textOf(answer), container);
  return row ? [row] : [];
};

/** The form needs the cookies and the token of its page; the result is a page of its own. */
async function openAdani(port: "Ennore" | "Kattupalli"): Promise<Search> {
  const cookies = new Map<string, string>();
  const visit = async (url: string, fields?: Record<string, string>) => {
    const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const answer = await send(url, { fields, cookie });
    for (const line of answer.headers["set-cookie"] ?? []) {
      const [, name, value] = /^([^=;]+)=([^;]*)/.exec(line) ?? [];
      if (name) cookies.set(name.trim(), value);
    }
    return answer;
  };
  const page = textOf(await visit(ADANI_URL));
  // The page has other forms, each with a token: take the one around the tracking field.
  const form = page.split(/<form\b/i).find((part) => part.includes('name="TrackingcontainerNo"'));
  const token = /name="__RequestVerificationToken"[^>]*value="([^"]+)"/.exec(form ?? "")?.[1];
  if (!token) throw new Error("The Adani page has no tracking form.");

  const search = async (terminal: string, container: string) => {
    const answer = await visit(ADANI_URL, {
      __RequestVerificationToken: token,
      TrackingportType: terminal,
      TrackingcontainerNo: container,
    });
    const target = answer.headers.location;
    if (answer.status !== 302 || !target || new URL(target, ADANI_URL).href !== ADANI_RESULT_URL) {
      throw new Error(`The Adani search answered ${answer.status}.`);
    }
    return parseAdaniPage(textOf(await visit(ADANI_RESULT_URL)), container);
  };
  // "Ennore" is also said for Kattupalli, which is next to it, so try the other one too.
  const other = port === "Ennore" ? "Kattupalli" : "Ennore";
  return async ([container]) => {
    let row = await search(port, container);
    if (!row) {
      await pause();
      row = await search(other, container);
    }
    return row ? [row] : [];
  };
}

const PORTS: Record<Port, { size: number; open: () => Promise<Search> }> = {
  CCTL: { size: PER_REQUEST, open: async () => searchCctl },
  CITPL: { size: 1, open: async () => searchCitpl },
  Ennore: { size: 1, open: () => openAdani("Ennore") },
  Kattupalli: { size: 1, open: () => openAdani("Kattupalli") },
};

/** Asks one port about its containers, until the first request that fails. */
async function askPort(port: Port, containers: string[], deadline: number) {
  const { size, open } = PORTS[port];
  const rows = new Map<string, PortRow>();
  const asked = new Set<string>();
  let error: unknown;
  try {
    const search = await open();
    for (let start = 0; start < containers.length && Date.now() < deadline; start += size) {
      if (start) await pause();
      const batch = containers.slice(start, start + size);
      for (const row of await search(batch)) {
        rows.set(keyOf({ port, container: row.container }), row);
        if (row.departed && !row.outAt) {
          logger.warn("Port out without a readable time", { port, ...row });
        }
      }
      batch.forEach((container) => asked.add(keyOf({ port, container })));
    }
  } catch (failure) {
    error = failure;
    logger.error("Port could not be read", { port, error });
  }
  logger.info("Port checked", {
    port,
    containers: containers.length,
    asked: asked.size,
    listed: rows.size,
  });
  return { rows, asked, error };
}

/** Saves what the ports say about one job. The job is read again: it may have changed. */
async function updateJob(env: Env, id: string, rows: Map<string, PortRow>) {
  const ref = jobs(env).doc(id);
  return db().runTransaction(async (tx) => {
    const job = (await tx.get(ref)).data() as TrackedJob | undefined;
    const since = job?.importPortTrackingSince;
    if (!job || !since || !isImportJob(job)) return null;

    /** Shown in the app as "updated by". */
    let updatedBy = "Port tracking";
    const waiting = waitingForPortOut(job);
    const departed: string[] = [];
    const tracking = containerTracking(job).map((row) => {
      const entry = waiting.find(({ container }) => container === row.containerNumber);
      const outAt = entry && portOutOf(rows.get(keyOf(entry)), since.toMillis());
      if (!outAt) return row;
      if (!departed.length) updatedBy = `${entry.port} tracking`;
      departed.push(row.containerNumber);
      return {
        ...row,
        portOutAt: Timestamp.fromDate(outAt),
        ...(row.portDirection === "port_out"
          ? {}
          : {
              portDirection: "port_out",
              portDirectionAudit: {
                updatedBy: `${entry.port} tracking`,
                updatedAt: Timestamp.now(),
              },
            }),
      };
    });
    const direction = jobPortDirection(tracking);
    const jobChanged = direction !== (job.importPortDirection || undefined);
    const finished =
      waiting.every(({ container }) => departed.includes(container)) ||
      Date.now() - since.toMillis() > GIVE_UP_MS;
    if (!departed.length && !jobChanged && !finished) return null;

    tx.update(ref, {
      ...(finished ? { importPortTrackingSince: FieldValue.delete() } : {}),
      ...(departed.length ? { importContainerTracking: tracking } : {}),
      ...(jobChanged
        ? {
            importPortDirection: direction ?? FieldValue.delete(),
            importPortDirectionAudit: { updatedBy, updatedAt: Timestamp.now() },
          }
        : {}),
      // Browsers only need to hear about it when something they show has changed.
      ...(departed.length || jobChanged
        ? { updatedBy, updatedAt: FieldValue.serverTimestamp() }
        : {}),
    });
    return { departed, jobPort: direction ?? null };
  });
}

async function run() {
  const deadline = Date.now() + RUN_MS;
  const waiting: { env: Env; id: string; containers: Waiting[] }[] = [];
  for (const env of ["prod", "dev"] as const) {
    const snap = await jobs(env)
      .where("importPortTrackingSince", ">", Timestamp.fromMillis(0))
      .select(
        "containers",
        "containerNumber",
        "shipmentMode",
        "jobNumber",
        "useForImport",
        "isDeleted",
        "importTruckDetails",
        "importContainerTracking"
      )
      .get();
    for (const docSnap of snap.docs) {
      const job = docSnap.data() as TrackedJob;
      if (!isImportJob(job)) continue;
      waiting.push({ env, id: docSnap.id, containers: waitingForPortOut(job) });
    }
  }
  if (!waiting.length) return;

  const containersOf = (port: Port) => [
    ...new Set(
      waiting.flatMap((job) =>
        job.containers.flatMap((entry) => (entry.port === port ? [entry.container] : []))
      )
    ),
  ];
  // Side by side: one port that is down does not hold up the other.
  const answers = await Promise.all(
    (Object.keys(PORTS) as Port[])
      .map((port) => ({ port, containers: containersOf(port) }))
      .filter(({ containers }) => containers.length)
      .map(({ port, containers }) => askPort(port, containers, deadline))
  );
  const rows = new Map(answers.flatMap((answer) => [...answer.rows]));
  const asked = new Set(answers.flatMap((answer) => [...answer.asked]));
  const errors: unknown[] = answers.filter(({ error }) => error).map(({ error }) => error);

  let updated = 0;
  for (const job of waiting) {
    // Never give up on, or finish, a job the port was not asked about.
    if (!job.containers.every((entry) => asked.has(keyOf(entry)))) continue;
    try {
      const outcome = await updateJob(job.env, job.id, rows);
      if (!outcome) continue;
      updated += 1;
      logger.info("Port out saved", { env: job.env, jobId: job.id, ...outcome });
    } catch (error) {
      logger.error("Port out could not be saved", { env: job.env, jobId: job.id, error });
      errors.push(error);
    }
  }
  logger.info("Port out run finished", { jobs: waiting.length, updated });
  // Marks the run as failed in the function's log.
  if (errors.length) throw errors[0];
}

export const portOutTracking = onSchedule(
  {
    schedule: "every 30 minutes",
    region: "asia-south1",
    maxInstances: 1,
    timeoutSeconds: 540,
  },
  run
);
