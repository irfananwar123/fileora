import { extensionOf, sampleName, samplePath, type Tool } from "@/lib/tools";
import { isNativeApp } from "@/lib/client/runtime";

const DB_NAME = "fileora-studio";
const DB_VERSION = 1;
const STORE = "kv";
const RECENT_KEY = "recent-files-v1";

export type RecentItem = {
  id: string;
  name: string;
  type: string;
  size: number;
  toolId: string;
  role: "input" | "output";
  createdAt: number;
  beforeBytes?: number;
  file: File;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local storage"));
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(key);
      request.onsuccess = () => resolve((request.result as T) ?? null);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return null;
  }
}

async function idbSet(key: string, value: unknown): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* Local history is an enhancement; private mode may block IndexedDB. */
  }
}

/* ------------------------------- Recent files ------------------------------ */

export async function listRecentFiles(): Promise<RecentItem[]> {
  const items = await idbGet<RecentItem[]>(RECENT_KEY);
  if (!Array.isArray(items)) return [];
  return items.filter((item) => item && item.file instanceof Blob).sort((a, b) => b.createdAt - a.createdAt);
}

export async function addRecentFile(input: { file: File; toolId: string; role: "input" | "output"; beforeBytes?: number }): Promise<RecentItem[]> {
  const current = await listRecentFiles();
  const item: RecentItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: input.file.name,
    type: input.file.type || "application/octet-stream",
    size: input.file.size,
    toolId: input.toolId,
    role: input.role,
    createdAt: Date.now(),
    beforeBytes: input.beforeBytes,
    file: input.file,
  };
  let next = [item, ...current.filter((entry) => !(entry.name === item.name && entry.size === item.size && entry.toolId === item.toolId))].slice(0, 14);
  while (next.length > 2 && next.reduce((sum, entry) => sum + entry.size, 0) > 45 * 1024 * 1024) {
    next = next.slice(0, -1);
  }
  await idbSet(RECENT_KEY, next);
  return next;
}

export async function clearRecentFiles(): Promise<void> {
  await idbSet(RECENT_KEY, []);
}

export async function deleteRecentFile(id: string): Promise<RecentItem[]> {
  const current = await listRecentFiles();
  const next = current.filter((item) => item.id !== id);
  await idbSet(RECENT_KEY, next);
  return next;
}

/* ------------------------------ Pending handoff ---------------------------- */

const PENDING_KEY = "pending-files-v1";
let memoryPending: File[] | null = null;

export function stashPendingFiles(files: File[]): void {
  memoryPending = files;
  void idbSet(PENDING_KEY, files);
}

export function clearPendingFiles(): void {
  memoryPending = null;
  void idbSet(PENDING_KEY, null);
}

export async function takePendingFiles(): Promise<File[]> {
  let files: File[] | null = null;
  if (memoryPending) {
    files = memoryPending;
    memoryPending = null;
  } else {
    const stored = await idbGet<File[]>(PENDING_KEY);
    files = Array.isArray(stored) ? stored.filter((file) => file instanceof Blob) : null;
  }
  await idbSet(PENDING_KEY, null);
  return files ? files.map((file) => (file instanceof File ? file : new File([file], "document.pdf", { type: "application/pdf" }))) : [];
}

/* --------------------------------- Helpers --------------------------------- */

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/**
 * Browser: normal anchor download. Android: write to the cache directory and
 * open the native share/save sheet (no storage permission required).
 */
export async function downloadBlob(blob: Blob, name: string): Promise<void> {
  if (isNativeApp()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import("@capacitor/filesystem"),
      import("@capacitor/share"),
    ]);
    const safeName = (name.replace(/[^\w.\- ]+/g, "_") || "file-to-pdf-output").slice(-120);
    const written = await Filesystem.writeFile({
      path: `downloads/${Date.now()}-${safeName}`,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
      recursive: true,
    });
    await Share.share({
      title: name,
      url: written.uri,
      dialogTitle: "Save, open or share your file",
    });
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function withExtension(name: string, extension: string): string {
  const base = name.replace(/\.[^.]+$/, "") || "file-to-pdf-output";
  return `${base}${extension.startsWith(".") ? extension : `.${extension}`}`;
}

export function mimeForExtension(extension: string): string {
  const map: Record<string, string> = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".bmp": "image/bmp",
    ".zip": "application/zip",
    ".txt": "text/plain",
    ".csv": "text/csv",
    ".html": "text/html",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  };
  return map[extension.toLowerCase()] ?? "application/octet-stream";
}

export const SAMPLE_MIME: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  bmp: "image/bmp",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export async function fetchSampleFile(tool: Tool): Promise<File> {
  const url = samplePath(tool);
  const response = await fetch(url, { cache: "force-cache" });
  if (!response.ok) throw new Error("Sample file could not be loaded.");
  const blob = await response.blob();
  const name = sampleName(tool);
  const extension = extensionOf(name).replace(".", "");
  return new File([blob], name, { type: blob.type || SAMPLE_MIME[extension] || "application/pdf" });
}

export function estimateRoute(files: File[]): { toolId: string; reason: string } {
  const first = files[0];
  if (!first) return { toolId: "merge-pdf", reason: "Add files to get started" };
  const pdfs = files.filter((file) => extensionOf(file.name) === ".pdf");
  if (pdfs.length > 1) return { toolId: "merge-pdf", reason: `${pdfs.length} PDFs detected — stitch them into one` };
  if (pdfs.length === 1) {
    const size = pdfs[0].size;
    if (size > 4 * 1024 * 1024) return { toolId: "compress-pdf", reason: "Large PDF detected — squish it down" };
    return { toolId: "ai-pdf", reason: "PDF detected — summarize or ask questions" };
  }
  if (files.length > 1) return { toolId: "image-to-pdf", reason: `${files.length} files detected — bundle into one PDF` };
  const ext = extensionOf(first.name);
  switch (ext) {
    case ".jpg":
    case ".jpeg":
      return { toolId: "jpg-to-png", reason: "JPEG detected — convert to lossless PNG" };
    case ".png":
      return { toolId: "png-to-jpg", reason: "PNG detected — create a compact JPEG" };
    case ".webp":
      return { toolId: "webp-to-png", reason: "WebP detected — convert to PNG" };
    case ".bmp":
      return { toolId: "image-to-webp", reason: "BMP detected — convert to WebP" };
    case ".txt":
    case ".md":
      return { toolId: "txt-to-pdf", reason: "Text detected — make a clean PDF" };
    case ".docx":
      return { toolId: "docx-to-pdf", reason: "Word document detected — convert to PDF" };
    case ".pptx":
      return { toolId: "pptx-to-pdf", reason: "Slides detected — convert to PDF" };
    case ".xlsx":
      return { toolId: "xlsx-to-csv", reason: "Spreadsheet detected — export as CSV" };
    case ".csv":
      return { toolId: "csv-to-xlsx", reason: "CSV detected — build a spreadsheet" };
    default:
      return { toolId: "convert-pdf", reason: "File detected — open the format transformer" };
  }
}
