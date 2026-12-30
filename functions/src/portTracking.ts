/**
 * Container tracking of the ports CCTL (DP World), CITPL, Ennore and Kattupalli
 * (both Adani) → Import "Port & CFS tracking".
 * Pure functions only (no Firebase), used by portOutTracking.ts and whatsappWebhook.ts.
 *
 * A container is followed when its truck route names one of them. The job carries
 * importPortTrackingSince while one of them has no port out date yet.
 *
 * KEEP IN SYNC with lib/import/portTracking.ts (which jobs are followed, and the
 * status of each container and of the job).
 */
import { jobContainers, normalizeContainer, truckSlots, type TruckJob } from "./truckMessage";

const DAY = 24 * 60 * 60 * 1000;
/**
 * A container can have been at the port before, for another job. Its port out only
 * counts when it is not older than this before the job was first followed.
 */
const OLD_VISIT_MS = 15 * DAY;
/** Containers that never show as departed are given up after this long. */
export const GIVE_UP_MS = 60 * DAY;

/** Ennore and Kattupalli are spelled as in the search form of Adani Ports. */
export type Port = "CCTL" | "CITPL" | "Ennore" | "Kattupalli";
export type Waiting = { container: string; port: Port };
/** Port & CFS status of one container, as in the app. Times are Firestore timestamps. */
export type ContainerTracking = {
  containerNumber: string;
  portDirection?: unknown;
  portDirectionAudit?: unknown;
  portOutAt?: unknown;
  cfsReached?: unknown;
  cfsReachedAudit?: unknown;
};

// ── which containers ───────────────────────────────────────────────────────

/** The first port named in a route: "CITPL TO SRICITY" starts at CITPL. */
export function portOfRoute(route: unknown): Port | undefined {
  const name = /\b(?:CCTL|CITPL|ENNORE|KATT?UPP?ALL?[IY])\b/i
    .exec(String(route ?? ""))?.[0]
    .toUpperCase();
  if (!name) return undefined;
  if (name === "CCTL" || name === "CITPL") return name;
  return name === "ENNORE" ? "Ennore" : "Kattupalli";
}

/**
 * One entry per truck of the job, with the container as it is on the job now. Jobs
 * saved before containers had their own status show the one of the job on each.
 */
export function containerTracking(job: TruckJob): ContainerTracking[] {
  const containers = jobContainers(job);
  const stored = Array.isArray(job.importContainerTracking)
    ? (job.importContainerTracking as ContainerTracking[])
    : [];
  return truckSlots(job).map((truck, index) => {
    const containerNumber = normalizeContainer(containers[index] || truck.containerNumber);
    if (!stored.length) {
      return {
        containerNumber,
        ...(job.importPortDirection ? { portDirection: job.importPortDirection } : {}),
        ...(job.importPortDirectionAudit ? { portDirectionAudit: job.importPortDirectionAudit } : {}),
        ...(job.importCfsReached ? { cfsReached: job.importCfsReached } : {}),
        ...(job.importCfsReachedAudit ? { cfsReachedAudit: job.importCfsReachedAudit } : {}),
      };
    }
    const saved = containerNumber
      ? stored.find((row) => normalizeContainer(row.containerNumber) === containerNumber)
      : stored[index]?.containerNumber
        ? undefined
        : stored[index];
    return { ...saved, containerNumber };
  });
}

/** Port status of the whole job: out only when every container is. */
export function jobPortDirection(rows: ContainerTracking[]): "port_out" | "port_in" | undefined {
  if (rows.every((row) => row.portDirection === "port_out")) return "port_out";
  return rows.some((row) => row.portDirection === "port_in") ? "port_in" : undefined;
}

/** Containers to look up: routed through a tracked port and without a port out date. */
export function waitingForPortOut(job: TruckJob): Waiting[] {
  const trucks = truckSlots(job);
  return containerTracking(job).flatMap(({ containerNumber, portOutAt }, index) => {
    const port = portOfRoute(trucks[index].importRoute);
    return port && !portOutAt && /^[A-Z]{4}\d{7}$/.test(containerNumber)
      ? [{ container: containerNumber, port }]
      : [];
  });
}

// ── port answers ────────────────────────────────────────────────────────────

export type PortRow = {
  container: string;
  /** "Import" or "Export" */
  category: string;
  departed: boolean;
  /** null when empty or not readable. */
  outAt: Date | null;
};

const cellText = (html: string) =>
  html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** "28-12-2026 04:54" or "2026-12-28 04:54:00", Indian time. */
export function parsePortTime(value: string): Date | null {
  const iso = value.replace(/^(\d{2})-(\d{2})-(\d{4})/, "$3-$2-$1");
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/.exec(iso);
  if (!match) return null;
  const date = new Date(`${match[1]}T${match[2]}:00+05:30`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** CCTL: rows of the multi container search. Containers unknown to the port are not in it. */
export function parseCctlPage(html: string): PortRow[] {
  const headers = [...html.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((match) =>
    cellText(match[1]).toUpperCase().replace(/[^A-Z]/g, "")
  );
  const column = (name: string) => {
    const index = headers.indexOf(name);
    if (index < 0) throw new Error(`The CCTL result page has no "${name}" column.`);
    return index;
  };
  const container = column("CONTAINERNO");
  const category = column("CATEGORY");
  const position = column("POSITION");
  const outTime = column("OUTTIME");

  // The page leaves rows unclosed, so they are split at each <tr>.
  return html
    .split(/<tr\b[^>]*>/i)
    .map((row) => [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => cellText(cell[1])))
    .filter((cells) => cells.length === headers.length)
    .map((cells) => ({
      container: normalizeContainer(cells[container]),
      category: cells[category],
      departed: /^DEPART/i.test(cells[position]),
      outAt: parsePortTime(cells[outTime]),
    }));
}

/**
 * CITPL: the answer of its container history search, for one container. The exit
 * time is empty while the container is inside. An unknown container gives no row.
 */
export function parseCitplAnswer(text: string, container: string): PortRow | undefined {
  const answer = JSON.parse(text) as {
    data?: { ctrNo?: string; ctrPrmryDto?: Record<string, unknown> | null }[] | null;
  } | null;
  if (!answer || !("data" in answer)) throw new Error("The CITPL answer has no data field.");
  const record = (answer.data ?? []).find((row) => normalizeContainer(row.ctrNo) === container);
  if (!record) return undefined;
  const details = record.ctrPrmryDto;
  if (!details || !("baseSts" in details) || !("exitDttm" in details)) {
    throw new Error("The CITPL answer has no baseSts or exitDttm field.");
  }
  const exit = String(details.exitDttm ?? "").trim();
  return {
    container,
    category: String(details.baseSts ?? ""),
    departed: exit !== "",
    outAt: parsePortTime(exit),
  };
}

/** Adani Ports: the result page of one container, a list of names and values. */
export function parseAdaniPage(html: string, container: string): PortRow | undefined {
  const fields = new Map(
    html.split(/<tr\b[^>]*>/i).flatMap((row) => {
      const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => cellText(cell[1]));
      return cells.length === 2 ? [[cells[0].toUpperCase(), cells[1]] as const] : [];
    })
  );
  if (!fields.size && /no information found/i.test(html)) return undefined;
  const category = fields.get("BASE STS");
  const exit = fields.get("EXIT DTTM");
  if (category === undefined || exit === undefined) {
    throw new Error("The Adani result page has no Base STS or Exit DTTM.");
  }
  // The site keeps the result in the session, so make sure it is this one.
  if (normalizeContainer(fields.get("CONTAINER NO")) !== container) {
    throw new Error("The Adani result page is about another container.");
  }
  return { container, category, departed: exit !== "", outAt: parsePortTime(exit) };
}

/**
 * The port out of this import. Later the same container comes back empty and
 * leaves again as an export, which must not count.
 */
export function portOutOf(row: PortRow | undefined, since: number): Date | null {
  if (!row?.outAt || !row.departed || !/^IMPORT/i.test(row.category)) return null;
  return row.outAt.getTime() >= since - OLD_VISIT_MS ? row.outAt : null;
}
