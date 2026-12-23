# Fileora Document Worker

An isolated FastAPI service for heavy PDF work. The Flask app and the Studio
never execute LibreOffice, OCR or table extraction themselves - they call this
worker (directly or through the BullMQ bridge) so a malformed document cannot
take the web server down.

## Run locally (no Docker needed)

```powershell
python -m pip install -r worker/requirements.txt
$env:FILEORA_WORKER_TOKEN = "local-secret"
python -m uvicorn worker.main:app --port 8787
```

Health and capabilities: <http://127.0.0.1:8787/internal/health>

## Internal API

Every endpoint below requires `X-Internal-Token: $FILEORA_WORKER_TOKEN`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/internal/capabilities` | Which engines are installed |
| `POST` | `/internal/jobs` | Multipart `tool`, `options` (JSON), `files` → `202 {id}` |
| `GET` | `/internal/jobs/{id}` | Status, progress, meta, error |
| `GET` | `/internal/jobs/{id}/events` | SSE progress stream |
| `GET` | `/internal/jobs/{id}/result` | Result file |
| `POST` | `/internal/jobs/{id}/ack` | Delete the sandbox after download |

Tools: `print-studio`, `redact-audit`, `bank-to-excel`, `study-ai`, `edit-pdf`,
`mail-merge`, `scan-enhance`, `office-convert`, `esign-studio`, `translate-pdf`.

Handlers use whatever is installed. Missing engines produce a clean job error
(`The libreoffice engine is not installed in this worker image.`) instead of a
crash.

## Security model

- Unique sandbox directory per job, guaranteed cleanup on failure and after the
  result is acknowledged (TTL sweep for abandoned jobs).
- Magic-byte validation (never trusts extensions) and a hard upload size cap.
- CLI engines run with `subprocess.run(..., cwd=sandbox, timeout=...)`.
- Internal-only: the shared token is required; do not expose port 8787 publicly.
- Redis is optional: progress is published to `fileora:progress:<id>` when
  `REDIS_URL` is set; SSE works without it.

## BullMQ bridge

`worker/bridge/` contains a reference Node consumer:

```powershell
cd worker/bridge
npm install
$env:REDIS_URL = "redis://127.0.0.1:6379"
$env:FILEORA_WORKER_TOKEN = "local-secret"
npm start
```

Producers enqueue `{ tool, options, files: [{ name, base64 }] }` on the
`pdf-jobs` queue.

## Docker

```powershell
docker build -f worker/Dockerfile -t fileora-worker .
docker run --rm -p 8787:8787 -e FILEORA_WORKER_TOKEN=local-secret fileora-worker
```

`docker-compose.yml` adds Redis. The Docker image installs the optional heavy
engines (`requirements-engines.txt`); the core requirements run anywhere.

## Tests

```powershell
python worker/smoke_test.py
```
