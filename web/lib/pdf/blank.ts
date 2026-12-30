import {
  bytesToBlob,
  getPdfLib,
  type ProgressFn,
} from "@/lib/pdf/engine";
import {
  destroyPdfDocument,
  loadPdfDocument,
  renderPageToCanvas,
} from "@/lib/pdf/pdfjs";
import type { ResultFile } from "@/lib/types";

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "file";
}

/**
 * Inspect a rendered page canvas and decide whether it contains visible ink.
 * The render is composited onto a white background so transparent PDFs and
 * PDFs with explicit white backgrounds are treated identically.
 */
function pageHasInk(canvas: HTMLCanvasElement): boolean {
  const width = canvas.width;
  const height = canvas.height;
  if (!width || !height) return false;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return true; // If we cannot inspect pixels, never delete a page.
  const data = context.getImageData(0, 0, width, height).data;
  const total = width * height;
  let ink = 0;
  for (let index = 0; index < data.length; index += 4) {
    const alpha = data[index + 3];
    if (alpha < 24) continue;
    const r = data[index];
    const g = data[index + 1];
    const b = data[index + 2];
    if (r < 242 || g < 242 || b < 242) ink += 1;
  }
  // A tiny amount of anti-aliasing or scan noise should not count as content.
  return ink >= 12 && ink / total >= 0.0012;
}

/**
 * Remove blank or near-empty pages from a PDF entirely in the browser.
 * Pages are rasterized at low resolution to measure visible content, then the
 * original vector pages are copied into the cleaned output.
 */
export async function removeBlankPages(file: File, report?: ProgressFn): Promise<ResultFile> {
  const doc = await loadPdfDocument(await file.arrayBuffer());
  const blankPages: number[] = [];
  let total = 0;
  try {
    total = doc.numPages as number;
    for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
      report?.(4 + Math.round((pageNumber / total) * 66), "Scanning pages for blank content", `Page ${pageNumber} of ${total}`);
      const { canvas } = await renderPageToCanvas(doc, pageNumber, { maxWidth: 320, maxPixels: 120_000 });
      // Composite onto white so transparent pages are not mistaken for ink.
      const flattened = document.createElement("canvas");
      flattened.width = canvas.width;
      flattened.height = canvas.height;
      const context = flattened.getContext("2d", { willReadFrequently: true });
      if (context) {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, flattened.width, flattened.height);
        context.drawImage(canvas, 0, 0);
      }
      const hasInk = context ? pageHasInk(flattened) : true;
      if (!hasInk) blankPages.push(pageNumber);
      canvas.width = 0;
      canvas.height = 0;
      flattened.width = 0;
      flattened.height = 0;
    }
  } finally {
    await destroyPdfDocument(doc);
  }
  if (blankPages.length === total) {
    throw new Error("Every page in this PDF looks blank, so there is nothing left to keep.");
  }
  const blankSet = new Set(blankPages);
  report?.(76, "Rebuilding cleaned PDF", blankPages.length ? `Removing ${blankPages.length} blank page(s)` : "No blank pages found");
  const { PDFDocument } = await getPdfLib();
  const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const output = await PDFDocument.create();
  const keep: number[] = [];
  for (let index = 0; index < source.getPageCount(); index += 1) {
    if (!blankSet.has(index + 1)) keep.push(index);
  }
  const copied = await output.copyPages(source, keep);
  copied.forEach((page) => output.addPage(page));
  output.setTitle("Cleaned with File to PDF");
  output.setCreator("File to PDF Studio");
  output.setProducer("File to PDF Studio (pdf-lib)");
  const bytes = await output.save({ useObjectStreams: true });
  report?.(96, "Writing PDF");
  return {
    name: `${baseName(file.name)}-cleaned.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { pages: keep.length, removed: blankPages.length, sourcePages: total },
  };
}
