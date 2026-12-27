"use client";

import { ArrowRight, Files, Gauge, ScanLine, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";

const PRO_FEATURES = [
  { icon: Zap, title: "Unlimited tasks", text: "No 3-per-day cap on cloud jobs." },
  { icon: Files, title: "Big files & batches", text: "250 MB per file, 50 files in one run, ZIP download." },
  { icon: Gauge, title: "Priority lane", text: "Your jobs jump the queue and finish first." },
  { icon: ScanLine, title: "Full OCR & AI", text: "Multi-page OCR, AI chat and table extraction." },
  { icon: ShieldCheck, title: "Vault security", text: "AES-256, metadata scrubber and 90-day history." },
  { icon: Sparkles, title: "Ad-free workspace", text: "Zero ad slots and no third-party ad scripts." },
];

export default function ProMembership() {
  const { plan, accountReady } = useStudio();
  const tier = plan.planTier || "FREE";
  const isPaid = tier !== "FREE";
  const planName = plan.name || (isPaid ? "Pro" : "Free");

  const eyebrow = !accountReady ? "Membership" : isPaid ? `${planName} membership` : "Free plan";
  const title = !accountReady
    ? "More power for the documents that matter."
    : tier === "PRO_10"
      ? "You have Pro power unlocked."
      : tier === "PLUS_5"
        ? "You’re on Plus — more power, fewer limits."
        : tier === "STARTER_3"
          ? "You’re on Starter — a smart upgrade from Free."
          : "Start free. Upgrade when you need more power.";

  const sub = !accountReady
    ? "Free accounts unlock tools with limits. Paid plans add more file size, tasks, and ad-free workspace."
    : tier === "PRO_10"
      ? "Your Pro plan is active. Enjoy the highest limits, priority processing, premium tools, and an ad-free workspace."
      : tier === "PLUS_5"
        ? "Your Plus plan is active. You get higher limits, more cloud tasks, and an ad-free workspace. Upgrade to Pro for the highest limits."
        : tier === "STARTER_3"
          ? "Your Starter plan is active. You get higher limits than Free and an ad-free workspace. Upgrade to Plus or Pro when you need more power."
          : "Free accounts can use tools with limits. Upgrade to Starter, Plus, or Pro for bigger files, more cloud tasks, and an ad-free workspace.";

  const ctaLabel = !accountReady ? "See plans" : isPaid ? "Manage plan" : "See plans";
  const ctaHref = isPaid ? "/billing" : "/pricing";

  return (
    <section className="section" aria-labelledby="pro-title">
      <div className="shell">
        <div className="pro-banner">
          <div className="pro-banner__visual" aria-hidden="true">
            <span className="pro-splash__ring" />
            <span className="pro-splash__ring pro-splash__ring--2" />
            <span className="pro-splash__ring pro-splash__ring--3" />
            <span className="pro-splash__core">
              <img src="/static/assets/logo-mark.svg" alt="" width={30} height={30} decoding="async" />
            </span>
            <span className="pro-splash__badge">
              <Zap size={12} /> {isPaid ? planName.toUpperCase() : "FREE"}
            </span>
          </div>
          <div className="pro-banner__copy">
            <span className="eyebrow eyebrow--lime">{eyebrow}</span>
            <h2 className="pro-banner__title" id="pro-title">{title}</h2>
            <p className="section-sub">{sub}</p>
            <div className="pro-feature-grid">
              {PRO_FEATURES.map((feature) => (
                <div className="pro-feature" key={feature.title}>
                  <span className="pro-feature__icon">
                    <feature.icon size={15} aria-hidden="true" />
                  </span>
                  <span className="pro-feature__title">{feature.title}</span>
                  <span className="pro-feature__text">{feature.text}</span>
                </div>
              ))}
            </div>
            <div className="pro-banner__actions">
              <a className="btn btn--primary" href={ctaHref}>
                {ctaLabel} <ArrowRight size={15} aria-hidden="true" />
              </a>
              <a className="btn btn--glass" href="/api-docs">
                API &amp; limits
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
