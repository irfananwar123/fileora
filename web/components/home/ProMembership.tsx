import { ArrowRight, Files, Gauge, ScanLine, ShieldCheck, Sparkles, Zap } from "lucide-react";

const PRO_FEATURES = [
  { icon: Zap, title: "Unlimited tasks", text: "No 3-per-day cap on secure-server jobs." },
  { icon: Files, title: "Big files & batches", text: "250 MB per file, 50 files in one run, ZIP download." },
  { icon: Gauge, title: "Priority lane", text: "Your jobs jump the queue and finish first." },
  { icon: ScanLine, title: "Full OCR & AI", text: "Multi-page OCR, AI chat and table extraction." },
  { icon: ShieldCheck, title: "Vault security", text: "AES-256, metadata scrubber and 90-day history." },
  { icon: Sparkles, title: "Ad-free workspace", text: "Zero ad slots and no third-party ad scripts." },
];

export default function ProMembership() {
  return (
    <section className="section" aria-labelledby="pro-title">
      <div className="shell">
        <div className="pro-banner">
          <div className="pro-banner__visual" aria-hidden="true">
            <span className="pro-splash__ring" />
            <span className="pro-splash__ring pro-splash__ring--2" />
            <span className="pro-splash__ring pro-splash__ring--3" />
            <span className="pro-splash__core">
              <img src="/static/assets/logo-mark.svg" alt="" width={30} height={30} />
            </span>
            <span className="pro-splash__badge">
              <Zap size={12} /> PRO
            </span>
          </div>
          <div className="pro-banner__copy">
            <span className="eyebrow eyebrow--lime">Pro membership</span>
            <h2 className="pro-banner__title" id="pro-title">
              More power for the documents that matter.
            </h2>
            <p className="section-sub">
              Free accounts unlock all tools and 3 secure-server tasks a day. Pro adds 250 MB files, unlimited
              tasks, priority processing and an ad-free workspace. Administrators get Pro while payments are offline.
            </p>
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
              <a className="btn btn--primary" href="/pricing">
                See Pro plans <ArrowRight size={15} aria-hidden="true" />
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
