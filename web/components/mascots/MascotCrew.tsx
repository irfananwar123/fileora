"use client";

import { useEffect, useRef } from "react";
import { MascotCrew, type MascotCrewProps } from "./Mascot";

/**
 * MascotCrew wraps the geometric helpers with live cursor tracking:
 * every eye follows the pointer through CSS custom properties, updated on
 * requestAnimationFrame so React never re-renders while the cursor moves.
 */
export default function MascotCrewTracker(props: MascotCrewProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let lastX = 0;
    let lastY = 0;
    const apply = () => {
      frame = 0;
      const crew = container.querySelector<HTMLElement>("[data-mascot-crew]");
      if (!crew) return;
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const lookX = Math.max(-1, Math.min(1, (lastX - cx) / (window.innerWidth * 0.42)));
      const lookY = Math.max(-1, Math.min(1, (lastY - cy) / (window.innerHeight * 0.42)));
      crew.style.setProperty("--look-x", lookX.toFixed(3));
      crew.style.setProperty("--look-y", lookY.toFixed(3));
    };
    const onMove = (event: PointerEvent) => {
      lastX = event.clientX;
      lastY = event.clientY;
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={ref}>
      <MascotCrew {...props} />
    </div>
  );
}

export { Mascot, MascotCrew, MASCOT_ORDER } from "./Mascot";
export type { MascotCrewProps, MascotMood, MascotProps } from "./Mascot";
