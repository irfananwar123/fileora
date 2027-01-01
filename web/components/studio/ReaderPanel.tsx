"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Check, Download, Highlighter, Lock, Plus, Trash2 } from "lucide-react";
import { downloadBlob } from "@/lib/client/fileStore";

export type ReaderNote = {
  id: string;
  page: number;
  text: string;
  quote: string;
  color: string;
  at: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

type ReaderPanelProps = {
  doc: any | null;
  pageNumber: number;
  pageWidthPt: number | null;
  pageHeightPt: number | null;
  options: Record<string, string>;
  setOption: (key: string, value: string) => void;
  onRun: () => void;
  locked: boolean;
  sourceName?: string;
};

const COLORS = [
  { id: "yellow", value: "#FDE68A", label: "Yellow" },
  { id: "emerald", value: "#A7F3D0", label: "Emerald" },
  { id: "cobalt", value: "#BFDBFE", label: "Cobalt" },
  { id: "coral", value: "#FBCFE8", label: "Coral" },
] as const;

const THEMES = {
  paper: {
    id: "paper",
    label: "Paper Cream",
    background: "#F5F0E6",
    color: "#24201A",
    soft: "#EAE2D2",
    border: "#D9CFBA",
  },
  white: {
    id: "white",
    label: "Crisp White",
    background: "#FFFFFF",
    color: "#172033",
    soft: "#F1F5F9",
    border: "#DCE4EE",
  },
  slate: {
    id: "slate",
    label: "Night Slate",
    background: "#101828",
    color: "#E7EDF7",
    soft: "#1B2437",
    border: "#303C55",
  },
} as const;

type ThemeId = keyof typeof THEMES;

function parseNotes(raw: string): ReaderNote[] {
  try {
    const parsed = JSON.parse(raw || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((note): note is ReaderNote =>
        Boolean(note && typeof note === "object"),
      )
      .map((note, index) => ({
        ...note,
        id: String(
          note.id || `note-${index}-${Math.random().toString(36).slice(2, 7)}`,
        ),
        page: Math.max(1, Number(note.page) || 1),
        text: String(note.text || ""),
        quote: String(note.quote || ""),
        color: String(note.color || "#FDE68A"),
        at: String(note.at || ""),
        x: Number(note.x) || 0.1,
        y: Number(note.y) || 0.1,
        w: Number(note.w) || 0.3,
        h: Number(note.h) || 0.03,
      }));
  } catch {
    return [];
  }
}

function stringifyNotes(notes: ReaderNote[]): string {
  return JSON.stringify(notes);
}

function downloadText(content: string, filename: string, type: string) {
  const blob = new Blob([content], { type: `${type};charset=utf-8` });
  void downloadBlob(blob, filename);
}

export default function ReaderPanel({
  doc,
  pageNumber,
  pageWidthPt,
  pageHeightPt,
  options,
  setOption,
  onRun,
  locked,
  sourceName = "document",
}: ReaderPanelProps) {
  const [tab, setTab] = useState<"text" | "notes">("text");
  const [text, setText] = useState("");
  const [loadingText, setLoadingText] = useState(false);
  const [pending, setPending] = useState<{
    quote: string;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [noteText, setNoteText] = useState("");
  const [activeColor, setActiveColor] = useState<string>(COLORS[0].value);
  const textRef = useRef<HTMLDivElement | null>(null);
  const notes = useMemo(
    () => parseNotes(options.notes_json || "[]"),
    [options.notes_json],
  );
  const theme =
    THEMES[String(options.theme || "paper") as ThemeId] ?? THEMES.paper;

  useEffect(() => {
    if (!doc || !pageNumber) return;
    let cancelled = false;
    setLoadingText(true);
    const read = async () => {
      try {
        const page = await doc.getPage(pageNumber);
        const content = await page.getTextContent();
        if (cancelled) return;
        const lines: string[] = [];
        let lastY: number | null = null;
        for (const item of content.items as Array<{
          str?: string;
          transform?: number[];
        }>) {
          if (typeof item.str !== "string") continue;
          const y = item.transform?.[5] ?? 0;
          if (lastY !== null && Math.abs(lastY - y) > 2) lines.push("");
          lines.push(item.str);
          lastY = y;
        }
        if (!cancelled)
          setText(
            lines
              .join("\n")
              .replace(/\n{3,}/g, "\n\n")
              .trim(),
          );
      } catch {
        if (!cancelled)
          setText(
            "This page has no extractable text layer. It may be a scanned image.",
          );
      }
    };
    void read();
    return () => {
      cancelled = true;
    };
  }, [doc, pageNumber]);

  const captureSelection = () => {
    const selection = window.getSelection();
    const root = textRef.current;
    if (!selection || selection.isCollapsed || !root) return;
    const anchor = selection.anchorNode;
    if (!anchor || !root.contains(anchor)) return;
    const range = selection.getRangeAt(0);
    const quote = range.toString().replace(/\s+/g, " ").trim();
    if (!quote) return;
    const rects = Array.from(range.getClientRects()).filter(
      (rect) => rect.width > 0 && rect.height > 0,
    );
    const box = root.getBoundingClientRect();
    if (!rects.length || !box.width || !box.height) return;
    const left = Math.min(...rects.map((rect) => rect.left));
    const top = Math.min(...rects.map((rect) => rect.top));
    const right = Math.max(...rects.map((rect) => rect.right));
    const bottom = Math.max(...rects.map((rect) => rect.bottom));
    setPending({
      quote,
      x: Math.min(1, Math.max(0, (left - box.left) / box.width)),
      y: Math.min(1, Math.max(0, (top - box.top) / box.height)),
      w: Math.min(1, Math.max(0.02, (right - left) / box.width)),
      h: Math.min(1, Math.max(0.01, (bottom - top) / box.height)),
    });
    setNoteText("");
  };

  const addNote = () => {
    if (!pending || !noteText.trim()) return;
    const note: ReaderNote = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      page: pageNumber,
      text: noteText.trim(),
      quote: pending.quote,
      color: activeColor,
      at: new Date().toLocaleString(),
      x: pending.x,
      y: pending.y,
      w: pending.w,
      h: pending.h,
    };
    setOption("notes_json", stringifyNotes([...notes, note]));
    setPending(null);
    setNoteText("");
  };

  const removeNote = (id: string) => {
    setOption(
      "notes_json",
      stringifyNotes(notes.filter((note) => note.id !== id)),
    );
  };

  const exportMarkdown = () => {
    const lines = [`# Notes for ${sourceName}`, ""];
    if (!notes.length) lines.push("_No notes yet._");
    notes.forEach((note, index) => {
      lines.push(`## Note ${index + 1} — page ${note.page}`);
      lines.push(`- Time: ${note.at}`);
      if (note.quote) lines.push(`- Highlight: ${note.quote}`);
      if (note.text) lines.push(`- Note: ${note.text}`);
      lines.push("");
    });
    downloadText(lines.join("\n"), `notes-${pageNumber}.md`, "text/markdown");
  };

  const chooseExport = (format: "markdown" | "docx" | "annotated_pdf") => {
    if (format === "markdown") {
      exportMarkdown();
      return;
    }
    if (locked) return;
    setOption("export_format", format);
    onRun();
  };

  const pageLabel =
    pageWidthPt && pageHeightPt
      ? `${Math.round((pageWidthPt / 72) * 25.4)} × ${Math.round((pageHeightPt / 72) * 25.4)} mm`
      : "—";

  return (
    <div
      className="reader-panel"
      data-reader-theme={theme.id}
      style={
        {
          "--reader-bg": theme.background,
          "--reader-fg": theme.color,
          "--reader-soft": theme.soft,
          "--reader-border": theme.border,
        } as CSSProperties
      }
    >
      <div className="reader-panel__head">
        <div>
          <p className="reader-panel__kicker">Distraction-free reader</p>
          <h4 className="reader-panel__title">
            Page {pageNumber} · {pageLabel}
          </h4>
        </div>
        <div
          className="reader-panel__theme-row"
          role="group"
          aria-label="Reader theme"
        >
          {(Object.keys(THEMES) as ThemeId[]).map((id) => (
            <button
              key={id}
              type="button"
              className={`reader-swatch${String(options.theme || "paper") === id ? " is-active" : ""}`}
              style={{
                background: THEMES[id].background,
                color: THEMES[id].color,
                borderColor: THEMES[id].border,
              }}
              aria-label={THEMES[id].label}
              aria-pressed={String(options.theme || "paper") === id}
              onClick={() => setOption("theme", id)}
              title={THEMES[id].label}
            >
              {String(options.theme || "paper") === id ? (
                <Check size={13} />
              ) : null}
            </button>
          ))}
        </div>
      </div>

      <div className="reader-tabs" role="tablist" aria-label="Reader views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "text"}
          className={`reader-tab${tab === "text" ? " is-active" : ""}`}
          onClick={() => setTab("text")}
        >
          <Highlighter size={14} aria-hidden="true" /> Text layer
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "notes"}
          className={`reader-tab${tab === "notes" ? " is-active" : ""}`}
          onClick={() => setTab("notes")}
        >
          Margin notes{" "}
          {notes.length ? (
            <span className="reader-count">{notes.length}</span>
          ) : null}
        </button>
      </div>

      {tab === "text" ? (
        <div className="reader-text-pane">
          <div
            ref={textRef}
            className="reader-text"
            onMouseUp={captureSelection}
            onKeyUp={(event) => {
              if (event.key === "Escape") setPending(null);
            }}
          >
            {loadingText ? (
              <span className="reader-text__status">Reading text layer…</span>
            ) : text ? (
              <>{text}</>
            ) : (
              <span className="reader-text__status">
                No text layer on this page.
              </span>
            )}
          </div>
          <p className="reader-hint">
            Select any real PDF text to attach a margin note. Highlights are
            page-anchored and exported with your notes.
          </p>
        </div>
      ) : (
        <div className="reader-notes-pane">
          {pending ? (
            <div className="note-composer">
              <div className="note-composer__quote">
                “{pending.quote.slice(0, 240)}
                {pending.quote.length > 240 ? "…" : ""}”
              </div>
              <textarea
                value={noteText}
                onChange={(event) => setNoteText(event.target.value)}
                placeholder="Write your margin note…"
                rows={3}
                autoFocus
              />
              <div className="note-composer__foot">
                <div
                  className="note-composer__colors"
                  role="group"
                  aria-label="Highlight color"
                >
                  {COLORS.map((color) => (
                    <button
                      key={color.value}
                      type="button"
                      className={`note-swatch${activeColor === color.value ? " is-active" : ""}`}
                      style={{ background: color.value }}
                      aria-label={color.label}
                      aria-pressed={activeColor === color.value}
                      onClick={() => setActiveColor(color.value)}
                    />
                  ))}
                </div>
                <div className="note-composer__actions">
                  <button
                    type="button"
                    className="btn btn--small btn--ghost"
                    onClick={() => setPending(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn--small"
                    disabled={!noteText.trim()}
                    onClick={addNote}
                  >
                    <Plus size={13} /> Add note
                  </button>
                </div>
              </div>
            </div>
          ) : null}
          {notes.length ? (
            <ul className="note-list">
              {notes.map((note) => (
                <li key={note.id} className="note-item">
                  <span
                    className="note-item__color"
                    style={{ background: note.color }}
                    aria-hidden="true"
                  />
                  <div className="note-item__body">
                    <div className="note-item__meta">
                      Page {note.page} · {note.at}
                    </div>
                    {note.quote ? (
                      <blockquote className="note-item__quote">
                        “{note.quote}”
                      </blockquote>
                    ) : null}
                    {note.text ? <p>{note.text}</p> : null}
                  </div>
                  <button
                    type="button"
                    className="note-item__remove"
                    aria-label={`Delete note on page ${note.page}`}
                    onClick={() => removeNote(note.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="reader-empty">
              <Highlighter size={22} aria-hidden="true" />
              <strong>No margin notes yet</strong>
              <p>
                Select text in the text layer, then write a note. Everything
                stays in this browser until you export.
              </p>
            </div>
          )}
        </div>
      )}

      <div className="reader-export">
        <button
          type="button"
          className="btn btn--small"
          onClick={() => chooseExport("markdown")}
        >
          <Download size={14} /> Export Markdown
        </button>
        <button
          type="button"
          className="btn btn--small"
          disabled={locked}
          onClick={() => chooseExport("docx")}
        >
          <Download size={14} /> Export Word
        </button>
        <button
          type="button"
          className="btn btn--small"
          disabled={locked}
          onClick={() => chooseExport("annotated_pdf")}
        >
          <Download size={14} /> Annotated PDF
        </button>
        {locked ? (
          <span className="reader-lock">
            <Lock size={13} /> Word/PDF export needs PLUS
          </span>
        ) : null}
      </div>
    </div>
  );
}
