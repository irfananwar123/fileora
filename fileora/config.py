from __future__ import annotations

import os
from datetime import timedelta


def _flag(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in {"1", "true", "yes", "on"}


def _environment() -> str:
    """Explicit FILEORA_ENV wins; otherwise Render deployments are production."""
    explicit = os.environ.get("FILEORA_ENV", "").strip().lower()
    if explicit:
        return explicit
    if _flag("RENDER"):
        return "production"
    return "development"


class Config:
    FILEORA_ENV = _environment()
    SECRET_KEY = os.environ.get("FILEORA_SECRET_KEY", "fileora-dev-secret-change-me")
    DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
    DB_POOL_MIN = max(1, int(os.environ.get("FILEORA_DB_POOL_MIN", "1")))
    DB_POOL_MAX = max(1, int(os.environ.get("FILEORA_DB_POOL_MAX", "5")))
    DB_POOL_TIMEOUT = max(1, int(os.environ.get("FILEORA_DB_POOL_TIMEOUT", "3")))
    DB_MAX_IDLE = max(0, int(os.environ.get("FILEORA_DB_MAX_IDLE", "300")))
    DB_MAX_LIFETIME = max(0, int(os.environ.get("FILEORA_DB_MAX_LIFETIME", "1800")))
    DB_RECONNECT_TIMEOUT = max(1, int(os.environ.get("FILEORA_DB_RECONNECT_TIMEOUT", "30")))
    DB_STATEMENT_TIMEOUT_MS = max(1000, int(os.environ.get("FILEORA_DB_STATEMENT_TIMEOUT_MS", "60000")))
    DB_IDLE_TX_TIMEOUT_MS = max(1000, int(os.environ.get("FILEORA_DB_IDLE_TX_TIMEOUT_MS", "60000")))
    DB_FAIL_FAST_SECONDS = max(0, int(os.environ.get("FILEORA_DB_FAIL_FAST_SECONDS", "30")))
    DB_SSLMODE = os.environ.get("FILEORA_DB_SSLMODE", "").strip()
    FILEORA_ADMIN_EMAIL = os.environ.get("FILEORA_ADMIN_EMAIL", "").strip().lower()
    FILEORA_ADMIN_PASSWORD = os.environ.get("FILEORA_ADMIN_PASSWORD", "")
    FILEORA_ADMIN_SYNC = _flag("FILEORA_ADMIN_SYNC")
    FILEORA_UPLOAD_ROOT = os.environ.get("FILEORA_UPLOAD_ROOT", "").strip()
    PROXY_COUNT = int(os.environ.get("FILEORA_PROXY_COUNT", "0"))
    # Shared with the Cloudflare Worker so it can forward the original client
    # IP in a signed header. Empty keeps direct Render deployments working;
    # when configured, only valid HMAC-signed headers override REMOTE_ADDR.
    CLOUDFLARE_PROXY_SECRET = os.environ.get("CLOUDFLARE_PROXY_SECRET", "").strip()
    CLOUDFLARE_CLIENT_IP_MAX_AGE_SECONDS = max(
        1, int(os.environ.get("CLOUDFLARE_CLIENT_IP_MAX_AGE_SECONDS", "120"))
    )
    JOB_WORKERS = max(1, min(4, int(os.environ.get("FILEORA_JOB_WORKERS", "1"))))
    JOB_MAX_ATTEMPTS = max(1, int(os.environ.get("FILEORA_JOB_MAX_ATTEMPTS", "3")))
    JOB_TIMEOUT_SECONDS = max(30, int(os.environ.get("FILEORA_JOB_TIMEOUT", "480")))
    JOB_POLL_SECONDS = max(0.2, float(os.environ.get("FILEORA_JOB_POLL", "1")))
    MAX_PENDING_JOBS = max(1, int(os.environ.get("FILEORA_MAX_PENDING_JOBS", "25")))
    MAX_PENDING_JOBS_PER_USER = max(1, int(os.environ.get("FILEORA_MAX_PENDING_JOBS_PER_USER", "5")))
    STALE_JOB_MINUTES = max(5, int(os.environ.get("FILEORA_STALE_JOB_MINUTES", "15")))

    # Abuse protection: bounded in-process limiters plus a small delay after
    # failed credentials. Tune via environment variables if needed.
    AUTH_RATE_LIMIT = max(1, int(os.environ.get("FILEORA_AUTH_RATE_LIMIT", "10")))
    AUTH_RATE_WINDOW = max(1, int(os.environ.get("FILEORA_AUTH_RATE_WINDOW", "300")))
    REGISTER_RATE_LIMIT = max(1, int(os.environ.get("FILEORA_REGISTER_RATE_LIMIT", "5")))
    REGISTER_RATE_WINDOW = max(1, int(os.environ.get("FILEORA_REGISTER_RATE_WINDOW", "3600")))
    AUTH_FAILURE_DELAY_MS = max(0, min(3000, int(os.environ.get("FILEORA_AUTH_FAILURE_DELAY_MS", "200"))))
    API_RATE_LIMIT = max(1, int(os.environ.get("FILEORA_API_RATE_LIMIT", "300")))
    API_RATE_WINDOW = max(1, int(os.environ.get("FILEORA_API_RATE_WINDOW", "60")))
    PAGE_RATE_LIMIT = max(1, int(os.environ.get("FILEORA_PAGE_RATE_LIMIT", "600")))
    PAGE_RATE_WINDOW = max(1, int(os.environ.get("FILEORA_PAGE_RATE_WINDOW", "60")))
    STATIC_RATE_LIMIT = max(1, int(os.environ.get("FILEORA_STATIC_RATE_LIMIT", "3000")))
    STATIC_RATE_WINDOW = max(1, int(os.environ.get("FILEORA_STATIC_RATE_WINDOW", "60")))
    JOB_CREATE_RATE_LIMIT = max(1, int(os.environ.get("FILEORA_JOB_CREATE_RATE_LIMIT", "30")))
    JOB_CREATE_RATE_WINDOW = max(1, int(os.environ.get("FILEORA_JOB_CREATE_RATE_WINDOW", "60")))
    # Free-plan server jobs wait this long before processing when plan
    # enforcement is active; paid tiers have zero processing delay.
    FREE_SERVER_DELAY_MS = max(0, min(30000, int(os.environ.get("FILEORA_FREE_SERVER_DELAY_MS", "2500"))))
    # Streaming download chunk size for throttled tiers.
    DOWNLOAD_CHUNK_BYTES = max(4096, min(1024 * 1024, int(os.environ.get("FILEORA_DOWNLOAD_CHUNK_BYTES", "65536"))))
    FORCE_RATE_LIMITS = _flag("FILEORA_FORCE_RATE_LIMITS")

    # Mobile app authentication (Stage 1). Additive: the website keeps using
    # its Flask cookie session and CSRF token unchanged.
    MOBILE_ACCESS_TTL = max(1, int(os.environ.get("FILEORA_MOBILE_ACCESS_TTL", "900")))
    MOBILE_REFRESH_TTL = max(60, int(os.environ.get("FILEORA_MOBILE_REFRESH_TTL", "2592000")))
    MOBILE_AUTH_RATE_LIMIT = max(1, int(os.environ.get("FILEORA_MOBILE_AUTH_RATE_LIMIT", "10")))
    MOBILE_AUTH_RATE_WINDOW = max(1, int(os.environ.get("FILEORA_MOBILE_AUTH_RATE_WINDOW", "300")))
    # Public site origin used to build provider return URLs (for example
    # https://fileora.example). Required for HTTPS return URLs in production.
    PUBLIC_BASE_URL = os.environ.get("FILEORA_PUBLIC_URL", "").strip().rstrip("/")
    # Mobile API CORS uses exact origins only. Always allow the Android
    # WebView origin (https://localhost) plus any configured origins. The
    # public website origin (FILEORA_PUBLIC_URL) is included automatically so
    # a site calling the mobile API directly from its own domain is accepted.
    CORS_ALLOWED_ORIGINS = tuple(
        dict.fromkeys(
            [
                origin.strip().rstrip("/")
                for origin in os.environ.get(
                    "FILEORA_CORS_ALLOWED_ORIGINS", "https://localhost"
                ).split(",")
                if origin.strip()
            ]
            + (
                [PUBLIC_BASE_URL]
                if PUBLIC_BASE_URL.startswith(("https://", "http://"))
                else []
            )
        )
    )

    # Plan enforcement is always on in production; development and tests stay
    # unrestricted unless explicitly enabled for quota testing.
    PLAN_ENFORCEMENT = _flag("FILEORA_PLAN_ENFORCEMENT") or _environment() in {"production", "staging", "prod"}
    # Legacy setting kept for deployment compatibility. It never grants admin
    # rights: only the database `role='admin'` column does.
    ADMIN_EMAILS = os.environ.get("ADMIN_EMAILS", "").strip()
    ENABLE_PAYMENTS = _flag("ENABLE_PAYMENTS")
    CASHFREE_APP_ID = os.environ.get("CASHFREE_APP_ID", "").strip()
    CASHFREE_SECRET_KEY = os.environ.get("CASHFREE_SECRET_KEY", "").strip()
    CASHFREE_ENV = os.environ.get("CASHFREE_ENV", "sandbox").strip().lower()
    CASHFREE_WEBHOOK_SECRET = os.environ.get("CASHFREE_WEBHOOK_SECRET", "").strip()
    CASHFREE_API_VERSION = os.environ.get("CASHFREE_API_VERSION", "2026-01-01").strip()
    CASHFREE_DEFAULT_CUSTOMER_PHONE = os.environ.get("CASHFREE_DEFAULT_CUSTOMER_PHONE", "9999999999").strip()
    CASHFREE_WEBHOOK_MAX_AGE_SECONDS = max(
        0, int(os.environ.get("CASHFREE_WEBHOOK_MAX_AGE_SECONDS", "3600"))
    )
    # Restricted private test offer (server-side only). Comma/space-separated
    # Fileora user IDs allowed to purchase the fixed ₹10 Starter-30-day test.
    # Never trust client-supplied identity/amount/plan/duration.
    FILEORA_TEST_OFFER_USER_IDS = os.environ.get("FILEORA_TEST_OFFER_USER_IDS", "").strip()
    FILEORA_TEST_OFFER_ONE_TIME = os.environ.get("FILEORA_TEST_OFFER_ONE_TIME", "1").strip().lower() not in {"0", "false", "no", "off"}
    PRO_PRICE_INR = max(1, int(os.environ.get("PRO_PRICE_INR", "999")))
    STARTER_PRICE_INR = max(1, int(os.environ.get("STARTER_PRICE_INR", "249")))
    PLUS_PRICE_INR = max(1, int(os.environ.get("PLUS_PRICE_INR", "449")))
    PRO10_PRICE_INR = max(1, int(os.environ.get("PRO10_PRICE_INR", str(PRO_PRICE_INR))))
    STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "").strip()
    RAZORPAY_WEBHOOK_SECRET = os.environ.get("RAZORPAY_WEBHOOK_SECRET", "").strip()
    STRIPE_PAYMENT_LINK = os.environ.get("STRIPE_PAYMENT_LINK", "").strip()
    RAZORPAY_PAYMENT_LINK = os.environ.get("RAZORPAY_PAYMENT_LINK", "").strip()

    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_SECURE = False
    PERMANENT_SESSION_LIFETIME = timedelta(days=14)
    MAX_CONTENT_LENGTH = 60 * 1024 * 1024
    MAX_FORM_MEMORY_SIZE = 512 * 1024
    MAX_FORM_PARTS = 100
    UPLOAD_EXTENSIONS_MAX = 10
    MAX_FILE_BYTES = 50 * 1024 * 1024
    TEMPLATES_AUTO_RELOAD = True
    JSON_SORT_KEYS = False
    SEND_FILE_MAX_AGE_DEFAULT = max(0, int(os.environ.get("FILEORA_STATIC_CACHE_SECONDS", "3600")))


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
