"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { ArrowUpRight, Sparkles } from "lucide-react";
import UniversalDropzone from "./UniversalDropzone";
import OpenToolsLink from "@/components/layout/OpenToolsLink";
import RollingNumber from "@/components/ui/RollingNumber";
import { useStudio } from "@/components/providers/StudioProvider";
import { formatBytes, ALL_TOOLS } from "@/lib/tools";

const QUICK_CHIPS = [
  { label: "Merge", href: "/merge-pdf", color: "#050505" },
  { label: "Compress", href: "/compress-pdf", color: "#98849F" },
  { label: "AI Summary", href: "/ai-pdf", color: "#B2B3CD" },
  { label: "OCR", href: "/ocr-pdf", color: "#CABAC3" },
  { label: "Protect", href: "/protect-sign", color: "#585657" },
];

export default function FloatingWidgets() {
  const ref = useRef<HTMLDivElement>(null);
  const { recent, plan } = useStudio();

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let lastX = 0;
    let lastY = 0;
    const apply = () => {
      frame = 0;
      node.style.setProperty("--px", (lastX / window.innerWidth - 0.5).toFixed(3));
      node.style.setProperty("--py", (lastY / window.innerHeight - 0.5).toFixed(3));
    };
    const onMove = (event: PointerEvent) => {
      lastX = event.clientX;
      lastY = event.clientY;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const savedBytes = recent.reduce(
    (sum, item) =>
      item.role === "output" && item.beforeBytes
        ? sum + Math.max(0, item.beforeBytes - item.size)
        : sum,
    0,
  );
  const savedMb = savedBytes / (1024 * 1024);
  const savedValue = savedBytes >= 1024 * 1024 ? savedMb : savedBytes / 1024;
  const savedUnit = savedBytes >= 1024 * 1024 ? "\u00A0MB" : "\u00A0KB";
  const ring = plan.dailyTasks ? Math.round(((plan.remaining ?? 0) / plan.dailyTasks) * 100) : 100;
  const activity = recent.slice(0, 2);

  return (
    <div className="hero-widgets" ref={ref}>
      <aside className="widget widget--left" aria-label="Space saved and plan quota">
        <span className="widget__label">
          <Sparkles size={12} aria-hidden="true" /> Space saved
        </span>
        <span className="widget__big">
          <RollingNumber value={savedValue} decimals={1} suffix={savedUnit} />
        </span>
        <span className="widget__sub">
          {savedBytes > 0 ? `across ${recent.length} recent files` : "Compress a PDF to grow this"}
        </span>
        <div className="quota-ring" style={{ "--ring": ring } as CSSProperties}>
          <div className="quota-ring__inner">
            <strong className="num">{plan.effective === "PRO" ? "∞" : plan.remaining ?? 0}</strong>
            <span>tasks left</span>
          </div>
        </div>
        <span className="widget__foot">
          {plan.effective === "PRO" ? "PRO · unlimited" : `${plan.name} plan · ${plan.maxFileMb} MB max`}
        </span>
      </aside>

      <div className="widget widget--drop" id="drop">
        <UniversalDropzone />
      </div>

      <aside className="widget widget--right" aria-label="Quick tools and live activity">
        <span className="widget__label">Quick tools</span>
        <div className="widget__chips">
          {QUICK_CHIPS.map((chip) => (
            <a key={chip.label} className="chip" href={chip.href}>
              <span className="widget__dot" style={{ background: chip.color }} aria-hidden="true" />
              {chip.label}
            </a>
          ))}
        </div>
        <span className="widget__label" style={{ marginTop: 4 }}>
          Live activity
        </span>
        <div className="widget__feed">
          {activity.length ? (
            activity.map((item) => (
              <a key={item.id} className="widget__feed-row" href={`/${item.toolId}`}>
                <span className="widget__feed-dot" aria-hidden="true" />
                <span className="widget__feed-name">{item.name}</span>
                <span className="widget__feed-meta num">{formatBytes(item.size)}</span>
              </a>
            ))
          ) : (
            <span className="widget__feed-row widget__feed-row--empty">
              No runs yet — drop a file and the crew gets to work.
            </span>
          )}
        </div>
        <OpenToolsLink className="widget__link">
          All {ALL_TOOLS.length} tools <ArrowUpRight size={13} aria-hidden="true" />
        </OpenToolsLink>
      </aside>
    </div>
  );
}
