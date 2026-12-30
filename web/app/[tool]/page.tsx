import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ToolWorkspace from "@/components/workspace/ToolWorkspace";
import { LOCAL_CUSTOM_TOOLS } from "@/components/tools/local/registry";
import OpenToolsLink from "@/components/layout/OpenToolsLink";
import {
  getToolConfig,
  TOOL_SLUGS,
  SEO_PRESET_SLUGS,
  ALL_PAGE_SLUGS,
  SITE_URL,
  getSeoPreset,
  isSeoPreset,
} from "@/lib/tools-config";
import { SEO_PRESETS, type SeoPreset } from "@/lib/seo-presets";
import { ALL_TOOLS } from "@/lib/tools";

export function generateStaticParams() {
  return ALL_PAGE_SLUGS.map((tool) => ({ tool }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ tool: string }> }): Promise<Metadata> {
  const { tool } = await params;
  const config = getToolConfig(tool);
  if (!config) return { title: "Tool not found" };

  const isPreset = isSeoPreset(tool);
  const url = `${SITE_URL}/${config.slug}`;
  const preset = config.preset;

  return {
    title: config.seo.title,
    description: config.seo.description,
    keywords: config.seo.keywords,
    alternates: {
      canonical: url,
      languages: {
        "en-IN": `${SITE_URL}/${config.slug}`,
        en: `${SITE_URL}/${config.slug}`,
        "x-default": `${SITE_URL}/${config.slug}`,
      },
    },
    openGraph: {
      title: config.seo.title,
      description: config.seo.description,
      url,
      siteName: "File to PDF",
      type: "website",
      images: preset
        ? [{ url: `/images/tools/${preset.toolId}.webp`, width: 1200, height: 750, alt: config.seo.title }]
        : [{ url: `/images/tools/${config.slug}.webp`, width: 1200, height: 750, alt: config.seo.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: config.seo.title,
      description: config.seo.description,
      images: preset
        ? [{ url: `/images/tools/${preset.toolId}.webp` }]
        : [{ url: `/images/tools/${config.slug}.webp` }],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
  };
}

function relatedTools(slug: string) {
  const picks = [
    "compress-pdf",
    "merge-pdf",
    "split-pdf",
    "pdf-to-docx",
    "pdf-to-excel",
    "edit-pdf",
    "ai-pdf",
    "ocr-pdf",
  ];
  return picks
    .filter((s) => s !== slug)
    .map((s) => ALL_TOOLS.find((t) => t.id === s))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .slice(0, 8);
}

export default async function ToolPage({ params }: { params: Promise<{ tool: string }> }) {
  const { tool } = await params;
  const config = getToolConfig(tool);
  if (!config) notFound();

  const url = `${SITE_URL}/${config.slug}`;
  const preset = config.preset;
  const presetTool = preset ? preset.toolId : config.slug;
  const workspaceTool =
    preset ? (ALL_TOOLS.find((t) => t.id === preset.toolId) ?? config.source) : config.source;
  if (!workspaceTool) notFound();

  const isServerTool = Boolean(workspaceTool.serverOnly);
  const stepTwoName = isServerTool ? "Process on our server" : "Run on your device";
  const stepTwoText = isServerTool
    ? "The file is sent to our server for processing and deleted automatically on a 24-hour schedule. You can also press Delete my file now on the result screen."
    : "Your file is processed in your browser tab and is not uploaded to File to PDF.";

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: config.name,
        applicationCategory: "UtilitiesApplication",
        operatingSystem: "Any (Web Browser, Android, iOS, Windows, macOS)",
        url,
        description: config.seo.description,
        offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
        publisher: { "@type": "Organization", name: "File to PDF", url: SITE_URL },
        featureList: config.seo.keywords,
      },
      {
        "@type": "WebSite",
        name: "File to PDF",
        url: SITE_URL,
        potentialAction: {
          "@type": "SearchAction",
          target: `${SITE_URL}/tools?q={search_term_string}`,
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "HowTo",
        name: `How to use ${config.name}`,
        description: config.seo.subtitle,
        step: [
          {
            "@type": "HowToStep",
            name: "Add your file",
            text: `Select your file and choose the ${config.name} options that fit your task.`,
          },
          {
            "@type": "HowToStep",
            name: stepTwoName,
            text: stepTwoText,
          },
          {
            "@type": "HowToStep",
            name: "Download result",
            text: "Follow the progress bar, then save the output and continue with another tool when you need it.",
          },
        ],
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
  const CustomLocalTool = LOCAL_CUSTOM_TOOLS[workspaceTool.id];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      {CustomLocalTool ? (
        <CustomLocalTool tool={workspaceTool} />
      ) : (
        <ToolWorkspace
          tool={workspaceTool}
          presetOptions={preset?.presetOptions}
          forceOptionKey={preset?.forceOptionKey}
        />
      )}

      <section className="tool-related-top" aria-label="More useful tools">
        <div className="shell">
          <div className="tool-related-top__head">
            <div>
              <span className="eyebrow eyebrow--violet">More useful tools</span>
              <h2 className="tool-related-top__title">Try another popular tool</h2>
            </div>
            <OpenToolsLink className="btn btn--small btn--ghost">See all tools</OpenToolsLink>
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
            <article className="tool-seo__step">
              <div className="tool-seo__step-num">01</div>
              <div className="tool-seo__step-icon" aria-hidden="true">
                <img src={`/images/tools/${presetTool}.svg`} alt="" width={44} height={44} loading="lazy" decoding="async" />
              </div>
              <h3>Add your file</h3>
              <p>Select your file and choose the {config.name} options that fit your task.</p>
            </article>
            <article className="tool-seo__step">
              <div className="tool-seo__step-num">02</div>
              <div className="tool-seo__step-icon tool-seo__step-icon--accent" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
                </svg>
              </div>
              <h3>{stepTwoName}</h3>
              <p>{stepTwoText}</p>
            </article>
            <article className="tool-seo__step">
              <div className="tool-seo__step-num">03</div>
              <div className="tool-seo__step-icon tool-seo__step-icon--ok" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20 6 9 17l-5-5"/>
                </svg>
              </div>
              <h3>Download result</h3>
              <p>Get your output fast and continue with another tool when you need it.</p>
            </article>
          </div>

          <div className="tool-seo__faq-wrap">
            <div className="tool-seo__faq-head">
              <span className="eyebrow">FAQ</span>
              <h3 className="tool-seo__faq-title">Questions about {config.name}</h3>
            </div>
            <div className="tool-seo__faq-grid">
              {config.faqs.map((faq) => (
                <details className="tool-seo__faq" key={faq.question}>
                  <summary>
                    <span>{faq.question}</span>
                    <span className="tool-seo__faq-plus" aria-hidden="true">+</span>
                  </summary>
                  <p>{faq.answer}</p>
                </details>
              ))}
            </div>
          </div>

          <div className="tool-seo__bottom-links" aria-label="More tools">
            <span className="tool-seo__bottom-label">More useful tools:</span>
            {related.map((t) => (
              <a key={t.id} className="chip" href={`/${t.id}`}>{t.name}</a>
            ))}
            <OpenToolsLink className="chip chip--primary">All tools</OpenToolsLink>
          </div>
        </div>
      </section>

    </>
  );
}
