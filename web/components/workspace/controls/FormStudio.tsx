"use client";

import { useEffect, useState } from "react";
import { FileInput, LoaderCircle, Lock, Signature } from "lucide-react";
import type { ControlProps } from "../types";
import { readPdfForm, type PdfFormField } from "@/lib/pdf/engine";

export default function FormStudio({ files, runConfig, setRunConfig }: ControlProps) {
  const file = files[0]?.file;
  const [fields, setFields] = useState<PdfFormField[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const values = runConfig.formValues ?? {};

  useEffect(() => {
    let cancelled = false;
    setFields([]);
    setError(null);
    if (!file) return;
    setLoading(true);
    void readPdfForm(file)
      .then((data) => {
        if (!cancelled) setFields(data.fields);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "This form could not be read.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  const update = (name: string, value: string | boolean | string[]) => {
    setRunConfig({ formValues: { ...values, [name]: value } });
  };

  if (!file) return null;

  if (loading) {
    return (
      <div className="page-loader">
        <LoaderCircle size={16} className="spin" aria-hidden="true" /> Detecting form fields…
      </div>
    );
  }

  if (error) {
    return (
      <div className="notice notice--error">
        <div>{error}</div>
      </div>
    );
  }

  if (!fields.length) {
    return (
      <div className="notice notice--info">
        <FileInput size={16} aria-hidden="true" />
        <div>
          This PDF has no fillable AcroForm fields. You can still sign or annotate it with{" "}
          <a href="/tools/protect-sign">Protect &amp; Sign</a>.
        </div>
      </div>
    );
  }

  return (
    <div className="sign-layout">
      <section className="sign-block">
        <div className="sign-block__title">
          <FileInput size={15} aria-hidden="true" /> Detected fields <span className="badge num">{fields.length}</span>
        </div>
        <div className="options-grid">
          {fields.map((field) => {
            const id = `form-field-${field.name.replace(/\W+/g, "-")}`;
            const value = values[field.name];
            if (field.type === "checkbox") {
              const checked = typeof value === "boolean" ? value : Boolean(field.value);
              return (
                <label key={field.name} className="toggle-row">
                  <input type="checkbox" checked={checked} onChange={(event) => update(field.name, event.target.checked)} />
                  {field.name}
                </label>
              );
            }
            if (field.type === "radio" || field.type === "dropdown" || field.type === "optionlist") {
              const current = typeof value === "string" ? value : Array.isArray(field.value) ? field.value[0] ?? "" : String(field.value ?? "");
              return (
                <div className="option-field" key={field.name}>
                  <label className="option-field__label" htmlFor={id}>
                    <span className="option-icon" aria-hidden="true">
                      <Signature size={14} />
                    </span>
                    {field.name}
                  </label>
                  <select id={id} className="select" value={current} onChange={(event) => update(field.name, event.target.value)}>
                    <option value="">- choose -</option>
                    {(field.options ?? []).map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>
              );
            }
            if (field.type === "text") {
              const text = typeof value === "string" ? value : String(field.value ?? "");
              return (
                <div className="option-field" key={field.name} style={field.multiline ? { gridColumn: "1 / -1" } : undefined}>
                  <label className="option-field__label" htmlFor={id}>
                    <span className="option-icon" aria-hidden="true">
                      <Signature size={14} />
                    </span>
                    {field.name}
                  </label>
                  {field.multiline ? (
                    <textarea id={id} className="textarea" value={text} onChange={(event) => update(field.name, event.target.value)} />
                  ) : (
                    <input id={id} className="input" value={text} onChange={(event) => update(field.name, event.target.value)} />
                  )}
                </div>
              );
            }
            return (
              <div className="option-field" key={field.name}>
                <span className="option-field__label">{field.name}</span>
                <span className="badge">Unsupported field type</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="sign-block">
        <div className="sign-block__title">
          <Lock size={15} aria-hidden="true" /> Output
        </div>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={runConfig.formFlatten !== false}
            onChange={(event) => setRunConfig({ formFlatten: event.target.checked })}
          />
          Flatten into a non-editable PDF
        </label>
        <p className="field-hint">
          Filled values never leave this browser. Flattening removes the form fields so the final PDF cannot be
          edited.
        </p>
      </section>
    </div>
  );
}
