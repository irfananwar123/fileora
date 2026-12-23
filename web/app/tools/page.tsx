import type { Metadata } from "next";
import ToolDirectory from "@/components/home/ToolDirectory";
import StudioExtras from "@/components/home/StudioExtras";
import { STUDIO_EXTRAS } from "@/lib/tools";

export const metadata: Metadata = {
  title: "All PDF tools",
  description: "Browse all 28 Fileora PDF tools plus the Studio extras: convert, AI chat, OCR and protect & sign.",
};

export default function ToolsPage() {
  return (
    <>
      <section className="hero" style={{ paddingBottom: 0 }}>
        <div className="shell">
          <div className="section-head__copy" style={{ maxWidth: 780 }}>
            <span className="eyebrow eyebrow--lime">28 core tools + {STUDIO_EXTRAS.length} studio extras</span>
            <h1 className="section-title">Every PDF chore, one shelf.</h1>
            <p className="section-sub">
              Browse by category or search by what you are trying to do. Each card opens a dedicated workspace with
              live previews, mascots and on-device processing.
            </p>
          </div>
        </div>
      </section>

      <section className="section" aria-label="All tools">
        <div className="shell">
          <ToolDirectory />

          <StudioExtras />
        </div>
      </section>
    </>
  );
}
