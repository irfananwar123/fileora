"use client";

import {
  Archive,
  ArrowLeftRight,
  Columns,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  Files,
  Hash,
  Image as ImageIcon,
  Info,
  Layers,
  Lock,
  LockOpen,
  MessageSquare,
  Minimize2,
  PenLine,
  Presentation,
  RotateCw,
  ScanLine,
  Scissors,
  ShieldCheck,
  Sparkles,
  Table,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  "merge-pdf": Layers,
  "split-pdf": Scissors,
  "extract-pdf-pages": Files,
  "rotate-pdf": RotateCw,
  "add-page-numbers": Hash,
  "compress-pdf": Minimize2,
  "summarize-pdf": Sparkles,
  "ai-pdf": MessageSquare,
  "ocr-pdf": ScanLine,
  "inspect-pdf": Info,
  "pdf-to-png": FileImage,
  "pdf-to-jpg": ImageIcon,
  "pdf-to-text": FileText,
  "pdf-to-docx": FileType,
  "convert-pdf": ArrowLeftRight,
  "image-to-pdf": FileImage,
  "docx-to-pdf": FileText,
  "pptx-to-pdf": Presentation,
  "txt-to-pdf": FileText,
  "protect-pdf": Lock,
  "unlock-pdf": LockOpen,
  "protect-sign": ShieldCheck,
  "jpg-to-png": ImageIcon,
  "png-to-jpg": ImageIcon,
  "webp-to-png": ImageIcon,
  "image-to-webp": ImageIcon,
  "resize-image": Columns,
  "docx-to-text": FileText,
  "pptx-to-text": Presentation,
  "txt-to-docx": FileType,
  "csv-to-xlsx": Table,
  "xlsx-to-csv": FileSpreadsheet,
  "pdf-to-docx-legacy": FileCode,
  "file-archive": Archive,
  "pen": PenLine,
};

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  organize: Layers,
  optimize: Minimize2,
  "convert-from-pdf": ArrowLeftRight,
  "convert-to-pdf": FileType,
  security: ShieldCheck,
  image: ImageIcon,
  office: FileSpreadsheet,
};

export default function ToolGlyph({
  toolId,
  category,
  size = 18,
  strokeWidth = 2.2,
}: {
  toolId: string;
  category?: string;
  size?: number;
  strokeWidth?: number;
}) {
  const Icon = ICONS[toolId] ?? (category ? CATEGORY_ICONS[category] : undefined) ?? FileText;
  return <Icon size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}
