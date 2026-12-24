/**
 * Fileora Cloudflare frontend Worker.
 *
 * Architecture:
 * - The Next.js static export (built with CLOUDFLARE_BUILD=1 so asset URLs are
 *   root-relative) is served from Cloudflare Workers Static Assets via ASSETS.
 * - Flask remains the only backend on Render. This Worker only reverse-proxies
 *   same-origin Flask routes (/api/*, /login, /register, /logout, /dashboard,
 *   /admin, /health, and legacy /static/css|js) to BACKEND_ORIGIN.
 * - Cookies stay first-party to the Cloudflare origin because the browser never
 *   talks to Render directly. The Worker forwards Cookie, Set-Cookie,
 *   X-CSRF-Token and streaming request/response bodies unchanged.
 * - No Cashfree credentials, database URL, or payment logic live here. Payment
 *   checkout and webhooks stay exclusively on the Render backend.
 */

const DEFAULT_BACKEND_ORIGIN = "https://fileora-backend.onrender.com";
const DEFAULT_GUEST_TOOL_IDS = "merge-pdf,split-pdf,compress-pdf";
const TOOL_SLUG = /^([a-z0-9-]{1,64})(?:\.html)?$/;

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
// the Worker -> Render hop. Drop them so Render's own proxy metadata (and
// Flask's ProxyFix host/scheme used by the CSRF check) cannot be spoofed.
const CLIENT_FORWARDING_HEADERS = [
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-port",
  "x-forwarded-proto",
  "x-real-ip",
];

// Fetch in Workers may decode a compressed subrequest body. Dropping these
// response headers avoids forwarding stale encoding/length metadata; the
// runtime recalculates framing for the returned body.
const SKIP_RESPONSE_HEADERS = new Set([
  ...HOP_BY_HOP,
  "content-encoding",
  "content-length",
]);

function backendOrigin(env) {
  return (env.BACKEND_ORIGIN || DEFAULT_BACKEND_ORIGIN).trim().replace(/\/+$/, "");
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

function withNoStore(response) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(response.body, { status: response.status, headers });
}

function jsonError(message, status) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function pageError(message, status) {
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Fileora</title></head><body><h1>Fileora</h1><p>${message}</p></body></html>`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function redirectToLogin(request) {
  const incoming = new URL(request.url);
  const nextPath = `${incoming.pathname}${incoming.search}`;
  const location = `/login?next=${encodeURIComponent(nextPath)}&locked=1`;
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function isGuestTool(pathname, env) {
  if (!pathname.startsWith("/tools/")) return false;
  const rest = pathname.slice("/tools/".length);
  const match = TOOL_SLUG.exec(rest);
  if (!match) return false;
  return guestToolIds(env).has(match[1]);
}

function toolSlug(pathname) {
  if (!pathname.startsWith("/tools/")) return null;
  const match = TOOL_SLUG.exec(pathname.slice("/tools/".length));
  return match ? match[1] : null;
}

async function toolPageExists(request, env, slug) {
  const probeUrl = new URL(`/tools/${slug}`, request.url);
  const probe = await env.ASSETS.fetch(new Request(probeUrl.toString(), { method: "HEAD" }));
  return probe.ok;
}

async function hasSignedInSession(request, env) {
  const cookie = request.headers.get("Cookie");
  if (!cookie) return false;
  const target = new URL("/api/session", backendOrigin(env));
  const response = await fetch(target.toString(), {
    method: "GET",
    headers: {
      Accept: "application/json",
      Cookie: cookie,
    },
    redirect: "manual",
  });
  if (!response.ok) {
    throw new Error(`Session check failed with HTTP ${response.status}`);
  }
  const data = await response.json().catch(() => null);
  return Boolean(data && data.user);
}

async function proxyToBackend(request, env) {
  const incoming = new URL(request.url);
  const backend = backendOrigin(env);
  const target = new URL(incoming.pathname + incoming.search, backend);
  const headers = new Headers(request.headers);
  for (const name of HOP_BY_HOP) headers.delete(name);
  for (const name of CLIENT_FORWARDING_HEADERS) headers.delete(name);
  headers.delete("host");
  headers.delete("content-length");

  // Flask's CSRF guard compares Origin with request.host_url. Browsers send the
  // public Cloudflare origin for same-origin POSTs, so rewrite only an exact
  // same-origin value to the Render origin. Cross-site origins are forwarded
  // unchanged and rejected by Flask as before.
  const origin = request.headers.get("Origin");
  if (origin && origin.replace(/\/+$/, "") === incoming.origin) {
    headers.set("Origin", new URL(backend).origin);
  }

  const method = request.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: "manual",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "network error";
    console.error("Fileora backend proxy failure:", message);
    if (incoming.pathname.startsWith("/api/")) {
      return jsonError("The Fileora service is temporarily unavailable. Please try again.", 502);
    }
    return pageError("The Fileora service is temporarily unavailable. Please try again.", 502);
  }

  const responseHeaders = new Headers();
  for (const [name, value] of upstream.headers) {
    const lowered = name.toLowerCase();
    if (lowered === "set-cookie") continue;
    if (SKIP_RESPONSE_HEADERS.has(lowered)) continue;
    responseHeaders.append(name, value);
  }
  // Preserve every cookie separately (Flask session cookie plus any future
  // cookies); Headers iteration would otherwise combine Set-Cookie values.
  const cookies = typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
  for (const cookie of cookies) responseHeaders.append("Set-Cookie", cookie);

  // Keep browser redirects on the Cloudflare origin if Flask ever emits an
  // absolute backend URL.
  const location = upstream.headers.get("Location");
  if (location) {
    try {
      const resolved = new URL(location, target);
      if (resolved.origin === new URL(backend).origin) {
        responseHeaders.set("Location", `${resolved.pathname}${resolved.search}${resolved.hash}`);
      } else {
        responseHeaders.set("Location", location);
      }
    } catch {
      responseHeaders.set("Location", location);
    }
  }

  // Avoid returning a body for HEAD/204/304 responses.
  if (method === "HEAD" || upstream.status === 204 || upstream.status === 304) {
    return new Response(null, { status: upstream.status, statusText: upstream.statusText, headers: responseHeaders });
  }
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: responseHeaders });
}

function isBackendPath(pathname) {
  return (
    pathname.startsWith("/api/") ||
    pathname === "/api" ||
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/logout" ||
    pathname === "/dashboard" ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/health" ||
    pathname.startsWith("/static/css/") ||
    pathname.startsWith("/static/js/")
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    try {
      if (isBackendPath(pathname)) {
        return await proxyToBackend(request, env);
      }

      if (pathname.startsWith("/tools/")) {
        const slug = toolSlug(pathname);
        if (!slug) {
          // Unknown/nested tool path: let Static Assets apply 404 handling.
          return await env.ASSETS.fetch(request);
        }
        const method = request.method.toUpperCase();
        if ((method === "GET" || method === "HEAD") && !isGuestTool(pathname, env)) {
          // Match Render's 404 for unknown tools instead of sending guests to
          // sign in for a page that does not exist.
          if (!(await toolPageExists(request, env, slug))) {
            return await env.ASSETS.fetch(request);
          }
          const cookie = request.headers.get("Cookie");
          if (!cookie) return redirectToLogin(request);
          if (!(await hasSignedInSession(request, env))) return redirectToLogin(request);
        }
        return await env.ASSETS.fetch(request);
      }

      return await env.ASSETS.fetch(request);
    } catch (error) {
      const message = error instanceof Error ? error.message : "unexpected error";
      console.error("Fileora Cloudflare Worker failure:", message);
      if (pathname.startsWith("/api/")) {
        return jsonError("The Fileora service is temporarily unavailable. Please try again.", 503);
      }
      return pageError("This page is temporarily unavailable. Please try again.", 503);
    }
  },
};
