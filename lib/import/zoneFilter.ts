import { FreightForward } from "@/types/freightForward";
import { Cfs } from "@/types/cfs";
import { Sez } from "@/types/sez";

export type ImportZoneOption = {
  id: string;
  kind: "cfs" | "sez";
  code: string;
  name: string;
};

/** Every CFS / SEZ master as a zone option (value = `${kind}:${id}`). */
export function buildImportZoneOptions(cfsList: Cfs[], sezList: Sez[]): ImportZoneOption[] {
  return [
    ...cfsList.map((entry) => ({
      id: `cfs:${entry.id ?? entry.code}`,
      kind: "cfs" as const,
      code: entry.code ?? "",
      name: entry.name ?? "",
    })),
    ...sezList.map((entry) => ({
      id: `sez:${entry.id ?? entry.code}`,
      kind: "sez" as const,
      code: entry.code ?? "",
      name: entry.name ?? "",
    })),
  ];
}

/** Job belongs to the selected zone (matches stored code or name). "all" = every job. */
export function matchesImportZone(
  item: FreightForward,
  zoneId: string,
  zones: ImportZoneOption[]
) {
  if (!zoneId || zoneId === "all") return true;
  const zone = zones.find((entry) => entry.id === zoneId);
  if (!zone) return true;
  const locationType = item.locationType ?? (item.sez && !item.cfs ? "sez" : "cfs");
  if (locationType !== zone.kind) return false;
  const stored = (zone.kind === "sez" ? item.sez : item.cfs)?.trim().toLowerCase() ?? "";
  if (!stored) return false;
  const code = zone.code.trim().toLowerCase();
  const name = zone.name.trim().toLowerCase();
  const storedCode = stored.split(/\s*[-–|]\s*/)[0]?.trim() ?? stored;
  return stored === code || stored === name || storedCode === code;
}
