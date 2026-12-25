import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";

/**
 * Cloudflare Pages advanced mode: `/functions`-free `_worker.js` at the output
 * root runs Worker code for every request, and Pages provides `env.ASSETS` for
 * the static export. Bundle the Worker so Pages does not need module imports.
 */
export const PAGES_ROUTES = { version: 1, include: ["/*"], exclude: [] };

export async function writePagesArtifacts({ cloudflareRoot, distRoot }) {
  await build({
    entryPoints: [resolve(cloudflareRoot, "src", "worker.mjs")],
    outfile: resolve(distRoot, "_worker.js"),
    bundle: true,
    format: "esm",
    target: "es2022",
    platform: "neutral",
    mainFields: ["module", "main", "browser"],
    conditions: ["worker", "browser", "import"],
    logLevel: "silent",
  });
  writeFileSync(resolve(distRoot, "_routes.json"), `${JSON.stringify(PAGES_ROUTES, null, 2)}\n`);
}
