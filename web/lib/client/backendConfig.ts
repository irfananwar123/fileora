import config from "./backendConfig.json";

/**
 * File to PDF backend failover configuration (single source of truth).
 *
 * The NEW Render backend is tried first. The OLD backend is the backup.
 * Keep every backend base URL in backendConfig.json; the Cloudflare Worker
 * imports the same file. Requests move to the backup only after a
 * network/CORS failure, a timeout, or an HTTP 5xx response.
 */
export const BACKEND_ORIGINS = config.backendOrigins as readonly string[];

/** Free Render servers can take a long time to wake up. */
export const API_REQUEST_TIMEOUT_MS = config.requestTimeoutMs;

/** Browser requests go through the same-origin Worker, which tries both. */
export const BROWSER_REQUEST_TIMEOUT_MS = API_REQUEST_TIMEOUT_MS * BACKEND_ORIGINS.length;

export const ALL_SERVERS_FAILED_MESSAGE = config.allServersFailedMessage;
export const ALL_SERVERS_TIMED_OUT_MESSAGE = config.allServersTimedOutMessage;

/**
 * Primary/backup list for client requests. NEXT_PUBLIC_API_BASE is an optional
 * dev/staging override that is tried first, followed by the configured backup.
 */
export function runtimeBackendOrigins(): readonly string[] {
  const override = process.env.NEXT_PUBLIC_API_BASE?.trim().replace(/\/+$/, "");
  if (!override) return BACKEND_ORIGINS;
  return [override, ...BACKEND_ORIGINS.filter((origin) => origin !== override)];
}
