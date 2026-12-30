import type {
  FreightForward,
  ImportCfsReachedStatus,
  ImportContainerTracking,
  ImportPortDirection,
} from "@/types/freightForward";
import { getContainersFromRecord } from "@/lib/freightForward/containers";
import { getImportTruckDetails } from "@/lib/import/transportWorkflow";

/** KEEP IN SYNC with functions/src/portTracking.ts, which fills in port outs. */

const normalizeContainer = (value: string | undefined) =>
  (value ?? "").toUpperCase().replace(/\s+/g, "");

/**
 * Port and CFS status of every container, in the order of the trucks. Jobs saved
 * before containers had their own status show the one of the job on each.
 */
export function getContainerTracking(item: FreightForward): ImportContainerTracking[] {
  const containers = getContainersFromRecord(item);
  const stored = item.importContainerTracking ?? [];
  return getImportTruckDetails(item).map((truck, index) => {
    const containerNumber = normalizeContainer(
      containers[index]?.containerNumber || truck.containerNumber
    );
    if (!stored.length) {
      return {
        containerNumber,
        portDirection: item.importPortDirection || undefined,
        portDirectionAudit: item.importPortDirectionAudit,
        cfsReached: item.importCfsReached || undefined,
        cfsReachedAudit: item.importCfsReachedAudit,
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

/** Status of the whole job, for lists and search: out or reached only when every container is. */
export function summarizeContainerTracking(rows: ImportContainerTracking[]): {
  importPortDirection?: ImportPortDirection;
  importCfsReached?: ImportCfsReachedStatus;
} {
  return {
    importPortDirection: rows.every((row) => row.portDirection === "port_out")
      ? "port_out"
      : rows.some((row) => row.portDirection === "port_in")
        ? "port_in"
        : undefined,
    importCfsReached: rows.every((row) => row.cfsReached === "reached")
      ? "reached"
      : rows.some((row) => row.cfsReached)
        ? "not_reached"
        : undefined,
  };
}

/**
 * A container is routed through a tracked port and has no port out date yet, so the
 * portOutTracking function has to look it up on the port's website.
 */
export function needsPortTracking(item: FreightForward) {
  const trucks = getImportTruckDetails(item);
  return getContainerTracking(item).some(
    ({ containerNumber, portOutAt }, index) =>
      !portOutAt &&
      /\b(?:CCTL|CITPL|ENNORE|KATT?UPP?ALL?[IY])\b/i.test(trucks[index].importRoute ?? "") &&
      /^[A-Z]{4}\d{7}$/.test(containerNumber)
  );
}
