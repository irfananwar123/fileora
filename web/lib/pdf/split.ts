import JSZip from "jszip";
import {
  bytesToBlob,
  extractPdfPages,
  getPdfLib,
  parsePageRanges,
  type ProgressFn,
} from "@/lib/pdf/engine";
import {
  canvasToBlob,
  destroyPdfDocument,
  loadPdfDocument,
  renderPageToCanvas,
} from "@/lib/pdf/pdfjs";
import type { ResultFile } from "@/lib/types";

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "fileora";
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** Each comma/newline separated token becomes one output PDF, e.g. "1-2, 3-5". */
export function parseSplitGroups(spec: string, total: number): number[][] {
  if (!spec.trim()) return Array.from({ length: total }, (_, index) => [index + 1]);
  const groups: number[][] = [];
  for (const raw of spec.split(/[,\n;]+/)) {
    const token = raw.trim();
    if (!token) continue;
    const pages = parsePageRanges(token, total).map((index) => index + 1);
    if (pages.length) groups.push(pages);
  }
  if (!groups.length) throw new Error("Enter at least one page or range to split.");
  return groups;
}

export async function splitPdfGroups(
  file: File,
  groups: number[][],
  report?: ProgressFn,
): Promise<ResultFile> {
  const { PDFDocument } = await getPdfLib();
  const sourceBytes = new Uint8Array(await file.arrayBuffer());
  if (groups.length === 1) {
    report?.(40, "Extracting selected pages", `${groups[0].length} page(s)`);
    const result = await extractPdfPages(file, groups[0].join(","));
    report?.(96, "Writing PDF");
    return result;
  }
  const zip = new JSZip();
  for (let index = 0; index < groups.length; index += 1) {
    report?.(8 + Math.round((index / groups.length) * 82), "Cutting pages", `Part ${index + 1} of ${groups.length}`);
    const source = await PDFDocument.load(sourceBytes.slice(), { ignoreEncryption: true });
    const output = await PDFDocument.create();
    const valid = groups[index].filter((page) => page >= 1 && page <= source.getPageCount()).map((page) => page - 1);
    if (!valid.length) throw new Error(`Part ${index + 1} has no valid pages.`);
    const copied = await output.copyPages(source, valid);
    copied.forEach((page) => output.addPage(page));
    const bytes = await output.save({ useObjectStreams: true });
    zip.file(`${baseName(file.name)}-part-${pad(index + 1)}.pdf`, bytes);
  }
  report?.(92, "Packing ZIP archive", `${groups.length} PDF parts`);
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  return {
    name: `${baseName(file.name)}-split.zip`,
    blob,
    size: blob.size,
    mime: "application/zip",
    meta: { parts: groups.length, sourcePages: groups.reduce((sum, group) => sum + group.length, 0) },
  };
}

export function groupsEvery(total: number, every: number): number[][] {
  const step = Math.max(1, Math.floor(every));
  const groups: number[][] = [];
  for (let page = 1; page <= total; page += step) {
    const group: number[] = [];
    for (let offset = 0; offset < step && page + offset <= total; offset += 1) group.push(page + offset);
    groups.push(group);
  }
  return groups;
}

export async function splitPdfBySize(
  file: File,
  sizeMb: number,
  report?: ProgressFn,
): Promise<{ groups: number[][]; result: ResultFile }> {
  const target = Math.max(0.1, sizeMb) * 1024 * 1024;
  const doc = await loadPdfDocument(await file.arrayBuffer());
  let total = 0;
  const weights: number[] = [];
  try {
    total = doc.numPages as number;
    for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
      report?.(4 + Math.round((pageNumber / total) * 50), "Estimating page weights", `Page ${pageNumber} of ${total}`);
      const { canvas } = await renderPageToCanvas(doc, pageNumber, { maxWidth: 420, maxPixels: 300_000 });
      const jpeg = await canvasToBlob(canvas, "image/jpeg", 0.55);
      weights.push(Math.max(1200, jpeg.size));
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    await destroyPdfDocument(doc);
  }
  // Blend page weights with the original PDF size so chunks track real compressed sizes.
  const weightSum = weights.reduce((sum, value) => sum + value, 0) || 1;
  const scale = file.size / weightSum;
  const scaled = weights.map((value) => value * scale);
  const groups: number[][] = [];
  let current: number[] = [];
  let currentBytes = 0;
  scaled.forEach((bytes, index) => {
    if (current.length && currentBytes + bytes > target) {
      groups.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(index + 1);
    currentBytes += bytes;
  });
  if (current.length) groups.push(current);
  report?.(58, "Cutting by target size", `${groups.length} part(s) near ${sizeMb} MB`);
  const result = await splitPdfGroups(file, groups, (percent, label, detail) => report?.(58 + Math.round(percent * 0.4), label, detail));
  return { groups, result };
}

type PdfImageObject = {
  width?: number;
  height?: number;
  kind?: number;
  data?: Uint8ClampedArray | Uint8Array;
};

function getPdfObject(page: any, id: string): Promise<unknown> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: unknown) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    try {
      const existing = page.objs.get(id);
      if (existing) {
        finish(existing);
        return;
      }
    } catch {
      /* not resolved yet — fall through to callback form */
    }
    try {
      page.objs.get(id, (value: unknown) => finish(value), () => finish(null));
    } catch {
      finish(null);
    }
    setTimeout(() => finish(null), 1500);
  });
}

function imageDataToCanvas(obj: PdfImageObject): HTMLCanvasElement | null {
  const width = obj.width ?? 0;
  const height = obj.height ?? 0;
  if (!width || !height || !obj.data) return null;
  if (obj.data instanceof ImageBitmap) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")?.drawImage(obj.data, 0, 0);
    return canvas;
  }
  if (obj.data instanceof HTMLCanvasElement) return obj.data;
  const data = obj.data;
  if (!(data instanceof Uint8ClampedArray) && !(data instanceof Uint8Array)) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const image = context.createImageData(width, height);
  const target = image.data;
  if (data.length >= width * height * 4) {
    target.set(data.subarray(0, width * height * 4));
  } else if (data.length >= width * height * 3) {
    for (let i = 0, j = 0; i < width * height; i += 1, j += 3) {
      target[i * 4] = data[j];
      target[i * 4 + 1] = data[j + 1];
      target[i * 4 + 2] = data[j + 2];
      target[i * 4 + 3] = 255;
    }
  } else if (data.length >= width * height) {
    for (let i = 0; i < width * height; i += 1) {
      const value = data[i];
      target[i * 4] = value;
      target[i * 4 + 1] = value;
      target[i * 4 + 2] = value;
      target[i * 4 + 3] = 255;
    }
  } else {
    return null;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

export async function extractPdfImages(file: File, report?: ProgressFn): Promise<ResultFile> {
  const zip = new JSZip();
  const doc = await loadPdfDocument(await file.arrayBuffer());
  let count = 0;
  try {
    const { OPS } = await import("pdfjs-dist");
    const total = doc.numPages as number;
    for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
      report?.(6 + Math.round((pageNumber / total) * 78), "Extracting embedded images", `Scanning page ${pageNumber} of ${total}`);
      const page = await doc.getPage(pageNumber);
      const ops = await page.getOperatorList();
      const imageIds: string[] = [];
      for (let index = 0; index < ops.fnArray.length; index += 1) {
        const fn = ops.fnArray[index];
        if (fn === OPS.paintImageXObject || fn === OPS.paintImageMaskXObject || fn === OPS.paintInlineImageXObject) {
          const first = ops.argsArray[index]?.[0];
          if (typeof first === "string" && !imageIds.includes(first)) imageIds.push(first);
        }
      }
      for (const id of imageIds) {
        report?.(18 + Math.round((pageNumber / total) * 66), "Decoding embedded image", `Page ${pageNumber}`);
        const obj = (await getPdfObject(page, id)) as PdfImageObject | null;
        if (!obj || typeof obj !== "object") continue;
        const width = obj.width ?? 0;
        const height = obj.height ?? 0;
        if (width < 48 || height < 48) continue;
        const canvas = imageDataToCanvas(obj);
        if (!canvas) continue;
        const blob = await canvasToBlob(canvas, "image/png");
        count += 1;
        zip.file(`page-${pad(pageNumber)}-image-${pad(count)}.png`, blob);
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    if (!count) {
      report?.(84, "No embedded rasters found", "Rendering page images instead");
      for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
        const { canvas } = await renderPageToCanvas(doc, pageNumber, { maxWidth: 1400, maxPixels: 3_500_000 });
        const blob = await canvasToBlob(canvas, "image/png");
        count += 1;
        zip.file(`page-${pad(pageNumber)}.png`, blob);
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  } finally {
    await destroyPdfDocument(doc);
  }
  report?.(92, "Packing image archive", `${count} image${count === 1 ? "" : "s"}`);
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  return {
    name: `${baseName(file.name)}-images.zip`,
    blob,
    size: blob.size,
    mime: "application/zip",
    meta: { images: count, kind: "extracted images" },
  };
}

export function pageNumbersFromRanges(spec: string, total: number): number[] {
  return parsePageRanges(spec, total).map((index) => index + 1);
}

/** Turn cut boundaries ("cut after page N") into split groups. */
export function groupsFromCuts(cuts: number[], total: number): number[][] {
  const clean = Array.from(new Set(cuts.filter((page) => page >= 1 && page < total))).sort((a, b) => a - b);
  const groups: number[][] = [];
  let start = 1;
  for (const cut of clean) {
    const group: number[] = [];
    for (let page = start; page <= cut; page += 1) group.push(page);
    if (group.length) groups.push(group);
    start = cut + 1;
  }
  const tail: number[] = [];
  for (let page = start; page <= total; page += 1) tail.push(page);
  if (tail.length) groups.push(tail);
  return groups;
}

export function pdfBlobToFile(blob: Blob, name: string): File {
  return new File([blob], name, { type: blob.type || "application/pdf" });
}

export { bytesToBlob };
