import type { Metadata } from "next";
import ToolDirectory from "@/components/home/ToolDirectory";
import { ALL_TOOLS, STUDIO_EXTRAS } from "@/lib/tools";

export const metadata: Metadata = {
  title: "All PDF tools",
  description: "Browse all 57 Fileora PDF, image and office tools, including AI chat, OCR, security and protect & sign.",
};

export default function ToolsPage() {
  return (
    <>
      <section className="hero" style={{ paddingBottom: 0 }}>
        <div className="shell">
          <div className="section-head__copy" style={{ maxWidth: 780 }}>
            <span className="eyebrow eyebrow--lime">All {ALL_TOOLS.length} tools - {ALL_TOOLS.length - STUDIO_EXTRAS.length} core + {STUDIO_EXTRAS.length} studio</span>
            <h1 className="section-title">Every PDF chore, one shelf.</h1>
            <p className="section-sub">
              Search all {ALL_TOOLS.length} tools, filter by task or category, or tap All tools above for the
              full-screen quick switcher. Each card opens a dedicated workspace with live previews, mascots and
              private processing.
            </p>
          </div>
        </div>
      </section>

      <section className="section" aria-label="All tools">
        <div className="shell">
          <ToolDirectory includeExtras />
        </div>
      </section>
    </>
  );
}
