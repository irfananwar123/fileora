"use client";

import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { FilePlus2, Sparkles, UploadCloud } from "lucide-react";

export type DropzoneProps = {
  accept?: string[];
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  onSample?: () => void;
  sampleLoading?: boolean;
  variant?: "default" | "hero" | "compact";
  title?: string;
  hint?: string;
  server?: boolean;
};

export function matchesAccept(file: File, accept: string[]): boolean {
  if (!accept.length) return true;
  const name = file.name.toLowerCase();
  return accept.some((ext) => name.endsWith(ext.toLowerCase()));
}

export default function Dropzone({
  accept = [],
  multiple = false,
  onFiles,
  onSample,
  sampleLoading = false,
  variant = "default",
  title,
  hint,
  server = false,
}: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const pickFiles = (list: FileList | null) => {
    const files = Array.from(list ?? []).filter((file) => matchesAccept(file, accept));
    if (!files.length) return;
    onFiles(multiple ? files : files.slice(0, 1));
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    pickFiles(event.dataTransfer.files);
  };

  const openPicker = () => inputRef.current?.click();

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (event.target === event.currentTarget) openPicker();
    }
  };

  const resolvedTitle =
    title ?? (accept.length && accept.every((ext) => ext === ".pdf") ? "Drop your PDF here" : "Drop files here");
  const resolvedHint =
    hint ??
    (accept.length
      ? `Accepts ${accept.join(", ")} · ${server ? "uploads to server, deleted after 24 hours" : "processed on your device, not uploaded"}`
      : "Any PDF, image, Word, PowerPoint, text or spreadsheet");

  return (
    <div
      className={`dropzone${variant === "hero" ? " dropzone--hero" : ""}${variant === "compact" ? " dropzone--compact" : ""}`}
      data-dragging={dragging ? "true" : "false"}
      data-dropzone="true"
      role="button"
      tabIndex={0}
      aria-label={`${resolvedTitle}. Choose a file or drop one here.`}
      onClick={openPicker}
      onKeyDown={onKeyDown}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        event.stopPropagation();
        setDragging(false);
      }}
      onDrop={onDrop}
    >
      <span className="dropzone__icon" aria-hidden="true">
        <UploadCloud size={variant === "compact" ? 22 : 28} strokeWidth={2.2} />
      </span>
      <span className="dropzone__copy" style={{ display: "grid", gap: 4 }}>
        <span className="dropzone__title">{resolvedTitle}</span>
        <span className="dropzone__hint">{resolvedHint}</span>
      </span>
      <span className="dropzone__actions">
        <button
          type="button"
          className="btn btn--small btn--primary"
          onClick={(event) => {
            event.stopPropagation();
            openPicker();
          }}
        >
          <FilePlus2 size={14} />
          Choose file{multiple ? "s" : ""}
        </button>
        {onSample ? (
          <button
            type="button"
            className="btn btn--small"
            onClick={(event) => {
              event.stopPropagation();
              onSample();
            }}
            disabled={sampleLoading}
          >
            <Sparkles size={14} />
            {sampleLoading ? "Loading sample…" : "Try with Sample PDF"}
          </button>
        ) : null}
      </span>
      <input
        ref={inputRef}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        accept={accept.join(",")}
        multiple={multiple}
        onChange={(event) => {
          pickFiles(event.target.files);
          event.target.value = "";
        }}
      />
    </div>
  );
}
