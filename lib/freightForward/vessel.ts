import type { FreightForward } from "@/types/freightForward";

/**
 * Vessel with its voyage, e.g. "SNL HAIKOU 2610W"; "" when both are blank. Both
 * are saved in vesselName; only some older jobs have a separate voyageNo.
 */
export function formatVesselVoyage(item: Pick<FreightForward, "vesselName" | "voyageNo">) {
  return [item.vesselName?.trim(), item.voyageNo?.trim()].filter(Boolean).join(" ");
}
