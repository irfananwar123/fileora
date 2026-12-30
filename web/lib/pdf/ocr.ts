import { bytesToBlob, getPdfLib, type ProgressFn } from "@/lib/pdf/engine";
import { destroyPdfDocument, loadPdfDocument } from "@/lib/pdf/pdfjs";
import type { ResultFile } from "@/lib/types";

export type OcrWord = {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
};

export type OcrPage = {
  page: number;
  text: string;
  confidence: number;
  preview: string;
  width: number;
  height: number;
  pageWidth: number;
  pageHeight: number;
  words: OcrWord[];
};

export type OcrOutput = {
  result: ResultFile;
  pages: OcrPage[];
  confidence: number;
  language: string;
};

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "file";
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const match = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
  if (!match) throw new Error("Could not encode page image for OCR.");
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return { bytes, mime: match[1] };
}

function collectWords(blocks: any): OcrWord[] {
  const words: OcrWord[] = [];
  if (!Array.isArray(blocks)) return words;
  for (const block of blocks) {
    const paragraphs = Array.isArray(block?.paragraphs) ? block.paragraphs : [];
    for (const paragraph of paragraphs) {
      const lines = Array.isArray(paragraph?.lines) ? paragraph.lines : [];
      for (const line of lines) {
        const lineWords = Array.isArray(line?.words) ? line.words : [];
        for (const word of lineWords) {
          const text = String(word?.text ?? "").trim();
          const bbox = word?.bbox;
          if (!text || !bbox || typeof bbox.x0 !== "number") continue;
          words.push({
            text,
            confidence: Number(word.confidence ?? 0),
            bbox: { x0: bbox.x0, y0: bbox.y0, x1: bbox.x1, y1: bbox.y1 },
          });
        }
      }
    }
  }
  return words;
}

function loadImageCanvas(file: File): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      try {
        const maxWidth = 1600;
        const scale = Math.min(1, maxWidth / image.naturalWidth);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas);
      } catch (error) {
        reject(error);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This image could not be read for OCR."));
    };
    image.src = url;
  });
}

export async function runOcr(
  file: File,
  options: { language?: string; output?: "pdf" | "text" } = {},
  report?: ProgressFn,
): Promise<OcrOutput> {
  if (typeof window === "undefined") throw new Error("OCR runs in your browser.");
  const language = (options.language || "eng").toLowerCase();
  const outputMode = options.output ?? "pdf";
  report?.(2, "Loading OCR engine", "Self-hosted Tesseract.js · WASM");

  const prepared: { preview: string; width: number; height: number; pageWidth: number; pageHeight: number }[] = [];
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const isImage = ["png", "jpg", "jpeg", "webp", "bmp"].includes(extension) || file.type.startsWith("image/");
  const pdfDoc = isImage ? null : await loadPdfDocument(await file.arrayBuffer());
  try {
    if (isImage) {
      const canvas = await loadImageCanvas(file);
      const preview = canvas.toDataURL("image/jpeg", 0.86);
      const pageWidth = 595.28;
      const pageHeight = Math.max(200, (canvas.height / canvas.width) * pageWidth);
      prepared.push({ preview, width: canvas.width, height: canvas.height, pageWidth, pageHeight });
      canvas.width = 0;
      canvas.height = 0;
    } else if (pdfDoc) {
      const total = pdfDoc.numPages as number;
      for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
        report?.(4 + Math.round((pageNumber / total) * 8), "Rasterizing page", `Page ${pageNumber} of ${total}`);
        const page = await pdfDoc.getPage(pageNumber);
        const base = page.getViewport({ scale: 1 });
        let scale = 1400 / base.width;
        if (base.width * base.height * scale * scale > 3_200_000) scale = Math.sqrt(3_200_000 / (base.width * base.height));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        const task = page.render({ canvas, viewport });
        await task.promise;
        const preview = canvas.toDataURL("image/jpeg", 0.86);
        prepared.push({
          preview,
          width: canvas.width,
          height: canvas.height,
          pageWidth: base.width,
          pageHeight: base.height,
        });
        canvas.width = 0;
        canvas.height = 0;
      }
    } else {
      throw new Error("Unsupported file type for OCR.");
    }
  } finally {
    if (pdfDoc) await destroyPdfDocument(pdfDoc);
  }

  report?.(12, "Warming up Tesseract worker", `Language: ${language}`);
  const { createWorker } = await import("tesseract.js");
  const origin = window.location.origin;
  let currentPage = 0;
  const totalPages = prepared.length;
  const worker = await createWorker(language, 1, {
    workerPath: `${origin}/static/studio/tesseract/worker.min.js`,
    corePath: `${origin}/static/studio/tesseract`,
    langPath: `${origin}/static/studio/tessdata`,
    gzip: true,
    workerBlobURL: false,
    logger: (message: { status?: string; progress?: number }) => {
      const status = message?.status ?? "";
      const progress = typeof message?.progress === "number" ? Math.max(0, Math.min(1, message.progress)) : 0;
      if (status === "recognizing text") {
        const pageIndex = Math.min(totalPages - 1, Math.max(0, currentPage));
        const percent = 14 + ((pageIndex + progress) / Math.max(1, totalPages)) * 68;
        report?.(percent, `Reading page ${pageIndex + 1} of ${totalPages}`, `${Math.round(progress * 100)}% · ${language.toUpperCase()}`);
      } else if (status.includes("loading") || status.includes("initializ")) {
        report?.(10 + progress * 6, "Starting OCR engine", status.replace(/(^\w|\s\w)/g, (m) => m.toUpperCase()));
      }
    },
  });

  try {
    const pages: OcrPage[] = [];
    for (let index = 0; index < prepared.length; index += 1) {
      currentPage = index;
      const page = prepared[index];
      report?.(14 + (index / prepared.length) * 68, `Scanning page ${index + 1} of ${prepared.length}`, "Detecting lines and words");
      const recognition = (await worker.recognize(page.preview, {}, { blocks: true, text: true })) as any;
      const data = recognition?.data ?? {};
      const words = collectWords(data.blocks);
      const text = String(data.text ?? "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
      pages.push({
        page: index + 1,
        text,
        confidence: Number(data.confidence ?? 0),
        preview: page.preview,
        width: page.width,
        height: page.height,
        pageWidth: page.pageWidth,
        pageHeight: page.pageHeight,
        words,
      });
    }

    const confidence = pages.length ? pages.reduce((sum, page) => sum + page.confidence, 0) / pages.length : 0;
    const fullText = pages.map((page) => `--- Page ${page.page} ---\n${page.text}`).join("\n\n");
    if (outputMode === "text") {
      const textBlob = new Blob([fullText], { type: "text/plain;charset=utf-8" });
      const textResult: ResultFile = {
        name: `${baseName(file.name)}-ocr.txt`,
        blob: textBlob,
        size: textBlob.size,
        mime: "text/plain",
        textPreview: fullText.slice(0, 5000),
        meta: {
          pages: pages.length,
          confidence: Math.round(confidence),
          words: pages.reduce((sum, page) => sum + page.words.length, 0),
          language,
        },
      };
      report?.(100, "OCR complete", `${pages.length} page${pages.length === 1 ? "" : "s"} transcribed · ${Math.round(confidence)}% confidence`);
      return { result: textResult, pages, confidence, language };
    }

    report?.(86, "Building searchable PDF", "Embedding selectable text layer");
    const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
    const output = await PDFDocument.create();
    const font = await output.embedFont(StandardFonts.Helvetica);
    output.setTitle(`${baseName(file.name)} - OCR`);
    output.setCreator("File to PDF OCR");
    output.setProducer("File to PDF (Tesseract.js + pdf-lib)");
    for (const page of pages) {
      const { bytes } = dataUrlToBytes(page.preview);
      let image;
      try {
        image = await output.embedJpg(bytes);
      } catch {
        image = await output.embedPng(bytes);
      }
      const pdfPage = output.addPage([page.pageWidth, page.pageHeight]);
      pdfPage.drawImage(image, { x: 0, y: 0, width: page.pageWidth, height: page.pageHeight });
      for (const word of page.words) {
        const safe = word.text.replace(/[^\x20-\xFF]/g, "").trim();
        if (!safe) continue;
        const x = (word.bbox.x0 / page.width) * page.pageWidth;
        const yTop = (word.bbox.y0 / page.height) * page.pageHeight;
        const yBottom = (word.bbox.y1 / page.height) * page.pageHeight;
        const fontSize = Math.max(4, (yBottom - yTop) * 0.82);
        const y = Math.max(0, page.pageHeight - yBottom);
        try {
          pdfPage.drawText(safe, { x, y, size: fontSize, font, color: rgb(0, 0, 0), opacity: 0 });
        } catch {
          /* Skip glyphs the standard font cannot encode. */
        }
      }
    }
    const bytes = await output.save({ useObjectStreams: true });
    const result: ResultFile = {
      name: `${baseName(file.name)}-searchable.pdf`,
      blob: bytesToBlob(bytes, "application/pdf"),
      size: bytes.byteLength,
      mime: "application/pdf",
      textPreview: fullText.slice(0, 5000),
      meta: {
        pages: pages.length,
        confidence: Math.round(confidence),
        words: pages.reduce((sum, page) => sum + page.words.length, 0),
        language,
      },
    };
    report?.(100, "OCR complete", `${pages.length} page${pages.length === 1 ? "" : "s"} indexed · ${Math.round(confidence)}% confidence`);
    return { result, pages, confidence, language };
  } finally {
    try {
      await worker.terminate();
    } catch {
      /* worker already stopped */
    }
  }
}
