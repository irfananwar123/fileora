"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, Layers, Trash2 } from "lucide-react";
import type { ControlProps } from "../types";
import { formatBytes } from "@/lib/tools";
import { parsePageRanges } from "@/lib/pdf/engine";

export default function MergeDeck({ files, setFiles, runConfig, setRunConfig }: ControlProps) {
  const ranges = runConfig.mergeRanges ?? [];
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const setRange = (index: number, value: string) => {
    const next = [...ranges];
    while (next.length < files.length) next.push("");
    next[index] = value;
    setRunConfig({ mergeRanges: next });
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= files.length || from === to) return;
    const nextFiles = [...files];
    const [moved] = nextFiles.splice(from, 1);
    nextFiles.splice(to, 0, moved);
    setFiles(nextFiles);
    const nextRanges = [...ranges];
    while (nextRanges.length < files.length) nextRanges.push("");
    const [movedRange] = nextRanges.splice(from, 1);
    nextRanges.splice(to, 0, movedRange ?? "");
    setRunConfig({ mergeRanges: nextRanges });
  };

  const removeAt = (index: number) => {
    setFiles((prev) => prev.filter((_, position) => position !== index));
    const nextRanges = [...ranges];
    nextRanges.splice(index, 1);
    setRunConfig({ mergeRanges: nextRanges });
  };

  const totalPages = files.reduce((sum, item) => sum + (item.pages ?? 0), 0);
  const totalSize = files.reduce((sum, item) => sum + item.file.size, 0);
  let selectedPages = 0;
  let invalid = false;
  files.forEach((item, index) => {
    if (!item.pages) return;
    try {
      selectedPages += parsePageRanges(ranges[index], item.pages).length;
    } catch {
      invalid = true;
    }
  });

  if (!files.length) {
    return (
      <p className="field-hint">
        Add two or more PDFs above - each file becomes a draggable card in the merge deck.
      </p>
    );
  }

  return (
    <div className="merge-deck">
      <div className="summary-bar" aria-label="Merge summary">
        <span className="summary-bar__item">
          <Layers size={13} aria-hidden="true" /> <strong>{files.length}</strong> files
        </span>
        <span className="summary-bar__item">
          <strong>{totalPages || "…"}</strong> pages total
        </span>
        <span className="summary-bar__item">
          <strong>{formatBytes(totalSize)}</strong> combined
        </span>
        <span className="summary-bar__item">
          <strong>{selectedPages}</strong> pages in output
        </span>
        {invalid ? <span className="badge">Check a page range</span> : null}
      </div>

      {files.map((item, index) => (
        <article
          key={item.id}
          className="merge-card"
          draggable
          data-dragging={dragIndex === index ? "true" : "false"}
          data-over={overIndex === index && dragIndex !== index ? "true" : "false"}
          onDragStart={(event) => {
            setDragIndex(index);
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", String(index));
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setOverIndex(index);
          }}
          onDragLeave={() => setOverIndex((current) => (current === index ? null : current))}
          onDrop={(event) => {
            event.preventDefault();
            if (dragIndex !== null) move(dragIndex, index);
            setDragIndex(null);
            setOverIndex(null);
          }}
          onDragEnd={() => {
            setDragIndex(null);
            setOverIndex(null);
          }}
        >
          <span className="merge-card__handle" aria-hidden="true">
            <GripVertical size={15} />
          </span>
          <span className="merge-card__index num">{index + 1}</span>
          <span className="merge-card__thumb">
            {item.thumb ? (
              <img src={item.thumb} alt="" />
            ) : (
              <span className="badge">{item.file.name.split(".").pop()?.toUpperCase() ?? "PDF"}</span>
            )}
          </span>
          <span className="merge-card__body">
            <span className="merge-card__name" title={item.file.name}>
              {item.file.name}
            </span>
            <span className="merge-card__meta num">
              {formatBytes(item.file.size)}
              {item.pages ? ` · ${item.pages} pages` : ""}
            </span>
            <span className="merge-card__range">
              <label htmlFor={`merge-range-${item.id}`}>Pages</label>
              <input
                id={`merge-range-${item.id}`}
                className="input"
                placeholder="All pages · e.g. 1-3,5"
                value={ranges[index] ?? ""}
                onChange={(event) => setRange(index, event.target.value)}
              />
            </span>
          </span>
          <span className="merge-card__actions">
            <button
              type="button"
              className="icon-btn"
              aria-label={`Move ${item.file.name} up`}
              disabled={index === 0}
              onClick={() => move(index, index - 1)}
            >
              <ArrowUp size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Move ${item.file.name} down`}
              disabled={index === files.length - 1}
              onClick={() => move(index, index + 1)}
            >
              <ArrowDown size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              data-danger="true"
              aria-label={`Remove ${item.file.name}`}
              onClick={() => removeAt(index)}
            >
              <Trash2 size={14} />
            </button>
          </span>
        </article>
      ))}
    </div>
  );
}
