/**
 * BullMQ -> Fileora FastAPI worker bridge.
 *
 * A Node producer enqueues jobs on the `pdf-jobs` queue:
 *   { tool: "print-studio", options: {...}, files: [{ name, base64 }] }
 *
 * This consumer forwards them to the internal FastAPI worker, mirrors progress
 * into BullMQ (`job.updateProgress`) and returns the result as base64.
 */
import { Worker } from "bullmq";
import IORedis from "ioredis";

const REDIS_URL = process.env.REDIS_URL || "redis://127.0.0.1:6379";
const WORKER_URL = (process.env.WORKER_URL || "http://127.0.0.1:8787").replace(/\/$/, "");
const TOKEN = process.env.FILEORA_WORKER_TOKEN || "";

if (!TOKEN) {
  console.error("FILEORA_WORKER_TOKEN is required");
  process.exit(1);
}

const connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });

const headers = { "X-Internal-Token": TOKEN };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runJob(job) {
  const form = new FormData();
  form.append("tool", job.data.tool);
  form.append("options", JSON.stringify(job.data.options || {}));
  for (const file of job.data.files || []) {
    const blob = new Blob([Buffer.from(file.base64, "base64")]);
    form.append("files", blob, file.name);
  }

  const created = await fetch(`${WORKER_URL}/internal/jobs`, { method: "POST", headers, body: form });
  if (!created.ok) throw new Error(`worker refused job: ${created.status} ${await created.text()}`);
  const { id } = await created.json();

  try {
    for (;;) {
      await sleep(400);
      const stateResponse = await fetch(`${WORKER_URL}/internal/jobs/${id}`, { headers });
      if (!stateResponse.ok) throw new Error(`worker status ${stateResponse.status}`);
      const state = await stateResponse.json();
      await job.updateProgress(state.progress);
      if (state.status === "failed") throw new Error(state.error || "worker failed");
      if (state.status !== "completed") continue;

      const result = await fetch(`${WORKER_URL}/internal/jobs/${id}/result`, { headers });
      if (!result.ok) throw new Error(`worker result ${result.status}`);
      const buffer = Buffer.from(await result.arrayBuffer());
      return { name: state.resultName, base64: buffer.toString("base64"), meta: state.meta };
    }
  } finally {
    await fetch(`${WORKER_URL}/internal/jobs/${id}/ack`, { method: "POST", headers }).catch(() => {});
  }
}

const worker = new Worker("pdf-jobs", runJob, { connection, concurrency: 2 });

worker.on("completed", (job) => console.log(`completed ${job.id}`));
worker.on("failed", (job, error) => console.error(`failed ${job?.id}: ${error.message}`));

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    await worker.close();
    connection.disconnect();
    process.exit(0);
  });
}
