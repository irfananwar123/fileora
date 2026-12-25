"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, EllipsisVertical, Search, X } from "lucide-react";
import { ALL_TOOLS, categoryName } from "@/lib/tools";

export default function AllToolsMenu() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const filtered = ALL_TOOLS.filter((t) => {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return `${t.name} ${t.description} ${categoryName(t.category)}`.toLowerCase().includes(s);
  });

  return (
    <div className="all-tools-menu" ref={ref}>
      <button
        type="button"
        className="btn btn--small btn--ghost all-tools-menu__trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Open all tools list"
        onClick={() => setOpen((v) => !v)}
      >
        <EllipsisVertical size={16} aria-hidden="true" />
        <span>All tools</span>
      </button>

      {open ? (
        <div className="all-tools-menu__panel" role="dialog" aria-label="All tools">
          <div className="all-tools-menu__head">
            <div>
              <strong>All tools</strong>
              <span className="all-tools-menu__count">{filtered.length} tools</span>
            </div>
            <button type="button" className="icon-btn" aria-label="Close" onClick={() => setOpen(false)}>
              <X size={16} />
            </button>
          </div>
          <label className="all-tools-menu__search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search tools..."
              aria-label="Search all tools"
            />
          </label>
          <div className="all-tools-menu__list">
            {filtered.map((tool) => (
              <a
                key={tool.id}
                className="all-tools-menu__item"
                href={`/${tool.id}`}
                onClick={() => setOpen(false)}
              >
                <span className="all-tools-menu__thumb">
                  <img
                    src={`/images/tools/${tool.id}.svg`}
                    alt=""
                    loading="lazy"
                    width={44}
                    height={44}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = "none";
                    }}
                  />
                </span>
                <span className="all-tools-menu__meta">
                  <span className="all-tools-menu__name">{tool.name}</span>
                  <span className="all-tools-menu__desc">{categoryName(tool.category)}</span>
                </span>
                <ArrowRight size={14} aria-hidden="true" className="all-tools-menu__arrow" />
              </a>
            ))}
            {!filtered.length ? <div className="all-tools-menu__empty">No tools found.</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
