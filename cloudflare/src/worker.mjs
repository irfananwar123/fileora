/**
 * Fileora Cloudflare frontend Worker.
 *
 * Architecture:
 * - The Next.js static export (built with CLOUDFLARE_BUILD=1 so asset URLs are
 *   root-relative) is served from Cloudflare Workers Static Assets via ASSETS.
 * - Flask remains the only backend on Render. This Worker reverse-proxies
 *   same-origin Flask routes (/api, /login, /register, /forgot-password,
 *   /forgot-password/verify, /logout, /dashboard, /admin, /health, and legacy
 *   /static/css|js) to BACKEND_ORIGIN.
 * - Cookies stay first-party to the Cloudflare origin because the browser never
 *   talks to Render directly. The Worker forwards Cookie, Set-Cookie,
 *   X-CSRF-Token and streaming request/response bodies unchanged.
 * - The original visitor IP is forwarded only in HMAC-signed headers using the
 *   shared CLOUDFLARE_PROXY_SECRET secret. Client-supplied forwarding headers
 *   are stripped and never trusted.
 * - No Cashfree credentials, database URL, or payment logic live here. Payment
 *   checkout and webhooks stay exclusively on the Render backend.
 */

import {
  ALL_SERVERS_FAILED_MESSAGE,
  ALL_SERVERS_TIMED_OUT_MESSAGE,
  BACKEND_ORIGINS,
  REQUEST_TIMEOUT_MS,
} from "./backend-config.mjs";

const DEFAULT_BACKEND_ORIGIN = BACKEND_ORIGINS[0];
const DEFAULT_GUEST_TOOL_IDS = "merge-pdf,split-pdf,compress-pdf";
const TOOL_SLUG = /^[a-z0-9-]{1,64}$/;
const TOOL_EXTENSION = /\.(?:html|txt|rsc|json)$/i;

const DEFAULT_MAX_REQUEST_BYTES = 60 * 1024 * 1024;
const DEFAULT_UPSTREAM_TIMEOUT_MS = REQUEST_TIMEOUT_MS;
const DEFAULT_UPSTREAM_RETRIES = 0;
const MAX_UPSTREAM_RETRIES = 2;
const DEFAULT_UPSTREAM_RETRY_DELAY_MS = 150;
const MIN_PROXY_SECRET_BYTES = 32;

const CLIENT_IP_HEADER = "X-Fileora-Client-IP";
const CLIENT_IP_TIMESTAMP_HEADER = "X-Fileora-Client-IP-Timestamp";
const CLIENT_IP_SIGNATURE_HEADER = "X-Fileora-Client-IP-Signature";
const CLIENT_IP_SIGNATURE_VERSION = "fileora-client-ip-v1";
const RATE_LIMIT_UPSTREAM_STATUSES = new Set([429, 503, 504]);

const SECURITY_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

// Client-supplied forwarding headers describe the browser -> Worker hop, not
// the Worker -> Render hop. Drop them (including anything that looks like our
// signed client-IP headers) before generating fresh trusted headers.
const CLIENT_FORWARDING_HEADERS = [
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-port",
  "x-forwarded-proto",
  "x-real-ip",
  "true-client-ip",
  "x-client-ip",
  "cf-connecting-ip",
  "cf-visitor",
  CLIENT_IP_HEADER,
  CLIENT_IP_TIMESTAMP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
];

// Fetch in Workers may decode a compressed subrequest body. Dropping these
// response headers avoids forwarding stale encoding/length metadata; the
// runtime recalculates framing for the returned body. Strip backend/server
// fingerprinting headers that the browser does not need.
const SKIP_RESPONSE_HEADERS = new Set([
  ...HOP_BY_HOP,
  "content-encoding",
  "content-length",
  "server",
  "x-powered-by",
  "x-render-origin-server",
  "via",
]);

const AUTH_PAGE_BASES = [
  "/login",
  "/register",
  "/auth/google",
  "/forgot-password",
  "/forgot-password/verify",
  "/logout",
  "/dashboard",
  "/admin",
  "/health",
];
const encoder = new TextEncoder();
const hmacKeyCache = new Map();

class ProxyConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ProxyConfigurationError";
  }
}

class UpstreamTimeoutError extends Error {
  constructor(message = "Upstream request timed out") {
    super(message);
    this.name = "UpstreamTimeoutError";
  }
}

class AllBackendsFailedError extends Error {
  constructor(message, status = 502, cause) {
    super(message, cause ? { cause } : undefined);
    this.name = "AllBackendsFailedError";
    this.status = status;
  }
}

class RequestBodyTooLargeError extends Error {
  constructor(message = "Request body exceeds the configured limit") {
    super(message);
    this.name = "RequestBodyTooLargeError";
  }
}

function parseInteger(value, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function normalizeBackendOrigin(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.origin;
  } catch {
    return "";
  }
}

function parseBackendOrigins(value) {
  if (Array.isArray(value)) {
    return value.map(normalizeBackendOrigin).filter(Boolean);
  }
  const raw = String(value ?? "").trim();
  if (!raw) return [];
  let values = raw.split(",");
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) values = parsed;
    } catch {
      // Fall back to comma parsing below.
    }
  }
  return values.map(normalizeBackendOrigin).filter(Boolean);
}

/**
 * Backends are tried in order: NEW first, OLD backup (see backend-config.mjs).
 * BACKEND_ORIGINS can override the list (comma-separated or JSON array), and
 * the single BACKEND_ORIGIN variable is kept for local development/back-compat.
 */
function backendOrigins(env) {
  const configured = parseBackendOrigins(env.BACKEND_ORIGINS);
  if (configured.length) return Array.from(new Set(configured));
  const single = normalizeBackendOrigin(env.BACKEND_ORIGIN);
  if (single) return [single];
  return Array.from(new Set(BACKEND_ORIGINS.map(normalizeBackendOrigin).filter(Boolean)));
}

function backendOrigin(env) {
  return backendOrigins(env)[0] || DEFAULT_BACKEND_ORIGIN;
}

function isLocalBackend(env) {
  try {
    const hostname = new URL(backendOrigin(env)).hostname.toLowerCase();
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";
  } catch {
    return false;
  }
}

function guestToolIds(env) {
  const raw = String(env.GUEST_TOOL_IDS || DEFAULT_GUEST_TOOL_IDS);
  return new Set(
    raw
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  );
}

function maxRequestBytes(env) {
  return parseInteger(env.MAX_REQUEST_BYTES, DEFAULT_MAX_REQUEST_BYTES, { min: 1 });
}

function upstreamTimeoutMs(env) {
  return parseInteger(env.UPSTREAM_TIMEOUT_MS, DEFAULT_UPSTREAM_TIMEOUT_MS, { min: 1 });
}

function upstreamRetries(env) {
  return parseInteger(env.UPSTREAM_RETRIES, DEFAULT_UPSTREAM_RETRIES, {
    min: 0,
    max: MAX_UPSTREAM_RETRIES,
  });
}

function upstreamRetryDelayMs(env) {
  return parseInteger(env.UPSTREAM_RETRY_DELAY_MS, DEFAULT_UPSTREAM_RETRY_DELAY_MS, {
    min: 0,
    max: 5_000,
  });
}

function proxySecret(env) {
  const secret = String(env.CLOUDFLARE_PROXY_SECRET || "").trim();
  return encoder.encode(secret).length >= MIN_PROXY_SECRET_BYTES ? secret : "";
}

function requireProxySecret(env) {
  const secret = proxySecret(env);
  if (!secret) {
    throw new ProxyConfigurationError(
      "CLOUDFLARE_PROXY_SECRET is missing or shorter than 32 bytes",
    );
  }
  return secret;
}

function isValidClientIp(value) {
  if (!/^[0-9a-fA-F:.]{2,45}$/.test(value)) return false;
  if (value.includes(":")) return true; // Final IPv6 validation happens in Flask.
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

function clientIpForRequest(request, env) {
  const supplied = (request.headers.get("cf-connecting-ip") || "").trim();
  if (isValidClientIp(supplied)) return supplied;
  // Wrangler local development has no real Cloudflare edge metadata. Never use
  // this fallback for a non-local backend, so production fails closed instead
  // of silently collapsing all visitors into one Worker egress IP bucket.
  if (isLocalBackend(env)) return "127.0.0.1";
  throw new ProxyConfigurationError("CF-Connecting-IP is missing or invalid");
}

async function hmacKey(secret) {
  const cached = hmacKeyCache.get(secret);
  if (cached) return cached;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  if (hmacKeyCache.size >= 4) hmacKeyCache.clear();
  hmacKeyCache.set(secret, key);
  return key;
}

async function signedClientIpHeaders(request, env) {
  const secret = requireProxySecret(env);
  const clientIp = clientIpForRequest(request, env);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = await hmacKey(secret);
  const message = `${CLIENT_IP_SIGNATURE_VERSION}\n${timestamp}\n${clientIp}`;
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  const signatureHex = Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return {
    [CLIENT_IP_HEADER]: clientIp,
    [CLIENT_IP_TIMESTAMP_HEADER]: timestamp,
    [CLIENT_IP_SIGNATURE_HEADER]: signatureHex,
  };
}

function applySecurityHeaders(headers) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (value !== null && !headers.has(name)) headers.set(name, value);
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function jsonError(message, status, extraHeaders = {}) {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  applySecurityHeaders(headers);
  return new Response(JSON.stringify({ error: message }), { status, headers });
}

function pageError(message, status, extraHeaders = {}) {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  applySecurityHeaders(headers);
  return new Response(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Fileora</title></head><body><h1>Fileora</h1><p>${escapeHtml(message)}</p></body></html>`,
    { status, headers },
  );
}

function redirectToLogin(pathname, search) {
  const nextPath = `${pathname}${search}`;
  const headers = new Headers({
    Location: `/login?next=${encodeURIComponent(nextPath)}&locked=1`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  applySecurityHeaders(headers);
  return new Response(null, { status: 302, headers });
}

function tooLargeResponse(pathname) {
  if (isApiPath(pathname)) {
    return jsonError("The upload is too large for this server.", 413);
  }
  return pageError("That upload is too large.", 413);
}

function isApiPath(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

// Deployment files must never be served from the static asset bundle. Pages
// consumes _worker.js/_routes.json itself, but the same dist is also deployed
// as Workers Static Assets, where ASSETS could otherwise expose them.
function isPrivateWorkerAssetPath(pathname) {
  const lowered = pathname.toLowerCase();
  return (
    lowered === "/_worker.js" ||
    lowered.startsWith("/_worker.js/") ||
    lowered === "/_routes.json" ||
    lowered.startsWith("/_routes.json/") ||
    lowered === "/_headers" ||
    lowered.startsWith("/_headers/")
  );
}

function canonicalPathname(rawPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }
  if (!decoded.startsWith("/") || decoded.includes("\\") || decoded.includes("\0")) return null;
  for (const char of decoded) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return null;
  }
  const segments = decoded.split("/");
  for (let index = 1; index < segments.length; index += 1) {
    const segment = segments[index];
    if (segment === "." || segment === "..") return null;
    if (segment === "" && index < segments.length - 1) return null;
  }
  return decoded;
}

function parseToolRequest(pathname) {
  if (!pathname.startsWith("/tools/")) return null;
  const rest = pathname.slice("/tools/".length);
  const firstSegment = rest.split("/", 1)[0];
  if (!firstSegment) return { slug: null, invalid: true };
  const stem = firstSegment.replace(TOOL_EXTENSION, "").toLowerCase();
  if (!TOOL_SLUG.test(stem)) return { slug: null, invalid: true };
  return { slug: stem, invalid: false };
}

function isGuestToolSlug(slug, env) {
  return guestToolIds(env).has(slug);
}

function isAuthOrPrivatePage(pathname) {
  const withoutTrailingSlash = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (AUTH_PAGE_BASES.includes(withoutTrailingSlash)) return true;
  return withoutTrailingSlash.startsWith("/admin/");
}

function applyCachePolicy(pathname, headers) {
  if (isApiPath(pathname)) {
    // All proxied Flask APIs are private/session-aware (including job PDF
    // downloads). Never let a browser or shared cache retain them.
    headers.set("Cache-Control", "private, no-store, max-age=0");
    headers.set("Pragma", "no-cache");
    headers.delete("ETag");
    headers.delete("Last-Modified");
    return;
  }
  if (isAuthOrPrivatePage(pathname)) {
    headers.set("Cache-Control", "no-store");
    headers.set("Pragma", "no-cache");
    headers.delete("ETag");
    headers.delete("Last-Modified");
  }
}

function parseContentLength(value) {
  if (value === null) return { present: false, invalid: false, value: null };
  const trimmed = String(value).trim();
  if (!/^\d+$/.test(trimmed)) return { present: true, invalid: true, value: null };
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return { present: true, invalid: true, value: null };
  }
  return { present: true, invalid: false, value: parsed };
}

async function readRequestBody(body, limit) {
  const reader = body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = value;
    received += chunk.byteLength ?? chunk.length ?? 0;
    if (received > limit) {
      throw new RequestBodyTooLargeError();
    }
    chunks.push(chunk);
  }
  return { blob: new Blob(chunks), totalLength: received };
}

function isRequestBodyTooLarge(error) {
  let current = error;
  for (let depth = 0; current && depth < 4; depth += 1) {
    if (
      current instanceof RequestBodyTooLargeError ||
      current?.name === "RequestBodyTooLargeError"
    ) {
      return true;
    }
    current = current?.cause;
  }
  return false;
}

function sleep(ms) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * One shared upstream request path: try the NEW backend first, then the OLD
 * backup. A backend is skipped only for a network/CORS failure, a timeout, or
 * an HTTP status of 500 or higher. Each attempt gets the full timeout window.
 */
async function fetchUpstreamFailover(env, buildAttempt) {
  const origins = backendOrigins(env);
  const timeoutMs = upstreamTimeoutMs(env);
  const retryDelayMs = upstreamRetryDelayMs(env);
  let lastError = null;
  let lastStatus = null;
  let sawTimeout = false;

  for (let originIndex = 0; originIndex < origins.length; originIndex += 1) {
    const origin = origins[originIndex];
    const backendUrl = new URL(origin);
    const isLastOrigin = originIndex === origins.length - 1;

    for (let attempt = 0; ; attempt += 1) {
      const { url, init } = await buildAttempt(origin, backendUrl, originIndex);
      const method = String(init?.method || "GET").toUpperCase();
      const idempotent = method === "GET" || method === "HEAD";
      const retries = idempotent ? upstreamRetries(env) : 0;
      const controller = new AbortController();
      const timeoutTimer = setTimeout(
        () => controller.abort(new UpstreamTimeoutError()),
        timeoutMs,
      );

      try {
        const response = await fetch(url, { ...init, signal: controller.signal });
        // Headers have arrived; do not cut off a long streaming upload or
        // download mid-transfer. The timeout only bounds the wait for start.
        clearTimeout(timeoutTimer);
        if (response.status >= 500) {
          lastStatus = response.status;
          if (attempt < retries) {
            try {
              await response.body?.cancel();
            } catch {
              // Ignore cancellation failure while retrying the same backend.
            }
            if (retryDelayMs > 0) await sleep(retryDelayMs * (attempt + 1));
            continue;
          }
          lastError = new Error(`Backend returned HTTP ${response.status}`);
          if (!isLastOrigin) {
            try {
              await response.body?.cancel();
            } catch {
              // Ignore cancellation failure while trying the next backend.
            }
            break;
          }
          // No failover target left: return the backend's real response so the
          // client sees the actual application error instead of a generic mask.
          return { response, backendUrl };
        }
        return { response, backendUrl };
      } catch (error) {
        clearTimeout(timeoutTimer);
        if (error instanceof AllBackendsFailedError) throw error;
        if (isRequestBodyTooLarge(error)) throw new RequestBodyTooLargeError();
        const timedOut =
          controller.signal.aborted ||
          error?.name === "TimeoutError" ||
          error?.name === "AbortError";
        if (timedOut) sawTimeout = true;
        lastError = timedOut ? new UpstreamTimeoutError() : error;
        if (attempt < retries) {
          if (retryDelayMs > 0) await sleep(retryDelayMs * (attempt + 1));
          continue;
        }
        break;
      }
    }
  }

  if (lastStatus !== null) {
    throw new AllBackendsFailedError(ALL_SERVERS_FAILED_MESSAGE, lastStatus, lastError);
  }
  if (sawTimeout) {
    throw new AllBackendsFailedError(ALL_SERVERS_TIMED_OUT_MESSAGE, 504, lastError);
  }
  throw new AllBackendsFailedError(ALL_SERVERS_FAILED_MESSAGE, 502, lastError);
}

async function toolPageExists(request, env, slug) {
  const probeUrl = new URL(`/tools/${slug}`, request.url);
  const probe = await env.ASSETS.fetch(new Request(probeUrl.toString(), { method: "HEAD" }));
  try {
    return probe.ok;
  } finally {
    try {
      await probe.body?.cancel();
    } catch {
      // No body on HEAD responses.
    }
  }
}

async function hasSignedInSession(request, env) {
  const cookie = request.headers.get("Cookie");
  if (!cookie) return false;
  const { response } = await fetchUpstreamFailover(env, async (origin) => {
    const signedHeaders = await signedClientIpHeaders(request, env);
    const headers = new Headers({
      Accept: "application/json",
      Cookie: cookie,
    });
    for (const [name, value] of Object.entries(signedHeaders)) headers.set(name, value);
    return {
      url: new URL("/api/session", origin).toString(),
      init: { method: "GET", headers, redirect: "manual" },
    };
  });
  if (!response.ok) {
    try {
      await response.body?.cancel();
    } catch {
      // Ignore body cancellation before reporting the gate failure.
    }
    throw new Error(`Session check failed with HTTP ${response.status}`);
  }
  const data = await response.json().catch(() => null);
  return Boolean(data && data.user);
}

function isBackendPath(pathname) {
  if (isApiPath(pathname)) return true;
  if (isAuthOrPrivatePage(pathname)) return true;
  return pathname.startsWith("/static/css/") || pathname.startsWith("/static/js/");
}

async function proxyToBackend(request, env, incoming, pathname, method) {
  const contentLength = parseContentLength(request.headers.get("content-length"));
  if (contentLength.invalid) {
    if (isApiPath(pathname)) return jsonError("Invalid Content-Length header.", 400);
    return pageError("Bad request.", 400);
  }
  const requestLimit = maxRequestBytes(env);
  if (contentLength.present && contentLength.value > requestLimit) {
    return tooLargeResponse(pathname);
  }

  try {
    const origins = backendOrigins(env);
    const headers = new Headers(request.headers);
    for (const name of HOP_BY_HOP) headers.delete(name);
    for (const name of CLIENT_FORWARDING_HEADERS) headers.delete(name);
    headers.delete("host");
    headers.delete("content-length");

    const hasBody = method !== "GET" && method !== "HEAD";
    let body;
    let bodyLength = null;
    if (hasBody && request.body) {
      if (contentLength.present && origins.length === 1) {
        // Single backend: keep streaming the upload directly.
        body = request.body;
        bodyLength = contentLength.value;
      } else {
        // With failover the body must be reusable by the backup backend, so
        // bounded buffering lets uploads be replayed safely. Chunked bodies
        // are bounded before any upstream request is created.
        const result = await readRequestBody(request.body, requestLimit);
        body = result.blob;
        bodyLength = result.totalLength;
      }
    }

    const incomingOrigin = request.headers.get("Origin");
    const { response: upstream, backendUrl } = await fetchUpstreamFailover(
      env,
      async (origin) => {
        const attemptHeaders = new Headers(headers);
        if (body !== undefined && bodyLength !== null) {
          attemptHeaders.set("content-length", String(bodyLength));
        }
        const signedHeaders = await signedClientIpHeaders(request, env);
        for (const [name, value] of Object.entries(signedHeaders)) {
          attemptHeaders.set(name, value);
        }

        // Flask's CSRF guard compares Origin with request.host_url. Browsers
        // send the public Cloudflare origin for same-origin POSTs, so rewrite
        // only an exact same-origin value to the selected Render origin.
        // Cross-site origins stay unchanged and are rejected by Flask.
        if (
          incomingOrigin &&
          incomingOrigin.replace(/\/+$/, "") === incoming.origin
        ) {
          attemptHeaders.set("Origin", new URL(origin).origin);
        }

        const target = new URL(`${pathname}${incoming.search}`, origin);
        return {
          url: target.toString(),
          init: {
            method,
            headers: attemptHeaders,
            body: hasBody ? body : undefined,
            redirect: "manual",
          },
        };
      },
    );

    const responseHeaders = new Headers();
    for (const [name, value] of upstream.headers) {
      const lowered = name.toLowerCase();
      if (lowered === "set-cookie") continue;
      if (SKIP_RESPONSE_HEADERS.has(lowered)) continue;
      responseHeaders.append(name, value);
    }
    // Preserve every cookie separately (Flask session cookie plus any future
    // cookies); Headers iteration would otherwise combine Set-Cookie values.
    const cookies =
      typeof upstream.headers.getSetCookie === "function"
        ? upstream.headers.getSetCookie()
        : [];
    for (const cookie of cookies) responseHeaders.append("Set-Cookie", cookie);

    // Keep browser redirects on the Cloudflare origin if Flask ever emits an
    // absolute backend URL.
    const location = upstream.headers.get("Location");
    if (location) {
      try {
        const resolved = new URL(location, backendUrl);
        if (resolved.origin === backendUrl.origin) {
          responseHeaders.set("Location", `${resolved.pathname}${resolved.search}${resolved.hash}`);
        } else {
          responseHeaders.set("Location", location);
        }
      } catch {
        responseHeaders.set("Location", location);
      }
    }

    applySecurityHeaders(responseHeaders);
    applyCachePolicy(pathname, responseHeaders);
    if (
      RATE_LIMIT_UPSTREAM_STATUSES.has(upstream.status) &&
      !responseHeaders.has("Retry-After")
    ) {
      responseHeaders.set("Retry-After", "5");
    }

    // Avoid returning a body for HEAD/204/304 responses.
    if (method === "HEAD" || upstream.status === 204 || upstream.status === 304) {
      try {
        await upstream.body?.cancel();
      } catch {
        // No body expected.
      }
      return new Response(null, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    if (isRequestBodyTooLarge(error)) return tooLargeResponse(pathname);
    const configurationError = error instanceof ProxyConfigurationError;
    const allFailed = error instanceof AllBackendsFailedError;
    const status = allFailed ? error.status : configurationError ? 503 : 502;
    const message = allFailed
      ? error.message
      : configurationError
        ? "The Fileora service is temporarily unavailable. Please try again."
        : "Fileora couldn't reach the server right now. Please try again in a moment.";
    const detail = error instanceof Error ? error.message : "network error";
    console.error("Fileora backend proxy failure:", detail);
    const extraHeaders = { "Retry-After": "5" };
    if (isApiPath(pathname)) return jsonError(message, status, extraHeaders);
    return pageError(message, status, extraHeaders);
  }
}

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);
    const pathname = canonicalPathname(incoming.pathname);
    const method = request.method.toUpperCase();

    if (pathname === null) {
      if (isApiPath(incoming.pathname)) return jsonError("Not found.", 404);
      return pageError("We couldn't find that page or file.", 404);
    }

    if (isPrivateWorkerAssetPath(pathname)) {
      return pageError("We couldn't find that page or file.", 404);
    }

    try {
      if (isBackendPath(pathname)) {
        return await proxyToBackend(request, env, incoming, pathname, method);
      }

      if (pathname.startsWith("/tools/")) {
        const parsedTool = parseToolRequest(pathname);
        if (!parsedTool || parsedTool.invalid) {
          return pageError("We couldn't find that page or file.", 404);
        }
        if (
          (method === "GET" || method === "HEAD") &&
          !isGuestToolSlug(parsedTool.slug, env)
        ) {
          // Match Render's 404 for unknown tools instead of sending guests to
          // sign in for a page that does not exist.
          if (!(await toolPageExists(request, env, parsedTool.slug))) {
            return pageError("We couldn't find that page or file.", 404);
          }
          const cookie = request.headers.get("Cookie");
          if (!cookie) return redirectToLogin(pathname, incoming.search);
          if (!(await hasSignedInSession(request, env))) {
            return redirectToLogin(pathname, incoming.search);
          }
        }
        return await env.ASSETS.fetch(request);
      }

      // /verify/<sha256> is a static client-side verifier. Rewrite the asset
      // request to the generated verifier shell while keeping the client URL
      // (and therefore the hash in the address bar) intact.
      if (pathname === "/verify" || pathname.startsWith("/verify/")) {
        const verifyAsset = new URL(request.url);
        verifyAsset.pathname = "/verify/_.html";
        const verifyInit = {
          method: request.method,
          headers: request.headers,
          body: request.method === "GET" || request.method === "HEAD" ? null : request.body,
        };
        return await env.ASSETS.fetch(new Request(verifyAsset.toString(), verifyInit));
      }

      return await env.ASSETS.fetch(request);

    } catch (error) {
      if (isRequestBodyTooLarge(error)) return tooLargeResponse(pathname);
      const message = error instanceof Error ? error.message : "unexpected error";
      console.error("Fileora Cloudflare Worker failure:", message);
      const allFailed = error instanceof AllBackendsFailedError;
      const status = allFailed
        ? error.status
        : error instanceof ProxyConfigurationError
          ? 503
          : 503;
      const userMessage = allFailed
        ? error.message
        : error instanceof ProxyConfigurationError
          ? "The Fileora service is temporarily unavailable. Please try again."
          : "Fileora couldn't reach the server right now. Please try again in a moment.";
      const extraHeaders = { "Retry-After": "5" };
      if (isApiPath(pathname)) return jsonError(userMessage, status, extraHeaders);
      return pageError(userMessage, status, extraHeaders);
    }
  },
};
