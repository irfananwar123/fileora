"use client";

import type { CSSProperties } from "react";
import { MASCOTS, type MascotName } from "@/lib/tools";

export type MascotMood = "idle" | "processing" | "done" | "oops" | "cheer";

export type MascotProps = {
  id: MascotName;
  size?: number;
  mood?: MascotMood;
  dragging?: boolean;
  showName?: boolean;
  delay?: number;
  className?: string;
};

export function Mascot({ id, size = 96, mood = "idle", dragging = false, showName = false, delay = 0, className }: MascotProps) {
  const meta = MASCOTS[id];
  const style = {
    "--m-size": `${size}px`,
    "--m-color": meta.color,
    "--m-soft": meta.soft,
    "--m-highlight": meta.highlight,
    "--m-delay": `${delay}s`,
  } as CSSProperties;
  return (
    <div className={`mascot-crew__item${className ? ` ${className}` : ""}`} title={`${meta.name} — ${meta.role}`}>
      <div className="mascot" data-mascot={id} data-mood={mood} data-dragging={dragging ? "true" : "false"} style={style} aria-hidden="true">
        <span className="mascot__shadow" />
        <div className="mascot__body">
          <span className="mascot__arm mascot__arm--l" />
          <span className="mascot__arm mascot__arm--r" />
          <div className="mascot__face">
            <span className="mascot__eye mascot__eye--l">
              <span />
            </span>
            <span className="mascot__eye mascot__eye--r">
              <span />
            </span>
            <span className="mascot__cheek mascot__cheek--l" />
            <span className="mascot__cheek mascot__cheek--r" />
            <span className="mascot__mouth" />
          </div>
          <span className="mascot__badge">{meta.initial}</span>
        </div>
      </div>
      {showName ? <span className="mascot__name">{meta.name}</span> : null}
    </div>
  );
}

export const MASCOT_ORDER: MascotName[] = ["squish", "stitch", "snip", "spark", "morph", "vault"];

export type MascotCrewProps = {
  mascots?: MascotName[];
  size?: number;
  mood?: MascotMood;
  moods?: Partial<Record<MascotName, MascotMood>>;
  active?: MascotName;
  dragging?: boolean;
  showNames?: boolean;
  variant?: "hero" | "row";
  className?: string;
};

export function MascotCrew({
  mascots = MASCOT_ORDER,
  size = 84,
  mood = "idle",
  moods = {},
  active,
  dragging = false,
  showNames = true,
  variant = "row",
  className,
}: MascotCrewProps) {
  return (
    <div
      className={`mascot-crew${variant === "hero" ? " mascot-crew--hero" : ""}${className ? ` ${className}` : ""}`}
      data-mascot-crew="true"
    >
      {mascots.map((id, index) => {
        const itemMood = moods[id] ?? (active === id ? mood : mood === "done" ? "cheer" : "idle");
        return (
          <Mascot
            key={id}
            id={id}
            size={size}
            mood={itemMood}
            dragging={dragging}
            showName={showNames}
            delay={index * 0.35}
          />
        );
      })}
    </div>
  );
}
