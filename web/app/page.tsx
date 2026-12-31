import {
  Accessibility,
  ArrowRight,
  ArrowUpRight,
  GitCompareArrows,
  KeyRound,
  Layers,
  MousePointerClick,
  Printer,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import FloatingWidgets from "@/components/home/FloatingWidgets";
import HeroSpotlight from "@/components/home/HeroSpotlight";
import HistoryDashboard from "@/components/home/HistoryDashboard";
import ProMembership from "@/components/home/ProMembership";
import StudioExtras from "@/components/home/StudioExtras";
import ToolDirectory from "@/components/home/ToolDirectory";
import AllToolsMenu from "@/components/home/AllToolsMenu";
import AdSlot from "@/components/ads/AdSlot";
import HeroFloatingDocsClient from "@/components/3d/HeroFloatingDocsClient";
import {
  ALL_TOOLS,
  accentStyle,
  categoryName,
  coverSrc,
  getTool,
  type Tool,
} from "@/lib/tools";
import "./home.css";

const QUICK_IDS = ["merge-pdf", "compress-pdf", "split-pdf"];

const FEATURED_ADVANCED = [
  {
    id: "cmyk-preflight",
    tag: "Print",
    note: "Audit colour spaces, fonts and images, then export a print-ready CMYK PDF.",
    Icon: Printer,
  },
  {
    id: "contract-diff-ledger",
    tag: "Legal",
    note: "Compare two contract versions clause by clause and export an Excel ledger.",
    Icon: GitCompareArrows,
  },
  {
    id: "pdf-accessibility-audit",
    tag: "Accessibility",
    note: "Run PDF/UA and WCAG structure checks with optional metadata fixes.",
    Icon: Accessibility,
  },
  {
    id: "developer-api",
    tag: "Developer",
    note: "Create scoped API keys and test authenticated job endpoints.",
    Icon: KeyRound,
  },
];

function quickTools(): Tool[] {
  return QUICK_IDS.flatMap((id) => {
    const tool = getTool(id);
    return tool ? [tool] : [];
  });
}

export default function HomePage() {
  return (
    <div className="home-page">
      <HeroSpotlight className="hero hero--clario home-hero">
        <div className="home-hero__bg" aria-hidden="true">
          <span className="home-hero__grid" />
          <span className="home-hero__aurora home-hero__aurora--one" />
          <span className="home-hero__aurora home-hero__aurora--two" />
          <span className="home-hero__beam" />
          <span className="home-hero__spotlight" />
        </div>

        <div className="shell home-hero__shell">
          <div className="hero-clario home-hero__content">
            <div className="home-hero__kicker">
              <span className="eyebrow eyebrow--paper">
                <Sparkles size={12} aria-hidden="true" />
                The PDF workspace for people in a hurry
              </span>
              <span className="home-hero__kicker-chip">
                <span className="num">{ALL_TOOLS.length}</span> tools · one shelf
              </span>
            </div>

            <h1 className="hero__title hero__title--center">
              PDF clarity, <em>engineered</em> for speed.
            </h1>
            <p className="hero__lede hero__lede--center">
              Merge, split, compress, convert, OCR, summarize and sign - with instant previews, private
              processing and a crew of helpers that never make you wait.
            </p>
            <div className="hero__actions hero__actions--center">
              <a className="btn btn--primary btn--large" href="#drop">
                Drop a PDF to Start <ArrowRight size={17} aria-hidden="true" />
              </a>
              <a className="btn btn--large btn--glass" href="/pricing">
                Explore Pro Plans
              </a>
            </div>
            <div className="trust-bar" aria-label="Privacy trust">
              <span className="trust-bar__pill">
                <ShieldCheck size={14} aria-hidden="true" />
                Private by design - files stay on your device by default
              </span>
              <span className="trust-bar__pill">
                <Layers size={14} aria-hidden="true" />
                Clear your history anytime
              </span>
            </div>

            <section className="hero-features" aria-labelledby="hero-features-label">
              <div className="hero-features__head">
                <span className="hero-features__label" id="hero-features-label">
                  <Sparkles size={13} aria-hidden="true" />
                  Advanced features
                </span>
                <a className="hero-features__all" href="/tools">
                  Browse all {ALL_TOOLS.length} tools <ArrowRight size={14} aria-hidden="true" />
                </a>
              </div>
              <div className="hero-feature-grid">
                {FEATURED_ADVANCED.map(({ id, tag, note, Icon }) => {
                  const tool = getTool(id);
                  if (!tool) return null;
                  return (
                    <a
                      key={id}
                      className="hero-feature-card"
                      href={`/${tool.id}`}
                      style={accentStyle(tool)}
                    >
                      <span className="hero-feature-card__icon">
                        <Icon size={18} strokeWidth={2.2} aria-hidden="true" />
                      </span>
                      <span className="hero-feature-card__content">
                        <span className="hero-feature-card__meta">
                          <span className="hero-feature-card__tag">{tag}</span>
                          {tool.pro ? <span className="hero-feature-card__pro">PRO</span> : null}
                        </span>
                        <h3 className="hero-feature-card__title">{tool.name}</h3>
                        <span className="hero-feature-card__note">{note}</span>
                      </span>
                      <ArrowUpRight className="hero-feature-card__arrow" size={16} aria-hidden="true" />
                    </a>
                  );
                })}
              </div>
            </section>

            <div className="hero-3d-wrap">
              <HeroFloatingDocsClient />
            </div>
            <FloatingWidgets />
          </div>
        </div>
      </HeroSpotlight>

      <div className="home-page__rest">
      <div className="shell" style={{ paddingTop: 8 }}>
        <AdSlot placement="home-banner" />
      </div>

      <HistoryDashboard />

      <section className="section" aria-labelledby="quick-title">
        <div className="shell">
          <div className="section-head">
            <div className="section-head__copy">
              <span className="eyebrow">Start here</span>
              <h2 className="section-title" id="quick-title">
                The three we reach for most
              </h2>
              <p className="section-sub">
                One file, zero friction: every workspace opens with a sample so you can feel the whole flow before
                you drop anything private.
              </p>
            </div>
            <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
              <AllToolsMenu />
            </div>
          </div>

          <div className="quick-grid">
            {quickTools().map((tool) => (
              <a key={tool.id} className="quick-card" href={`/${tool.id}`} style={accentStyle(tool)}>
                <img className="quick-card__cover" src={coverSrc(tool.id)} alt="" loading="lazy" decoding="async" width={500} height={300} />
                <div className="quick-card__content">
                  <span className="badge badge--soft">{categoryName(tool.category)}</span>
                  <h3 className="quick-card__title">{tool.name}</h3>
                  <p className="quick-card__text">{tool.description}</p>
                  <span className="quick-card__link">
                    Open workspace <ArrowRight size={15} aria-hidden="true" />
                  </span>
                </div>
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="power-title">
        <div className="shell">
          <div className="section-head">
            <div className="section-head__copy">
              <span className="eyebrow eyebrow--paper">Built for serious work</span>
              <h2 className="section-title" id="power-title">More powerful tools for real work</h2>
              <p className="section-sub">Professional PDF tools used for office documents, business workflows, and government-ready records ? secure, accurate, and built to handle real files.</p>
            </div>
            <a className="btn btn--ghost" href="#tools">See all tools <ArrowRight size={15} aria-hidden="true" /></a>
          </div>

          <div className="power-tools-grid">
            {[
              { id: "protect-sign", tag: "Security", note: "E-sign, lock & protect documents" },
              { id: "ocr-pdf", tag: "OCR", note: "Make scanned PDFs searchable" },
              { id: "redact-audit", tag: "Compliance", note: "Permanently remove sensitive data" },
              { id: "pdf-to-docx", tag: "Office", note: "Convert PDFs to editable Word files" },
              { id: "bank-to-excel", tag: "Finance", note: "Extract bank tables to Excel" },
              { id: "organize-pdf", tag: "Workflow", note: "Reorder, merge & structure pages" },
            ].flatMap((item) => {
              const tool = getTool(item.id);
              return tool ? [{ ...item, tool }] : [];
            }).map(({ id, tag, note, tool }) => (
              <a key={id} href={`/${tool.id}`} className="power-tool-card" style={accentStyle(tool)}>
                <div className="power-tool-card__media">
                  <img className="power-tool-card__img" src={coverSrc(tool.id)} alt="" loading="lazy" decoding="async" width={500} height={300} />
                  <span className="power-tool-card__badge">{tag}</span>
                </div>
                <div className="power-tool-card__body">
                  <p className="power-tool-card__eyebrow">{categoryName(tool.category)}</p>
                  <h3 className="power-tool-card__title">{tool.name}</h3>
                  <p className="power-tool-card__desc">{note}. {tool.description}</p>
                  <span className="power-tool-card__cta">Open tool <ArrowRight size={14} aria-hidden="true" /></span>
                </div>
              </a>
            ))}
          </div>
        </div>
      </section>

      <ProMembership />

      <section className="section" id="tools" aria-labelledby="tools-title">
        <div className="shell">
          <div className="section-head">
            <div className="section-head__copy">
              <span className="eyebrow eyebrow--paper">The full shelf</span>
              <h2 className="section-title" id="tools-title">
                Every PDF tool, one shelf.
              </h2>
              <p className="section-sub">
                Filter by what you are trying to do, or hit <span className="kbd">Ctrl K</span> anywhere and type
                it. Every card opens a dedicated workspace, not a generic box.
              </p>
            </div>
            <AllToolsMenu />
          </div>
          <div id="fileora-tools">
            <ToolDirectory />
          </div>
          <div style={{ marginTop: 24 }}>
            <AdSlot placement="native" />
          </div>
        </div>
      </section>

      <section className="section section--tight">
        <div className="shell">
          <StudioExtras />
        </div>
      </section>

      <section className="section" aria-labelledby="steps-title">
        <div className="shell">
          <div className="section-head">
            <div className="section-head__copy">
              <span className="eyebrow">How it works</span>
              <h2 className="section-title" id="steps-title">
                Drop, tune, run. That’s it.
              </h2>
            </div>
          </div>
          <div className="steps-grid">
            <article className="step-card">
              <span className="step-card__num">1</span>
              <h3>Drop it anywhere</h3>
              <p>
                A global drop catcher routes your file to the right tool instantly. Metadata and the first page
                thumbnail appear before you can blink.
              </p>
              <MousePointerClick size={18} aria-hidden="true" />
            </article>
            <article className="step-card">
              <span className="step-card__num" style={{ background: "#B2B3CD", color: "#050505" }}>
                2
              </span>
              <h3>Tune it visually</h3>
              <p>
                Reorder pages, drag compression presets, cut splits on the thumbnail grid, or pick a target format.
                Live estimates update as you go.
              </p>
              <Layers size={18} aria-hidden="true" />
            </article>
            <article className="step-card">
              <span className="step-card__num" style={{ background: "#CABAC3" }}>
                3
              </span>
              <h3>Run &amp; chain</h3>
              <p>
                Watch the 3D processing stage, then download, share a QR, or hand the result straight to the next
                tool in one click.
              </p>
              <ShieldCheck size={18} aria-hidden="true" />
            </article>
          </div>
        </div>
      </section>
      </div>
    </div>
  );
}
