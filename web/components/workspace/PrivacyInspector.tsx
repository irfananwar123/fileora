"use client";

import { Cpu, Lock, ShieldCheck, WifiOff } from "lucide-react";
import { MASCOTS, formatBytes, type Tool } from "@/lib/tools";
import type { StagedFile } from "./types";

export default function PrivacyInspector({ tool, files }: { tool: Tool; files: StagedFile[] }) {
  const size = files.reduce((sum, item) => sum + item.file.size, 0);
  const pages = files.reduce((sum, item) => sum + (item.pages ?? 0), 0);
  const mascot = MASCOTS[tool.mascot];

  return (
    <section className="inspector" aria-label="Privacy and file inspector">
      <div className="inspector__head">
        <span className="inspector__title">
          <ShieldCheck size={16} aria-hidden="true" /> Privacy inspector
        </span>
        <span className={`badge ${tool.serverOnly ? "" : "badge--green"}`}>
          {tool.serverOnly ? "Secure server" : "100% local"}
        </span>
      </div>
      <div className="inspector__rows">
        <div className="inspector__row">
          <span>Processing</span>
          <span>
            {tool.serverOnly ? (
              <>
                <Lock size={12} aria-hidden="true" /> Encrypted server
              </>
            ) : (
              <>
                <Cpu size={12} aria-hidden="true" /> This browser
              </>
            )}
          </span>
        </div>
        <div className="inspector__row">
          <span>Upload</span>
          <span>
            {tool.serverOnly ? (
              "Only after sign-in"
            ) : (
              <>
                <WifiOff size={12} aria-hidden="true" /> 0 bytes
              </>
            )}
          </span>
        </div>
        <div className="inspector__row">
          <span>Staged files</span>
          <span className="num">{files.length}</span>
        </div>
        <div className="inspector__row">
          <span>Total size</span>
          <span className="num">{formatBytes(size)}</span>
        </div>
        <div className="inspector__row">
          <span>Known pages</span>
          <span className="num">{pages || "—"}</span>
        </div>
        <div className="inspector__row">
          <span>Helper</span>
          <span>
            {mascot.name} · {mascot.role}
          </span>
        </div>
        <div className="inspector__row">
          <span>Output</span>
          <span>{tool.output.replace(".", "").toUpperCase()}</span>
        </div>
      </div>
      <p className="field-hint">
        Files are handled in memory. Nothing is uploaded unless a tool explicitly needs the secure server, and
        results stay in your browser history only on this device.
      </p>
    </section>
  );
}
