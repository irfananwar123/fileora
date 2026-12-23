"""Configuration for the isolated Fileora document worker."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path


def _int(name: str, default: int) -> int:
    try:
        return max(1, int(os.environ.get(name, default)))
    except (TypeError, ValueError):
        return default


WORK_ROOT = Path(os.environ.get("FILEORA_WORKER_ROOT") or (Path(tempfile.gettempdir()) / "fileora-worker"))
INTERNAL_TOKEN = os.environ.get("FILEORA_WORKER_TOKEN", "").strip()
REDIS_URL = os.environ.get("REDIS_URL", "").strip()
MAX_UPLOAD_MB = _int("FILEORA_WORKER_MAX_MB", 120)
JOB_TIMEOUT_SECONDS = _int("FILEORA_WORKER_TIMEOUT", 60)
MAX_PENDING = _int("FILEORA_WORKER_PENDING", 8)
CONCURRENCY = _int("FILEORA_WORKER_CONCURRENCY", 2)
RESULT_TTL_SECONDS = _int("FILEORA_WORKER_RESULT_TTL", 1800)
MAX_PAGES = _int("FILEORA_WORKER_MAX_PAGES", 500)
