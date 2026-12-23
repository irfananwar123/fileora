"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { getPdfPreview } from "@/lib/pdf/pdfjs";

export type PageOrganizerGridProps = {
  file: File;
  cuts?: number[];
  onToggleCut?: (page: number) => void;
  selected: number[];
  onSelectedChange: (pages: number[]) => void;
  maxPages?: number;
};

export default function PageOrganizerGrid({
  file,
  cuts = [],
  onToggleCut,
  selected,
  onSelectedChange,
  maxPages = 40,
}: PageOrganizerGridProps) {
  const [previews, setPreviews] = useState<string[]>([]);
  const [pages, setPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rotations, setRotations] = useState<Record<number, number>>({});
  const [zoomed, setZoomed] = useState<number | null>(null);
  const lastClicked = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPreviews([]);
    setPages(0);
    setRotations({});
    setZoomed(null);
    void getPdfPreview(file, maxPages, 180)
      .then((preview) => {
        if (cancelled) return;
        setPreviews(preview.pagePreviews);
        setPages(preview.pages);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "This PDF could not be previewed.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file, maxPages]);

  const toggle = (page: number, shift: boolean) => {
    if (shift && lastClicked.current !== null) {
      const start = Math.min(lastClicked.current, page);
      const end = Math.max(lastClicked.current, page);
      const range = Array.from({ length: end - start + 1 }, (_, index) => start + index);
      onSelectedChange(Array.from(new Set([...selected, ...range])).sort((a, b) => a - b));
    } else {
      onSelectedChange(
        selected.includes(page)
          ? selected.filter((entry) => entry !== page)
          : [...selected, page].sort((a, b) => a - b),
      );
    }
    lastClicked.current = page;
  };

  return (
    <div className="split-layout">
      <div className="page-grid-toolbar">
        <div className="page-grid-toolbar__group">
          <span className="badge num">{pages || "…"} pages</span>
          {selected.length ? <span className="badge badge--green num">{selected.length} selected</span> : null}
          {cuts.length ? (
            <span className="badge badge--accent num">
              ✂ {cuts.length} cut{cuts.length === 1 ? "" : "s"}
            </span>
          ) : null}
        </div>
        <div className="page-grid-toolbar__group">
          <button
            type="button"
            className="chip"
            onClick={() => onSelectedChange(Array.from({ length: pages }, (_, index) => index + 1))}
          >
            Select all
          </button>
          <button type="button" className="chip" onClick={() => onSelectedChange([])}>
            Clear
          </button>
          {zoomed !== null ? (
            <button type="button" className="chip chip--active" onClick={() => setZoomed(null)}>
              <ZoomOut size={13} aria-hidden="true" /> Reset zoom
            </button>
          ) : null}
        </div>
      </div>

      <div className="page-grid">
        {loading ? (
          <div className="page-loader">
            <LoaderCircle size={16} className="spin" aria-hidden="true" /> Rendering page thumbnails…
          </div>
        ) : null}
        {error ? <div className="page-loader">{error}</div> : null}
        {!loading && !error && !pages ? <div className="page-loader">No pages found in this document.</div> : null}

        {previews.map((src, index) => {
          const page = index + 1;
          const rotation = rotations[page] ?? 0;
          const isSelected = selected.includes(page);
          return (
            <div className="page-thumb-wrap" key={page}>
              <div
                className="page-thumb"
                data-selected={isSelected ? "true" : "false"}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`Select page ${page}`}
                onClick={(event) => toggle(page, event.shiftKey)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    toggle(page, event.shiftKey);
                  }
                }}
              >
                <span className="page-thumb__frame">
                  <img
                    src={src}
                    alt={`Page ${page}`}
                    draggable={false}
                    loading="lazy"
                    style={{ transform: `rotate(${rotation}deg) scale(${zoomed === page ? 1.7 : 1})` }}
                  />
                </span>
                <span className="page-thumb__num num">Page {page}</span>
                <span className="page-thumb__tools" onClick={(event) => event.stopPropagation()}>
                  <button
                    type="button"
                    aria-label={`Rotate page ${page} by 90 degrees`}
                    onClick={() => setRotations((prev) => ({ ...prev, [page]: ((prev[page] ?? 0) + 90) % 360 }))}
                  >
                    <RotateCw size={12} />
                  </button>
                  <button
                    type="button"
                    aria-label={`${zoomed === page ? "Reset" : "Zoom"} page ${page}`}
                    aria-pressed={zoomed === page}
                    onClick={() => setZoomed((current) => (current === page ? null : page))}
                  >
                    <ZoomIn size={12} />
                  </button>
                </span>
              </div>
              {onToggleCut && index < previews.length - 1 ? (
                <button
                  type="button"
                  className="cut-divider"
                  data-cut={cuts.includes(page) ? "true" : "false"}
                  aria-label={`Toggle cut after page ${page}`}
                  aria-pressed={cuts.includes(page)}
                  onClick={() => onToggleCut(page)}
                >
                  <span />
                </button>
              ) : null}
            </div>
          );
        })}

        {!loading && pages > previews.length ? (
          <div className="page-loader">
            Showing the first {previews.length} of {pages} pages - all pages are still processed.
          </div>
        ) : null}
      </div>
    </div>
  );
}
