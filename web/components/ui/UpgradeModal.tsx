"use client";

import { ArrowRight, Check, Sparkles, X, Zap } from "lucide-react";
import type { PlanInfo } from "@/lib/client/serverJobs";

const PERKS = [
  "Unlimited secure-server tasks + priority queue",
  "250 MB files, unlimited pages, batches of 50",
  "Extreme compression with the before/after lab",
  "Full OCR, office conversion and AI chat",
  "AES-256 protection and 90-day cloud history",
];

export default function UpgradeModal({
  open,
  onClose,
  plan,
  reason,
}: {
  open: boolean;
  onClose: () => void;
  plan: PlanInfo;
  reason?: string | null;
}) {
  if (!open) return null;
  return (
    <div
      className="modal-backdrop upgrade-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="upgrade-modal">
        <button type="button" className="icon-btn upgrade-modal__close" aria-label="Close upgrade dialog" onClick={onClose}>
          <X size={16} />
        </button>
        <span className="eyebrow eyebrow--lime">
          <Zap size={12} aria-hidden="true" /> Pro unlock
        </span>
        <h2 id="upgrade-title" className="upgrade-modal__title">
          This one needs a bigger plan.
        </h2>
        {reason ? <p className="upgrade-modal__reason">{reason}</p> : null}
        <p className="upgrade-modal__text">
          You are on the <strong>{plan.name}</strong> plan. Pro removes the queue limits and unlocks the heavy
          studios.
        </p>
        <ul className="summary-list">
          {PERKS.map((perk) => (
            <li key={perk}>
              <Check size={14} aria-hidden="true" />
              <span>{perk}</span>
            </li>
          ))}
        </ul>
        <div className="upgrade-modal__actions">
          <a className="btn btn--primary" href="/pricing">
            Explore Pro <ArrowRight size={15} aria-hidden="true" />
          </a>
          <button type="button" className="btn" onClick={onClose}>
            Not now
          </button>
        </div>
        <span className="field-hint">
          <Sparkles size={11} style={{ display: "inline", marginRight: 4 }} aria-hidden="true" />
          All tools are included with a free account. Pro removes daily limits and unlocks heavy studios.
        </span>
      </div>
    </div>
  );
}
