/** Text of a document with positions, the same shape for PDF text and OCR. */

/** One run of text. x, y, w and h are fractions of the page (y = top edge). */
export type Segment = { text: string; x: number; y: number; w: number; h: number };
export type Page = { segments: Segment[]; ocr: boolean };

/** `aspect` = page height / width, so gaps can be compared with letter heights. */
export function buildSegments(items: Segment[], aspect: number): Segment[] {
  const sorted = items
    .filter((item) => item.text.trim() && item.x >= 0 && item.x <= 1 && item.y >= 0 && item.y <= 1)
    .sort((a, b) => a.y - b.y);
  const lines: Segment[][] = [];
  for (const item of sorted) {
    const middle = item.y + item.h / 2;
    const line = lines.findLast((entry) => {
      const first = entry[0];
      return Math.abs(first.y + first.h / 2 - middle) < Math.min(first.h, item.h) * 0.45;
    });
    if (line) line.push(item);
    else lines.push([item]);
  }
  const out: Segment[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    let current: Segment | null = null;
    for (const item of line) {
      const letter = item.h * aspect;
      const gap = current ? item.x - (current.x + current.w) : Infinity;
      if (current && gap < letter * 1.1 && gap > -letter * 2) {
        const space = gap > letter * 0.18 && !/\s$/.test(current.text) && !/^\s/.test(item.text);
        current.text += (space ? " " : "") + item.text;
        current.w = Math.max(current.w, item.x + item.w - current.x);
        current.h = Math.max(current.h, item.h);
      } else {
        current = { ...item };
        out.push(current);
      }
    }
  }
  return out
    .map((segment) => ({ ...segment, text: segment.text.replace(/\s+/g, " ").trim() }))
    .filter((segment) => segment.text);
}

type PdfItem = { str?: string; transform?: number[]; width?: number; height?: number };

/** pdf.js text items → segments. `convert` maps PDF points to page pixels. */
export function pdfSegments(
  items: PdfItem[],
  width: number,
  height: number,
  convert: (x: number, y: number) => number[]
): Segment[] {
  const raw: Segment[] = [];
  for (const item of items) {
    if (!item.str?.trim() || !item.transform) continue;
    const [a, b, , , e, f] = item.transform;
    // Sideways text in the margins is form text, never a value.
    if (Math.abs(b) > Math.abs(a)) continue;
    const [x, baseline] = convert(e, f);
    const size = item.height || Math.abs(item.transform[3]) || 8;
    raw.push({
      text: item.str,
      x: x / width,
      y: (baseline - size * 0.8) / height,
      w: (item.width ?? 0) / width,
      h: size / height,
    });
  }
  return buildSegments(raw, height / width);
}
