import { cpSync, existsSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = resolve(webRoot, "..");
const publicStatic = resolve(webRoot, "public", "static");

// Flask serves these from /static on the server. The Android bundle has no
// Flask, so the same paths must exist inside the exported web root.
rmSync(publicStatic, { recursive: true, force: true });
for (const name of ["assets", "samples", "studio"]) {
  const source = resolve(repoRoot, "fileora", "static", name);
  if (!existsSync(source)) throw new Error(`Missing static source: ${source}`);
  cpSync(source, resolve(publicStatic, name), { recursive: true });
}

const required = [
  "static/assets/logo-mark.svg",
  "static/samples/sample.pdf",
  "static/studio/pdf.worker.min.mjs",
  "static/studio/tesseract/worker.min.js",
  "static/studio/tessdata",
  "static/studio/pdfjs/standard_fonts",
  "static/studio/pdfjs/cmaps",
];
for (const relative of required) {
  if (!existsSync(resolve(webRoot, "public", relative))) {
    throw new Error(`Required Android asset is missing: public/${relative}`);
  }
}

const nextBin = resolve(webRoot, "node_modules", "next", "dist", "bin", "next");
const result = spawnSync(process.execPath, [nextBin, "build"], {
  cwd: webRoot,
  stdio: "inherit",
  env: { ...process.env, ANDROID_BUILD: "1" },
});
if (result.status !== 0) process.exit(result.status ?? 1);

for (const relative of required) {
  if (!existsSync(resolve(webRoot, "out", relative))) {
    throw new Error(`Required asset was not exported to out/${relative}`);
  }
}
console.log(`Android export ready: ${resolve(webRoot, "out")}`);
