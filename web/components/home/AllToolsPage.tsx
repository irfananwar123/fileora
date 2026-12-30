"use client";

import ToolExplorer from "./ToolExplorer";

export default function AllToolsPage() {
  return (
    <div className="ft-home">
      <section className="ft-hero" style={{ paddingBottom: 20 }}>
        <div className="ft-container" style={{ textAlign: "center" }}>
          <p className="ft-section-kicker">All tools</p>
          <h1 style={{ fontSize: "clamp(34px, 5vw, 52px)", margin: 0, letterSpacing: "-0.045em" }}>
            Find the tool you need.
          </h1>
          <p className="ft-hero-lede" style={{ marginBottom: 0 }}>
            Every tool below is working today and tells you where your file is processed before you add it.
          </p>
        </div>
      </section>
      <section className="ft-section" style={{ paddingTop: 22 }}>
        <div className="ft-container">
          <ToolExplorer showResultCount />
        </div>
      </section>
    </div>
  );
}
