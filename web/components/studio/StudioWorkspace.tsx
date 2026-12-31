"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  FileCheck2,
  FileText,
  Layers,
  LoaderCircle,
  Lock,
  Minus,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import OptionControls from "@/components/workspace/OptionControls";
import Dropzone from "@/components/workspace/Dropzone";
import { PurgePanel } from "@/components/workspace/StudioParts";
import { useStudio } from "@/components/providers/StudioProvider";
import { downloadBlob } from "@/lib/client/fileStore";
import { cleanOutputName } from "@/lib/client/outputName";
import { formatBytes, type Tool } from "@/lib/tools";
import { tierLabel, type PlanTier } from "@/lib/plans/ui";
import type { ResultFile } from "@/lib/types";
import type { Phase, ServerJobState, StagedFile, TelemetryEntry } from "@/components/workspace/types";
import {
  MAX_THUMBNAILS,
  PdfPageCanvas,
  useStudioDocument,
  type StudioSource,
} from "./useStudioDocument";

type StudioWorkspaceProps = {
  tool: Tool;
  files: StagedFile[];
  options: Record<string, string>;
  setOption: (key: string, value: string) => void;
  phase: Phase;
  progress: { percent: number; label: string; detail: string };
  telemetry: TelemetryEntry[];
  error: string | null;
  result: ResultFile | null;
  serverJob: ServerJobState | null;
  purging: boolean;
  tierLocked: boolean;
  requiredTier: PlanTier;
  sampleLoading: boolean;
  runLabelText: string;
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (id: string) => void;
  onSample: () => void;
  onRun: () => void;
  onReset: () => void;
  onPurge: () => void | Promise<void>;
};

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function ptToMm(pt: number): number {
  return (pt / 72) * 25.4;
}

function PropRow({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="studio-prop">
      <span className="studio-prop__label">{label}</span>
      <span className="studio-prop__value num" title={value}>
        {value}
        {hint ? <small>{hint}</small> : null}
      </span>
    </div>
  );
}

export default function StudioWorkspace({
  tool,
  files,
  options,
  setOption,
  phase,
  progress,
  telemetry,
  error,
  result,
  serverJob,
  purging,
  tierLocked,
  requiredTier,
  sampleLoading,
  runLabelText,
  onAddFiles,
  onRemoveFile,
  onSample,
  onRun,
  onReset,
  onPurge,
}: StudioWorkspaceProps) {
  const { toast } = useStudio();
  const [viewMode, setViewMode] = useState<"input" | "output">("input");
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [selectedPage, setSelectedPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const [outputName, setOutputName] = useState(result?.name ?? "");
  const panStart = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const safeIndex = Math.min(selectedFileIndex, Math.max(0, files.length - 1));
  const activeFile = files[safeIndex] ?? null;
  const showOutput = viewMode === "output" && Boolean(result);

  useEffect(() => {
    setOutputName(result?.name ?? "");
    if (result) {
      setViewMode("output");
      setSelectedPage(1);
    } else {
      setViewMode("input");
    }
  }, [result]);

  useEffect(() => {
    if (selectedFileIndex >= files.length) setSelectedFileIndex(0);
  }, [files.length, selectedFileIndex]);

  const source: StudioSource | null = showOutput && result
    ? {
        key: `output:${result.name}:${result.size}:${result.blob.size}`,
        name: result.name,
        size: result.size,
        mime: result.mime,
        blob: result.blob,
      }
    : activeFile
      ? {
          key: `input:${activeFile.id}:${activeFile.file.size}`,
          name: activeFile.file.name,
          size: activeFile.file.size,
          mime: activeFile.file.type,
          blob: activeFile.file,
        }
      : null;

  const { doc, info, thumbnails, imageUrl } = useStudioDocument(source, selectedPage);

  useEffect(() => {
    setSelectedPage(1);
    setPan({ x: 0, y: 0 });
  }, [source?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPan({ x: 0, y: 0 });
  }, [selectedPage]);

  const pageCount = info?.pages && info.pages > 0 ? info.pages : 1;
  useEffect(() => {
    if (selectedPage > pageCount) setSelectedPage(pageCount);
  }, [pageCount, selectedPage]);

  const zoomBy = useCallback((delta: number) => {
    setZoom((current) => clampZoom(current + delta));
  }, []);

  const fitWidth = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const available = Math.max(200, viewport.clientWidth - 64);
    let baseCss = 0;
    if (info?.kind === "pdf" && info.widthPt) baseCss = info.widthPt * (96 / 72);
    else if (info?.kind === "image" && info.widthPx) baseCss = info.widthPx;
    if (!baseCss) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    setZoom(clampZoom(available / baseCss));
    setPan({ x: 0, y: 0 });
  }, [info]);

  // Ctrl/Cmd + wheel zoom on the canvas (registered non-passive so the page
  // does not scroll while zooming).
  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const handler = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.1 : 0.9;
      setZoom((current) => clampZoom(current * factor));
    };
    node.addEventListener("wheel", handler, { passive: false });
    return () => node.removeEventListener("wheel", handler);
  }, []);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button, a, input, select")) return;
    panStart.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
    setPanning(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!panStart.current) return;
    const start = panStart.current;
    setPan({ x: start.panX + (event.clientX - start.x), y: start.panY + (event.clientY - start.y) });
  };
  const endPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!panStart.current) return;
    panStart.current = null;
    setPanning(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* pointer already released */
    }
  };

  const selectInput = (index: number) => {
    setSelectedFileIndex(index);
    setViewMode("input");
    setSelectedPage(1);
  };

  // Page geometry in CSS pixels at the current zoom, used for the rulers.
  const pageWidthCss = useMemo(() => {
    if (info?.kind === "pdf" && info.widthPt) return info.widthPt * (96 / 72) * zoom;
    if (info?.kind === "image" && info.widthPx) return info.widthPx * zoom;
    return 0;
  }, [info, zoom]);
  const pageHeightCss = useMemo(() => {
    if (info?.kind === "pdf" && info.heightPt) return info.heightPt * (96 / 72) * zoom;
    if (info?.kind === "image" && info.heightPx) return info.heightPx * zoom;
    return 0;
  }, [info, zoom]);

  const topTicks = useMemo(() => {
    if (!info || info.kind === "other") return [];
    if (info.kind === "pdf" && info.widthPt) {
      const count = Math.min(400, Math.ceil(info.widthPt / 18));
      return Array.from({ length: count + 1 }, (_, index) => ({
        pos: index * 18 * (96 / 72) * zoom,
        label: index % 4 === 0 ? `${index / 4} in` : "",
        major: index % 4 === 0,
      }));
    }
    if (info.kind === "image" && info.widthPx) {
      const count = Math.min(400, Math.ceil(info.widthPx / 50));
      return Array.from({ length: count + 1 }, (_, index) => ({
        pos: index * 50 * zoom,
        label: index % 2 === 0 ? `${index * 50} px` : "",
        major: index % 2 === 0,
      }));
    }
    return [];
  }, [info, zoom]);

  const leftTicks = useMemo(() => {
    if (!info || info.kind === "other") return [];
    if (info.kind === "pdf" && info.heightPt) {
      const count = Math.min(400, Math.ceil(info.heightPt / 18));
      return Array.from({ length: count + 1 }, (_, index) => ({
        pos: index * 18 * (96 / 72) * zoom,
        label: index % 4 === 0 ? `${index / 4} in` : "",
        major: index % 4 === 0,
      }));
    }
    if (info.kind === "image" && info.heightPx) {
      const count = Math.min(400, Math.ceil(info.heightPx / 50));
      return Array.from({ length: count + 1 }, (_, index) => ({
        pos: index * 50 * zoom,
        label: index % 2 === 0 ? `${index * 50} px` : "",
        major: index % 2 === 0,
      }));
    }
    return [];
  }, [info, zoom]);

  const resolvedOutputName = result ? cleanOutputName(outputName, result.name) : "";

  const downloadResult = async () => {
    if (!result) return;
    const safeName = cleanOutputName(outputName, result.name);
    setOutputName(safeName);
    try {
      await downloadBlob(result.blob, safeName);
      toast(`Saved ${safeName}`, "success");
    } catch (downloadError) {
      toast(downloadError instanceof Error ? downloadError.message : "The file could not be saved.", "error");
    }
  };

  /* Studio-only shortcuts: + / - zoom, 0 resets to 100%, F fits the page and
     PageUp/PageDown step through pages. Text fields and dialogs keep native
     key behaviour, and modifier combos are left to the browser. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (!source) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomBy(0.1);
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        zoomBy(-0.1);
      } else if (event.key === "0") {
        event.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        fitWidth();
      } else if (event.key === "PageDown" && info?.kind === "pdf") {
        event.preventDefault();
        setSelectedPage((page) => Math.min(pageCount, page + 1));
      } else if (event.key === "PageUp" && info?.kind === "pdf") {
        event.preventDefault();
        setSelectedPage((page) => Math.max(1, page - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [source, info, pageCount, zoomBy, fitWidth]);

  const pageSizeLabel = info?.kind === "pdf" && info.widthPt && info.heightPt
    ? `${round(ptToMm(info.widthPt), 0)} × ${round(ptToMm(info.heightPt), 0)} mm`
    : info?.kind === "image" && info.widthPx && info.heightPx
      ? `${info.widthPx} × ${info.heightPx} px`
      : "—";
  const pageSizeHint = info?.kind === "pdf" && info.widthPt && info.heightPt
    ? `${round(info.widthPt, 1)} × ${round(info.heightPt, 1)} pt`
    : info?.kind === "image"
      ? "Raster image"
      : undefined;

  const extLabel = (source?.name.split(".").pop() || "FILE").toUpperCase().slice(0, 5);
  const steps = telemetry.slice(-4);

  return (
    <div className="studio-shell" data-studio-layout="3-pane" data-studio-tool={tool.id}>
      {/* ------------------------------ left pane ------------------------------ */}
      <aside className="studio-left w-[220px]" aria-label="Files and page thumbnails">
        <div className="studio-pane-head">
          <span className="studio-pane-title">
            <Layers size={15} aria-hidden="true" /> Files
          </span>
          <span className="badge">{files.length}</span>
        </div>

        <div className="studio-left__drop">
          <Dropzone
            accept={tool.accept}
            multiple={tool.multiple}
            onFiles={onAddFiles}
            variant="compact"
            title={files.length ? "Add more files" : "Drop files here"}
            hint={tool.accept.join(", ")}
          />
        </div>

        <div className="studio-file-list">
          {files.map((item, index) => (
            <div
              key={item.id}
              className="studio-file"
              data-active={viewMode === "input" && index === safeIndex ? "true" : "false"}
            >
              <button
                type="button"
                className="studio-file__main"
                onClick={() => selectInput(index)}
                title={item.file.name}
              >
                <span className="studio-file__thumb">
                  {item.thumb ? <img src={item.thumb} alt="" decoding="async" /> : (item.file.name.split(".").pop() || "FILE").slice(0, 4).toUpperCase()}
                </span>
                <span className="studio-file__meta">
                  <strong>{item.file.name}</strong>
                  <small>
                    {formatBytes(item.file.size)}
                    {item.pages ? ` · ${item.pages} p` : ""}
                  </small>
                </span>
              </button>
              <button
                type="button"
                className="studio-file__remove"
                onClick={() => onRemoveFile(item.id)}
                aria-label={`Remove ${item.file.name}`}
                title="Remove file"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          ))}

          {result ? (
            <div className="studio-file studio-file--output" data-active={viewMode === "output" ? "true" : "false"}>
              <button
                type="button"
                className="studio-file__main"
                onClick={() => {
                  setViewMode("output");
                  setSelectedPage(1);
                }}
                title={result.name}
              >
                <span className="studio-file__thumb studio-file__thumb--out">
                  <FileCheck2 size={18} aria-hidden="true" />
                </span>
                <span className="studio-file__meta">
                  <strong>{result.name}</strong>
                  <small>{formatBytes(result.size)} · Output</small>
                </span>
              </button>
            </div>
          ) : null}

          {!files.length && !result ? (
            <p className="studio-empty-note">
              No file staged yet. Add a file to inspect real page geometry and metadata here.
            </p>
          ) : null}
        </div>

        {info?.kind === "pdf" && info.pages ? (
          <div className="studio-pages">
            <div className="studio-pane-subhead">
              <span>Pages</span>
              <span className="num">
                {thumbnails.length < info.pages ? `first ${MAX_THUMBNAILS} of ${info.pages}` : info.pages}
              </span>
            </div>
            <div className="studio-thumb-grid">
              {Array.from({ length: Math.min(info.pages, MAX_THUMBNAILS) }).map((_, index) => (
                <button
                  key={index}
                  type="button"
                  className="studio-thumb"
                  data-active={selectedPage === index + 1 ? "true" : "false"}
                  onClick={() => setSelectedPage(index + 1)}
                  aria-label={`Go to page ${index + 1}`}
                  aria-current={selectedPage === index + 1 ? "page" : undefined}
                >
                  {thumbnails[index] ? (
                    <img src={thumbnails[index]} alt="" decoding="async" />
                  ) : (
                    <span className="studio-thumb__pending" />
                  )}
                  <span className="studio-thumb__num num">{index + 1}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </aside>

      {/* ----------------------------- center pane ----------------------------- */}
      <section className="studio-center" aria-label={`${tool.name} document canvas`}>
        <div className="studio-toolbar" role="toolbar" aria-label="Canvas controls">
          <div className="studio-toolbar__group">
            <button
              type="button"
              className="studio-tool studio-tool--label"
              data-active={viewMode === "input" ? "true" : "false"}
              onClick={() => setViewMode("input")}
              disabled={!activeFile}
            >
              Input
            </button>
            <button
              type="button"
              className="studio-tool studio-tool--label"
              data-active={viewMode === "output" ? "true" : "false"}
              onClick={() => setViewMode("output")}
              disabled={!result}
            >
              Output
            </button>
          </div>

          <div className="studio-toolbar__group">
            <button
              type="button"
              className="studio-tool"
              onClick={() => setSelectedPage((page) => Math.max(1, page - 1))}
              disabled={!info || info.kind !== "pdf" || selectedPage <= 1}
              aria-label="Previous page"
            >
              <ChevronLeft size={15} aria-hidden="true" />
            </button>
            <span className="studio-toolbar__page num" data-testid="studio-page-indicator">
              {info?.kind === "pdf" ? `${selectedPage} / ${pageCount}` : "—"}
            </span>
            <button
              type="button"
              className="studio-tool"
              onClick={() => setSelectedPage((page) => Math.min(pageCount, page + 1))}
              disabled={!info || info.kind !== "pdf" || selectedPage >= pageCount}
              aria-label="Next page"
            >
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="studio-toolbar__group studio-toolbar__group--zoom">
            <button
              type="button"
              className="studio-tool"
              onClick={() => zoomBy(-0.1)}
              aria-label="Zoom out"
              disabled={!source}
            >
              <Minus size={15} aria-hidden="true" />
            </button>
            <span className="studio-toolbar__zoom num" data-testid="studio-zoom">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              className="studio-tool"
              onClick={() => zoomBy(0.1)}
              aria-label="Zoom in"
              disabled={!source}
            >
              <Plus size={15} aria-hidden="true" />
            </button>
            <button type="button" className="studio-tool studio-tool--label" onClick={fitWidth} disabled={!source}>
              Fit
            </button>
            <button
              type="button"
              className="studio-tool studio-tool--label"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              disabled={!source}
            >
              100%
            </button>
          </div>

          <span className="studio-toolbar__name" title={source?.name ?? ""}>
            {source?.name ?? "No document"}
          </span>
        </div>

        {error ? (
          <div className="notice notice--error studio-notice" role="alert">
            <CircleAlert size={16} aria-hidden="true" />
            <div>
              <strong>That run hit a snag.</strong> {error}
            </div>
          </div>
        ) : null}

        <div className="studio-canvas-shell">
          {phase === "processing" ? (
            <div className="studio-progress" role="status" aria-live="polite">
              <div className="studio-progress__head">
                <LoaderCircle size={16} className="spin" aria-hidden="true" />
                <strong>{progress.label || "Working on your file"}</strong>
                <span className="num">{Math.round(progress.percent)}%</span>
              </div>
              <div className="studio-progress__meter" aria-hidden="true">
                <span style={{ width: `${Math.max(3, progress.percent)}%` }} />
              </div>
              {progress.detail ? <p className="studio-progress__detail">{progress.detail}</p> : null}
              {steps.length ? (
                <ul className="studio-progress__steps">
                  {steps.map((step) => (
                    <li key={step.id}>
                      <span>{step.label}</span>
                      <span className="num">{step.percent}%</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          <div className="studio-ruler studio-ruler--top" aria-hidden="true">
            <span className="studio-ruler__corner" />
            {topTicks.map((tick, index) => (
              <span
                key={index}
                className="studio-ruler__tick"
                data-major={tick.major ? "true" : "false"}
                style={{ left: 28 + tick.pos }}
              >
                {tick.label ? <em>{tick.label}</em> : null}
              </span>
            ))}
          </div>
          <div className="studio-ruler studio-ruler--left" aria-hidden="true">
            {leftTicks.map((tick, index) => (
              <span
                key={index}
                className="studio-ruler__tick"
                data-major={tick.major ? "true" : "false"}
                style={{ top: 28 + tick.pos }}
              >
                {tick.label ? <em>{tick.label}</em> : null}
              </span>
            ))}
          </div>

          <div
            ref={viewportRef}
            className="studio-viewport"
            data-panning={panning ? "true" : "false"}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPan}
            onPointerCancel={endPan}
          >
            {!source ? (
              <div className="studio-canvas-empty">
                <span className="studio-canvas-empty__icon" aria-hidden="true">
                  <FileText size={30} />
                </span>
                <strong>Add a file to open the studio canvas</strong>
                <p>
                  Real page dimensions, PDF metadata and a zoomable page preview appear here as soon as a file is staged.
                </p>
              </div>
            ) : info?.loading ? (
              <div className="studio-canvas-empty">
                <LoaderCircle size={26} className="spin" aria-hidden="true" />
                <strong>Reading {source.name}</strong>
                <p>Measuring page geometry and reading document properties.</p>
              </div>
            ) : info?.kind === "pdf" && doc ? (
              <div
                className="studio-page-stage"
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px)`,
                  width: pageWidthCss || undefined,
                  height: pageHeightCss || undefined,
                }}
              >
                <PdfPageCanvas doc={doc} pageNumber={selectedPage} zoom={zoom} />
              </div>
            ) : info?.kind === "image" && imageUrl ? (
              <div
                className="studio-page-stage"
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px)`,
                  width: pageWidthCss || undefined,
                  height: pageHeightCss || undefined,
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageUrl}
                  alt={info.fileName}
                  className="studio-canvas__image"
                  style={{ width: pageWidthCss || undefined, height: pageHeightCss || undefined }}
                  draggable={false}
                />
              </div>
            ) : (
              <div className="studio-canvas-empty">
                <span className="studio-canvas-empty__icon" aria-hidden="true">
                  <FileText size={30} />
                </span>
                <strong>{extLabel} preview is not available in this canvas</strong>
                <p>
                  {info?.error
                    ? info.error
                    : `${info?.fileName ?? source.name} is staged and ready to process. Measured file properties are listed in the inspector on the right.`}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="studio-statusbar">
          <span>
            {source
              ? `${source.name} · ${formatBytes(source.size)}`
              : "No file selected"}
          </span>
          <span className="studio-statusbar__hint">
            {info?.kind === "pdf"
              ? "Drag to pan · Ctrl/⌘ + wheel · + / − / 0 / F · PgUp/PgDn pages"
              : "Drag to pan · + / − zoom · 0 reset · F fit"}
          </span>
        </div>
      </section>

      {/* ------------------------------ right pane ----------------------------- */}
      <aside className="studio-right w-[300px]" aria-label="Studio inspector">
        <section className="studio-section">
          <div className="studio-section__head">
            <span className="studio-section-title">
              <ShieldCheck size={15} aria-hidden="true" /> Document properties
            </span>
            <span className={`badge ${tool.serverOnly ? "" : "badge--green"}`}>
              {tool.serverOnly ? "Encrypted cloud" : "On-device"}
            </span>
          </div>
          <div className="studio-props">
            <PropRow label="File" value={info?.fileName ?? "—"} />
            <PropRow label="Size" value={info ? formatBytes(info.fileSize) : "—"} />
            <PropRow
              label="Type"
              value={info ? (info.kind === "pdf" ? "PDF" : info.mime || extLabel) : "—"}
            />
            <PropRow label="Pages" value={info?.pages ? String(info.pages) : "—"} />
            <PropRow label="Page size" value={pageSizeLabel} hint={pageSizeHint} />
            <PropRow
              label="Rotation"
              value={info?.kind === "pdf" ? `${info.rotation}°` : "—"}
            />
            <PropRow
              label="Text on page"
              value={info?.kind === "pdf" && info.textChars !== null ? `${info.textChars} chars` : "—"}
            />
            <PropRow label="Title" value={info?.title ?? (info?.kind === "pdf" ? "Not set" : "—")} />
            <PropRow label="Author" value={info?.author ?? (info?.kind === "pdf" ? "Not set" : "—")} />
            <PropRow label="Creator" value={info?.creator ?? (info?.kind === "pdf" ? "Not set" : "—")} />
            <PropRow label="Producer" value={info?.producer ?? (info?.kind === "pdf" ? "Not set" : "—")} />
            <PropRow label="PDF version" value={info?.version ?? "—"} />
            <PropRow
              label="Encrypted"
              value={
                info?.kind === "pdf" && info.encrypted !== null
                  ? info.encrypted
                    ? "Yes"
                    : "No"
                  : "—"
              }
            />
          </div>
          {info?.kind === "pdf" && info.textPreview ? (
            <p className="studio-text-preview" title={info.textPreview}>
              “{info.textPreview}”
            </p>
          ) : null}
        </section>

        {tool.options.length ? (
          <section className="studio-section">
            <div className="studio-section__head">
              <span className="studio-section-title">Controls</span>
              <span className="studio-section__meta">Tune before you run</span>
            </div>
            <div className="studio-section__body studio-options">
              <OptionControls tool={tool} options={options} setOption={setOption} />
            </div>
          </section>
        ) : null}

        <section className="studio-section">
          <div className="studio-section__head">
            <span className="studio-section-title">Run</span>
            {phase === "processing" ? (
              <span className="studio-section__meta num">{Math.round(progress.percent)}%</span>
            ) : phase === "done" ? (
              <span className="studio-section__meta">Complete</span>
            ) : null}
          </div>
          <div className="studio-section__body studio-run">
            {tierLocked ? (
              <>
                <p className="studio-run__hint">
                  {tool.name} requires {tierLabel(requiredTier)}. Preview the studio now, then upgrade to run files.
                </p>
                <a className="btn btn--primary studio-run__btn" href="/billing">
                  <Lock size={15} aria-hidden="true" /> Upgrade to {tierLabel(requiredTier)}
                </a>
              </>
            ) : phase === "processing" ? (
              <button type="button" className="btn btn--primary studio-run__btn is-busy" disabled>
                <LoaderCircle size={15} className="spin" aria-hidden="true" />
                {progress.label || "Working"} · {Math.round(progress.percent)}%
              </button>
            ) : phase === "done" && result ? (
              <>
                <button type="button" className="btn btn--primary studio-run__btn" onClick={() => void downloadResult()}>
                  <Download size={15} aria-hidden="true" /> Download result
                </button>
                <button type="button" className="btn btn--small studio-run__btn-2" onClick={onReset}>
                  <RotateCcw size={14} aria-hidden="true" /> Start over
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn--primary studio-run__btn"
                  onClick={onRun}
                  disabled={!files.length}
                >
                  <Play size={15} aria-hidden="true" /> {runLabelText}
                </button>
                <div className="studio-run__row">
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={onSample}
                    disabled={sampleLoading}
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    {sampleLoading ? "Loading..." : "Try sample"}
                  </button>
                  <span className="studio-run__hint">
                    {files.length
                      ? `${files.length} file${files.length === 1 ? "" : "s"} · ${formatBytes(files.reduce((sum, item) => sum + item.file.size, 0))}`
                      : "Add a file first"}
                  </span>
                </div>
              </>
            )}
            {result ? (
              <div className="studio-result-line">
                <FileCheck2 size={14} aria-hidden="true" />
                <input
                  className="studio-result-line__input"
                  type="text"
                  value={outputName}
                  aria-label="Output file name"
                  title="Rename the output before downloading"
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => setOutputName(event.target.value)}
                  onBlur={() => setOutputName(cleanOutputName(outputName, result.name))}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                  }}
                />
                <span className="num" title={resolvedOutputName}>{formatBytes(result.size)}</span>
              </div>
            ) : null}
          </div>
        </section>

        <section className="studio-section studio-section--purge">
          <PurgePanel
            expiresAt={serverJob?.expiresAt}
            serverTime={serverJob?.serverTime}
            retentionHours={serverJob?.retentionHours}
            purged={Boolean(serverJob?.purged)}
            hasJob={Boolean(serverJob)}
            busy={purging}
            onPurge={onPurge}
            emptyNote="No server files are retained for this run yet. Run the tool to start a retention window."
          />
        </section>
      </aside>
    </div>
  );
}
