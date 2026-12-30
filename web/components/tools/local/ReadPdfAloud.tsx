"use client";

import { useEffect, useRef, useState } from "react";
import LocalToolLayout from "./LocalToolLayout";
import { baseName, downloadBlob, formatBytes } from "./utils";
import { destroyPdfDocument, loadPdfDocument } from "@/lib/pdf/pdfjs";
import type { Tool } from "@/lib/tools";

type Chunk = { text: string; page: number };

function splitForSpeech(text: string, maxLength = 220): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLength) return [cleaned];
  const parts = cleaned.match(/[^.!?।۔]+[.!?।۔]*\s*/g) ?? [cleaned];
  const out: string[] = [];
  let current = "";
  for (const part of parts) {
    if (current && (current + part).length > maxLength) {
      out.push(current.trim());
      current = part;
    } else {
      current += part;
    }
    while (current.length > maxLength) {
      out.push(current.slice(0, maxLength).trim());
      current = current.slice(maxLength);
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

async function extractChunks(file: File): Promise<Chunk[]> {
  const doc = await loadPdfDocument(await file.arrayBuffer());
  try {
    const pages = doc.numPages as number;
    if (pages > 200) throw new Error(`${file.name} has ${pages} pages. Read PDF Aloud handles up to 200 pages.`);
    const chunks: Chunk[] = [];
    for (let pageNumber = 1; pageNumber <= pages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
        if (typeof item.str !== "string") continue;
        text += item.str;
        text += item.hasEOL ? "\n" : " ";
      }
      for (const part of splitForSpeech(text)) chunks.push({ text: part, page: pageNumber });
    }
    return chunks;
  } finally {
    await destroyPdfDocument(doc);
  }
}

export default function ReadPdfAloud({ tool }: { tool: Tool }) {
  const [file, setFile] = useState<File | null>(null);
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceName, setVoiceName] = useState("");
  const [rate, setRate] = useState(1);
  const [pitch, setPitch] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "reading" | "paused" | "done">("idle");
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [supported, setSupported] = useState(true);
  const indexRef = useRef(0);
  const stopRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      setSupported(false);
      return;
    }
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
      setVoiceName((current) => {
        if (current) return current;
        const preferred =
          list.find((voice) => /^en-IN/i.test(voice.lang)) ||
          list.find((voice) => /^en/i.test(voice.lang)) ||
          list.find((voice) => /^hi/i.test(voice.lang)) ||
          list[0];
        return preferred?.name ?? "";
      });
    };
    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
      window.speechSynthesis.cancel();
    };
  }, []);

  const stop = () => {
    stopRef.current = true;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setStatus("idle");
    setCurrentIndex(-1);
  };

  const reset = () => {
    stop();
    setFile(null);
    setChunks([]);
    setError(null);
    setStatus("idle");
    if (inputRef.current) inputRef.current.value = "";
  };

  const loadFile = async (next: File | null) => {
    reset();
    if (!next) return;
    const lower = next.name.toLowerCase();
    if (!lower.endsWith(".pdf") && next.type !== "application/pdf") {
      setError("Choose a PDF file.");
      return;
    }
    setFile(next);
    setBusy(true);
    try {
      const extracted = await extractChunks(next);
      if (!extracted.length) {
        throw new Error(
          "No selectable text was found in this PDF. If it is a scanned image, run OCR first, then read the searchable PDF.",
        );
      }
      setChunks(extracted);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That PDF could not be read.");
      setFile(null);
      setChunks([]);
    } finally {
      setBusy(false);
    }
  };

  const speakFrom = (startIndex: number) => {
    if (!supported) {
      setError("This browser does not support reading text aloud. Try Chrome, Edge or Safari.");
      return;
    }
    if (!chunks.length) return;
    window.speechSynthesis.cancel();
    stopRef.current = false;
    indexRef.current = startIndex;
    setStatus("reading");
    setCurrentIndex(startIndex);

    const speakNext = () => {
      if (stopRef.current) return;
      const index = indexRef.current;
      if (index >= chunks.length) {
        setStatus("done");
        setCurrentIndex(-1);
        return;
      }
      setCurrentIndex(index);
      const utterance = new SpeechSynthesisUtterance(chunks[index].text);
      const voice = voices.find((item) => item.name === voiceName);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      }
      utterance.rate = rate;
      utterance.pitch = pitch;
      utterance.onend = () => {
        if (stopRef.current) return;
        indexRef.current = index + 1;
        speakNext();
      };
      utterance.onerror = (event) => {
        if (stopRef.current) return;
        if ((event as SpeechSynthesisErrorEvent).error === "interrupted" || (event as SpeechSynthesisErrorEvent).error === "canceled") return;
        setError("Reading stopped because the browser voice failed. Try another voice.");
        setStatus("idle");
      };
      window.speechSynthesis.speak(utterance);
    };
    speakNext();
  };

  const pause = () => {
    window.speechSynthesis.pause();
    setStatus("paused");
  };

  const resume = () => {
    window.speechSynthesis.resume();
    setStatus("reading");
  };

  const fullText = chunks.map((chunk) => chunk.text).join("\n\n");
  const currentChunk = currentIndex >= 0 ? chunks[currentIndex] : null;

  return (
    <LocalToolLayout tool={tool} wide>
      <div className="ft-local__card">
        <h2>1. Choose a PDF to read aloud</h2>
        <p className="ft-note">
          Text is extracted in this browser and spoken using your device’s built-in voice. The PDF is not uploaded.
        </p>
        <label className="ft-drop">
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,application/pdf"
            onChange={(event) => void loadFile(event.target.files?.[0] ?? null)}
          />
          <strong>{file ? "Choose a different PDF" : "Tap to choose a PDF"}</strong>
          <span>
            {file ? `${file.name} · ${formatBytes(file.size)}${chunks.length ? ` · ${chunks.length} passages` : ""}` : "PDF with selectable text"}
          </span>
        </label>
        {busy ? <p className="ft-note" style={{ marginTop: 12 }}>Reading text from the PDF…</p> : null}
        {error ? <p className="ft-error" role="alert" style={{ marginTop: 14 }}>{error}</p> : null}
        {!supported ? (
          <p className="ft-error" style={{ marginTop: 14 }}>
            This browser does not support speech synthesis. Try the latest Chrome, Edge or Safari.
          </p>
        ) : null}
      </div>

      {chunks.length ? (
        <>
          <div className="ft-local__card">
            <h2>2. Voice and speed</h2>
            <div className="ft-form-grid">
              <label className="ft-field">
                Voice ({voices.length} available on this device)
                <select value={voiceName} onChange={(event) => setVoiceName(event.target.value)}>
                  {voices.length ? (
                    voices.map((voice) => (
                      <option key={`${voice.name}-${voice.lang}`} value={voice.name}>
                        {voice.name} — {voice.lang}
                      </option>
                    ))
                  ) : (
                    <option value="">Default browser voice</option>
                  )}
                </select>
              </label>
              <div className="ft-row">
                <label className="ft-field">
                  Speed: {rate.toFixed(1)}×
                  <input
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.1}
                    value={rate}
                    onChange={(event) => setRate(Number(event.target.value))}
                    style={{ padding: 0, minHeight: 30 }}
                  />
                </label>
                <label className="ft-field">
                  Pitch: {pitch.toFixed(1)}
                  <input
                    type="range"
                    min={0.5}
                    max={1.5}
                    step={0.1}
                    value={pitch}
                    onChange={(event) => setPitch(Number(event.target.value))}
                    style={{ padding: 0, minHeight: 30 }}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="ft-local__card">
            <h2>3. Listen</h2>
            <div className="ft-actions">
              {status === "idle" || status === "done" ? (
                <button type="button" className="ft-btn ft-btn--primary" onClick={() => speakFrom(0)} disabled={!supported}>
                  {status === "done" ? "Read again" : "Read aloud"}
                </button>
              ) : null}
              {status === "reading" ? (
                <button type="button" className="ft-btn ft-btn--primary" onClick={pause}>
                  Pause
                </button>
              ) : null}
              {status === "paused" ? (
                <button type="button" className="ft-btn ft-btn--primary" onClick={resume}>
                  Resume
                </button>
              ) : null}
              {status === "reading" || status === "paused" ? (
                <button type="button" className="ft-btn ft-btn--secondary" onClick={stop}>
                  Stop
                </button>
              ) : null}
              <button
                type="button"
                className="ft-btn ft-btn--secondary"
                onClick={() => downloadBlob(new Blob([fullText], { type: "text/plain;charset=utf-8" }), `${baseName(file?.name ?? "document")}-text.txt`)}
              >
                Download extracted text
              </button>
              <button type="button" className="ft-btn ft-btn--ghost" onClick={reset}>
                Clear
              </button>
            </div>

            {currentChunk ? (
              <div className="ft-result-box" aria-live="polite">
                <h3>
                  {status === "paused" ? "Paused" : "Now reading"} · passage {currentIndex + 1} of {chunks.length} · page {currentChunk.page}
                </h3>
                <p style={{ margin: 0 }}>{currentChunk.text}</p>
                <div className="ft-progress" aria-hidden="true">
                  <span style={{ width: `${Math.round(((currentIndex + 1) / chunks.length) * 100)}%` }} />
                </div>
              </div>
            ) : null}

            <div
              className="ft-diff"
              style={{ marginTop: 16, fontFamily: "inherit", fontSize: 14.5, lineHeight: 1.65, padding: "8px 0" }}
              aria-label="Extracted text"
            >
              {chunks.map((chunk, index) => (
                <div
                  key={index}
                  className={`ft-diff__line${index === currentIndex ? " ft-diff__line--add" : ""}`}
                  style={{ gap: 12 }}
                >
                  <span className="ft-diff__tag" style={{ width: 34, color: "#8a93a3", fontWeight: 600 }}>
                    p{chunk.page}
                  </span>
                  <span>{chunk.text}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </LocalToolLayout>
  );
}
