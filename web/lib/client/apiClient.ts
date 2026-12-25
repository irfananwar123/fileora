import {
  ALL_SERVERS_FAILED_MESSAGE,
  ALL_SERVERS_TIMED_OUT_MESSAGE,
  API_REQUEST_TIMEOUT_MS,
  BROWSER_REQUEST_TIMEOUT_MS,
  runtimeBackendOrigins,
} from "./backendConfig";
import { isNativeApp } from "./runtime";

/** Both backends failed for a network/CORS/timeout reason. */
export class ApiUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ApiUnavailableError";
  }
}

/** Every backend answered with HTTP 500 or higher. */
export class ApiHttpUnavailableError extends ApiUnavailableError {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiHttpUnavailableError";
    this.status = status;
  }
}

function timeoutError(): DOMException {
  return new DOMException("The request timed out.", "TimeoutError");
}

export function apiUrlForOrigin(origin: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${origin.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

export function unavailableResponse(
  status: number,
  message: string,
): Response {
  return new Response(JSON.stringify({ error: message }), {
    status: status >= 500 && status <= 599 ? status : 503,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

/**
 * Shared failover runner for every API request.
 *
 * Tries BACKEND_ORIGINS in order (NEW first, OLD backup). Each attempt gets a
 * fresh 90 second timeout. A backend is skipped only on a network/CORS error,
 * a timeout, or HTTP status >= 500. Slow responses within 90 seconds are never
 * abandoned early.
 */
export async function withBackendFailover<T>(
  attempt: (origin: string, signal: AbortSignal) => Promise<T>,
  statusOf: (result: T) => number,
  discard?: (result: T) => void,
): Promise<T> {
  let lastTimeout = false;
  let lastError: unknown = null;
  const origins = runtimeBackendOrigins();

  for (let index = 0; index < origins.length; index += 1) {
    const origin = origins[index];
    const isLast = index === origins.length - 1;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;

    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort(timeoutError());
          reject(timeoutError());
        }, API_REQUEST_TIMEOUT_MS);
      });
      const result = await Promise.race([
        attempt(origin, controller.signal),
        timeout,
      ]);
      const status = statusOf(result);
      if (status >= 500) {
        try {
          discard?.(result);
        } catch {
          /* response may already be closed */
        }
        if (isLast) {
          throw new ApiHttpUnavailableError(status, ALL_SERVERS_FAILED_MESSAGE);
        }
        lastError = new ApiHttpUnavailableError(status, ALL_SERVERS_FAILED_MESSAGE);
        continue;
      }
      return result;
    } catch (error) {
      if (error instanceof ApiUnavailableError) throw error;
      if (timedOut) lastTimeout = true;
      lastError = error;
      if (isLast) {
        throw new ApiUnavailableError(
          lastTimeout ? ALL_SERVERS_TIMED_OUT_MESSAGE : ALL_SERVERS_FAILED_MESSAGE,
          { cause: lastError },
        );
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  throw new ApiUnavailableError(ALL_SERVERS_FAILED_MESSAGE, { cause: lastError });
}

async function fetchSameOrigin(path: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort(timeoutError());
        reject(timeoutError());
      }, BROWSER_REQUEST_TIMEOUT_MS);
    });
    return await Promise.race([
      fetch(path, {
        credentials: "same-origin",
        ...init,
        signal: controller.signal,
      }),
      timeout,
    ]);
  } catch (error) {
    if (timedOut) {
      throw new ApiUnavailableError(ALL_SERVERS_TIMED_OUT_MESSAGE, { cause: error });
    }
    throw new ApiUnavailableError(ALL_SERVERS_FAILED_MESSAGE, { cause: error });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function fetchNativeBackends(path: string, init: RequestInit): Promise<Response> {
  return withBackendFailover<Response>(
    (origin, signal) =>
      fetch(apiUrlForOrigin(origin, path), {
        ...init,
        credentials: init.credentials ?? "omit",
        signal,
      }),
    (response) => response.status,
    (response) => {
      void response.body?.cancel().catch(() => {});
    },
  );
}

/**
 * The single shared API call used by the web app and Android app. Browser
 * requests stay same-origin through the Cloudflare Worker (which applies the
 * same backend failover). Native requests try the configured backends in order.
 */
export async function apiFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  try {
    if (isNativeApp()) return await fetchNativeBackends(path, init);
    return await fetchSameOrigin(path, init);
  } catch (error) {
    if (error instanceof ApiHttpUnavailableError) {
      return unavailableResponse(error.status, ALL_SERVERS_FAILED_MESSAGE);
    }
    if (error instanceof ApiUnavailableError) {
      return unavailableResponse(503, error.message);
    }
    throw error;
  }
}
