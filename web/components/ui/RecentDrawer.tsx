"use client";

import { Download, ExternalLink, History, RotateCcw, Trash2, X } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import OpenToolsLink from "@/components/layout/OpenToolsLink";
import { downloadBlob, stashPendingFiles } from "@/lib/client/fileStore";
import { navigateTo } from "@/lib/client/runtime";
import { formatBytes, getTool } from "@/lib/tools";
import ToolGlyph from "./ToolGlyph";

function timeAgo(timestamp: number): string {
  const seconds = Math.max(1, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export default function RecentDrawer() {
  const { drawerOpen, setDrawerOpen, recent, clearRecent, rememberFile } = useStudio();
  if (!drawerOpen) return null;

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Recent files"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setDrawerOpen(false);
      }}
    >
      <aside className="drawer">
        <div className="drawer__head">
          <div>
            <span className="eyebrow eyebrow--lime"><History size={13} /> Private history</span>
            <h3 style={{ marginTop: 10 }}>Recent files</h3>
          </div>
          <button type="button" className="icon-btn" aria-label="Close recent files" onClick={() => setDrawerOpen(false)}>
            <X size={18} />
          </button>
        </div>
        <p className="drawer__hint">
          Stored on this device only. Nothing leaves your device, and you can wipe the list at any time.
        </p>
        {recent.length ? (
          <>
            <div className="recent-list">
              {recent.map((item) => {
                const tool = getTool(item.toolId);
                return (
                  <article key={item.id} className="recent-item" style={{ ["--tool-accent-soft" as string]: tool?.accentSoft ?? "#dde7e4" }}>
                    <span className="recent-item__icon">
                      <ToolGlyph toolId={item.toolId} category={tool?.category} size={19} />
                    </span>
                    <div className="recent-item__meta">
                      <span className="recent-item__name" title={item.name}>{item.name}</span>
                      <span className="recent-item__sub">
                        {tool?.name ?? item.toolId} · {formatBytes(item.size)} · {item.role === "output" ? "Result" : "Source"} · {timeAgo(item.createdAt)}
                      </span>
                    </div>
                    <div className="recent-item__actions">
                      {item.role === "input" ? (
                        <button
                          type="button"
                          className="icon-btn"
                          title="Reuse in tool"
                          aria-label={`Reuse ${item.name} in ${tool?.name ?? item.toolId}`}
                          onClick={() => {
                            stashPendingFiles([item.file]);
                            setDrawerOpen(false);
                            window.setTimeout(() => {
                              navigateTo(`/${item.toolId}`);
                            }, 220);
                          }}
                        >
                          <RotateCcw size={15} />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="icon-btn"
                        title="Download"
                        aria-label={`Download ${item.name}`}
                        onClick={() => void downloadBlob(item.file, item.name)}
                      >
                        <Download size={15} />
                      </button>
                      <a
                        className="icon-btn"
                        title="Open tool"
                        aria-label={`Open ${tool?.name ?? item.toolId}`}
                        href={`/${item.toolId}`}
                        onClick={() => setDrawerOpen(false)}
                      >
                        <ExternalLink size={15} />
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: "auto", paddingTop: 12 }}>
              <span className="drawer__hint">{recent.length} item{recent.length === 1 ? "" : "s"} kept locally</span>
              <button type="button" className="btn btn--small btn--ghost" onClick={clearRecent}>
                <Trash2 size={14} /> Clear history
              </button>
            </div>
          </>
        ) : (
          <div className="inspector" style={{ marginTop: 6 }}>
            <div className="inspector__title"><History size={16} /> No files yet</div>
            <p className="drawer__hint">
              Run any tool once and it will appear here — inputs and results — so you can reuse or re-download them instantly.
            </p>
            <OpenToolsLink className="btn btn--small btn--primary" onBeforeOpen={() => setDrawerOpen(false)}>
              Browse 57 tools
            </OpenToolsLink>
          </div>
        )}
      </aside>
    </div>
  );
}
