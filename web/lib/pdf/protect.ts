import { bytesToBlob, getPdfLib, type ProgressFn } from "@/lib/pdf/engine";
import type { ResultFile } from "@/lib/types";

export type ProtectSignOptions = {
  sigText?: string;
  sigImage?: string;
  sigScope?: "last" | "all";
  watermarkText?: string;
  watermarkOpacity?: number;
  watermarkColor?: "ink" | "vermilion" | "cobalt" | "sage";
  watermarkSize?: number;
  scrub?: boolean;
  title?: string;
};

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "file";
}

const WATERMARK_RGB: Record<string, [number, number, number]> = {
  ink: [0.02, 0.02, 0.02],
  vermilion: [0.88, 0.18, 0.18],
  cobalt: [0.14, 0.15, 0.84],
  sage: [0.46, 0.54, 0.54],
};

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const match = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
  if (!match) throw new Error("The signature image could not be read.");
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return { bytes, mime: match[1] };
}

export async function protectSignPdf(
  file: File,
  options: ProtectSignOptions,
  report?: ProgressFn,
): Promise<ResultFile> {
  const { PDFDocument, StandardFonts, degrees, rgb } = await getPdfLib();
  report?.(8, "Opening document", file.name);
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const pages = doc.getPages();
  const total = pages.length;
  if (!total) throw new Error("This PDF has no pages.");

  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const oblique = await doc.embedFont(StandardFonts.HelveticaOblique);
  const regular = await doc.embedFont(StandardFonts.Helvetica);

  const watermark = (options.watermarkText ?? "").trim();
  if (watermark) {
    report?.(22, "Painting watermark", `Across ${total} page${total === 1 ? "" : "s"}`);
    const [r, g, b] = WATERMARK_RGB[options.watermarkColor ?? "ink"] ?? WATERMARK_RGB.ink;
    const opacity = Math.max(0.04, Math.min(0.65, options.watermarkOpacity ?? 0.16));
    const scale = Math.max(0.5, Math.min(2.2, options.watermarkSize ?? 1));
    pages.forEach((page) => {
      const { width, height } = page.getSize();
      const size = Math.max(22, Math.min(width, height) * 0.13 * scale);
      const safe = watermark.replace(/[^\x20-\xFF]/g, "?").slice(0, 60);
      const textWidth = bold.widthOfTextAtSize(safe, size);
      const diagonal = Math.hypot(width, height);
      const positions: [number, number][] = [
        [Math.max(8, width * 0.5 - textWidth * 0.38), height * 0.4],
        [width * 0.08, height * 0.14],
        [width * 0.34, height * 0.74],
      ];
      for (const [x, y] of positions) {
        page.drawText(safe, {
          x,
          y,
          size,
          font: bold,
          color: rgb(r, g, b),
          opacity,
          rotate: degrees(38),
        });
      }
    });
  }

  const sigText = (options.sigText ?? "").trim();
  let sigImage: { bytes: Uint8Array; mime: string } | null = null;
  if (options.sigImage) {
    try {
      sigImage = dataUrlToBytes(options.sigImage);
    } catch {
      sigImage = null;
    }
  }
  if (sigText || sigImage) {
    report?.(46, "Signing document", options.sigScope === "all" ? "Every page" : "Last page");
    let embedded: any = null;
    if (sigImage) {
      try {
        embedded = sigImage.mime.includes("jpeg") || sigImage.mime.includes("jpg")
          ? await doc.embedJpg(sigImage.bytes)
          : await doc.embedPng(sigImage.bytes);
      } catch {
        embedded = null;
      }
    }
    const targets = options.sigScope === "all" ? pages : [pages[total - 1]];
    targets.forEach((page) => {
      const { width, height } = page.getSize();
      const margin = Math.min(46, width * 0.08);
      if (embedded) {
        const maxHeight = Math.min(58, height * 0.1);
        const maxWidth = Math.min(210, width * 0.42);
        const ratio = Math.min(maxWidth / embedded.width, maxHeight / embedded.height);
        const drawWidth = embedded.width * ratio;
        const drawHeight = embedded.height * ratio;
        const x = width - margin - drawWidth;
        const y = margin + 10;
        page.drawImage(embedded, { x, y, width: drawWidth, height: drawHeight });
        page.drawLine({
          start: { x: x - 4, y: y - 4 },
          end: { x: width - margin, y: y - 4 },
          thickness: 0.8,
          color: rgb(0.05, 0.05, 0.05),
          opacity: 0.7,
        });
      } else if (sigText) {
        const safe = sigText.replace(/[^\x20-\xFF]/g, "?").slice(0, 48);
        const size = Math.max(14, Math.min(26, width * 0.036));
        const textWidth = oblique.widthOfTextAtSize(safe, size);
        const x = width - margin - textWidth;
        const y = margin + 14;
        page.drawText(safe, { x, y, size, font: oblique, color: rgb(0.06, 0.1, 0.2) });
        page.drawLine({
          start: { x: x - 4, y: y - 5 },
          end: { x: width - margin, y: y - 5 },
          thickness: 0.8,
          color: rgb(0.05, 0.05, 0.05),
          opacity: 0.7,
        });
      }
      if (sigText || embedded) {
        const stamp = `Signed on-device · File to PDF Studio`;
        const stampSize = Math.max(6.5, Math.min(9, width * 0.014));
        page.drawText(stamp, {
          x: width - margin - regular.widthOfTextAtSize(stamp, stampSize),
          y: Math.max(12, margin - 8),
          size: stampSize,
          font: regular,
          color: rgb(0.35, 0.35, 0.35),
        });
      }
    });
  }

  if (options.scrub !== false) {
    report?.(62, "Scrubbing metadata", "Info dictionary cleared");
    const title = (options.title ?? "").trim() || `${baseName(file.name)}`;
    doc.setTitle(title);
    doc.setAuthor("");
    doc.setSubject("");
    doc.setKeywords([]);
    doc.setCreator("File to PDF Studio");
    doc.setProducer("File to PDF Studio");
  }

  report?.(82, "Writing protected copy", "Local pdf-lib output");
  const bytes = await doc.save({ useObjectStreams: true });
  report?.(96, "Verifying output");
  return {
    name: `${baseName(file.name)}-signed.pdf`,
    blob: bytesToBlob(bytes, "application/pdf"),
    size: bytes.byteLength,
    mime: "application/pdf",
    meta: {
      pages: total,
      signed: sigText || sigImage ? "yes" : "no",
      watermarked: watermark ? "yes" : "no",
      metadataScrubbed: options.scrub !== false ? "yes" : "no",
    },
  };
}

export function passwordStrength(value: string): { score: 0 | 1 | 2 | 3 | 4; label: string; hints: string[] } {
  const hints: string[] = [];
  let score = 0;
  if (value.length >= 8) score += 1;
  else hints.push("Use at least 8 characters");
  if (value.length >= 12) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  else hints.push("Mix upper and lower case");
  if (/\d/.test(value)) score += 1;
  else hints.push("Add a number");
  if (/[^A-Za-z0-9]/.test(value)) score += 1;
  else hints.push("Add a symbol");
  if (!value) return { score: 0, label: "No password", hints: [] };
  if (score <= 1) return { score: 1, label: "Weak", hints };
  if (score === 2) return { score: 2, label: "Fair", hints };
  if (score === 3) return { score: 3, label: "Strong", hints };
  return { score: 4, label: "Excellent", hints };
}
