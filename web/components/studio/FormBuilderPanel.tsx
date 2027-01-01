"use client";

import { useMemo } from "react";
import { Plus, Trash2, Type } from "lucide-react";
import { downloadBlob } from "@/lib/client/fileStore";

export type FormFieldType =
  | "text"
  | "multiline"
  | "checkbox"
  | "radio"
  | "dropdown"
  | "date"
  | "signature";

export type FormField = {
  id: string;
  name: string;
  label: string;
  type: FormFieldType;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  required: boolean;
  choices?: string[];
  value?: string;
};

const FIELD_DEFAULTS: Record<FormFieldType, { w: number; h: number }> = {
  text: { w: 0.34, h: 0.052 },
  multiline: { w: 0.36, h: 0.1 },
  checkbox: { w: 0.055, h: 0.055 },
  radio: { w: 0.055, h: 0.055 },
  dropdown: { w: 0.34, h: 0.055 },
  date: { w: 0.2, h: 0.055 },
  signature: { w: 0.32, h: 0.11 },
};

const TYPE_LABELS: Record<FormFieldType, string> = {
  text: "Text Input",
  multiline: "Multiline Box",
  checkbox: "Checkbox",
  radio: "Radio Group",
  dropdown: "Dropdown List",
  date: "Date Picker",
  signature: "Signature Box",
};

const PALETTE: FormFieldType[] = [
  "text",
  "multiline",
  "checkbox",
  "radio",
  "dropdown",
  "date",
  "signature",
];

function snap(value: number, grid = 0.02): number {
  return Math.min(1, Math.max(0, Math.round(value / grid) * grid));
}

export function parseFields(raw: string): FormField[] {
  try {
    const parsed = JSON.parse(raw || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((field): field is Record<string, unknown> =>
        Boolean(field && typeof field === "object"),
      )
      .map((field, index) => {
        const type = (
          FIELD_DEFAULTS[field.type as FormFieldType] ? field.type : "text"
        ) as FormFieldType;
        const defaults = FIELD_DEFAULTS[type];
        return {
          id: String(field.id || `field_${index + 1}`),
          name: String(field.name || field.id || `field_${index + 1}`),
          label: String(field.label || field.name || `Field ${index + 1}`),
          type,
          page: Math.max(1, Number(field.page) || 1),
          x: snap(Number(field.x) || 0.12),
          y: snap(Number(field.y) || 0.16),
          w: snap(Number(field.w) || defaults.w, 0.01),
          h: snap(Number(field.h) || defaults.h, 0.01),
          required: Boolean(field.required),
          choices: Array.isArray(field.choices)
            ? field.choices.map((choice) => String(choice))
            : [],
          value:
            field.value === undefined || field.value === null
              ? ""
              : String(field.value),
        };
      });
  } catch {
    return [];
  }
}

export function snapField(value: number, grid = 0.02): number {
  return Math.min(1, Math.max(0, Math.round(value / grid) * grid));
}

export default function FormBuilderPanel({
  options,
  setOption,
  selectedPage,
  pageCount,
  disabled,
}: {
  options: Record<string, string>;
  setOption: (key: string, value: string) => void;
  selectedPage: number;
  pageCount: number;
  disabled?: boolean;
}) {
  const fields = useMemo(
    () => parseFields(options.fields_json || "[]"),
    [options.fields_json],
  );

  const commit = (next: FormField[]) =>
    setOption("fields_json", JSON.stringify(next));

  const addField = (type: FormFieldType) => {
    if (disabled) return;
    const index = fields.length + 1;
    const field: FormField = {
      id: `field_${index}`,
      name: `field_${index}`,
      label: `${TYPE_LABELS[type]} ${index}`,
      type,
      page: selectedPage,
      x: snap(0.12),
      y: snap(Math.min(0.9, 0.14 + ((index - 1) % 9) * 0.07)),
      w: FIELD_DEFAULTS[type].w,
      h: FIELD_DEFAULTS[type].h,
      required: false,
      choices:
        type === "dropdown"
          ? ["Option 1", "Option 2"]
          : type === "radio"
            ? ["Option 1", "Option 2"]
            : [],
      value: "",
    };
    commit([...fields, field]);
  };

  const updateField = (id: string, patch: Partial<FormField>) => {
    commit(
      fields.map((field) => (field.id === id ? { ...field, ...patch } : field)),
    );
  };

  const removeField = (id: string) =>
    commit(fields.filter((field) => field.id !== id));

  const clearFields = () => commit([]);

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(fields, null, 2)], {
      type: "application/json",
    });
    void downloadBlob(blob, "pdf-form-fields.json");
  };

  return (
    <div className="form-builder">
      <div className="form-builder__head">
        <div>
          <p className="form-builder__kicker">Drag &amp; drop AcroForm</p>
          <h4 className="form-builder__title">
            Build a fillable {pageCount > 1 ? "document" : "page"}
          </h4>
        </div>
        <button
          type="button"
          className="btn btn--small btn--ghost"
          onClick={downloadJson}
          disabled={!fields.length}
        >
          Export JSON
        </button>
      </div>

      <div className="form-palette" role="group" aria-label="Add form field">
        {PALETTE.map((type) => (
          <button
            key={type}
            type="button"
            className="form-palette__btn"
            disabled={disabled}
            onClick={() => addField(type)}
          >
            <Type size={14} aria-hidden="true" /> {TYPE_LABELS[type]}
          </button>
        ))}
      </div>

      <p className="form-builder__hint">
        Click a field type to place it on page {selectedPage}. Then drag the
        field on the canvas to position it and use the handles to resize it.
        Snap grid: 2% (about 4 mm on A4).
      </p>

      {fields.length ? (
        <>
          <div className="form-fields" role="list">
            {fields.map((field, index) => (
              <div
                key={field.id}
                className={`form-field-row${field.page === selectedPage ? "" : " is-other-page"}`}
              >
                <div className="form-field-row__top">
                  <span className="form-field-row__type">
                    {TYPE_LABELS[field.type]}
                  </span>
                  <span className="num form-field-row__page">
                    p.{field.page}
                  </span>
                  <button
                    type="button"
                    className="form-field-row__remove"
                    aria-label={`Remove ${field.label}`}
                    onClick={() => removeField(field.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <label className="form-field-row__field">
                  <span>Field name</span>
                  <input
                    value={field.name}
                    onChange={(event) =>
                      updateField(field.id, { name: event.target.value })
                    }
                  />
                </label>
                <label className="form-field-row__field">
                  <span>Label</span>
                  <input
                    value={field.label}
                    onChange={(event) =>
                      updateField(field.id, { label: event.target.value })
                    }
                  />
                </label>
                <div className="form-field-row__row">
                  <label className="form-field-row__field">
                    <span>Page</span>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, pageCount)}
                      value={field.page}
                      onChange={(event) =>
                        updateField(field.id, {
                          page: Math.max(1, Number(event.target.value) || 1),
                        })
                      }
                    />
                  </label>
                  <label className="form-field-row__check">
                    <input
                      type="checkbox"
                      checked={field.required}
                      onChange={(event) =>
                        updateField(field.id, {
                          required: event.target.checked,
                        })
                      }
                    />
                    Required
                  </label>
                </div>
                {field.type === "dropdown" || field.type === "radio" ? (
                  <label className="form-field-row__field">
                    <span>Choices (comma separated)</span>
                    <input
                      value={(field.choices || []).join(", ")}
                      onChange={(event) =>
                        updateField(field.id, {
                          choices: event.target.value
                            .split(",")
                            .map((choice) => choice.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  </label>
                ) : null}
                <div className="form-field-row__coords num">
                  x {Math.round(field.x * 100)}% · y {Math.round(field.y * 100)}
                  % · {Math.round(field.w * 100)}×{Math.round(field.h * 100)}%
                </div>
              </div>
            ))}
          </div>
          <div className="form-builder__foot">
            <button
              type="button"
              className="btn btn--small btn--ghost"
              onClick={clearFields}
              disabled={!fields.length}
            >
              Clear all fields
            </button>
            <span className="num">
              {fields.length} field{fields.length === 1 ? "" : "s"}
            </span>
          </div>
        </>
      ) : (
        <div className="form-builder__empty">
          <Plus size={20} aria-hidden="true" />
          <strong>No fields yet</strong>
          <p>
            Pick a field type above, then drag it onto the page. Every field
            gets a unique ID, a required toggle and a snap-to-grid position.
          </p>
        </div>
      )}
    </div>
  );
}
