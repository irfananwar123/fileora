"use client";

import { Cpu, Lock, ShieldCheck, WifiOff } from "lucide-react";
import { MASCOTS, formatBytes, type Tool } from "@/lib/tools";
import type { ServerJobState, StagedFile } from "./types";
import { PurgePanel } from "./StudioParts";

export default function PrivacyInspector({
  tool,
  files,
  serverJob,
  purging = false,
  onPurge,
}: {
  tool: Tool;
  files: StagedFile[];
  serverJob?: ServerJobState | null;
  purging?: boolean;
  onPurge?: () => void | Promise<void>;
}) {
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
          {tool.serverOnly ? "Encrypted cloud" : "On-device"}
        </span>
      </div>
      <div className="inspector__rows">
        <div className="inspector__row">
          <span>Processing</span>
          <span>
            {tool.serverOnly ? (
              <>
                <Lock size={12} aria-hidden="true" /> Encrypted cloud
              </>
            ) : (
              <>
                <Cpu size={12} aria-hidden="true" /> On this device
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
          <span className="num">{pages || "-"}</span>
        </div>
        <div className="inspector__row">
          <span>Helper</span>
          <span>
            {mascot.name} - {mascot.role}
          </span>
        </div>
        <div className="inspector__row">
          <span>Output</span>
          <span>{tool.output.replace(".", "").toUpperCase()}</span>
        </div>
      </div>
      <p className="field-hint">
        Files are handled securely. Nothing is uploaded unless a tool needs encrypted cloud processing.
      </p>
      <PurgePanel
        expiresAt={serverJob?.expiresAt}
        serverTime={serverJob?.serverTime}
        retentionHours={serverJob?.retentionHours}
        purged={Boolean(serverJob?.purged)}
        hasJob={Boolean(serverJob)}
        busy={purging}
        onPurge={onPurge ?? (() => {})}
        emptyNote={
          tool.serverOnly
            ? "No server files are retained for this run yet."
            : "On-device tools do not send files to the server."
        }
      />
    </section>
  );
}
