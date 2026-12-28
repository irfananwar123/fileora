"use client";

import { usePathname } from "next/navigation";
import { ChevronRight, LayoutGrid } from "lucide-react";
import { ALL_TOOLS, STUDIO_EXTRAS } from "@/lib/tools";

/**
 * Compact "All tools" launcher for phones and small tablets.
 * It now opens the dedicated /tools shelf page (advanced hero, quick picks,
 * sticky search and compact shelf cards) instead of an in-place overlay.
 */
export default function MobileToolsLauncher() {
  const pathname = usePathname() || "/";
  if (pathname === "/tools" || pathname.startsWith("/tools/")) return null;

  return (
    <div className="mobile-tools-launcher">
      <div className="shell">
        <a
          href="/tools"
          className="mobile-tools-launcher__btn"
          aria-label={`Open the full tool shelf — all ${ALL_TOOLS.length} tools`}
        >
          <span className="mobile-tools-launcher__icon" aria-hidden="true">
            <LayoutGrid size={19} />
          </span>
          <span className="mobile-tools-launcher__copy">
            <span className="mobile-tools-launcher__kicker">
              Tool shelf · {ALL_TOOLS.length - STUDIO_EXTRAS.length} core + {STUDIO_EXTRAS.length} studio
            </span>
            <strong>All tools</strong>
            <small>Open the full shelf — search, filter &amp; launch</small>
          </span>
          <span className="mobile-tools-launcher__go" aria-hidden="true">
            <ChevronRight size={17} />
          </span>
        </a>
      </div>
    </div>
  );
}
