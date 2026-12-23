"use client";

import { ArrowRight } from "lucide-react";
import { getTool, type Tool } from "@/lib/tools";
import { stashPendingFiles } from "@/lib/client/fileStore";
import { navigateTo } from "@/lib/client/runtime";
import type { ResultFile } from "@/lib/types";

const CHAINS: Record<string, string[]> = {
  "merge-pdf": ["compress-pdf", "split-pdf", "add-page-numbers", "ai-pdf"],
  "compress-pdf": ["merge-pdf", "protect-sign", "pdf-to-png", "ai-pdf"],
  "split-pdf": ["merge-pdf", "compress-pdf", "ai-pdf", "ocr-pdf"],
  "convert-pdf": ["compress-pdf", "ai-pdf", "ocr-pdf", "protect-sign"],
  "ai-pdf": ["summarize-pdf", "protect-sign", "compress-pdf", "convert-pdf"],
  "summarize-pdf": ["ai-pdf", "protect-sign", "compress-pdf", "convert-pdf"],
  "ocr-pdf": ["ai-pdf", "compress-pdf", "convert-pdf", "protect-sign"],
  "protect-sign": ["compress-pdf", "split-pdf", "ai-pdf", "convert-pdf"],
  "protect-pdf": ["compress-pdf", "merge-pdf", "ai-pdf", "convert-pdf"],
  "unlock-pdf": ["compress-pdf", "merge-pdf", "ai-pdf", "convert-pdf"],
};

const FALLBACK = ["compress-pdf", "merge-pdf", "ai-pdf", "convert-pdf"];

export default function ToolChainBar({ tool, result }: { tool: Tool; result: ResultFile }) {
  const targets = (CHAINS[tool.id] ?? FALLBACK)
    .filter((id) => id !== tool.id)
    .flatMap((id) => {
      const target = getTool(id);
      return target ? [target] : [];
    })
    .slice(0, 4);

  const handoff = (target: Tool) => {
    const file = new File([result.blob], result.name, {
      type: result.mime || "application/octet-stream",
    });
    stashPendingFiles([file]);
    // Give IndexedDB a beat to persist the handoff before the full navigation.
    window.setTimeout(() => {
      navigateTo(`/tools/${target.id}`);
    }, 220);
  };

  return (
    <div className="chain-bar">
      <span className="chain-bar__label">Send this result straight to…</span>
      <div className="chain-bar__pills">
        {targets.map((target) => (
          <button key={target.id} type="button" className="chain-pill" onClick={() => handoff(target)}>
            {target.name} <ArrowRight size={13} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}
