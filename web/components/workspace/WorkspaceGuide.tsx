"use client";

import { Keyboard } from "lucide-react";
import { requiredTierForTool, tierLabel } from "@/lib/plans/ui";
import type { Tool } from "@/lib/tools";
import type { Phase } from "./types";
import "./WorkspaceGuide.css";

/**
 * Contextual guide for every tool workspace. All facts come from the tool
 * definition and the live run phase - no invented limits or metrics.
 */
export default function WorkspaceGuide({
  tool,
  phase,
  hasFiles,
}: {
  tool: Tool;
  phase: Phase;
  hasFiles: boolean;
}) {
  const requiredTier = requiredTierForTool(tool.id);
  const accepts = tool.accept.length
    ? tool.accept.map((ext) => ext.replace(".", "").toUpperCase()).join(" · ")
    : "No upload needed";
  const status =
    phase === "processing"
      ? "Run in progress. You can keep this tab open while the result is prepared."
      : phase === "done"
        ? "Result ready. Rename the output and download it from the result card."
        : phase === "error"
          ? "The last run stopped with an error. Adjust the file or options and try again."
          : hasFiles
            ? "Files staged. Press Ctrl/⌘ + Enter to run with the current options."
            : "Add a file or press Ctrl/⌘ + O to open the picker.";

  return (
    <section className="inspector guide-card" aria-label="Workspace guide">
      <div className="inspector__head">
        <span className="inspector__title">
          <Keyboard size={15} aria-hidden="true" /> Workspace guide
        </span>
        <span className={`badge${requiredTier === "FREE" ? " badge--green" : ""}`}>{tierLabel(requiredTier)}</span>
      </div>

      <div className="guide-card__facts">
        <div>
          <span>Accepts</span>
          <strong title={accepts}>{accepts}</strong>
        </div>
        <div>
          <span>Output</span>
          <strong>{tool.output.replace(".", "").toUpperCase()}</strong>
        </div>
        <div>
          <span>Processing</span>
          <strong>{tool.serverOnly ? "Encrypted cloud" : "On this device"}</strong>
        </div>
        <div>
          <span>Files</span>
          <strong>{tool.multiple ? "Multiple files" : "Single file"}</strong>
        </div>
      </div>

      <div className="guide-card__keys" aria-label="Keyboard shortcuts">
        <span>
          <kbd>Ctrl/⌘</kbd>
          <kbd>↵</kbd> Run
        </span>
        <span>
          <kbd>Ctrl/⌘</kbd>
          <kbd>O</kbd> Add file
        </span>
        <span>
          <kbd>Esc</kbd> Start over
        </span>
      </div>

      <p className="guide-card__note">{status}</p>
    </section>
  );
}
