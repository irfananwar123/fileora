"""Health-gated Render deploy with automatic rollback on failed health checks.

Usage (PowerShell):
    $env:RENDER_API_KEY = "..."             # environment only, never an argument
    $env:RENDER_SERVICE_ID = "srv-..."
    $env:FILEORA_HEALTH_URL = "https://<service>.onrender.com/health"
    python scripts/deploy.py [--commit <sha>] [--clear-cache]

Exit codes: 0 new deploy live and healthy; 1 deploy failed, rolled back or still
unhealthy; 2 configuration error. Output is JSON and never includes the API key.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora.deployment import (  # noqa: E402
    DEFAULT_DEPLOY_POLL_INTERVAL,
    DEFAULT_DEPLOY_TIMEOUT,
    DEFAULT_HEALTH_INTERVAL,
    DEFAULT_HEALTH_TIMEOUT,
    DEFAULT_REQUEST_TIMEOUT,
    DEFAULT_ROLLBACK_TIMEOUT,
    DeploymentError,
    RenderApiClient,
    deploy_with_health_rollback,
)

SERVICE_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{3,128}$")
COMMIT_PATTERN = re.compile(r"^[0-9a-fA-F]{7,40}$")


def _positive_number(value: str) -> float:
    try:
        number = float(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("must be a number") from exc
    if number <= 0:
        raise argparse.ArgumentTypeError("must be greater than 0")
    return number


def _resolve_health_url(explicit: str) -> str:
    value = (explicit or os.environ.get("FILEORA_HEALTH_URL") or "").strip()
    if value:
        return value
    public_url = (os.environ.get("FILEORA_PUBLIC_URL") or "").strip()
    if public_url:
        return public_url.rstrip("/") + "/health"
    return ""


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Deploy Fileora to Render and roll back automatically if /health fails."
    )
    parser.add_argument(
        "--service-id",
        default=os.environ.get("RENDER_SERVICE_ID", ""),
        help="Render service ID (default: RENDER_SERVICE_ID env).",
    )
    parser.add_argument(
        "--health-url",
        default="",
        help="HTTPS /health URL (default: FILEORA_HEALTH_URL or FILEORA_PUBLIC_URL + /health).",
    )
    parser.add_argument(
        "--commit",
        default="",
        help="Optional 7-40 character commit SHA to deploy instead of the branch head.",
    )
    parser.add_argument(
        "--clear-cache",
        action="store_true",
        help="Ask Render to clear the build cache before deploying.",
    )
    parser.add_argument("--deploy-timeout", type=_positive_number, default=DEFAULT_DEPLOY_TIMEOUT)
    parser.add_argument("--deploy-poll-interval", type=_positive_number, default=DEFAULT_DEPLOY_POLL_INTERVAL)
    parser.add_argument("--health-timeout", type=_positive_number, default=DEFAULT_HEALTH_TIMEOUT)
    parser.add_argument("--health-interval", type=_positive_number, default=DEFAULT_HEALTH_INTERVAL)
    parser.add_argument("--rollback-timeout", type=_positive_number, default=DEFAULT_ROLLBACK_TIMEOUT)
    parser.add_argument(
        "--rollback-health-timeout",
        type=_positive_number,
        default=DEFAULT_HEALTH_TIMEOUT,
    )
    parser.add_argument("--request-timeout", type=_positive_number, default=DEFAULT_REQUEST_TIMEOUT)
    args = parser.parse_args(argv)

    api_key = (os.environ.get("RENDER_API_KEY") or "").strip()
    service_id = (args.service_id or "").strip()
    health_url = _resolve_health_url(args.health_url)
    commit = (args.commit or "").strip()

    if not api_key:
        print("RENDER_API_KEY environment variable is required.", file=sys.stderr)
        return 2
    if not SERVICE_ID_PATTERN.fullmatch(service_id):
        print("RENDER_SERVICE_ID (or --service-id) is missing or invalid.", file=sys.stderr)
        return 2
    if not health_url:
        print(
            "Set FILEORA_HEALTH_URL or FILEORA_PUBLIC_URL, or pass --health-url.",
            file=sys.stderr,
        )
        return 2
    parsed = urlparse(health_url)
    if parsed.scheme != "https" or not parsed.netloc or parsed.username or parsed.password:
        print("Health URL must be an https:// URL without credentials.", file=sys.stderr)
        return 2
    if commit and not COMMIT_PATTERN.fullmatch(commit):
        print("--commit must be a 7-40 character hex commit SHA.", file=sys.stderr)
        return 2

    try:
        client = RenderApiClient(api_key, service_id, timeout=args.request_timeout)
        summary = deploy_with_health_rollback(
            client,
            health_url,
            commit_id=commit or None,
            clear_cache=args.clear_cache,
            deploy_timeout=args.deploy_timeout,
            deploy_poll_interval=args.deploy_poll_interval,
            health_timeout=args.health_timeout,
            health_interval=args.health_interval,
            rollback_timeout=args.rollback_timeout,
            rollback_health_timeout=args.rollback_health_timeout,
            request_timeout=args.request_timeout,
        )
    except DeploymentError as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, indent=2))
        return 1
    except Exception as exc:  # never print arbitrary exception text that may contain secrets
        print(
            json.dumps(
                {"ok": False, "error": f"Deployment failed unexpectedly: {type(exc).__name__}"},
                indent=2,
            )
        )
        return 1

    print(json.dumps(summary, indent=2))
    return 0 if summary.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
