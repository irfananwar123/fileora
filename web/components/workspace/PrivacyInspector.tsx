"use client";

import { Cpu, Lock, ShieldCheck, WifiOff } from "lucide-react";
import { formatBytes, type Tool } from "@/lib/tools";
import type { StagedFile } from "./types";

export default function PrivacyInspector({ tool, files }: { tool: Tool; files: StagedFile[] }) {
  const size = files.reduce((sum, item) => sum + item.file.size, 0);
  const pages = files.reduce((sum, item) => sum + (item.pages ?? 0), 0);
  const server = Boolean(tool.serverOnly);

  return (
    <section className="inspector" aria-label="Privacy and file inspector">
      <div className="inspector__head">
        <span className="inspector__title">
          <ShieldCheck size={16} aria-hidden="true" /> Privacy inspector
        </span>
        <span className={`badge ${server ? "badge--accent" : "badge--green"}`}>
          {server ? "Uploads to server" : "Runs on your device"}
        </span>
      </div>
      <div className="inspector__rows">
        <div className="inspector__row">
          <span>Processing</span>
          <span>
            {server ? (
              <>
                <Lock size={12} aria-hidden="true" /> Our server
              </>
            ) : (
              <>
                <Cpu size={12} aria-hidden="true" /> This device
              </>
            )}
          </span>
        </div>
        <div className="inspector__row">
          <span>Upload</span>
          <span>
            {server ? (
              "Yes — after sign-in"
            ) : (
              <>
                <WifiOff size={12} aria-hidden="true" /> No — 0 bytes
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
          <span>Output</span>
          <span>{tool.output ? tool.output.replace(".", "").toUpperCase() : "—"}</span>
        </div>
      </div>
      <p className="field-hint">
        {server
          ? "Uploads to server: the file is sent to our server for processing and deleted automatically on a 24-hour schedule. Press “Delete my file now” on the result screen to remove it immediately."
          : "Runs on your device: the file is processed in this browser tab and is not uploaded to File to PDF."}
      </p>
    </section>
  );
}
