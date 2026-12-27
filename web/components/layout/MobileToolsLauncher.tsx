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
            <LayoutGrid size={19} />
          </span>
          <span className="mobile-tools-launcher__copy">
            <span className="mobile-tools-launcher__kicker">Tool library · {ALL_TOOLS.length} tools</span>
            <strong>All tools</strong>
            <small>Search by task — merge, OCR, sign, convert</small>
          </span>
          <span className="mobile-tools-launcher__go" aria-hidden="true">
            <ChevronRight size={17} />
          </span>
        </button>
      </div>
    </div>
  );
}
