import type { Metadata } from "next";
import { Check, Sparkles } from "lucide-react";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Fileora Studio is free for on-device PDF tools. Server-side security tools come with a Fileora account.",
};

const FREE = [
  "All 28 core PDF tools",
  "On-device processing",
  "Batch queue + recent history",
  "No watermarks on output",
  "Unlimited files, no sign-up",
];

const ACCOUNT = [
  "Everything in Free",
  "Protect / unlock PDF on the secure server",
  "Password-protected signing",
  "Cloud job history + dashboard",
  "Priority processing",
];

export default function PricingPage() {
  return (
    <section className="section">
      <div className="shell">
        <div className="section-head">
          <div className="section-head__copy">
            <span className="eyebrow eyebrow--lime">Simple pricing</span>
            <h1 className="section-title">Free where it matters. Account for the vault.</h1>
            <p className="section-sub">
              Every local tool is free forever with no sign-up. Only the tools that need the secure server
              (protect, unlock, password signing) require a Fileora account.
            </p>
          </div>
        </div>

        <div className="quick-grid">
          <article className="quick-card">
            <div className="quick-card__content">
              <span className="badge badge--green">Free forever</span>
              <h2 className="quick-card__title">Studio Free</h2>
              <p className="quick-card__text">All the everyday PDF chores, processed right in your browser.</p>
              <ul className="summary-list" style={{ marginTop: 6 }}>
                {FREE.map((item) => (
                  <li key={item}>
                    <Check size={14} aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <a className="btn btn--primary" href="/tools" style={{ marginTop: 8 }}>
                Start using tools
              </a>
            </div>
          </article>

          <article className="quick-card">
            <div className="quick-card__content">
              <span className="badge badge--accent">With an account</span>
              <h2 className="quick-card__title">Studio Account</h2>
              <p className="quick-card__text">Adds the secure server tools and a dashboard for job history.</p>
              <ul className="summary-list" style={{ marginTop: 6 }}>
                {ACCOUNT.map((item) => (
                  <li key={item}>
                    <Check size={14} aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <a className="btn btn--ink" href="/login" style={{ marginTop: 8 }}>
                Sign in
              </a>
            </div>
          </article>

          <article className="quick-card">
            <div className="quick-card__content">
              <span className="badge">
                <Sparkles size={11} aria-hidden="true" /> Privacy first
              </span>
              <h2 className="quick-card__title">No tracking tax</h2>
              <p className="quick-card__text">
                No ads, no analytics pixels, no hidden uploads. Files are processed in memory and history stays in
                your browser&apos;s IndexedDB.
              </p>
              <p className="quick-card__text">
                The server only ever sees a file when you explicitly use a secure-server tool after signing in.
              </p>
              <a className="btn" href="/" style={{ marginTop: 8 }}>
                Back to the studio
              </a>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
