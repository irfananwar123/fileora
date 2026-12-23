"use client";

import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowLeftRight } from "lucide-react";

export default function BeforeAfterSlider({
  before,
  after,
  beforeLabel = "Original",
  afterLabel = "Compressed",
}: {
  before: string;
  after: string;
  beforeLabel?: string;
  afterLabel?: string;
}) {
  const [position, setPosition] = useState(50);
  const frameRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const update = useCallback((clientX: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || !rect.width) return;
    setPosition(Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100)));
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    update(event.clientX);
  };

  return (
    <div className="split-slider">
      <div
        ref={frameRef}
        className="split-slider__frame"
        onPointerDown={onPointerDown}
        onPointerMove={(event) => {
          if (dragging.current) update(event.clientX);
        }}
        onPointerUp={(event) => {
          dragging.current = false;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      >
        <img className="split-slider__img" src={before} alt={beforeLabel} draggable={false} />
        <img
          className="split-slider__img"
          src={after}
          alt={afterLabel}
          draggable={false}
          style={{ clipPath: `inset(0 0 0 ${position}%)` }}
        />
        <span className="split-slider__label split-slider__label--before">{beforeLabel}</span>
        <span className="split-slider__label split-slider__label--after">{afterLabel}</span>
        <div className="split-slider__divider" style={{ left: `${position}%` }}>
          <span
            className="split-slider__handle"
            role="slider"
            aria-label="Compare original and compressed preview"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(position)}
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") setPosition((value) => Math.max(0, value - 4));
              if (event.key === "ArrowRight") setPosition((value) => Math.min(100, value + 4));
            }}
          >
            <ArrowLeftRight size={18} aria-hidden="true" />
          </span>
        </div>
      </div>
      <div className="split-slider__controls">
        <span className="hint">Drag the handle to compare quality and size.</span>
        <button type="button" className="chip chip--soft" onClick={() => setPosition(50)}>
          Reset 50%
        </button>
      </div>
    </div>
  );
}
