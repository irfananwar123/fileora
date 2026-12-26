"use client";

import { EllipsisVertical } from "lucide-react";

export default function AllToolsMenu({ label = "All tools" }: { label?: string }) {
  const openAllTools = () => {
    try {
      window.dispatchEvent(new CustomEvent("fileora:open-tools"));
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="all-tools-menu">
      <button
        type="button"
        className="btn btn--small btn--ghost all-tools-menu__trigger"
        aria-haspopup="dialog"
        aria-label="Open all tools list"
        onClick={openAllTools}
      >
        <EllipsisVertical size={16} aria-hidden="true" />
        <span>{label}</span>
      </button>
    </div>
  );
}
