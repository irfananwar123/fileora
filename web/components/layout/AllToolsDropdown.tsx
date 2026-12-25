"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { EllipsisVertical, Search } from "lucide-react";
import { ALL_TOOLS, CATEGORIES, categoryName } from "@/lib/tools";
import { useStudio } from "@/components/providers/StudioProvider";
import { requiredTierForTool, tierLabel, TIER_RANK, type PlanTier } from "@/lib/plans/ui";

const GROUPS: { id: string; label: string; cats: string[] }[] = [
  { id: "organize", label: "ORGANIZE", cats: ["organize"] },
  { id: "optimize", label: "OPTIMIZE", cats: ["optimize"] },
  { id: "convert", label: "CONVERT", cats: ["convert-from-pdf", "convert-to-pdf", "image", "office"] },
  { id: "ai", label: "AI & DATA", cats: ["__ai__"] },
  { id: "security", label: "SIGN & SECURITY", cats: ["security"] },
];

const AI_IDS = new Set(["ai-pdf", "summarize-pdf", "study-ai", "translate-pdf", "ocr-pdf"]);

function inGroup(toolId: string, toolCat: string, group: (typeof GROUPS)[number]) {
  if (group.id === "ai") return AI_IDS.has(toolId);
  if (group.id === "convert") return group.cats.includes(toolCat) && !AI_IDS.has(toolId);
  return group.cats.includes(toolCat);
}

export default function AllToolsDropdown() {
  const { plan } = useStudio();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const myTier: PlanTier = (plan.planTier as PlanTier) || (plan.effective === "PRO" ? "PRO_10" : "FREE");

  useEffect(() => {
    try {
      window.dispatchEvent(new CustomEvent(open ? "fileora:tools-menu-open" : "fileora:tools-menu-close"));
    } catch {}
  }, [open]);

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    const openMenu = () => setOpen(true);
    window.addEventListener("fileora:open-tools", openMenu as EventListener);
    return () => window.removeEventListener("fileora:open-tools", openMenu as EventListener);
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { window.clearTimeout(t); document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return ALL_TOOLS;
    return ALL_TOOLS.filter((t) => `${t.name} ${t.description} ${categoryName(t.category)} ${t.id}`.toLowerCase().includes(s));
  }, [q]);

  const groups = useMemo(() => {
    return GROUPS.map((g) => ({
      ...g,
      tools: filtered.filter((t) => inGroup(t.id, t.category, g)),
    })).filter((g) => g.tools.length > 0);
  }, [filtered]);

  return (
    <div className="tools-dd" ref={ref}>
      <button
        type="button"
        className="tools-dd__trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="All tools"
        onClick={() => setOpen((v) => !v)}
      >
        <EllipsisVertical size={16} aria-hidden="true" />
        <span className="tools-dd__trigger-text">All Tools</span>
      </button>

      {open ? (
        <div className="tools-dd__panel" role="dialog" aria-label="All tools menu">
          <div className="tools-dd__mobile-head">
            <div>
              <strong>All Tools</strong>
              <span>{filtered.length} tools</span>
            </div>
            <button type="button" className="tools-dd__close" onClick={() => setOpen(false)} aria-label="Close all tools">
              <span aria-hidden="true">×</span>
            </button>
          </div>
          <div className="tools-dd__search">
            <Search size={14} aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Find tool... merge, excel, shrink"
              aria-label="Find tool"
            />
          </div>
          <div className="tools-dd__list">
            {groups.map((g) => (
              <div className="tools-dd__group" key={g.id}>
                <div className="tools-dd__group-label">{g.label}</div>
                {g.tools.map((tool) => {
                  const required = requiredTierForTool(tool.id);
                  const unlocked = TIER_RANK[required] <= TIER_RANK[myTier];
                  const badge = unlocked ? "✓" : tierLabel(required);
                  return (
                    <a key={tool.id} className="tools-dd__row" href={`/${tool.id}`} onClick={() => setOpen(false)}>
                      <span className="tools-dd__icon">
                        <img src={`/images/tools/${tool.id}.svg`} alt="" loading="lazy" width={28} height={28}
                          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
                      </span>
                      <span className="tools-dd__text">
                        <span className="tools-dd__name">{tool.name}</span>
                        <span className="tools-dd__hint">{tool.description.length > 34 ? tool.description.slice(0, 34).trimEnd() + "…" : tool.description}</span>
                      </span>
                      <span className={`tools-dd__tier ${unlocked ? "is-free" : ""}`} title={unlocked ? "Available on your plan" : `${tierLabel(required)} plan`}>
                        {badge}
                      </span>
                    </a>
                  );
                })}
              </div>
            ))}
            {!groups.length ? <div className="all-tools-menu__empty">No tools found.</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
