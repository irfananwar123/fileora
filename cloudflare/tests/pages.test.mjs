import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PAGES_ROUTES, writePagesArtifacts } from "../pages.mjs";

const cloudflareRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const SECRET = "test-cloudflare-proxy-secret-0123456789abcdef";
const originalFetch = globalThis.fetch;

test("P1: Pages advanced-mode output is self-contained and routes APIs through the Worker", async () => {
  const dist = mkdtempSync(join(tmpdir(), "fileora-pages-"));
  try {
    await writePagesArtifacts({ cloudflareRoot, distRoot: dist });
    const workerPath = join(dist, "_worker.js");
    const routesPath = join(dist, "_routes.json");
    assert.ok(existsSync(workerPath), "dist/_worker.js exists");
    assert.ok(existsSync(routesPath), "dist/_routes.json exists");

    const routes = JSON.parse(readFileSync(routesPath, "utf8"));
    assert.deepEqual(routes, { version: 1, include: ["/*"], exclude: [] });
    assert.deepEqual(PAGES_ROUTES, routes);

    const source = readFileSync(workerPath, "utf8");
    assert.doesNotMatch(source, /from\s+["']\.\/backend-config\.mjs["']/);
    assert.doesNotMatch(source, /from\s+["']\.\.\/\.\.\//);
    assert.match(source, /backend-4sw7\.onrender\.com/);
    assert.doesNotMatch(source, /fileora-backend\.onrender\.com/);

    const bundled = await import(pathToFileURL(workerPath).href);
    assert.equal(typeof bundled.default?.fetch, "function");

    const backendRequests = [];
    globalThis.fetch = async (url) => {
      backendRequests.push(String(url));
      return new Response(JSON.stringify({ user: null, plan: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    const assetRequests = [];
    const env = {
      CLOUDFLARE_PROXY_SECRET: SECRET,
      ASSETS: {
        async fetch(request) {
          assetRequests.push(new URL(request.url).pathname);
          return new Response("<html>asset</html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        },
      },
    };
    const headers = { "CF-Connecting-IP": "203.0.113.10" };

    // Pages would otherwise answer /api/session and /login with 404. The
    // bundled Worker must proxy them to Render and still serve static pages.
    for (const path of ["/api/session", "/login?next=%2Ftools"]) {
      const response = await bundled.default.fetch(
        new Request(`https://fileora-1ki.pages.dev${path}`, { headers }),
        env,
      );
      assert.equal(response.status, 200, path);
      assertSecurityHeaders(response.headers, path);
    }
    assert.deepEqual(
      backendRequests.map((url) => new URL(url).pathname),
      ["/api/session", "/login"],
    );
    assert.equal(new URL(backendRequests[0]).origin, "https://fileora-backend-4sw7.onrender.com");

    const home = await bundled.default.fetch(
      new Request("https://fileora-1ki.pages.dev/", { headers }),
      env,
    );
    assert.equal(home.status, 200);
    assert.equal(await home.text(), "<html>asset</html>");
    assert.deepEqual(assetRequests, ["/"]);

    const secret = await bundled.default.fetch(
      new Request("https://fileora-1ki.pages.dev/_worker.js", { headers }),
      env,
    );
    assert.equal(secret.status, 404);
    assert.deepEqual(assetRequests, ["/"]);
  } finally {
    globalThis.fetch = originalFetch;
    rmSync(dist, { recursive: true, force: true });
  }
});

function assertSecurityHeaders(headers, label = "") {
  assert.equal(headers.get("Strict-Transport-Security"), "max-age=31536000; includeSubDomains", label);
  assert.equal(headers.get("X-Content-Type-Options"), "nosniff", label);
  assert.equal(headers.get("X-Frame-Options"), "SAMEORIGIN", label);
}
