"""FastAPI internal worker for Fileora document engines.

Run locally:

    python -m uvicorn worker.main:app --port 8787

The service is internal-only: every job endpoint requires the shared
X-Internal-Token header (FILEORA_WORKER_TOKEN). It never faces the public
internet directly - the BullMQ/Node bridge or Flask backend calls it.
"""

from __future__ import annotations

import asyncio
import json

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse

from . import settings
from .engines import EngineUnavailable, HANDLERS, capabilities, tool_catalog
from .jobs import JobStore, QueueFull
from .sandbox import validate_bytes

app = FastAPI(title="Fileora Document Worker", version="1.0.0")
store = JobStore()


def require_token(x_internal_token: str = Header(default="")) -> bool:
    if not settings.INTERNAL_TOKEN:
        raise HTTPException(status_code=503, detail="FILEORA_WORKER_TOKEN is not configured.")
    if x_internal_token != settings.INTERNAL_TOKEN:
        raise HTTPException(status_code=401, detail="Invalid internal token.")
    return True


@app.get("/")
def root() -> dict:
    return {"service": "fileora-worker", "docs": "/internal/health", "engines": capabilities()}


@app.get("/internal/health")
def health() -> dict:
    return {"ok": True, "service": "fileora-worker", "engines": capabilities(), "tools": tool_catalog()}


@app.get("/internal/capabilities")
def caps(_: bool = Depends(require_token)) -> dict:
    return {"engines": capabilities(), "tools": tool_catalog(), "redis": bool(settings.REDIS_URL)}


@app.post("/internal/jobs", status_code=202)
async def create_job(
    tool: str = Form(...),
    options: str = Form("{}"),
    files: list[UploadFile] = File(...),
    _: bool = Depends(require_token),
) -> dict:
    if tool not in HANDLERS:
        raise HTTPException(status_code=404, detail=f"Unknown worker tool: {tool}")
    payloads: list[tuple[str, bytes]] = []
    total = 0
    for upload in files:
        data = await upload.read()
        total += len(data)
        if total > settings.MAX_UPLOAD_MB * 1024 * 1024:
            raise HTTPException(status_code=413, detail=f"Upload exceeds the {settings.MAX_UPLOAD_MB} MB worker limit.")
        name = upload.filename or "file"
        problem = validate_bytes(name, data)
        if problem:
            raise HTTPException(status_code=400, detail=problem)
        payloads.append((name, data))
    if not payloads:
        raise HTTPException(status_code=400, detail="Attach at least one file.")
    try:
        parsed = json.loads(options or "{}")
    except ValueError:
        parsed = {}
    if not isinstance(parsed, dict):
        parsed = {}
    try:
        job = store.submit(tool, parsed, payloads)
    except QueueFull as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    return {"id": job.id, "status": job.status, "tool": job.tool}


@app.get("/internal/jobs/{job_id}")
def job_status(job_id: str, _: bool = Depends(require_token)) -> dict:
    job = store.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    return store.public(job)


@app.get("/internal/jobs/{job_id}/events")
async def job_events(job_id: str, _: bool = Depends(require_token)) -> StreamingResponse:
    job = store.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")

    async def stream():
        index = 0
        while True:
            entries = job.events[index:]
            for entry in entries:
                index += 1
                yield f"data: {json.dumps(entry)}\n\n"
            if job.status in {"completed", "failed"} and index >= len(job.events):
                yield f"event: done\ndata: {json.dumps({'status': job.status})}\n\n"
                return
            await asyncio.sleep(0.25)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@app.get("/internal/jobs/{job_id}/result")
def job_result(job_id: str, _: bool = Depends(require_token)):
    job = store.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job.status != "completed" or not job.result_path or not job.result_path.is_file():
        raise HTTPException(status_code=409, detail="The result is not ready.")
    return FileResponse(str(job.result_path), filename=job.result_name, media_type="application/octet-stream")


@app.post("/internal/jobs/{job_id}/ack")
def job_ack(job_id: str, _: bool = Depends(require_token)) -> dict:
    if not store.acknowledge(job_id):
        raise HTTPException(status_code=404, detail="Job not found.")
    return {"ok": True}
