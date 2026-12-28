"use client";

/**
 * Price label that flips whenever its formatted value changes
 * (e.g. when switching between Monthly and Annually).
 */
export default function FlipNumber({
  value,
  className = "",
}: {
  value: string;
  className?: string;
}) {
  return (
    <span className={`nx-flip ${className}`} key={value} aria-live="polite">
      {value}
    </span>
  );
}
