import type { CSSProperties } from "react";
import type { Metadata } from "next";
import {
  ArrowDown,
  ArrowUpRight,
  FileText,
  Layers,
  Minimize2,
  ScanText,
  Scissors,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import ToolDirectory from "@/components/home/ToolDirectory";
import ToolsBackButton from "@/components/tools/ToolsBackButton";
import { ALL_TOOLS, STUDIO_EXTRAS, getTool } from "@/lib/tools";

export const metadata: Metadata = {
  title: "All PDF tools",
  description: `Browse all ${ALL_TOOLS.length} File to PDF PDF, image and office tools, including AI chat, OCR, security and protect & sign.`,
};

type QuickPick = {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  from: string;
  to: string;
};

const QUICK_PICKS: QuickPick[] = [
  { id: "compress-pdf", label: "Compress", hint: "Shrink file size", icon: Minimize2, from: "#34D399", to: "#0E9F6E" },
  { id: "merge-pdf", label: "Merge", hint: "Join PDFs", icon: Layers, from: "#5B7CFF", to: "#2327D6" },
  { id: "split-pdf", label: "Split", hint: "Cut & extract", icon: Scissors, from: "#F59E0B", to: "#E11D48" },
  { id: "pdf-to-docx", label: "PDF → Word", hint: "Editable DOCX", icon: FileText, from: "#38BDF8", to: "#2563EB" },
  { id: "ocr-pdf", label: "OCR", hint: "Searchable text", icon: ScanText, from: "#A78BFA", to: "#7C3AED" },
  { id: "protect-sign", label: "Protect & Sign", hint: "E-sign & encrypt", icon: ShieldCheck, from: "#FB7185", to: "#BE123C" },
  { id: "ai-pdf", label: "AI Chat", hint: "Ask your PDF", icon: Sparkles, from: "#F472B6", to: "#7C3AED" },
];

export default function ToolsPage() {
  const picks = QUICK_PICKS.map((pick) => ({ ...pick, tool: getTool(pick.id) })).filter((pick) => pick.tool);

  return (
    <>
      <section className="ts-hero-wrap">
        <div className="shell">
          <div className="ts-hero">
            <ToolsBackButton />
            <div className="ts-hero__glow" aria-hidden="true" />
            <div className="ts-hero__copy">
              <span className="ts-hero__kicker">
                <Sparkles size={12} aria-hidden="true" /> File to PDF Tool Shelf
              </span>
              <h1 className="ts-hero__title">
                Every PDF chore, <span>one advanced shelf.</span>
              </h1>
              <p className="ts-hero__sub">
                Browse {ALL_TOOLS.length} private tools — {ALL_TOOLS.length - STUDIO_EXTRAS.length} core essentials and{" "}
                {STUDIO_EXTRAS.length} studio extras. Tap a quick pick below, search by task, or filter the shelf. Every
                card opens a focused workspace with live previews and on-device processing.
              </p>
              <div className="ts-hero__actions">
                <a className="ts-hero__cta" href="#tool-shelf">
                  <span>Browse the shelf</span>
                  <ArrowDown size={14} aria-hidden="true" />
                </a>
                <span className="ts-hero__note">
                  <ShieldCheck size={13} aria-hidden="true" /> Files stay private on your device by default
                </span>
              </div>
              <div className="ts-hero__stats">
                <span><strong>{ALL_TOOLS.length}</strong> tools</span>
                <span><strong>{STUDIO_EXTRAS.length}</strong> studio extras</span>
                <span><strong>0</strong> uploads by default</span>
              </div>
            </div>
            <div className="ts-hero__visual" aria-hidden="true">
              <div className="ts-hero__orb" />
              <div className="ts-hero__tile ts-hero__tile--a">
                <small>Compress PDF</small>
                <strong>18.4 MB → 2.1 MB</strong>
              </div>
              <div className="ts-hero__tile ts-hero__tile--b">
                <small>OCR PDF</small>
                <strong>100+ languages</strong>
              </div>
              <div className="ts-hero__tile ts-hero__tile--c">
                <small>Protect &amp; Sign</small>
                <strong>E-sign · AES-256</strong>
              </div>
            </div>
          </div>

          <div className="ts-quick" aria-label="Quick picks">
            <div className="ts-quick__head">
              <span>Quick picks</span>
              <small>Swipe for more →</small>
            </div>
            <div className="ts-quick__rail">
              {picks.map((pick) => {
                const Icon = pick.icon;
                return (
                  <a
                    key={pick.id}
                    href={`/${pick.id}`}
                    className="ts-quick__card"
                    style={
                      {
                        "--q-from": pick.from,
                        "--q-to": pick.to,
                      } as CSSProperties
                    }
                  >
                    <span className="ts-quick__icon" aria-hidden="true">
                      <Icon size={17} strokeWidth={2} />
                    </span>
                    <span className="ts-quick__copy">
                      <strong>{pick.label}</strong>
                      <small>{pick.hint}</small>
                    </span>
                    <ArrowUpRight size={14} className="ts-quick__arrow" aria-hidden="true" />
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="section ts-shelf-section" id="tool-shelf" aria-label="All tools">
        <div className="shell">
          <div className="ts-shelf-heading">
            <div>
              <span className="eyebrow eyebrow--lime">All {ALL_TOOLS.length} tools</span>
              <h2 className="ts-shelf-title">Pick a tool and drop a file.</h2>
            </div>
            <p className="ts-shelf-sub">
              Search by task, filter by category, or switch between your plan tools and the full library.
            </p>
          </div>
          <div className="tools-shelf">
            <ToolDirectory includeExtras />
          </div>
        </div>
      </section>
    </>
  );
}
