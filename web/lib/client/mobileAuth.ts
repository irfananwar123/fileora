import {
  ApiUnavailableError,
  apiFetch,
  apiUrlForOrigin,
  withBackendFailover,
} from "./apiClient";
import { ALL_SERVERS_FAILED_MESSAGE, API_REQUEST_TIMEOUT_MS } from "./backendConfig";
import { isNativeApp } from "./runtime";
import { readSecureToken, removeSecureToken, writeSecureToken } from "./secureTokens";

export type MobileUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  plan: string;
  effectivePlan?: string;
  planTier?: "FREE" | "STARTER_3" | "PLUS_5" | "PRO_10";
  planName?: string;
  subscriptionStatus?: "INACTIVE" | "ACTIVE" | "EXPIRED" | "REVOKED";
  currentPeriodEnd?: string | null;
  adFree?: boolean;
  admin?: boolean;
  paymentsEnabled?: boolean;
  enforced?: boolean;
  limits?: {
    dailyTasks: number | null;
    maxFileMb: number;
    maxPages: number | null;
    batch: number;
    historyDays: number;
    aiCreditsMonth: number | null;
    priorityQueue: boolean;
    serverPriority: number;
    serverDelayMs: number;
    downloadKbps: number | null;
    queueLabel: string;
    highToolsPerDay: number | null;
    usedToday?: number;
    remaining?: number | null;
    highToolsUsedToday?: number;
    highToolsRemaining?: number | null;
  };
};

type TokenPayload = {
  tokenType?: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn?: number;
  user?: MobileUser | null;
};

let accessToken: string | null = null;
let accessExpiresAt = 0;
let cachedUser: MobileUser | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let refreshUnavailable = false;

export function cachedMobileUser(): MobileUser | null {
  return cachedUser;
}

export function hasMobileAccessToken(): boolean {
  return Boolean(accessToken && Date.now() < accessExpiresAt);
}

function forgetTokens(): void {
  accessToken = null;
  accessExpiresAt = 0;
  cachedUser = null;
}

async function clearMobileSession(): Promise<void> {
  forgetTokens();
  try {
    await removeSecureToken();
  } catch {
    /* storage may already be gone */
  }
}

async function applyTokens(payload: TokenPayload): Promise<void> {
  accessToken = payload.accessToken;
  accessExpiresAt = Date.now() + Math.max(0, Number(payload.expiresIn) - 30) * 1000;
  if (payload.user !== undefined) cachedUser = payload.user;
  await writeSecureToken(payload.refreshToken);
}

function platformName(): string {
  return "File to PDF Android app";
}

async function performRefresh(): Promise<string | null> {
  refreshUnavailable = false;
  const refreshToken = await readSecureToken().catch(() => null);
  if (!refreshToken) return null;
  try {
    const response = await apiFetch("/api/mobile/auth/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });
    if (response.status === 401 || response.status === 403) {
      await clearMobileSession();
      return null;
    }
    if (response.status >= 500) {
      refreshUnavailable = true;
      return null;
    }
    if (!response.ok) return null; // rate-limited or temporary outage: keep the token
    const payload = (await response.json()) as TokenPayload;
    await applyTokens(payload);
    return payload.accessToken;
  } catch {
    refreshUnavailable = true;
    return null;
  }
}

/** Single-flight: concurrent callers share one rotation request. */
export function refreshAccessToken(force = false): Promise<string | null> {
  if (!force && hasMobileAccessToken()) return Promise.resolve(accessToken);
  if (!refreshInFlight) {
    refreshInFlight = performRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function finishMobileAuth(response: Response, fallbackError: string): Promise<MobileUser | null> {
  const data = (await response.json().catch(() => ({}))) as TokenPayload & { error?: string };
  if (!response.ok) throw new Error(data.error || fallbackError);
  try {
    await applyTokens(data);
  } catch {
    await clearMobileSession();
    throw new Error("Secure token storage is unavailable on this device.");
  }
  return cachedUser;
}

export async function mobileLogin(email: string, password: string): Promise<MobileUser | null> {
  const response = await apiFetch("/api/mobile/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, deviceName: platformName() }),
    cache: "no-store",
  });
  return finishMobileAuth(response, "Sign-in failed.");
}

export async function mobileRegister(name: string, email: string, password: string): Promise<MobileUser | null> {
  const response = await apiFetch("/api/mobile/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password, deviceName: platformName() }),
    cache: "no-store",
  });
  return finishMobileAuth(response, "We could not create your account.");
}

export async function mobileLogout(): Promise<void> {
  const refreshToken = await readSecureToken().catch(() => null);
  const token = accessToken;
  if (refreshToken || token) {
    const headers: Record<string, string> = {};
    if (refreshToken) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      await apiFetch("/api/mobile/auth/logout", {
        method: "POST",
        headers,
        body: refreshToken ? JSON.stringify({ refreshToken }) : "{}",
        cache: "no-store",
      });
    } catch {
      /* clear locally even if the server is unreachable */
    }
  }
  await clearMobileSession();
}

export async function mobileMe(force = false): Promise<MobileUser | null> {
  if (!force && cachedUser && hasMobileAccessToken()) return cachedUser;
  let token = await refreshAccessToken(force);
  if (!token) {
    if (refreshUnavailable) throw new Error(ALL_SERVERS_FAILED_MESSAGE);
    return null;
  }
  let response = await apiFetch("/api/mobile/auth/me", {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (response.status === 401) {
    token = await refreshAccessToken(true);
    if (!token) {
      if (refreshUnavailable) throw new Error(ALL_SERVERS_FAILED_MESSAGE);
      return null;
    }
    response = await apiFetch("/api/mobile/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
  }
  if (response.status >= 500) throw new Error(ALL_SERVERS_FAILED_MESSAGE);
  if (!response.ok) return cachedUser;
  const data = (await response.json()) as { user?: MobileUser | null };
  cachedUser = data.user ?? null;
  return cachedUser;
}

async function nativeAuthorizedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  let token = await refreshAccessToken();
  if (!token) throw new Error("Sign in to continue.");
  const send = (value: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${value}`);
    return apiFetch(path, { ...init, headers, credentials: "omit" });
  };
  let response = await send(token);
  if (response.status === 401) {
    token = await refreshAccessToken(true);
    if (token) response = await send(token);
  }
  return response;
}

export async function mobileFetch(
  path: string,
  init: RequestInit = {},
  options: { authenticated?: boolean } = {},
): Promise<Response> {
  if (!isNativeApp()) return apiFetch(path, init);
  if (options.authenticated === false) {
    return apiFetch(path, { ...init, credentials: "omit" });
  }
  return nativeAuthorizedFetch(path, init);
}

function base64ToBlob(value: string, type: string): Blob {
  const binary = atob(value.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: type || "application/octet-stream" });
}

/**
 * Binary-safe download. The patched Capacitor HTTP fetch treats non-JSON
 * responses as text, so native binary downloads go through the explicit
 * CapacitorHttp blob response type instead.
 */
export async function fetchAuthorizedBlob(path: string): Promise<Blob> {
  if (!isNativeApp()) {
    const response = await apiFetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(await readDownloadError(response));
    return response.blob();
  }

  const { CapacitorHttp } = await import("@capacitor/core");
  let token = await refreshAccessToken();
  if (!token) throw new Error("Sign in to continue.");
  const request = async (value: string) => {
    try {
      return await withBackendFailover(
        (origin) =>
          CapacitorHttp.request({
            url: apiUrlForOrigin(origin, path),
            method: "GET",
            headers: { Authorization: `Bearer ${value}` },
            responseType: "blob",
            connectTimeout: API_REQUEST_TIMEOUT_MS,
            readTimeout: API_REQUEST_TIMEOUT_MS,
          }),
        (result) => result.status,
      );
    } catch (error) {
      if (error instanceof ApiUnavailableError) throw new Error(error.message);
      throw error;
    }
  };
  let result = await request(token);
  if (result.status === 401) {
    token = await refreshAccessToken(true);
    if (token) result = await request(token);
  }
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`The file could not be downloaded (HTTP ${result.status}).`);
  }
  const contentType =
    result.headers["Content-Type"] || result.headers["content-type"] || "application/octet-stream";
  return base64ToBlob(String(result.data ?? ""), String(contentType));
}

async function readDownloadError(response: Response): Promise<string> {
  const fallback = "The finished file could not be downloaded. Please try again.";
  try {
    const text = await response.text();
    try {
      const data = JSON.parse(text) as { error?: string; message?: string };
      if (data.error) return data.error;
      if (data.message) return data.message;
    } catch {
      /* non-JSON error response */
    }
  } catch {
    /* unreadable error response */
  }
  return fallback;
}
