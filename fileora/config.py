from __future__ import annotations

import os
from datetime import timedelta


class Config:
    FILEORA_ENV = os.environ.get("FILEORA_ENV", "development").strip().lower()
    SECRET_KEY = os.environ.get("FILEORA_SECRET_KEY", "fileora-dev-secret-change-me")
    DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
    DB_POOL_MIN = max(1, int(os.environ.get("FILEORA_DB_POOL_MIN", "1")))
    DB_POOL_MAX = max(1, int(os.environ.get("FILEORA_DB_POOL_MAX", "5")))
    DB_SSLMODE = os.environ.get("FILEORA_DB_SSLMODE", "").strip()
    FILEORA_ADMIN_EMAIL = os.environ.get("FILEORA_ADMIN_EMAIL", "").strip().lower()
    FILEORA_ADMIN_PASSWORD = os.environ.get("FILEORA_ADMIN_PASSWORD", "")
    FILEORA_UPLOAD_ROOT = os.environ.get("FILEORA_UPLOAD_ROOT", "").strip()
    PROXY_COUNT = int(os.environ.get("FILEORA_PROXY_COUNT", "0"))

    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_SECURE = False
    PERMANENT_SESSION_LIFETIME = timedelta(days=14)
    MAX_CONTENT_LENGTH = 60 * 1024 * 1024
    UPLOAD_EXTENSIONS_MAX = 10
    MAX_FILE_BYTES = 50 * 1024 * 1024
    TEMPLATES_AUTO_RELOAD = True
    JSON_SORT_KEYS = False


class DevelopmentConfig(Config):
    DEBUG = True
    TESTING = False


class ProductionConfig(Config):
    DEBUG = False
    TESTING = False
    TEMPLATES_AUTO_RELOAD = False
    SESSION_COOKIE_SECURE = True
    PERMANENT_SESSION_LIFETIME = timedelta(hours=12)
    PREFERRED_URL_SCHEME = "https"
    PROXY_COUNT = int(os.environ.get("FILEORA_PROXY_COUNT", "1"))
    DB_SSLMODE = os.environ.get("FILEORA_DB_SSLMODE", "require")
