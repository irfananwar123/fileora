"use client";

import { useEffect, useRef, useState } from "react";
import {
  destroyPdfDocument,
  loadPdfDocument,
  renderPageDataUrl,
  renderPageToCanvas,
} from "@/lib/pdf/pdfjs";

export type StudioSource = {
  key: string;
  name: string;
  size: number;
  mime: string;
  blob: Blob;
};

export type StudioPageInfo = {
  page: number;
  widthPt: number;
  heightPt: number;
  rotation: number;
  textChars: number | null;
  textPreview: string;
};

export type StudioDocumentInfo = {
  kind: "pdf" | "image" | "other";
  fileName: string;
  fileSize: number;
  mime: string;
  pages: number | null;
  widthPt: number | null;
  heightPt: number | null;
  widthPx: number | null;
  heightPx: number | null;
  title: string | null;
  author: string | null;
  subject: string | null;
  creator: string | null;
  producer: string | null;
  version: string | null;
  encrypted: boolean | null;
  selectedPage: number;
  rotation: number;
  textChars: number | null;
  textPreview: string;
  loading: boolean;
  error: string | null;
};

const EMPTY_INFO: Omit<StudioDocumentInfo, "fileName" | "fileSize" | "mime"> = {
  kind: "other",
  pages: null,
  widthPt: null,
  heightPt: null,
  widthPx: null,
  heightPx: null,
  title: null,
  author: null,
  subject: null,
  creator: null,
  producer: null,
  version: null,
  encrypted: null,
  selectedPage: 1,
  rotation: 0,
  textChars: null,
  textPreview: "",
  loading: false,
  error: null,
};

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export const MAX_THUMBNAILS = 20;

/**
 * Loads the active input/output document with PDF.js and exposes only real,
 * measured document properties (page geometry, metadata, text length) plus
 * rendered page thumbnails. Nothing is estimated or synthesised.
 */
export function useStudioDocument(source: StudioSource | null, selectedPage: number) {
  const [doc, setDoc] = useState<any>(null);
  const [info, setInfo] = useState<StudioDocumentInfo | null>(null);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const sourceKey = source?.key ?? "";

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: any = null;
    let objectUrl: string | null = null;
    setDoc(null);
    setThumbnails([]);
    setImageUrl(null);
    if (!source) {
      setInfo(null);
      return;
    }
    const base: StudioDocumentInfo = {
      ...EMPTY_INFO,
      fileName: source.name,
      fileSize: source.size,
      mime: source.mime || "application/octet-stream",
      loading: true,
    };
    setInfo(base);

    const load = async () => {
      const lower = source.name.toLowerCase();
      const isPdf = source.mime === "application/pdf" || lower.endsWith(".pdf");
      if (isPdf) {
        try {
          const bytes = await source.blob.arrayBuffer();
          if (cancelled) return;
          const pdf = await loadPdfDocument(bytes);
          if (cancelled) {
            await destroyPdfDocument(pdf);
            return;
          }
          loadedDoc = pdf;
          setDoc(pdf);
          const total = Number(pdf.numPages) || 0;
          let metaInfo: Record<string, unknown> = {};
          try {
            const metadata = await pdf.getMetadata();
            metaInfo = (metadata?.info ?? {}) as Record<string, unknown>;
          } catch {
            metaInfo = {};
          }
          let widthPt: number | null = null;
          let heightPt: number | null = null;
          if (total > 0) {
            try {
              const first = await pdf.getPage(1);
              const viewport = first.getViewport({ scale: 1 });
              widthPt = Math.round(viewport.width * 100) / 100;
              heightPt = Math.round(viewport.height * 100) / 100;
            } catch {
              /* geometry stays unknown */
            }
          }
          if (cancelled) return;
          setInfo({
            ...base,
            kind: "pdf",
            pages: total,
            widthPt,
            heightPt,
            title: asText(metaInfo.Title),
            author: asText(metaInfo.Author),
            subject: asText(metaInfo.Subject),
            creator: asText(metaInfo.Creator),
            producer: asText(metaInfo.Producer),
            version: asText(metaInfo.PDFFormatVersion),
            encrypted: typeof metaInfo.IsEncrypted === "boolean" ? metaInfo.IsEncrypted : null,
            loading: false,
          });
          // Render real page thumbnails in the background, capped for speed.
          const limit = Math.min(total, MAX_THUMBNAILS);
          for (let pageNumber = 1; pageNumber <= limit; pageNumber += 1) {
            if (cancelled) break;
            try {
              const url = await renderPageDataUrl(pdf, pageNumber, {
                maxWidth: 150,
                maxPixels: 60_000,
                mime: "image/jpeg",
                quality: 0.72,
              });
              if (cancelled) break;
              setThumbnails((current) => {
                const next = [...current];
                next[pageNumber - 1] = url;
                return next;
              });
            } catch {
              /* a single unrenderable page should not break the preview */
            }
          }
        } catch (error) {
          if (!cancelled) {
            setInfo({
              ...base,
              loading: false,
              error: error instanceof Error ? error.message : "The PDF could not be opened in the preview.",
            });
          }
        }
        return;
      }
      if ((source.mime || "").startsWith("image/") || /\.(png|jpe?g|webp|bmp|gif)$/i.test(lower)) {
        try {
          objectUrl = URL.createObjectURL(source.blob);
          if (cancelled) return;
          setImageUrl(objectUrl);
          const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
            image.onerror = () => reject(new Error("The image could not be decoded."));
            image.src = objectUrl as string;
          });
          if (cancelled) return;
          setInfo({
            ...base,
            kind: "image",
            widthPx: dims.width,
            heightPx: dims.height,
            loading: false,
          });
        } catch (error) {
          if (!cancelled) {
            setInfo({
              ...base,
              kind: "other",
              loading: false,
              error: error instanceof Error ? error.message : "The image could not be decoded.",
            });
          }
        }
        return;
      }
      setInfo({ ...base, kind: "other", loading: false });
    };

    void load();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (loadedDoc) void destroyPdfDocument(loadedDoc);
    };
  }, [sourceKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Current page geometry + selectable text length for the live inspector.
  useEffect(() => {
    let cancelled = false;
    if (!doc || !info || info.kind !== "pdf") return;
    const total = info.pages ?? 0;
    const pageNumber = Math.min(Math.max(1, selectedPage), Math.max(1, total));
    const read = async () => {
      try {
        const page = await doc.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 1 });
        let chars: number | null = null;
        let preview = "";
        try {
          const content = await page.getTextContent();
          const text = (content.items as { str?: string }[])
            .map((item) => (typeof item.str === "string" ? item.str : ""))
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
          chars = text.length;
          preview = text.slice(0, 160);
        } catch {
          chars = null;
        }
        if (cancelled) return;
        setInfo((current) =>
          current
            ? {
                ...current,
                selectedPage: pageNumber,
                widthPt: Math.round(viewport.width * 100) / 100,
                heightPt: Math.round(viewport.height * 100) / 100,
                rotation: typeof page.rotate === "number" ? page.rotate : 0,
                textChars: chars,
                textPreview: preview,
              }
            : current,
        );
      } catch {
        /* page info stays as previously measured */
      }
    };
    void read();
    return () => {
      cancelled = true;
    };
  }, [doc, info?.kind, info?.pages, selectedPage]); // eslint-disable-line react-hooks/exhaustive-deps

  return { doc, info, thumbnails, imageUrl };
}

/** Renders a single PDF page into a canvas at the requested CSS zoom. */
export function PdfPageCanvas({
  doc,
  pageNumber,
  zoom,
  onSize,
}: {
  doc: any;
  pageNumber: number;
  zoom: number;
  onSize?: (size: { width: number; height: number }) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendering, setRendering] = useState(false);
  const onSizeRef = useRef(onSize);
  onSizeRef.current = onSize;

  useEffect(() => {
    let cancelled = false;
    if (!doc || !canvasRef.current) return;
    const target = canvasRef.current;
    const render = async () => {
      setRendering(true);
      try {
        const page = await doc.getPage(pageNumber);
        const base = page.getViewport({ scale: 1 });
        const cssWidth = base.width * (96 / 72) * zoom;
        const cssHeight = base.height * (96 / 72) * zoom;
        // Render at device pixel ratio for crisp text, capped so huge zoom
        // levels never allocate an unbounded canvas.
        const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
        let renderScale = (96 / 72) * zoom * dpr;
        const pixels = base.width * base.height * renderScale * renderScale;
        const maxPixels = 7_000_000;
        if (pixels > maxPixels) renderScale *= Math.sqrt(maxPixels / pixels);
        const { canvas } = await renderPageToCanvas(doc, pageNumber, { scale: renderScale });
        if (cancelled) {
          canvas.width = 0;
          canvas.height = 0;
          return;
        }
        if (target.width !== canvas.width) target.width = canvas.width;
        if (target.height !== canvas.height) target.height = canvas.height;
        target.style.width = `${cssWidth}px`;
        target.style.height = `${cssHeight}px`;
        const ctx = target.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, target.width, target.height);
          ctx.drawImage(canvas, 0, 0);
        }
        canvas.width = 0;
        canvas.height = 0;
        onSizeRef.current?.({ width: cssWidth, height: cssHeight });
      } catch {
        /* keep the previous frame visible */
      } finally {
        if (!cancelled) setRendering(false);
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [doc, pageNumber, zoom]);

  return (
    <canvas
      ref={canvasRef}
      className="studio-canvas__page"
      data-rendering={rendering ? "true" : "false"}
      aria-label={`Rendered page ${pageNumber}`}
    />
  );
}
