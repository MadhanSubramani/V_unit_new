import type { PSM } from "tesseract.js";
import { buildSegments, type Page, pdfSegments, type Segment } from "@/lib/import/blReader/layout";
import { eraseLines } from "@/lib/import/blReader/lines";

/** Copied into public/ by next.config.ts. */
const FILES = "/bl-reader";
const MAX_PAGES = 6;
const MAX_OCR_PAGES = 2;
/** Fewer letters than this on page 1 means the PDF is a scanned picture. */
const MIN_TEXT = 60;
/** Page width OCR works well with. */
const OCR_WIDTH = 2200;
/** Words OCR itself is less sure of than this (0-100) are mostly stamps and lines. */
const MIN_CONFIDENCE = 10;

function newCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This file could not be opened.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

function withoutLines(source: HTMLCanvasElement) {
  const { canvas, context } = newCanvas(source.width, source.height);
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  eraseLines(image.data, canvas.width, canvas.height);
  context.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Two separate readings of the same picture; parse.ts compares them. The second
 * one is without the form's borders, for values printed on top of a border.
 */
async function readPictures(canvases: HTMLCanvasElement[]): Promise<Page[][]> {
  const { PSM } = await import("tesseract.js");
  return Promise.all([
    readPicture(canvases, PSM.AUTO),
    readPicture(canvases.map(withoutLines), PSM.SPARSE_TEXT),
  ]);
}

async function readPicture(canvases: HTMLCanvasElement[], mode: PSM): Promise<Page[]> {
  const { createWorker, OEM } = await import("tesseract.js");
  const worker = await createWorker("eng", OEM.LSTM_ONLY, {
    workerPath: `${FILES}/ocr-worker.min.js`,
    corePath: FILES,
    langPath: FILES,
    workerBlobURL: false,
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: mode });
    const pages: Page[] = [];
    for (const canvas of canvases) {
      const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false });
      const words = (data.blocks ?? [])
        .flatMap((block) => block.paragraphs)
        .flatMap((paragraph) => paragraph.lines)
        .flatMap((line) => line.words)
        .filter((word) => word.confidence >= MIN_CONFIDENCE && /[A-Z0-9]/i.test(word.text));
      // One height for all, measured up from the bottom of each word, so that
      // small words ("of", "Co") stay on the same line as tall ones.
      const heights = words.map((word) => word.bbox.y1 - word.bbox.y0).sort((x, y) => x - y);
      const height = heights[Math.floor(heights.length / 2)] ?? 1;
      const items: Segment[] = words.map((word) => ({
        text: word.text,
        x: word.bbox.x0 / canvas.width,
        y: Math.max(0, word.bbox.y1 - height) / canvas.height,
        w: (word.bbox.x1 - word.bbox.x0) / canvas.width,
        h: height / canvas.height,
      }));
      pages.push({ ocr: true, segments: buildSegments(items, canvas.height / canvas.width) });
    }
    return pages;
  } finally {
    await worker.terminate();
  }
}

async function readPdf(file: File): Promise<Page[][]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = `${FILES}/pdf.worker.min.mjs`;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: `${FILES}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${FILES}/standard_fonts/`,
    wasmUrl: `${FILES}/wasm/`,
  });
  try {
    const pdf = await task.promise;
    const pages: Page[] = [];
    for (let index = 1; index <= Math.min(pdf.numPages, MAX_PAGES); index += 1) {
      const page = await pdf.getPage(index);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      pages.push({
        ocr: false,
        segments: pdfSegments(content.items.filter((item) => "str" in item), view.width, view.height, (x, y) =>
          view.convertToViewportPoint(x, y)
        ),
      });
    }
    if (pages[0].segments.reduce((sum, s) => sum + s.text.length, 0) >= MIN_TEXT) return [pages];

    const canvases: HTMLCanvasElement[] = [];
    for (let index = 1; index <= Math.min(pdf.numPages, MAX_OCR_PAGES); index += 1) {
      const page = await pdf.getPage(index);
      const scale = OCR_WIDTH / page.getViewport({ scale: 1 }).width;
      const viewport = page.getViewport({ scale });
      const { canvas, context } = newCanvas(viewport.width, viewport.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      canvases.push(canvas);
    }
    return await readPictures(canvases);
  } finally {
    await task.destroy();
  }
}

async function readImage(file: File): Promise<Page[][]> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This image type can't be read.");
  }
  const scale = OCR_WIDTH / bitmap.width;
  const { canvas, context } = newCanvas(OCR_WIDTH, bitmap.height * scale);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return readPictures([canvas]);
}

/** Text with positions for every page: one reading for a PDF, two for a picture. */
export async function extractReadings(file: File): Promise<Page[][]> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!isPdf) return readImage(file);
  try {
    return await readPdf(file);
  } catch (error) {
    if ((error as { name?: string }).name === "PasswordException") {
      throw new Error("This PDF is protected with a password.");
    }
    throw error;
  }
}
