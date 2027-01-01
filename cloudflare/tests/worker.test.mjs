import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { afterEach, test } from "node:test";
import worker from "../src/worker.mjs";

const SECRET = "test-cloudflare-proxy-secret-0123456789abcdef";
const BACKEND = "https://render.fileora.test";
const ORIGIN = "https://studio.fileora.test";
const originalFetch = globalThis.fetch;

const SECURITY_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function silenceConsoleError() {
  const original = console.error;
  console.error = () => {};
  return () => {
    console.error = original;
  };
}

function expectedSignature(timestamp, clientIp, secret = SECRET) {
  return createHmac("sha256", secret)
    .update(`fileora-client-ip-v1\n${timestamp}\n${clientIp}`)
    .digest("hex");
}

function makeEnv({ assetHandler, ...overrides } = {}) {
  const assetsCalls = [];
  const env = {
    BACKEND_ORIGIN: BACKEND,
    GUEST_TOOL_IDS: "merge-pdf,split-pdf,compress-pdf",
    CLOUDFLARE_PROXY_SECRET: SECRET,
    UPSTREAM_RETRY_DELAY_MS: "0",
    ASSETS: {
      async fetch(request) {
        assetsCalls.push({ url: request.url, method: request.method });
        if (assetHandler) {
          const custom = await assetHandler(request);
          if (custom) return custom;
        }
        if (request.method === "HEAD") return new Response(null, { status: 200 });
        return new Response("<html>asset</html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        });
      },
    },
    ...overrides,
  };
  return { env, assetsCalls };
}

function makeRequest(path, init = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has("CF-Connecting-IP")) {
    headers.set("CF-Connecting-IP", "203.0.113.10");
  }
  return new Request(new URL(path, ORIGIN).toString(), { ...init, headers });
}

function assertSecurityHeaders(headers) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    assert.equal(headers.get(name), value, `missing/invalid ${name}`);
  }
}

function at(timeSeconds) {
  return Math.floor(timeSeconds / 1000);
}

test("H1: signs the Cloudflare-verified client IP and strips spoofed forwarding headers", async () => {
  const captured = [];
  globalThis.fetch = async (url, init) => {
    captured.push({ url: String(url), init });
    return new Response(JSON.stringify({ user: null }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const { env } = makeEnv();
  const request = makeRequest("/api/session", {
    headers: {
      "CF-Connecting-IP": "203.0.113.7",
      "X-Forwarded-For": "198.51.100.99",
      "X-Real-IP": "198.51.100.98",
      "Forwarded": "for=198.51.100.97",
      "X-Fileora-Client-IP": "198.51.100.1",
      "X-Fileora-Client-IP-Timestamp": "1",
      "X-Fileora-Client-IP-Signature": "0".repeat(64),
      Cookie: "session=abc",
    },
  });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 200);
  assert.equal(captured.length, 1);
  const outgoing = captured[0].init.headers;
  const signedIp = outgoing.get("X-Fileora-Client-IP");
  const timestamp = outgoing.get("X-Fileora-Client-IP-Timestamp");
  assert.equal(signedIp, "203.0.113.7");
  assert.match(timestamp, /^\d+$/);
  assert.ok(Math.abs(Number(timestamp) - at(Date.now())) <= 5);
  assert.equal(
    outgoing.get("X-Fileora-Client-IP-Signature"),
    expectedSignature(timestamp, signedIp),
  );
  assert.equal(outgoing.get("X-Forwarded-For"), null);
  assert.equal(outgoing.get("X-Real-IP"), null);
  assert.equal(outgoing.get("Forwarded"), null);
  assert.equal(outgoing.get("CF-Connecting-IP"), null);
  assert.equal(outgoing.get("Cookie"), "session=abc");
});

test("H1: fails closed when the shared secret is missing or too short", async () => {
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response("unexpected", { status: 200 });
  };
  const restore = silenceConsoleError();
  try {
    for (const secret of ["", "short-secret"]) {
      const { env } = makeEnv({ CLOUDFLARE_PROXY_SECRET: secret });
      const response = await worker.fetch(makeRequest("/api/session"), env);
      assert.equal(response.status, 503);
      assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
      assert.equal(response.headers.get("cache-control"), "no-store");
      assertSecurityHeaders(response.headers);
    }
  } finally {
    restore();
  }
  assert.equal(called, false);
});

test("H1: fails closed for a non-local backend without CF-Connecting-IP", async () => {
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response("unexpected", { status: 200 });
  };
  const restore = silenceConsoleError();
  try {
    const { env } = makeEnv();
    const request = makeRequest("/api/session", {
      headers: { "CF-Connecting-IP": "not-an-ip" },
    });
    const response = await worker.fetch(request, env);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assertSecurityHeaders(response.headers);
  } finally {
    restore();
  }
  assert.equal(called, false);
});

test("H1/CSRF: rewrites only an exact same-origin Origin to the backend origin", async () => {
  const origins = [];
  globalThis.fetch = async (_url, init) => {
    origins.push(init.headers.get("Origin"));
    return new Response("ok", { status: 200 });
  };
  const { env } = makeEnv();
  for (const origin of [ORIGIN, `${ORIGIN}/`, "https://evil.example"]) {
    const response = await worker.fetch(
      makeRequest("/api/jobs", {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "text/plain",
          "Content-Length": "1",
        },
        body: "x",
      }),
      env,
    );
    assert.equal(response.status, 200);
  }
  assert.deepEqual(origins, [BACKEND, BACKEND, "https://evil.example"]);
});

test("H2: overrides private API/download cache headers and strips server fingerprints", async () => {
  globalThis.fetch = async () =>
    new Response("private-pdf", {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "public, max-age=3600",
        ETag: '"private-etag"',
        "Last-Modified": "Wed, 21 Oct 2015 07:28:00 GMT",
        Server: "gunicorn",
        "X-Powered-By": "Flask",
        "X-Render-Origin-Server": "render",
        "Set-Cookie": "session=abc; Secure; HttpOnly; SameSite=Lax; Path=/",
      },
    });
  const { env } = makeEnv();

  const download = await worker.fetch(makeRequest("/api/jobs/job-1/download"), env);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("cache-control"), "private, no-store, max-age=0");
  assert.equal(download.headers.get("pragma"), "no-cache");
  assert.equal(download.headers.get("etag"), null);
  assert.equal(download.headers.get("last-modified"), null);
  assert.equal(download.headers.get("server"), null);
  assert.equal(download.headers.get("x-powered-by"), null);
  assert.equal(download.headers.get("x-render-origin-server"), null);
  assert.equal(
    download.headers.get("set-cookie"),
    "session=abc; Secure; HttpOnly; SameSite=Lax; Path=/",
  );
  assertSecurityHeaders(download.headers);
  await download.body.cancel();

  const session = await worker.fetch(makeRequest("/api/session"), env);
  assert.equal(session.headers.get("cache-control"), "private, no-store, max-age=0");
  await session.body.cancel();
});

test("M1: gates locked tool pages across .txt, nested RSC, encoded, case and slash variants", async () => {
  globalThis.fetch = async () => {
    throw new Error("backend must not be called without a cookie");
  };
  const lockedPaths = [
    "/tools/ai-pdf.txt",
    "/tools/ai-pdf/__next.tools/ai-pdf.txt",
    "/tools/%61i-pdf.txt",
    "/tools/AI-PDF.TXT",
    "/tools/ai-pdf.html",
    "/tools/ai-pdf/",
    "/tools/ai-pdf/?x=1",
  ];
  for (const path of lockedPaths) {
    const { env, assetsCalls } = makeEnv();
    const response = await worker.fetch(makeRequest(path), env);
    assert.equal(response.status, 302, path);
    assert.match(response.headers.get("location"), /^\/login\?next=.*&locked=1$/, path);
    assert.ok(
      assetsCalls.every(
        (call) =>
          call.method === "HEAD" && new URL(call.url).pathname === "/tools/ai-pdf",
      ),
      `unexpected asset access for ${path}: ${JSON.stringify(assetsCalls)}`,
    );
    assertSecurityHeaders(response.headers);
  }
});

test("M1: allows guest-tool page and RSC payload variants", async () => {
  globalThis.fetch = async () => {
    throw new Error("backend must not be called for guest tools");
  };
  const guestPaths = [
    "/tools/merge-pdf",
    "/tools/merge-pdf.txt",
    "/tools/merge-pdf/__next.tools/merge-pdf.txt",
    "/tools/MERGE-PDF.TXT",
    "/tools/merge-pdf/",
  ];
  for (const path of guestPaths) {
    const { env, assetsCalls } = makeEnv();
    const response = await worker.fetch(makeRequest(path), env);
    assert.equal(response.status, 200, path);
    assert.equal(assetsCalls.length, 1, path);
    assert.equal(assetsCalls[0].method, "GET", path);
    await response.body.cancel();
  }
});

test("M1: rejects malformed/ambiguous tool paths instead of falling through to assets", async () => {
  const invalidPaths = [
    "/tools/%E0%A4%A",
    "/tools//ai-pdf.txt",
    "/tools/ai-pdf.foo",
    "/tools/ai-pdf%2F..%2Fpricing.txt",
    "/tools/ai-pdf%5C..%5Cpricing.txt",
  ];
  for (const path of invalidPaths) {
    let assetCalled = false;
    globalThis.fetch = async () => {
      throw new Error("backend must not be called for invalid tool paths");
    };
    const { env } = makeEnv({
      assetHandler: async () => {
        assetCalled = true;
        return new Response("unexpected", { status: 200 });
      },
    });
    const response = await worker.fetch(makeRequest(path), env);
    assert.equal(response.status, 404, path);
    assert.equal(assetCalled, false, path);
    assertSecurityHeaders(response.headers);
  }
});

test("P1: blocks direct access to Worker/Pages deployment files", async () => {
  const { env, assetsCalls } = makeEnv();
  for (const path of [
    "/_worker.js",
    "/_routes.json",
    "/_headers",
    "/%5Fworker.js",
    "/_WORKER.JS",
    "/_routes.json?download=1",
    "/_worker.js/nested.js",
  ]) {
    const response = await worker.fetch(makeRequest(path), env);
    assert.equal(response.status, 404, path);
    assert.match(response.headers.get("Content-Type") || "", /text\/html/, path);
    assertSecurityHeaders(response.headers);
  }
  assert.equal(assetsCalls.length, 0);
});

test("M1: gates known locked tools with session probe and allows signed-in users", async () => {
  const backendRequests = [];
  globalThis.fetch = async (url, init) => {
    backendRequests.push({ url: String(url), init });
    return new Response(JSON.stringify({ user: { id: "u1" } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const { env, assetsCalls } = makeEnv();
  const response = await worker.fetch(
    makeRequest("/tools/ai-pdf.txt", {
      headers: {
        Cookie: "session=abc",
        "CF-Connecting-IP": "203.0.113.44",
      },
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.equal(backendRequests.length, 1);
  assert.equal(new URL(backendRequests[0].url).pathname, "/api/session");
  assert.equal(
    backendRequests[0].init.headers.get("X-Fileora-Client-IP"),
    "203.0.113.44",
  );
  assert.ok(
    assetsCalls.some(
      (call) => call.method === "GET" && new URL(call.url).pathname === "/tools/ai-pdf.txt",
    ),
  );
  await response.body.cancel();

  const anonymousSessionFetch = async () =>
    new Response(JSON.stringify({ user: null }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  globalThis.fetch = anonymousSessionFetch;
  const anonymous = await worker.fetch(
    makeRequest("/tools/ai-pdf.txt", { headers: { Cookie: "session=stale" } }),
    env,
  );
  assert.equal(anonymous.status, 302);
  assert.match(anonymous.headers.get("location"), /locked=1$/);
});

test("M1: unknown locked tools return 404 after the existence probe", async () => {
  const { env } = makeEnv({
    assetHandler: async (request) =>
      request.method === "HEAD" ? new Response(null, { status: 404 }) : null,
  });
  const response = await worker.fetch(makeRequest("/tools/does-not-exist.txt"), env);
  assert.equal(response.status, 404);
  assertSecurityHeaders(response.headers);
});

test("M2: retries idempotent GET/HEAD on network errors and retryable statuses", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) throw new TypeError("temporary network failure");
    return new Response(JSON.stringify({ user: null }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const { env } = makeEnv({ UPSTREAM_RETRIES: "1" });
  const first = await worker.fetch(makeRequest("/api/session"), env);
  assert.equal(first.status, 200);
  assert.equal(calls, 2);
  await first.body.cancel();

  calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response("unavailable", { status: 503 });
    }
    return new Response("ok", { status: 200 });
  };
  const second = await worker.fetch(makeRequest("/health"), env);
  assert.equal(second.status, 200);
  assert.equal(calls, 2);
  await second.body.cancel();
});

test("M2: never retries POST uploads, checkout or webhooks", async () => {
  const paths = ["/api/jobs", "/api/billing/checkout", "/api/webhooks/billing"];
  for (const path of paths) {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({ error: "busy" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    };
    const { env } = makeEnv({ UPSTREAM_RETRIES: "2" });
    const response = await worker.fetch(
      makeRequest(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": "1" },
        body: "x",
      }),
      env,
    );
    assert.equal(calls, 1, path);
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get("retry-after"), "5", path);
    await response.body.cancel();
  }
});

test("M2: no POST retry on network failure, with JSON 502 for /api", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new TypeError("network down");
  };
  const { env } = makeEnv({ UPSTREAM_RETRIES: "2" });
  const restore = silenceConsoleError();
  try {
    const response = await worker.fetch(
      makeRequest("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "text/plain", "Content-Length": "1" },
        body: "x",
      }),
      env,
    );
    assert.equal(calls, 1);
    assert.equal(response.status, 502);
    assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(response.headers.get("retry-after"), "5");
    assertSecurityHeaders(response.headers);
  } finally {
    restore();
  }
});

test("M2: bounds upstream timeouts and honours Retry-After behavior", async () => {
  let calls = 0;
  const hangingFetch = (url, init) => {
    calls += 1;
    return new Promise((_resolve, reject) => {
      if (init.signal.aborted) {
        reject(init.signal.reason);
        return;
      }
      init.signal.addEventListener(
        "abort",
        () => reject(init.signal.reason ?? new DOMException("Timeout", "TimeoutError")),
        { once: true },
      );
    });
  };
  globalThis.fetch = hangingFetch;
  const { env } = makeEnv({
    UPSTREAM_TIMEOUT_MS: "15",
    UPSTREAM_RETRIES: "1",
  });
  const restore = silenceConsoleError();
  try {
    const response = await worker.fetch(makeRequest("/api/session"), env);
    assert.equal(calls, 2);
    assert.equal(response.status, 504);
    assert.equal(response.headers.get("retry-after"), "5");
    assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
    assertSecurityHeaders(response.headers);

    calls = 0;
    const post = await worker.fetch(
      makeRequest("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "text/plain", "Content-Length": "1" },
        body: "x",
      }),
      env,
    );
    assert.equal(calls, 1);
    assert.equal(post.status, 504);
    assert.equal(post.headers.get("retry-after"), "5");
  } finally {
    restore();
  }

  let rateLimitCalls = 0;
  globalThis.fetch = async () => {
    rateLimitCalls += 1;
    return new Response(JSON.stringify({ error: "slow down" }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": "17" },
    });
  };
  const limited = await worker.fetch(makeRequest("/api/session"), env);
  assert.equal(rateLimitCalls, 1);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "17");
  await limited.body.cancel();
});

test("M3: rejects oversized declared Content-Length before contacting Render", async () => {
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response("unexpected", { status: 200 });
  };
  const { env } = makeEnv({ MAX_REQUEST_BYTES: "10" });
  const response = await worker.fetch(
    makeRequest("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", "Content-Length": "11" },
      body: "01234567890",
    }),
    env,
  );
  assert.equal(response.status, 413);
  assert.equal(called, false);
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), {
    error: "The upload is too large for this server.",
  });

  const page = await worker.fetch(
    makeRequest("/login", {
      method: "POST",
      headers: { "Content-Type": "text/plain", "Content-Length": "11" },
      body: "01234567890",
    }),
    env,
  );
  assert.equal(page.status, 413);
  assert.equal(called, false);
  assert.match(page.headers.get("content-type"), /^text\/html/);
  assert.equal(page.headers.get("cache-control"), "no-store");
  assertSecurityHeaders(page.headers);
});

test("M3: preserves Content-Length and streams valid upload bodies", async () => {
  let seen;
  globalThis.fetch = async (_url, init) => {
    const reader = init.body.getReader();
    const chunks = [];
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      chunks.push(result.value);
    }
    seen = {
      contentLength: init.headers.get("content-length"),
      body: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8"),
    };
    return new Response("{}", { status: 200 });
  };
  const { env } = makeEnv();
  const body = "hello";
  const response = await worker.fetch(
    makeRequest("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "text/plain", "Content-Length": String(body.length) },
      body,
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.equal(seen.contentLength, "5");
  assert.equal(seen.body, "hello");
  await response.body.cancel();
});

test("M3: rejects a chunked body whose first chunk exceeds the cap before contacting upstream", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("unexpected", { status: 200 });
  };
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("01234567890"));
      controller.close();
    },
  });
  const request = new Request(new URL("/api/jobs", ORIGIN).toString(), {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "CF-Connecting-IP": "203.0.113.10",
    },
    body: stream,
    duplex: "half",
  });
  assert.equal(request.headers.get("content-length"), null);
  const { env } = makeEnv({ MAX_REQUEST_BYTES: "10" });
  const response = await worker.fetch(request, env);
  assert.equal(calls, 0);
  assert.equal(response.status, 413);
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assertSecurityHeaders(response.headers);
});

test("M3: rejects a multi-chunk stream whose cumulative size exceeds the cap before contacting upstream", async () => {
  let calls = 0;
  globalThis.fetch = async (_url, init) => {
    calls += 1;
    const reader = init.body.getReader();
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
    }
    return new Response("unexpected", { status: 200 });
  };
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode("abcd"));
      controller.enqueue(encoder.encode("efgh"));
      controller.enqueue(encoder.encode("ijkl"));
      controller.close();
    },
  });
  const request = new Request(new URL("/api/jobs", ORIGIN).toString(), {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "CF-Connecting-IP": "203.0.113.10",
    },
    body: stream,
    duplex: "half",
  });
  const { env } = makeEnv({ MAX_REQUEST_BYTES: "10" });
  const restore = silenceConsoleError();
  let response;
  try {
    response = await worker.fetch(request, env);
  } finally {
    restore();
  }
  assert.equal(calls, 0);
  assert.equal(response.status, 413);
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  assertSecurityHeaders(response.headers);
});

test("M3: allows valid chunked bodies under the cap", async () => {
  let seenBody = "";
  globalThis.fetch = async (_url, init) => {
    const blob = init.body;
    const arrayBuffer = await blob.arrayBuffer();
    seenBody = new TextDecoder().decode(arrayBuffer);
    return new Response("ok", { status: 200 });
  };
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("abcd"));
      controller.close();
    },
  });
  const request = new Request(new URL("/api/jobs", ORIGIN).toString(), {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "CF-Connecting-IP": "203.0.113.10",
    },
    body: stream,
    duplex: "half",
  });
  const { env } = makeEnv({ MAX_REQUEST_BYTES: "10" });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 200);
  assert.equal(seenBody, "abcd");
  await response.body.cancel();
});

test("L1: Worker-generated redirects and errors include consistent security headers", async () => {
  const { env } = makeEnv();
  const redirect = await worker.fetch(makeRequest("/tools/ai-pdf.txt"), env);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get("cache-control"), "no-store");
  assertSecurityHeaders(redirect.headers);

  const invalid = await worker.fetch(makeRequest("/tools/%E0%A4%A"), env);
  assert.equal(invalid.status, 404);
  assert.equal(invalid.headers.get("cache-control"), "no-store");
  assertSecurityHeaders(invalid.headers);
});

test("L2: handles /api exact and trailing-slash auth routes as backend paths", async () => {
  const paths = [];
  globalThis.fetch = async (url) => {
    paths.push(new URL(String(url)).pathname);
    return new Response("ok", { status: 200 });
  };
  const { env } = makeEnv();
  const routes = [
    "/api",
    "/login/",
    "/register/",
    "/auth/google",
    "/auth/google/",
    "/forgot-password/",
    "/forgot-password/verify/",
    "/logout/",
    "/dashboard/",
    "/admin",
    "/admin/",
    "/admin/users/",
    "/health/",
  ];
  for (const route of routes) {
    const response = await worker.fetch(makeRequest(route), env);
    assert.equal(response.status, 200, route);
    assert.equal(
      response.headers.get("cache-control"),
      route.startsWith("/api") ? "private, no-store, max-age=0" : "no-store",
      route,
    );
    await response.body.cancel();
  }
  assert.deepEqual(paths, routes);
});

test("L2: failed /api exact request returns JSON, not an HTML page", async () => {
  globalThis.fetch = async () => {
    throw new TypeError("network down");
  };
  const { env } = makeEnv();
  const restore = silenceConsoleError();
  try {
    const response = await worker.fetch(makeRequest("/api"), env);
    assert.equal(response.status, 502);
    assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assertSecurityHeaders(response.headers);
  } finally {
    restore();
  }
});

test("L2: proxies the Google credential exchange POST /auth/google to the backend", async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({
      url: String(url),
      method: init?.method,
      origin: new Headers(init?.headers).get("origin"),
      body: await new Response(init?.body).text(),
    });
    return new Response(JSON.stringify({ ok: true, redirect: "/dashboard" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const { env, assetsCalls } = makeEnv();
  const body = JSON.stringify({ credential: "google-id-token", next: "", remember: true });
  const response = await worker.fetch(
    makeRequest("/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body,
    }),
    env,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { ok: true, redirect: "/dashboard" });
  assert.equal(assetsCalls.length, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${BACKEND}/auth/google`);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].origin, BACKEND);
  assert.equal(calls[0].body, body);
});

test("F1: uses the primary backend first and fails over to a backup on network errors", async () => {
  const PRIMARY = "https://primary.fileora.test";
  const BACKUP = "https://backup.fileora.test";
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith(PRIMARY)) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const { env } = makeEnv({
    BACKEND_ORIGIN: "",
    BACKEND_ORIGINS: `${PRIMARY},${BACKUP}`,
  });
  const response = await worker.fetch(makeRequest("/api/session"), env);
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [`${PRIMARY}/api/session`, `${BACKUP}/api/session`]);
  await response.body.cancel();
});

test("F2: fails over on any HTTP 5xx, including uploads and downloads", async () => {
  const PRIMARY = "https://primary.fileora.test";
  const BACKUP = "https://backup.fileora.test";
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith(PRIMARY)) {
      return new Response("upstream boom", { status: 500 });
    }
    if (String(url).endsWith("/api/jobs") && init.method === "POST") {
      const body = await init.body.arrayBuffer();
      return new Response(
        JSON.stringify({ id: "job-1", received: new TextDecoder().decode(body) }),
        { status: 202, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response("%PDF-1.4 backup download", {
      status: 200,
      headers: { "Content-Type": "application/pdf" },
    });
  };
  const { env } = makeEnv({
    BACKEND_ORIGIN: "",
    BACKEND_ORIGINS: `${PRIMARY},${BACKUP}`,
  });

  const upload = await worker.fetch(
    makeRequest("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "text/plain", "Content-Length": "5" },
      body: "hello",
    }),
    env,
  );
  assert.equal(upload.status, 202);
  assert.equal((await upload.json()).received, "hello");

  const download = await worker.fetch(makeRequest("/api/jobs/job-1/download"), env);
  assert.equal(download.status, 200);
  assert.equal(await download.text(), "%PDF-1.4 backup download");

  assert.deepEqual(
    calls.map((call) => call.url),
    [
      `${PRIMARY}/api/jobs`,
      `${BACKUP}/api/jobs`,
      `${PRIMARY}/api/jobs/job-1/download`,
      `${BACKUP}/api/jobs/job-1/download`,
    ],
  );
});

test("F3: uses a full independent timeout per backend and shows a clear error if both fail", async () => {
  const FIRST = "https://first.fileora.test";
  const SECOND = "https://second.fileora.test";
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new TypeError("network or CORS failure");
  };
  const { env } = makeEnv({
    BACKEND_ORIGIN: "",
    BACKEND_ORIGINS: `${FIRST},${SECOND}`,
    UPSTREAM_TIMEOUT_MS: "25",
  });
  const restore = silenceConsoleError();
  let response;
  try {
    response = await worker.fetch(makeRequest("/api/session"), env);
  } finally {
    restore();
  }
  assert.equal(calls, 2);
  assert.equal(response.status, 502);
  const data = await response.json();
  assert.match(data.error, /couldn't reach|unavailable|try again/i);
  assert.equal(response.headers.get("retry-after"), "5");

  const timeouts = [];
  globalThis.fetch = async (url, init) => {
    timeouts.push(String(url));
    return new Promise((_resolve, reject) => {
      if (init.signal.aborted) {
        reject(init.signal.reason);
        return;
      }
      init.signal.addEventListener(
        "abort",
        () => reject(init.signal.reason ?? new DOMException("Timeout", "TimeoutError")),
        { once: true },
      );
    });
  };
  const restore2 = silenceConsoleError();
  let timedOut;
  try {
    timedOut = await worker.fetch(makeRequest("/api/session"), env);
  } finally {
    restore2();
  }
  assert.equal(timeouts.length, 2);
  assert.equal(timedOut.status, 504);
  assert.match((await timedOut.json()).error, /took too long/i);
});

test("F4: does not fail over on 4xx responses or on slow responses within the timeout", async () => {
  const FIRST = "https://first.fileora.test";
  const SECOND = "https://second.fileora.test";
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    await new Promise((resolve) => setTimeout(resolve, 20));
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  };
  const { env } = makeEnv({
    BACKEND_ORIGIN: "",
    BACKEND_ORIGINS: `${FIRST},${SECOND}`,
    UPSTREAM_TIMEOUT_MS: "200",
  });
  const response = await worker.fetch(makeRequest("/api/session"), env);
  assert.equal(response.status, 401);
  assert.deepEqual(calls, [`${FIRST}/api/session`]);
  await response.body.cancel();
});

test("V1: /verify/<hash> is served from the static verifier shell while keeping the client URL", async () => {
  const { env, assetsCalls } = makeEnv();
  const response = await worker.fetch(makeRequest("/verify/0e85f80c1d2e4f5a6b7c8d9e0f1a2b3c?x=1"), env);
  assert.equal(response.status, 200);
  assert.equal(assetsCalls.at(-1).url, "https://studio.fileora.test/verify/_.html?x=1");
  assert.match(await response.text(), /asset/);
});
