"""In-process job store for the worker.

The HTTP layer stays responsive while a small thread pool executes jobs. Redis
is optional: when REDIS_URL is set, progress events are also published to
`fileora:progress:<id>` so a BullMQ/Node bridge can relay them. Without Redis
the SSE endpoint reads the same events from memory.
"""

from __future__ import annotations

import json
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

from . import settings
from .engines import EngineUnavailable, HANDLERS, JobContext
from .sandbox import Sandbox


@dataclass
class Job:
    id: str
    tool: str
    options: dict
    input_names: list[str]
    input_paths: list[Path]
    sandbox: Sandbox
    status: str = "queued"
    progress: int = 0
    message: str = "Queued"
    events: list[dict] = field(default_factory=list)
    result_name: str | None = None
    result_path: Path | None = None
    meta: dict = field(default_factory=dict)
    error: str | None = None
    created_at: float = field(default_factory=time.time)


class QueueFull(Exception):
    pass


class JobStore:
    def __init__(self) -> None:
        self.jobs: dict[str, Job] = {}
        self.lock = threading.Lock()
        self.executor = ThreadPoolExecutor(max_workers=settings.CONCURRENCY, thread_name_prefix="pdf-worker")

    def submit(self, tool: str, options: dict, uploads: list[tuple[str, bytes]]) -> Job:
        self.sweep()
        with self.lock:
            active = sum(1 for job in self.jobs.values() if job.status in {"queued", "running"})
        if active >= settings.MAX_PENDING:
            raise QueueFull("The worker queue is full. Try again in a moment.")
        sandbox = Sandbox(settings.WORK_ROOT)
        try:
            paths = [sandbox.write(name, data) for name, data in uploads]
        except Exception:
            sandbox.cleanup()
            raise
        job = Job(
            id=uuid.uuid4().hex,
            tool=tool,
            options=options,
            input_names=[name for name, _ in uploads],
            input_paths=paths,
            sandbox=sandbox,
        )
        with self.lock:
            self.jobs[job.id] = job
        self.executor.submit(self._run, job)
        return job

    def _run(self, job: Job) -> None:
        job.status = "running"
        job.message = "Parsing upload"
        job.events.append({"at": time.time(), "progress": 2, "message": "Parsing upload", "status": "running"})

        def report(percent: int, message: str) -> None:
            job.progress = max(job.progress, max(0, min(99, int(percent))))
            job.message = message
            job.events.append({"at": time.time(), "progress": job.progress, "message": message, "status": "running"})
            self.publish(job)

        try:
            handler = HANDLERS.get(job.tool)
            if handler is None:
                raise EngineUnavailable(job.tool, f"{job.tool} is not implemented in this worker yet.")
            context = JobContext(
                tool=job.tool,
                options=job.options,
                inputs=job.input_paths,
                sandbox=job.sandbox,
                report=report,
            )
            outcome = handler(context)
            result_path = job.sandbox.path / outcome["output"]
            if not result_path.is_file():
                raise RuntimeError("The engine finished without producing an output file.")
            job.result_name = outcome["output"]
            job.result_path = result_path
            job.meta = outcome.get("meta", {})
            job.progress = 100
            job.status = "completed"
            job.message = "Completed"
        except EngineUnavailable as error:
            job.status = "failed"
            job.error = error.message
            job.message = error.message
            job.meta = {"engine": error.engine, "available": False}
            job.sandbox.cleanup()
        except Exception as error:  # noqa: BLE001 - surfaced to the API as a job error
            job.status = "failed"
            job.error = str(error)[:500]
            job.message = "Job failed"
            job.sandbox.cleanup()
        finally:
            job.events.append(
                {"at": time.time(), "progress": job.progress, "message": job.message, "status": job.status}
            )
            self.publish(job)

    def publish(self, job: Job) -> None:
        if not settings.REDIS_URL:
            return
        try:
            import redis

            client = redis.Redis.from_url(settings.REDIS_URL, decode_responses=True)
            client.publish(
                f"fileora:progress:{job.id}",
                json.dumps({"id": job.id, "progress": job.progress, "message": job.message, "status": job.status}),
            )
        except Exception:
            pass

    def get(self, job_id: str) -> Job | None:
        with self.lock:
            return self.jobs.get(job_id)

    def public(self, job: Job) -> dict:
        return {
            "id": job.id,
            "tool": job.tool,
            "status": job.status,
            "progress": job.progress,
            "message": job.message,
            "error": job.error,
            "meta": job.meta,
            "inputNames": job.input_names,
            "resultName": job.result_name,
            "createdAt": job.created_at,
        }

    def acknowledge(self, job_id: str) -> bool:
        job = self.get(job_id)
        if not job:
            return False
        job.sandbox.cleanup()
        return True

    def sweep(self) -> None:
        cutoff = time.time() - settings.RESULT_TTL_SECONDS
        with self.lock:
            stale = [
                job_id
                for job_id, job in self.jobs.items()
                if job.created_at < cutoff and job.status in {"completed", "failed"}
            ]
            removed = [self.jobs.pop(job_id) for job_id in stale]
        for job in removed:
            job.sandbox.cleanup()
