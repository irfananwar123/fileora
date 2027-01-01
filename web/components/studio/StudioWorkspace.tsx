"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Columns2,
  Download,
  FileCheck2,
  FileText,
  History,
  Layers,
  Link2,
  LoaderCircle,
  Lock,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Undo2,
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
import type {
  Phase,
  ServerJobState,
  StagedFile,
  TelemetryEntry,
} from "@/components/workspace/types";
import {
  MAX_THUMBNAILS,
  PdfPageCanvas,
  useStudioDocument,
  type StudioSource,
} from "./useStudioDocument";
import {
  SPRING_GENTLE,
  SPRING_SNAPPY,
  fadeUp,
  staggerContainer,
  staggerItem,
} from "@/lib/motion/presets";
import ReaderPanel from "./ReaderPanel";
import FormBuilderPanel, {
  type FormField,
  parseFields,
  snapField,
} from "./FormBuilderPanel";
import QrPanel from "./QrPanel";
import PortfolioPanel from "./PortfolioPanel";
import LinkCheckerPanel from "./LinkCheckerPanel";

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

type HistoryEntry = {
  id: string;
  label: string;
  at: number;
  options: Record<string, string>;
};

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const LEFT_MIN = 180;
const LEFT_MAX = 420;
const RIGHT_MIN = 260;
const RIGHT_MAX = 520;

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
function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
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

function labelForKey(key: string): string {
  return key.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

function describeOptionChange(
  prev: Record<string, string>,
  next: Record<string, string>,
): string | null {
  for (const key of Object.keys(next)) {
    if ((prev[key] ?? "") !== (next[key] ?? "")) {
      const val = next[key] ?? "";
      const short = val.length > 24 ? `${val.slice(0, 22)}…` : val;
      return `${labelForKey(key)} → ${short || "empty"}`;
    }
  }
  return null;
}

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: "[", action: "Toggle left rail" },
  { keys: "]", action: "Toggle right inspector" },
  { keys: "F", action: "Focus mode (hide/show rails)" },
  { keys: "Ctrl / ⌘ + Z", action: "Undo option change" },
  { keys: "Ctrl / ⌘ + Shift + Z", action: "Redo option change" },
  { keys: "+ / -", action: "Zoom in / out" },
  { keys: "0", action: "Reset zoom to 100%" },
  { keys: "Shift + F", action: "Fit page to width" },
  { keys: "PgUp / PgDn", action: "Previous / next page" },
  { keys: "?", action: "Show keyboard shortcuts" },
];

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
  const { toast, plan } = useStudio();
  const reduce = useReducedMotion() ?? false;
  const [viewMode, setViewMode] = useState<"input" | "output">("input");
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [selectedPage, setSelectedPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const [outputName, setOutputName] = useState(result?.name ?? "");

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [leftWidth, setLeftWidth] = useState(220);
  const [rightWidth, setRightWidth] = useState(300);
  const [focusMode, setFocusMode] = useState(false);

  const [splitCompare, setSplitCompare] = useState(false);
  const [syncCompare, setSyncCompare] = useState(true);
  const [comparePage, setComparePage] = useState(1);
  const [compareZoom, setCompareZoom] = useState(1);
  const [comparePan, setComparePan] = useState({ x: 0, y: 0 });
  const [comparePanning, setComparePanning] = useState(false);

  const formFields = useMemo(
    () => parseFields(options.fields_json || "[]"),
    [options.fields_json],
  );
  const [formDrag, setFormDrag] = useState<{
    field: FormField;
    dx: number;
    dy: number;
    x: number;
    y: number;
  } | null>(null);
  const [formResize, setFormResize] = useState<{
    field: FormField;
    corner: string;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const formDragOrigin = useRef<{
    x: number;
    y: number;
    field: FormField;
  } | null>(null);
  const formResizeOrigin = useRef<{
    field: FormField;
    corner: string;
    w: number;
    h: number;
    x: number;
    y: number;
    pointerX: number;
    pointerY: number;
  } | null>(null);

  const [cursorMm, setCursorMm] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [snapGuide, setSnapGuide] = useState<{
    x: number | null;
    y: number | null;
  } | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);

  const [history, setHistory] = useState<HistoryEntry[]>(() => [
    {
      id: "init",
      label: "Initial state",
      at: Date.now(),
      options: { ...options },
    },
  ]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const historyRef = useRef(history);
  const historyIndexRef = useRef(historyIndex);
  const applyingHistoryRef = useRef(false);
  historyRef.current = history;
  historyIndexRef.current = historyIndex;

  const panStart = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const comparePanStart = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);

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

  // Immutable option history (debounced).
  useEffect(() => {
    if (applyingHistoryRef.current) {
      applyingHistoryRef.current = false;
      return;
    }
    const current = historyRef.current[historyIndexRef.current];
    if (!current) return;
    const label = describeOptionChange(current.options, options);
    if (!label) return;
    const timer = window.setTimeout(() => {
      const cur = historyRef.current[historyIndexRef.current];
      const nextLabel = cur ? describeOptionChange(cur.options, options) : null;
      if (!cur || !nextLabel) return;
      const nextEntry: HistoryEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        label: nextLabel,
        at: Date.now(),
        options: { ...options },
      };
      setHistory((prev) => {
        const base = prev.slice(0, historyIndexRef.current + 1);
        return [...base, nextEntry].slice(-60);
      });
      setHistoryIndex((prev) => Math.min(prev + 1, 59));
    }, 320);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options]);

  useEffect(() => {
    setHistoryIndex((idx) => clamp(idx, 0, Math.max(0, history.length - 1)));
  }, [history.length]);

  const applyHistoryIndex = useCallback(
    (nextIndex: number) => {
      const entry = historyRef.current[nextIndex];
      if (!entry) return;
      applyingHistoryRef.current = true;
      setHistoryIndex(nextIndex);
      for (const [key, value] of Object.entries(entry.options))
        setOption(key, value);
    },
    [setOption],
  );

  const undo = useCallback(() => {
    const idx = historyIndexRef.current;
    if (idx > 0) applyHistoryIndex(idx - 1);
  }, [applyHistoryIndex]);
  const redo = useCallback(() => {
    const idx = historyIndexRef.current;
    if (idx < historyRef.current.length - 1) applyHistoryIndex(idx + 1);
  }, [applyHistoryIndex]);

  const source: StudioSource | null =
    showOutput && result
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

  const compareSource: StudioSource | null = useMemo(() => {
    if (!splitCompare) return null;
    if (result && activeFile) {
      return {
        key: `compare-output:${result.name}:${result.size}:${result.blob.size}`,
        name: result.name,
        size: result.size,
        mime: result.mime,
        blob: result.blob,
      };
    }
    const other = files.find((_, i) => i !== safeIndex);
    if (other)
      return {
        key: `compare-input:${other.id}:${other.file.size}`,
        name: other.file.name,
        size: other.file.size,
        mime: other.file.type,
        blob: other.file,
      };
    return null;
  }, [splitCompare, result, activeFile, files, safeIndex]);

  const { doc, info, thumbnails, imageUrl } = useStudioDocument(
    source,
    selectedPage,
  );
  const compareDoc = useStudioDocument(compareSource, comparePage);

  useEffect(() => {
    setSelectedPage(1);
    setPan({ x: 0, y: 0 });
  }, [source?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setPan({ x: 0, y: 0 });
  }, [selectedPage]);
  useEffect(() => {
    setComparePage(1);
    setComparePan({ x: 0, y: 0 });
  }, [compareSource?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const pageCount = info?.pages && info.pages > 0 ? info.pages : 1;
  useEffect(() => {
    if (selectedPage > pageCount) setSelectedPage(pageCount);
  }, [pageCount, selectedPage]);
  const comparePageCount =
    compareDoc.info?.pages && compareDoc.info.pages > 0
      ? compareDoc.info.pages
      : 1;
  useEffect(() => {
    if (comparePage > comparePageCount) setComparePage(comparePageCount);
  }, [comparePageCount, comparePage]);

  const zoomBy = useCallback(
    (delta: number) => {
      setZoom((current) => {
        const next = clampZoom(current + delta);
        if (syncCompare && splitCompare) setCompareZoom(next);
        return next;
      });
    },
    [syncCompare, splitCompare],
  );

  const fitWidth = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const available = Math.max(200, viewport.clientWidth - 64);
    let baseCss = 0;
    if (info?.kind === "pdf" && info.widthPt)
      baseCss = info.widthPt * (96 / 72);
    else if (info?.kind === "image" && info.widthPx) baseCss = info.widthPx;
    if (!baseCss) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const next = clampZoom(available / baseCss);
    setZoom(next);
    if (syncCompare && splitCompare) setCompareZoom(next);
    setPan({ x: 0, y: 0 });
  }, [info, syncCompare, splitCompare]);

  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const handler = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.1 : 0.9;
      setZoom((current) => {
        const next = clampZoom(current * factor);
        if (syncCompare && splitCompare) setCompareZoom(next);
        return next;
      });
    };
    node.addEventListener("wheel", handler, { passive: false });
    return () => node.removeEventListener("wheel", handler);
  }, [syncCompare, splitCompare]);

  const pageWidthCss = useMemo(() => {
    if (info?.kind === "pdf" && info.widthPt)
      return info.widthPt * (96 / 72) * zoom;
    if (info?.kind === "image" && info.widthPx) return info.widthPx * zoom;
    return 0;
  }, [info, zoom]);
  const pageHeightCss = useMemo(() => {
    if (info?.kind === "pdf" && info.heightPt)
      return info.heightPt * (96 / 72) * zoom;
    if (info?.kind === "image" && info.heightPx) return info.heightPx * zoom;
    return 0;
  }, [info, zoom]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button, a, input, select"))
      return;
    panStart.current = {
      x: event.clientX,
      y: event.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    setPanning(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const node = viewportRef.current;
    if (node && info) {
      const rect = node.getBoundingClientRect();
      const localX =
        event.clientX - rect.left - rect.width / 2 - pan.x + pageWidthCss / 2;
      const localY =
        event.clientY - rect.top - rect.height / 2 - pan.y + pageHeightCss / 2;
      const xMm = (localX / Math.max(zoom, 0.01)) * (25.4 / 96);
      const yMm = (localY / Math.max(zoom, 0.01)) * (25.4 / 96);
      if (Number.isFinite(xMm) && Number.isFinite(yMm))
        setCursorMm({ x: round(xMm, 1), y: round(yMm, 1) });

      // Magnetic guides: snap to page centre or page edge when the pointer
      // comes within a tight pixel radius, then cross-hair flash.
      const stage = node.querySelector<HTMLElement>(".studio-page-stage");
      if (stage && info?.kind === "pdf" && pageWidthCss && pageHeightCss) {
        const stageRect = stage.getBoundingClientRect();
        const px = event.clientX - stageRect.left;
        const py = event.clientY - stageRect.top;
        const threshold = 16;
        const axes = { x: null as number | null, y: null as number | null };
        if (Math.abs(px - stageRect.width / 2) < threshold) axes.x = 50;
        else if (px < threshold) axes.x = 0;
        else if (stageRect.width - px < threshold) axes.x = 100;
        if (Math.abs(py - stageRect.height / 2) < threshold) axes.y = 50;
        else if (py < threshold) axes.y = 0;
        else if (stageRect.height - py < threshold) axes.y = 100;
        setSnapGuide(axes.x !== null || axes.y !== null ? axes : null);
      } else {
        setSnapGuide(null);
      }
    }
    if (!panStart.current) return;
    const start = panStart.current;
    const next = {
      x: start.panX + (event.clientX - start.x),
      y: start.panY + (event.clientY - start.y),
    };
    setPan(next);
    if (syncCompare && splitCompare) setComparePan(next);
  };
  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!panStart.current) return;
    panStart.current = null;
    setPanning(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* noop */
    }
  };
  const onPointerLeave = () => {
    setCursorMm(null);
    setSnapGuide(null);
  };

  const onComparePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button, a, input, select"))
      return;
    comparePanStart.current = {
      x: event.clientX,
      y: event.clientY,
      panX: comparePan.x,
      panY: comparePan.y,
    };
    setComparePanning(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onComparePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!comparePanStart.current) return;
    const start = comparePanStart.current;
    const next = {
      x: start.panX + (event.clientX - start.x),
      y: start.panY + (event.clientY - start.y),
    };
    setComparePan(next);
    if (syncCompare) setPan(next);
  };
  const endComparePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!comparePanStart.current) return;
    comparePanStart.current = null;
    setComparePanning(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* noop */
    }
  };

  const selectInput = (index: number) => {
    setSelectedFileIndex(index);
    setViewMode("input");
    setSelectedPage(1);
  };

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

  const resolvedOutputName = result
    ? cleanOutputName(outputName, result.name)
    : "";
  const optionsTool = useMemo(
    () => ({
      ...tool,
      options: tool.options.filter(
        (option) =>
          ![
            "notes_json",
            "fields_json",
            "cover_title",
            "cover_note",
            "stamp_label",
            "base_url",
          ].includes(option.key),
      ),
    }),
    [tool],
  );

  const downloadResult = async () => {
    if (!result) return;
    const safeName = cleanOutputName(outputName, result.name);
    setOutputName(safeName);
    try {
      await downloadBlob(result.blob, safeName);
      toast(`Saved ${safeName}`, "success");
    } catch (downloadError) {
      toast(
        downloadError instanceof Error
          ? downloadError.message
          : "The file could not be saved.",
        "error",
      );
    }
  };

  // Keyboard shortcuts: rails/focus/undo/redo/shortcuts modal + canvas controls.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const inField = Boolean(
        target &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
          target.isContentEditable),
      );
      const modalOpen = Boolean(
        document.querySelector('[role="dialog"][aria-modal="true"]'),
      );
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key;

      if (mod && !event.altKey && key.toLowerCase() === "z") {
        if (inField) return;
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (inField || modalOpen || mod || event.altKey) return;

      if (key === "[") {
        event.preventDefault();
        setLeftOpen((v) => !v);
        setFocusMode(false);
        return;
      }
      if (key === "]") {
        event.preventDefault();
        setRightOpen((v) => !v);
        setFocusMode(false);
        return;
      }
      if (key === "?") {
        event.preventDefault();
        setShowShortcuts((v) => !v);
        return;
      }
      if (key === "Escape") {
        if (showShortcuts) {
          event.preventDefault();
          setShowShortcuts(false);
        }
        return;
      }
      if (!source) return;
      if (key.toLowerCase() === "f" && event.shiftKey) {
        event.preventDefault();
        fitWidth();
        return;
      }
      if (key.toLowerCase() === "f") {
        event.preventDefault();
        setFocusMode((v) => {
          const next = !v;
          if (next) {
            setLeftOpen(false);
            setRightOpen(false);
          } else {
            setLeftOpen(true);
            setRightOpen(true);
          }
          return next;
        });
        return;
      }
      if (key === "+" || key === "=") {
        event.preventDefault();
        zoomBy(0.1);
        return;
      }
      if (key === "-" || key === "_") {
        event.preventDefault();
        zoomBy(-0.1);
        return;
      }
      if (key === "0") {
        event.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }
      if (key === "PageDown" && info?.kind === "pdf") {
        event.preventDefault();
        setSelectedPage((page) => Math.min(pageCount, page + 1));
        return;
      }
      if (key === "PageUp" && info?.kind === "pdf") {
        event.preventDefault();
        setSelectedPage((page) => Math.max(1, page - 1));
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [source, info, pageCount, zoomBy, fitWidth, undo, redo, showShortcuts]);

  // Resizable rails
  const startResize =
    (side: "left" | "right") => (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = side === "left" ? leftWidth : rightWidth;
      const onMove = (move: PointerEvent) => {
        const delta = move.clientX - startX;
        if (side === "left")
          setLeftWidth(clamp(startWidth + delta, LEFT_MIN, LEFT_MAX));
        else setRightWidth(clamp(startWidth - delta, RIGHT_MIN, RIGHT_MAX));
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };

  const pageSizeLabel =
    info?.kind === "pdf" && info.widthPt && info.heightPt
      ? `${round(ptToMm(info.widthPt), 0)} Ã— ${round(ptToMm(info.heightPt), 0)} mm`
      : info?.kind === "image" && info.widthPx && info.heightPx
        ? `${info.widthPx} Ã— ${info.heightPx} px`
        : "â€”";
  const pageSizeHint =
    info?.kind === "pdf" && info.widthPt && info.heightPt
      ? `${round(info.widthPt, 1)} Ã— ${round(info.heightPt, 1)} pt`
      : info?.kind === "image"
        ? "Raster image"
        : undefined;

  const extLabel = (source?.name.split(".").pop() || "FILE")
    .toUpperCase()
    .slice(0, 5);
  const steps = telemetry.slice(-4);
  const storageLabel = serverJob
    ? serverJob.purged
      ? "Purged"
      : "Retained"
    : "Local only";
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!serverJob?.expiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [serverJob?.expiresAt]);
  const purgeSeconds = serverJob?.expiresAt
    ? Math.max(
        0,
        Math.round((new Date(serverJob.expiresAt).getTime() - now) / 1000),
      )
    : null;
  const purgeLabel =
    purgeSeconds === null
      ? ""
      : purgeSeconds < 60
        ? `${purgeSeconds}s`
        : `${Math.floor(purgeSeconds / 60)}:${String(purgeSeconds % 60).padStart(2, "0")}`;

  // Live preview overlay config (real option values, 60fps-friendly CSS).
  const watermarkText = String(
    options.text || options.watermark || options.watermark_text || "",
  );
  const watermarkOpacity = clamp(
    Number(options.opacity ?? 0.18) || 0.18,
    0.02,
    1,
  );
  const watermarkAngle = Number(options.angle ?? options.rotate ?? 35) || 35;
  const marginMm = clamp(
    Number(options.margin ?? options.crop ?? options.margin_mm ?? 10) || 10,
    0,
    80,
  );
  const batesPrefix = String(
    options.prefix || options.bates_prefix || "BATES-",
  );
  const batesStart = String(options.start || options.start_number || "1");
  const batesPos = String(
    options.position || options.placement || "bottom-right",
  );
  const gridMode =
    /2-?up|booklet|n-?up|grid/i.test(tool.id) ||
    /2-?up|booklet|n-?up|grid/i.test(
      String(options.layout || options.mode || ""),
    );
  const showWatermarkPreview =
    splitCompare === false &&
    /watermark/i.test(tool.id) &&
    Boolean(watermarkText);
  const showMarginPreview = /crop|margin|trim/i.test(tool.id) && marginMm > 0;
  const showBatesPreview = /bates|number/i.test(tool.id);
  const showInvertPreview =
    /dark/i.test(tool.id) &&
    String(options.mode || options.invert || "") !== "0";
  const showSelectionHandles = /crop|redact|edit|form|sign|field|annotat/i.test(
    tool.id,
  );

  // Reader export gate: reading/highlights free, server export (Word/Annotated PDF) requires PLUS.
  const notesExport = String(options.export_format || "annotated_pdf");
  const planRank =
    ({ FREE: 0, STARTER_3: 1, PLUS_5: 2, PRO_10: 3 } as Record<string, number>)[
      String((plan as any)?.planTier || "FREE")
    ] ?? 0;
  const notesServerExportLocked =
    tool.id === "pdf-reader-notes" &&
    notesExport !== "markdown" &&
    planRank < 2;
  const compareWidthCss = useMemo(() => {
    if (compareDoc.info?.kind === "pdf" && compareDoc.info.widthPt)
      return compareDoc.info.widthPt * (96 / 72) * compareZoom;
    if (compareDoc.info?.kind === "image" && compareDoc.info.widthPx)
      return compareDoc.info.widthPx * compareZoom;
    return 0;
  }, [compareDoc.info, compareZoom]);
  const compareHeightCss = useMemo(() => {
    if (compareDoc.info?.kind === "pdf" && compareDoc.info.heightPt)
      return compareDoc.info.heightPt * (96 / 72) * compareZoom;
    if (compareDoc.info?.kind === "image" && compareDoc.info.heightPx)
      return compareDoc.info.heightPx * compareZoom;
    return 0;
  }, [compareDoc.info, compareZoom]);

  const startFormDrag = (
    event: ReactPointerEvent<HTMLDivElement>,
    field: FormField,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    formDragOrigin.current = { x: event.clientX, y: event.clientY, field };
    setFormDrag({ field, dx: 0, dy: 0, x: field.x, y: field.y });
    setSelectedFieldId(field.id);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* noop */
    }
  };

  const moveFormDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!formDrag || !formDragOrigin.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = (event.clientX - formDragOrigin.current.x) / rect.width;
    const dy = (event.clientY - formDragOrigin.current.y) / rect.height;
    setFormDrag({
      ...formDrag,
      dx,
      dy,
      x: snapField(formDrag.field.x + dx),
      y: snapField(formDrag.field.y + dy),
    });
  };

  const dropFormDrag = () => {
    if (!formDrag || !formDragOrigin.current) return;
    const next = formFields.map((field) =>
      field.id === formDrag.field.id
        ? { ...field, x: formDrag.x, y: formDrag.y }
        : field,
    );
    setOption("fields_json", JSON.stringify(next));
    setFormDrag(null);
    formDragOrigin.current = null;
  };

  const startFormResize = (
    event: ReactPointerEvent<HTMLElement>,
    field: FormField,
    corner: string,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    formResizeOrigin.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      field,
      corner,
      w: field.w,
      h: field.h,
      x: field.x,
      y: field.y,
    };
    setFormResize({
      field,
      corner,
      x: field.x,
      y: field.y,
      w: field.w,
      h: field.h,
    });
    setSelectedFieldId(field.id);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* noop */
    }
  };

  const moveFormResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!formResize || !formResizeOrigin.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const origin = formResizeOrigin.current;
    const dx = (event.clientX - origin.pointerX) / rect.width;
    const dy = (event.clientY - origin.pointerY) / rect.height;
    let { x, y, w, h } = origin;
    if (origin.corner.includes("e")) w = snapField(w + dx);
    if (origin.corner.includes("s")) h = snapField(h + dy);
    if (origin.corner.includes("w")) {
      x = snapField(x + dx);
      w = snapField(w - dx);
    }
    if (origin.corner.includes("n")) {
      y = snapField(y + dy);
      h = snapField(h - dy);
    }
    w = Math.max(0.04, w);
    h = Math.max(0.04, h);
    setFormResize({ field: origin.field, corner: origin.corner, x, y, w, h });
  };

  const dropFormResize = () => {
    if (!formResize || !formResizeOrigin.current) return;
    const next = formFields.map((field) =>
      field.id === formResize.field.id
        ? {
            ...field,
            x: formResize.x,
            y: formResize.y,
            w: formResize.w,
            h: formResize.h,
          }
        : field,
    );
    setOption("fields_json", JSON.stringify(next));
    setFormResize(null);
    formResizeOrigin.current = null;
  };

  const renderCanvas = (which: "main" | "compare") => {
    const isCompare = which === "compare";
    const d = isCompare ? compareDoc : { doc, info, imageUrl };
    const z = isCompare ? compareZoom : zoom;
    const p = isCompare ? comparePan : pan;
    const pg = isCompare ? comparePage : selectedPage;
    const wCss = isCompare ? compareWidthCss : pageWidthCss;
    const hCss = isCompare ? compareHeightCss : pageHeightCss;
    const src = isCompare ? compareSource : source;
    const localInfo = d.info;

    const overlay =
      !isCompare && localInfo && localInfo.kind !== "other" ? (
        <div className="studio-overlay" aria-hidden="true">
          {showMarginPreview ? (
            <div
              className="studio-overlay__margin"
              style={{ inset: `${marginMm * (96 / 25.4) * z}px` }}
            >
              <span className="studio-overlay__margin-label num">
                {marginMm} mm
              </span>
            </div>
          ) : null}
          {gridMode ? (
            <div className="studio-overlay__grid">
              <span className="studio-overlay__grid-line is-v" />
              <span className="studio-overlay__grid-line is-h" />
            </div>
          ) : null}
          {showWatermarkPreview ? (
            <div
              className="studio-overlay__watermark"
              style={{
                opacity: watermarkOpacity,
                transform: `translate(-50%, -50%) rotate(${watermarkAngle}deg)`,
              }}
            >
              <span>{watermarkText}</span>
            </div>
          ) : null}
          {showBatesPreview ? (
            <div
              className={`studio-overlay__bates is-${batesPos.includes("top") ? "top" : "bottom"} is-${batesPos.includes("left") ? "left" : "right"}`}
            >
              <span className="num">
                {batesPrefix}
                {batesStart}
              </span>
            </div>
          ) : null}
          {showSelectionHandles ? (
            <div className="studio-overlay__selection">
              <span className="studio-overlay__handle is-tl" />
              <span className="studio-overlay__handle is-tr" />
              <span className="studio-overlay__handle is-bl" />
              <span className="studio-overlay__handle is-br" />
              <span className="studio-overlay__selection-label">Selection</span>
            </div>
          ) : null}
          {showInvertPreview ? (
            <div className="studio-overlay__invert" />
          ) : null}
          {/* magnetic snap guides: crosshairs on page centre / edges */}
          {snapGuide ? (
            <>
              {snapGuide.x !== null ? (
                <span
                  className="studio-overlay__snap is-v"
                  style={{ left: `${snapGuide.x}%`, opacity: 0.95 }}
                />
              ) : null}
              {snapGuide.y !== null ? (
                <span
                  className="studio-overlay__snap is-h"
                  style={{ top: `${snapGuide.y}%`, opacity: 0.95 }}
                />
              ) : null}
              {snapGuide.x !== null ? (
                <span
                  className="snap-cross snap-cross--v"
                  style={{ left: `${snapGuide.x}%` }}
                />
              ) : null}
              {snapGuide.y !== null ? (
                <span
                  className="snap-cross snap-cross--h"
                  style={{ top: `${snapGuide.y}%` }}
                />
              ) : null}
            </>
          ) : null}
        </div>
      ) : null;

    return (
      <div
        className="studio-viewport"
        data-panning={(isCompare ? comparePanning : panning) ? "true" : "false"}
        ref={isCompare ? undefined : viewportRef}
        onPointerDown={isCompare ? onComparePointerDown : onPointerDown}
        onPointerMove={isCompare ? onComparePointerMove : onPointerMove}
        onPointerUp={isCompare ? endComparePan : endPan}
        onPointerCancel={isCompare ? endComparePan : endPan}
        onPointerLeave={isCompare ? undefined : onPointerLeave}
      >
        {!src ? (
          <div className="studio-canvas-empty">
            <span className="studio-canvas-empty__icon" aria-hidden="true">
              <FileText size={30} />
            </span>
            <strong>
              {isCompare
                ? "No comparison document"
                : "Add a file to open the studio canvas"}
            </strong>
            <p>
              {isCompare
                ? "Run a tool to compare input vs output, or add a second file."
                : "Real page dimensions, PDF metadata and a zoomable page preview appear here as soon as a file is staged."}
            </p>
          </div>
        ) : localInfo?.loading ? (
          <div className="studio-canvas-empty">
            <LoaderCircle size={26} className="spin" aria-hidden="true" />
            <strong>Reading {src.name}</strong>
            <p>Measuring page geometry and reading document properties.</p>
          </div>
        ) : localInfo?.kind === "pdf" && d.doc ? (
          <div
            className="studio-page-stage"
            style={{
              transform: `translate(${p.x}px, ${p.y}px)`,
              width: wCss || undefined,
              height: hCss || undefined,
            }}
          >
            <PdfPageCanvas doc={d.doc} pageNumber={pg} zoom={z} />
            {overlay}
            {!isCompare &&
            tool.id === "create-pdf-form" &&
            localInfo?.kind === "pdf" ? (
              <div
                className="form-field-layer"
                onPointerMove={
                  formDrag
                    ? moveFormDrag
                    : formResize
                      ? moveFormResize
                      : undefined
                }
                onPointerUp={
                  formDrag
                    ? dropFormDrag
                    : formResize
                      ? dropFormResize
                      : undefined
                }
                onPointerCancel={
                  formDrag
                    ? dropFormDrag
                    : formResize
                      ? dropFormResize
                      : undefined
                }
              >
                {formFields
                  .filter((field) => field.page === pg)
                  .map((field) => {
                    const drag =
                      formDrag?.field.id === field.id ? formDrag : null;
                    const resize =
                      formResize?.field.id === field.id ? formResize : null;
                    const display = drag
                      ? { ...field, x: drag.x, y: drag.y }
                      : resize
                        ? {
                            ...field,
                            x: resize.x,
                            y: resize.y,
                            w: resize.w,
                            h: resize.h,
                          }
                        : field;
                    return (
                      <div
                        key={field.id}
                        className={`form-field${selectedFieldId === field.id ? " is-selected" : ""}${drag ? " is-dragging" : ""}${resize ? " is-resizing" : ""}`}
                        style={{
                          left: `${display.x * 100}%`,
                          top: `${display.y * 100}%`,
                          width: `${display.w * 100}%`,
                          height: `${display.h * 100}%`,
                        }}
                        onPointerDown={(event) => startFormDrag(event, field)}
                        role="button"
                        tabIndex={0}
                        aria-label={`${field.label}, ${field.type}${field.required ? ", required" : ""}`}
                      >
                        <span className="form-field__label">{field.label}</span>
                        <span className="form-field__type">{field.type}</span>
                        {selectedFieldId === field.id ? (
                          <>
                            {["tl", "tr", "bl", "br"].map((corner) => (
                              <span
                                key={corner}
                                className={`form-field__handle is-${corner}`}
                                onPointerDown={(event) =>
                                  startFormResize(event, field, corner)
                                }
                                aria-label={`Resize ${corner}`}
                              />
                            ))}
                          </>
                        ) : null}
                      </div>
                    );
                  })}
              </div>
            ) : null}
          </div>
        ) : localInfo?.kind === "image" && d.imageUrl ? (
          <div
            className="studio-page-stage"
            style={{
              transform: `translate(${p.x}px, ${p.y}px)`,
              width: wCss || undefined,
              height: hCss || undefined,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={d.imageUrl}
              alt={localInfo.fileName}
              className="studio-canvas__image"
              style={{ width: wCss || undefined, height: hCss || undefined }}
              draggable={false}
            />
            {overlay}
          </div>
        ) : (
          <div className="studio-canvas-empty">
            <span className="studio-canvas-empty__icon" aria-hidden="true">
              <FileText size={30} />
            </span>
            <strong>{extLabel} preview is not available in this canvas</strong>
            <p>
              {localInfo?.error
                ? localInfo.error
                : `${localInfo?.fileName ?? src.name} is staged and ready to process. Measured file properties are listed in the inspector on the right.`}
            </p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={`studio-shell${focusMode ? " is-focus" : ""}${splitCompare ? " is-split" : ""}`}
      data-studio-layout="3-pane"
      data-studio-tool={tool.id}
      style={{
        gridTemplateColumns: `${leftOpen && !focusMode ? leftWidth : 0}px minmax(0, 1fr) ${rightOpen && !focusMode ? rightWidth : 0}px`,
      }}
    >
      {/* left rail */}
      <AnimatePresence initial={false}>
        {leftOpen && !focusMode ? (
          <motion.aside
            key="left-rail"
            className="studio-left"
            aria-label="Files and page thumbnails"
            initial={reduce ? false : { opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: -16 }}
            transition={SPRING_GENTLE}
          >
            <div className="studio-pane-head">
              <span className="studio-pane-title">
                <Layers size={15} aria-hidden="true" /> Files
              </span>
              <div className="studio-pane-head__actions">
                <span className="badge">{files.length}</span>
                <button
                  type="button"
                  className="studio-tool"
                  aria-label="Collapse left rail"
                  title="Collapse left rail ([)"
                  onClick={() => setLeftOpen(false)}
                >
                  <PanelLeftClose size={14} />
                </button>
              </div>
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
                  data-active={
                    viewMode === "input" && index === safeIndex
                      ? "true"
                      : "false"
                  }
                >
                  <button
                    type="button"
                    className="studio-file__main"
                    onClick={() => selectInput(index)}
                    title={item.file.name}
                  >
                    <span className="studio-file__thumb">
                      {item.thumb ? (
                        <img src={item.thumb} alt="" decoding="async" />
                      ) : (
                        (item.file.name.split(".").pop() || "FILE")
                          .slice(0, 4)
                          .toUpperCase()
                      )}
                    </span>
                    <span className="studio-file__meta">
                      <strong>{item.file.name}</strong>
                      <small>
                        {formatBytes(item.file.size)}
                        {item.pages ? ` Â· ${item.pages} p` : ""}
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
                <div
                  className="studio-file studio-file--output"
                  data-active={viewMode === "output" ? "true" : "false"}
                >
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
                      <small>{formatBytes(result.size)} Â· Output</small>
                    </span>
                  </button>
                </div>
              ) : null}

              {!files.length && !result ? (
                <p className="studio-empty-note">
                  No file staged yet. Add a file to inspect real page geometry
                  and metadata here.
                </p>
              ) : null}
            </div>

            {info?.kind === "pdf" && info.pages ? (
              <div className="studio-pages">
                <div className="studio-pane-subhead">
                  <span>Pages</span>
                  <span className="num">
                    {thumbnails.length < info.pages
                      ? `first ${MAX_THUMBNAILS} of ${info.pages}`
                      : info.pages}
                  </span>
                </div>
                <div className="studio-thumb-grid">
                  {Array.from({
                    length: Math.min(info.pages, MAX_THUMBNAILS),
                  }).map((_, index) => (
                    <button
                      key={index}
                      type="button"
                      className="studio-thumb"
                      data-active={
                        selectedPage === index + 1 ? "true" : "false"
                      }
                      onClick={() => setSelectedPage(index + 1)}
                      aria-label={`Go to page ${index + 1}`}
                      aria-current={
                        selectedPage === index + 1 ? "page" : undefined
                      }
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
          </motion.aside>
        ) : null}
      </AnimatePresence>

      {/* resize handle left */}
      {leftOpen && !focusMode ? (
        <div
          className="studio-resize-handle is-left"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize left rail"
          tabIndex={0}
          onPointerDown={startResize("left")}
          onDoubleClick={() => setLeftWidth(220)}
        />
      ) : (
        <div className="studio-rail-collapsed is-left">
          <button
            type="button"
            className="studio-tool"
            aria-label="Open left rail"
            title="Open left rail ([)"
            onClick={() => {
              setLeftOpen(true);
              setFocusMode(false);
            }}
          >
            <PanelLeftOpen size={15} />
          </button>
        </div>
      )}

      {/* center pane */}
      <section
        className="studio-center"
        aria-label={`${tool.name} document canvas`}
      >
        <div
          className="studio-toolbar"
          role="toolbar"
          aria-label="Canvas controls"
        >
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
            <button
              type="button"
              className={`studio-tool studio-tool--label${splitCompare ? " is-active" : ""}`}
              data-active={splitCompare ? "true" : "false"}
              onClick={() => setSplitCompare((v) => !v)}
              title="Split-screen compare ([◫])"
              aria-pressed={splitCompare}
            >
              <Columns2 size={14} aria-hidden="true" /> [◫]
            </button>
            {splitCompare ? (
              <button
                type="button"
                className={`studio-tool studio-tool--label${syncCompare ? " is-active" : ""}`}
                data-active={syncCompare ? "true" : "false"}
                onClick={() => setSyncCompare((v) => !v)}
                aria-pressed={syncCompare}
                title="Sync scroll/zoom lock"
              >
                <Link2 size={13} aria-hidden="true" />{" "}
                {syncCompare ? "Sync" : "Free"}
              </button>
            ) : null}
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
            <span
              className="studio-toolbar__page num"
              data-testid="studio-page-indicator"
            >
              {info?.kind === "pdf" ? `${selectedPage} / ${pageCount}` : "â€”"}
            </span>
            <button
              type="button"
              className="studio-tool"
              onClick={() =>
                setSelectedPage((page) => Math.min(pageCount, page + 1))
              }
              disabled={
                !info || info.kind !== "pdf" || selectedPage >= pageCount
              }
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
            <span
              className="studio-toolbar__zoom num"
              data-testid="studio-zoom"
            >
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
            <button
              type="button"
              className="studio-tool studio-tool--label"
              onClick={fitWidth}
              disabled={!source}
            >
              Fit
            </button>
            <button
              type="button"
              className="studio-tool studio-tool--label"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
                if (syncCompare) {
                  setCompareZoom(1);
                  setComparePan({ x: 0, y: 0 });
                }
              }}
              disabled={!source}
            >
              100%
            </button>
          </div>

          <div className="studio-toolbar__group">
            <button
              type="button"
              className="studio-tool"
              aria-label="Undo"
              title="Undo (Ctrl/Cmd+Z)"
              onClick={undo}
              disabled={historyIndex <= 0}
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              className="studio-tool"
              aria-label="Redo"
              title="Redo (Ctrl/Cmd+Shift+Z)"
              onClick={redo}
              disabled={historyIndex >= history.length - 1}
            >
              <Redo2 size={14} />
            </button>
            <button
              type="button"
              className="studio-tool studio-tool--label"
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              onClick={() => setShowShortcuts(true)}
            >
              ?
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
              {progress.detail ? (
                <p className="studio-progress__detail">{progress.detail}</p>
              ) : null}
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

          <div
            className={`studio-canvas-split${splitCompare ? " is-split" : ""}`}
          >
            <div className="studio-canvas-pane">
              {splitCompare ? (
                <div className="studio-canvas-pane__label">
                  <span>{showOutput ? "Output" : "Input"}</span>
                  <span className="num">{source?.name || "â€”"}</span>
                </div>
              ) : null}
              <div
                className="studio-ruler studio-ruler--top"
                aria-hidden="true"
              >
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
              <div
                className="studio-ruler studio-ruler--left"
                aria-hidden="true"
              >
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
              {renderCanvas("main")}
            </div>

            {splitCompare ? (
              <div className="studio-canvas-pane is-compare">
                <div className="studio-canvas-pane__label">
                  <span>
                    {result && activeFile ? "Compare (output)" : "Compare"}
                  </span>
                  <span className="num">
                    {compareSource?.name || "No second document"}
                  </span>
                  <span
                    className="studio-compare-zoom"
                    role="group"
                    aria-label="Compare pane zoom"
                  >
                    <button
                      type="button"
                      className="studio-tool"
                      onClick={() =>
                        setCompareZoom((value) => clampZoom(value - 0.1))
                      }
                      aria-label="Compare zoom out"
                    >
                      <Minus size={12} />
                    </button>
                    <span className="num">
                      {Math.round(compareZoom * 100)}%
                    </span>
                    <button
                      type="button"
                      className="studio-tool"
                      onClick={() =>
                        setCompareZoom((value) => clampZoom(value + 0.1))
                      }
                      aria-label="Compare zoom in"
                    >
                      <Plus size={12} />
                    </button>
                  </span>
                  {compareDoc.info?.kind === "pdf" ? (
                    <span className="studio-canvas-pane__pager">
                      <button
                        type="button"
                        className="studio-tool"
                        onClick={() =>
                          setComparePage((p) => Math.max(1, p - 1))
                        }
                        disabled={comparePage <= 1}
                        aria-label="Compare previous page"
                      >
                        <ChevronLeft size={13} />
                      </button>
                      <span className="num">
                        {comparePage}/{comparePageCount}
                      </span>
                      <button
                        type="button"
                        className="studio-tool"
                        onClick={() =>
                          setComparePage((p) =>
                            Math.min(comparePageCount, p + 1),
                          )
                        }
                        disabled={comparePage >= comparePageCount}
                        aria-label="Compare next page"
                      >
                        <ChevronRight size={13} />
                      </button>
                    </span>
                  ) : null}
                </div>
                {renderCanvas("compare")}
              </div>
            ) : null}
          </div>
        </div>

        <div className="studio-statusbar studio-statusbar--telemetry">
          <span className="studio-statusbar__item">
            <strong>XY</strong>{" "}
            <span className="num">
              {cursorMm
                ? `${cursorMm.x.toFixed(1)} / ${cursorMm.y.toFixed(1)} mm`
                : "â€” / â€”"}
            </span>
          </span>
          <span className="studio-statusbar__item">
            <strong>Zoom</strong>{" "}
            <span className="num">
              {Math.round((splitCompare ? zoom : zoom) * 100)}%
            </span>
          </span>
          <span className="studio-statusbar__item">
            <strong>Page</strong>{" "}
            <span className="num">
              {info?.kind === "pdf" ? `${selectedPage} of ${pageCount}` : "â€”"}
            </span>
          </span>
          <span className="studio-statusbar__item">
            <strong>Mode</strong>{" "}
            <span>
              {tool.name}
              {splitCompare ? " Â· compare" : ""}
            </span>
          </span>
          <span className="studio-statusbar__item">
            <strong>Storage</strong>{" "}
            <span>
              {storageLabel}
              {purgeSeconds !== null ? ` · Auto-Purge ${purgeLabel}` : ""}
              {serverJob?.retentionHours
                ? ` · ${serverJob.retentionHours}h`
                : ""}
            </span>
            <button
              type="button"
              className="studio-purge-btn"
              onClick={onPurge}
              disabled={purging || !serverJob || serverJob.purged}
            >
              {purging
                ? "Deleting…"
                : serverJob?.purged
                  ? "Deleted"
                  : "Delete Now"}
            </button>
          </span>
          <span className="studio-statusbar__hint">
            {info?.kind === "pdf"
              ? "Drag to pan Â· Ctrl/âŒ˜+wheel Â· +/-/0 Â· Shift+F fit Â· [ ] rails Â· F focus Â· ?"
              : "Drag to pan Â· +/- zoom Â· 0 reset Â· Shift+F fit Â· [ ] rails Â· F focus Â· ?"}
          </span>
        </div>
      </section>

      {/* resize handle right */}
      {rightOpen && !focusMode ? (
        <div
          className="studio-resize-handle is-right"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize inspector"
          tabIndex={0}
          onPointerDown={startResize("right")}
          onDoubleClick={() => setRightWidth(300)}
        />
      ) : (
        <div className="studio-rail-collapsed is-right">
          <button
            type="button"
            className="studio-tool"
            aria-label="Open inspector"
            title="Open inspector (])"
            onClick={() => {
              setRightOpen(true);
              setFocusMode(false);
            }}
          >
            <PanelRightOpen size={15} />
          </button>
        </div>
      )}

      {/* right inspector */}
      <AnimatePresence initial={false}>
        {rightOpen && !focusMode ? (
          <motion.aside
            key="right-rail"
            className="studio-right"
            aria-label="Studio inspector"
            initial={reduce ? false : { opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: 16 }}
            transition={SPRING_GENTLE}
          >
            <div className="studio-pane-head studio-pane-head--right">
              <span className="studio-pane-title">
                <ShieldCheck size={15} aria-hidden="true" /> Inspector
              </span>
              <button
                type="button"
                className="studio-tool"
                aria-label="Collapse inspector"
                title="Collapse inspector (])"
                onClick={() => setRightOpen(false)}
              >
                <PanelRightClose size={14} />
              </button>
            </div>

            <motion.section
              className="studio-section"
              variants={fadeUp}
              initial={reduce ? false : "hidden"}
              animate="show"
            >
              <div className="studio-section__head">
                <span className="studio-section-title">
                  <ShieldCheck size={15} aria-hidden="true" /> Document
                  properties
                </span>
                <span
                  className={`badge ${tool.serverOnly ? "" : "badge--green"}`}
                >
                  {tool.serverOnly ? "Encrypted cloud" : "On-device"}
                </span>
              </div>
              <div className="studio-props">
                <PropRow label="File" value={info?.fileName ?? "â€”"} />
                <PropRow
                  label="Size"
                  value={info ? formatBytes(info.fileSize) : "â€”"}
                />
                <PropRow
                  label="Type"
                  value={
                    info
                      ? info.kind === "pdf"
                        ? "PDF"
                        : info.mime || extLabel
                      : "â€”"
                  }
                />
                <PropRow
                  label="Pages"
                  value={info?.pages ? String(info.pages) : "â€”"}
                />
                <PropRow
                  label="Page size"
                  value={pageSizeLabel}
                  hint={pageSizeHint}
                />
                <PropRow
                  label="Rotation"
                  value={info?.kind === "pdf" ? `${info.rotation}Â°` : "â€”"}
                />
                <PropRow
                  label="Text on page"
                  value={
                    info?.kind === "pdf" && info.textChars !== null
                      ? `${info.textChars} chars`
                      : "â€”"
                  }
                />
                <PropRow
                  label="Title"
                  value={
                    info?.title ?? (info?.kind === "pdf" ? "Not set" : "â€”")
                  }
                />
                <PropRow
                  label="Author"
                  value={
                    info?.author ?? (info?.kind === "pdf" ? "Not set" : "â€”")
                  }
                />
                <PropRow
                  label="Creator"
                  value={
                    info?.creator ?? (info?.kind === "pdf" ? "Not set" : "â€”")
                  }
                />
                <PropRow
                  label="Producer"
                  value={
                    info?.producer ?? (info?.kind === "pdf" ? "Not set" : "â€”")
                  }
                />
                <PropRow label="PDF version" value={info?.version ?? "â€”"} />
                <PropRow
                  label="Encrypted"
                  value={
                    info?.kind === "pdf" && info.encrypted !== null
                      ? info.encrypted
                        ? "Yes"
                        : "No"
                      : "â€”"
                  }
                />
              </div>
              {info?.kind === "pdf" && info.textPreview ? (
                <p className="studio-text-preview" title={info.textPreview}>
                  â€œ{info.textPreview}â€
                </p>
              ) : null}
            </motion.section>

            {tool.id === "pdf-reader-notes" ? (
              <motion.section
                className="studio-section"
                variants={fadeUp}
                initial={reduce ? false : "hidden"}
                animate="show"
              >
                <div className="studio-section__head">
                  <span className="studio-section-title">Reader & notes</span>
                  <span className="studio-section__meta">Distraction-free</span>
                </div>
                <div className="studio-section__body">
                  <ReaderPanel
                    doc={doc}
                    pageNumber={selectedPage}
                    pageWidthPt={info?.widthPt ?? null}
                    pageHeightPt={info?.heightPt ?? null}
                    options={options}
                    setOption={setOption}
                    onRun={onRun}
                    locked={notesServerExportLocked}
                    sourceName={source?.name}
                  />
                </div>
              </motion.section>
            ) : null}

            {tool.id === "create-pdf-form" ? (
              <motion.section
                className="studio-section"
                variants={fadeUp}
                initial={reduce ? false : "hidden"}
                animate="show"
              >
                <div className="studio-section__head">
                  <span className="studio-section-title">Form fields</span>
                  <span className="studio-section__meta">
                    Drag/drop builder
                  </span>
                </div>
                <div className="studio-section__body">
                  <FormBuilderPanel
                    options={options}
                    setOption={setOption}
                    selectedPage={selectedPage}
                    pageCount={pageCount}
                  />
                </div>
              </motion.section>
            ) : null}

            {tool.id === "pdf-portfolio" ? (
              <motion.section
                className="studio-section"
                variants={fadeUp}
                initial={reduce ? false : "hidden"}
                animate="show"
              >
                <div className="studio-section__head">
                  <span className="studio-section-title">
                    Portfolio contents
                  </span>
                  <span className="studio-section__meta">
                    {files.length} file{files.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="studio-section__body">
                  <PortfolioPanel
                    files={files}
                    options={options}
                    setOption={setOption}
                    onAddFiles={onAddFiles}
                  />
                </div>
              </motion.section>
            ) : null}

            {tool.id === "qr-verify-stamp" ? (
              <motion.section
                className="studio-section"
                variants={fadeUp}
                initial={reduce ? false : "hidden"}
                animate="show"
              >
                <div className="studio-section__head">
                  <span className="studio-section-title">
                    Verification seal
                  </span>
                  <span className="studio-section__meta">PRO</span>
                </div>
                <div className="studio-section__body">
                  <QrPanel
                    file={activeFile?.file ?? null}
                    options={options}
                    setOption={setOption}
                  />
                </div>
              </motion.section>
            ) : null}

            {tool.id === "pdf-link-checker" ? (
              <motion.section
                className="studio-section"
                variants={fadeUp}
                initial={reduce ? false : "hidden"}
                animate="show"
              >
                <div className="studio-section__head">
                  <span className="studio-section-title">Audit report</span>
                  <span className="studio-section__meta">
                    {phase === "done" ? "Ready" : "Waiting"}
                  </span>
                </div>
                <div className="studio-section__body">
                  <LinkCheckerPanel result={result} phase={phase} options={options} setOption={setOption} />
                </div>
              </motion.section>
            ) : null}

            {tool.options.length ? (
              <motion.section
                className="studio-section"
                variants={fadeUp}
                initial={reduce ? false : "hidden"}
                animate="show"
              >
                <div className="studio-section__head">
                  <span className="studio-section-title">Controls</span>
                  <span className="studio-section__meta">Live preview</span>
                </div>
                <div className="studio-section__body studio-options">
                  <OptionControls
                    tool={optionsTool}
                    options={options}
                    setOption={setOption}
                  />
                </div>
              </motion.section>
            ) : null}

            <motion.section
              className="studio-section"
              variants={fadeUp}
              initial={reduce ? false : "hidden"}
              animate="show"
            >
              <div className="studio-section__head">
                <span className="studio-section-title">Run</span>
                {phase === "processing" ? (
                  <span className="studio-section__meta num">
                    {Math.round(progress.percent)}%
                  </span>
                ) : phase === "done" ? (
                  <span className="studio-section__meta">Complete</span>
                ) : null}
              </div>
              <div className="studio-section__body studio-run">
                {tierLocked ? (
                  <>
                    <p className="studio-run__hint">
                      {tool.name} requires {tierLabel(requiredTier)}. Preview
                      the studio now, then upgrade to run files.
                    </p>
                    <a
                      className="btn btn--primary studio-run__btn"
                      href="/billing"
                    >
                      <Lock size={15} aria-hidden="true" /> Upgrade to{" "}
                      {tierLabel(requiredTier)}
                    </a>
                  </>
                ) : notesServerExportLocked ? (
                  <>
                    <p className="studio-run__hint">
                      Exporting notes to Word/Annotated PDF requires PLUS.
                      Markdown export is free.
                    </p>
                    <a
                      className="btn btn--primary studio-run__btn"
                      href="/billing"
                    >
                      <Lock size={15} aria-hidden="true" /> Upgrade to PLUS
                    </a>
                  </>
                ) : phase === "processing" ? (
                  <button
                    type="button"
                    className="btn btn--primary studio-run__btn is-busy"
                    disabled
                  >
                    <LoaderCircle
                      size={15}
                      className="spin"
                      aria-hidden="true"
                    />
                    {progress.label || "Working"} Â·{" "}
                    {Math.round(progress.percent)}%
                  </button>
                ) : phase === "done" && result ? (
                  <>
                    <button
                      type="button"
                      className="btn btn--primary studio-run__btn"
                      onClick={() => void downloadResult()}
                    >
                      <Download size={15} aria-hidden="true" /> Download result
                    </button>
                    <button
                      type="button"
                      className="btn btn--small studio-run__btn-2"
                      onClick={onReset}
                    >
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
                          ? `${files.length} file${files.length === 1 ? "" : "s"} Â· ${formatBytes(files.reduce((sum, item) => sum + item.file.size, 0))}`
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
                      onBlur={() =>
                        setOutputName(cleanOutputName(outputName, result.name))
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter")
                          (event.target as HTMLInputElement).blur();
                      }}
                    />
                    <span className="num" title={resolvedOutputName}>
                      {formatBytes(result.size)}
                    </span>
                  </div>
                ) : null}
              </div>
            </motion.section>

            <motion.section
              className="studio-section"
              variants={fadeUp}
              initial={reduce ? false : "hidden"}
              animate="show"
            >
              <div className="studio-section__head">
                <span className="studio-section-title">
                  <History size={15} aria-hidden="true" /> Edit history
                </span>
                <span className="studio-section__meta num">
                  {historyIndex + 1}/{history.length}
                </span>
              </div>
              <div className="studio-history">
                <div className="studio-history__actions">
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={undo}
                    disabled={historyIndex <= 0}
                  >
                    <Undo2 size={13} /> Undo
                  </button>
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={redo}
                    disabled={historyIndex >= history.length - 1}
                  >
                    <Redo2 size={13} /> Redo
                  </button>
                </div>
                <motion.ul
                  className="studio-history__list"
                  variants={staggerContainer(0.02)}
                  initial={reduce ? false : "hidden"}
                  animate="show"
                >
                  {history.map((entry, index) => (
                    <motion.li key={entry.id} variants={staggerItem}>
                      <button
                        type="button"
                        className={`studio-history__item${index === historyIndex ? " is-active" : ""}${index > historyIndex ? " is-future" : ""}`}
                        onClick={() => applyHistoryIndex(index)}
                      >
                        <span
                          className="studio-history__dot"
                          aria-hidden="true"
                        />
                        <span className="studio-history__label">
                          {entry.label}
                        </span>
                        <span className="studio-history__time num">
                          {new Date(entry.at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                        </span>
                      </button>
                    </motion.li>
                  ))}
                </motion.ul>
              </div>
            </motion.section>

            <motion.section
              className="studio-section studio-section--purge"
              variants={fadeUp}
              initial={reduce ? false : "hidden"}
              animate="show"
            >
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
            </motion.section>
          </motion.aside>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {showShortcuts ? (
          <motion.div
            className="studio-shortcuts"
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className="studio-shortcuts__card"
              initial={reduce ? false : { opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={SPRING_GENTLE}
            >
              <div className="studio-shortcuts__head">
                <div>
                  <p className="studio-shortcuts__kicker">Studio</p>
                  <h3 className="studio-shortcuts__title">
                    Keyboard shortcuts
                  </h3>
                </div>
                <button
                  type="button"
                  className="studio-tool"
                  aria-label="Close shortcuts"
                  onClick={() => setShowShortcuts(false)}
                >
                  <X size={15} />
                </button>
              </div>
              <ul className="studio-shortcuts__list">
                {SHORTCUTS.map((item) => (
                  <li key={item.keys} className="studio-shortcuts__row">
                    <span>{item.action}</span>
                    <kbd>{item.keys}</kbd>
                  </li>
                ))}
              </ul>
            </motion.div>
            <button
              type="button"
              className="studio-shortcuts__backdrop"
              aria-label="Close"
              onClick={() => setShowShortcuts(false)}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
