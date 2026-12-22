from __future__ import annotations

import os
from datetime import timedelta


class Config:
    SECRET_KEY = os.environ.get("FILEORA_SECRET_KEY", "fileora-dev-secret-change-me")
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_SECURE = os.environ.get("FILEORA_SECURE_COOKIES", "0") == "1"
    PERMANENT_SESSION_LIFETIME = timedelta(days=14)
    MAX_CONTENT_LENGTH = 60 * 1024 * 1024
    UPLOAD_EXTENSIONS_MAX = 10
    MAX_FILE_BYTES = 50 * 1024 * 1024
    TEMPLATES_AUTO_RELOAD = True
    JSON_SORT_KEYS = False
