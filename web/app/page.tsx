import { ArrowRight, Layers, MousePointerClick, ShieldCheck } from "lucide-react";
import FloatingWidgets from "@/components/home/FloatingWidgets";
import HistoryDashboard from "@/components/home/HistoryDashboard";
import ProMembership from "@/components/home/ProMembership";
import StudioExtras from "@/components/home/StudioExtras";
import ToolDirectory from "@/components/home/ToolDirectory";
import AllToolsMenu from "@/components/home/AllToolsMenu";
import MobileToolsRedirect from "@/components/home/MobileToolsRedirect";
import AdSlot from "@/components/ads/AdSlot";
import HeroFloatingDocsClient from "@/components/3d/HeroFloatingDocsClient";
import {
  accentStyle,
  categoryName,
  coverSrc,
  getTool,
  type Tool,
} from "@/lib/tools";

const QUICK_IDS = ["merge-pdf", "compress-pdf", "split-pdf"];

function quickTools(): Tool[] {
  return QUICK_IDS.flatMap((id) => {
    const tool = getTool(id);
    return tool ? [tool] : [];
  });
}

export default function HomePage() {
  return (
    <>
      <MobileToolsRedirect />
      <section className="hero hero--clario">
        <div className="shell">
          <div className="hero-clario">
            <span className="eyebrow eyebrow--paper">The PDF workspace for people in a hurry</span>
            <h1 className="hero__title hero__title--center">
              PDF clarity, <em>engineered</em> for speed.
            </h1>
            <p className="hero__lede hero__lede--center">
              Merge, split, compress, convert, OCR, summarize and sign - with instant previews, real on-device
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
              <span className="trust-bar__pill">🔒 Browser tools stay on your device</span>
              <span className="trust-bar__pill">🛡️ Server files can be deleted anytime from History</span>
            </div>
            <div className="hero-3d-wrap">
              <HeroFloatingDocsClient />
            </div>
            <FloatingWidgets />
          </div>
        </div>
      </section>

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
              <a className="btn btn--small" href="/tools">
                All tools <ArrowRight size={14} aria-hidden="true" />
              </a>
            </div>
          </div>

          <div className="quick-grid">
            {quickTools().map((tool) => (
              <a key={tool.id} className="quick-card" href={`/tools/${tool.id}`} style={accentStyle(tool)}>
                <img className="quick-card__cover" src={coverSrc(tool.id)} alt="" loading="lazy" width={500} height={300} />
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

      <ProMembership />

      <section className="section" id="tools" aria-labelledby="tools-title">
        <div className="shell">
          <div className="section-head">
            <div className="section-head__copy">
              <span className="eyebrow eyebrow--paper">The full shelf</span>
              <h2 className="section-title" id="tools-title">
                28 PDF tools, one shelf.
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
    </>
  );
}
