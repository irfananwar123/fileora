"use client";

import type { ReactNode } from "react";
import type { Tool } from "@/lib/tools";

export default function LocalToolLayout({
  tool,
  children,
  wide = false,
}: {
  tool: Tool;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="ft-page">
      <div className="ft-container" style={{ maxWidth: wide ? 1100 : undefined }}>
        <div className="ft-local">
          <nav className="ft-local__crumbs" aria-label="Breadcrumb">
            <a href="/">Home</a>
            <span aria-hidden="true">›</span>
            <a href="/tools">All tools</a>
            <span aria-hidden="true">›</span>
            <span>{tool.name}</span>
          </nav>

          <div className="ft-local__head">
            <div>
              <span className="ft-local__eyebrow">File to PDF tool</span>
              <h1>{tool.name}</h1>
              <p>{tool.description}</p>
            </div>
            <span className="ft-pill">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9" />
                <path d="M2 16h20l-1.3 2.7a1 1 0 0 1-.9.6H4.2a1 1 0 0 1-.9-.6L2 16Z" />
              </svg>
              Runs on your device
            </span>
          </div>

          {children}

          <p className="ft-note" style={{ marginTop: 22 }}>
            Your file is processed in this browser tab and is not uploaded to File to PDF. You can check the Network
            tab in your browser’s developer tools while using this tool.
          </p>
        </div>
      </div>
    </div>
  );
}
