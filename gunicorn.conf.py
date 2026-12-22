"""Gunicorn configuration for Render."""

import os

port = os.environ.get("PORT") or "5000"
bind = f"0.0.0.0:{port}"
worker_class = "gthread"
workers = int(os.environ.get("WEB_CONCURRENCY", "2"))
threads = int(os.environ.get("THREADS", "4"))
timeout = 120
graceful_timeout = 30
keepalive = 5
max_requests = 1000
max_requests_jitter = 100
accesslog = "-"
errorlog = "-"
# Each worker owns its own PostgreSQL pool and background conversion threads.
preload_app = False
