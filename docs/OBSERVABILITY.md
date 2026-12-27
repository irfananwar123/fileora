# Observability

## Structured JSON logs

Every application log line is one JSON object written to `stderr` (Render
captures it in the service log stream). Each line contains:

| Field | Meaning |
| --- | --- |
| `timestamp` | UTC ISO-8601 with milliseconds, e.g. `2026-12-27T06:47:56.816Z` |
| `level` | `DEBUG`, `INFO`, `WARNING`, `ERROR` or `CRITICAL` |
| `logger` | Logger name (`fileora`, `fileora.access`, `fileora.db`, ...) |
| `message` | Human-readable message |
| `request_id` | Correlation ID for a request; `null` for background jobs/maintenance |
| `user_id` | Authenticated user ID; `null` for anonymous or background logs |
| `trace_id` | Active OpenTelemetry trace ID (32 hex chars); `null` outside a span |
| `span_id` | Active OpenTelemetry span ID (16 hex chars); `null` outside a span |
| `exception` | Formatted traceback, present on exception logs |
| extras | Structured fields such as `http` on access logs |

Set the level with `FILEORA_LOG_LEVEL` (default `INFO`).

### Request correlation

- The app accepts an incoming `X-Request-ID` header when it is 8-64 characters
  of `[A-Za-z0-9._:-]`; otherwise it generates a 32-character hex ID.
- Every response includes `X-Request-ID` (including errors and redirects).
- The same ID is attached to all log lines emitted while handling that request,
  so a user-reported ID can be searched directly in the logs.
- Only the route path (without query string), method, status and duration are
  logged for access records. Headers, cookies and request/response bodies are
  never logged.
- Static asset requests are not access-logged (their 4xx/5xx responses still
  get `X-Request-ID`).

Access log example (line breaks added for readability):

```json
{
  "timestamp": "2026-12-27T06:47:56.819Z",
  "level": "INFO",
  "logger": "fileora.access",
  "message": "request completed",
  "request_id": "probe-0bf4a5608ff7",
  "user_id": "4f1c...",
  "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736",
  "span_id": "00f067aa0ba902b7",
  "http": {"method": "GET", "path": "/api/me", "status": 200, "duration_ms": 12.41}
}
```

Requests returning HTTP 5xx are logged at `ERROR`; other access records use
`INFO`. A 4xx is an expected client outcome and is identifiable by
`http.status`, not by level. Job worker, maintenance and database pool logs have
`request_id` and `user_id` set to `null` (the job/order ID is in the message).

### Secret handling

- Code must never log passwords, password hashes, tokens, cookies, API keys,
  full connection strings or request bodies.
- As defence in depth, the formatter redacts configured secret values
  (`SECRET_KEY`, database URL/password, Cashfree/Stripe/Razorpay webhook
  secrets, `CLOUDFLARE_PROXY_SECRET`, admin password) plus common credential
  shapes in messages, exceptions and extras: `Bearer`/`Basic` credentials,
  `password=`, `token:`, `api_key=`, secret query parameters, and URL userinfo.
- Outbound Cashfree error bodies are additionally redacted before logging and
  truncated.
- Redaction protects against accidental logging but is not a substitute for
  reviewing new log statements.

### Known scope

- Gunicorn's own process-lifecycle lines (startup/shutdown) still use Gunicorn's
  default text format; all Flask/application and worker logs are JSON.
- Flask's `app.logger`, module loggers (`fileora.db`, `fileora.billing`, ...)
  and the `fileora.access` logger all use the same root JSON handler, so a
  single `FILEORA_LOG_LEVEL` controls them.

## OpenTelemetry tracing

Tracing uses the OpenTelemetry Python SDK (`opentelemetry-api`, `opentelemetry-sdk`,
`opentelemetry-exporter-otlp-proto-http`; all free libraries).

### What is traced

- **Inbound requests** (`SERVER` span): span name is `METHOD <route template>`
  (for example `GET /api/jobs/<job_id>`, low cardinality; unmatched requests use
  the path). Attributes: `http.request.method`, `http.route`, `url.path`
  (no query string), `http.response.status_code`, `fileora.request_id`, and
  `enduser.id` for authenticated requests. HTTP 5xx sets span status `ERROR`;
  4xx stays unset (client outcome, visible in status attribute).
- **W3C trace context**: valid `traceparent`/`tracestate` request headers are
  extracted so traces continue across an ingress proxy/collector; invalid
  headers start a new trace.
- **Outbound Cashfree calls** (`CLIENT` child span): name `METHOD host`, with
  method, host, port, scheme, path and response status. Request headers
  (provider credentials), bodies and query strings are never recorded.
- **Log correlation**: every JSON log line emitted during a span carries
  `trace_id` and `span_id`, so logs can be joined to traces in an observability
  backend.

Exception events are recorded with stack traces but no request bodies or
headers. Database queries, cache operations and background job processing do
not have custom spans yet.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `FILEORA_OTEL_ENABLED` | `1` | Set `0`/`false` to disable tracing entirely |
| `OTEL_SERVICE_NAME` | `fileora` | `service.name` resource attribute |
| `FILEORA_OTEL_SAMPLE_RATIO` | `1.0` | Head-based sampling ratio `0.0`-`1.0` (parent-based) |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | unset | Full OTLP/HTTP traces URL, e.g. `https://collector.example.com:4318/v1/traces` |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | unset | Collector base URL; exporter appends `/v1/traces` |
| `OTEL_EXPORTER_OTLP_HEADERS` | unset | Exporter auth headers, e.g. `authorization=Bearer <token>` (secret; env only) |
| `OTEL_EXPORTER_OTLP_TIMEOUT` | exporter default | Export timeout (ms) |

When neither OTLP endpoint variable is set, spans are still created (so trace
IDs appear in logs and in-process tests can inspect them) but nothing is sent
over the network. To collect traces in production, point the endpoint at any
OTLP/HTTP-compatible backend or an OpenTelemetry Collector; no vendor SDK or
paid service is bundled. The exporter batches spans in a background thread and
flushes on process shutdown. Export failures are handled inside the SDK and do
not fail requests. The endpoint and headers are never logged.

### Correlation workflow

1. User reports an error; capture the `X-Request-ID` from the response or the
   `trace_id` from the frontend/network tooling.
2. Search JSON logs for `request_id` or `trace_id` to see all lines and the
   access record (`http.status`, `http.duration_ms`).
3. Use `trace_id` / `span_id` in the trace backend to inspect the request and
   child Cashfree spans, latency and error status.

## Latency, error-rate metrics and alerts (no paid service)

An in-process metrics module (`fileora/metrics.py`, standard library only) keeps
a bounded ring buffer of the most recent 5,000 request samples and computes
rolling-window statistics. It never stores request/response bodies, query
strings, headers, user IDs or IP addresses.

### Endpoints

| Endpoint | Access | Format |
| --- | --- | --- |
| `GET /metrics` | Public by default; when `FILEORA_METRICS_TOKEN` is set, requires `X-Metrics-Token: <token>` or `Authorization: Bearer <token>` (otherwise `401` with `WWW-Authenticate`) | Prometheus text exposition format, `Cache-Control: no-store` |
| `GET /api/admin/metrics` | Admin session (same gate as other `/api/admin/*` endpoints) | JSON snapshot for the admin dashboard Reliability card |
| `/health` | Public | Liveness/readiness JSON (not included in metrics samples) |

`/metrics` itself and `/health` are excluded from request sampling so
monitoring probes do not skew latency or error rate.

### What is measured

- Requests per rolling window (`FILEORA_METRICS_WINDOW_SECONDS`, default 300 s).
- Latency percentiles `p50`, `p95`, `p99` in milliseconds (nearest-rank over the
  ring buffer).
- 5xx error rate, status-class buckets (`2xx`, `3xx`, `4xx`, `5xx`), and
  top routes by p95 latency (at most 15 routes; route templates such as
  `/api/jobs/<job_id>` keep cardinality low).
- Lifetime counters (total requests, total 5xx) since process start.

The admin Reliability card polls `/api/admin/metrics` every 30 seconds only
while the browser tab is visible and shows p95, error rate, request count,
recent alerts and per-route p95 bars.

### Built-in alerts

Alerts are evaluated on each sampled request, throttled to at most once every
5 seconds:

- `p95 latency` exceeds `FILEORA_METRICS_P95_THRESHOLD_MS` (default `1500` ms).
- `5xx error rate` exceeds `FILEORA_METRICS_ERROR_RATE_THRESHOLD` (default
  `0.02`, i.e. 2%).
- Both require at least `FILEORA_METRICS_MIN_SAMPLES` samples (default `20`)
  in the window so a single cold-start error does not page anyone.

When triggered, the app logs a structured `ERROR` line from logger
`fileora.metrics` and, if `FILEORA_ALERT_WEBHOOK_URL` is set, POSTs a small JSON
payload `{"text": "..."}` (Slack/Discord-compatible incoming-webhook shape) from
a daemon thread with a 5-second timeout. Only `http(s)` URLs are accepted, the
webhook URL is never logged, and a failing webhook never affects requests.
Alerts are rate-limited by `FILEORA_METRICS_ALERT_COOLDOWN_SECONDS` (default
`300` s).

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `FILEORA_METRICS_WINDOW_SECONDS` | `300` | Rolling window for percentiles and error rate |
| `FILEORA_METRICS_P95_THRESHOLD_MS` | `1500` | Latency alert threshold |
| `FILEORA_METRICS_ERROR_RATE_THRESHOLD` | `0.02` | 5xx rate alert threshold (0-1) |
| `FILEORA_METRICS_MIN_SAMPLES` | `20` | Minimum samples before alerting |
| `FILEORA_METRICS_ALERT_COOLDOWN_SECONDS` | `300` | Minimum seconds between identical alerts |
| `FILEORA_METRICS_TOKEN` | unset | Optional bearer/header token protecting `/metrics` |
| `FILEORA_ALERT_WEBHOOK_URL` | unset | Optional Slack/Discord-compatible webhook for alert delivery |

### Scope and limits

- Metrics are **per worker process** (each Gunicorn worker has its own ring
  buffer), so the admin card and `/metrics` describe the worker that served the
  request. For fleet-wide dashboards, scrape `/metrics` from every instance with
  a Prometheus-compatible collector or aggregate the logs; a hosted APM/metrics
  service is optional and paid, and is not required for the built-in alerts.
- Counters reset on restart and when a worker is recycled. Use the structured
  logs or an external TSDB when you need long-term retention.
- `FILEORA_ALERT_WEBHOOK_URL` and `FILEORA_METRICS_TOKEN` are redacted from logs
  by the logging configuration.

### Verification

`tests/test_metrics.py` covers percentile math, ring-buffer bounds, rolling
window expiry, 5xx error rate, route summaries, alert thresholds/cooldown,
webhook URL validation and failure isolation, `/metrics` token guard, and the
admin JSON endpoint.
