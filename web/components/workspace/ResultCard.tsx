"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  QrCode,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import Confetti from "@/components/mascots/Confetti";
import ToolChainBar from "./ToolChainBar";
import { useStudio } from "@/components/providers/StudioProvider";
import { downloadBlob } from "@/lib/client/fileStore";
import { webUrl } from "@/lib/client/runtime";
import { mobileFetch } from "@/lib/client/mobileAuth";
import { renderPdfBlobPageToDataUrl } from "@/lib/pdf/pdfjs";
import { formatBytes, type Tool } from "@/lib/tools";
import type { ResultFile } from "@/lib/types";
import type { WorkspaceDetail } from "./types";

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
            <img src={src} alt={`Result preview ${index + 1}`} />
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
  serverJobId,
}: {
  tool: Tool;
  result: ResultFile;
  inputFiles: File[];
  detail: WorkspaceDetail;
  onReset: () => void;
  serverJobId?: string | null;
}) {
  const { toast } = useStudio();
  const [celebrate, setCelebrate] = useState(true);
  const [qr, setQr] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setCelebrate(false), 1600);
    return () => window.clearTimeout(timer);
  }, []);

  const inputSize = inputFiles.reduce((sum, file) => sum + file.size, 0);
  const saved = inputSize - result.size;
  const ratio = inputSize > 0 ? Math.round((saved / inputSize) * 100) : 0;
  const metaEntries = Object.entries(result.meta ?? {}).filter(
    ([, value]) => value !== "" && value !== null && value !== undefined,
  );

  const download = async () => {
    try {
      await downloadBlob(result.blob, result.name);
      toast(`Saved ${result.name}`, "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "The file could not be saved.", "error");
    }
  };

  const openFile = () => {
    const url = URL.createObjectURL(result.blob);
    window.open(url, "_blank", "noopener,noreferrer");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const toolUrl = () => webUrl(`/${tool.id}`);

  const showQr = async () => {
    if (qr) {
      setQrOpen(true);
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

  const deleteServerFiles = async () => {
    if (!serverJobId) return;
    try {
      const res = await mobileFetch(`/api/jobs/${serverJobId}/purge`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not delete server files.");
      toast("Server files deleted for this job.", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not delete server files.", "error");
    }
  };

  const copyLink = async () => {
    try {
      await copyWithFallback(toolUrl());
      toast("Workspace link copied.", "success");
    } catch {
      toast("Your browser blocked the clipboard - copy the address bar instead.", "error");
    }
  };

  const shareFile = async () => {
    try {
      const file = new File([result.blob], result.name, { type: result.mime || "application/octet-stream" });
      const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean; share?: (data: ShareData) => Promise<void> };
      if (nav.share && (!nav.canShare || nav.canShare({ files: [file] }))) {
        await nav.share({ files: [file], title: result.name, text: `Processed with Fileora: ${result.name}` });
        return;
      }
      if (nav.share) {
        await nav.share({ title: result.name, text: "Processed with Fileora", url: toolUrl() });
        return;
      }
      await copyWithFallback(toolUrl());
      toast("Sharing is not supported on this browser. Link copied instead.", "default");
    } catch (error) {
      if ((error as DOMException)?.name === "AbortError") return;
      toast("Could not share this file on this device.", "error");
    }
  };

  return (
    <div className="result-card" data-result-card="true">
      <Confetti active={celebrate} />
      <div className="result-card__head">
        <span className="result-card__head-icon" aria-hidden="true">
          <FileCheck2 size={20} />
        </span>
        <div style={{ minWidth: 0 }}>
          <h3 className="result-card__title">Result ready</h3>
          <p className="result-card__sub">{result.name}</p>
        </div>
        <div className="result-card__head-actions">
          <span className="result-badge num">{formatBytes(result.size)}</span>
          {inputSize > 0 ? (
            <span className="result-badge result-badge--lime num">
              <ArrowLeftRight size={12} aria-hidden="true" />
              {ratio >= 0 ? `${ratio}% smaller` : `${Math.abs(ratio)}% larger`}
            </span>
          ) : null}
        </div>
      </div>

      <div className="result-card__body">
        <div className="result-grid">
          <div className="result-preview">
            <ResultPreview result={result} />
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
                <span className="stat-tile__label">Where</span>
                <span className="stat-tile__value" style={{ fontSize: 14 }}>
                  {tool.serverOnly ? "Secure server" : "This browser"}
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

            <div className="result-actions">
              <button type="button" className="btn btn--primary" onClick={download}>
                <Download size={16} aria-hidden="true" /> Download
              </button>
              <button type="button" className="btn" onClick={() => void shareFile()}>
                <Share2 size={15} aria-hidden="true" /> Share file
              </button>
              <button type="button" className="btn" onClick={openFile}>
                <ExternalLink size={15} aria-hidden="true" /> Open
              </button>
              <button type="button" className="btn" onClick={() => void showQr()}>
                <QrCode size={15} aria-hidden="true" /> QR / link
              </button>
              <button type="button" className="btn btn--ghost" onClick={onReset}>
                <RotateCcw size={15} aria-hidden="true" /> New file
              </button>
              {serverJobId ? (
                <button type="button" className="btn btn--ghost" onClick={() => void deleteServerFiles()}>
                  <Trash2 size={15} aria-hidden="true" /> Delete server files
                </button>
              ) : null}
            </div>

            {qrOpen ? (
              <div className="qr-pop">
                {qr ? <img src={qr} alt={`QR code for ${tool.name}`} /> : null}
                <div className="qr-pop__text">
                  <strong>Share the tool, not the file</strong>
                  <span>
                    Your result lives only in this browser. Scan to open this workspace on your phone, or copy the
                    link.
                  </span>
                  <button type="button" className="btn btn--small" onClick={() => void copyLink()}>
                    <Copy size={13} aria-hidden="true" /> Copy link
                  </button>
                </div>
              </div>
            ) : null}

            <div className="share-row">
              <span className="badge badge--green">
                <ShieldCheck size={11} aria-hidden="true" /> {tool.serverOnly ? "Processed on secure server" : "0 bytes uploaded"}
              </span>
              <span className="badge">
                <ShieldCheck size={11} aria-hidden="true" /> Helper approved
              </span>
            </div>

            <ToolChainBar tool={tool} result={result} />
          </div>
        </div>
      </div>
    </div>
  );
}
