import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const cloudflareRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(cloudflareRoot, "..");

export function normalizeGuestToolIds(values) {
  return Array.from(
    new Set(
      values
        .map((value) => String(value).trim().toLowerCase())
        .filter(Boolean),
    ),
  ).sort();
}

function requireMatch(source, pattern, label) {
  const match = pattern.exec(source);
  if (!match) throw new Error(`Could not find ${label}`);
  return match[1];
}

function quotedValues(block) {
  return Array.from(block.matchAll(/["']([^"']+)["']/g), (match) => match[1]);
}

export function parsePythonGuestToolIds(source) {
  const block = requireMatch(
    source,
    /GUEST_TOOL_IDS\s*=\s*frozenset\(\{([\s\S]*?)\}\)/,
    "GUEST_TOOL_IDS in fileora/tools.py",
  );
  return normalizeGuestToolIds(quotedValues(block));
}

export function parseWebGuestToolIds(source) {
  const block = requireMatch(
    source,
    /export\s+const\s+GUEST_TOOL_IDS\s*=\s*\[([\s\S]*?)\]\s+as\s+const/,
    "GUEST_TOOL_IDS in web/lib/tools.ts",
  );
  return normalizeGuestToolIds(quotedValues(block));
}

export function parseWranglerGuestToolIds(source) {
  const raw = requireMatch(
    source,
    /"GUEST_TOOL_IDS"\s*:\s*"([^"]*)"/,
    '"GUEST_TOOL_IDS" in cloudflare/wrangler.jsonc',
  );
  return normalizeGuestToolIds(raw.split(","));
}

export function parseWorkerGuestToolIds(source) {
  const raw = requireMatch(
    source,
    /const\s+DEFAULT_GUEST_TOOL_IDS\s*=\s*"([^"]*)"/,
    "DEFAULT_GUEST_TOOL_IDS in cloudflare/src/worker.mjs",
  );
  return normalizeGuestToolIds(raw.split(","));
}

export function assertGuestToolParity({ root = repoRoot } = {}) {
  const sources = {
    "fileora/tools.py": parsePythonGuestToolIds(
      readFileSync(resolve(root, "fileora", "tools.py"), "utf8"),
    ),
    "web/lib/tools.ts": parseWebGuestToolIds(
      readFileSync(resolve(root, "web", "lib", "tools.ts"), "utf8"),
    ),
    "cloudflare/wrangler.jsonc": parseWranglerGuestToolIds(
      readFileSync(resolve(root, "cloudflare", "wrangler.jsonc"), "utf8"),
    ),
    "cloudflare/src/worker.mjs": parseWorkerGuestToolIds(
      readFileSync(resolve(root, "cloudflare", "src", "worker.mjs"), "utf8"),
    ),
  };
  const expected = sources["fileora/tools.py"];
  if (!expected.length) throw new Error("GUEST_TOOL_IDS is empty in fileora/tools.py");
  for (const [label, values] of Object.entries(sources)) {
    if (values.join(",") !== expected.join(",")) {
      throw new Error(
        `GUEST_TOOL_IDS mismatch: ${label} has [${values.join(", ")}], expected [${expected.join(", ")}] from fileora/tools.py`,
      );
    }
  }
  return expected;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const ids = assertGuestToolParity();
  console.log(`GUEST_TOOL_IDS parity verified: ${ids.join(", ")}`);
}
