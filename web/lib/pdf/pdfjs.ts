import type { PdfPreview } from "@/lib/types";

type AnyRecord = Record<string, unknown>;

let pdfjsPromise: Promise<any> | null = null;

export async function getPdfJs(): Promise<any> {
  if (typeof window === "undefined") throw new Error("PDF.js is only available in the browser.");
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((module) => {
      module.GlobalWorkerOptions.workerSrc = "/static/studio/pdf.worker.min.mjs";
      return module;
    });
  }
  return pdfjsPromise;
}

function copyBytes(input: ArrayBuffer | Uint8Array): Uint8Array {
  if (input instanceof Uint8Array) return input.slice();
  return new Uint8Array(input.slice(0));
}

export async function loadPdfDocument(input: ArrayBuffer | Uint8Array) {
  const pdfjs = await getPdfJs();
  const task = pdfjs.getDocument({
    data: copyBytes(input),
    isEvalSupported: false,
    useWorkerFetch: false,
    useSystemFonts: true,
    standardFontDataUrl: "/static/studio/pdfjs/standard_fonts/",
    cMapUrl: "/static/studio/pdfjs/cmaps/",
    cMapPacked: true,
  });
  return task.promise;
}

export async function destroyPdfDocument(doc: any): Promise<void> {
  try {
    await doc?.destroy?.();
  } catch {
    /* already gone */
  }
}

export async function renderPageToCanvas(
  doc: any,
  pageNumber: number,
  options: { scale?: number; maxWidth?: number; maxPixels?: number } = {},
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  let scale = options.scale ?? 1;
  if (options.maxWidth) scale = Math.min(scale, options.maxWidth / base.width);
  if (options.maxPixels) {
    const pixels = base.width * base.height * scale * scale;
    if (pixels > options.maxPixels) scale *= Math.sqrt(options.maxPixels / pixels);
  }
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const task = page.render({ canvas, viewport });
  await task.promise;
  return { canvas, width: canvas.width, height: canvas.height };
}

export async function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The browser could not encode the image."))),
      mime,
      quality,
    );
  });
}

export async function renderPageDataUrl(
  doc: any,
  pageNumber: number,
  options: { scale?: number; maxWidth?: number; mime?: string; quality?: number; maxPixels?: number } = {},
): Promise<string> {
  const { canvas } = await renderPageToCanvas(doc, pageNumber, options);
  return canvas.toDataURL(options.mime ?? "image/png", options.quality ?? 0.86);
}

export async function getPdfPageCount(fileOrBytes: File | ArrayBuffer | Uint8Array): Promise<number> {
  const bytes = fileOrBytes instanceof Blob ? await fileOrBytes.arrayBuffer() : fileOrBytes;
  const doc = await loadPdfDocument(bytes);
  try {
    return doc.numPages as number;
  } finally {
    await destroyPdfDocument(doc);
  }
}

export async function getPdfPreview(file: File, maxPages = 4, thumbWidth = 520): Promise<PdfPreview> {
  const doc = await loadPdfDocument(await file.arrayBuffer());
  try {
    const pages = doc.numPages as number;
    let previewCount = Math.min(pages, maxPages);
    const pagePreviews: string[] = [];
    let firstWidth = 0;
    let firstHeight = 0;
    for (let pageNumber = 1; pageNumber <= previewCount; pageNumber += 1) {
      const { canvas, width, height } = await renderPageToCanvas(doc, pageNumber, { maxWidth: thumbWidth, maxPixels: 900_000 });
      if (pageNumber === 1) {
        firstWidth = width;
        firstHeight = height;
      }
      pagePreviews.push(canvas.toDataURL("image/jpeg", 0.82));
      // Release the canvas backing store promptly.
      canvas.width = 0;
      canvas.height = 0;
    }
    let info: AnyRecord = {};
    try {
      const meta = await doc.getMetadata();
      info = (meta?.info ?? {}) as AnyRecord;
    } catch {
      info = {};
    }
    const asText = (value: unknown) => (typeof value === "string" ? value : undefined);
    return {
      kind: "pdf",
      pages,
      pagePreviews,
      width: firstWidth,
      height: firstHeight,
      title: asText(info.Title),
      author: asText(info.Author),
      producer: asText(info.Producer),
      creator: asText(info.Creator),
      version: asText(info.PDFFormatVersion),
      encrypted: Boolean(info.IsEncrypted),
    };
  } finally {
    await destroyPdfDocument(doc);
  }
}

export async function extractPdfPagesText(fileOrBytes: File | ArrayBuffer | Uint8Array, onPage?: (page: number, total: number) => void) {
  const bytes = fileOrBytes instanceof Blob ? await fileOrBytes.arrayBuffer() : fileOrBytes;
  const doc = await loadPdfDocument(bytes);
  const total = doc.numPages as number;
  const pages: { page: number; text: string; lines: string[] }[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      type TextItem = { str?: string; transform?: number[]; hasEOL?: boolean; width?: number };
      const items = (content.items as TextItem[]).filter((item) => typeof item.str === "string");
      const rows: { y: number; items: { x: number; str: string }[] }[] = [];
      for (const item of items) {
        const str = (item.str ?? "").replace(/\s+/g, " ");
        if (!str.trim()) continue;
        const x = item.transform?.[4] ?? 0;
        const y = item.transform?.[5] ?? 0;
        let row = rows.find((entry) => Math.abs(entry.y - y) < 2.4);
        if (!row) {
          row = { y, items: [] };
          rows.push(row);
        }
        row.items.push({ x, str });
      }
      rows.sort((a, b) => b.y - a.y);
      const lines = rows
        .map((row) => {
          row.items.sort((a, b) => a.x - b.x);
          const parts: string[] = [];
          let previousEnd: number | null = null;
          for (const item of row.items) {
            if (previousEnd !== null && item.x - previousEnd > 14) parts.push("  ");
            else if (parts.length) parts.push(" ");
            parts.push(item.str);
            previousEnd = item.x + item.str.length * 4.6;
          }
          return parts.join("").replace(/\s+$/g, "");
        })
        .filter((line) => line.trim().length > 0);
      let text = "";
      let previousY: number | null = null;
      let previousRawY: number | null = null;
      rows.forEach((row, index) => {
        const gap = previousY === null ? 0 : previousY - row.y;
        if (index > 0 && gap > 22) text += "\n";
        text += lines[index] + "\n";
        previousY = row.y;
        previousRawY = row.y;
      });
      void previousRawY;
      pages.push({ page: pageNumber, text: text.trim(), lines });
      onPage?.(pageNumber, total);
    }
    return pages;
  } finally {
    await destroyPdfDocument(doc);
  }
}

export async function renderPdfBlobPageToDataUrl(blob: Blob, pageNumber = 1, maxWidth = 1200, mime = "image/jpeg", quality = 0.86): Promise<string> {
  const doc = await loadPdfDocument(await blob.arrayBuffer());
  try {
    return await renderPageDataUrl(doc, pageNumber, { maxWidth, maxPixels: 2_400_000, mime, quality });
  } finally {
    await destroyPdfDocument(doc);
  }
}
