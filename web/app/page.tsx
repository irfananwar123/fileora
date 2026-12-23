import { ArrowRight, ArrowUpRight, Layers, MousePointerClick, ShieldCheck } from "lucide-react";
import MascotCrew from "@/components/mascots/MascotCrew";
import UniversalDropzone from "@/components/home/UniversalDropzone";
import ToolDirectory from "@/components/home/ToolDirectory";
import LivePanel from "@/components/home/LivePanel";
import { STUDIO_EXTRAS, accentStyle, categoryName, coverSrc, getTool, type Tool } from "@/lib/tools";

const QUICK_IDS = ["merge-pdf", "compress-pdf", "ai-pdf"];

function quickTools(): Tool[] {
  return QUICK_IDS.flatMap((id) => {
    const tool = getTool(id);
    return tool ? [tool] : [];
  });
}

export default function HomePage() {
  return (
    <>
      <section className="hero">
        <div className="shell hero__grid">
          <div className="hero__copy">
            <span className="eyebrow eyebrow--lime">32 friendly PDF tools</span>
            <h1 className="hero__title">
              PDF chores, <em>handled</em> by a tiny{" "}
              <span className="ink-chip">mascot crew.</span>
            </h1>
            <p className="hero__lede">
              Merge, split, compress, convert, OCR, summarize and sign documents in seconds. The helpers do the
              heavy lifting right in your browser.
            </p>
            <UniversalDropzone />
            <div className="hero__trust">
              <span className="badge badge--green">On-device by default</span>
              <span className="badge">No sign-up to start</span>
              <span className="badge">60 fps processing theatre</span>
            </div>
            <div className="hero__actions">
              <a className="btn btn--primary btn--large" href="/tools">
                Browse all tools <ArrowRight size={18} aria-hidden="true" />
              </a>
              <a className="btn btn--large" href="/tools/ai-pdf">
                Chat with a PDF
              </a>
            </div>
          </div>

          <div className="hero__stage" aria-hidden="true">
            <span className="eyebrow eyebrow--paper hero__stage-badge">The crew</span>
            <div className="hero__stage-deck">
              <div className="page-slab page-slab--1">
                <span />
                <span />
                <span />
                <span />
              </div>
              <div className="page-slab page-slab--2">
                <span />
                <span />
                <span />
                <span />
              </div>
              <div className="page-slab page-slab--3">
                <span />
                <span />
                <span />
                <span />
              </div>
            </div>
            <div className="hero__stage-mascots">
              <MascotCrew variant="hero" size={76} showNames={false} />
            </div>
            <span className="hero__stage-caption">Squish · Stitch · Snip · Spark · Morph · Vault</span>
          </div>
        </div>
      </section>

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
            <a className="btn btn--small" href="/tools">
              All tools <ArrowRight size={14} aria-hidden="true" />
            </a>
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
          </div>
          <div id="fileora-tools">
            <ToolDirectory />
          </div>
        </div>
      </section>

      <LivePanel />

      <section className="section section--tight" aria-labelledby="studio-title">
        <div className="shell">
          <div className="studio-strip">
            <div className="studio-strip__head">
              <div>
                <h3 id="studio-title">The Studio extras</h3>
                <p>Deeper workspaces for the jobs a one-button tool cannot cover.</p>
              </div>
              <a className="btn btn--small btn--lime" href="/tools/convert-pdf">
                Open the transformer
              </a>
            </div>
            <div className="studio-strip__grid">
              {STUDIO_EXTRAS.map((tool) => (
                <a key={tool.id} className="studio-card" href={`/tools/${tool.id}`}>
                  <span className="studio-card__top">
                    <span className="studio-card__dot" style={{ background: tool.accent }} aria-hidden="true" />
                    {tool.name}
                  </span>
                  <span className="studio-card__desc">{tool.description}</span>
                  <span className="studio-card__cta">
                    Open workspace <ArrowUpRight size={13} aria-hidden="true" />
                  </span>
                </a>
              ))}
            </div>
          </div>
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
              <span className="step-card__num" style={{ background: "#2327D6", color: "#fff" }}>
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
              <span className="step-card__num" style={{ background: "#D8F36B" }}>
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
