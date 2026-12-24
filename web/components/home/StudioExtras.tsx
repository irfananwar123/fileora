"use client";

import { ArrowRight, Lock } from "lucide-react";
import { STUDIO_EXTRAS, accentStyle, categoryName, coverSrc } from "@/lib/tools";
import { useStudio } from "@/components/providers/StudioProvider";

export default function StudioExtras({ compact = false }: { compact?: boolean }) {
  const { account, accountReady } = useStudio();
  const guestLocked = accountReady && !account;
  return (
    <section className="studio-extras" aria-labelledby="studio-extras-title">
      <div className="studio-extras__head">
        <div>
          <span className="eyebrow eyebrow--lime">Advanced workspaces</span>
          <h2 className="studio-extras__title" id="studio-extras-title">
            Studio extras
          </h2>
          <p className="section-sub">
            Deeper tools for the jobs a one-button converter can’t cover - all processed on your device unless a
            server step is noted.
          </p>
        </div>
        <span className="badge num">{STUDIO_EXTRAS.length} studio tools</span>
      </div>

      <div className="studio-grid">
        {STUDIO_EXTRAS.map((tool) => (
          <a
            key={tool.id}
            className={`studio-tool-card${guestLocked ? " studio-tool-card--locked" : ""}`}
            href={`/tools/${tool.id}`}
            data-locked={guestLocked ? "true" : undefined}
            style={accentStyle(tool)}
          >
            <div className="studio-tool-card__media">
              <img
                className="studio-tool-card__cover"
                src={coverSrc(tool.id)}
                alt=""
                loading="lazy"
                width={500}
                height={300}
              />
            </div>
            <div className="studio-tool-card__content">
              <div className="studio-tool-card__top">
                <span className="studio-tool-card__cat">{categoryName(tool.category)}</span>
                <span style={{ display: "inline-flex", gap: 4 }}>
                  {tool.pro ? (
                    <span className="studio-tool-card__flag" data-pro="true">
                      PRO
                    </span>
                  ) : null}
                  {guestLocked ? (
                    <span className="studio-tool-card__flag" data-locked="true">
                      <Lock size={10} aria-hidden="true" /> Sign in
                    </span>
                  ) : null}
                  <span className="studio-tool-card__flag">Studio</span>
                </span>
              </div>
              <h3 className="studio-tool-card__name">{tool.name}</h3>
              {compact ? null : <p className="studio-tool-card__desc">{tool.description}</p>}
              <div className="studio-tool-card__foot">
                <span className="studio-tool-card__tags">
                  <span className="tool-card__tag">{tool.output.replace(".", "").toUpperCase()}</span>
                  <span className="tool-card__tag">{tool.serverOnly ? "Server" : "Local"}</span>
                </span>
                <span className="studio-tool-card__arrow" aria-hidden="true">
                  <ArrowRight size={14} />
                </span>
              </div>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
