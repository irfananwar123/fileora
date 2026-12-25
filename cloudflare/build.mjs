import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderStaticHeaders } from "./static-headers.mjs";
import { assertGuestToolParity } from "./validate-config.mjs";
import { writePagesArtifacts } from "./pages.mjs";

const cloudflareRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(cloudflareRoot, "..");
const webRoot = resolve(repoRoot, "web");
const distRoot = resolve(cloudflareRoot, "dist");

// Fail the build if the Cloudflare/Web guest allowlists drift from the
// authoritative Flask allowlist in fileora/tools.py.
assertGuestToolParity({ root: repoRoot });

// The Android build script requires the Flask static folders inside the
// exported web root for client-side PDF.js/Tesseract workers and samples.
// Keep the same parity for the Cloudflare static bundle without changing
// Render's build or Render's committed export in fileora/static/studio_app.
const publicStatic = resolve(webRoot, "public", "static");
for (const name of ["assets", "samples", "studio"]) {
  const source = resolve(repoRoot, "fileora", "static", name);
  if (!existsSync(source)) throw new Error(`Missing static source: ${source}`);
  const target = resolve(publicStatic, name);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true });
}

const nextBin = resolve(webRoot, "node_modules", "next", "dist", "bin", "next");
if (!existsSync(nextBin)) throw new Error("Next.js is not installed in web/node_modules. Run npm ci in web/ first.");

const build = spawnSync(process.execPath, [nextBin, "build"], {
  cwd: webRoot,
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "production",
    CLOUDFLARE_BUILD: "1",
    ANDROID_BUILD: "0",
  },
});
if (build.status !== 0) process.exit(build.status ?? 1);

const outRoot = resolve(webRoot, "out");
const required = [
  "index.html",
  "pricing.html",
  "tools.html",
  "tools/ai-pdf.html",
  "api-docs.html",
  "workflows.html",
  "404.html",
  "static/assets/logo-mark.svg",
  "static/samples/sample.pdf",
  "static/studio/pdf.worker.min.mjs",
  "static/studio/tesseract/worker.min.js",
  "static/studio/tessdata",
  "static/studio/pdfjs/standard_fonts",
  "static/studio/pdfjs/cmaps",
];
for (const relative of required) {
  if (!existsSync(resolve(outRoot, relative))) {
    throw new Error(`Cloudflare export is missing required file: out/${relative}`);
  }
}

// Guard against accidentally shipping a Render-prefixed export to the
// Cloudflare root. This keeps the existing Render assetPrefix untouched.
const pricingHtml = readFileSync(resolve(outRoot, "pricing.html"), "utf8");
if (pricingHtml.includes("/static/studio_app/")) {
  throw new Error("Cloudflare export still uses the Render /static/studio_app asset prefix.");
}
if (!pricingHtml.includes("/_next/static/")) {
  throw new Error("Cloudflare export is missing root-relative /_next/static/ assets.");
}

rmSync(distRoot, { recursive: true, force: true });
mkdirSync(distRoot, { recursive: true });
cpSync(outRoot, distRoot, { recursive: true });

// Cloudflare Pages advanced mode: emit a self-contained bundled _worker.js and
// a _routes.json that sends every request through it (including /login and
// /api/session, which Pages would otherwise answer with 404). The same dist
// also works for the Workers Static Assets deployment in wrangler.jsonc.
await writePagesArtifacts({ cloudflareRoot, distRoot });

// Cloudflare Static Assets headers (served from the asset directory, never
// exposed as a public file). Dynamic Worker/backend routes keep their own
// headers from Flask or the Worker.
writeFileSync(resolve(distRoot, "_headers"), renderStaticHeaders());

console.log(`Cloudflare static bundle ready: ${distRoot}`);
