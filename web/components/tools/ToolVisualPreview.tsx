"use client";

import type { Tool } from "@/lib/tools";
import SculptedToolImage, { getToolArtMeta } from "./SculptedToolImage";

export const TOOL_PREVIEW_META: Record<string, { badge: string; eyebrow: string }> = new Proxy({}, {
  get(_target, prop) {
    if (typeof prop !== "string") return undefined;
    return getToolArtMeta(prop);
  },
}) as Record<string, { badge: string; eyebrow: string }>;

export default function ToolVisualPreview({ tool }: { tool: Tool }) {
  return <SculptedToolImage tool={tool} />;
}
