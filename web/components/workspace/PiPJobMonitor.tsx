"use client";

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";

export default function PiPJobMonitor() {
  const { queue } = useStudio();
  const [closed, setClosed] = useState(false);
  const active = useMemo(() => queue.find((q) => q.status === "processing" || q.status === "queued") || queue[0], [queue]);
  if (!active || closed) return null;
  const pct = Math.max(0, Math.min(100, Math.round(active.progress || 0)));
  return (
    <div className="pip-monitor" role="status" aria-live="polite">
      <div className="pip-monitor__head">
        <span className="pip-monitor__dot" data-status={active.status} />
        <strong>{active.toolName}</strong>
        <button type="button" className="icon-btn" aria-label="Close monitor" onClick={() => setClosed(true)}>
          <X size={14} />
        </button>
      </div>
      <div className="pip-monitor__body">
        <div
          className="pip-monitor__ring"
          style={{ background: `conic-gradient(#7c3aed ${pct * 3.6}deg, rgba(0,0,0,0.08) 0deg)` }}
        >
          <div className="pip-monitor__ring-inner">{pct}%</div>
        </div>
        <div className="pip-monitor__meta">
          <div className="pip-monitor__name">{active.fileName}</div>
          <div className="pip-monitor__status">{active.status} {active.message ? `• ${active.message}` : ""}</div>
        </div>
      </div>
    </div>
  );
}
