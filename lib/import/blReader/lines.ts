/** Shorter dark runs than this share of the page width are letters, not box borders. */
const MIN_LENGTH = 0.06;
/** Thicker than this share of the page width is a filled area or a logo. */
const MAX_THICKNESS = 0.004;
/** Brightness, 0 (black) to 255. */
const DARK = 200;

/**
 * Whiten the horizontal borders of a form in place (RGBA pixels). Values are
 * often printed on top of them, and OCR then loses letters: "CHENNAI" → "HENNA".
 * Black letters on a coloured border are kept whole; on a black border they
 * can't be told apart, so the border stays where a letter touches it.
 */
export function eraseLines(pixels: Uint8ClampedArray, width: number, height: number) {
  const light = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < light.length; i += 1, p += 4) {
    light[i] = pixels[p] * 0.3 + pixels[p + 1] * 0.59 + pixels[p + 2] * 0.11;
  }

  /** For pixels on a border: what is darker than this is ink on top of it, plus 1. */
  const inkLimit = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let start = -1;
    for (let x = 0; x <= width; x += 1) {
      const filled = x < width && light[row + x] < DARK;
      if (filled && start < 0) start = x;
      if (!filled && start >= 0) {
        if (x - start >= width * MIN_LENGTH) {
          const usual = light.slice(row + start, row + x).sort()[(x - start) >> 1];
          inkLimit.fill(usual * 0.6 + 1, row + start, row + x);
        }
        start = -1;
      }
    }
  }

  const maxThickness = Math.max(3, Math.round(width * MAX_THICKNESS));
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) {
      if (!inkLimit[y * width + x]) continue;
      const top = y;
      const ink = inkLimit[y * width + x] - 1;
      while (y < height && inkLimit[y * width + x]) y += 1;
      if (y - top > maxThickness) continue;
      // One pixel on each side is the soft edge of the border itself. Beyond it,
      // something as light as the border may be a letter in the same colour.
      const touches = (row: number) =>
        row >= 0 && row < height && light[row * width + x] < DARK && light[row * width + x] >= ink;
      if (touches(top - 2) || touches(y + 1)) continue;
      for (let row = Math.max(0, top - 1); row <= Math.min(height - 1, y); row += 1) {
        const i = row * width + x;
        const onBorder = row >= top && row < y;
        // The soft edge of a letter outside the border is dark too, and stays.
        if (onBorder ? light[i] >= ink : light[i] >= DARK) pixels.fill(255, i * 4, i * 4 + 4);
      }
    }
  }
}
