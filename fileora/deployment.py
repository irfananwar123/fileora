"""Health-gated Render deployments with automatic rollback.

``scripts/deploy.py`` triggers a Render deploy, waits for it to become live,
verifies the public ``/health`` contract, and rolls back through the Render API
when a live deploy fails its health check.

The Render API key is sent only in the Authorization header. It is never
printed, included in summaries, or left unredacted in API error messages.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable

RENDER_API_BASE = "https://api.render.com/v1"
DEFAULT_REQUEST_TIMEOUT = 10.0
DEFAULT_DEPLOY_TIMEOUT = 1200.0
DEFAULT_DEPLOY_POLL_INTERVAL = 5.0
DEFAULT_HEALTH_TIMEOUT = 90.0
DEFAULT_HEALTH_INTERVAL = 5.0
DEFAULT_ROLLBACK_TIMEOUT = 600.0

TERMINAL_DEPLOY_STATUSES = frozenset(
    {
        "live",
        "deactivated",
        "build_failed",
        "update_failed",
        "canceled",
        "pre_deploy_failed",
    }
)
FATAL_API_STATUSES = frozenset({400, 401, 403, 404, 406, 410})


class DeploymentError(RuntimeError):
    """Deployment operation failed; the message never contains secrets."""


class RenderApiError(DeploymentError):
    """Render API request failed."""

    def __init__(self, message: str, status: int | None = None) -> None:
        super().__init__(message)
        self.status = status


class DeployWaitTimeout(DeploymentError):
    """A Render deploy did not reach a terminal status before the deadline."""

    def __init__(self, deploy: dict[str, Any], timeout: float) -> None:
        status = deploy.get("status") or "unknown"
        super().__init__(f"deploy {deploy.get('id', '?')} stayed {status} for {timeout:g}s")
        self.deploy = deploy


def _redact(text: str, secret: str) -> str:
    if secret:
        text = text.replace(secret, "***")
    return text


def _deploy_from_payload(payload: Any) -> dict[str, Any]:
    if isinstance(payload, dict):
        nested = payload.get("deploy")
        if isinstance(nested, dict):
            return nested
        return payload
    return {}


def _api_error_message(body: str) -> str:
    try:
        payload = json.loads(body)
    except (TypeError, ValueError):
        return ""
    if isinstance(payload, dict):
        message = payload.get("message") or payload.get("error")
        if isinstance(message, str):
            return " ".join(message.split())[:300]
    return ""


class RenderApiClient:
    """Small dependency-free Render API client for deploy and rollback calls."""

    def __init__(
        self,
        api_key: str,
        service_id: str,
        *,
        base_url: str = RENDER_API_BASE,
        timeout: float = DEFAULT_REQUEST_TIMEOUT,
    ) -> None:
        if not api_key or not api_key.strip():
            raise DeploymentError("RENDER_API_KEY is required.")
        if not service_id or not service_id.strip():
            raise DeploymentError("RENDER_SERVICE_ID is required.")
        self._api_key = api_key.strip()
        self.service_id = service_id.strip()
        self.base_url = base_url.rstrip("/")
        self.timeout = max(0.1, float(timeout))

    @property
    def _service_path(self) -> str:
        return f"/services/{urllib.parse.quote(self.service_id, safe='')}"

    def _request(
        self,
        method: str,
        path: str,
        payload: dict[str, Any] | None = None,
    ) -> Any:
        body = None
        headers = {
            "Accept": "application/json",
            "Authorization": f"Bearer {self._api_key}",
        }
        if payload is not None:
            body = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(
            f"{self.base_url}{path}",
            data=body,
            headers=headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as exc:
            detail = ""
            try:
                detail = _api_error_message(exc.read().decode("utf-8", errors="replace"))
            except Exception:
                detail = ""
            suffix = f": {detail}" if detail else ""
            message = f"Render API {method} {path} failed with HTTP {exc.code}{suffix}"
            raise RenderApiError(_redact(message, self._api_key), status=exc.code) from None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            reason = getattr(exc, "reason", exc)
            message = f"Render API {method} {path} failed: {type(exc).__name__}"
            if reason and str(reason):
                message += f" ({_redact(str(reason), self._api_key)[:160]})"
            raise RenderApiError(message) from None
        if not raw.strip():
            return {}
        try:
            return json.loads(raw)
        except ValueError:
            raise RenderApiError(f"Render API {method} {path} returned invalid JSON") from None

    def list_deploys(self, *, status: str | None = None, limit: int = 20) -> list[dict[str, Any]]:
        query = f"?limit={max(1, min(int(limit), 100))}"
        if status:
            query += f"&status={urllib.parse.quote(status, safe='')}"
        payload = self._request("GET", f"{self._service_path}/deploys{query}")
        if not isinstance(payload, list):
            raise RenderApiError("Render API returned an unexpected deploy list.")
        deploys = [_deploy_from_payload(item) for item in payload]
        return [item for item in deploys if item.get("id")]

    def latest_live_deploy(self) -> dict[str, Any] | None:
        live = [
            deploy
            for deploy in self.list_deploys(status="live", limit=20)
            if deploy.get("status") == "live"
        ]
        if not live:
            return None
        # Prefer the newest timestamps instead of relying on response order.
        return max(
            live,
            key=lambda deploy: (
                str(deploy.get("createdAt") or ""),
                str(deploy.get("updatedAt") or ""),
            ),
        )

    def trigger_deploy(
        self,
        *,
        commit_id: str | None = None,
        clear_cache: bool = False,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {}
        if commit_id:
            payload["commitId"] = commit_id
        if clear_cache:
            payload["clearCache"] = "clear"
        result = self._request("POST", f"{self._service_path}/deploys", payload)
        deploy = _deploy_from_payload(result)
        if not deploy.get("id"):
            raise RenderApiError(
                "Render accepted the deploy request without returning a deploy id. "
                "Wait for any in-progress deploy to finish and retry."
            )
        return deploy

    def get_deploy(self, deploy_id: str) -> dict[str, Any]:
        result = self._request(
            "GET",
            f"{self._service_path}/deploys/{urllib.parse.quote(str(deploy_id), safe='')}",
        )
        deploy = _deploy_from_payload(result)
        if not deploy.get("id"):
            deploy = {**deploy, "id": deploy_id}
        return deploy

    def rollback_to(self, deploy_id: str) -> dict[str, Any]:
        result = self._request(
            "POST",
            f"{self._service_path}/rollback",
            {"deployId": deploy_id},
        )
        deploy = _deploy_from_payload(result)
        if not deploy.get("id"):
            raise RenderApiError("Render accepted the rollback without returning a deploy id.")
        return deploy


def validate_health_url(url: str) -> str:
    """Return a normalized health URL, rejecting unsafe or ambiguous values."""
    value = (url or "").strip()
    parsed = urllib.parse.urlsplit(value)
    if parsed.scheme != "https" or not parsed.netloc:
        raise DeploymentError("Health URL must be an https:// URL with a host.")
    if parsed.username or parsed.password:
        raise DeploymentError("Health URL must not contain credentials.")
    return value


def check_health(
    url: str,
    *,
    timeout: float = DEFAULT_REQUEST_TIMEOUT,
) -> dict[str, Any]:
    """Perform one strict probe of File to PDF's ``/health`` JSON contract."""
    result: dict[str, Any] = {"ok": False, "status": None, "detail": ""}
    try:
        request = urllib.request.Request(
            url,
            headers={
                "Accept": "application/json",
                "Cache-Control": "no-cache",
                "Pragma": "no-cache",
            },
            method="GET",
        )
        with urllib.request.urlopen(request, timeout=max(0.1, float(timeout))) as response:
            status = getattr(response, "status", None) or response.getcode()
            raw = response.read(65536).decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        result["status"] = exc.code
        result["detail"] = f"HTTP {exc.code}"
        return result
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        result["detail"] = type(exc).__name__
        return result
    result["status"] = status
    if status != 200:
        result["detail"] = f"HTTP {status}"
        return result
    try:
        payload = json.loads(raw)
    except ValueError:
        result["detail"] = "invalid JSON"
        return result
    if not isinstance(payload, dict):
        result["detail"] = "unexpected health payload"
        return result
    if (
        payload.get("ok") is not True
        or payload.get("service") != "fileora"
        or payload.get("database") != "ok"
    ):
        result["detail"] = "health payload did not report ok/database=ok"
        return result
    result["ok"] = True
    result["detail"] = "ok"
    return result


def wait_for_health(
    url: str,
    *,
    timeout: float = DEFAULT_HEALTH_TIMEOUT,
    interval: float = DEFAULT_HEALTH_INTERVAL,
    request_timeout: float = DEFAULT_REQUEST_TIMEOUT,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
    probe: Callable[..., dict[str, Any]] = check_health,
) -> dict[str, Any]:
    """Poll ``/health`` until it passes or the timeout expires."""
    deadline = clock() + max(0.0, float(timeout))
    delay = max(0.05, float(interval))
    attempts = 0
    last: dict[str, Any] = {"ok": False, "status": None, "detail": "not checked"}
    while True:
        attempts += 1
        last = probe(url, timeout=request_timeout)
        if last.get("ok"):
            return {**last, "attempts": attempts}
        remaining = deadline - clock()
        if remaining <= 0:
            return {**last, "attempts": attempts}
        sleep(min(delay, remaining))


def wait_for_deploy(
    client: RenderApiClient,
    deploy_id: str,
    *,
    timeout: float = DEFAULT_DEPLOY_TIMEOUT,
    interval: float = DEFAULT_DEPLOY_POLL_INTERVAL,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
) -> dict[str, Any]:
    """Wait for a Render deploy to become ``live`` or fail terminally."""
    deadline = clock() + max(0.0, float(timeout))
    delay = max(0.05, float(interval))
    last: dict[str, Any] = {"id": deploy_id, "status": "unknown"}
    while True:
        try:
            deploy = client.get_deploy(deploy_id)
        except RenderApiError as exc:
            if exc.status in FATAL_API_STATUSES:
                raise
        else:
            last = deploy
            status = str(deploy.get("status") or "")
            if status in TERMINAL_DEPLOY_STATUSES:
                return deploy
        remaining = deadline - clock()
        if remaining <= 0:
            raise DeployWaitTimeout(last, max(0.0, float(timeout)))
        sleep(min(delay, remaining))


def deploy_with_health_rollback(
    client: RenderApiClient,
    health_url: str,
    *,
    commit_id: str | None = None,
    clear_cache: bool = False,
    deploy_timeout: float = DEFAULT_DEPLOY_TIMEOUT,
    deploy_poll_interval: float = DEFAULT_DEPLOY_POLL_INTERVAL,
    health_timeout: float = DEFAULT_HEALTH_TIMEOUT,
    health_interval: float = DEFAULT_HEALTH_INTERVAL,
    rollback_timeout: float = DEFAULT_ROLLBACK_TIMEOUT,
    rollback_health_timeout: float = DEFAULT_HEALTH_TIMEOUT,
    request_timeout: float = DEFAULT_REQUEST_TIMEOUT,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
    health_probe: Callable[..., dict[str, Any]] = check_health,
) -> dict[str, Any]:
    """Trigger, verify and (if needed) roll back a Render deployment.

    ``ok`` is True only when the new deploy went live and passed ``/health``.
    A successful automatic rollback restores ``serviceHealthy`` but still
    returns ``ok=False`` so the caller exits non-zero and the release is
    treated as failed.
    """
    health_url = validate_health_url(health_url)
    summary: dict[str, Any] = {
        "ok": False,
        "serviceId": client.service_id,
        "previousDeployId": None,
        "deployId": None,
        "deployStatus": None,
        "deployTimedOut": False,
        "health": None,
        "rolledBack": False,
        "rollbackTargetDeployId": None,
        "rollbackDeployId": None,
        "rollbackStatus": None,
        "rollbackTimedOut": False,
        "finalHealth": None,
        "serviceHealthy": None,
        "error": None,
    }

    try:
        previous = client.latest_live_deploy()
    except RenderApiError as exc:
        summary["error"] = f"Could not read the current live deploy: {exc}"
        return summary
    previous_id = previous.get("id") if previous else None
    summary["previousDeployId"] = previous_id

    try:
        deploy = client.trigger_deploy(commit_id=commit_id, clear_cache=clear_cache)
    except RenderApiError as exc:
        summary["error"] = f"Could not trigger deploy: {exc}"
        return summary
    deploy_id = deploy.get("id")
    summary["deployId"] = deploy_id
    summary["deployStatus"] = deploy.get("status")

    try:
        settled = wait_for_deploy(
            client,
            deploy_id,
            timeout=deploy_timeout,
            interval=deploy_poll_interval,
            clock=clock,
            sleep=sleep,
        )
    except DeployWaitTimeout as exc:
        summary["deployStatus"] = exc.deploy.get("status")
        summary["deployTimedOut"] = True
        summary["error"] = (
            f"Deploy {deploy_id} did not finish within {deploy_timeout:g}s; "
            "check Render before assuming it is live."
        )
        return summary
    except RenderApiError as exc:
        summary["error"] = f"Could not verify deploy status: {exc}"
        return summary

    status = settled.get("status")
    summary["deployStatus"] = status
    if status != "live":
        summary["error"] = (
            f"Deploy {deploy_id} ended with status {status}; "
            "Render kept the previous live deploy."
        )
        return summary

    health = wait_for_health(
        health_url,
        timeout=health_timeout,
        interval=health_interval,
        request_timeout=request_timeout,
        clock=clock,
        sleep=sleep,
        probe=health_probe,
    )
    summary["health"] = health
    if health.get("ok"):
        summary["ok"] = True
        summary["serviceHealthy"] = True
        return summary

    summary["error"] = (
        f"Deploy {deploy_id} went live but /health failed ({health.get('detail') or 'unhealthy'})."
    )
    if not previous_id or previous_id == deploy_id:
        summary["error"] += " No previous live deploy is available to roll back to."
        return summary

    summary["rollbackTargetDeployId"] = previous_id
    try:
        rollback = client.rollback_to(previous_id)
    except RenderApiError as exc:
        summary["error"] += f" Rollback request failed: {exc}"
        return summary
    rollback_id = rollback.get("id")
    summary["rolledBack"] = True
    summary["rollbackDeployId"] = rollback_id
    summary["rollbackStatus"] = rollback.get("status")

    try:
        rollback_settled = wait_for_deploy(
            client,
            rollback_id,
            timeout=rollback_timeout,
            interval=deploy_poll_interval,
            clock=clock,
            sleep=sleep,
        )
    except DeployWaitTimeout as exc:
        summary["rollbackStatus"] = exc.deploy.get("status")
        summary["rollbackTimedOut"] = True
        summary["error"] += (
            f" Rollback deploy {rollback_id} did not finish within {rollback_timeout:g}s."
        )
        return summary
    except RenderApiError as exc:
        summary["error"] += f" Could not verify rollback status: {exc}"
        return summary

    summary["rollbackStatus"] = rollback_settled.get("status")
    if summary["rollbackStatus"] != "live":
        summary["error"] += (
            f" Rollback deploy {rollback_id} ended with status {summary['rollbackStatus']}."
        )
        return summary

    final_health = wait_for_health(
        health_url,
        timeout=rollback_health_timeout,
        interval=health_interval,
        request_timeout=request_timeout,
        clock=clock,
        sleep=sleep,
        probe=health_probe,
    )
    summary["finalHealth"] = final_health
    summary["serviceHealthy"] = bool(final_health.get("ok"))
    if final_health.get("ok"):
        summary["error"] += (
            f" Rolled back to {previous_id}; /health is healthy on the rollback deploy."
        )
    else:
        summary["error"] += (
            f" Rollback deploy {rollback_id} is live but /health still fails "
            f"({final_health.get('detail') or 'unhealthy'})."
        )
    return summary
