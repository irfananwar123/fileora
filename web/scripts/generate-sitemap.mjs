/**
 * generate-sitemap.mjs
 * Generates public/sitemap.xml with all tool, preset, and core URLs.
 * Run before `next build` so the static export includes the sitemap.
 */

import fs from "node:fs";
import path from "node:path";

const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const SITEMAP_PATH = path.join(PUBLIC_DIR, "sitemap.xml");
const SITE_URL = "https://www.filetopdf.in";
const LAST_MOD = new Date().toISOString();

function urlEntry(loc, priority = "0.8", freq = "weekly") {
  return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${LAST_MOD}</lastmod>\n    <changefreq>${freq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
}

// Extract tool IDs from lib/tools.ts (makeTool calls)
const toolsSrc = fs.readFileSync(path.join(process.cwd(), "lib/tools.ts"), "utf8");
const toolIds = [...toolsSrc.matchAll(/id:\s*"([^"]+)"/g)].map((m) => m[1]);

// Extract preset slugs from lib/seo-presets.ts
const presetsSrc = fs.readFileSync(path.join(process.cwd(), "lib/seo-presets.ts"), "utf8");
const presetSlugs = [...presetsSrc.matchAll(/slug:\s*"([^"]+)"/g)].map((m) => m[1]);

const allSlugs = [...new Set([...toolIds, ...presetSlugs])].sort();

function generateSitemap() {
  const urls = [];

  // Core pages
  urls.push(urlEntry(SITE_URL, "1.0", "daily"));
  urls.push(urlEntry(`${SITE_URL}/tools`, "0.9", "daily"));
  urls.push(urlEntry(`${SITE_URL}/pricing`, "0.8", "weekly"));
  urls.push(urlEntry(`${SITE_URL}/contact`, "0.5", "monthly"));

  // All tool + preset pages
  for (const slug of allSlugs) {
    urls.push(urlEntry(`${SITE_URL}/${slug}`));
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join("\n")}
</urlset>`;

  fs.writeFileSync(SITEMAP_PATH, xml, "utf8");
  console.log(`Sitemap written: ${SITEMAP_PATH} (${urls.length} URLs)`);
}

generateSitemap();
