"use client";

import { useStudio } from "@/components/providers/StudioProvider";

export default function LivePanel() {
  const { queue, recent } = useStudio();
  const running = queue.filter((item) => item.status === "processing").length;
  return (
    <section className="section section--tight" data-live-panel aria-label="Live workspace status">
      <div className="shell">
        <div className="live-panel">
          <div className="live-panel__copy">
            <span className="live-panel__pulse">
              <span className="pulse-dot" aria-hidden="true" /> Live workspace
            </span>
            <h2 className="live-panel__title">Your queue and history, always a glance away.</h2>
            <p className="live-panel__text">
              Every run streams into the floating batch dock with live progress and a download button. Finished
              files also land in your on-device history, ready to reuse in another tool.
            </p>
            <a className="btn btn--small btn--ink" href="/tools">
              Start a run
            </a>
          </div>
          <div className="live-panel__grid">
            <div className="live-stat">
              <span className="live-stat__value num">{running}</span>
              <span className="live-stat__label">Running now</span>
            </div>
            <div className="live-stat">
              <span className="live-stat__value num">{queue.length}</span>
              <span className="live-stat__label">In batch queue</span>
            </div>
            <div className="live-stat">
              <span className="live-stat__value num">{recent.length}</span>
              <span className="live-stat__label">Recent files</span>
            </div>
            <div className="live-stat">
              <span className="live-stat__value num">0 B</span>
              <span className="live-stat__label">Uploaded by default</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
