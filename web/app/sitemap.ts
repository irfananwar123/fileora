import type { MetadataRoute } from "next";
import { TOOL_SLUGS, SITE_URL } from "@/lib/tools-config";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = SITE_URL.replace(/\/$/, "");
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${base}/pricing`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${base}/tools`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/workflows`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/api-docs`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/contact`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/terms`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${base}/refunds-cancellations`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
  ];

  const toolRoutes: MetadataRoute.Sitemap = TOOL_SLUGS.map((slug) => ({
    url: `${base}/${slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.9,
  }));

  return [...staticRoutes, ...toolRoutes];
}
