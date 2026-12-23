import { extractPdfPagesText } from "@/lib/pdf/pdfjs";
import { summarizePages } from "@/lib/pdf/summary";
import { stripExtension } from "@/lib/tools";
import type { PageText, ResultFile } from "@/lib/types";

export type TextProgress = (percent: number, label?: string, detail?: string) => void;

/** Extract per-page text from a PDF, or wrap a plain-text file as a single page. */
export async function extractDocumentPages(file: File, report?: TextProgress): Promise<PageText[]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".pdf") || file.type === "application/pdf") {
    return extractPdfPagesText(file, (page, total) => {
      report?.(8 + Math.round((page / total) * 74), `Reading page ${page} of ${total}`, file.name);
    });
  }
  report?.(22, "Reading text file", file.name);
  const text = (await file.text()).replace(/\r\n/g, "\n");
  report?.(84, "Preparing text", `${text.length.toLocaleString()} characters`);
  return [{ page: 1, text, lines: text.split("\n").filter((line) => line.trim().length > 0) }];
}

export async function buildSummaryResult(file: File, sentenceCount = 5, report?: TextProgress): Promise<ResultFile & { citations?: { page: number; snippet: string }[] }> {
  report?.(6, "Opening document", file.name);
  const pages = await extractDocumentPages(file, report);
  report?.(86, "Ranking key sentences", `${pages.length} page${pages.length === 1 ? "" : "s"}`);
  const summary = summarizePages(pages, sentenceCount, file.name);
  report?.(94, "Writing summary", `${summary.citations.length} key sentence${summary.citations.length === 1 ? "" : "s"}`);
  const blob = new Blob([summary.text], { type: "text/plain;charset=utf-8" });
  return {
    name: `${stripExtension(file.name)}-summary.txt`,
    blob,
    size: blob.size,
    mime: "text/plain",
    textPreview: summary.text,
    meta: { pages: pages.length, sentences: summary.citations.length },
    citations: summary.citations,
  };
}

export function textToResultFile(text: string, name: string, mime = "text/plain"): ResultFile {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  return {
    name,
    blob,
    size: blob.size,
    mime,
    textPreview: text.slice(0, 8000),
    meta: { characters: text.length },
  };
}

export async function extractDocumentText(file: File): Promise<string> {
  const pages = await extractDocumentPages(file);
  return pages.map((page) => page.text).join("\n\n");
}
