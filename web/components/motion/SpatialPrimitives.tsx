"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform, AnimatePresence } from "framer-motion";

function useCoarsePointer() {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const m = window.matchMedia("(pointer: coarse)");
    const update = () => setCoarse(m.matches);
    update();
    m.addEventListener?.("change", update);
    return () => m.removeEventListener?.("change", update);
  }, []);
  return coarse;
}

export function Tilt3DCard({
  children,
  className = "",
  intensity = 6,
  glare = true,
  style,
}: {
  children: React.ReactNode;
  className?: string;
  intensity?: number;
  glare?: boolean;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const coarse = useCoarsePointer();
  const reduce = useReducedMotion();
  const disabled = coarse || !!reduce;
  const mx = useMotionValue(0.5);
  const my = useMotionValue(0.5);
  const rx = useSpring(useTransform(my, [0, 1], [intensity, -intensity]), { stiffness: 300, damping: 25 });
  const ry = useSpring(useTransform(mx, [0, 1], [-intensity, intensity]), { stiffness: 300, damping: 25 });
  const gx = useTransform(mx, [0, 1], ["20%", "80%"]);
  const gy = useTransform(my, [0, 1], ["20%", "80%"]);

  return (
    <motion.div
      ref={ref}
      className={`tilt3d ${className}`.trim()}
      style={{
        perspective: 1100,
        transformStyle: "preserve-3d",
        rotateX: disabled ? 0 : rx,
        rotateY: disabled ? 0 : ry,
        ...style,
      }}
      whileHover={disabled ? undefined : { scale: 1.01 }}
      whileTap={{ scale: 0.995 }}
      onPointerMove={(e) => {
        if (disabled || !ref.current) return;
        const r = ref.current.getBoundingClientRect();
        mx.set((e.clientX - r.left) / r.width);
        my.set((e.clientY - r.top) / r.height);
      }}
      onPointerLeave={() => {
        mx.set(0.5);
        my.set(0.5);
      }}
    >
      <div style={{ transformStyle: "preserve-3d", position: "relative" }}>
        {children}
        {glare && !disabled ? (
          <motion.div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: "inherit",
              pointerEvents: "none",
              background: useTransform([gx, gy], ([x, y]) => `radial-gradient(circle at ${x} ${y}, rgba(255,255,255,0.28), transparent 60%)`),
              mixBlendMode: "screen",
            }}
          />
        ) : null}
      </div>
    </motion.div>
  );
}

type MagneticButtonProps = {
  children: React.ReactNode;
  className?: string;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  title?: string;
  "aria-label"?: string;
};

export function MagneticButton({
  children,
  className = "",
  onClick,
  type = "button",
  disabled,
  title,
  ...rest
}: MagneticButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const coarse = useCoarsePointer();
  const reduce = useReducedMotion();
  const isDisabled = coarse || !!reduce;
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 300, damping: 20 });
  const sy = useSpring(y, { stiffness: 300, damping: 20 });

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={disabled}
      title={title}
      aria-label={rest["aria-label"]}
      className={`magnetic-btn ${className}`.trim()}
      style={{ x: isDisabled ? 0 : sx, y: isDisabled ? 0 : sy }}
      whileTap={{ scale: 0.95, y: 2 }}
      onClick={onClick}
      onPointerMove={(e) => {
        if (isDisabled || !ref.current) return;
        const r = ref.current.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height / 2);
        x.set(Math.max(-4, Math.min(4, dx / 10)));
        y.set(Math.max(-4, Math.min(4, dy / 10)));
      }}
      onPointerLeave={() => { x.set(0); y.set(0); }}
    >
      <span className="magnetic-btn__glow" aria-hidden="true" />
      <span className="magnetic-btn__inner">{children}</span>
    </motion.button>
  );
}

export function FlipNumber({ value, className = "" }: { value: string | number; className?: string }) {
  const chars = String(value).split("");
  return (
    <span className={`flip-number ${className}`.trim()} aria-label={String(value)}>
      {chars.map((ch, i) => (
        <span key={`${i}-${ch}-${chars.length}`} className="flip-number__slot">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={ch + ":" + i}
              initial={{ rotateX: -90, y: 8, opacity: 0 }}
              animate={{ rotateX: 0, y: 0, opacity: 1 }}
              exit={{ rotateX: 90, y: -8, opacity: 0 }}
              transition={{ duration: 0.28, ease: "easeOut" }}
              style={{ display: "inline-block", transformOrigin: "50% 50%" }}
            >
              {ch}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

export function IridescentBorder({ children, className = "", active = true }: { children: React.ReactNode; className?: string; active?: boolean }) {
  return (
    <div className={`iridescent ${active ? "is-active" : ""} ${className}`.trim()}>
      <div className="iridescent__rim" aria-hidden="true" />
      <div className="iridescent__inner">{children}</div>
    </div>
  );
}
