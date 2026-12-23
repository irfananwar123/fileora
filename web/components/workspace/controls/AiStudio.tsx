"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  ListChecks,
  LoaderCircle,
  MessageSquare,
  Sparkles,
  Table,
  Volume2,
} from "lucide-react";
import type { ControlProps } from "../types";
import { extractDocumentPages } from "@/lib/pdf/ai";
import {
  answerQuestion,
  extractActionItems,
  extractTableRows,
  rowsToCsv,
  summarizePages,
} from "@/lib/pdf/summary";
import { getPdfPreview } from "@/lib/pdf/pdfjs";
import { downloadBlob } from "@/lib/client/fileStore";
import type { PageText } from "@/lib/types";

type Tab = "summary" | "chat" | "extract";
type Citation = { page: number; snippet: string };
type ChatMessage = { role: "user" | "bot"; text: string; cites?: Citation[] };

const PROMPTS = [
  "Summarize in 5 bullets",
  "What are the main risks?",
  "Find action items",
  "List key dates and numbers",
];

export default function AiStudio({ tool, files, options, runConfig, setRunConfig }: ControlProps) {
  const file = files[0]?.file;
  const [pages, setPages] = useState<PageText[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("summary");
  const [chatLog, setChatLog] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const chatRef = useRef<HTMLDivElement>(null);

  const sentences = runConfig.aiSentences ?? (Number(options.sentences ?? 5) || 5);
  const hasToolSentences = tool.options.some((option) => option.key === "sentences");

  useEffect(() => {
    let cancelled = false;
    setPages([]);
    setPreviews([]);
    setChatLog([]);
    setLoadError(null);
    if (!file) return;
    setLoading(true);
    void extractDocumentPages(file)
      .then((items) => {
        if (!cancelled) setPages(items);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setLoadError(reason instanceof Error ? reason.message : "This document could not be read.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    if (file.name.toLowerCase().endsWith(".pdf")) {
      void getPdfPreview(file, 10, 520)
        .then((preview) => {
          if (!cancelled) setPreviews(preview.pagePreviews);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [file]);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: "smooth" });
  }, [chatLog]);

  const summary = useMemo(
    () => (pages.length ? summarizePages(pages, sentences, file?.name ?? "document") : null),
    [pages, sentences, file?.name],
  );
  const actionItems = useMemo(() => (pages.length ? extractActionItems(pages) : null), [pages]);
  const tableRows = useMemo(() => (pages.length ? extractTableRows(pages) : []), [pages]);
  const emptyText = pages.length > 0 && pages.every((page) => !page.text.trim());

  const jumpToPage = (page: number) => {
    document.getElementById(`doc-page-${page}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const ask = (text: string) => {
    const value = text.trim();
    if (!value || !pages.length) return;
    const answer = answerQuestion(pages, value);
    setChatLog((log) => [
      ...log,
      { role: "user", text: value },
      { role: "bot", text: answer.text, cites: answer.citations },
    ]);
    setQuestion("");
  };

  const copySummary = async () => {
    if (!summary) return;
    try {
      await navigator.clipboard.writeText(summary.text);
    } catch {
      /* clipboard can be blocked; the text is still on screen */
    }
  };

  const listen = () => {
    if (!summary || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(summary.text);
    utterance.rate = 1.02;
    window.speechSynthesis.speak(utterance);
  };

  const tabs: { id: Tab; label: string; icon: typeof Sparkles }[] = [
    { id: "summary", label: "Summary", icon: Sparkles },
    { id: "chat", label: "Chat", icon: MessageSquare },
    { id: "extract", label: "Extract", icon: ListChecks },
  ];

  return (
    <div className="ai-layout">
      <div className="doc-viewer">
        <div className="doc-viewer__head">
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {file ? file.name : "Document viewer"}
          </span>
          <span className="badge num">{pages.length ? `${pages.length} pages` : "waiting"}</span>
        </div>
        <div className="doc-viewer__body">
          {loading ? (
            <div className="page-loader">
              <LoaderCircle size={16} className="spin" aria-hidden="true" /> Reading pages…
            </div>
          ) : null}
          {loadError ? (
            <div className="notice notice--error">
              <div>{loadError}</div>
            </div>
          ) : null}
          {!loading && !loadError && previews.length
            ? previews.map((src, index) => (
                <div key={index} id={`doc-page-${index + 1}`} className="doc-page">
                  <span className="doc-page__label">Page {index + 1}</span>
                  <img src={src} alt={`Page ${index + 1}`} loading="lazy" />
                </div>
              ))
            : null}
          {!loading && !loadError && !previews.length && pages.length
            ? pages.slice(0, 12).map((page) => (
                <div key={page.page} id={`doc-page-${page.page}`} className="doc-text-page">
                  <div className="doc-text-page__label">Page {page.page}</div>
                  {page.text || "No selectable text on this page."}
                </div>
              ))
            : null}
          {!file ? <div className="page-loader">Add a PDF or text file to start reading.</div> : null}
          {emptyText ? (
            <div className="notice notice--info">
              <div>
                No selectable text found - this looks like a scan. Try the{" "}
                <a href="/tools/ocr-pdf">OCR PDF studio</a> first.
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="ai-panel">
        <div className="ai-tabs" role="tablist" aria-label="AI workspace modes">
          {tabs.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              className="ai-tab"
              data-active={tab === entry.id}
              onClick={() => setTab(entry.id)}
            >
              <entry.icon size={14} aria-hidden="true" />
              {entry.label}
            </button>
          ))}
        </div>

        <div className="ai-body">
          {tab === "summary" ? (
            <>
              <div className="ai-row">
                {!hasToolSentences ? (
                  <>
                    <label className="option-field__label" htmlFor="ai-sentences">
                      Summary length
                    </label>
                    <select
                      id="ai-sentences"
                      className="select"
                      style={{ maxWidth: 170 }}
                      value={String(sentences)}
                      onChange={(event) => setRunConfig({ aiSentences: Number(event.target.value) })}
                    >
                      {[3, 5, 8].map((count) => (
                        <option key={count} value={count}>
                          {count} sentences
                        </option>
                      ))}
                    </select>
                  </>
                ) : (
                  <span className="badge">Uses the Options panel length</span>
                )}
                <button type="button" className="btn btn--small" onClick={() => void copySummary()} disabled={!summary}>
                  <Copy size={13} aria-hidden="true" /> Copy
                </button>
                <button type="button" className="btn btn--small" onClick={listen} disabled={!summary}>
                  <Volume2 size={13} aria-hidden="true" /> Listen
                </button>
              </div>
              {summary ? (
                <div className="summary-box">{summary.text}</div>
              ) : (
                <p className="field-hint">Add a document to see a local summary - no API keys, no uploads.</p>
              )}
              {summary?.citations.length ? (
                <div className="citation-row">
                  {summary.citations.map((citation, index) => (
                    <button
                      key={index}
                      type="button"
                      className="citation"
                      onClick={() => jumpToPage(citation.page)}
                      title={citation.snippet}
                    >
                      p.{citation.page}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="suggestion-row">
                {PROMPTS.slice(0, 2).map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="chip"
                    onClick={() => {
                      setTab("chat");
                      ask(prompt);
                    }}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </>
          ) : null}

          {tab === "chat" ? (
            <div className="chat">
              <div className="chat__log" ref={chatRef}>
                {!chatLog.length ? (
                  <p className="field-hint">
                    Ask anything about this document - every answer cites the pages it came from. Everything runs
                    locally in this tab.
                  </p>
                ) : null}
                {chatLog.map((message, index) => (
                  <div key={index} className={`chat__msg chat__msg--${message.role === "user" ? "user" : "bot"}`}>
                    {message.text}
                    {message.cites?.length ? (
                      <div className="chat__msg-cites">
                        {message.cites.map((citation, citeIndex) => (
                          <button
                            key={citeIndex}
                            type="button"
                            className="citation"
                            onClick={() => jumpToPage(citation.page)}
                            title={citation.snippet}
                          >
                            p.{citation.page}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
              <form
                className="chat__form"
                onSubmit={(event) => {
                  event.preventDefault();
                  ask(question);
                }}
              >
                <input
                  className="input"
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  placeholder={pages.length ? "Ask this document…" : "Add a document first"}
                  aria-label="Ask this document"
                  disabled={!pages.length}
                />
                <button type="submit" className="btn btn--primary" disabled={!pages.length || !question.trim()}>
                  Ask
                </button>
              </form>
              <div className="suggestion-row">
                {PROMPTS.map((prompt) => (
                  <button key={prompt} type="button" className="chip chip--soft" onClick={() => ask(prompt)}>
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {tab === "extract" ? (
            <div className="extract-grid">
              <div className="ai-row">
                <strong className="panel__title">
                  <ListChecks size={15} aria-hidden="true" /> Action items
                </strong>
                <span className="badge num">{actionItems?.lines.length ?? 0}</span>
                {actionItems?.lines.length ? (
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={() =>
                      void downloadBlob(
                        new Blob([actionItems.lines.map((line) => `- ${line}`).join("\n")], {
                          type: "text/plain;charset=utf-8",
                        }),
                        "action-items.txt",
                      )
                    }
                  >
                    Download
                  </button>
                ) : null}
              </div>
              {actionItems?.lines.length ? (
                <ul className="summary-list">
                  {actionItems.lines.slice(0, 12).map((line, index) => (
                    <li key={index}>
                      <Check size={14} aria-hidden="true" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="field-hint">No action items spotted yet.</p>
              )}

              <div className="ai-row">
                <strong className="panel__title">
                  <Table size={15} aria-hidden="true" /> Table-like rows
                </strong>
                <span className="badge num">{tableRows.length}</span>
                {tableRows.length ? (
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={() =>
                      void downloadBlob(new Blob([rowsToCsv(tableRows)], { type: "text/csv;charset=utf-8" }), "tables.csv")
                    }
                  >
                    Table → CSV
                  </button>
                ) : null}
              </div>
              {tableRows.length ? (
                <div className="table-wrap">
                  <table>
                    <tbody>
                      {tableRows.slice(0, 10).map((row, rowIndex) => (
                        <tr key={rowIndex}>
                          {row.slice(0, 6).map((cell, cellIndex) => (
                            <td key={cellIndex}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="field-hint">No table-like rows detected.</p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
