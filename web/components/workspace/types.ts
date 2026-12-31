import type { Dispatch, SetStateAction } from "react";
import type { ProtectSignOptions } from "@/lib/pdf/protect";
import type { OcrPage } from "@/lib/pdf/ocr";
import type { CompressPreset } from "@/lib/pdf/engine";
import type { PageText, ResultFile } from "@/lib/types";
import type { Tool } from "@/lib/tools";

export type StagedFile = {
  id: string;
  file: File;
  thumb?: string;
  pages?: number;
};

export type Phase = "idle" | "processing" | "done" | "error";

export type ServerJobState = {
  id: string;
  expiresAt?: string | null;
  retentionHours?: number | null;
  serverTime?: string | null;
  purged: boolean;
};

export type TelemetryEntry = {
  id: string;
  label: string;
  detail?: string;
  percent: number;
  at: number;
};

export type SplitMode = "ranges" | "every" | "size" | "images";

export type ProtectConfig = ProtectSignOptions & {
  password?: string;
  signatureMode?: "draw" | "type";
};

export type RunConfig = {
  mergeRanges?: string[];
  compressPreset?: CompressPreset;
  compressDpi?: number;
  compressQuality?: number;
  splitMode?: SplitMode;
  splitSpec?: string;
  splitEvery?: number;
  splitSize?: number;
  cuts?: number[];
  convertTarget?: string;
  aiSentences?: number;
  formValues?: Record<string, string | boolean | string[]>;
  formFlatten?: boolean;
  protect?: ProtectConfig;
};

export type WorkspaceDetail = {
  ocrPages?: OcrPage[];
  ocrConfidence?: number;
  splitGroups?: number[][];
  aiPages?: PageText[];
  aiCitations?: { page: number; snippet: string }[];
};

export type ControlProps = {
  tool: Tool;
  files: StagedFile[];
  setFiles: Dispatch<SetStateAction<StagedFile[]>>;
  options: Record<string, string>;
  setOption: (key: string, value: string) => void;
  runConfig: RunConfig;
  setRunConfig: (patch: Partial<RunConfig>) => void;
  result: ResultFile | null;
  detail: WorkspaceDetail;
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (id: string) => void;
  onSample?: () => void;
  sampleLoading?: boolean;
  busy: boolean;
};
