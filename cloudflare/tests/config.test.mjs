import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { STATIC_SECURITY_HEADERS, renderStaticHeaders } from "../static-headers.mjs";
import { assertGuestToolParity } from "../validate-config.mjs";

const cloudflareRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = resolve(cloudflareRoot, "..");

test("L1: static asset headers include consistent security headers, HSTS and caching", () => {
  const headerMap = Object.fromEntries(STATIC_SECURITY_HEADERS);
  assert.equal(headerMap["X-Content-Type-Options"], "nosniff");
  assert.equal(headerMap["X-Frame-Options"], "SAMEORIGIN");
  assert.equal(headerMap["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.equal(headerMap["Permissions-Policy"], "camera=(), microphone=(), geolocation=()");
  assert.equal(
    headerMap["Strict-Transport-Security"],
    "max-age=31536000; includeSubDomains",
  );
  const rendered = renderStaticHeaders();
  assert.match(rendered, /^\/\*/);
  assert.match(rendered, /Strict-Transport-Security: max-age=31536000; includeSubDomains/);
  assert.match(rendered, /\/_next\/static\/\*[\s\S]*Cache-Control: public, max-age=31536000, immutable/);
  assert.match(rendered, /\/static\/studio\/\*[\s\S]*Cache-Control: public, max-age=86400/);

  const builtHeaders = resolve(cloudflareRoot, "dist", "_headers");
  if (existsSync(builtHeaders)) {
    assert.equal(readFileSync(builtHeaders, "utf8"), rendered);
  }
});

test("L3: GUEST_TOOL_IDS stay identical across Flask, web, Wrangler and Worker", () => {
  const ids = assertGuestToolParity();
  assert.deepEqual(ids, ["compress-pdf", "merge-pdf", "split-pdf"]);
});

test("L2/M1: all requests pass through Worker and secrets are not stored in Wrangler vars", () => {
  const wrangler = readFileSync(resolve(cloudflareRoot, "wrangler.jsonc"), "utf8");
  assert.match(wrangler, /"run_worker_first"\s*:\s*true/);
  assert.doesNotMatch(wrangler, /"CLOUDFLARE_PROXY_SECRET"\s*:/);
  assert.doesNotMatch(wrangler, /"CASHFREE_/);
});

test("Render remains configured with payments disabled and unchanged start command", () => {
  const render = readFileSync(resolve(repoRoot, "render.yaml"), "utf8");
  assert.match(render, /startCommand:\s*gunicorn app:app --bind 0\.0\.0\.0:\$PORT/);
  assert.match(render, /key:\s*ENABLE_PAYMENTS\s*\n\s*value:\s*"false"/);
  assert.doesNotMatch(render, /CLOUDFLARE_BUILD|CLOUDFLARE_PROXY_SECRET/);
});
