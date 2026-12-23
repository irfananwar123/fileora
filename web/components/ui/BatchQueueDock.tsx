"use client";

import { useState } from "react";
import { Check, Download, LoaderCircle, ListTodo, Trash2, X, CircleAlert } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { formatBytes } from "@/lib/tools";

export default function BatchQueueDock() {
  const { queue, removeQueueItem, clearFinishedQueue, downloadResult, drawerOpen } = useStudio();
  const [open, setOpen] = useState(false);
  const activeCount = queue.filter((item) => item.status === "processing" || item.status === "queued").length;
  const doneCount = queue.filter((item) => item.status === "done").length;

  return (
    <div className="dock" data-live-queue data-queue-count={queue.length} style={drawerOpen ? { display: "none" } : undefined}>
      {open || queue.length > 0 ? null : null}
      {open ? (
        <div className="dock__panel" role="region" aria-label="Batch queue">
          <div className="dock__head">
            <h4>Batch queue</h4>
            <div style={{ display: "flex", gap: 6 }}>
              {doneCount > 0 ? (
                <button type="button" className="btn btn--small btn--ghost" onClick={clearFinishedQueue}>
                  Clear done
                </button>
              ) : null}
              <button type="button" className="icon-btn" aria-label="Close batch queue" onClick={() => setOpen(false)}>
                <X size={16} />
              </button>
            </div>
          </div>
          {queue.length === 0 ? (
            <p className="dock__item-meta">
              Nothing queued yet. Every run you start appears here with live progress and a download button.
            </p>
          ) : (
            <div className="dock__list">
              {queue.map((item) => (
                <article key={item.id} className="dock__item" data-status={item.status}>
                  <div className="dock__item-top">
                    <span className="dock__item-name" title={item.fileName}>
                      {item.status === "done" ? <Check size={13} style={{ display: "inline", marginRight: 4 }} /> : null}
                      {item.status === "error" ? <CircleAlert size={13} style={{ display: "inline", marginRight: 4 }} /> : null}
                      {item.status === "processing" ? <LoaderCircle size={13} className="spin" style={{ display: "inline", marginRight: 4 }} /> : null}
                      {item.fileName}
                    </span>
                    <span className="badge">{item.toolName}</span>
                  </div>
                  <div className="dock__bar" aria-hidden="true">
                    <div className="dock__bar-fill" style={{ width: `${Math.max(2, Math.min(100, item.progress))}%` }} />
                  </div>
                  <div className="dock__item-meta">
                    {item.status === "error" ? item.error || item.message : `${item.message} · ${formatBytes(item.size)}`}
                  </div>
                  <div className="dock__actions">
                    {item.status === "done" && item.result ? (
                      <button type="button" className="btn btn--small btn--primary" onClick={() => downloadResult(item.result!)}>
                        <Download size={13} /> Download
                      </button>
                    ) : null}
                    {item.status !== "processing" ? (
                      <button type="button" className="icon-btn" aria-label="Remove from queue" onClick={() => removeQueueItem(item.id)}>
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : null}
      <button
        type="button"
        className="dock__toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {activeCount > 0 ? <LoaderCircle size={16} className="spin" /> : <ListTodo size={16} />}
        {activeCount > 0 ? `${activeCount} running` : "Batch queue"}
        <span className="dock__count">{queue.length}</span>
      </button>
    </div>
  );
}
