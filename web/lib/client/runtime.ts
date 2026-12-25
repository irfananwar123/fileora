import { Capacitor } from "@capacitor/core";
import { BACKEND_ORIGINS } from "./backendConfig";

/** Primary Flask backend used by the bundled Android app (backup is in backendConfig). */
export const DEFAULT_NATIVE_API_BASE = BACKEND_ORIGINS[0];

export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Web keeps same-origin URLs (Flask serves the export). Android calls the
 * production backend directly, so every API URL must be absolute there.
 */
export function apiBase(): string {
  if (!isNativeApp()) return "";
  const configured = process.env.NEXT_PUBLIC_API_BASE?.trim();
  return (configured || DEFAULT_NATIVE_API_BASE).replace(/\/+$/, "");
}

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = apiBase();
  if (!base) return path;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Public website URL for links shared from the Android app. */
export function webUrl(path = "/"): string {
  const base = apiBase();
  if (!base) return path;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Capacitor serves the export at https://localhost/ and falls back to
 * index.html for extensionless paths. Android navigation therefore needs the
 * exported `.html` file explicitly; the website keeps its clean Flask URLs.
 */
export function appPath(path: string): string {
  if (!isNativeApp() || typeof window === "undefined") return path;
  if (!path.startsWith("/") || path.startsWith("/api/") || path.startsWith("/static/")) return path;
  const url = new URL(path, window.location.origin);
  const segments = url.pathname.split("/").filter(Boolean);
  const last = segments[segments.length - 1] ?? "";
  if (last && !last.includes(".")) {
    url.pathname = `${url.pathname.replace(/\/$/, "")}.html`;
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function navigateTo(path: string): void {
  if (typeof window === "undefined") return;
  window.location.href = appPath(path);
}
