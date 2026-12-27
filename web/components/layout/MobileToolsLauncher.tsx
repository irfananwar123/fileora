"use client";

import { ChevronRight, LayoutGrid } from "lucide-react";
import { ALL_TOOLS } from "@/lib/tools";

/**
 * Compact, always-visible "All tools" entry for phones and small tablets.
 * It opens the full-screen AllToolsDropdown (search, pins and every tool)
 * without navigating away from the current page.
 */
export default function MobileToolsLauncher() {
  const openTools = () => {
    try {
      window.dispatchEvent(new CustomEvent("fileora:open-tools"));
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="mobile-tools-launcher">
      <div className="shell">
        <button
          type="button"
          className="mobile-tools-launcher__btn"
          aria-haspopup="dialog"
          aria-label={`See all ${ALL_TOOLS.length} tools`}
          onClick={openTools}
        >
          <span className="mobile-tools-launcher__icon" aria-hidden="true">
            <LayoutGrid size={18} />
          </span>
          <span className="mobile-tools-launcher__copy">
            <strong>All tools</strong>
            <small>Search all {ALL_TOOLS.length} tools by task</small>
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
