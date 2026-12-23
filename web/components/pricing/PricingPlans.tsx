"use client";

import { useState } from "react";
import { ArrowRight, Check, Sparkles, Zap } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { getServerSession } from "@/lib/client/serverJobs";

const FREE_FEATURES = [
  "All 28 browser-side PDF tools",
  "3 secure-server tasks per day",
  "15 MB per file · 25 pages per PDF",
  "Batches of 2 · 24 h history",
  "Standard compression",
  "1 OCR / office-convert trial per day",
];

const PRO_FEATURES = [
  "Unlimited secure-server tasks",
  "250 MB per file · unlimited pages",
  "Batches up to 50 files + ZIP download",
  "Priority queue · 90-day cloud history",
  "Extreme shrink + before/after lab",
  "Full multi-page OCR & AI chat",
];

const MATRIX: { label: string; free: string; pro: string }[] = [
  { label: "Daily server tasks", free: "3 / day", pro: "Unlimited" },
  { label: "Max file size", free: "15 MB", pro: "250 MB (500 MB Enterprise)" },
  { label: "Max pages", free: "25", pro: "Unlimited" },
  { label: "Batch processing", free: "2 files", pro: "50 files + ZIP" },
  { label: "Compression", free: "Standard", pro: "Extreme + Before/After lab" },
  { label: "OCR & office convert", free: "1 trial/day · 3 pages", pro: "Full multi-page · 100+ languages" },
  { label: "AI PDF chat", free: "3 summaries / month", pro: "Unlimited + table-to-CSV" },
  { label: "Security", free: "Standard queue · 24 h history", pro: "Priority · AES-256 · 90-day history" },
];

export default function PricingPlans() {
  const { account, plan, toast } = useStudio();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const upgrade = async (provider: "stripe" | "razorpay") => {
    setBusy(true);
    setNotice(null);
    try {
      const session = await getServerSession(true);
      if (!session.user) {
        window.location.href = `/login?next=${encodeURIComponent("/pricing")}`;
        return;
      }
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": session.csrfToken },
        body: JSON.stringify({ provider }),
      });
      const data = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!response.ok || !data.url) throw new Error(data.error || "Billing is not configured on this deployment yet.");
      window.location.href = data.url;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Billing is unavailable right now.");
      toast("Billing is unavailable right now.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pricing-wrap">
      <div className="pricing-grid">
        <article className="price-card" data-current={plan.tier === "free"}>
          <div className="price-card__head">
            <span className="badge">Free forever</span>
            {plan.tier === "free" ? <span className="badge badge--green">Current plan</span> : null}
          </div>
          <h2 className="price-card__name">Studio Free</h2>
          <div className="price-card__amount">
            <strong>$0</strong>
            <span>forever</span>
          </div>
          <p className="price-card__desc">Every local PDF chore, in your browser, with no sign-up.</p>
          <ul className="summary-list">
            {FREE_FEATURES.map((feature) => (
              <li key={feature}>
                <Check size={14} aria-hidden="true" />
                <span>{feature}</span>
              </li>
            ))}
          </ul>
          <a className="btn btn--block" href="/tools">
            Start using tools
          </a>
        </article>

        <article className="price-card price-card--pro" data-current={plan.tier === "pro"}>
          <div className="price-card__head">
            <span className="badge badge--green">
              <Zap size={11} aria-hidden="true" /> Pro
            </span>
            {plan.tier === "pro" ? <span className="badge">Current plan</span> : null}
          </div>
          <h2 className="price-card__name">Studio Pro</h2>
          <div className="price-card__amount">
            <strong>$12</strong>
            <span>/ month</span>
          </div>
          <p className="price-card__desc">For heavy documents, big batches and the secure server.</p>
          <ul className="summary-list">
            {PRO_FEATURES.map((feature) => (
              <li key={feature}>
                <Check size={14} aria-hidden="true" />
                <span>{feature}</span>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn--primary btn--block" disabled={busy} onClick={() => void upgrade("stripe")}>
            <Sparkles size={15} aria-hidden="true" />
            {plan.tier === "pro" ? "Manage subscription" : "Upgrade to Pro"}
          </button>
          <button type="button" className="btn btn--small btn--ghost" disabled={busy} onClick={() => void upgrade("razorpay")}>
            Pay with Razorpay
          </button>
          {notice ? (
            <div className="notice notice--info">
              <div>
                <strong>{notice}</strong> An administrator can grant Pro from the admin console while billing is
                offline.
              </div>
            </div>
          ) : null}
          {!account ? <span className="field-hint">Sign in first to upgrade - your account keeps the plan.</span> : null}
        </article>
      </div>

      <div className="history-card" style={{ marginTop: 28 }}>
        <div className="history-card__head">
          <span className="history-card__title">Free vs Pro, line by line</span>
          <a className="badge" href="/api-docs">
            API access <ArrowRight size={11} aria-hidden="true" />
          </a>
        </div>
        <div className="table-wrap">
          <table className="plan-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th>Free</th>
                <th>Pro</th>
              </tr>
            </thead>
            <tbody>
              {MATRIX.map((row) => (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  <td>{row.free}</td>
                  <td>
                    <strong>{row.pro}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="field-hint" style={{ padding: "0 14px 14px" }}>
          Plan limits are enforced by the server before a job is accepted. Failed jobs never consume quota, and
          browser-side tools are always free.
        </p>
      </div>
    </div>
  );
}
