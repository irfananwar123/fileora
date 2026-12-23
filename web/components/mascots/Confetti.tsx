"use client";

import type { CSSProperties } from "react";

const COLORS = ["#D8F36B", "#F5A822", "#E02E2E", "#2327D6", "#758A89", "#FFFDF8", "#3A5644"];

export default function Confetti({ active, count = 22 }: { active: boolean; count?: number }) {
  if (!active) return null;
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => {
        const angle = (index / count) * Math.PI * 2 + (index % 3) * 0.4;
        const distance = 70 + ((index * 37) % 110);
        const style = {
          "--c-x": `${Math.cos(angle) * distance}px`,
          "--c-y": `${Math.sin(angle) * distance - 34}px`,
          "--c-r": `${((index * 73) % 520) - 260}deg`,
          "--c-delay": `${(index % 5) * 0.035}s`,
          background: COLORS[index % COLORS.length],
          borderRadius: index % 3 === 0 ? "50%" : "3px",
          width: index % 4 === 0 ? "8px" : "10px",
          height: index % 5 === 0 ? "8px" : "14px",
        } as CSSProperties;
        return <span key={index} className="confetti__piece" style={style} />;
      })}
    </div>
  );
}
