/** Liners offered in the Liner field, and recognised on BLs by name or MBL prefix. */
export type Liner = {
  name: string;
  aliases?: string[];
  /** Leading letters of the liner's MBL numbers. */
  blPrefixes?: string[];
};

export const LINERS: Liner[] = [
  { name: "COSCO", blPrefixes: ["COSU"] },
  { name: "OOCL", blPrefixes: ["OOLU"] },
  { name: "Interasia", blPrefixes: ["IASU"] },
  { name: "Wan Hai", aliases: ["Wanhai"], blPrefixes: ["WHLC"] },
  { name: "RCL", aliases: ["Regional Container Lines"], blPrefixes: ["RCLU"] },
  { name: "Evergreen", blPrefixes: ["EGLV"] },
  { name: "TS Lines", aliases: ["TSLine", "T.S. Lines"] },
  { name: "PIL", aliases: ["Pacific International Lines"], blPrefixes: ["PCIU"] },
  { name: "SNL", aliases: ["Sinotrans", "Sinolines"], blPrefixes: ["SNL"] },
  { name: "KMTC", blPrefixes: ["KMTC"] },
  { name: "JJ Shipping", aliases: ["JJ", "Jin Jiang", "Jinjiang"] },
  { name: "Namsung", blPrefixes: ["NSRU"] },
  { name: "Sinokor", blPrefixes: ["SNKO"] },
  { name: "CMA CGM", aliases: ["CMA"], blPrefixes: ["CMDU"] },
  { name: "MSC", blPrefixes: ["MSCU", "MEDU"] },
  { name: "SITC", blPrefixes: ["SITC", "SITG"] },
  { name: "Emirates", aliases: ["Emirates Shipping Line", "ESL"] },
  { name: "ONE", aliases: ["Ocean Network Express"], blPrefixes: ["ONEY"] },
  { name: "Maersk", blPrefixes: ["MAEU"] },
];

export const LINER_NAMES = LINERS.map((liner) => liner.name);

const simplify = (value?: string) => (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Match the job's free-text liner name, falling back to the MBL prefix. */
export function findLiner(linerText?: string, mbl?: string): Liner | null {
  const text = simplify(linerText);
  if (text) {
    const byName = LINERS.find((liner) =>
      [liner.name, ...(liner.aliases ?? [])].some((name) => {
        const key = simplify(name);
        // Short names ("JJ", "PIL") must match exactly, or they match unrelated text.
        return text === key || (key.length >= 4 && text.includes(key));
      })
    );
    if (byName) return byName;
  }
  const prefix = (mbl ?? "").trim().toUpperCase();
  return LINERS.find((liner) => liner.blPrefixes?.some((p) => prefix.startsWith(p))) ?? null;
}
