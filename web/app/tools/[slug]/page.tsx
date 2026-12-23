import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ToolWorkspace from "@/components/workspace/ToolWorkspace";
import { ALL_SLUGS, getTool } from "@/lib/tools";

export function generateStaticParams() {
  return ALL_SLUGS.map((slug) => ({ slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const tool = getTool(slug);
  if (!tool) return { title: "Tool not found" };
  return {
    title: tool.name,
    description: tool.description,
  };
}

export default async function ToolPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tool = getTool(slug);
  if (!tool) notFound();
  return <ToolWorkspace tool={tool} />;
}
