/**
 * Fileora motion presets — one shared physics + easing language for the
 * whole studio. Every view morph, panel, inspector row and micro-interaction
 * should reference these constants instead of inventing ad-hoc curves.
 *
 * The three signature values are part of the design contract:
 *  - EASE_OUT_EXPO: the default "fast then perfectly settled" curve
 *  - SPRING_SNAPPY: drag pickup, toggles, segmented pill
 *  - SPRING_GENTLE: panel resize, modal entrance, layout morphs
 */

import type { Transition, Variants } from "framer-motion";

/** Exponential ease-out cubic-bezier. */
export const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Softer in-out curve for large surface transitions. */
export const EASE_IN_OUT_SOFT: [number, number, number, number] = [0.65, 0, 0.35, 1];

/** Snappy spring for direct manipulation (drag, magnetic handles, switches). */
export const SPRING_SNAPPY = {
  type: "spring" as const,
  stiffness: 380,
  damping: 30,
  mass: 0.9,
};

/** Gentle spring for layout morphs, panels and modals. */
export const SPRING_GENTLE = {
  type: "spring" as const,
  stiffness: 240,
  damping: 26,
  mass: 1,
};

/** Centralised durations (seconds). */
export const MOTION_DURATION = {
  instant: 0.12,
  fast: 0.2,
  base: 0.32,
  slow: 0.5,
} as const;

export const transitionExpo: Transition = {
  duration: MOTION_DURATION.base,
  ease: EASE_OUT_EXPO,
};

export const transitionSpringSnappy: Transition = SPRING_SNAPPY;
export const transitionSpringGentle: Transition = SPRING_GENTLE;

/** Fade + rise used by cards, inspector sections and modal content. */
export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.base, ease: EASE_OUT_EXPO },
  },
  exit: { opacity: 0, y: -8, transition: { duration: MOTION_DURATION.instant, ease: EASE_IN_OUT_SOFT } },
};

/** Plain fade for overlays/backdrops. */
export const fade: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: MOTION_DURATION.fast } },
  exit: { opacity: 0, transition: { duration: MOTION_DURATION.instant } },
};

/** Scale-in for dialogs and popovers. */
export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.96, y: 10 },
  show: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: SPRING_GENTLE,
  },
  exit: { opacity: 0, scale: 0.98, y: 6, transition: { duration: MOTION_DURATION.instant } },
};

/** Container that staggers direct children (history rows, link audit, cards). */
export function staggerContainer(staggerChildren = 0.025, delayChildren = 0): Variants {
  return {
    hidden: {},
    show: {
      transition: { staggerChildren, delayChildren },
    },
  };
}

export const staggerItem: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: MOTION_DURATION.fast, ease: EASE_OUT_EXPO } },
};

/**
 * Shared-element / layout morph. Use with `layout` and a stable `layoutId`.
 * `layout="position"` avoids stretching text during size morphs.
 */
export const layoutMorph: Transition = SPRING_GENTLE;

/** Lift applied to a page/card while picked up by a drag. */
export const dragLift = {
  scale: 1.04,
  boxShadow: "0 26px 50px -18px rgba(5,5,5,0.42)",
  zIndex: 40,
} as const;

/** Magnetic snap flash for alignment guides. */
export const guideFlash: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.1 } },
  exit: { opacity: 0, transition: { duration: 0.16 } },
};

/** Respect the OS reduced-motion setting at the variant level. */
export function withReducedMotion<T extends Variants>(variants: T, reduced: boolean): T {
  if (!reduced) return variants;
  const flattened: Variants = {};
  for (const key of Object.keys(variants)) {
    const node = variants[key];
    if (node && typeof node === "object") {
      flattened[key] = { ...(node as object), transition: { duration: 0 } };
    } else {
      flattened[key] = node;
    }
  }
  return flattened as T;
}
