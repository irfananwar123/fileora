import JSZip from "jszip";
import {
  docxToPdf,
  docxToText,
  imageConvert,
  imageToPdf,
  pdfToDocx,
  pdfToHtml,
  pdfToImages,
  pdfToText,
  pptxToPdf,
  pptxToText,
  txtToDocx,
  txtToPdf,
  csvToXlsx,
  xlsxToCsv,
  type ProgressFn,
} from "@/lib/pdf/engine";
import { extensionOf, stripExtension } from "@/lib/tools";
import type { ResultFile } from "@/lib/types";

export type ConvertTarget = {
  id: string;
  label: string;
  ext: string;
  description: string;
};

const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".webp", ".bmp"];

const TARGET_LIBRARY: Record<string, ConvertTarget> = {
  png: { id: "png", label: "PNG", ext: ".png", description: "Lossless images, one per page" },
  jpg: { id: "jpg", label: "JPG", ext: ".jpg", description: "Compact page images in a ZIP" },
  webp: { id: "webp", label: "WEBP", ext: ".webp", description: "Modern, lightweight web image" },
  pdf: { id: "pdf", label: "PDF", ext: ".pdf", description: "Clean, ready-to-share PDF" },
  txt: { id: "txt", label: "TXT", ext: ".txt", description: "Plain text, page by page" },
  docx: { id: "docx", label: "DOCX", ext: ".docx", description: "Editable Word document" },
  html: { id: "html", label: "HTML", ext: ".html", description: "Self-contained web page" },
  xlsx: { id: "xlsx", label: "XLSX", ext: ".xlsx", description: "Formatted spreadsheet" },
  csv: { id: "csv", label: "CSV", ext: ".csv", description: "Comma-separated values" },
};

export function targetsForFile(file: File): ConvertTarget[] {
  const ext = extensionOf(file.name);
  if (ext === ".pdf") return ["png", "jpg", "txt", "docx", "html"].map((id) => TARGET_LIBRARY[id]);
  if (ext === ".docx") return ["pdf", "txt"].map((id) => TARGET_LIBRARY[id]);
  if (ext === ".pptx") return ["pdf", "txt"].map((id) => TARGET_LIBRARY[id]);
  if (ext === ".txt" || ext === ".md") return ["pdf", "docx"].map((id) => TARGET_LIBRARY[id]);
  if (ext === ".csv") return [TARGET_LIBRARY.xlsx];
  if (ext === ".xlsx") return [TARGET_LIBRARY.csv];
  if (IMAGE_EXTS.includes(ext)) {
    const ids = ["pdf", "png", "jpg", "webp"].filter((id) => {
      if (id === "png") return ext !== ".png";
      if (id === "jpg") return ext !== ".jpg" && ext !== ".jpeg";
      if (id === "webp") return ext !== ".webp";
      return true;
    });
    return ids.map((id) => TARGET_LIBRARY[id]);
  }
  return [TARGET_LIBRARY.png, TARGET_LIBRARY.jpg, TARGET_LIBRARY.txt, TARGET_LIBRARY.pdf];
}

export function defaultConvertTarget(file: File): string {
  const targets = targetsForFile(file);
  if (!targets.length) return "png";
  const ext = extensionOf(file.name);
  if (ext === ".pdf") return "png";
  if (IMAGE_EXTS.includes(ext)) return "pdf";
  return targets[0].id;
}

export async function convertFile(
  file: File,
  target: string,
  options: Record<string, string> = {},
  report?: ProgressFn,
): Promise<ResultFile> {
  const ext = extensionOf(file.name);
  const quality = Number(options.quality || "88");
  const dpi = Number(options.dpi || "150");
  switch (target) {
    case "png":
      if (IMAGE_EXTS.includes(ext)) return imageConvert(file, "png", quality);
      return pdfToImages(file, "png", { dpi }, report);
    case "jpg":
      if (IMAGE_EXTS.includes(ext)) return imageConvert(file, "jpeg", quality);
      return pdfToImages(file, "jpg", { dpi, quality: Math.min(95, quality) }, report);
    case "webp":
      return imageConvert(file, "webp", quality);
    case "pdf":
      if (ext === ".docx") return docxToPdf(file);
      if (ext === ".pptx") return pptxToPdf(file);
      if (ext === ".txt" || ext === ".md") return txtToPdf(file);
      if (IMAGE_EXTS.includes(ext)) return imageToPdf([file], report);
      throw new Error(`${ext || "This file"} cannot be converted to PDF in the browser.`);
    case "txt":
      if (ext === ".pdf") return pdfToText(file, report);
      if (ext === ".docx") return docxToText(file);
      if (ext === ".pptx") return pptxToText(file);
      throw new Error(`${ext || "This file"} cannot be converted to text here.`);
    case "docx":
      if (ext === ".pdf") return pdfToDocx(file, report);
      if (ext === ".txt" || ext === ".md") {
        const text = await file.text();
        const { buildDocxFromText } = await import("@/lib/pdf/engine");
        const blob = await buildDocxFromText(text, stripExtension(file.name));
        return { name: `${stripExtension(file.name)}.docx`, blob, size: blob.size, mime: blob.type, meta: { characters: text.length } };
      }
      throw new Error(`${ext || "This file"} cannot be converted to DOCX here.`);
    case "html":
      if (ext === ".pdf") return pdfToHtml(file);
      throw new Error("HTML export is available for PDF files.");
    case "xlsx":
      if (ext === ".csv") return csvToXlsx(file, options.sheet || "Sheet1");
      throw new Error("XLSX export is available for CSV files.");
    case "csv":
      if (ext === ".xlsx") return xlsxToCsv(file, Number(options.sheet_index || "1"));
      throw new Error("CSV export is available for XLSX files.");
    default:
      throw new Error(`Unknown target format “${target}”.`);
  }
}

export async function convertFiles(
  files: File[],
  target: string,
  options: Record<string, string>,
  report?: ProgressFn,
): Promise<ResultFile> {
  if (!files.length) throw new Error("Add a file to convert.");
  if (files.length === 1) {
    report?.(8, "Preparing conversion", files[0].name);
    const result = await convertFile(files[0], target, options, report);
    report?.(97, "Conversion complete", result.name);
    return result;
  }
  const zip = new JSZip();
  const outputs: ResultFile[] = [];
  for (let index = 0; index < files.length; index += 1) {
    const baseProgress = 4 + Math.round((index / files.length) * 88);
    const result = await convertFile(files[index], target, options, (percent, label, detail) => {
      const safe = typeof percent === "number" ? percent : 50;
      report?.(baseProgress + Math.round((safe / 100) * (88 / files.length)), label || "Converting", detail || files[index].name);
    });
    outputs.push(result);
    zip.file(result.name, result.blob);
  }
  report?.(94, "Packing converted files", `${outputs.length} outputs`);
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  return {
    name: `file-to-pdf-${target}-bundle.zip`,
    blob,
    size: blob.size,
    mime: "application/zip",
    meta: { files: outputs.length, target },
  };
}
