"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CircleAlert,
  LoaderCircle,
  Lock,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import OpenToolsLink from "@/components/layout/OpenToolsLink";
import { Mascot } from "@/components/mascots/Mascot";
import Dropzone, { matchesAccept } from "./Dropzone";
import OptionControls from "./OptionControls";
import ProcessingStage from "./ProcessingStage";
import FocusModeToggle from "./FocusModeToggle";
import ResultCard from "./ResultCard";
import PrivacyInspector from "./PrivacyInspector";
import WorkspaceGuide from "./WorkspaceGuide";
import ToolLogo from "@/components/ui/ToolLogo";
import StudioWorkspace from "@/components/studio/StudioWorkspace";
import DeveloperApiStudio from "@/components/studio/DeveloperApiStudio";
import "./RunDock.css";
import MergeDeck from "./controls/MergeDeck";
import CompressLab from "./controls/CompressLab";
import SplitStudio from "./controls/SplitStudio";
import AiStudio from "./controls/AiStudio";
import OcrStudio from "./controls/OcrStudio";
import ConvertStudio from "./controls/ConvertStudio";
import ProtectStudio from "./controls/ProtectStudio";
import FormStudio from "./controls/FormStudio";
import UpgradeModal from "@/components/ui/UpgradeModal";
import AdSlot from "@/components/ads/AdSlot";
import ToolVisualPreview, { TOOL_PREVIEW_META } from "@/components/tools/ToolVisualPreview";
import { requiredTierForTool, tierLabel, TIER_RANK, type PlanTier } from "@/lib/plans/ui";
import {
  accentStyle,
  categoryName,
  formatBytes,
  getTool,
  POPULAR_TOOLS,
  type Tool,
} from "@/lib/tools";
import { fetchSampleFile, stashPendingFiles } from "@/lib/client/fileStore";
import { adBlockDetector } from "@/lib/client/adblockDetector";
import { getPdfPageCount, getPdfPreview } from "@/lib/pdf/pdfjs";
import {
  compressPdf,
  fillPdfForm,
  mergePdfs,
  runGenericTool,
  type CompressPreset,
  type ProgressFn,
} from "@/lib/pdf/engine";
import {
  extractPdfImages,
  groupsEvery,
  groupsFromCuts,
  parseSplitGroups,
  splitPdfBySize,
  splitPdfGroups,
} from "@/lib/pdf/split";
import { convertFiles, defaultConvertTarget, targetsForFile } from "@/lib/pdf/convert";
import { buildSummaryResult } from "@/lib/pdf/ai";
import { removeBlankPages } from "@/lib/pdf/blank";
import { runOcr } from "@/lib/pdf/ocr";
import { protectSignPdf } from "@/lib/pdf/protect";
import { AuthRequiredError, purgeServerJob, runServerJob, type ServerJobTracking } from "@/lib/client/serverJobs";
import type { ResultFile } from "@/lib/types";
import type {
  ControlProps,
  Phase,
  RunConfig,
  ServerJobState,
  StagedFile,
  TelemetryEntry,
  WorkspaceDetail,
} from "./types";

function uid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

async function enrichFile(file: File): Promise<Partial<StagedFile>> {
  try {
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".pdf") || file.type === "application/pdf") {
      const preview = await getPdfPreview(file, 1, 260);
      return { thumb: preview.pagePreviews[0], pages: preview.pages };
    }
    if (file.type.startsWith("image/")) return { thumb: URL.createObjectURL(file) };
  } catch {
    /* preview is best-effort */
  }
  return {};
}

function appendTelemetry(prev: TelemetryEntry[], percent: number, label?: string, detail?: string): TelemetryEntry[] {
  if (!label) return prev;
  const last = prev[prev.length - 1];
  if (last && last.label === label && last.detail === detail) return prev;
  const entry: TelemetryEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label,
    detail,
    percent: Math.round(percent),
    at: Date.now(),
  };
  return [...prev.slice(-6), entry];
}

function runLabel(tool: Tool): string {
  switch (tool.id) {
    case "merge-pdf": return "Merge PDFs";
    case "compress-pdf": return "Compress PDF";
    case "split-pdf": return "Split PDF";
    case "convert-pdf": return "Convert files";
    case "office-convert": return "Convert files";
    case "ai-pdf": return "Save summary";
    case "study-ai": return "Save summary";
    case "ocr-pdf": return "Run OCR";
    case "protect-sign": return "Sign & protect";
    case "esign-studio": return "Sign & protect";
    case "form-filler": return "Fill & flatten";
    case "protect-pdf": return "Encrypt PDF";
    case "unlock-pdf": return "Unlock PDF";
    default: return tool.name;
  }
}

const DEFAULT_RUN_CONFIG: RunConfig = {
  compressPreset: "balanced",
  compressDpi: 132,
  compressQuality: 74,
  splitMode: "ranges",
  splitEvery: 2,
  splitSize: 2,
  cuts: [],
  aiSentences: 5,
  protect: {
    sigScope: "last",
    watermarkOpacity: 0.16,
    watermarkColor: "ink",
    watermarkSize: 1,
    scrub: true,
    signatureMode: "draw",
  },
};

function relatedTools(tool: Tool): Tool[] {
  const sameCategory = POPULAR_TOOLS.concat([]).filter((entry) => entry.category === tool.category && entry.id !== tool.id);
  const pool = [...sameCategory, ...POPULAR_TOOLS.filter((entry) => entry.id !== tool.id && entry.category !== tool.category)];
  const seen = new Set<string>();
  const picked: Tool[] = [];
  for (const entry of pool) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    picked.push(entry);
    if (picked.length >= 4) break;
  }
  return picked;
}

export default function ToolWorkspace({
  tool,
  presetOptions,
  forceOptionKey,
}: {
  tool: Tool;
  presetOptions?: Record<string, string | number | boolean>;
  forceOptionKey?: string;
}) {
  const studio = useStudio();
  const {
    toast, queueStart, queueUpdate, queueComplete, queueFail, rememberFile, consumePending,
    setPageDropHandler, nativeApp, openAuth, account, accountReady, openSignInGate, closeSignInGate, signInGate,
  } = studio;
  const myTier: PlanTier = (studio.plan.planTier as PlanTier) || (studio.plan.effective === "PRO" ? "PRO_10" : "FREE");
  const requiredTier = requiredTierForTool(tool.id);
  const rankRequired = TIER_RANK[requiredTier];
  const rankMine = TIER_RANK[myTier];
  // FREE users may run one high-tier server tool per day as a trial; paid
  // tiers are restricted to their plan level (has_feature_access).
  const highToolTrial = myTier === "FREE" && requiredTier !== "FREE" && (studio.plan.highToolsRemaining ?? 0) > 0;
  const tierLocked = studio.plan.enforced && !highToolTrial && rankRequired > rankMine;

  const [files, setFiles] = useState<StagedFile[]>([]);
  const [options, setOptions] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const option of tool.options) {
      map[option.key] = option.value ?? option.default ?? "";
    }
    // Apply preset overrides (high-intent URL presets pre-configure options)
    if (presetOptions) {
      for (const [key, val] of Object.entries(presetOptions)) {
        map[key] = String(val);
      }
    }
    return map;
  });
  const [runConfig, setRunConfigState] = useState<RunConfig>(DEFAULT_RUN_CONFIG);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState({ percent: 0, label: "", detail: "" });
  const [telemetry, setTelemetry] = useState<TelemetryEntry[]>([]);
  const [result, setResult] = useState<ResultFile | null>(null);
  const [serverJob, setServerJob] = useState<ServerJobState | null>(null);
  const [purging, setPurging] = useState(false);
  const [detail, setDetail] = useState<WorkspaceDetail>({});
  const [error, setError] = useState<string | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const booted = useRef(false);
  const runRef = useRef<() => Promise<void>>(async () => {});

  const totalSize = files.reduce((sum, item) => sum + item.file.size, 0);
  const related = useMemo(() => relatedTools(tool), [tool]);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  const resetWorkspace = useCallback(() => {
    setFiles([]);
    setResult(null);
    setServerJob(null);
    setPurging(false);
    setDetail({});
    setTelemetry([]);
    setProgress({ percent: 0, label: "", detail: "" });
    setError(null);
    setPhase("idle");
    phaseRef.current = "idle";
  }, []);

  /* Bring the processing stage into view the moment a run starts, even if the
     user tapped Convert from the bottom of a long option panel. */
  useEffect(() => {
    if (phase !== "processing") return;
    const node = workspaceRef.current;
    if (!node) return;
    const top = node.getBoundingClientRect().top + window.scrollY;
    const offset = 66;
    const target = Math.max(0, top - offset);
    if (Math.abs(window.scrollY - target) > 140) {
      window.scrollTo({ top: target, behavior: "smooth" });
    }
  }, [phase]);

  const setRunConfig = useCallback((patch: Partial<RunConfig>) => {
    setRunConfigState((current) => ({ ...current, ...patch }));
  }, []);

  const setOption = useCallback((key: string, value: string) => {
    setOptions((current) => ({ ...current, [key]: value }));
  }, []);

  const addFiles = useCallback(
    (incoming: File[]) => {
      if (!incoming.length) return;
      // Ad-block gate owns the screen while a blocker is active; do not stage
      // files or open the sign-in gate underneath it.
      if (adBlockDetector.getSnapshot().blocked) return;
      if (phaseRef.current === "processing") {
        toast("Hold on - let this run finish first.", "error");
        return;
      }
      const accepted = incoming.filter((file) => matchesAccept(file, tool.accept));
      const rejected = incoming.length - accepted.length;
      if (rejected > 0) {
        toast(`${rejected} file${rejected === 1 ? "" : "s"} skipped - ${tool.name} accepts ${tool.accept.join(", ")}`, "error");
      }
      if (!accepted.length) return;
      // Guests can browse and open every tool. The sign-in gate appears only
      // once they actually choose or drop a file, and the selection is kept
      // for the post-sign-in return to this same tool.
      if (!account) {
        stashPendingFiles(accepted);
        openSignInGate({
          toolId: tool.id,
          toolName: tool.name,
          files: accepted,
          mode: "upload",
        });
        return;
      }
      const entries: StagedFile[] = accepted.map((file) => ({ id: uid(), file }));
      setFiles((prev) => (tool.multiple ? [...prev, ...entries] : entries.slice(-1)));
      setResult(null);
      setServerJob(null);
      setPurging(false);
      setDetail({});
      setError(null);
      setTelemetry([]);
      setProgress({ percent: 0, label: "", detail: "" });
      setPhase("idle");
      accepted.forEach((file) => {
        rememberFile({ file, toolId: tool.id, role: "input" });
        void enrichFile(file).then((patch) => {
          setFiles((prev) => prev.map((item) => (item.file === file ? { ...item, ...patch } : item)));
        });
      });
    },
    [tool, toast, rememberFile, account, openSignInGate],
  );

  const removeFile = useCallback((id: string) => {
    setFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.thumb && target.thumb.startsWith("blob:")) URL.revokeObjectURL(target.thumb);
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const loadSample = useCallback(
    async (autoRun = false) => {
      setSampleLoading(true);
      try {
        const file = await fetchSampleFile(tool);
        addFiles([file]);
        if (autoRun && account) window.setTimeout(() => void runRef.current(), 750);
      } catch {
        toast("The sample file could not be loaded.", "error");
      } finally {
        setSampleLoading(false);
      }
    },
    [tool, addFiles, toast, account],
  );

  const run = useCallback(async () => {
    if (phaseRef.current === "processing") return;
    // Block tool execution for free/guest sessions with an active blocker.
    // Paid sessions have the detector disarmed and resolve immediately.
    if (!(await adBlockDetector.ensureAllowed())) return;
    if (!files.length) {
      toast("Add a file first.", "error");
      return;
    }
    if (!account) {
      const rawFiles = files.map((item) => item.file);
      stashPendingFiles(rawFiles);
      openSignInGate({
        toolId: tool.id,
        toolName: tool.name,
        files: rawFiles,
        mode: "run",
      });
      return;
    }
    if (tierLocked) {
      const message = `${tool.name} requires ${tierLabel(requiredTier)}. Upgrade to unlock it.`;
      setError(message);
      setUpgradeReason(message);
      setUpgradeOpen(true);
      return;
    }
    const rawFiles = files.map((item) => item.file);
    const needsServer = tool.serverOnly || ((tool.id === "protect-sign" || tool.id === "esign-studio") && Boolean(runConfig.protect?.password));
    if (needsServer && studio.plan.enforced) {
      const maxBytes = studio.plan.maxFileMb * 1024 * 1024;
      const oversized = rawFiles.find((file) => file.size > maxBytes);
      if (oversized) {
        const message = `${oversized.name} is ${formatBytes(oversized.size)} - the ${studio.plan.name} plan allows ${studio.plan.maxFileMb} MB per secure cloud file.`;
        setError(message);
        setUpgradeReason(message);
        setUpgradeOpen(true);
        return;
      }
      if (studio.plan.dailyTasks !== null && (studio.plan.remaining ?? 0) <= 0) {
        const message = `You have used all ${studio.plan.dailyTasks} cloud tasks for today on the ${studio.plan.name} plan.`;
        setError(message);
        setUpgradeReason(message);
        setUpgradeOpen(true);
        return;
      }
      // FREE users get exactly one high-tier server tool run per day as a
      // trial; when the trial is used up the tool stays locked.
      if (myTier === "FREE" && requiredTier !== "FREE" && (studio.plan.highToolsRemaining ?? 0) <= 0) {
        const message = `${tool.name} is a high-tier cloud tool. Your Free plan includes 1 high-tier cloud tool run per day.`;
        setError(message);
        setUpgradeReason(message);
        setUpgradeOpen(true);
        return;
      }
    }
    setPhase("processing");
    phaseRef.current = "processing";
    setError(null);
    setResult(null);
    setServerJob(null);
    setPurging(false);
    setDetail({});
    setTelemetry([]);

    const trackServerJob = (info: ServerJobTracking) => {
      setServerJob((current) => {
        const same = current?.id === info.jobId;
        return {
          id: info.jobId,
          expiresAt: info.expiresAt ?? (same ? current?.expiresAt ?? null : null),
          retentionHours: info.retentionHours ?? (same ? current?.retentionHours ?? null : null),
          serverTime: info.serverTime ?? (same ? current?.serverTime ?? null : null),
          purged: false,
        };
      });
    };
    setProgress({ percent: 0, label: "Warming up the engine", detail: `${rawFiles.length} file${rawFiles.length === 1 ? "" : "s"} · ${formatBytes(totalSize)}` });

    const queueId = queueStart({
      toolId: tool.id,
      toolName: tool.name,
      fileName: rawFiles[0]?.name ?? "file",
      size: rawFiles.reduce((sum, file) => sum + file.size, 0),
    });

    const report: ProgressFn = (percent, label, detailText) => {
      const safe = Math.max(0, Math.min(100, Math.round(percent)));
      setProgress({ percent: safe, label: label ?? "", detail: detailText ?? "" });
      queueUpdate(queueId, { progress: safe, message: label ?? "" });
      setTelemetry((prev) => appendTelemetry(prev, safe, label, detailText));
    };

    try {
      let output: ResultFile;
      const extraDetail: WorkspaceDetail = {};
      switch (tool.id) {
        case "merge-pdf":
          output = await mergePdfs(rawFiles, runConfig.mergeRanges ?? [], report);
          break;
        case "compress-pdf":
          output = await compressPdf(
            rawFiles[0],
            {
              preset: runConfig.compressPreset ?? "balanced",
              dpi: runConfig.compressDpi,
              quality: runConfig.compressQuality,
            },
            report,
          );
          break;
        case "split-pdf": {
          const file = rawFiles[0];
          const total = await getPdfPageCount(file);
          const mode = runConfig.splitMode ?? "ranges";
          if (mode === "images") {
            output = await extractPdfImages(file, report);
          } else if (mode === "every") {
            const groups = groupsEvery(total, runConfig.splitEvery ?? 2);
            extraDetail.splitGroups = groups;
            output = await splitPdfGroups(file, groups, report);
          } else if (mode === "size") {
            const sized = await splitPdfBySize(file, runConfig.splitSize ?? 2, report);
            extraDetail.splitGroups = sized.groups;
            output = sized.result;
          } else {
            const cuts = runConfig.cuts ?? [];
            const groups = cuts.length
              ? groupsFromCuts(cuts, total)
              : parseSplitGroups(runConfig.splitSpec ?? "", total);
            extraDetail.splitGroups = groups;
            output = await splitPdfGroups(file, groups, report);
          }
          break;
        }
        case "split-pdf-by-size": {
          const sizeMb = Number(runConfig.splitSize ?? options.max_mb ?? 2) || 2;
          const sized = await splitPdfBySize(rawFiles[0], sizeMb, report);
          extraDetail.splitGroups = sized.groups;
          output = sized.result;
          break;
        }
        case "remove-blank-pages":
          output = await removeBlankPages(rawFiles[0], report);
          break;
        case "id-card-maker": {
          report(10, "Reading photo");
          const photo = rawFiles[0];
          const bytes = await photo.arrayBuffer();
          const { PDFDocument, rgb, StandardFonts } = await import("pdf-lib");
          const pdf = await PDFDocument.create();
          const page = pdf.addPage([336, 212]); // credit-card-ish size
          const font = await pdf.embedFont(StandardFonts.HelveticaBold);
          const font2 = await pdf.embedFont(StandardFonts.Helvetica);
          page.drawRectangle({ x: 0, y: 0, width: 336, height: 212, color: rgb(0.97, 0.96, 0.94) });
          page.drawRectangle({ x: 0, y: 160, width: 336, height: 52, color: rgb(0.12, 0.16, 0.36) });
          page.drawText(String((runConfig as any).org || (options as any).org || "FILE TO PDF"), { x: 18, y: 182, size: 16, font, color: rgb(1,1,1) });
          page.drawText("ID CARD", { x: 250, y: 182, size: 12, font, color: rgb(0.85,0.9,1) });
          const rc: any = runConfig as any;
          const name = String(rc.full_name || (options as any).full_name || "Your Name");
          const idNo = String(rc.id_number || (options as any).id_number || "ID-0001");
          const role = String(rc.role || (options as any).role || "Member");
          page.drawText(name, { x: 130, y: 120, size: 14, font, color: rgb(0.1,0.1,0.1) });
          page.drawText(`ID: ${idNo}`, { x: 130, y: 96, size: 10, font: font2, color: rgb(0.25,0.25,0.25) });
          page.drawText(`Role: ${role}`, { x: 130, y: 78, size: 10, font: font2, color: rgb(0.25,0.25,0.25) });
          page.drawText("Generated locally by File to PDF", { x: 130, y: 28, size: 7, font: font2, color: rgb(0.45,0.45,0.45) });
          report(55, "Placing photo");
          let img;
          const mime = (photo.type || "").toLowerCase();
          if (mime.includes("png")) img = await pdf.embedPng(bytes);
          else img = await pdf.embedJpg(bytes);
          const maxW = 92, maxH = 112;
          const scale = Math.min(maxW / img.width, maxH / img.height);
          const w = img.width * scale, h = img.height * scale;
          page.drawRectangle({ x: 18, y: 34, width: 98, height: 118, color: rgb(0.9,0.9,0.9) });
          page.drawImage(img, { x: 18 + (98 - w)/2, y: 34 + (118 - h)/2, width: w, height: h });
          report(90, "Creating PDF");
          const out = await pdf.save();
          const outBytes = new Uint8Array(out);
          output = { name: "id-card.pdf", blob: new Blob([outBytes.buffer as ArrayBuffer], { type: "application/pdf" }), size: outBytes.byteLength, mime: "application/pdf", meta: { source: "local" } };
          break;
        }
        case "convert-pdf":
        case "office-convert": {
          const available = targetsForFile(rawFiles[0]).map((target) => target.id);
          const target =
            runConfig.convertTarget && available.includes(runConfig.convertTarget)
              ? runConfig.convertTarget
              : defaultConvertTarget(rawFiles[0]);
          output = await convertFiles(rawFiles, target, options, report);
          break;
        }
        case "ai-pdf":
        case "summarize-pdf":
        case "study-ai": {
          const sentences = Number(runConfig.aiSentences ?? options.sentences ?? 5) || 5;
          output = await buildSummaryResult(rawFiles[0], sentences, report);
          break;
        }
        case "ocr-pdf": {
          const ocr = await runOcr(rawFiles[0], { language: options.language || "eng" }, report);
          output = ocr.result;
          extraDetail.ocrPages = ocr.pages;
          extraDetail.ocrConfidence = ocr.confidence;
          break;
        }
        case "protect-sign":
        case "esign-studio": {
          const protect = runConfig.protect ?? {};
          output = await protectSignPdf(rawFiles[0], protect, report);
          if (protect.password) {
            const signed = new File([output.blob], output.name, { type: "application/pdf" });
            const server = await runServerJob("protect-pdf", [signed], { password: protect.password }, report, trackServerJob);
            setServerJob({
              id: server.jobId,
              expiresAt: server.expiresAt ?? null,
              retentionHours: server.retentionHours ?? null,
              serverTime: server.serverTime ?? null,
              purged: false,
            });
            output = {
              name: server.name,
              blob: server.blob,
              size: server.size,
              mime: server.mime,
              meta: { ...(output.meta ?? {}), encrypted: "AES-256" },
            };
          }
          break;
        }
        case "form-filler":
          output = await fillPdfForm(rawFiles[0], runConfig.formValues ?? {}, runConfig.formFlatten !== false);
          break;
        default: {
          if (tool.serverOnly) {
            const job = await runServerJob(tool.id, rawFiles, options, report, trackServerJob);
            setServerJob({
              id: job.jobId,
              expiresAt: job.expiresAt ?? null,
              retentionHours: job.retentionHours ?? null,
              serverTime: job.serverTime ?? null,
              purged: false,
            });
            output = {
              name: job.name,
              blob: job.blob,
              size: job.size,
              mime: job.mime,
              meta: { source: "secure cloud", job: job.jobId.slice(0, 8) },
            };
          } else {
            output = await runGenericTool(tool.id, rawFiles, options, report);
          }
        }
      }

      report(100, "All done", output.name);
      setResult(output);
      setDetail(extraDetail);
      setPhase("done");
      phaseRef.current = "done";
      queueComplete(queueId, { name: output.name, blob: output.blob, size: output.size, mime: output.mime });
      rememberFile({
        file: new File([output.blob], output.name, { type: output.mime || "application/octet-stream" }),
        toolId: tool.id,
        role: "output",
        beforeBytes: totalSize,
      });
      studio.refreshAccount();
      toast(`${tool.name} finished - ${output.name}`, "success");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong while processing this file.";
      setError(message);
      setPhase("error");
      phaseRef.current = "error";
      queueFail(queueId, message);
      toast(message, "error");
      if (/upgrade|plan allows|tasks for today|daily|quota/i.test(message)) {
        setUpgradeReason(message);
        setUpgradeOpen(true);
      }
      if (err instanceof AuthRequiredError) {
        setProgress((current) => ({ ...current, label: "Sign in required", detail: message }));
      }
    }
  }, [tool, files, options, runConfig, totalSize, queueStart, queueUpdate, queueComplete, queueFail, rememberFile, toast, studio, account, openSignInGate]);

  runRef.current = run;

  /* Keyboard shortcuts: Ctrl/Cmd+Enter runs the staged file, Ctrl/Cmd+O opens
     the file picker and Escape starts over once a run has finished or failed. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key === "Enter") {
        if (phaseRef.current === "processing" || !files.length) return;
        event.preventDefault();
        void runRef.current();
        return;
      }
      if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "o") {
        event.preventDefault();
        document.querySelector<HTMLElement>("[data-workspace] [data-dropzone]")?.click();
        return;
      }
      if (event.key === "Escape" && !mod && !event.altKey) {
        if (phaseRef.current !== "done" && phaseRef.current !== "error") return;
        const target = event.target as HTMLElement | null;
        if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        resetWorkspace();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [files.length, resetWorkspace]);

  /* Boot once the session check settles: signed-in returns consume pending
     files from login or global drops; guests get the sign-in gate when a
     pending file exists. URL sample requests also wait for the gate instead
     of auto-running as a guest. */
  useEffect(() => {
    if (booted.current) return;
    if (!accountReady) return;
    booted.current = true;
    const wantsSample = new URLSearchParams(window.location.search).get("sample") === "1";
    void consumePending().then((pending) => {
      if (pending.length) addFiles(pending);
      else if (wantsSample) void loadSample(Boolean(account));
    });
    // Boot once per page session: pending handoff wins over a sample.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountReady, account]);

  useEffect(() => {
    if (!accountReady) return;
    setPageDropHandler((dropped) => addFiles(dropped));
    return () => setPageDropHandler(null);
  }, [setPageDropHandler, addFiles, accountReady]);

  /* Native inline auth (or a session refresh) can complete while the gate is
     still open. Restore the saved selection into the workspace, then close
     the gate and clear its pending copy. */
  useEffect(() => {
    if (!account || !signInGate) return;
    if (signInGate.toolId !== tool.id) return;
    const filesToRestore = signInGate.files;
    closeSignInGate();
    if (filesToRestore.length) addFiles(filesToRestore);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, signInGate, tool.id]);

  const purgeServerFiles = useCallback(async () => {
    if (!serverJob || serverJob.purged) return;
    setPurging(true);
    try {
      await purgeServerJob(serverJob.id);
      setServerJob((current) => (current && current.id === serverJob.id ? { ...current, purged: true } : current));
      toast("Processed files deleted from the server.", "success");
    } catch (purgeError) {
      toast(purgeError instanceof Error ? purgeError.message : "Could not delete processed files.", "error");
    } finally {
      setPurging(false);
    }
  }, [serverJob, toast]);

  const controlProps: ControlProps = {
    tool,
    files,
    setFiles,
    options,
    setOption,
    runConfig,
    setRunConfig,
    result,
    detail,
    onAddFiles: addFiles,
    onRemoveFile: removeFile,
    onSample: () => void loadSample(false),
    sampleLoading,
    busy: phase === "processing",
  };

  const mascotMood =
    phase === "processing" ? "processing" : phase === "done" ? "done" : phase === "error" ? "oops" : "idle";

  return (
    <div className="workspace-wrap" data-workspace style={accentStyle(tool)}>
      <div className="shell">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <a href="/">Home</a>
          <span aria-hidden="true">›</span>
          <OpenToolsLink>All tools</OpenToolsLink>
          <span aria-hidden="true">›</span>
          <span>{tool.name}</span>
        </nav>

        <section className="tool-hero">
          <div className="tool-hero__grid">
            <div className="tool-hero__copy">
              <div className="tool-hero__heading">
                <ToolLogo
                  toolId={tool.id}
                  category={tool.category}
                  accent={tool.accent}
                  size={58}
                  badge={tool.pro ? "PRO" : undefined}
                />
                <div className="tool-hero__heading-text">
                  <span className="eyebrow eyebrow--lime">{categoryName(tool.category)}</span>
                  <h1 className="tool-hero__title">{tool.name}</h1>
                </div>
              </div>
              {TOOL_PREVIEW_META[tool.id] ? (
                <p className="tool-hero__eyebrow">{TOOL_PREVIEW_META[tool.id].eyebrow}</p>
              ) : null}
              <p className="tool-hero__desc">{tool.description}</p>
              <div className="tool-hero__meta">
                <span className="badge badge--accent">Private workspace</span>
                {TOOL_PREVIEW_META[tool.id]?.badge ? <span className="badge badge--accent">{TOOL_PREVIEW_META[tool.id].badge}</span> : null}
                <span className="badge">{tool.accept.join(" · ")}</span>
                <span className="badge">→ {tool.output.replace(".", "").toUpperCase()}</span>
                {tool.multiple ? <span className="badge">Multi-file</span> : null}
                {tool.pro ? <span className="badge badge--accent">PRO</span> : null}
                <span className="badge">{tierLabel(requiredTier)}</span>
              </div>
            </div>
            <div className="tool-hero__art" aria-hidden="true">
              <div className="tool-hero__media tool-hero__media--preview">
                <div style={{display:"flex",justifyContent:"flex-end",marginBottom:10}}><FocusModeToggle /></div>
          <ToolVisualPreview tool={tool} />
              </div>
              <div className="tool-hero__mascot">
                <Mascot id={tool.mascot} size={82} mood={mascotMood} showName />
              </div>
            </div>
          </div>
        </section>

        {tool.studio ? (
          <>
            {tool.id === "developer-api" ? (
              <DeveloperApiStudio
                tierLocked={studio.plan.enforced && rankRequired > rankMine}
                requiredTier={requiredTier}
              />
            ) : (
              <StudioWorkspace
                tool={tool}
                files={files}
                options={options}
                setOption={setOption}
                phase={phase}
                progress={progress}
                telemetry={telemetry}
                error={error}
                result={result}
                serverJob={serverJob}
                purging={purging}
                tierLocked={tierLocked}
                requiredTier={requiredTier}
                sampleLoading={sampleLoading}
                runLabelText={runLabel(tool)}
                onAddFiles={addFiles}
                onRemoveFile={removeFile}
                onSample={() => void loadSample(false)}
                onRun={() => void run()}
                onReset={resetWorkspace}
                onPurge={purgeServerFiles}
              />
            )}
            <section className="inspector studio-related" aria-label="Related tools">
              <div className="inspector__head">
                <span className="inspector__title">
                  <Sparkles size={15} aria-hidden="true" /> Pairs nicely with
                </span>
              </div>
              <div className="related-list">
                {related.map((next) => (
                  <a key={next.id} className="related-item" href={`/${next.id}`}>
                    <ToolLogo toolId={next.id} category={next.category} accent={next.accent} size={34} />
                    <span>{next.name}</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </a>
                ))}
              </div>
            </section>
          </>
        ) : (
        <div className="workspace">
          <div className="workspace__main">
            <div className="workspace__content" ref={workspaceRef}>
            <div className="run-dock" data-phase={phase} role="region" aria-label="Run this tool">
              <div className="run-dock__info">
                <span className="run-dock__icon" aria-hidden="true">
                  {phase === "processing" ? (
                    <LoaderCircle size={18} className="spin" />
                  ) : phase === "done" ? (
                    <Check size={18} />
                  ) : (
                    <Sparkles size={18} />
                  )}
                </span>
                <div className="run-dock__copy">
                  <strong>
                    {phase === "processing"
                      ? `${tool.name} in progress…`
                      : phase === "done"
                        ? "Result ready"
                        : files.length
                          ? `${files.length} file${files.length === 1 ? "" : "s"} staged · ${formatBytes(totalSize)}`
                          : "Add a file to begin"}
                  </strong>
                  <span>
                    {phase === "processing"
                      ? progress.label || "Preparing your conversion"
                      : phase === "done"
                        ? "Download, share or chain another tool below."
                        : files.length
                          ? tool.serverOnly
                            ? "Encrypted cloud processing - processed files can be purged from History."
                            : "Private processing - your file stays on your device."
                          : tool.serverOnly
                            ? "Add a file to unlock the secure cloud pipeline."
                            : `Drop a file below, pick your options, then run ${runLabel(tool)}.`}
                  </span>
                </div>
              </div>
              <div className="run-dock__actions">
                {phase === "processing" ? (
                  <button type="button" className="btn btn--primary btn--large run-dock__cta is-busy" disabled>
                    <LoaderCircle size={17} className="spin" aria-hidden="true" />
                    Converting · {Math.round(progress.percent)}%
                  </button>
                ) : phase === "done" ? (
                  <button type="button" className="btn btn--large run-dock__cta" onClick={resetWorkspace}>
                    <RotateCcw size={16} aria-hidden="true" />
                    Start over
                  </button>
                ) : tierLocked ? (
                  <a className="btn btn--primary btn--large run-dock__cta" href="/billing">
                    <Lock size={16} aria-hidden="true" />
                    Upgrade to {tierLabel(requiredTier)}
                  </a>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn--small run-dock__sample"
                      onClick={() => void loadSample(false)}
                      disabled={sampleLoading}
                    >
                      <Sparkles size={14} aria-hidden="true" />
                      {sampleLoading ? "Loading sample..." : "Try sample"}
                    </button>
                    <span className="run-dock__shortcut" aria-hidden="true" title="Keyboard shortcut">
                      <kbd>Ctrl</kbd>
                      <kbd>Enter</kbd>
                    </span>
                    <button
                      type="button"
                      className="btn btn--primary btn--large run-dock__cta"
                      onClick={() => void run()}
                      disabled={!files.length}
                      title={`${runLabel(tool)} (Ctrl/⌘ + Enter)`}
                    >
                      <Play size={16} aria-hidden="true" />
                      {runLabel(tool)}
                    </button>
                  </>
                )}
              </div>
              {phase === "processing" ? (
                <div className="run-dock__meter" aria-hidden="true">
                  <span style={{ width: `${Math.max(3, progress.percent)}%` }} />
                </div>
              ) : null}
            </div>

            {phase === "processing" ? (
              <ProcessingStage
                tool={tool}
                percent={progress.percent}
                label={progress.label}
                detail={progress.detail}
                telemetry={telemetry}
              />
            ) : null}

            {phase === "done" && result ? (
              <ResultCard
                tool={tool}
                result={result}
                inputFiles={files.map((item) => item.file)}
                detail={detail}
                serverJob={serverJob}
                purging={purging}
                onPurge={purgeServerFiles}
                onReset={resetWorkspace}
              />
            ) : null}

            {phase === "error" && error ? (
              <div className="notice notice--error" role="alert">
                <CircleAlert size={16} aria-hidden="true" />
                <div>
                  <strong>That run hit a snag.</strong> {error}{" "}
                  {/sign in|session|401|403/i.test(error) ? (
                    nativeApp ? (
                      <button type="button" className="text-link" onClick={openAuth}>Sign in</button>
                    ) : (
                      <a href="/login">Sign in</a>
                    )
                  ) : null}
                </div>
              </div>
            ) : null}

            {phase !== "processing" ? (
            <div className="workspace-controls">
              <section className="panel">
                <div className="panel__head">
                  <span className="panel__title">
                    <ShieldCheck size={16} aria-hidden="true" /> Files
                  </span>
                  <div className="stage-strip">
                    <span className="stage-pill" data-active={!files.length}>1 · Add</span>
                    <span aria-hidden="true">→</span>
                    <span className="stage-pill" data-active={files.length > 0 && phase !== "done"}>2 · Tune</span>
                    <span aria-hidden="true">→</span>
                    <span className="stage-pill" data-active={phase === "done"}>3 · Result</span>
                  </div>
                </div>
                <div className="panel__body">
                  {tierLocked ? (
                    <div className="notice notice--info">
                      <Lock size={16} aria-hidden="true" />
                      <div>
                        <strong>{tierLabel(requiredTier)} feature.</strong> {tool.name} is locked on your current plan. You can preview it, but running it requires an upgrade.
                        <div style={{ marginTop: 10 }}><a className="btn btn--primary btn--small" href="/billing">View plans</a></div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <Dropzone
                        accept={tool.accept}
                        multiple={tool.multiple}
                        onFiles={addFiles}
                        onSample={() => void loadSample(false)}
                        sampleLoading={sampleLoading}
                      />

                      {files.length && tool.special !== "merge" ? (
                        <div className="staged-fan">
                          {files.map((item) => (
                            <div key={item.id} className="staged-card">
                              <div className="staged-card__frame">
                                {item.thumb ? (
                                  <img src={item.thumb} alt="" decoding="async" />
                                ) : (
                                  <span className="staged-card__placeholder">
                                    {item.file.name.split(".").pop()?.toUpperCase() ?? "FILE"}
                                  </span>
                                )}
                              </div>
                              <span className="staged-card__name" title={item.file.name}>{item.file.name}</span>
                              <span className="staged-card__meta">
                                {formatBytes(item.file.size)}
                                {item.pages ? ` · ${item.pages} pages` : ""}
                              </span>
                              <button type="button" className="btn btn--small btn--ghost" onClick={() => removeFile(item.id)}>
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {tool.special === "merge" ? <MergeDeck {...controlProps} /> : null}
                      {tool.special === "compress" ? <CompressLab {...controlProps} /> : null}
                      {tool.special === "split" && files.length ? <SplitStudio {...controlProps} /> : null}
                      {tool.special === "ai" ? <AiStudio {...controlProps} /> : null}
                      {tool.special === "ocr" ? <OcrStudio {...controlProps} /> : null}
                      {tool.special === "convert" ? <ConvertStudio {...controlProps} /> : null}
                      {tool.special === "protect" ? <ProtectStudio {...controlProps} /> : null}
                      {tool.special === "form" && files.length ? <FormStudio {...controlProps} /> : null}
                    </>
                  )}


                  {tool.serverOnly ? (
                    <div className="notice notice--info">
                      <Lock size={16} aria-hidden="true" />
                      <div>
                        {account ? (
                          <>
                            <strong>Secure cloud processing.</strong>{" Your file is processed securely in File to PDF cloud. Your file data stays private."}
                          </>
                        ) : (
                          <>
                            <strong>Encrypted processing.</strong>{" Sign in is requested only when you add a file; after that, your file is processed securely in File to PDF cloud."}
                          </>
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>
              </section>

              {tool.options.length ? (
                <section className="panel" style={{ marginTop: 18 }}>
                  <div className="panel__head">
                    <span className="panel__title">Options</span>
                    <span className="panel__sub">Tweak before you run</span>
                  </div>
                  <div className="panel__body">
                    <OptionControls tool={tool} options={options} setOption={setOption} />
                  </div>
                </section>
              ) : null}

            </div>
            ) : null}
            </div>
          </div>

          <aside className="tool-side">
            <PrivacyInspector
              tool={tool}
              files={files}
              serverJob={serverJob}
              purging={purging}
              onPurge={purgeServerFiles}
            />
            <WorkspaceGuide tool={tool} phase={phase} hasFiles={files.length > 0} />
            <AdSlot placement="tool-rail" format="rectangle" />
            <section className="inspector" aria-label="Related tools">
              <div className="inspector__head">
                <span className="inspector__title">
                  <Sparkles size={15} aria-hidden="true" /> Pairs nicely with
                </span>
              </div>
              <div className="related-list">
                {related.map((next) => (
                  <a key={next.id} className="related-item" href={`/${next.id}`}>
                    <ToolLogo toolId={next.id} category={next.category} accent={next.accent} size={34} />
                    <span>{next.name}</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </a>
                ))}
              </div>
            </section>
          </aside>
        </div>
        )}
      </div>
      <UpgradeModal
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        plan={studio.plan}
        reason={upgradeReason}
      />
    </div>
  );
}
