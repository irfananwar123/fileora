import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

/**
 * Canonical host & scheme enforcement.
 *
 * Redirects:
 *   http://*                      -> https://www.filetopdf.in (301)
 *   https://filetopdf.in/*        -> https://www.filetopdf.in/* (301)
 *   http://www.filetopdf.in/*     -> https://www.filetopdf.in/* (301)
 *
 * Trailing slashes are already normalized by next.config `trailingSlash: false`.
 * API routes and static assets are left untouched.
 */

const CANONICAL_HOST = "www.filetopdf.in";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = request.headers.get("host") ?? "";
  const protocol = request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(":", "");

  // Skip API, static, and internal Next.js routes
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/static/") ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname.startsWith("/sitemap-") ||
    pathname.startsWith("/llms")
  ) {
    return NextResponse.next();
  }

  // Determine if we need to redirect
  let shouldRedirect = false;
  let targetUrl = request.nextUrl.clone();

  // Force HTTPS
  if (protocol !== "https") {
    shouldRedirect = true;
    targetUrl.protocol = "https:";
  }

  // Force www host
  if (host !== CANONICAL_HOST) {
    shouldRedirect = true;
    targetUrl.host = CANONICAL_HOST;
  }

  if (shouldRedirect) {
    targetUrl.pathname = pathname;
    targetUrl.search = request.nextUrl.search;
    targetUrl.hash = request.nextUrl.hash;
    return NextResponse.redirect(targetUrl.toString(), 301);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next|_vercel|api|static|robots.txt|sitemap|llms).*)"],
};
