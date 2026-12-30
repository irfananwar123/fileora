"use client";

import { useEffect, useRef, useState } from "react";
import BrandIcon from "@/components/brand/BrandIcon";
import ToolExplorer from "./ToolExplorer";

const QUICK = [
  { q: "merge", label: "Merge PDF" },
  { q: "compress", label: "Compress PDF" },
  { q: "exam photo", label: "Exam photo" },
  { q: "passport", label: "Passport photo" },
  { q: "aadhaar", label: "Aadhaar mask" },
  { q: "hindi urdu", label: "Hindi & Urdu OCR" },
];

export default function HomePage() {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName || "";
      if (event.key === "/" && document.activeElement !== inputRef.current && !/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) {
        event.preventDefault();
        inputRef.current?.focus();
      }
      if (event.key === "Escape" && document.activeElement === inputRef.current) {
        setQuery("");
        inputRef.current?.blur();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const pickQuick = (value: string) => {
    setQuery(value);
    document.getElementById("tools")?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 250);
  };

  return (
    <div className="ft-home">
      <section className="ft-hero" aria-labelledby="hero-title">
        <div className="ft-container ft-hero-inner">
          <h1 id="hero-title">Every PDF tool in one place.</h1>
          <p className="ft-hero-lede">
            Convert, edit, compress and sign PDFs — plus tools for exam photos, passport photos, Aadhaar masking,
            resumes and GST invoices. Every tool tells you where your file is processed.
          </p>

          <form className="ft-search" role="search" onSubmit={(event) => event.preventDefault()}>
            <BrandIcon name="search" size={22} className="ft-search__icon" />
            <label className="ft-sr" htmlFor="tool-search">Search tools</label>
            <input
              id="tool-search"
              ref={inputRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search tools — try “merge PDF”, “exam photo” or “Aadhaar”"
              autoComplete="off"
              spellCheck={false}
            />
            <span className="ft-search__key" aria-hidden="true">/</span>
            <button
              className="ft-search__clear"
              type="button"
              aria-label="Clear search"
              hidden={!query}
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
            >
              <BrandIcon name="x" size={17} />
            </button>
          </form>

          <div className="ft-quick-links" aria-label="Popular searches">
            <span className="ft-quick-links__label">Popular:</span>
            {QUICK.map((item) => (
              <button key={item.q} className="ft-chip" type="button" onClick={() => pickQuick(item.q)}>
                {item.label}
              </button>
            ))}
          </div>

          <div className="ft-hero-trust" aria-label="How files are handled">
            <span><BrandIcon name="laptop" size={16} />Runs on your device</span>
            <span><BrandIcon name="cloud" size={16} />Uploads to server</span>
            <span><BrandIcon name="clock" size={16} />Server files deleted after 24 hours</span>
          </div>
        </div>
      </section>

      <section className="ft-section ft-tools-section" id="tools" aria-labelledby="tools-title">
        <div className="ft-container">
          <div className="ft-section-head">
            <div>
              <p className="ft-section-kicker">Tools</p>
              <h2 className="ft-section-title" id="tools-title">What do you need to do?</h2>
            </div>
            <p className="ft-section-note">
              Each card says <strong>Runs on your device</strong> or <strong>Uploads to server</strong> before you pick a file.
            </p>
          </div>

          <ToolExplorer query={query} onQueryChange={setQuery} />

          <div className="ft-tools-foot">
            <a className="ft-btn ft-btn--secondary" href="/tools">
              View all tools <BrandIcon name="arrow-right" size={17} />
            </a>
            <p>Looking for something else? <a href="/contact">Tell us what you need</a>.</p>
          </div>
        </div>
      </section>

      <section className="ft-section ft-privacy-section" id="privacy" aria-labelledby="privacy-title">
        <div className="ft-container">
          <div className="ft-privacy-head">
            <p className="ft-section-kicker">Privacy</p>
            <h2 className="ft-section-title" id="privacy-title">Where your file goes, in plain words.</h2>
            <p>
              No blanket “everything stays on your device” promise. The label on each tool tells you what happens
              before you add a file.
            </p>
          </div>
          <div className="ft-privacy-grid">
            <article className="ft-privacy-card ft-privacy-card--device">
              <div className="ft-privacy-icon"><BrandIcon name="laptop" size={23} /></div>
              <h3>Runs on your device</h3>
              <p>The file is processed in your browser and is not uploaded to File to PDF.</p>
              <ul>
                <li><BrandIcon name="check" size={17} /><span>Your file stays on your phone or computer.</span></li>
                <li><BrandIcon name="check" size={17} /><span>The tool card says “Runs on your device” before you add a file.</span></li>
              </ul>
            </article>
            <article className="ft-privacy-card ft-privacy-card--server">
              <div className="ft-privacy-icon"><BrandIcon name="cloud" size={23} /></div>
              <h3>Uploads to server</h3>
              <p>The file is sent to our server for processing, then deleted automatically.</p>
              <ul>
                <li><BrandIcon name="check" size={17} /><span>Uploaded files are on a 24-hour deletion schedule (cleanup runs every minute).</span></li>
                <li><BrandIcon name="check" size={17} /><span>Press <strong>Delete my file now</strong> on the result screen to remove them immediately.</span></li>
              </ul>
            </article>
          </div>
          <p className="ft-privacy-foot">
            Read the <a href="/privacy">Privacy Policy</a> for what we store and why.
          </p>
        </div>
      </section>

      <section className="ft-section" id="how" aria-labelledby="how-title">
        <div className="ft-container">
          <div className="ft-section-head">
            <div>
              <p className="ft-section-kicker">How it works</p>
              <h2 className="ft-section-title" id="how-title">Three steps, no surprises.</h2>
            </div>
          </div>
          <ol className="ft-steps">
            <li className="ft-step">
              <span className="ft-step-num" aria-hidden="true">1</span>
              <h3>Find a tool</h3>
              <p>Search by name or pick a category.</p>
            </li>
            <li className="ft-step">
              <span className="ft-step-num" aria-hidden="true">2</span>
              <h3>Add your file</h3>
              <p>Check the label: runs on your device or uploads to server.</p>
            </li>
            <li className="ft-step">
              <span className="ft-step-num" aria-hidden="true">3</span>
              <h3>Download the result</h3>
              <p>Follow the progress bar, then save the file. Server files can be deleted right away with “Delete my file now”.</p>
            </li>
          </ol>
        </div>
      </section>

      <section className="ft-section ft-cta-section" aria-labelledby="cta-title">
        <div className="ft-container">
          <div className="ft-cta">
            <div>
              <h2 id="cta-title">Start with the tool you need.</h2>
              <p>Merge, compress, convert, or prepare documents for an exam, passport, GST or Aadhaar submission.</p>
            </div>
            <div className="ft-cta-actions">
              <a className="ft-btn ft-btn--white" href="#tools">
                Browse tools <BrandIcon name="arrow-right" size={17} />
              </a>
              <a className="ft-btn ft-btn--outline-light" href="#privacy">How files are handled</a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
