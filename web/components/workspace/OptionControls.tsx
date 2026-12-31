"use client";

import { RotateCcw } from "lucide-react";
import type { Tool } from "@/lib/tools";
import ToolGlyph from "@/components/ui/ToolGlyph";

export default function OptionControls({
  tool,
  options,
  setOption,
}: {
  tool: Tool;
  options: Record<string, string>;
  setOption: (key: string, value: string) => void;
}) {
  const visible = tool.options.filter((option) => option.type !== "hidden");
  if (!visible.length) return null;
  const defaults: Record<string, string> = {};
  for (const option of visible) defaults[option.key] = option.default ?? option.value ?? "";
  const dirty = visible.some((option) => (options[option.key] ?? "") !== defaults[option.key]);

  return (
    <div className="options-controls">
    <div className="options-grid">
      {visible.map((option) => {
        const value = options[option.key] ?? "";
        const id = `option-${tool.id}-${option.key}`;
        const common = {
          id,
          "data-option-key": option.key,
          "aria-label": option.label,
        };
        return (
          <div className="option-field" key={option.key}>
            <label className="option-field__label" htmlFor={id}>
              <span className="option-icon" aria-hidden="true">
                <ToolGlyph toolId={tool.id} category={tool.category} size={14} />
              </span>
              {option.label}
            </label>
            {option.type === "select" ? (
              <select
                {...common}
                className="select"
                value={value}
                onChange={(event) => setOption(option.key, event.target.value)}
              >
                {option.choices?.map(([choiceValue, choiceLabel]) => (
                  <option key={choiceValue} value={choiceValue}>
                    {choiceLabel}
                  </option>
                ))}
              </select>
            ) : option.type === "password" ? (
              <input
                {...common}
                type="password"
                className="input"
                value={value}
                placeholder={option.placeholder}
                autoComplete="new-password"
                onChange={(event) => setOption(option.key, event.target.value)}
              />
            ) : option.type === "range" ? (
              <div className="range-row">
                <input
                  {...common}
                  type="range"
                  className="range"
                  min={option.min ?? 0}
                  max={option.max ?? 100}
                  step={option.step ?? 1}
                  value={value}
                  onChange={(event) => setOption(option.key, event.target.value)}
                />
                <span className="range-value num">{value}</span>
              </div>
            ) : (
              <input
                {...common}
                type={option.type === "number" ? "number" : "text"}
                className="input"
                value={value}
                placeholder={option.placeholder}
                min={option.min}
                max={option.max}
                step={option.step}
                onChange={(event) => setOption(option.key, event.target.value)}
              />
            )}
          </div>
        );
      })}
    </div>
    {dirty ? (
      <div className="options-reset-row">
        <button
          type="button"
          className="btn btn--small btn--ghost options-reset-row__btn"
          onClick={() => {
            for (const option of visible) setOption(option.key, defaults[option.key]);
          }}
        >
          <RotateCcw size={12} aria-hidden="true" /> Reset to defaults
        </button>
      </div>
    ) : null}
    </div>
  );
}
