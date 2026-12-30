import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ToolWorkspace from "@/components/workspace/ToolWorkspace";
import { ToolShowcase } from "@/components/tools/ToolShowcase";
import OpenToolsLink from "@/components/layout/OpenToolsLink";
import { getToolConfig, TOOL_SLUGS, SITE_URL } from "@/lib/tools-config";
import { ALL_TOOLS, getTool } from "@/lib/tools";

export function generateStaticParams() {
  return TOOL_SLUGS.map((slug) => ({ slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const config = getToolConfig(slug);
  if (!config) return { title: "Tool not found" };
  const url = `${SITE_URL}/${config.slug}`;
  return {
    title: config.seo.title,
    description: config.seo.description,
    alternates: { canonical: url },
    robots: { index: false, follow: true },
  };
}

function relatedTools(slug: string) {
  const picks = ["compress-pdf", "merge-pdf", "split-pdf", "pdf-to-docx", "edit-pdf", "ai-pdf", "pdf-to-jpg", "image-to-pdf"];
  return picks
    .filter((s) => s !== slug)
    .map((s) => ALL_TOOLS.find((t) => t.id === s))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .slice(0, 8);
}

export default async function LegacyToolPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const config = getToolConfig(slug);
  const tool = getTool(slug);
  if (!config || !tool) notFound();
  const related = relatedTools(slug);
  return (
    <>
      <div id="tool-workspace" />
            <ToolWorkspace tool={tool} />
            <ToolShowcase tool={tool} />
      <section className="tool-related-top" aria-label="Related tools">
        <div className="shell">
          <div className="tool-related-top__head">
            <span className="eyebrow eyebrow--violet">Related tools</span>
            <h2 className="tool-related-top__title">Keep working with your PDF</h2>
          </div>
          <div className="tool-related-top__grid">
            {related.map((t) => (
              <a key={t.id} className="tool-related-top__card" href={`/${t.id}`}>
                <span className="tool-related-top__img">
                  <img src={`/images/tools/${t.id}.svg`} alt="" loading="lazy" decoding="async" width={56} height={56} />
                </span>
                <span className="tool-related-top__meta">
                  <span className="tool-related-top__name">{t.name}</span>
                  <span className="tool-related-top__desc">{t.description}</span>
                </span>
              </a>
            ))}
          </div>
        </div>
      </section>
      <section className="tool-seo" aria-labelledby="tool-seo-heading">
        <div className="shell">
          <div className="tool-seo__head">
            <span className="eyebrow eyebrow--violet">How it works</span>
            <h2 className="tool-seo__title" id="tool-seo-heading">{config.seo.h1}</h2>
            <p className="tool-seo__sub">{config.seo.subtitle}</p>
          </div>
          <div className="tool-seo__steps">
            <article className="tool-seo__step"><div className="tool-seo__step-num">01</div><div className="tool-seo__step-icon" aria-hidden="true"><img src={`/images/tools/${config.slug}.svg`} alt="" width={44} height={44} loading="lazy" decoding="async" /></div><h3>Upload your file</h3><p>Select your file and choose the {config.name} options that fit your task.</p></article>
            <article className="tool-seo__step"><div className="tool-seo__step-num">02</div><div className="tool-seo__step-icon tool-seo__step-icon--accent" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg></div><h3>Process securely</h3><p>File to PDF runs the workflow with clear plan limits and server-side account checks.</p></article>
            <article className="tool-seo__step"><div className="tool-seo__step-num">03</div><div className="tool-seo__step-icon tool-seo__step-icon--ok" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 6 9 17l-5-5"/></svg></div><h3>Download result</h3><p>Get your output fast and continue with another tool when you need it.</p></article>
          </div>
          <div className="tool-seo__faq-wrap">
            <div className="tool-seo__faq-head"><span className="eyebrow">FAQ</span><h3 className="tool-seo__faq-title">Questions about {config.name}</h3></div>
            <div className="tool-seo__faq-grid">
              {config.faqs.map((faq) => (
                <details className="tool-seo__faq" key={faq.question}><summary><span>{faq.question}</span><span className="tool-seo__faq-plus" aria-hidden="true">+</span></summary><p>{faq.answer}</p></details>
              ))}
            </div>
          </div>
          <div className="tool-seo__bottom-links" aria-label="More tools">
            <span className="tool-seo__bottom-label">More useful tools:</span>
            {related.map((t) => (<a key={t.id} className="chip" href={`/${t.id}`}>{t.name}</a>))}
            <OpenToolsLink className="chip chip--primary">All tools</OpenToolsLink>
          </div>
        </div>
      </section>
    </>
  );
}
