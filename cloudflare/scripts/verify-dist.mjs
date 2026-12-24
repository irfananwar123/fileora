import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");

const failures = [];
function check(condition, message) {
  if (condition) {
    console.log(`PASS: ${message}`);
  } else {
    failures.push(message);
    console.error(`FAIL: ${message}`);
  }
}

// 1. Required HTML files exist at the dist root.
for (const name of [
  "index.html",
  "tools.html",
  "pricing.html",
  "workflows.html",
  "api-docs.html",
  "404.html",
  "_not-found.html",
]) {
  check(existsSync(join(dist, name)), `dist root has ${name}`);
}

// 2. index.html is the real homepage (not the Next.js 404 page).
const indexHtml = readFileSync(join(dist, "index.html"), "utf8");
const notFoundHtml = readFileSync(join(dist, "_not-found.html"), "utf8");
check(indexHtml.includes("<title>Fileora Studio"), "index.html has the Fileora Studio title");
check(
  indexHtml.includes("The PDF workspace for people in a hurry"),
  "index.html contains the homepage hero text",
);
check(indexHtml !== notFoundHtml, "index.html is not the same as _not-found.html");
check(
  notFoundHtml.includes("This page wandered off."),
  "_not-found.html contains the not-found marker",
);
check(
  !indexHtml.includes('class="section-title">This page wandered off.'),
  "index.html does not render the not-found heading",
);

// 3. No HTML file may reference the Render /static/studio_app/ prefix.
function listHtmlFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listHtmlFiles(full));
    else if (entry.name.endsWith(".html")) out.push(full);
  }
  return out;
}
const htmlFiles = listHtmlFiles(dist);
let studioPrefixFound = false;
for (const file of htmlFiles) {
  const content = readFileSync(file, "utf8");
  if (content.includes("/static/studio_app/")) {
    studioPrefixFound = true;
    console.error(`FAIL: ${file} references /static/studio_app/`);
    failures.push(`${file} references /static/studio_app/`);
  }
}
check(!studioPrefixFound, "no HTML file references /static/studio_app/");

// 4. Required Next.js CSS chunk files exist (actual names from the build).
const cssChunks = ["2ckm4rs6gogdn.css", "3i1n1tbb2j9uf.css"];
for (const css of cssChunks) {
  const path = join(dist, "_next/static/chunks", css);
  check(existsSync(path), `dist/_next/static/chunks/${css} exists`);
}

// 5. Every /_next/static/... and /static/assets/... file referenced in index.html exists.
const assetRefRegex = /(?:href|src)="(\/[^"]+)"/g;
const refs = new Set();
let match;
while ((match = assetRefRegex.exec(indexHtml)) !== null) {
  refs.add(match[1].split("?")[0]);
}
for (const ref of refs) {
  if (!ref.startsWith("/_next/static/") && !ref.startsWith("/static/assets/")) continue;
  const path = join(dist, ref);
  check(existsSync(path), `referenced asset exists: ${ref}`);
}

// 6. Known static assets exist.
check(existsSync(join(dist, "static/assets/logo-mark.svg")), "static/assets/logo-mark.svg exists");
check(
  existsSync(join(dist, "static/assets/tools/compress-pdf.svg")),
  "static/assets/tools/compress-pdf.svg exists",
);

// 7. For every HTML file in dist, every referenced local file asset exists.
for (const file of htmlFiles) {
  const content = readFileSync(file, "utf8");
  const localRefs = new Set();
  const re = /(?:href|src)="(\/[^"]+)"/g;
  while ((match = re.exec(content)) !== null) {
    localRefs.add(match[1].split("?")[0]);
  }
  for (const ref of localRefs) {
    // Route links (no file extension) are handled by Cloudflare html_handling.
    if (!/\.[a-zA-Z0-9]+$/.test(ref)) continue;
    // Skip Next data route-like refs that may not be plain files in this export shape.
    if (ref.startsWith("/_next/data/")) continue;
    const path = join(dist, ref);
    check(existsSync(path), `asset referenced by ${basename(file)} exists: ${ref}`);
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exitCode = 1;
} else {
  console.log("\nAll dist verification checks passed");
}
