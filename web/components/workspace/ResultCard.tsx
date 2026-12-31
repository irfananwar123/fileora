"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  QrCode,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Confetti from "@/components/mascots/Confetti";
import "./ResultCard.css";
import ToolChainBar from "./ToolChainBar";
import { PurgePanel } from "./StudioParts";
import { useStudio } from "@/components/providers/StudioProvider";
import { downloadBlob } from "@/lib/client/fileStore";
import { webUrl } from "@/lib/client/runtime";
import { cleanOutputName } from "@/lib/client/outputName";
import { renderPdfBlobPageToDataUrl } from "@/lib/pdf/pdfjs";
import { formatBytes, type Tool } from "@/lib/tools";
import type { ResultFile } from "@/lib/types";
import type { ServerJobState, WorkspaceDetail } from "./types";

function ResultPreview({ result }: { result: ResultFile }) {
  const [images, setImages] = useState<string[]>(result.previewImages ?? []);
  const [text, setText] = useState(result.textPreview ?? "");

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    setImages(result.previewImages ?? []);
    setText(result.textPreview ?? "");
    const load = async () => {
      try {
        if (result.mime === "application/pdf") {
          const url = await renderPdfBlobPageToDataUrl(result.blob, 1, 900);
          if (!cancelled) setImages([url]);
        } else if (result.mime.startsWith("image/")) {
          objectUrl = URL.createObjectURL(result.blob);
          if (!cancelled) setImages([objectUrl]);
        } else if (
          !result.textPreview &&
          (result.mime.startsWith("text/") || result.mime.includes("json") || result.mime.includes("csv"))
        ) {
          const content = await result.blob.text();
          if (!cancelled) setText(content.slice(0, 8000));
        }
      } catch {
        /* preview unavailable for this format */
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [result]);

  if (images.length) {
    return (
      <div className="result-preview__pages">
        {images.map((src, index) => (
          <div key={index} className="result-preview__page">
            <img src={src} alt={`Result preview ${index + 1}`} decoding="async" />
          </div>
        ))}
      </div>
    );
  }
  if (text) return <div className="result-preview__text">{text}</div>;
  return (
    <div className="result-preview__empty">
      <FileText size={30} aria-hidden="true" />
      <span>
        Preview is not available for this format.
        <br />
        Download it to open with your favourite app.
      </span>
    </div>
  );
}

function copyWithFallback(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);
  return new Promise((resolve, reject) => {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      resolve();
    } catch (error) {
      reject(error);
    }
  });
}

export default function ResultCard({
  tool,
  result,
  inputFiles,
  onReset,
  serverJob,
  purging = false,
  onPurge,
}: {
  tool: Tool;
  result: ResultFile;
  inputFiles: File[];
  detail: WorkspaceDetail;
  onReset: () => void;
  serverJob?: ServerJobState | null;
  purging?: boolean;
  onPurge?: () => void | Promise<void>;
}) {
  const { toast } = useStudio();
  const [celebrate, setCelebrate] = useState(true);
  const [downloaded, setDownloaded] = useState(false);
  const downloadTimer = useRef<number | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [outputName, setOutputName] = useState(result.name);

  useEffect(() => {
    const timer = window.setTimeout(() => setCelebrate(false), 1600);
    return () => {
      window.clearTimeout(timer);
      if (downloadTimer.current) window.clearTimeout(downloadTimer.current);
    };
  }, []);

  useEffect(() => {
    setOutputName(result.name);
    setDownloaded(false);
  }, [result]);

  const resolvedName = cleanOutputName(outputName, result.name);
  const renamed = resolvedName !== result.name;

  const inputSize = inputFiles.reduce((sum, file) => sum + file.size, 0);
  const saved = inputSize - result.size;
  const ratio = inputSize > 0 ? Math.round((saved / inputSize) * 100) : 0;
  const fileExt = (result.name.split(".").pop() || "").toUpperCase().slice(0, 6);
  const metaEntries = Object.entries(result.meta ?? {}).filter(
    ([, value]) => value !== "" && value !== null && value !== undefined,
  );

  const download = async () => {
    try {
      const safeName = cleanOutputName(outputName, result.name);
      setOutputName(safeName);
      await downloadBlob(result.blob, safeName);
      setDownloaded(true);
      if (downloadTimer.current) window.clearTimeout(downloadTimer.current);
      downloadTimer.current = window.setTimeout(() => setDownloaded(false), 2800);
      toast(`Saved ${safeName}`, "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "The file could not be saved.", "error");
    }
  };

  const openFile = () => {
    const file = new File([result.blob], resolvedName, { type: result.mime || result.blob.type || "application/octet-stream" });
    const url = URL.createObjectURL(file);
    window.open(url, "_blank", "noopener,noreferrer");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const toolUrl = () => webUrl(`/${tool.id}`);

  const showQr = async () => {
    if (qr) {
      setQrOpen((open) => !open);
      return;
    }
    try {
      const QRCode = (await import("qrcode")).default;
      const url = await QRCode.toDataURL(toolUrl(), {
        margin: 1,
        width: 240,
        color: { dark: "#060606", light: "#ffffff" },
      });
      setQr(url);
      setQrOpen(true);
    } catch {
      toast("The QR code could not be generated.", "error");
    }
  };

  const copyLink = async () => {
    try {
      await copyWithFallback(toolUrl());
      toast("Workspace link copied.", "success");
    } catch {
      toast("Clipboard access was blocked - copy the address bar instead.", "error");
    }
  };

  const shareFile = async () => {
    try {
      const file = new File([result.blob], resolvedName, { type: result.mime || "application/octet-stream" });
      const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean; share?: (data: ShareData) => Promise<void> };
      if (nav.share && (!nav.canShare || nav.canShare({ files: [file] }))) {
        await nav.share({ files: [file], title: resolvedName, text: `Processed with File to PDF: ${resolvedName}` });
        return;
      }
      if (nav.share) {
        await nav.share({ title: resolvedName, text: "Processed with File to PDF", url: toolUrl() });
        return;
      }
      await copyWithFallback(toolUrl());
      toast("Sharing is not available here. Link copied instead.", "default");
    } catch (error) {
      if ((error as DOMException)?.name === "AbortError") return;
      toast("Could not share this file on this device.", "error");
    }
  };

  return (
    <div className="result-card result-card--pro" data-result-card="true">
      <Confetti active={celebrate} />

      <header className="result-hero">
        <span className="result-hero__icon" aria-hidden="true">
          <FileCheck2 size={22} />
        </span>
        <div className="result-hero__copy">
          <span className="result-hero__eyebrow">
            <Sparkles size={12} aria-hidden="true" /> Conversion complete
          </span>
          <h3 className="result-hero__title">Your file is ready</h3>
          <label className="result-rename" title="Rename the file before downloading">
            <FileText size={13} aria-hidden="true" />
            <input
              type="text"
              value={outputName}
              onChange={(event) => setOutputName(event.target.value)}
              onBlur={() => setOutputName(cleanOutputName(outputName, result.name))}
              onKeyDown={(event) => {
                if (event.key === "Enter") (event.target as HTMLInputElement).blur();
              }}
              aria-label="Output file name"
              spellCheck={false}
              autoComplete="off"
            />
            {renamed ? (
              <button
                type="button"
                className="result-rename__reset"
                aria-label="Reset file name"
                title="Reset to the original name"
                onClick={() => setOutputName(result.name)}
              >
                <RotateCcw size={12} aria-hidden="true" />
              </button>
            ) : null}
          </label>
        </div>
        <div className="result-hero__chips">
          <span className="result-chip num">{formatBytes(result.size)}</span>
          {inputSize > 0 && ratio > 0 ? (
            <span className="result-chip result-chip--accent num">
              <ArrowLeftRight size={12} aria-hidden="true" />
              {ratio}% smaller
            </span>
          ) : null}
        </div>
      </header>

      <div className="result-body">
        <div className="result-cta">
          <button type="button" className="result-download" onClick={() => void download()} data-done={downloaded}>
            <span className="result-download__icon" aria-hidden="true">
              {downloaded ? <Check size={22} /> : <Download size={22} />}
            </span>
            <span className="result-download__text">
              <strong>{downloaded ? "Saved to your device" : "Download result"}</strong>
              <small>{resolvedName} · {formatBytes(result.size)}</small>
            </span>
            <span className="result-download__arrow" aria-hidden="true">
              <ArrowRight size={18} />
            </span>
          </button>

          <div className="result-quick" role="group" aria-label="More result actions">
            <button type="button" className="result-quick__btn" onClick={() => void shareFile()}>
              <Share2 size={17} aria-hidden="true" />
              <span>Share</span>
            </button>
            <button type="button" className="result-quick__btn" onClick={openFile}>
              <ExternalLink size={17} aria-hidden="true" />
              <span>Open</span>
            </button>
            <button type="button" className="result-quick__btn" onClick={() => void showQr()} data-active={qrOpen}>
              <QrCode size={17} aria-hidden="true" />
              <span>QR / link</span>
            </button>
            <button type="button" className="result-quick__btn" onClick={onReset}>
              <RotateCcw size={17} aria-hidden="true" />
              <span>New file</span>
            </button>
          </div>
        </div>

        <div className="result-grid">
          <div className="result-showcase">
            <div className="result-showcase__bar" aria-hidden="true">
              <span className="result-showcase__dots"><i /><i /><i /></span>
              <span className="result-showcase__label">Live preview</span>
              <span className="result-showcase__ext">{fileExt || "FILE"}</span>
            </div>
            <div className="result-showcase__canvas">
              <ResultPreview result={result} />
            </div>
          </div>

          <div className="result-side">
            <div className="result-stats">
              <div className="stat-tile">
                <span className="stat-tile__label">Output</span>
                <span className="stat-tile__value num">{formatBytes(result.size)}</span>
              </div>
              <div className="stat-tile">
                <span className="stat-tile__label">Input</span>
                <span className="stat-tile__value num">{inputSize ? formatBytes(inputSize) : "—"}</span>
              </div>
              <div className="stat-tile">
                <span className="stat-tile__label">Pages</span>
                <span className="stat-tile__value num">{result.meta?.pages ?? "—"}</span>
              </div>
              <div className="stat-tile">
                <span className="stat-tile__label">Processing</span>
                <span className="stat-tile__value" style={{ fontSize: 14 }}>
                  {tool.serverOnly ? "Encrypted cloud" : "On-device"}
                </span>
              </div>
            </div>

            {metaEntries.length ? (
              <div className="summary-bar">
                {metaEntries.slice(0, 5).map(([key, value]) => (
                  <span key={key} className="summary-bar__item">
                    {key}: <strong>{String(value)}</strong>
                  </span>
                ))}
              </div>
            ) : null}

            {qrOpen ? (
              <div className="qr-pop">
                {qr ? <img src={qr} alt={`QR code for ${tool.name}`} /> : null}
                <div className="qr-pop__text">
                  <strong>Share the tool, not the file</strong>
                  <span>
                    Your result stays on this device. Scan to open this workspace on your phone, or copy the link.
                  </span>
                  <button type="button" className="btn btn--small" onClick={() => void copyLink()}>
                    <Copy size={13} aria-hidden="true" /> Copy link
                  </button>
                </div>
              </div>
            ) : null}

            <div className="share-row">
              <span className="badge badge--green">
                <ShieldCheck size={11} aria-hidden="true" /> {tool.serverOnly ? "Processed securely in the cloud" : "No upload needed"}
              </span>
              <span className="badge">
                <ShieldCheck size={11} aria-hidden="true" /> Helper approved
              </span>
            </div>

            <ToolChainBar tool={tool} result={result} />

            {serverJob ? (
              <PurgePanel
                expiresAt={serverJob.expiresAt}
                serverTime={serverJob.serverTime}
                retentionHours={serverJob.retentionHours}
                purged={serverJob.purged}
                hasJob
                busy={purging}
                onPurge={onPurge ?? (() => {})}
              />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
