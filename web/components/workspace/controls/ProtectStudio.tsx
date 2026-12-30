"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { Droplets, KeyRound, Lock, PenLine, ShieldCheck, Signature, Trash2, Type } from "lucide-react";
import type { ControlProps, ProtectConfig } from "../types";
import { passwordStrength } from "@/lib/pdf/protect";

const WATERMARK_COLORS: { id: NonNullable<ProtectConfig["watermarkColor"]>; label: string; hex: string }[] = [
  { id: "ink", label: "Ink", hex: "#060606" },
  { id: "vermilion", label: "Vermilion", hex: "#E02E2E" },
  { id: "cobalt", label: "Cobalt", hex: "#2327D6" },
  { id: "sage", label: "Sage", hex: "#758A89" },
];

export default function ProtectStudio({ runConfig, setRunConfig }: ControlProps) {
  const protect = runConfig.protect ?? {};
  const sync = (patch: Partial<ProtectConfig>) => setRunConfig({ protect: { ...protect, ...patch } });
  const mode = protect.signatureMode ?? "draw";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const password = protect.password ?? "";
  const strength = passwordStrength(password);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.dataset.ready === "true") return;
    canvas.dataset.ready = "true";
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(rect.width * ratio));
    canvas.height = Math.max(1, Math.round(rect.height * ratio));
    const context = canvas.getContext("2d");
    if (!context) return;
    context.scale(ratio, ratio);
    context.lineWidth = 2.4;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#101418";
  }, [mode]);

  const pointOf = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const clearPad = () => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) {
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.restore();
    }
    sync({ sigImage: "" });
  };

  return (
    <div className="sign-layout">
      <section className="sign-block">
        <div className="sign-block__title">
          <PenLine size={15} aria-hidden="true" /> Signature
        </div>
        <div className="segmented">
          <button
            type="button"
            className="segmented__btn"
            data-active={mode === "draw"}
            onClick={() => sync({ signatureMode: "draw", sigText: "" })}
          >
            <PenLine size={13} aria-hidden="true" /> Draw
          </button>
          <button
            type="button"
            className="segmented__btn"
            data-active={mode === "type"}
            onClick={() => sync({ signatureMode: "type", sigImage: "" })}
          >
            <Type size={13} aria-hidden="true" /> Type
          </button>
        </div>

        {mode === "draw" ? (
          <>
            <div className="sign-pad-wrap">
              <canvas
                ref={canvasRef}
                className="sign-pad"
                aria-label="Draw your signature"
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  drawing.current = true;
                  lastPoint.current = pointOf(event);
                }}
                onPointerMove={(event) => {
                  if (!drawing.current) return;
                  const context = canvasRef.current?.getContext("2d");
                  const next = pointOf(event);
                  if (context && lastPoint.current) {
                    context.beginPath();
                    context.moveTo(lastPoint.current.x, lastPoint.current.y);
                    context.lineTo(next.x, next.y);
                    context.stroke();
                  }
                  lastPoint.current = next;
                }}
                onPointerUp={() => {
                  drawing.current = false;
                  lastPoint.current = null;
                  const canvas = canvasRef.current;
                  if (canvas) sync({ sigImage: canvas.toDataURL("image/png"), sigText: "" });
                }}
                onPointerCancel={() => {
                  drawing.current = false;
                  lastPoint.current = null;
                }}
              />
              {!protect.sigImage ? (
                <span className="sign-pad__placeholder">Sign here with your mouse, finger or stylus</span>
              ) : null}
            </div>
            <div className="ai-row">
              <button type="button" className="btn btn--small" onClick={clearPad}>
                <Trash2 size={13} aria-hidden="true" /> Clear pad
              </button>
              <span className="badge">{protect.sigImage ? "Signature captured" : "No strokes yet"}</span>
            </div>
          </>
        ) : (
          <input
            className="input"
            placeholder="Type your name…"
            value={protect.sigText ?? ""}
            onChange={(event) => sync({ sigText: event.target.value, sigImage: "" })}
            aria-label="Typed signature"
          />
        )}

        <div className="option-field">
          <label className="option-field__label" htmlFor="sig-scope">
            <span className="option-icon" aria-hidden="true">
              <Signature size={14} />
            </span>
            Apply signature to
          </label>
          <select
            id="sig-scope"
            className="select"
            value={protect.sigScope ?? "last"}
            onChange={(event) => sync({ sigScope: event.target.value === "all" ? "all" : "last" })}
          >
            <option value="last">Last page only</option>
            <option value="all">Every page</option>
          </select>
        </div>
      </section>

      <section className="sign-block">
        <div className="sign-block__title">
          <Droplets size={15} aria-hidden="true" /> Watermark
        </div>
        <input
          className="input"
          placeholder="e.g. CONFIDENTIAL"
          value={protect.watermarkText ?? ""}
          onChange={(event) => sync({ watermarkText: event.target.value })}
          aria-label="Watermark text"
        />
        <div className="segmented">
          {WATERMARK_COLORS.map((color) => (
            <button
              key={color.id}
              type="button"
              className="segmented__btn"
              data-active={(protect.watermarkColor ?? "ink") === color.id}
              onClick={() => sync({ watermarkColor: color.id })}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  background: color.hex,
                  border: "1.5px solid #060606",
                  display: "inline-block",
                }}
              />
              {color.label}
            </button>
          ))}
        </div>
        <div className="option-field">
          <span className="option-field__label">Opacity</span>
          <div className="range-row">
            <input
              type="range"
              className="range"
              min={0.04}
              max={0.5}
              step={0.01}
              value={protect.watermarkOpacity ?? 0.16}
              onChange={(event) => sync({ watermarkOpacity: Number(event.target.value) })}
              aria-label="Watermark opacity"
            />
            <span className="range-value num">{Math.round((protect.watermarkOpacity ?? 0.16) * 100)}%</span>
          </div>
        </div>
        <div className="option-field">
          <span className="option-field__label">Size</span>
          <div className="range-row">
            <input
              type="range"
              className="range"
              min={0.5}
              max={2}
              step={0.1}
              value={protect.watermarkSize ?? 1}
              onChange={(event) => sync({ watermarkSize: Number(event.target.value) })}
              aria-label="Watermark size"
            />
            <span className="range-value num">{(protect.watermarkSize ?? 1).toFixed(1)}×</span>
          </div>
        </div>
      </section>

      <section className="sign-block">
        <div className="sign-block__title">
          <KeyRound size={15} aria-hidden="true" /> Vault password
        </div>
        <input
          type="password"
          className="input"
          placeholder="Optional AES-256 password"
          value={password}
          onChange={(event) => sync({ password: event.target.value })}
          autoComplete="new-password"
          aria-label="Password to encrypt the signed PDF"
        />
        <div className="strength" data-score={strength.score}>
          <div className="strength__bars" aria-hidden="true">
            {[0, 1, 2, 3].map((index) => (
              <span key={index} className="strength__bar">
                <i />
              </span>
            ))}
          </div>
          <div className="strength__label">
            <span>{strength.label}</span>
            <span>{password ? strength.hints[0] ?? "Nice and strong" : "Optional"}</span>
          </div>
        </div>
        <p className="field-hint">
          <Lock size={11} style={{ display: "inline", marginRight: 4 }} aria-hidden="true" />
          Leave this blank to sign, watermark and clean the file on your device. Adding a password uses File to PDF&apos;s
          server to encrypt the PDF, so that file is uploaded for processing and can be deleted from the result screen.
        </p>
      </section>

      <section className="sign-block">
        <div className="sign-block__title">
          <ShieldCheck size={15} aria-hidden="true" /> Metadata scrubber
        </div>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={protect.scrub !== false}
            onChange={(event) => sync({ scrub: event.target.checked })}
          />
          Strip author, keywords and hidden metadata
        </label>
        <div className="option-field">
          <label className="option-field__label" htmlFor="meta-title">
            <span className="option-icon" aria-hidden="true">
              <Signature size={14} />
            </span>
            New document title
          </label>
          <input
            id="meta-title"
            className="input"
            placeholder="Defaults to the file name"
            value={protect.title ?? ""}
            onChange={(event) => sync({ title: event.target.value })}
          />
        </div>
        <p className="field-hint">Producer and creator are reset to File to PDF Studio, and author fields are cleared.</p>
      </section>
    </div>
  );
}
