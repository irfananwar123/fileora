"use client";

import { useId } from "react";

export type SilkVariant = "free" | "starter" | "plus" | "pro";

type Palette = {
  base: [string, string];
  ribbons: [string, string, string, string];
  aura: string;
  sheen: string;
};

const PALETTES: Record<SilkVariant, Palette> = {
  free: {
    base: ["#1B2230", "#0C111B"],
    ribbons: ["#B8C4D6", "#7B8CA3", "#DCE4EF", "#5A6A80"],
    aura: "rgba(148, 163, 184, 0.30)",
    sheen: "rgba(226, 232, 240, 0.55)",
  },
  starter: {
    base: ["#062A46", "#051A36"],
    ribbons: ["#22D3EE", "#3B82F6", "#60A5FA", "#0EA5E9"],
    aura: "rgba(34, 211, 238, 0.34)",
    sheen: "rgba(125, 211, 252, 0.7)",
  },
  plus: {
    base: ["#2A1239", "#120A1F"],
    ribbons: ["#FF9BE0", "#C084FC", "#F5D0FE", "#A78BFA"],
    aura: "rgba(244, 114, 182, 0.42)",
    sheen: "rgba(255, 214, 246, 0.75)",
  },
  pro: {
    base: ["#052B24", "#031814"],
    ribbons: ["#34D399", "#2DD4BF", "#6EE7B7", "#10B981"],
    aura: "rgba(45, 212, 191, 0.36)",
    sheen: "rgba(167, 243, 208, 0.66)",
  },
};

/**
 * 3D silk-wave ribbon header used at the top of every pricing card.
 * Pure SVG gradients keep it crisp at every density without image payloads.
 */
export default function SilkWaveHeader({
  variant,
  badge,
  className = "",
}: {
  variant: SilkVariant;
  badge?: string;
  className?: string;
}) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const p = PALETTES[variant];
  const id = (name: string) => `nx-${uid}-${name}`;

  return (
    <div className={`nx-silk relative h-[120px] w-full overflow-hidden ${className}`}>
      <svg
        viewBox="0 0 400 120"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient id={id("bg")} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={p.base[0]} />
            <stop offset="100%" stopColor={p.base[1]} />
          </linearGradient>
          <radialGradient id={id("aura")} cx="72%" cy="22%" r="78%">
            <stop offset="0%" stopColor={p.aura} />
            <stop offset="60%" stopColor={p.aura} stopOpacity="0.35" />
            <stop offset="100%" stopColor={p.aura} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={id("r1")} x1="0" y1="0" x2="1" y2="0.6">
            <stop offset="0%" stopColor={p.ribbons[0]} stopOpacity="0.95" />
            <stop offset="42%" stopColor={p.ribbons[1]} stopOpacity="0.7" />
            <stop offset="78%" stopColor={p.ribbons[2]} stopOpacity="0.9" />
            <stop offset="100%" stopColor={p.ribbons[3]} stopOpacity="0.35" />
          </linearGradient>
          <linearGradient id={id("r2")} x1="0" y1="0.4" x2="1" y2="0.2">
            <stop offset="0%" stopColor={p.ribbons[3]} stopOpacity="0.15" />
            <stop offset="38%" stopColor={p.ribbons[0]} stopOpacity="0.78" />
            <stop offset="70%" stopColor={p.ribbons[2]} stopOpacity="0.42" />
            <stop offset="100%" stopColor={p.ribbons[1]} stopOpacity="0.85" />
          </linearGradient>
          <linearGradient id={id("r3")} x1="0" y1="0" x2="1" y2="0.3">
            <stop offset="0%" stopColor={p.ribbons[2]} stopOpacity="0" />
            <stop offset="32%" stopColor={p.ribbons[2]} stopOpacity="0.75" />
            <stop offset="68%" stopColor={p.ribbons[0]} stopOpacity="0.55" />
            <stop offset="100%" stopColor={p.ribbons[1]} stopOpacity="0" />
          </linearGradient>
          <linearGradient id={id("sheen")} x1="0" y1="0" x2="1" y2="0.8">
            <stop offset="0%" stopColor={p.sheen} stopOpacity="0" />
            <stop offset="45%" stopColor={p.sheen} stopOpacity="0.85" />
            <stop offset="100%" stopColor={p.sheen} stopOpacity="0.1" />
          </linearGradient>
          <linearGradient id={id("fade")} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#000000" stopOpacity="0" />
            <stop offset="100%" stopColor="#0F0F15" stopOpacity="0.55" />
          </linearGradient>
          <filter id={id("blur")} x="-20%" y="-40%" width="140%" height="180%">
            <feGaussianBlur stdDeviation="7" />
          </filter>
        </defs>

        <rect width="400" height="120" fill={`url(#${id("bg")})`} />
        <rect width="400" height="120" fill={`url(#${id("aura")})`} />

        <g className="nx-silk__waves">
          {/* deep glowing fold */}
          <path
            d="M-40 92 C 38 28, 112 112, 194 64 C 268 20, 330 88, 440 36 L 440 150 L -40 150 Z"
            fill={`url(#${id("r2")})`}
            opacity="0.55"
            filter={`url(#${id("blur")})`}
          />
          {/* main silk ribbon */}
          <path
            d="M-40 96 C 36 38, 108 108, 190 66 C 262 28, 326 88, 440 42 L 440 150 L -40 150 Z"
            fill={`url(#${id("r1")})`}
            opacity="0.9"
          />
          {/* overlapping soft ribbon */}
          <path
            d="M-40 112 C 52 72, 120 122, 208 86 C 286 54, 338 102, 440 70 L 440 150 L -40 150 Z"
            fill={`url(#${id("r3")})`}
            opacity="0.72"
          />
          {/* dark trough to add depth between folds */}
          <path
            d="M-40 104 C 44 58, 112 118, 198 76 C 272 40, 332 96, 440 56 L 440 150 L -40 150 Z"
            fill={p.base[1]}
            opacity="0.34"
          />
          {/* glossy ridge highlight */}
          <path
            d="M-40 92 C 36 34, 108 104, 190 62 C 262 24, 326 84, 440 38"
            fill="none"
            stroke={`url(#${id("sheen")})`}
            strokeWidth="2.2"
            strokeLinecap="round"
            opacity="0.85"
          />
          <path
            d="M-40 64 C 44 16, 112 72, 196 40 C 266 12, 334 56, 440 18"
            fill="none"
            stroke={`url(#${id("sheen")})`}
            strokeWidth="1.1"
            strokeLinecap="round"
            opacity="0.38"
          />
          <path
            d="M-40 114 C 52 78, 124 126, 212 92 C 290 62, 342 108, 440 78"
            fill="none"
            stroke={`url(#${id("sheen")})`}
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.32"
          />
        </g>

        <rect width="400" height="120" fill={`url(#${id("fade")})`} />
      </svg>

      {variant === "plus" ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-8 -top-10 h-36 w-36 rounded-full blur-2xl"
          style={{ background: "radial-gradient(circle, rgba(184,163,217,0.55), transparent 68%)" }}
        />
      ) : null}

      {badge ? (
        <span className="nx-hex-badge" aria-label={badge}>
          <span className="nx-hex-badge__inner">{badge}</span>
        </span>
      ) : null}
    </div>
  );
}
