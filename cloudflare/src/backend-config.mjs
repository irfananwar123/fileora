import config from "../../web/lib/client/backendConfig.json" with { type: "json" };

/**
 * Fileora backend failover configuration.
 *
 * The single source of truth is web/lib/client/backendConfig.json, shared with
 * the frontend. The NEW Render backend is tried first; the OLD backend is the
 * backup. Requests move to the backup only after a network/CORS failure, a
 * timeout, or an HTTP 5xx response.
 */
export const BACKEND_ORIGINS = config.backendOrigins;
export const REQUEST_TIMEOUT_MS = config.requestTimeoutMs;
export const ALL_SERVERS_FAILED_MESSAGE = config.allServersFailedMessage;
export const ALL_SERVERS_TIMED_OUT_MESSAGE = config.allServersTimedOutMessage;
