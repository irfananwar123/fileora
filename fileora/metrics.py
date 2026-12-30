"""Bounded in-process request metrics, p95 latency and error-rate alerts.

Free-tier friendly observability with no paid service or extra dependency:

* Every non-static request records duration, status and route template in a
  bounded ring buffer (default 5,000 samples).
* ``snapshot()`` computes p50/p95/p99 latency, error rate (HTTP 5xx), status
  buckets and per-route p95 over a rolling window (default 5 minutes).
* Threshold breaches emit one structured log alert per cooldown window and,
  when ``FILEORA_ALERT_WEBHOOK_URL`` is configured, POST a small JSON payload
  to that webhook (Slack/Discord-compatible ``text`` field included).
* ``/metrics`` exposes Prometheus text format; ``/api/admin/metrics`` feeds the
  admin dashboard.

Metrics are per worker process. For fleet-wide numbers scrape ``/metrics``
from Prometheus-compatible storage or aggregate the JSON access logs.
"""

from __future__ import annotations

import collections
import json
import logging
import math
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

logger = logging.getLogger("fileora.metrics")

DEFAULT_WINDOW_SECONDS = 300
DEFAULT_P95_THRESHOLD_MS = 1500.0
DEFAULT_ERROR_RATE_THRESHOLD = 0.02
DEFAULT_MIN_SAMPLES = 20
DEFAULT_ALERT_COOLDOWN_SECONDS = 300
DEFAULT_MAX_SAMPLES = 5000
DEFAULT_NO_DATA_P95 = 0.0
EVALUATION_INTERVAL_SECONDS = 5.0


def _cfg(config, key: str, default):
    if config is None:
        return default
    try:
        return config.get(key, default)
    except Exception:
        return getattr(config, key, default)


def _number(config, key: str, default: float, minimum: float = 0.0) -> float:
    try:
        return max(minimum, float(_cfg(config, key, default)))
    except (TypeError, ValueError):
        return float(default)


def _iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, tz=timezone.utc).isoformat(timespec="seconds")


def percentile(sorted_values: list[float], fraction: float) -> float:
    """Nearest-rank percentile; returns 0.0 for an empty sample."""
    if not sorted_values:
        return 0.0
    fraction = min(1.0, max(0.0, float(fraction)))
    index = max(0, math.ceil(fraction * len(sorted_values)) - 1)
    return float(sorted_values[min(index, len(sorted_values) - 1)])


class RequestMetrics:
    def __init__(self, max_samples: int = DEFAULT_MAX_SAMPLES) -> None:
        self._lock = threading.Lock()
        self._samples: collections.deque = collections.deque(maxlen=max(64, int(max_samples)))
        self._alerts: collections.deque = collections.deque(maxlen=50)
        self._last_alert: dict[str, float] = {}
        self._last_evaluation = 0.0
        self._lifetime_requests = 0
        self._lifetime_errors = 0
        self._started_at = time.time()

    def reset(self) -> None:
        with self._lock:
            self._samples.clear()
            self._alerts.clear()
            self._last_alert.clear()
            self._last_evaluation = 0.0
            self._lifetime_requests = 0
            self._lifetime_errors = 0
            self._started_at = time.time()

    # -- recording -------------------------------------------------------
    def record(
        self,
        *,
        method: str,
        route: str,
        status: int,
        duration_ms: float,
        config=None,
        now: float | None = None,
        evaluate_alerts: bool = True,
    ) -> list[dict]:
        """Store one request sample. Returns alerts fired by this sample."""
        moment = time.monotonic() if now is None else float(now)
        try:
            status_code = int(status)
        except (TypeError, ValueError):
            status_code = 500
        try:
            elapsed = max(0.0, float(duration_ms))
        except (TypeError, ValueError):
            elapsed = 0.0
        label = f"{str(method or 'GET').upper()} {str(route or 'unknown')[:140]}"
        is_error = status_code >= 500

        with self._lock:
            self._samples.append((moment, elapsed, status_code, label))
            self._lifetime_requests += 1
            if is_error:
                self._lifetime_errors += 1
            should_evaluate = (
                evaluate_alerts
                and moment - self._last_evaluation >= EVALUATION_INTERVAL_SECONDS
            )
            if should_evaluate:
                self._last_evaluation = moment
                fired = self._evaluate_alerts_locked(config, moment)
            else:
                fired = []

        for alert in fired:
            logger.error(
                "Reliability alert: %s",
                alert["message"],
                extra={"alert": alert},
            )
            url = str(_cfg(config, "ALERT_WEBHOOK_URL", "") or "").strip()
            if url:
                self._queue_webhook(url, alert)
        return fired

    def _evaluate_alerts_locked(self, config, moment: float) -> list[dict]:
        window = _number(config, "METRICS_WINDOW_SECONDS", DEFAULT_WINDOW_SECONDS, 1.0)
        min_samples = int(_number(config, "METRICS_MIN_SAMPLES", DEFAULT_MIN_SAMPLES, 1.0))
        p95_threshold = _number(config, "METRICS_P95_THRESHOLD_MS", DEFAULT_P95_THRESHOLD_MS, 1.0)
        error_threshold = _number(
            config, "METRICS_ERROR_RATE_THRESHOLD", DEFAULT_ERROR_RATE_THRESHOLD, 0.0
        )
        cooldown = _number(
            config, "METRICS_ALERT_COOLDOWN_SECONDS", DEFAULT_ALERT_COOLDOWN_SECONDS, 0.0
        )
        cutoff = moment - window
        recent = [sample for sample in self._samples if sample[0] >= cutoff]
        if len(recent) < min_samples:
            return []
        durations = sorted(sample[1] for sample in recent)
        p95 = percentile(durations, 0.95)
        errors = sum(1 for sample in recent if sample[2] >= 500)
        error_rate = errors / len(recent)

        fired: list[dict] = []
        candidates = []
        if p95 > p95_threshold:
            candidates.append({
                "type": "latency_p95",
                "value": round(p95, 2),
                "threshold": round(p95_threshold, 2),
                "message": (
                    f"p95 latency {p95:.0f} ms exceeded {p95_threshold:.0f} ms "
                    f"over {int(window)}s ({len(recent)} requests)"
                ),
            })
        if error_rate > error_threshold:
            candidates.append({
                "type": "error_rate",
                "value": round(error_rate, 4),
                "threshold": round(error_threshold, 4),
                "message": (
                    f"5xx error rate {error_rate * 100:.1f}% exceeded "
                    f"{error_threshold * 100:.1f}% over {int(window)}s "
                    f"({errors}/{len(recent)} requests)"
                ),
            })
        wall_clock = time.time()
        for candidate in candidates:
            last = self._last_alert.get(candidate["type"], -1e18)
            if moment - last < cooldown:
                continue
            self._last_alert[candidate["type"]] = moment
            alert = {
                **candidate,
                "severity": "error",
                "windowSeconds": int(window),
                "requestCount": len(recent),
                "timestamp": _iso(wall_clock),
            }
            self._alerts.append(alert)
            fired.append(alert)
        return fired

    # -- reporting -------------------------------------------------------
    def snapshot(self, config=None, now: float | None = None) -> dict:
        moment = time.monotonic() if now is None else float(now)
        window = _number(config, "METRICS_WINDOW_SECONDS", DEFAULT_WINDOW_SECONDS, 1.0)
        p95_threshold = _number(config, "METRICS_P95_THRESHOLD_MS", DEFAULT_P95_THRESHOLD_MS, 1.0)
        error_threshold = _number(
            config, "METRICS_ERROR_RATE_THRESHOLD", DEFAULT_ERROR_RATE_THRESHOLD, 0.0
        )
        min_samples = int(_number(config, "METRICS_MIN_SAMPLES", DEFAULT_MIN_SAMPLES, 1.0))
        with self._lock:
            recent = [sample for sample in self._samples if sample[0] >= moment - window]
            alerts = list(self._alerts)[-20:]
            lifetime_requests = self._lifetime_requests
            lifetime_errors = self._lifetime_errors
            started_at = self._started_at

        durations = sorted(sample[1] for sample in recent)
        count = len(recent)
        errors = sum(1 for sample in recent if sample[2] >= 500)
        client_errors = sum(1 for sample in recent if 400 <= sample[2] < 500)
        error_rate = (errors / count) if count else 0.0
        status_buckets = {"2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0}
        per_route: dict[str, list] = {}
        for _moment, elapsed, status, route in recent:
            bucket = f"{status // 100}xx" if 100 <= status < 600 else "other"
            if bucket in status_buckets:
                status_buckets[bucket] += 1
            entry = per_route.setdefault(route, [0, 0, []])
            entry[0] += 1
            if status >= 500:
                entry[1] += 1
            entry[2].append(elapsed)
        routes = []
        for route, (route_count, route_errors, route_durations) in sorted(
            per_route.items(), key=lambda item: item[1][0], reverse=True
        )[:15]:
            route_durations.sort()
            routes.append({
                "route": route,
                "count": route_count,
                "errors": route_errors,
                "errorRate": round(route_errors / route_count, 4) if route_count else 0.0,
                "p95Ms": round(percentile(route_durations, 0.95), 2),
            })
        p95 = percentile(durations, 0.95)
        active_alerts = []
        if count >= min_samples and p95 > p95_threshold:
            active_alerts.append("latency_p95")
        if count >= min_samples and error_rate > error_threshold:
            active_alerts.append("error_rate")
        return {
            "windowSeconds": int(window),
            "requestCount": count,
            "errorCount": errors,
            "clientErrorCount": client_errors,
            "errorRate": round(error_rate, 4),
            "latencyMs": {
                "p50": round(percentile(durations, 0.50), 2),
                "p95": round(p95, 2),
                "p99": round(percentile(durations, 0.99), 2),
                "max": round(durations[-1], 2) if durations else 0.0,
            },
            "statusClasses": status_buckets,
            "routes": routes,
            "thresholds": {
                "p95Ms": round(p95_threshold, 2),
                "errorRate": round(error_threshold, 4),
                "minSamples": min_samples,
                "windowSeconds": int(window),
            },
            "breached": active_alerts,
            "alerts": alerts,
            "lifetime": {
                "requests": lifetime_requests,
                "errors": lifetime_errors,
                "uptimeSeconds": max(0, int(time.time() - started_at)),
            },
            "generatedAt": _iso(time.time()),
        }

    # -- webhook ---------------------------------------------------------
    def _queue_webhook(self, url: str, alert: dict) -> None:
        try:
            thread = threading.Thread(
                target=self._deliver_webhook,
                args=(url, alert),
                name="fileora-alert-webhook",
                daemon=True,
            )
            thread.start()
        except Exception:
            logger.warning("Could not start alert webhook thread", exc_info=False)

    @staticmethod
    def _deliver_webhook(url: str, alert: dict) -> None:
        """POST one alert JSON payload with a short timeout. Never logs the URL."""
        try:
            parsed = urllib.parse.urlparse(url)
            if parsed.scheme not in {"http", "https"} or not parsed.netloc:
                return
            body = json.dumps({
                "text": f"[File to PDF] {alert.get('message', 'Reliability alert')}",
                "alert": alert,
            }).encode("utf-8")
            request = urllib.request.Request(
                url,
                data=body,
                headers={"Content-Type": "application/json", "User-Agent": "File to PDF-Alerts/1.0"},
                method="POST",
            )
            with urllib.request.urlopen(request, timeout=5) as response:
                response.read(1024)
        except Exception:
            logger.warning("Reliability alert webhook delivery failed", exc_info=False)


def metrics_text(snapshot: dict) -> str:
    """Render a snapshot in Prometheus text exposition format."""
    labels = f'window="{int(snapshot.get("windowSeconds", DEFAULT_WINDOW_SECONDS))}s"'
    lines = [
        "# HELP fileora_http_requests_total Requests recorded in the rolling window.",
        "# TYPE fileora_http_requests_total gauge",
        f"fileora_http_requests_total{{{labels}}} {snapshot['requestCount']}",
        "# HELP fileora_http_errors_total HTTP 5xx responses in the rolling window.",
        "# TYPE fileora_http_errors_total gauge",
        f"fileora_http_errors_total{{{labels}}} {snapshot['errorCount']}",
        "# HELP fileora_http_error_rate Ratio of 5xx responses in the rolling window.",
        "# TYPE fileora_http_error_rate gauge",
        f"fileora_http_error_rate{{{labels}}} {snapshot['errorRate']}",
        "# HELP fileora_http_request_duration_ms Request latency quantiles (milliseconds).",
        "# TYPE fileora_http_request_duration_ms gauge",
    ]
    for quantile, key in (("0.5", "p50"), ("0.95", "p95"), ("0.99", "p99")):
        lines.append(
            f'fileora_http_request_duration_ms{{{labels},quantile="{quantile}"}} '
            f"{snapshot['latencyMs'][key]}"
        )
    for bucket, value in snapshot["statusClasses"].items():
        lines.append(
            f'fileora_http_status_class_requests_total{{{labels},class="{bucket}"}} {value}'
        )
    lines.extend([
        "# HELP fileora_http_lifetime_requests_total Requests handled since this worker started.",
        "# TYPE fileora_http_lifetime_requests_total counter",
        f"fileora_http_lifetime_requests_total {snapshot['lifetime']['requests']}",
        f"fileora_http_lifetime_errors_total {snapshot['lifetime']['errors']}",
        "# HELP fileora_http_active_alerts Number of currently breached alert thresholds.",
        "# TYPE fileora_http_active_alerts gauge",
        f"fileora_http_active_alerts {len(snapshot['breached'])}",
        "# HELP fileora_http_uptime_seconds Worker uptime in seconds.",
        "# TYPE fileora_http_uptime_seconds gauge",
        f"fileora_http_uptime_seconds {snapshot['lifetime']['uptimeSeconds']}",
        "",
    ])
    return "\n".join(lines)


request_metrics = RequestMetrics()


def record_request(
    *,
    method: str,
    route: str,
    status: int,
    duration_ms: float,
    config=None,
    now: float | None = None,
) -> list[dict]:
    return request_metrics.record(
        method=method,
        route=route,
        status=status,
        duration_ms=duration_ms,
        config=config,
        now=now,
    )


def snapshot(config=None, now: float | None = None) -> dict:
    return request_metrics.snapshot(config=config, now=now)


def prometheus_metrics_text(config=None, now: float | None = None) -> str:
    return metrics_text(snapshot(config=config, now=now))


def reset_metrics() -> None:
    """Test/support helper: clear all recorded samples and alerts."""
    request_metrics.reset()
