"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { LoaderCircle } from "lucide-react";
import PdfProcessScene from "@/components/three/PdfProcessScene";
import { Mascot } from "@/components/mascots/Mascot";
import AdSlot from "@/components/ads/AdSlot";
import type { Tool } from "@/lib/tools";
import type { TelemetryEntry } from "./types";
import "./ProcessingStage.css";

export default function ProcessingStage({
  tool,
  percent,
  label,
  detail,
  telemetry,
}: {
  tool: Tool;
  percent: number;
  label: string;
  detail: string;
  telemetry: TelemetryEntry[];
}) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Date.now() - started), 100);
    return () => window.clearInterval(timer);
  }, []);

  const done = percent >= 100;

  return (
    <section className="processing" data-mood={done ? "done" : "processing"} aria-live="polite" aria-label="Processing file">
      <div className="processing__grid">
        <div className="processing__stage">
          <PdfProcessScene
            accent={tool.accent}
            progress={percent}
            mood={done ? "done" : "processing"}
            fromLabel={tool.accept[0] || "INPUT"}
            toLabel={tool.output || "OUTPUT"}
          />
          <div className="processing__mascot">
            <Mascot id={tool.mascot} size={72} mood={done ? "done" : "processing"} />
          </div>
        </div>
        <div className="processing__meta">
          <span className="eyebrow eyebrow--lime" style={{ justifySelf: "start" }}>
            <LoaderCircle size={13} className="spin" aria-hidden="true" /> Processing your file
          </span>
          <h2 className="processing__title">{tool.name} in progress…</h2>
          <div className="processing__label">{label || "Warming up the engine"}</div>
          <div className="processing__detail">{detail || (tool.serverOnly ? "Uploads to server — deleted after 24 hours." : "Runs on your device — not uploaded.")}</div>
          <div className="processing__progress-row">
            <div className="progress-ring" style={{ "--p": percent } as CSSProperties} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Processing progress">
              <span className="progress-ring__inner num">{Math.round(percent)}%</span>
            </div>
            <div className="telemetry" aria-label="Live processing telemetry">
              <div className="telemetry__head">
                <span>Telemetry</span>
                <span className="num">{(elapsed / 1000).toFixed(1)}s</span>
              </div>
              {telemetry.map((entry, index) => (
                <div
                  key={entry.id}
                  className="telemetry__step"
                  data-status={index === telemetry.length - 1 ? "active" : "done"}
                >
                  <span className="telemetry__time num">{entry.percent}%</span>
                  <span style={{ flex: 1 }}>
                    {entry.label}
                    {entry.detail ? <span style={{ opacity: 0.6 }}> · {entry.detail}</span> : null}
                  </span>
                </div>
              ))}
              {!telemetry.length ? (
                <div className="telemetry__step" data-status="active">
                  <span className="telemetry__time num">0%</span>
                  <span>Starting engine…</span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <AdSlot placement="processing" />
    </section>
  );
}
