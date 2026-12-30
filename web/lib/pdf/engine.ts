import JSZip from "jszip";
import {
  canvasToBlob,
  destroyPdfDocument,
  extractPdfPagesText,
  getPdfPreview,
  loadPdfDocument,
  renderPageToCanvas,
} from "@/lib/pdf/pdfjs";
import type { FilePreview, PageText, ResultFile } from "@/lib/types";
import { mimeForExtension, withExtension } from "@/lib/client/fileStore";
import { extractTableRows, rowsToCsv } from "@/lib/pdf/summary";
import { extensionOf } from "@/lib/tools";

/* ------------------------------- primitives ------------------------------- */

export type ProgressFn = (percent: number, label?: string, detail?: string) => void;

type PdfLib = typeof import("pdf-lib");

let pdfLibPromise: Promise<PdfLib> | null = null;
export async function getPdfLib(): Promise<PdfLib> {
  if (!pdfLibPromise) pdfLibPromise = import("pdf-lib");
  return pdfLibPromise;
}

function exactBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export function bytesToBlob(bytes: Uint8Array, mime: string): Blob {
  return new Blob([exactBytes(bytes)], { type: mime });
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "file";
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/* ------------------------------- page ranges ------------------------------ */

export function parsePageRanges(spec: string | undefined | null, total: number): number[] {
  if (!spec || !spec.trim()) return Array.from({ length: total }, (_, index) => index);
  const selected: number[] = [];
  const seen = new Set<number>();
  const tokens = spec.split(/[,\s]+/).map((token) => token.trim()).filter(Boolean);
  if (!tokens.length) return Array.from({ length: total }, (_, index) => index);
  for (const token of tokens) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token);
    if (!match) throw new Error(`“${token}” is not a valid page or range. Use formats like 1,3-5.`);
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start < 1 || end < 1 || start > total || end > total) throw new Error(`Page ${token} is outside this document (1–${total}).`);
    const step = start <= end ? 1 : -1;
    for (let page = start; step > 0 ? page <= end : page >= end; page += step) {
      const index = page - 1;
      if (!seen.has(index)) {
        seen.add(index);
        selected.push(index);
      }
    }
  }
  if (!selected.length) throw new Error("Select at least one page.");
  return selected;
}

/* --------------------------------- PDF ops -------------------------------- */

export async function mergePdfs(
  files: File[],
  rangesByFile: (string | undefined)[] = [],
  report?: ProgressFn,
): Promise<ResultFile> {
  if (files.length < 2) throw new Error("Add at least two PDF files to merge.");
  const { PDFDocument } = await getPdfLib();
  const merged = await PDFDocument.create();
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    report?.(5 + Math.round((index / files.length) * 75), "Stitching documents", file.name);
    const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    const indices = parsePageRanges(rangesByFile[index], source.getPageCount());
    const copied = await merged.copyPages(source, indices);
    copied.forEach((page) => merged.addPage(page));
  }
  merged.setTitle("Merged with File to PDF Studio");
  merged.setCreator("File to PDF Studio");
  merged.setProducer("File to PDF Studio (pdf-lib)");
  report?.(88, "Writing bookmarks & page tree");
  const bytes = await merged.save({ useObjectStreams: true });
  const pageCount = merged.getPageCount();
  return {
    name: `merged-${baseName(files[0].name)}.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { pages: pageCount, sources: files.length },
  };
}

export async function extractPdfPages(file: File, pageSpec: string): Promise<ResultFile> {
  const { PDFDocument } = await getPdfLib();
  const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const indices = parsePageRanges(pageSpec, source.getPageCount());
  const output = await PDFDocument.create();
  const copied = await output.copyPages(source, indices);
  copied.forEach((page) => output.addPage(page));
  const bytes = await output.save({ useObjectStreams: true });
  return {
    name: `${baseName(file.name)}-extracted.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { pages: indices.length, kept: indices.map((index) => index + 1).join(", ") },
  };
}

export async function rotatePdf(file: File, angle: number, pageSpec = ""): Promise<ResultFile> {
  const { PDFDocument, degrees } = await getPdfLib();
  const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const indices = parsePageRanges(pageSpec, source.getPageCount());
  const pages = source.getPages();
  const normalized = ((Math.round(angle) % 360) + 360) % 360;
  if (![0, 90, 180, 270].includes(normalized)) throw new Error("Choose a rotation of 90°, 180° or 270°.");
  for (const index of indices) {
    const current = pages[index].getRotation().angle;
    pages[index].setRotation(degrees((current + normalized) % 360));
  }
  const bytes = await source.save({ useObjectStreams: true });
  return {
    name: `${baseName(file.name)}-rotated.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { pages: source.getPageCount(), rotated: indices.length, angle: normalized },
  };
}

export async function addPageNumbers(file: File, fontSize = 11, startNumber = 1): Promise<ResultFile> {
  const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
  const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const font = await source.embedFont(StandardFonts.Helvetica);
  const size = Math.max(7, Math.min(28, fontSize));
  const pages = source.getPages();
  pages.forEach((page, index) => {
    const text = String(startNumber + index);
    const width = font.widthOfTextAtSize(text, size);
    const { width: pageWidth, height: pageHeight } = page.getSize();
    page.drawText(text, {
      x: (pageWidth - width) / 2,
      y: Math.max(14, pageHeight * 0.045),
      size,
      font,
      color: rgb(0.08, 0.08, 0.08),
    });
  });
  const bytes = await source.save({ useObjectStreams: true });
  return {
    name: `${baseName(file.name)}-numbered.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { pages: pages.length, start: startNumber },
  };
}

export type CompressPreset = "email" | "balanced" | "print" | "extreme" | "custom";

export const COMPRESS_PRESETS: Record<Exclude<CompressPreset, "custom">, { label: string; description: string; dpi: number; quality: number }> = {
  email: { label: "Email ready", description: "< 2 MB friendly", dpi: 96, quality: 62 },
  balanced: { label: "Balanced web", description: "Crisp pages, smaller file", dpi: 132, quality: 74 },
  print: { label: "Print HD", description: "High fidelity images", dpi: 200, quality: 88 },
  extreme: { label: "Extreme shrink", description: "Smallest possible", dpi: 72, quality: 44 },
};

export async function compressPdf(
  file: File,
  options: { preset?: CompressPreset; dpi?: number; quality?: number },
  report?: ProgressFn,
): Promise<ResultFile> {
  const preset = options.preset ?? "balanced";
  const tuning = preset === "custom" ? { dpi: options.dpi ?? 132, quality: options.quality ?? 74 } : COMPRESS_PRESETS[preset];
  const dpi = Math.max(48, Math.min(300, tuning.dpi));
  const quality = Math.max(20, Math.min(95, tuning.quality));
  const originalBytes = new Uint8Array(await file.arrayBuffer());
  const { PDFDocument } = await getPdfLib();

  report?.(8, "Reading document", `${(originalBytes.byteLength / 1024).toFixed(1)} KB source`);

  let resaved: Uint8Array | null = null;
  try {
    const copy = await PDFDocument.load(exactBytes(originalBytes), { ignoreEncryption: true });
    report?.(16, "Optimising object streams", "Lossless structural pass");
    const saved = await copy.save({ useObjectStreams: true, objectsPerTick: 120 });
    resaved = saved;
  } catch {
    resaved = null;
  }

  let raster: Uint8Array | null = null;
  let pages = 0;
  const sourceDoc = await loadPdfDocument(originalBytes);
  try {
    pages = sourceDoc.numPages as number;
    const output = await PDFDocument.create();
    for (let pageNumber = 1; pageNumber <= pages; pageNumber += 1) {
      const page = await sourceDoc.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const maxPixels = 4_500_000;
      let factor = dpi / 72;
      if (base.width * base.height * factor * factor > maxPixels) {
        factor = Math.sqrt(maxPixels / (base.width * base.height));
      }
      const viewport = page.getViewport({ scale: factor });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      await page.render({ canvas, viewport }).promise;
      const jpeg = await canvasToBlob(canvas, "image/jpeg", quality / 100);
      const image = await output.embedJpg(new Uint8Array(await jpeg.arrayBuffer()));
      const target = output.addPage([base.width, base.height]);
      target.drawImage(image, { x: 0, y: 0, width: base.width, height: base.height });
      canvas.width = 0;
      canvas.height = 0;
      report?.(18 + Math.round((pageNumber / pages) * 62), "Recompressing page images", `Page ${pageNumber} of ${pages} at ${Math.round(dpi)} DPI`);
    }
    report?.(86, "Packing optimised PDF", "Rebuilding page tree");
    raster = await output.save({ useObjectStreams: true, objectsPerTick: 120 });
  } catch (error) {
    if (!resaved) throw error;
    raster = null;
  } finally {
    await destroyPdfDocument(sourceDoc);
  }

  const candidates: { bytes: Uint8Array; method: string }[] = [{ bytes: originalBytes, method: "kept original" }];
  if (resaved && resaved.byteLength < originalBytes.byteLength) candidates.push({ bytes: resaved, method: "lossless structural compression" });
  if (raster && raster.byteLength < originalBytes.byteLength) candidates.push({ bytes: raster, method: `page recompression at ${Math.round(dpi)} DPI` });
  candidates.sort((a, b) => a.bytes.byteLength - b.bytes.byteLength);
  const best = candidates[0];
  report?.(98, "Verifying output", best.method);
  return {
    name: `${baseName(file.name)}-compressed.pdf`,
    blob: bytesToBlob(best.bytes, "application/pdf"),
    size: best.bytes.byteLength,
    mime: "application/pdf",
    meta: {
      originalBytes: originalBytes.byteLength,
      method: best.method,
      dpi: Math.round(dpi),
      quality,
      pages,
      savedPercent: Math.max(0, Math.round((1 - best.bytes.byteLength / originalBytes.byteLength) * 100)),
    },
  };
}

export async function renderCompressedPreviewDataUrl(
  file: File,
  options: { preset?: CompressPreset; dpi?: number; quality?: number },
  pageNumber = 1,
): Promise<string> {
  const preset = options.preset ?? "balanced";
  const tuning = preset === "custom" ? { dpi: options.dpi ?? 132, quality: options.quality ?? 74 } : COMPRESS_PRESETS[preset];
  const doc = await loadPdfDocument(await file.arrayBuffer());
  try {
    const maxWidth = Math.max(420, Math.min(1300, (tuning.dpi / 72) * 612));
    const { canvas } = await renderPageToCanvas(doc, pageNumber, { maxWidth, maxPixels: 2_000_000 });
    return canvas.toDataURL("image/jpeg", Math.max(0.25, tuning.quality / 100));
  } finally {
    await destroyPdfDocument(doc);
  }
}

export async function pdfToImages(
  file: File,
  format: "png" | "jpg",
  options: { dpi?: number; quality?: number } = {},
  report?: ProgressFn,
): Promise<ResultFile> {
  const dpi = Math.max(48, Math.min(300, options.dpi ?? 150));
  const quality = Math.max(30, Math.min(98, options.quality ?? 86)) / 100;
  const zip = new JSZip();
  const doc = await loadPdfDocument(await file.arrayBuffer());
  try {
    const pages = doc.numPages as number;
    for (let pageNumber = 1; pageNumber <= pages; pageNumber += 1) {
      report?.(5 + Math.round((pageNumber / pages) * 82), `Rendering page ${pageNumber}`, `${dpi} DPI ${format.toUpperCase()}`);
      const page = await doc.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      let scale = dpi / 72;
      const maxPixels = 14_000_000;
      if (base.width * base.height * scale * scale > maxPixels) scale = Math.sqrt(maxPixels / (base.width * base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      await page.render({ canvas, viewport }).promise;
      const blob = await canvasToBlob(canvas, format === "png" ? "image/png" : "image/jpeg", quality);
      zip.file(`page-${String(pageNumber).padStart(2, "0")}.${format}`, blob);
      canvas.width = 0;
      canvas.height = 0;
    }
    report?.(92, "Building image archive", `${pages} page${pages === 1 ? "" : "s"}`);
    const archive = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
    return {
      name: `${baseName(file.name)}-${format}.zip`,
      blob: archive,
      size: archive.size,
      mime: "application/zip",
      meta: { pages, format: format.toUpperCase(), dpi, zipEntries: pages },
    };
  } finally {
    await destroyPdfDocument(doc);
  }
}

export async function pdfToText(file: File, report?: ProgressFn): Promise<ResultFile> {
  const pages = await extractPdfPagesText(file, (page, total) => report?.(10 + Math.round((page / total) * 75), "Extracting text", `Page ${page} of ${total}`));
  const text = pages.map((page) => `--- Page ${page.page} ---\n${page.text}`).join("\n\n");
  report?.(92, "Formatting text", `${pages.length} pages`);
  return {
    name: `${baseName(file.name)}.txt`,
    blob: new Blob([text], { type: "text/plain;charset=utf-8" }),
    size: new Blob([text]).size,
    mime: "text/plain",
    textPreview: text.slice(0, 4000),
    meta: { pages: pages.length, characters: text.length },
  };
}

/* --------------------------- Office / text engine -------------------------- */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell.length || row.length) {
    row.push(cell.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((value) => value.length > 0));
}

function columnName(index: number): string {
  let value = index + 1;
  let name = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function columnIndexFromRef(ref: string): number {
  const letters = (ref.match(/[A-Z]+/i)?.[0] ?? "A").toUpperCase();
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return Math.max(0, index - 1);
}

export async function csvToXlsx(file: File, sheetName = "Sheet1"): Promise<ResultFile> {
  const rows = parseCsv(await file.text());
  if (!rows.length) throw new Error("This CSV is empty.");
  const safeSheet = (sheetName || "Sheet1").replace(/[\\/?*[\]:]/g, "").slice(0, 31) || "Sheet1";
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(safeSheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  );
  zip.file(
    "xl/styles.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`,
  );
  const rowXml = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((value, colIndex) => {
          const ref = `${columnName(colIndex)}${rowIndex + 1}`;
          if (value !== "" && /^-?\d+(\.\d+)?$/.test(value.trim())) {
            return `<c r="${ref}"><v>${value.trim()}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
        })
        .join("");
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join("");
  zip.file(
    "xl/worksheets/sheet1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`,
  );
  const blob = await zip.generateAsync({ type: "blob", mimeType: mimeForExtension(".xlsx") });
  return {
    name: `${baseName(file.name)}.xlsx`,
    blob,
    size: blob.size,
    mime: mimeForExtension(".xlsx"),
    meta: { rows: rows.length, columns: Math.max(...rows.map((row) => row.length)), sheet: safeSheet },
  };
}

function localName(element: Element): string {
  return element.localName || element.nodeName.split(":").pop() || element.nodeName;
}

function firstByLocalName(root: Document | Element, name: string): Element | undefined {
  const elements = Array.from(root.getElementsByTagName("*"));
  return elements.find((element) => localName(element) === name);
}

function allByLocalName(root: Document | Element, name: string): Element[] {
  return Array.from(root.getElementsByTagName("*")).filter((element) => localName(element) === name);
}

function attrByLocalName(element: Element, name: string): string {
  for (const attr of Array.from(element.attributes)) {
    if (attr.localName === name || attr.name.endsWith(`:${name}`)) return attr.value;
  }
  return "";
}

function xmlText(element: Element | undefined): string {
  if (!element) return "";
  const texts = allByLocalName(element, "t").map((node) => node.textContent ?? "");
  return texts.length ? texts.join("") : element.textContent ?? "";
}

export async function xlsxToCsv(file: File, sheetIndex = 1): Promise<ResultFile> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const workbook = zip.file("xl/workbook.xml");
  if (!workbook) throw new Error("This XLSX file has no workbook.xml.");
  const workbookDoc = new DOMParser().parseFromString(await workbook.async("text"), "application/xml");
  const sheets = allByLocalName(workbookDoc, "sheet");
  if (!sheets.length) throw new Error("This spreadsheet contains no sheets.");
  const index = Math.max(0, Math.min(sheets.length - 1, Math.floor(sheetIndex) - 1));
  const sheet = sheets[index];
  const relationId = attrByLocalName(sheet, "id");
  let target = `worksheets/sheet${index + 1}.xml`;
  const relsFile = zip.file("xl/_rels/workbook.xml.rels");
  if (relsFile) {
    const relsDoc = new DOMParser().parseFromString(await relsFile.async("text"), "application/xml");
    const relationship = allByLocalName(relsDoc, "Relationship").find((element) => attrByLocalName(element, "Id") === relationId);
    if (relationship) target = attrByLocalName(relationship, "Target");
  }
  const sheetPath = target.startsWith("/") ? target.slice(1) : target.startsWith("xl/") ? target : `xl/${target}`;
  const sheetFile = zip.file(sheetPath) ?? zip.file(target);
  if (!sheetFile) throw new Error("The requested worksheet could not be found.");
  const sheetDoc = new DOMParser().parseFromString(await sheetFile.async("text"), "application/xml");

  let shared: string[] = [];
  const sharedFile = zip.file("xl/sharedStrings.xml");
  if (sharedFile) {
    const sharedDoc = new DOMParser().parseFromString(await sharedFile.async("text"), "application/xml");
    shared = allByLocalName(sharedDoc, "si").map((item) => xmlText(item));
  }

  const rows: string[][] = [];
  for (const rowEl of allByLocalName(sheetDoc, "row")) {
    const values: string[] = [];
    let nextCol = 0;
    for (const cell of allByLocalName(rowEl, "c")) {
      const ref = attrByLocalName(cell, "r");
      const col = ref ? columnIndexFromRef(ref) : nextCol;
      nextCol = col + 1;
      const type = attrByLocalName(cell, "t");
      let value = "";
      if (type === "inlineStr") {
        value = xmlText(cell);
      } else {
        const v = firstByLocalName(cell, "v")?.textContent ?? "";
        if (type === "s") value = shared[Number(v)] ?? "";
        else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
        else value = v;
      }
      values[col] = value;
    }
    rows.push(Array.from({ length: Math.max(values.length, 1) }, (_, i) => values[i] ?? ""));
  }
  if (!rows.length) throw new Error("The selected worksheet is empty.");
  const csv = rows.map((row) => row.map((value) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)).join(",")).join("\r\n");
  return {
    name: `${baseName(file.name)}-${(attrByLocalName(sheet, "name") || `sheet${index + 1}`).replace(/[^a-z0-9_-]+/gi, "-")}.csv`,
    blob: new Blob([csv], { type: "text/csv;charset=utf-8" }),
    size: new Blob([csv]).size,
    mime: "text/csv",
    textPreview: csv.slice(0, 3000),
    meta: { rows: rows.length, sheet: attrByLocalName(sheet, "name") || String(index + 1) },
  };
}

export type TextDocBlock = {
  kind: "title" | "h2" | "p" | "bullet" | "table" | "spacer" | "pagebreak";
  text?: string;
  rows?: string[][];
};

export function plainTextToBlocks(text: string): TextDocBlock[] {
  const blocks: TextDocBlock[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (blocks[blocks.length - 1]?.kind !== "spacer") blocks.push({ kind: "spacer" });
      continue;
    }
    if (/^#\s+/.test(line)) blocks.push({ kind: "title", text: line.replace(/^#\s+/, "") });
    else if (/^#{2,6}\s+/.test(line)) blocks.push({ kind: "h2", text: line.replace(/^#{2,6}\s+/, "") });
    else if (/^[-*•]\s+/.test(line)) blocks.push({ kind: "bullet", text: line.replace(/^[-*•]\s+/, "") });
    else blocks.push({ kind: "p", text: line });
  }
  return blocks.length ? blocks : [{ kind: "p", text: "" }];
}

export async function buildPdfFromBlocks(blocks: TextDocBlock[], title = "File to PDF document"): Promise<{ bytes: Uint8Array; pages: number }> {
  const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator("File to PDF Studio");
  doc.setProducer("File to PDF Studio (pdf-lib)");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 52;
  const maxWidth = pageWidth - margin * 2;
  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;
  const ink = rgb(0.07, 0.07, 0.07);
  const muted = rgb(0.33, 0.33, 0.33);

  const newPage = () => {
    page = doc.addPage([pageWidth, pageHeight]);
    y = pageHeight - margin;
  };
  const ensure = (height: number) => {
    if (y - height < margin) newPage();
  };
  const wrap = (text: string, font: any, size: number, width: number): string[] => {
    const output: string[] = [];
    const paragraphs = text.replace(/\t/g, "    ").split(/\n/);
    for (const paragraph of paragraphs) {
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (!words.length) {
        output.push("");
        continue;
      }
      let current = "";
      for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= width) {
          current = candidate;
        } else {
          if (current) output.push(current);
          let rest = word;
          while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
            let cut = rest.length;
            while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut -= 1;
            output.push(rest.slice(0, cut));
            rest = rest.slice(cut);
          }
          current = rest;
        }
      }
      if (current) output.push(current);
    }
    return output;
  };

  for (const block of blocks) {
    if (block.kind === "pagebreak") {
      newPage();
      continue;
    }
    if (block.kind === "spacer") {
      y -= 8;
      continue;
    }
    if (block.kind === "table" && block.rows?.length) {
      const columns = Math.max(1, ...block.rows.map((row) => row.length));
      const columnWidth = maxWidth / columns;
      const font = regular;
      const size = Math.min(9.5, Math.max(6.5, 9.5 - Math.max(0, columns - 4) * 0.6));
      const lineHeight = size * 1.35;
      for (let rowIndex = 0; rowIndex < block.rows.length; rowIndex += 1) {
        const row = block.rows[rowIndex];
        const wrappedCells = Array.from({ length: columns }, (_, col) => {
          const text = row[col] ?? "";
          const maxChars = Math.max(3, Math.floor(columnWidth / (size * 0.52)));
          return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
        });
        const rowHeight = lineHeight + 9;
        ensure(rowHeight + 4);
        const top = y;
        if (rowIndex === 0) {
          page.drawRectangle({ x: margin, y: top - rowHeight, width: maxWidth, height: rowHeight, color: rgb(0.925, 0.894, 0.831) });
        }
        page.drawRectangle({ x: margin, y: top - rowHeight, width: maxWidth, height: rowHeight, borderColor: rgb(0.7, 0.68, 0.63), borderWidth: 0.6 });
        for (let col = 0; col < columns; col += 1) {
          if (col > 0) {
            page.drawLine({
              start: { x: margin + col * columnWidth, y: top },
              end: { x: margin + col * columnWidth, y: top - rowHeight },
              color: rgb(0.78, 0.76, 0.72),
              thickness: 0.4,
            });
          }
          page.drawText(wrappedCells[col], {
            x: margin + col * columnWidth + 5,
            y: top - rowHeight + 8,
            size,
            font: rowIndex === 0 ? bold : font,
            color: ink,
          });
        }
        y -= rowHeight;
      }
      y -= 8;
      continue;
    }
    const kind = block.kind;
    const text = block.text ?? "";
    if (!text.trim()) {
      y -= 6;
      continue;
    }
    const font = kind === "title" || kind === "h2" ? bold : regular;
    const size = kind === "title" ? 22 : kind === "h2" ? 14 : 10.5;
    const lineHeight = size * 1.42;
    const indent = kind === "bullet" ? 14 : 0;
    const lines = wrap(text, font, size, maxWidth - indent);
    const spaceBefore = kind === "title" ? 4 : kind === "h2" ? 8 : 0;
    const spaceAfter = kind === "title" ? 10 : kind === "h2" ? 5 : 3;
    y -= spaceBefore;
    lines.forEach((line, index) => {
      ensure(lineHeight);
      if (kind === "bullet" && index === 0) {
        page.drawText("•", { x: margin, y, size, font: bold, color: ink });
      }
      page.drawText(line, { x: margin + indent, y, size, font, color: kind === "p" || kind === "bullet" ? ink : ink });
      y -= lineHeight;
    });
    y -= spaceAfter;
    if (kind === "title") {
      page.drawLine({ start: { x: margin, y: y + 4 }, end: { x: pageWidth - margin, y: y + 4 }, color: rgb(0.25, 0.25, 0.25), thickness: 0.8 });
      y -= 2;
    }
  }
  void muted;
  const bytes = await doc.save({ useObjectStreams: true });
  return { bytes, pages: doc.getPageCount() };
}

export async function txtToPdf(file: File): Promise<ResultFile> {
  const text = await file.text();
  const { bytes, pages } = await buildPdfFromBlocks(plainTextToBlocks(text), baseName(file.name));
  return {
    name: `${baseName(file.name)}.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { pages },
  };
}

export function blocksToPlainText(blocks: TextDocBlock[]): string {
  const lines: string[] = [];
  for (const block of blocks) {
    if (block.kind === "table" && block.rows) {
      block.rows.forEach((row) => lines.push(row.join("\t")));
      lines.push("");
    } else if (block.text !== undefined) {
      if (block.kind === "title") lines.push(`# ${block.text}`);
      else if (block.kind === "h2") lines.push(`## ${block.text}`);
      else if (block.kind === "bullet") lines.push(`- ${block.text}`);
      else if (block.kind === "p") lines.push(block.text);
      if (block.kind === "p" || block.kind === "title" || block.kind === "h2") {
        // Each source paragraph stays on its own line; blank spacers are preserved below.
      }
    } else if (block.kind === "spacer") {
      lines.push("");
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function parseDocx(file: File): Promise<{ blocks: TextDocBlock[]; text: string }> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const documentFile = zip.file("word/document.xml");
  if (!documentFile) throw new Error("This does not look like a valid DOCX document.");
  const xml = await documentFile.async("text");
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  const body = allByLocalName(parsed, "body")[0];
  if (!body) throw new Error("This Word document has no body content.");
  const blocks: TextDocBlock[] = [];
  for (const child of Array.from(body.children)) {
    const name = localName(child);
    if (name === "p") {
      const text = allByLocalName(child, "t")
        .map((node) => node.textContent ?? "")
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      const style = attrByLocalName(allByLocalName(child, "pStyle")[0] ?? child, "val").toLowerCase();
      if (!text) {
        blocks.push({ kind: "spacer" });
      } else if (style.includes("title")) {
        blocks.push({ kind: "title", text });
      } else if (style.includes("heading") || style.includes("subtitle")) {
        blocks.push({ kind: "h2", text });
      } else {
        const numbering = allByLocalName(child, "numPr").length > 0;
        blocks.push({ kind: numbering ? "bullet" : "p", text });
      }
    } else if (name === "tbl") {
      const rows: string[][] = [];
      for (const row of allByLocalName(child, "tr")) {
        const cells = allByLocalName(row, "tc").map((cell) =>
          allByLocalName(cell, "t")
            .map((node) => node.textContent ?? "")
            .join(" ")
            .replace(/\s+/g, " ")
            .trim(),
        );
        if (cells.length) rows.push(cells);
      }
      if (rows.length) blocks.push({ kind: "table", rows });
    }
  }
  const text = blocksToPlainText(blocks);
  return { blocks, text };
}

export async function docxToText(file: File): Promise<ResultFile> {
  const { text } = await parseDocx(file);
  return {
    name: `${baseName(file.name)}.txt`,
    blob: new Blob([text], { type: "text/plain;charset=utf-8" }),
    size: new Blob([text]).size,
    mime: "text/plain",
    textPreview: text.slice(0, 4000),
    meta: { characters: text.length },
  };
}

export async function docxToPdf(file: File): Promise<ResultFile> {
  const { blocks } = await parseDocx(file);
  const { bytes, pages } = await buildPdfFromBlocks(blocks, baseName(file.name));
  return {
    name: `${baseName(file.name)}.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { pages, note: "Text and tables reflowed; complex layout is simplified." },
  };
}

export async function parsePptx(file: File): Promise<{ slides: { title: string; bullets: string[] }[] }> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slidePaths = Object.keys(zip.files)
    .filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))
    .sort((a, b) => Number(a.match(/slide(\d+)/)?.[1] ?? 0) - Number(b.match(/slide(\d+)/)?.[1] ?? 0));
  if (!slidePaths.length) throw new Error("This does not look like a valid PPTX presentation.");
  const slides: { title: string; bullets: string[] }[] = [];
  for (const path of slidePaths) {
    const xml = await zip.file(path)!.async("text");
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const texts = allByLocalName(parsed, "t")
      .map((node) => (node.textContent ?? "").replace(/\s+/g, " ").trim())
      .filter(Boolean);
    slides.push({ title: texts[0] ?? `Slide ${slides.length + 1}`, bullets: texts.slice(1) });
  }
  return { slides };
}

export async function pptxToText(file: File): Promise<ResultFile> {
  const { slides } = await parsePptx(file);
  const text = slides.map((slide, index) => `--- Slide ${index + 1}: ${slide.title} ---\n${slide.bullets.join("\n")}`).join("\n\n");
  return {
    name: `${baseName(file.name)}.txt`,
    blob: new Blob([text], { type: "text/plain;charset=utf-8" }),
    size: new Blob([text]).size,
    mime: "text/plain",
    textPreview: text.slice(0, 4000),
    meta: { slides: slides.length },
  };
}

export async function pptxToPdf(file: File): Promise<ResultFile> {
  const { slides } = await parsePptx(file);
  const blocks: TextDocBlock[] = [];
  slides.forEach((slide, index) => {
    if (index > 0) blocks.push({ kind: "pagebreak" });
    blocks.push({ kind: "title", text: slide.title });
    if (slide.bullets.length) {
      slide.bullets.forEach((bullet) => blocks.push({ kind: "bullet", text: bullet }));
    } else {
      blocks.push({ kind: "p", text: "(No text on this slide)" });
    }
  });
  const { bytes, pages } = await buildPdfFromBlocks(blocks, baseName(file.name));
  return {
    name: `${baseName(file.name)}.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { pages, slides: slides.length, note: "Slide text rendered; layout and images are simplified." },
  };
}

export async function buildDocxFromText(text: string, title = "File to PDF document"): Promise<Blob> {
  const paragraphs = text.replace(/\r\n/g, "\n").split("\n");
  const body: string[] = [];
  paragraphs.forEach((raw) => {
    const line = raw.trim();
    if (!line) {
      body.push(`<w:p/>`);
      return;
    }
    let style = "";
    let content = line;
    if (/^#\s+/.test(line)) {
      style = "Title";
      content = line.replace(/^#\s+/, "");
    } else if (/^#{2,6}\s+/.test(line)) {
      style = "Heading1";
      content = line.replace(/^#{2,6}\s+/, "");
    } else if (/^[-*•]\s+/.test(line)) {
      content = `• ${line.replace(/^[-*•]\s+/, "")}`;
    }
    body.push(
      `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${escapeXml(content)}</w:t></w:r></w:p>`,
    );
  });
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`,
  );
  zip.file(
    "docProps/core.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title><dc:creator>File to PDF Studio</dc:creator></cp:coreProperties>`,
  );
  return zip.generateAsync({ type: "blob", mimeType: mimeForExtension(".docx") });
}

export async function txtToDocx(file: File): Promise<ResultFile> {
  const text = await file.text();
  const blob = await buildDocxFromText(text, baseName(file.name));
  return {
    name: `${baseName(file.name)}.docx`,
    blob,
    size: blob.size,
    mime: mimeForExtension(".docx"),
    meta: { characters: text.length },
  };
}

export async function pdfToDocx(file: File, report?: ProgressFn): Promise<ResultFile> {
  const pages = await extractPdfPagesText(file, (page, total) => report?.(10 + Math.round((page / total) * 72), "Reading PDF text", `Page ${page} of ${total}`));
  const text = pages.map((page) => page.text).join("\n\n");
  report?.(88, "Building Word document");
  const blob = await buildDocxFromText(text, baseName(file.name));
  return {
    name: `${baseName(file.name)}.docx`,
    blob,
    size: blob.size,
    mime: mimeForExtension(".docx"),
    meta: { pages: pages.length, characters: text.length, note: "Text converted to editable Word paragraphs." },
  };
}

export async function pdfToHtml(file: File): Promise<ResultFile> {
  const pages = await extractPdfPagesText(file);
  const sections = pages
    .map((page) => `<section class="page"><div class="page-label">Page ${page.page}</div><pre>${escapeHtml(page.text)}</pre></section>`)
    .join("\n");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(baseName(file.name))}</title><style>body{margin:0;background:#ECE4D4;color:#060606;font:16px/1.65 system-ui,sans-serif}.page{max-width:760px;margin:32px auto;padding:32px;background:#fff;border:1.5px solid #060606;border-radius:24px;box-shadow:5px 6px 0 #060606}.page-label{font-size:12px;text-transform:uppercase;letter-spacing:.12em;color:#666;margin-bottom:16px}pre{white-space:pre-wrap;font:inherit;margin:0}</style></head><body>${sections}</body></html>`;
  return {
    name: `${baseName(file.name)}.html`,
    blob: new Blob([html], { type: "text/html;charset=utf-8" }),
    size: new Blob([html]).size,
    mime: "text/html",
    textPreview: html.slice(0, 2000),
    meta: { pages: pages.length },
  };
}

/* ------------------------------- Image tools ------------------------------- */

async function decodeImage(file: Blob): Promise<{ width: number; height: number; draw: (context: CanvasRenderingContext2D, width: number, height: number) => void; release: () => void }> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) throw new Error("The image has no readable dimensions.");
    return {
      width,
      height,
      draw: (context, targetWidth, targetHeight) => context.drawImage(image, 0, 0, targetWidth, targetHeight),
      release: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw new Error(`This image could not be decoded in your browser. ${error instanceof Error ? error.message : ""}`.trim());
  }
}

export async function imageConvert(file: File, target: "png" | "jpeg" | "webp", quality = 90): Promise<ResultFile> {
  const source = await decodeImage(file);
  try {
    const width = Math.min(source.width, 12_000);
    const height = Math.min(source.height, 12_000);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable in this browser.");
    if (target !== "png") {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
    }
    source.draw(context, width, height);
    const mime = target === "jpeg" ? "image/jpeg" : `image/${target}`;
    const blob = await canvasToBlob(canvas, target === "jpeg" ? "image/jpeg" : `image/${target}`, Math.max(0.3, Math.min(0.98, quality / 100)));
    const extension = target === "jpeg" ? "jpg" : target;
    canvas.width = 0;
    canvas.height = 0;
    return {
      name: `${baseName(file.name)}.${extension}`,
      blob,
      size: blob.size,
      mime: mime.replace("image/jpg", "image/jpeg"),
      meta: { width, height, format: extension.toUpperCase(), quality },
    };
  } finally {
    source.release();
  }
}

export async function resizeImage(file: File, options: { width?: number; height?: number; keepAspect?: boolean }): Promise<ResultFile> {
  const source = await decodeImage(file);
  try {
    let targetWidth = Number(options.width) || 0;
    let targetHeight = Number(options.height) || 0;
    if (!targetWidth && !targetHeight) throw new Error("Enter a width, a height, or both.");
    if (targetWidth && !targetHeight) targetHeight = Math.round((source.height / source.width) * targetWidth);
    else if (!targetWidth && targetHeight) targetWidth = Math.round((source.width / source.height) * targetHeight);
    else if (options.keepAspect !== false) {
      const scale = Math.min(targetWidth / source.width, targetHeight / source.height);
      targetWidth = Math.round(source.width * scale);
      targetHeight = Math.round(source.height * scale);
    }
    if (targetWidth < 1 || targetHeight < 1) throw new Error("Target dimensions must be at least 1 pixel.");
    if (targetWidth > 12_000 || targetHeight > 12_000) throw new Error("Target dimensions are too large (maximum 12,000 px per side).");
    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable in this browser.");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    source.draw(context, targetWidth, targetHeight);
    const blob = await canvasToBlob(canvas, "image/png");
    canvas.width = 0;
    canvas.height = 0;
    return {
      name: `${baseName(file.name)}-${targetWidth}x${targetHeight}.png`,
      blob,
      size: blob.size,
      mime: "image/png",
      meta: { width: targetWidth, height: targetHeight, originalWidth: source.width, originalHeight: source.height },
    };
  } finally {
    source.release();
  }
}

export async function imageToPdf(files: File[], report?: ProgressFn): Promise<ResultFile> {
  if (!files.length) throw new Error("Add at least one image.");
  const { PDFDocument } = await getPdfLib();
  const doc = await PDFDocument.create();
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    report?.(5 + Math.round((index / files.length) * 78), "Placing image", file.name);
    const source = await decodeImage(file);
    try {
      const maxSide = 2600;
      const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
      const pixelWidth = Math.max(1, Math.round(source.width * scale));
      const pixelHeight = Math.max(1, Math.round(source.height * scale));
      let image;
      if (file.type === "image/jpeg" && scale === 1) {
        image = await doc.embedJpg(await file.arrayBuffer());
      } else {
        const canvas = document.createElement("canvas");
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable in this browser.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, pixelWidth, pixelHeight);
        source.draw(context, pixelWidth, pixelHeight);
        const png = await canvasToBlob(canvas, "image/png");
        image = await doc.embedPng(new Uint8Array(await png.arrayBuffer()));
        canvas.width = 0;
        canvas.height = 0;
      }
      const baseWidth = pixelWidth * 0.75;
      const baseHeight = pixelHeight * 0.75;
      const pageScale = Math.min(1, 792 / Math.max(baseWidth, baseHeight));
      const pageWidth = baseWidth * pageScale;
      const pageHeight = baseHeight * pageScale;
      const page = doc.addPage([pageWidth, pageHeight]);
      page.drawImage(image, { x: 0, y: 0, width: pageWidth, height: pageHeight });
    } finally {
      source.release();
    }
  }
  doc.setTitle("Images from File to PDF Studio");
  doc.setCreator("File to PDF Studio");
  report?.(88, "Writing PDF pages");
  const bytes = await doc.save({ useObjectStreams: true });
  return {
    name: `images-${baseName(files[0].name)}.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { pages: files.length, images: files.length },
  };
}

/* -------------------------- Inspection & previews -------------------------- */

export async function inspectPdf(file: File, report?: ProgressFn): Promise<{ result: ResultFile; preview?: FilePreview }> {
  report?.(15, "Reading metadata");
  const preview = await getPdfPreview(file, 2, 420);
  report?.(40, "Extracting text layer");
  const pages = await extractPdfPagesText(file, (page, total) => report?.(40 + Math.round((page / total) * 32), "Counting pages", `${page} of ${total}`));
  report?.(80, "Analysing fonts & images");
  const doc = await loadPdfDocument(await file.arrayBuffer());
  let fontReferences = 0;
  let imageDraws = 0;
  try {
    const firstPage = await doc.getPage(1);
    const ops = await firstPage.getOperatorList();
    const pdfjs = await import("pdfjs-dist");
    const OPS = pdfjs.OPS as Record<string, number>;
    let currentFonts = new Set<string>();
    for (let i = 0; i < ops.fnArray.length; i += 1) {
      if (ops.fnArray[i] === OPS.setFont) currentFonts.add(String(ops.argsArray[i]?.[0] ?? ""));
      if (ops.fnArray[i] === OPS.paintImageXObject || ops.fnArray[i] === OPS.paintImageMaskXObject) imageDraws += 1;
    }
    fontReferences = currentFonts.size;
    const totalImagesApprox = imageDraws * (doc.numPages as number);
    imageDraws = totalImagesApprox;
  } catch {
    /* operator inspection is optional */
  } finally {
    await destroyPdfDocument(doc);
  }
  const characters = pages.reduce((sum, page) => sum + page.text.length, 0);
  const words = pages.reduce((sum, page) => sum + (page.text.match(/\S+/g)?.length ?? 0), 0);
  const reportLines = [
    "FILE TO PDF PDF INSPECTOR",
    "=====================",
    `File: ${file.name}`,
    `Size: ${(file.size / 1024).toFixed(1)} KB`,
    `Pages: ${preview.pages}`,
    `First page (preview px): ${preview.width} × ${preview.height}`,
    `PDF version: ${preview.version || "Not reported"}`,
    `Encrypted: ${preview.encrypted ? "Yes" : "No (or unlocked)"}`,
    `Title: ${preview.title || "—"}`,
    `Author: ${preview.author || "—"}`,
    `Creator: ${preview.creator || "—"}`,
    `Producer: ${preview.producer || "—"}`,
    `Font references (page 1): ${fontReferences}`,
    `Image draws (estimated): ${imageDraws}`,
    `Extractable characters: ${characters}`,
    `Words: ${words}`,
    `Text layer: ${characters > 30 ? "Selectable text detected" : "Little or no text — try OCR"}`,
  ];
  const text = reportLines.join("\n");
  return {
    preview,
    result: {
      name: `${baseName(file.name)}-inspection.txt`,
      blob: new Blob([text], { type: "text/plain;charset=utf-8" }),
      size: new Blob([text]).size,
      mime: "text/plain",
      textPreview: text,
      meta: { pages: preview.pages, characters },
    },
  };
}

export async function previewAnyFile(file: File, maxPages = 4): Promise<{ preview: FilePreview; info: { name: string; size: number; extension: string; pages?: number; width?: number; height?: number } }> {
  const extension = `.${file.name.split(".").pop()?.toLowerCase() ?? ""}`;
  const base = { name: file.name, size: file.size, extension };
  if (extension === ".pdf" || file.type === "application/pdf") {
    const preview = await getPdfPreview(file, maxPages, 520);
    return { preview, info: { ...base, pages: preview.pages, width: preview.width, height: preview.height, title: preview.title, author: preview.author } as any };
  }
  if ([".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"].includes(extension) || file.type.startsWith("image/")) {
    const decoded = await decodeImage(file);
    try {
      const maxWidth = 480;
      const scale = Math.min(1, maxWidth / Math.max(decoded.width, decoded.height));
      const width = Math.max(1, Math.round(decoded.width * scale));
      const height = Math.max(1, Math.round(decoded.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (context) decoded.draw(context, width, height);
      const preview = canvas.toDataURL("image/jpeg", 0.84);
      return {
        preview: { kind: "image", width: decoded.width, height: decoded.height, preview },
        info: { ...base, width: decoded.width, height: decoded.height },
      };
    } finally {
      decoded.release();
    }
  }
  if ([".txt", ".md", ".csv", ".html", ".json"].includes(extension) || file.type.startsWith("text/")) {
    const text = await file.text();
    return { preview: { kind: "text", preview: text.slice(0, 1200) }, info: { ...base, pages: undefined } };
  }
  if (extension === ".docx") {
    const parsed = await parseDocx(file);
    return { preview: { kind: "text", preview: parsed.text.slice(0, 1200) }, info: { ...base } };
  }
  if (extension === ".pptx") {
    const parsed = await parsePptx(file);
    const text = parsed.slides.map((slide, index) => `Slide ${index + 1}: ${slide.title}\n${slide.bullets.join(" · ")}`).join("\n\n");
    return { preview: { kind: "text", preview: text.slice(0, 1200), pages: parsed.slides.length }, info: { ...base, pages: parsed.slides.length } };
  }
  if (extension === ".xlsx") {
    const preview = await xlsxToCsv(file, 1);
    return { preview: { kind: "text", preview: (preview.textPreview ?? "").slice(0, 1200) }, info: { ...base } };
  }
  return { preview: { kind: "generic" }, info: { ...base } };
}

/* ------------------------- unified generic dispatcher ---------------------- */

export async function batesNumberPdf(file: File, options: Record<string, string>): Promise<ResultFile> {
  const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const prefix = options.prefix ?? "CASE-2026-";
  const start = Math.max(0, Number(options.start ?? "1") || 1);
  const digits = Math.max(1, Math.min(10, Number(options.digits ?? "4") || 4));
  const size = Math.max(6, Math.min(24, Number(options.font_size ?? "10") || 10));
  const position = options.position ?? "bottom-right";
  const header = (options.header ?? "").replace("{date}", new Date().toLocaleDateString());
  const includeDate = options.include_date === "1";
  const pages = doc.getPages();
  const date = new Date().toISOString().slice(0, 10);
  pages.forEach((page, index) => {
    const { width, height } = page.getSize();
    const id = `${prefix}${String(start + index).padStart(digits, "0")}`;
    const stamp = includeDate ? `${id} · ${date}` : id;
    const textWidth = font.widthOfTextAtSize(stamp, size);
    const margin = 22;
    const x = position.endsWith("left")
      ? margin
      : position.endsWith("center")
        ? Math.max(margin, (width - textWidth) / 2)
        : Math.max(margin, width - margin - textWidth);
    const y = position.startsWith("top") ? Math.max(margin, height - margin - size) : margin;
    page.drawText(stamp, { x, y, size, font, color: rgb(0.05, 0.05, 0.05), opacity: 0.82 });
    if (header) {
      const headerSize = Math.max(7, size - 1);
      const headerWidth = font.widthOfTextAtSize(header, headerSize);
      page.drawText(header, {
        x: Math.max(margin, (width - headerWidth) / 2),
        y: position.startsWith("top") ? Math.max(margin, height - margin - size * 2.4) : Math.max(margin, height - margin - size),
        size: headerSize,
        font,
        color: rgb(0.2, 0.2, 0.2),
        opacity: 0.7,
      });
    }
  });
  const bytes = await doc.save({ useObjectStreams: true });
  return {
    name: `${baseName(file.name)}-bates.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: {
      pages: pages.length,
      firstId: `${prefix}${String(start).padStart(digits, "0")}`,
      lastId: `${prefix}${String(start + Math.max(0, pages.length - 1)).padStart(digits, "0")}`,
    },
  };
}

const PAPER_SIZES: Record<string, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  kindle: [480, 640],
};

export async function cropRepairPdf(file: File, options: Record<string, string>, report?: ProgressFn): Promise<ResultFile> {
  const mm = (key: string) => Math.max(0, Number(options[key] ?? "0") || 0) * 2.83465;
  const left = mm("left");
  const right = mm("right");
  const top = mm("top");
  const bottom = mm("bottom");
  const target = options.target ?? "keep";
  const name = `${baseName(file.name)}-${target === "keep" ? "cropped" : target}.pdf`;

  try {
    report?.(10, "Opening PDF", file.name);
    const { PDFDocument } = await getPdfLib();
    const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    const pages = doc.getPages();
    if (target === "keep") {
      pages.forEach((page) => {
        const { width, height } = page.getSize();
        const width2 = Math.max(36, width - left - right);
        const height2 = Math.max(36, height - top - bottom);
        page.setCropBox(left, bottom, width2, height2);
        page.setMediaBox(left, bottom, width2, height2);
      });
      report?.(86, "Writing cropped PDF", `${pages.length} page${pages.length === 1 ? "" : "s"}`);
      const bytes = await doc.save({ useObjectStreams: true });
      return {
        name,
        blob: bytesToBlob(bytes, "application/pdf"),
        size: bytes.byteLength,
        mime: "application/pdf",
        meta: { pages: pages.length, mode: "vector crop" },
      };
    }
  } catch {
    report?.(18, "PDF could not be opened normally", "Rebuilding from rendered pages");
  }

  const targetSize = PAPER_SIZES[target] ?? PAPER_SIZES.a4;
  const pdf = await loadPdfDocument(await file.arrayBuffer());
  try {
    const { PDFDocument } = await getPdfLib();
    const output = await PDFDocument.create();
    const total = pdf.numPages as number;
    for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
      report?.(20 + Math.round((pageNumber / total) * 58), "Rendering page", `Page ${pageNumber} of ${total}`);
      const { canvas } = await renderPageToCanvas(pdf, pageNumber, { maxWidth: 1600, maxPixels: 3_500_000 });
      const pdfPage = await pdf.getPage(pageNumber);
      const baseViewport = pdfPage.getViewport({ scale: 1 });
      const scaleFactor = canvas.width / baseViewport.width;
      const cropX = Math.min(canvas.width - 8, Math.max(0, left * scaleFactor));
      const cropY = Math.min(canvas.height - 8, Math.max(0, top * scaleFactor));
      const cropW = Math.max(8, canvas.width - cropX - right * scaleFactor);
      const cropH = Math.max(8, canvas.height - cropY - bottom * scaleFactor);
      const cropped = document.createElement("canvas");
      cropped.width = Math.round(cropW);
      cropped.height = Math.round(cropH);
      const context = cropped.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable in this browser.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, cropped.width, cropped.height);
      context.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropped.width, cropped.height);
      const blob = await canvasToBlob(cropped, "image/jpeg", 0.86);
      const image = await output.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      const newPage = output.addPage([targetSize[0], targetSize[1]]);
      const ratio = Math.min(targetSize[0] / cropped.width, targetSize[1] / cropped.height);
      const drawWidth = cropped.width * ratio;
      const drawHeight = cropped.height * ratio;
      newPage.drawImage(image, {
        x: (targetSize[0] - drawWidth) / 2,
        y: (targetSize[1] - drawHeight) / 2,
        width: drawWidth,
        height: drawHeight,
      });
      canvas.width = 0;
      canvas.height = 0;
      cropped.width = 0;
      cropped.height = 0;
    }
    report?.(86, "Writing rebuilt PDF", `${total} page${total === 1 ? "" : "s"}`);
    const bytes = await output.save({ useObjectStreams: true });
    return {
      name,
      blob: bytesToBlob(bytes, "application/pdf"),
      size: bytes.byteLength,
      mime: "application/pdf",
      meta: { pages: total, mode: "rebuilt", paper: target === "keep" ? "A4" : target },
    };
  } finally {
    await destroyPdfDocument(pdf);
  }
}

export type PdfFormField = {
  name: string;
  type: "text" | "checkbox" | "radio" | "dropdown" | "optionlist" | "unknown";
  value: string | boolean | string[];
  options?: string[];
  multiline?: boolean;
};

export async function readPdfForm(file: File): Promise<{ fields: PdfFormField[]; hasForm: boolean }> {
  const { PDFDocument, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList } = await getPdfLib();
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const form = doc.getForm();
  const fields: PdfFormField[] = form.getFields().map((field) => {
    const name = field.getName();
    if (field instanceof PDFTextField) {
      return { name, type: "text", value: field.getText() ?? "", multiline: field.isMultiline() };
    }
    if (field instanceof PDFCheckBox) return { name, type: "checkbox", value: field.isChecked() };
    if (field instanceof PDFRadioGroup) {
      return { name, type: "radio", value: field.getSelected() ?? "", options: field.getOptions() };
    }
    if (field instanceof PDFDropdown) {
      return { name, type: "dropdown", value: field.getSelected()[0] ?? "", options: field.getOptions() };
    }
    if (field instanceof PDFOptionList) {
      return { name, type: "optionlist", value: field.getSelected(), options: field.getOptions() };
    }
    return { name, type: "unknown", value: "" };
  });
  return { fields, hasForm: form.getFields().length > 0 };
}

export async function fillPdfForm(
  file: File,
  values: Record<string, string | boolean | string[]>,
  flatten = true,
): Promise<ResultFile> {
  const { PDFDocument, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList } = await getPdfLib();
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const form = doc.getForm();
  let filled = 0;
  for (const field of form.getFields()) {
    const value = values[field.getName()];
    if (value === undefined) continue;
    try {
      if (field instanceof PDFTextField && typeof value === "string") {
        field.setText(value);
      } else if (field instanceof PDFCheckBox && typeof value === "boolean") {
        if (value) field.check();
        else field.uncheck();
      } else if (field instanceof PDFRadioGroup && typeof value === "string") {
        field.select(value);
      } else if (field instanceof PDFDropdown) {
        const next = Array.isArray(value)
          ? value.filter((entry): entry is string => typeof entry === "string")
          : typeof value === "string"
            ? [value]
            : [];
        if (next[0]) field.select(next[0]);
      } else if (field instanceof PDFOptionList) {
        const next = Array.isArray(value)
          ? value.filter((entry): entry is string => typeof entry === "string")
          : typeof value === "string"
            ? [value]
            : [];
        if (next.length) field.select(next);
      } else {
        continue;
      }
      filled += 1;
    } catch {
      /* incompatible field value - leave it for the user */
    }
  }
  if (flatten) form.flatten();
  const bytes = await doc.save({ useObjectStreams: true });
  return {
    name: `${baseName(file.name)}-filled.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { fields: filled, flattened: flatten ? "yes" : "no" },
  };
}

const PRINT_PAPER: Record<string, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };

export async function printStudioPdf(file: File, options: Record<string, string>, report?: ProgressFn): Promise<ResultFile> {
  const { PDFDocument } = await getPdfLib();
  const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const total = source.getPageCount();
  if (!total) throw new Error("This PDF has no pages.");
  const mode = options.mode ?? "2-up";
  const [paperW, paperH] = PRINT_PAPER[options.page_size ?? "a4"] ?? PRINT_PAPER.a4;
  report?.(8, "Reading document", `${total} pages`);

  if (mode === "invert") {
    const pdf = await loadPdfDocument(await file.arrayBuffer());
    try {
      const output = await PDFDocument.create();
      for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
        report?.(10 + Math.round((pageNumber / total) * 72), "Inverting page", `Page ${pageNumber} of ${total}`);
        const { canvas } = await renderPageToCanvas(pdf, pageNumber, { maxWidth: 1500, maxPixels: 3_500_000 });
        const pdfPage = await pdf.getPage(pageNumber);
        const viewport = pdfPage.getViewport({ scale: 1 });
        const inverted = document.createElement("canvas");
        inverted.width = canvas.width;
        inverted.height = canvas.height;
        const context = inverted.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable in this browser.");
        context.filter = "invert(1)";
        context.drawImage(canvas, 0, 0);
        context.filter = "none";
        const blob = await canvasToBlob(inverted, "image/jpeg", 0.9);
        const image = await output.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        const page = output.addPage([viewport.width, viewport.height]);
        page.drawImage(image, { x: 0, y: 0, width: viewport.width, height: viewport.height });
        canvas.width = 0;
        canvas.height = 0;
        inverted.width = 0;
        inverted.height = 0;
      }
      const bytes = await output.save({ useObjectStreams: true });
      return {
        name: `${baseName(file.name)}-ink-saver.pdf`,
        blob: bytesToBlob(bytes, "application/pdf"),
        size: bytes.byteLength,
        mime: "application/pdf",
        meta: { mode, pages: total },
      };
    } finally {
      await destroyPdfDocument(pdf);
    }
  }

  const output = await PDFDocument.create();
  const embedded = await output.embedPages(source.getPages());
  const sizes = source.getPages().map((page) => page.getSize());
  const fit = (cell: { x: number; y: number; w: number; h: number }, index: number) => {
    const { width, height } = sizes[index];
    const scale = Math.min(cell.w / width, cell.h / height);
    const drawW = width * scale;
    const drawH = height * scale;
    return { x: cell.x + (cell.w - drawW) / 2, y: cell.y + (cell.h - drawH) / 2, width: drawW, height: drawH };
  };

  if (mode === "poster") {
    const [cols, rows] = (options.poster_grid ?? "2x2")
      .split("x")
      .map((value) => Math.max(1, Math.min(4, Number(value) || 2)));
    report?.(12, "Tiling poster", `${cols} × ${rows} per page`);
    for (let index = 0; index < total; index += 1) {
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          const sheet = output.addPage([paperW, paperH]);
          sheet.drawPage(embedded[index], {
            x: -col * paperW,
            y: -(rows - 1 - row) * paperH,
            width: cols * paperW,
            height: rows * paperH,
          });
        }
      }
      report?.(12 + Math.round(((index + 1) / total) * 80), "Tiling poster", `Page ${index + 1} of ${total}`);
    }
  } else {
    let sequence: number[] = Array.from({ length: total }, (_, index) => index);
    let perSheet = 2;
    let cols = 2;
    let rows = 1;
    let landscape = true;
    if (mode === "booklet") {
      sequence = [];
      for (let index = 0; index < Math.ceil(total / 4); index += 1) {
        sequence.push(total - 1 - 2 * index, 2 * index, 2 * index + 1, total - 2 - 2 * index);
      }
    } else if (mode === "4-up") {
      perSheet = 4;
      cols = 2;
      rows = 2;
      landscape = false;
    } else if (mode === "6-up") {
      perSheet = 6;
      cols = 2;
      rows = 3;
      landscape = false;
    }
    const sheetW = landscape ? paperH : paperW;
    const sheetH = landscape ? paperW : paperH;
    const pad = 14;
    const cellW = (sheetW - pad * (cols + 1)) / cols;
    const cellH = (sheetH - pad * (rows + 1)) / rows;
    for (let position = 0; position < sequence.length; position += perSheet) {
      const sheet = output.addPage([sheetW, sheetH]);
      for (let slot = 0; slot < perSheet; slot += 1) {
        const pageIndex = sequence[position + slot];
        if (pageIndex === undefined || pageIndex < 0 || pageIndex >= total) continue;
        const row = Math.floor(slot / cols);
        const col = slot % cols;
        const cell = {
          x: pad + col * (cellW + pad),
          y: pad + (rows - 1 - row) * (cellH + pad),
          w: cellW,
          h: cellH,
        };
        sheet.drawPage(embedded[pageIndex], fit(cell, pageIndex));
      }
      report?.(
        12 + Math.round((Math.min(sequence.length, position + perSheet) / sequence.length) * 82),
        "Imposing pages",
        `${Math.min(sequence.length, position + perSheet)} of ${sequence.length}`,
      );
    }
  }

  const bytes = await output.save({ useObjectStreams: true });
  return {
    name: `${baseName(file.name)}-print.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { mode, pages: total, sheets: output.getPageCount() },
  };
}

/* ------------------------- extended studio engines ------------------------- */

const PII_PATTERNS: Record<string, RegExp> = {
  email: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  phone: /(?<!\d)(?:\+?\d[\d\s().-]{8,}\d)(?!\d)/g,
  ssn: /\b\d{3}-\d{2}-\d{4}\b/g,
  pan: /\b[A-Z]{5}\d{4}[A-Z]\b/g,
  aadhaar: /\b\d{4}\s?\d{4}\s?\d{4}\b/g,
  card: /\b(?:\d[ -]*?){13,16}\b/g,
  ifsc: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g,
};

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

type PositionedText = {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
};

export async function redactAuditPdf(
  file: File,
  options: Record<string, string>,
  report?: ProgressFn,
): Promise<ResultFile> {
  const scope = options.scan ?? "all";
  const kinds =
    scope === "contact"
      ? ["email", "phone"]
      : scope === "financial"
        ? ["card", "ifsc", "pan"]
        : scope === "identity"
          ? ["aadhaar", "pan", "ssn"]
          : Object.keys(PII_PATTERNS);
  const mode = options.mode ?? "redact";
  const pdf = await loadPdfDocument(await file.arrayBuffer());
  const findings: { page: number; kind: string; value: string }[] = [];
  const pageImages: string[] = [];
  const pageSizes: [number, number][] = [];
  try {
    const total = pdf.numPages as number;
    for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
      report?.(6 + Math.round(((pageNumber - 1) / total) * 60), "Scanning page", `Page ${pageNumber} of ${total}`);
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      pageSizes.push([base.width, base.height]);
      const viewport = page.getViewport({ scale: 2 });
      const content = await page.getTextContent();
      const boxes: { x: number; y: number; w: number; h: number }[] = [];
      for (const item of content.items as PositionedText[]) {
        const value = item.str ?? "";
        if (!value.trim() || !item.transform) continue;
        for (const kind of kinds) {
          const pattern = PII_PATTERNS[kind];
          if (!pattern) continue;
          pattern.lastIndex = 0;
          let match: RegExpExecArray | null;
          while ((match = pattern.exec(value)) !== null) {
            const ratioStart = match.index / Math.max(1, value.length);
            const ratioEnd = (match.index + match[0].length) / Math.max(1, value.length);
            const itemWidth = item.width ?? 40;
            const height = item.height ?? 10;
            const startX = item.transform[4] + itemWidth * ratioStart;
            const endX = item.transform[4] + itemWidth * ratioEnd;
            const baselineY = item.transform[5];
            const [x1, y1] = viewport.convertToViewportPoint(startX, baselineY);
            const [x2, y2] = viewport.convertToViewportPoint(endX, baselineY + height);
            boxes.push({ x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1) + 2, h: Math.abs(y2 - y1) + 2 });
            findings.push({ page: pageNumber, kind, value: match[0] });
          }
        }
      }
      if (mode !== "audit") {
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable in this browser.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        const task = page.render({ canvas, viewport });
        await task.promise;
        context.fillStyle = "#000000";
        boxes.forEach((box) => context.fillRect(box.x, box.y, box.w, box.h));
        pageImages.push(canvas.toDataURL("image/jpeg", 0.9));
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  } finally {
    await destroyPdfDocument(pdf);
  }

  if (mode === "audit") {
    const text =
      findings.map((finding) => `Page ${finding.page} · ${finding.kind} · ${finding.value}`).join("\n") ||
      "No PII patterns found.";
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    return {
      name: `${baseName(file.name)}-redaction-audit.txt`,
      blob,
      size: blob.size,
      mime: "text/plain",
      textPreview: text.slice(0, 4000),
      meta: { findings: findings.length, patterns: kinds.join(", ") },
    };
  }

  report?.(72, "Rebuilding flattened PDF", `${findings.length} findings destroyed`);
  const { PDFDocument } = await getPdfLib();
  const output = await PDFDocument.create();
  for (let index = 0; index < pageImages.length; index += 1) {
    const image = await output.embedJpg(dataUrlToBytes(pageImages[index]));
    const [width, height] = pageSizes[index] ?? [595.28, 841.89];
    const page = output.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
  }
  const bytes = await output.save({ useObjectStreams: true });
  report?.(100, "Redaction complete", `${findings.length} findings removed`);
  return {
    name: `${baseName(file.name)}-redacted.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { findings: findings.length, pages: pageImages.length, patterns: kinds.join(", ") },
  };
}

export async function bankToExcel(file: File, options: Record<string, string>, report?: ProgressFn): Promise<ResultFile> {
  report?.(8, "Reading document text");
  const pages = await extractPdfPagesText(file, (page, total) => {
    report?.(8 + Math.round((page / total) * 42), "Reading page", `${page} of ${total}`);
  });
  report?.(54, "Detecting table rows");
  const rows = extractTableRows(pages);
  if (!rows.length) throw new Error("No table-like rows were detected in this document.");
  const csv = rowsToCsv(rows);
  if ((options.format ?? "xlsx") === "csv") {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    return {
      name: `${baseName(file.name)}.csv`,
      blob,
      size: blob.size,
      mime: "text/csv",
      textPreview: csv.slice(0, 4000),
      meta: { rows: rows.length, columns: rows[0]?.length ?? 0 },
    };
  }
  report?.(80, "Building spreadsheet");
  const result = await csvToXlsx(new File([csv], `${baseName(file.name)}.csv`, { type: "text/csv" }), options.sheet || "Extracted");
  return { ...result, name: `${baseName(file.name)}.xlsx`, meta: { rows: rows.length, columns: rows[0]?.length ?? 0 } };
}

async function cleanScanCanvas(
  draw: (context: CanvasRenderingContext2D, width: number, height: number) => void,
  width: number,
  height: number,
  threshold: number,
  contrast: number,
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable in this browser.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  draw(context, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  const factor = (259 * (contrast * 2.55 + 255)) / (255 * (259 - contrast * 2.55));
  for (let index = 0; index < data.length; index += 4) {
    let gray = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];
    gray = factor * (gray - 128) + 128;
    gray = gray > threshold ? 255 : Math.max(0, gray * 0.45);
    data[index] = data[index + 1] = data[index + 2] = gray;
    data[index + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

export async function scanEnhance(files: File[], options: Record<string, string>, report?: ProgressFn): Promise<ResultFile> {
  const threshold = Math.max(80, Math.min(230, Number(options.threshold ?? "170") || 170));
  const contrast = Math.max(0, Math.min(100, Number(options.contrast ?? "25") || 25));
  const processed: File[] = [];
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (extensionOf(file.name) === ".pdf") {
      const pdf = await loadPdfDocument(await file.arrayBuffer());
      try {
        const total = pdf.numPages as number;
        for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
          report?.(8 + Math.round(((index + pageNumber / total) / files.length) * 62), "Cleaning scan", `${file.name} · page ${pageNumber}`);
          const { canvas } = await renderPageToCanvas(pdf, pageNumber, { maxWidth: 1600, maxPixels: 3_000_000 });
          const draw = (context: CanvasRenderingContext2D, width: number, height: number) => context.drawImage(canvas, 0, 0, width, height);
          const cleaned = await cleanScanCanvas(draw, canvas.width, canvas.height, threshold, contrast);
          const blob = await canvasToBlob(cleaned, "image/jpeg", 0.9);
          processed.push(new File([blob], `${baseName(file.name)}-p${pageNumber}.jpg`, { type: "image/jpeg" }));
          canvas.width = 0;
          canvas.height = 0;
          cleaned.width = 0;
          cleaned.height = 0;
        }
      } finally {
        await destroyPdfDocument(pdf);
      }
    } else {
      report?.(8 + Math.round((index / files.length) * 62), "Cleaning photo", file.name);
      const source = await decodeImage(file);
      try {
        const cleaned = await cleanScanCanvas(source.draw, source.width, source.height, threshold, contrast);
        const blob = await canvasToBlob(cleaned, "image/jpeg", 0.9);
        processed.push(new File([blob], `${baseName(file.name)}-clean.jpg`, { type: "image/jpeg" }));
        cleaned.width = 0;
        cleaned.height = 0;
      } finally {
        source.release();
      }
    }
  }
  report?.(76, "Building printable PDF");
  const result = await imageToPdf(processed, report);
  return { ...result, name: `${baseName(files[0].name)}-enhanced.pdf` };
}

export async function editPdfText(file: File, options: Record<string, string>, report?: ProgressFn): Promise<ResultFile> {
  const find = (options.find ?? "").trim();
  const replace = options.replace ?? "";
  if (!find) throw new Error("Enter the text you want to replace.");
  const pdf = await loadPdfDocument(await file.arrayBuffer());
  const matches: { page: number; x: number; y: number; width: number; height: number }[] = [];
  try {
    const total = pdf.numPages as number;
    for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
      report?.(8 + Math.round((pageNumber / total) * 30), "Finding text", `Page ${pageNumber}`);
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      for (const item of content.items as PositionedText[]) {
        const value = item.str ?? "";
        if (!item.transform || !value.toLowerCase().includes(find.toLowerCase())) continue;
        const [x, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
        matches.push({ page: pageNumber, x, y: baseline, width: item.width ?? 40, height: (item.height ?? 10) * 1.2 });
      }
    }
  } finally {
    await destroyPdfDocument(pdf);
  }
  if (!matches.length) throw new Error(`“${find}” was not found in this PDF.`);
  const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  report?.(45, "Applying replacements", `${matches.length} matches`);
  for (const match of matches) {
    const page = pages[match.page - 1];
    const { height } = page.getSize();
    const size = Math.max(5, Math.min(18, match.height * 0.62));
    const width = Math.max(match.width, replace ? font.widthOfTextAtSize(replace, size) : 8);
    page.drawRectangle({
      x: match.x - 1,
      y: height - match.y - match.height * 0.25,
      width,
      height: match.height * 0.95,
      color: rgb(1, 1, 1),
    });
    page.drawText(replace, {
      x: match.x,
      y: height - match.y - match.height * 0.92,
      size,
      font,
      color: rgb(0.05, 0.05, 0.05),
    });
  }
  const bytes = await doc.save({ useObjectStreams: true });
  report?.(100, "Edited PDF ready");
  return {
    name: `${baseName(file.name)}-edited.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { replacements: matches.length, pages: pages.length },
  };
}

async function datasetRows(dataset: File): Promise<Record<string, string>[]> {
  const extension = extensionOf(dataset.name);
  let grid: string[][] = [];
  if (extension === ".csv") {
    grid = parseCsv(await dataset.text());
  } else if (extension === ".xlsx") {
    const converted = await xlsxToCsv(dataset, 1);
    const text = converted.textPreview ?? (await converted.blob.text());
    grid = parseCsv(text);
  } else {
    throw new Error("Datasets must be CSV or XLSX.");
  }
  const headers = (grid[0] ?? []).map((header) => header.trim());
  return grid
    .slice(1)
    .filter((row) => row.some((cell) => cell.trim()))
    .map((row) => Object.fromEntries(headers.map((header, index) => [header, (row[index] ?? "").trim()])));
}

export async function mailMergePdf(files: File[], options: Record<string, string>, report?: ProgressFn): Promise<ResultFile> {
  const template = files.find((file) => extensionOf(file.name) === ".pdf");
  const dataset = files.find((file) => [".csv", ".xlsx"].includes(extensionOf(file.name)));
  if (!template || !dataset) throw new Error("Add a template PDF and a CSV or XLSX dataset.");
  const rows = await datasetRows(dataset);
  if (!rows.length) throw new Error("The dataset has no rows.");
  const limit = Math.max(1, Math.min(200, Number(options.limit ?? "50") || 50));
  const chosen = rows.slice(0, limit);

  const pdf = await loadPdfDocument(await template.arrayBuffer());
  const placeholders: { field: string; page: number; x: number; y: number; width: number; height: number }[] = [];
  try {
    const total = pdf.numPages as number;
    for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      for (const item of content.items as PositionedText[]) {
        const value = item.str ?? "";
        if (!item.transform) continue;
        const match = /\{\{\s*([^}]+?)\s*\}\}/.exec(value);
        if (!match) continue;
        const [x, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
        placeholders.push({
          field: match[1].trim(),
          page: pageNumber,
          x,
          y: baseline,
          width: item.width ?? 40,
          height: (item.height ?? 10) * 1.2,
        });
      }
    }
  } finally {
    await destroyPdfDocument(pdf);
  }
  if (!placeholders.length) throw new Error("No {{Field}} placeholders were found in the template PDF.");

  const zip = new JSZip();
  const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
  for (let index = 0; index < chosen.length; index += 1) {
    report?.(8 + Math.round(((index + 1) / chosen.length) * 76), "Merging rows", `${index + 1} of ${chosen.length}`);
    const doc = await PDFDocument.load(await template.arrayBuffer(), { ignoreEncryption: true });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const pages = doc.getPages();
    for (const placeholder of placeholders) {
      const page = pages[placeholder.page - 1];
      const { height } = page.getSize();
      const value = String(chosen[index][placeholder.field] ?? "");
      page.drawRectangle({
        x: placeholder.x - 1,
        y: height - placeholder.y - placeholder.height * 0.3,
        width: Math.max(placeholder.width, 24),
        height: placeholder.height,
        color: rgb(1, 1, 1),
      });
      page.drawText(value.slice(0, 90), {
        x: placeholder.x,
        y: height - placeholder.y - placeholder.height * 0.9,
        size: Math.max(6, Math.min(16, placeholder.height * 0.62)),
        font,
        color: rgb(0.05, 0.05, 0.05),
      });
    }
    zip.file(`merged-${String(index + 1).padStart(3, "0")}.pdf`, await doc.save());
  }
  report?.(90, "Packing archive");
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  return {
    name: "mail-merge.zip",
    blob,
    size: blob.size,
    mime: "application/zip",
    meta: { documents: chosen.length, fields: placeholders.map((entry) => entry.field).join(", ") },
  };
}

type TranslatorFactory = {
  create: (options: { targetLanguage: string; sourceLanguage?: string }) => Promise<{ translate: (text: string) => Promise<string> }>;
};

function withTimeout<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), milliseconds);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function translatePdf(file: File, options: Record<string, string>, report?: ProgressFn): Promise<ResultFile> {
  const target = options.language ?? "es";
  report?.(6, "Reading pages");
  const pages = await extractPdfPagesText(file, (pageNumber, total) => {
    report?.(6 + Math.round((pageNumber / total) * 24), "Reading page", `${pageNumber} of ${total}`);
  });
  const factory = (window as unknown as { Translator?: TranslatorFactory }).Translator;
  if (!factory || typeof factory.create !== "function") {
    throw new Error(
      "This browser has no built-in translation engine. The File to PDF worker can translate when a translation engine is installed, or use Chrome with the Translator API.",
    );
  }
  report?.(34, "Preparing translator", target.toUpperCase());
  const translator = await withTimeout(
    factory.create({ targetLanguage: target, sourceLanguage: "en" }),
    20_000,
    "The browser translation model is not ready yet (it may still be downloading). Try again later, or use the File to PDF worker with a translation engine.",
  );
  const blocks: TextDocBlock[] = [];
  for (const page of pages) {
    const text = page.text.trim();
    if (!text) continue;
    report?.(38 + Math.round((page.page / pages.length) * 48), "Translating", `Page ${page.page} of ${pages.length}`);
    const translated = await withTimeout(
      translator.translate(text.slice(0, 4000)),
      30_000,
      "Translation timed out on this page. Try a shorter document or the File to PDF worker.",
    );
    blocks.push({ kind: "h2", text: `Page ${page.page}` });
    blocks.push({ kind: "p", text: translated });
  }
  if (!blocks.length) throw new Error("This PDF has no selectable text to translate.");
  report?.(90, "Rebuilding PDF");
  const { bytes } = await buildPdfFromBlocks(blocks, `Translated · ${target.toUpperCase()}`);
  return {
    name: `${baseName(file.name)}-${target}.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: { pages: pages.length, language: target, engine: "browser Translator API" },
  };
}

export async function runGenericTool(toolId: string, files: File[], options: Record<string, string>, report?: ProgressFn): Promise<ResultFile> {
  const file = files[0];
  const option = (key: string, fallback = "") => options[key] ?? fallback;
  switch (toolId) {
    case "extract-pdf-pages":
      return extractPdfPages(file, option("pages", "1"));
    case "rotate-pdf":
      return rotatePdf(file, Number(option("angle", "90")), option("pages", ""));
    case "add-page-numbers":
      return addPageNumbers(file, Number(option("font_size", "11")), Number(option("start_number", "1")));
    case "inspect-pdf": {
      const { result } = await inspectPdf(file, report);
      return result;
    }
    case "pdf-to-png":
      return pdfToImages(file, "png", { dpi: Number(option("dpi", "150")) }, report);
    case "pdf-to-jpg":
      return pdfToImages(file, "jpg", { dpi: Number(option("dpi", "150")), quality: Number(option("quality", "85")) }, report);
    case "pdf-to-text":
      return pdfToText(file, report);
    case "pdf-to-docx":
      return pdfToDocx(file, report);
    case "image-to-pdf":
      return imageToPdf(files, report);
    case "docx-to-pdf":
      return docxToPdf(file);
    case "pptx-to-pdf":
      return pptxToPdf(file);
    case "txt-to-pdf":
      return txtToPdf(file);
    case "jpg-to-png":
      return imageConvert(file, "png");
    case "png-to-jpg":
      return imageConvert(file, "jpeg", Number(option("quality", "90")));
    case "webp-to-png":
      return imageConvert(file, "png");
    case "image-to-webp":
      return imageConvert(file, "webp", Number(option("quality", "85")));
    case "resize-image":
      return resizeImage(file, {
        width: Number(option("width", "0")) || undefined,
        height: Number(option("height", "0")) || undefined,
        keepAspect: option("keep_aspect", "1") !== "0",
      });
    case "docx-to-text":
      return docxToText(file);
    case "pptx-to-text":
      return pptxToText(file);
    case "txt-to-docx":
      return txtToDocx(file);
    case "csv-to-xlsx":
      return csvToXlsx(file, option("sheet", "Sheet1"));
    case "xlsx-to-csv":
      return xlsxToCsv(file, Number(option("sheet_index", "1")));
    case "bates-number":
      return batesNumberPdf(file, options);
    case "crop-repair":
      return cropRepairPdf(file, options, report);
    case "print-studio":
      return printStudioPdf(file, options, report);
    case "redact-audit":
      return redactAuditPdf(file, options, report);
    case "bank-to-excel":
      return bankToExcel(file, options, report);
    case "scan-enhance":
      return scanEnhance(files, options, report);
    case "edit-pdf":
      return editPdfText(file, options, report);
    case "mail-merge":
      return mailMergePdf(files, options, report);
    case "translate-pdf":
      return translatePdf(file, options, report);
    default:
      throw new Error(`The ${toolId} converter is not wired for local processing.`);
  }
}

export { withExtension };
