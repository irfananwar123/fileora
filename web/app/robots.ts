import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/tools-config";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  const base = SITE_URL.replace(/\/$/, "");
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/api/", "/s/", "/billing"],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
