import type { FreightForward } from "@/types/freightForward";

/** Vessel with its voyage as printed on a BL, e.g. "WAN HAI 353 / W048"; "" when both are blank. */
export function formatVesselVoyage(item: Pick<FreightForward, "vesselName" | "voyageNo">) {
  return [item.vesselName?.trim(), item.voyageNo?.trim()].filter(Boolean).join(" / ");
}
