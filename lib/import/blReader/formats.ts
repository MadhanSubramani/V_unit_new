import type { Page, Segment } from "@/lib/import/blReader/layout";

/**
 * BL layouts. Many liners print "Consignee", "B/L No." and so on as part of the
 * background picture, so only the values are text. A layout prints them in the
 * same place every time, so remembering the place is enough to read them.
 */
export type Spot = { x: number; y: number };
export type BlFormat = {
  name: string;
  /** Where each value starts on page 1, as a fraction of the page. */
  spots: { mbl?: Spot; hbl?: Spot; vesselName?: Spot; voyageNo?: Spot; pol?: Spot; pod?: Spot };
  /** Printed form labels and their places; they tell similar layouts apart. */
  labels: ({ key: string } & Spot)[];
};

/** Form wording only, so a saved layout never contains customer details. */
const FORM_LABELS: [string, RegExp][] = [
  ["shipper", /^SHIPPER\b/i],
  ["consignee", /^CONSIGNEE\b/i],
  ["notify", /^NOTIFY PART/i],
  ["vessel", /^(OCEAN )?VESSEL\b/i],
  ["loading", /^PORT OF LOADING\b/i],
  ["discharge", /^PORT OF DISCHARGE\b/i],
  ["receipt", /^PLACE OF RECEIPT\b/i],
  ["delivery", /^PLACE OF DELIVERY\b/i],
  ["booking", /^BOOKING (NO|REF)/i],
  ["measurement", /^MEASUREMENT\b/i],
  ["weight", /^GROSS WEIGHT\b/i],
  ["billno", /^(BILL OF LADING|B\/L|WAYBILL|MBL|HBL) (NO|NUMBER)\b/i],
];

export const BUILT_IN_FORMATS: BlFormat[] = [
  {
    name: "JJ Shipping",
    spots: { mbl: { x: 0.752, y: 0.024 }, vesselName: { x: 0.034, y: 0.332 } },
    labels: [],
  },
  {
    name: "Namsung",
    spots: { mbl: { x: 0.749, y: 0.096 }, vesselName: { x: 0.036, y: 0.335 } },
    labels: [],
  },
  {
    name: "Wan Hai / Interasia",
    spots: { mbl: { x: 0.637, y: 0.069 }, vesselName: { x: 0.039, y: 0.368 } },
    labels: [],
  },
  {
    name: "B&C E-commerce Logistics (house BL)",
    spots: { hbl: { x: 0.595, y: 0.04 }, vesselName: { x: 0.083, y: 0.37 } },
    labels: [],
  },
];

const X_SLACK = 0.02;
const Y_SLACK = 0.012;

/** The text starting at a remembered place. */
export function segmentAt(page: Page, spot: Spot): Segment | undefined {
  return page.segments
    .filter((s) => Math.abs(s.x - spot.x) <= X_SLACK && Math.abs(s.y - spot.y) <= Y_SLACK)
    .sort(
      (a, b) =>
        Math.abs(a.y - spot.y) + Math.abs(a.x - spot.x) - Math.abs(b.y - spot.y) - Math.abs(b.x - spot.x)
    )[0];
}

export function findFormLabels(page: Page): BlFormat["labels"] {
  const found: BlFormat["labels"] = [];
  for (const segment of page.segments) {
    const label = FORM_LABELS.find(([, pattern]) => pattern.test(segment.text));
    if (label && !found.some((entry) => entry.key === label[0])) {
      found.push({ key: label[0], x: round(segment.x), y: round(segment.y) });
    }
  }
  return found;
}

/** Same form labels in the same places (or, for both, hardly any labels). */
export function labelsMatch(page: Page, format: BlFormat) {
  const here = findFormLabels(page);
  if (format.labels.length < 3) return here.length < 3;
  const same = format.labels.filter((label) =>
    here.some(
      (entry) =>
        entry.key === label.key &&
        Math.abs(entry.x - label.x) <= X_SLACK &&
        Math.abs(entry.y - label.y) <= Y_SLACK
    )
  );
  return same.length >= Math.ceil(format.labels.length * 0.7);
}

export const round = (value: number) => Math.round(value * 1000) / 1000;
