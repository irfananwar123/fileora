import type { Metadata } from "next";
import { ArrowRight, Workflow } from "lucide-react";

export const metadata: Metadata = {
  title: "Workflows",
  description: "Ready-made Fileora pipelines: OCR, summarize, sign, merge, compress and convert in one flow.",
};

const WORKFLOWS = [
  {
    name: "Scan → understand → sign",
    description: "Turn a scanned stack into searchable text, summarize it, then sign and protect the result.",
    steps: ["ocr-pdf", "ai-pdf", "protect-sign"],
    accent: "#F5A822",
  },
  {
    name: "Merge → compress → split",
    description: "Combine a batch, squeeze it under a portal limit and cut it back into sensible parts.",
    steps: ["merge-pdf", "compress-pdf", "split-pdf"],
    accent: "#3A5644",
  },
  {
    name: "Convert → chat → table CSV",
    description: "Morph any document into a PDF, ask questions with citations, then export every table.",
    steps: ["convert-pdf", "ai-pdf", "summarize-pdf"],
    accent: "#758A89",
  },
  {
    name: "Sign → compress → archive",
    description: "Add a signature and watermark, scrub metadata, shrink the file and keep a clean copy.",
    steps: ["protect-sign", "compress-pdf", "convert-pdf"],
    accent: "#E02E2E",
  },
];

export default function WorkflowsPage() {
  return (
    <>
      <section className="hero" style={{ paddingBottom: 0 }}>
        <div className="shell">
          <div className="section-head__copy">
            <span className="eyebrow eyebrow--lime">
              <Workflow size={12} aria-hidden="true" /> Workflows
            </span>
            <h1 className="section-title">Chains that do the boring part.</h1>
            <p className="section-sub">
              Start with any step and hand the result to the next tool in one click - no re-uploading, no renaming.
            </p>
          </div>
        </div>
      </section>
      <section className="section">
        <div className="shell">
          <div className="steps-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
            {WORKFLOWS.map((workflow, index) => (
              <article className="step-card" key={workflow.name}>
                <span className="step-card__num" style={{ background: workflow.accent, color: "#fff" }}>
                  {String(index + 1).padStart(2, "0")}
                </span>
                <h3>{workflow.name}</h3>
                <p>{workflow.description}</p>
                <div className="chain-bar__pills" style={{ marginTop: 4 }}>
                  {workflow.steps.map((slug) => (
                    <a key={slug} className="chain-pill" href={`/tools/${slug}`}>
                      {slug.replace(/-/g, " ")} <ArrowRight size={12} aria-hidden="true" />
                    </a>
                  ))}
                </div>
                <a className="btn btn--small btn--primary" href={`/tools/${workflow.steps[0]}`} style={{ marginTop: 6, justifySelf: "start" }}>
                  Start workflow
                </a>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
