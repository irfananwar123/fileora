import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ALL_SLUGS, getTool } from "@/lib/tools";
import { SITE_URL } from "@/lib/tools-config";
import LegacyToolRedirect from "@/components/seo/LegacyToolRedirect";

export function generateStaticParams() {
  return ALL_SLUGS.map((slug) => ({ slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const tool = getTool(slug);
  if (!tool) return { title: "Tool not found" };
  const url = `${SITE_URL}/${slug}`;
  return {
    title: tool.name,
    description: tool.description,
    alternates: { canonical: url },
    robots: { index: false, follow: true },
  };
}

export default async function LegacyToolPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tool = getTool(slug);
  if (!tool) notFound();
  return <LegacyToolRedirect slug={slug} />;
}
