import { apiFetch } from "@/lib/client/apiClient";
import { mobileFetch } from "@/lib/client/mobileAuth";
import { isNativeApp } from "@/lib/client/runtime";
import { getServerSession } from "@/lib/client/serverJobs";

export type ApiKeyRecord = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  revoked_reason: string | null;
  active: boolean;
  secret?: string;
  warning?: string;
};

export type DeveloperEndpoint = {
  method: string;
  path: string;
  scope: string;
  description: string;
};

export type DeveloperOverview = {
  keys: ApiKeyRecord[];
  scopes: string[];
  endpoints: DeveloperEndpoint[];
  rateLimit: {
    limit: number;
    windowSeconds: number;
    backend: string;
  };
};

export type JobRetentionSummary = {
  id: string;
  tool_name: string;
  output_name: string | null;
  status: string;
  expires_at: string | null;
  retention_hours: number | null;
  server_time: string | null;
  purged: boolean;
  can_download: boolean;
};

async function readJson<T>(response: Response, fallback: string): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || fallback);
  return data;
}

async function developerFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!isNativeApp()) {
    const session = await getServerSession(true);
    if (session.csrfToken) headers.set("X-CSRF-Token", session.csrfToken);
  }
  return mobileFetch(path, { ...init, headers, cache: "no-store" });
}

export async function getDeveloperOverview(): Promise<DeveloperOverview> {
  const response = await developerFetch("/api/developer/keys");
  if (response.status === 401) throw new Error("Sign in to manage API keys.");
  return readJson<DeveloperOverview>(response, "Could not load API keys.");
}

export async function createApiKey(input: {
  name: string;
  scopes: string[];
  expiresInDays: string;
}): Promise<{ key: ApiKeyRecord }> {
  const response = await developerFetch("/api/developer/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: input.name,
      scopes: input.scopes,
      expires_in_days: input.expiresInDays || undefined,
    }),
  });
  return readJson<{ key: ApiKeyRecord }>(response, "Could not create the API key.");
}

export async function revokeApiKey(id: string): Promise<{ revoked: boolean }> {
  const response = await developerFetch(`/api/developer/keys/${encodeURIComponent(id)}/revoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  return readJson<{ revoked: boolean }>(response, "Could not revoke the API key.");
}

export async function rotateApiKey(id: string): Promise<{ key: ApiKeyRecord }> {
  const response = await developerFetch(`/api/developer/keys/${encodeURIComponent(id)}/rotate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  return readJson<{ key: ApiKeyRecord }>(response, "Could not rotate the API key.");
}

export type ApiTestResult = {
  status: number;
  ok: boolean;
  ms: number;
  contentType: string;
  body: string;
  bytes: number;
};

/** Live request against the Bearer-authenticated /api/v1 surface. */
export async function runApiTest(input: {
  apiKey: string;
  method: string;
  path: string;
  jobId?: string;
}): Promise<ApiTestResult> {
  const jobId = (input.jobId || "").trim();
  let path = input.path;
  let method = input.method.toUpperCase();
  if (path.includes("{id}")) {
    if (!jobId) throw new Error("Enter a job id for this endpoint.");
    path = path.replaceAll("{id}", encodeURIComponent(jobId));
  }
  if (!path.startsWith("/api/v1/")) throw new Error("Choose a /api/v1 endpoint from the list.");
  if (!input.apiKey.trim()) throw new Error("Paste an API key to send an authenticated request.");
  const started = performance.now();
  const response = await apiFetch(path, {
    method,
    headers: { Authorization: `Bearer ${input.apiKey.trim()}` },
    cache: "no-store",
  });
  const buffer = await response.arrayBuffer();
  const ms = Math.max(0, Math.round(performance.now() - started));
  const contentType = response.headers.get("content-type") || "";
  let body = "";
  if (buffer.byteLength <= 64_000 && !/octet-stream|pdf|zip|spreadsheet|word/i.test(contentType)) {
    body = new TextDecoder().decode(buffer);
  } else {
    body = `${buffer.byteLength} bytes (${contentType || "binary response"})`;
  }
  if (body.length > 6000) body = `${body.slice(0, 6000)}\n... truncated for display`;
  return {
    status: response.status,
    ok: response.ok,
    ms,
    contentType,
    body,
    bytes: buffer.byteLength,
  };
}

export async function getLatestJobRetention(): Promise<JobRetentionSummary | null> {
  const response = await mobileFetch("/api/me/jobs?per_page=1", { cache: "no-store" });
  if (!response.ok) return null;
  const data = (await response.json().catch(() => ({}))) as { jobs?: JobRetentionSummary[] };
  return data.jobs?.[0] ?? null;
}
