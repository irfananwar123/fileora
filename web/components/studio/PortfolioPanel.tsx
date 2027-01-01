"use client";

import { useMemo, useRef } from "react";
import { Archive, FilePlus, FileWarning, FolderOpen } from "lucide-react";
import type { StagedFile } from "@/components/workspace/types";

type PortfolioPanelProps = {
  files: StagedFile[];
  options: Record<string, string>;
  setOption: (key: string, value: string) => void;
  onAddFiles: (files: File[]) => void;
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileKind(file: File): string {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return "PDF";
  if (name.endsWith(".docx")) return "DOCX";
  if (name.endsWith(".xlsx") || name.endsWith(".csv")) return "Spreadsheet";
  if (
    name.endsWith(".png") ||
    name.endsWith(".jpg") ||
    name.endsWith(".jpeg") ||
    name.endsWith(".webp")
  )
    return "Image";
  if (name.endsWith(".dxf")) return "DXF";
  return "Attachment";
}

export default function PortfolioPanel({
  files,
  options,
  setOption,
  onAddFiles,
}: PortfolioPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const sorted = useMemo(
    () => [...files].sort((a, b) => a.file.name.localeCompare(b.file.name)),
    [files],
  );

  return (
    <div className="portfolio-panel">
      <div className="portfolio-panel__head">
        <div>
          <p className="portfolio-panel__kicker">Encrypted multi-file binder</p>
          <h4 className="portfolio-panel__title">
            PDF portfolio cover &amp; contents
          </h4>
        </div>
        <Archive size={20} aria-hidden="true" />
      </div>

      <div className="portfolio-cover">
        <div className="portfolio-cover__mark">
          <FolderOpen size={22} aria-hidden="true" />
        </div>
        <div>
          <p className="portfolio-cover__label">Cover sheet</p>
          <h5>{options.cover_title || "Untitled portfolio"}</h5>
          <p>
            {options.cover_note ||
              "Add a short description for the reader of this master document."}
          </p>
        </div>
        <span className="portfolio-cover__count">
          {files.length} file{files.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="portfolio-fields">
        <label className="form-field-row__field">
          <span>Cover title</span>
          <input
            value={options.cover_title || ""}
            onChange={(event) => setOption("cover_title", event.target.value)}
            placeholder="Annual report 2026"
          />
        </label>
        <label className="form-field-row__field">
          <span>Cover note</span>
          <input
            value={options.cover_note || ""}
            onChange={(event) => setOption("cover_note", event.target.value)}
            placeholder="Prepared for the board / client"
          />
        </label>
      </div>

      <div className="portfolio-contents">
        <div className="portfolio-contents__head">
          <strong>Contents</strong>
          <span className="num">
            {sorted.length} item{sorted.length === 1 ? "" : "s"}
          </span>
        </div>
        {sorted.length ? (
          <ul>
            {sorted.map((entry) => (
              <li key={entry.id}>
                <span className="portfolio-contents__type">
                  {fileKind(entry.file)}
                </span>
                <span
                  className="portfolio-contents__name"
                  title={entry.file.name}
                >
                  {entry.file.name}
                </span>
                <span className="num portfolio-contents__size">
                  {formatSize(entry.file.size)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="portfolio-contents__empty">
            <FilePlus size={20} aria-hidden="true" />
            <p>
              No attachments yet. Add PDFs, Office files, images or DXF
              drawings.
            </p>
          </div>
        )}
        <button
          type="button"
          className="btn btn--small"
          onClick={() => inputRef.current?.click()}
        >
          <FilePlus size={14} /> Add files
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.webp,.dxf"
          onChange={(event) => {
            const picked = Array.from(event.target.files || []);
            if (picked.length) onAddFiles(picked);
            event.target.value = "";
          }}
        />
      </div>

      <div className="portfolio-panel__note">
        {files.length ? (
          <Archive size={16} aria-hidden="true" />
        ) : (
          <FileWarning size={16} aria-hidden="true" />
        )}
        <p>
          The worker packs every file into one master PDF using the
          EmbeddedFiles name tree, adds a cover sheet, and encrypts with AES-256
          when a password is set.
        </p>
      </div>
    </div>
  );
}
