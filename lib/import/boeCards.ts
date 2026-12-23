import { FreightForward, FreightForwardDocument } from "@/types/freightForward";
import { getHblEntries, houseBlLabel, getShipmentMode } from "@/lib/import/hbl";
import { ImportAttachmentValue, normalizeAttachments } from "@/lib/import/attachments";

/** One BOE per HBL. A job with no HBL number still needs one. */
export function getBoeHblNumbers(item: FreightForward): string[] {
  const numbers = getHblEntries(item)
    .map((entry) => entry.number.trim())
    .filter(Boolean);
  return numbers.length ? numbers : [""];
}

export function boeCardTitle(item: FreightForward, hblNumber: string) {
  const label = houseBlLabel(getShipmentMode(item));
  return hblNumber ? `${label} ${hblNumber}` : `${label} not entered`;
}

/**
 * Pairs saved BOE entries with the job's HBLs: by HBL number first, then (for
 * renamed HBLs and jobs saved before entries carried a number) in saved order.
 */
export function alignBoeEntries<T extends { id: string; hblNumber?: string }>(
  hblNumbers: string[],
  entries: T[]
) {
  const used = new Set<T>();
  const take = (match: (entry: T) => boolean) => {
    const found = entries.find((entry) => !used.has(entry) && match(entry));
    if (found) used.add(found);
    return found;
  };
  const byNumber = hblNumbers.map((number) =>
    number ? take((entry) => entry.hblNumber === number) : undefined
  );
  const slots = hblNumbers.map((hblNumber, index) => ({
    hblNumber,
    entry:
      byNumber[index] ??
      take((entry) => !entry.hblNumber || !hblNumbers.includes(entry.hblNumber)),
  }));
  return { slots, extra: entries.filter((entry) => !used.has(entry)) };
}

/** An id for a new card that no saved entry is already using. */
export function newBoeCardId(prefix: string, index: number, taken: Set<string>) {
  let n = index + 1;
  while (taken.has(`${prefix}-${n}`)) n += 1;
  const id = `${prefix}-${n}`;
  taken.add(id);
  return id;
}

/** Files of one card. The first card also owns files uploaded before cards existed. */
export function getBoeCardDocs(
  value: ImportAttachmentValue,
  cardId: string,
  isFirst: boolean
): FreightForwardDocument[] {
  return normalizeAttachments(value).filter((doc) =>
    doc.boeRef ? doc.boeRef === cardId : isFirst
  );
}
