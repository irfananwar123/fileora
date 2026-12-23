"use client";

import { useMemo, useState } from "react";
import {
  FileArchive,
  Images,
  Layers,
  Ruler,
  Scissors,
  SquareStack,
  type LucideIcon,
} from "lucide-react";
import PageOrganizerGrid from "../PageOrganizerGrid";
import type { ControlProps, SplitMode } from "../types";
import { groupsEvery, groupsFromCuts, parseSplitGroups } from "@/lib/pdf/split";

const MODES: { id: SplitMode; label: string; icon: LucideIcon }[] = [
  { id: "ranges", label: "Extract ranges", icon: Scissors },
  { id: "every", label: "Every N pages", icon: SquareStack },
  { id: "size", label: "By file size", icon: Ruler },
  { id: "images", label: "Extract images", icon: Images },
];

export default function SplitStudio({ files, runConfig, setRunConfig }: ControlProps) {
  const file = files[0]?.file;
  const total = files[0]?.pages ?? 0;
  const mode = runConfig.splitMode ?? "ranges";
  const cuts = runConfig.cuts ?? [];
  const [selected, setSelected] = useState<number[]>([]);

  const groupCount = useMemo(() => {
    if (!total) return null;
    try {
      if (mode === "ranges") {
        if (cuts.length) return groupsFromCuts(cuts, total).length;
        const spec = runConfig.splitSpec?.trim();
        if (spec) return parseSplitGroups(spec, total).length;
        return total;
      }
      if (mode === "every") return groupsEvery(total, Math.max(1, runConfig.splitEvery ?? 2)).length;
    } catch {
      return -1;
    }
    return null;
  }, [mode, cuts, runConfig.splitSpec, runConfig.splitEvery, total]);

  return (
    <div className="split-layout">
      <div className="segmented" role="group" aria-label="Split mode">
        {MODES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="segmented__btn"
            data-active={mode === entry.id}
            onClick={() => setRunConfig({ splitMode: entry.id })}
          >
            <entry.icon size={14} aria-hidden="true" />
            {entry.label}
          </button>
        ))}
      </div>

      {mode === "ranges" ? (
        <div className="options-grid">
          <div className="option-field">
            <label className="option-field__label" htmlFor="split-spec">
              <span className="option-icon" aria-hidden="true">
                <Scissors size={14} />
              </span>
              Ranges (one PDF per comma group)
            </label>
            <input
              id="split-spec"
              className="input"
              placeholder="e.g. 1-2, 3-5, 6"
              value={runConfig.splitSpec ?? ""}
              onChange={(event) => setRunConfig({ splitSpec: event.target.value, cuts: [] })}
            />
            <span className="field-hint">Leave empty to split every page into its own PDF.</span>
          </div>
          <div className="option-field">
            <span className="option-field__label">
              <span className="option-icon" aria-hidden="true">
                <Layers size={14} />
              </span>
              Planned output
            </span>
            <div className="summary-bar">
              <span className="summary-bar__item">
                <strong>{groupCount === null ? "…" : groupCount < 0 ? "Check ranges" : groupCount}</strong>{" "}
                PDF file{groupCount === 1 ? "" : "s"}
              </span>
              {selected.length ? (
                <button
                  type="button"
                  className="chip"
                  onClick={() => setRunConfig({ splitSpec: selected.join(","), cuts: [] })}
                >
                  Extract {selected.length} selected
                </button>
              ) : null}
              {selected.length ? (
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    const boundaries = selected
                      .map((page) => page - 1)
                      .filter((page) => page >= 1 && (!total || page < total));
                    setRunConfig({ cuts: Array.from(new Set(boundaries)), splitSpec: "" });
                  }}
                >
                  Cut around selection
                </button>
              ) : null}
              {cuts.length ? (
                <button type="button" className="chip" onClick={() => setRunConfig({ cuts: [] })}>
                  Clear {cuts.length} cut{cuts.length === 1 ? "" : "s"}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {mode === "every" ? (
        <div className="options-grid">
          <div className="option-field">
            <label className="option-field__label" htmlFor="split-every">
              <span className="option-icon" aria-hidden="true">
                <SquareStack size={14} />
              </span>
              Pages per PDF
            </label>
            <div className="range-row">
              <input
                id="split-every"
                type="number"
                min={1}
                max={500}
                className="input"
                value={runConfig.splitEvery ?? 2}
                onChange={(event) =>
                  setRunConfig({ splitEvery: Math.max(1, Number(event.target.value) || 1) })
                }
              />
              <span className="badge num">{groupCount === null ? "…" : groupCount} parts</span>
            </div>
          </div>
        </div>
      ) : null}

      {mode === "size" ? (
        <div className="options-grid">
          <div className="option-field">
            <label className="option-field__label" htmlFor="split-size">
              <span className="option-icon" aria-hidden="true">
                <Ruler size={14} />
              </span>
              Target size per PDF (MB)
            </label>
            <div className="range-row">
              <input
                id="split-size"
                type="number"
                min={0.1}
                step={0.1}
                className="input"
                value={runConfig.splitSize ?? 2}
                onChange={(event) => setRunConfig({ splitSize: Math.max(0.1, Number(event.target.value) || 0.1) })}
              />
              <span className="badge">≈ {runConfig.splitSize ?? 2} MB</span>
            </div>
            <span className="field-hint">Page weights are estimated by rendering each page, then packed into parts.</span>
          </div>
        </div>
      ) : null}

      {mode === "images" ? (
        <div className="notice notice--info">
          <FileArchive size={16} aria-hidden="true" />
          <div>
            Embedded images are extracted from every page into a ZIP. Pages without embedded rasters are rendered
            as PNG instead.
          </div>
        </div>
      ) : null}

      {file && mode !== "images" ? (
        <PageOrganizerGrid
          file={file}
          cuts={mode === "ranges" ? cuts : []}
          onToggleCut={
            mode === "ranges"
              ? (page) =>
                  setRunConfig({
                    cuts: cuts.includes(page) ? cuts.filter((entry) => entry !== page) : [...cuts, page],
                    splitSpec: "",
                  })
              : undefined
          }
          selected={selected}
          onSelectedChange={setSelected}
        />
      ) : null}

      {!file ? <p className="field-hint">Add a PDF above to load the visual page slicer.</p> : null}
    </div>
  );
}
