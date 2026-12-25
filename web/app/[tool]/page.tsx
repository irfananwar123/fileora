import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ToolWorkspace from "@/components/workspace/ToolWorkspace";
import { getToolConfig, TOOL_SLUGS, SITE_URL } from "@/lib/tools-config";
import { ALL_TOOLS } from "@/lib/tools";

export function generateStaticParams() {
  return TOOL_SLUGS.map((tool) => ({ tool }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ tool: string }> }): Promise<Metadata> {
  const { tool } = await params;
  const config = getToolConfig(tool);
  if (!config) return { title: "Tool not found" };
  const url = `${SITE_URL}/${config.slug}`;
  return {
    title: config.seo.title,
    description: config.seo.description,
    keywords: config.seo.keywords,
    alternates: { canonical: url },
    openGraph: {
      title: config.seo.title,
      description: config.seo.description,
      url,
      siteName: "Fileora",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: config.seo.title,
      description: config.seo.description,
    },
  };
}

function relatedTools(slug: string) {
  const picks = ["compress-pdf", "merge-pdf", "split-pdf", "pdf-to-docx", "edit-pdf", "ai-pdf"];
  return picks
    .filter((s) => s !== slug)
    .map((s) => ALL_TOOLS.find((t) => t.id === s))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .slice(0, 6);
}

export default async function ToolPage({ params }: { params: Promise<{ tool: string }> }) {
  const { tool } = await params;
  const config = getToolConfig(tool);
  if (!config) notFound();

  const url = `${SITE_URL}/${config.slug}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: config.name,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        url,
        description: config.seo.description,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        publisher: { "@type": "Organization", name: "Fileora", url: SITE_URL },
      },
      {
        "@type": "FAQPage",
        mainEntity: config.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: { "@type": "Answer", text: faq.answer },
        })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "Tools", item: `${SITE_URL}/tools` },
          { "@type": "ListItem", position: 3, name: config.name, item: url },
        ],
      },
    ],
  };

  const related = relatedTools(config.slug);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <ToolWorkspace tool={config.source} />

      <section className="section" aria-labelledby="tool-seo-heading">
        <div className="shell">
          <div className="section__head">
            <div>
              <span className="eyebrow eyebrow--violet">How it works</span>
              <h2 className="section-title section-title--left" id="tool-seo-heading">
                {config.seo.h1}
              </h2>
              <p className="section-sub" style={{ marginLeft: 0, textAlign: "left" }}>
                {config.seo.subtitle}
              </p>
            </div>
          </div>

          <div className="feature-grid" style={{ marginBottom: 24 }}>
            <article className="card">
              <div className="card__icon" aria-hidden="true">1</div>
              <h3 className="card__title">Upload your file</h3>
              <p className="card__sub">Choose your file and select {config.name} options.</p>
            </article>
            <article className="card">
              <div className="card__icon" aria-hidden="true">2</div>
              <h3 className="card__title">Process securely</h3>
              <p className="card__sub">Fileora runs the tool workflow with clear plan limits and account controls.</p>
            </article>
            <article className="card">
              <div className="card__icon" aria-hidden="true">3</div>
              <h3 className="card__title">Download the result</h3>
              <p className="card__sub">Get your output fast and continue with related tools if needed.</p>
            </article>
          </div>

          <div className="faq-grid" aria-label={`${config.name} frequently asked questions`}>
            {config.faqs.map((faq) => (
              <details className="faq" key={faq.question}>
                <summary>{faq.question}</summary>
                <p>{faq.answer}</p>
              </details>
            ))}
          </div>

          <div style={{ marginTop: 24, display: "flex", gap: 10, flexWrap: "wrap" }} aria-label="Related tools">
            {related.map((t) => (
              <a key={t.id} className="chip" href={`/${t.id}`}>
                {t.name}
              </a>
            ))}
            <a className="chip" href="/tools">All tools</a>
          </div>
        </div>
      </section>
    </>
  );
}
