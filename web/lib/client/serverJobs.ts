import type { ProgressFn, } from "@/lib/pdf/engine";
import { apiFetch } from "@/lib/client/apiClient";
import { ALL_SERVERS_FAILED_MESSAGE } from "@/lib/client/backendConfig";
import { fetchAuthorizedBlob, mobileFetch, mobileMe } from "@/lib/client/mobileAuth";
import { isNativeApp } from "@/lib/client/runtime";

export type ServerUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  plan: string;
  effectivePlan?: string;
  planTier?: "FREE" | "STARTER_3" | "PLUS_5" | "PRO_10";
  planName?: string;
  subscriptionStatus?: "INACTIVE" | "ACTIVE" | "EXPIRED" | "REVOKED";
  currentPeriodEnd?: string | null;
  adFree?: boolean;
  admin?: boolean;
  paymentsEnabled?: boolean;
  limits?: {
    dailyTasks: number | null;
    maxFileMb: number;
    maxPages: number | null;
    batch: number;
    historyDays: number;
  };
} | null;

export type PlanInfo = {
  tier: "free" | "pro" | "starter" | "plus";
  name: string;
  dailyTasks: number | null;
  usedToday: number;
  remaining: number | null;
  maxFileMb: number;
  maxPages: number | null;
  batch: number;
  historyDays: number;
  enforced: boolean;
  effective?: "FREE" | "PRO";
  planTier?: "FREE" | "STARTER_3" | "PLUS_5" | "PRO_10";
  planName?: string;
  subscriptionStatus?: "INACTIVE" | "ACTIVE" | "EXPIRED" | "REVOKED";
  currentPeriodEnd?: string | null;
  autoRenew?: boolean;
  cancelAtPeriodEnd?: boolean;
  nextBillingAt?: string | null;
  adFree?: boolean;
  admin?: boolean;
  paymentsEnabled?: boolean;
  aiCreditsMonth?: number | null;
  priorityQueue?: boolean;
};

export const FREE_PLAN: PlanInfo = {
  tier: "free",
  name: "Free",
  dailyTasks: 3,
  usedToday: 0,
  remaining: 3,
  maxFileMb: 15,
  maxPages: 25,
  batch: 2,
  historyDays: 1,
  enforced: false,
  effective: "FREE",
  planTier: "FREE",
  planName: "Free",
  subscriptionStatus: "INACTIVE",
  currentPeriodEnd: null,
  autoRenew: false,
  cancelAtPeriodEnd: false,
  nextBillingAt: null,
  adFree: false,
  admin: false,
  paymentsEnabled: false,
  aiCreditsMonth: 0,
  priorityQueue: false,
};

export type ServerSession = {
  user: ServerUser;
  csrfToken: string;
  plan: PlanInfo;
};

/**
 * The server is the source of truth for entitlements. Both /api/session and
 * the mobile login/me payloads expose `effectivePlan`, so we never promote a
 * raw stored plan string (expired, unpaid or malformed) to Pro in the UI.
 */
export function planForUser(user: ServerUser): PlanInfo {
  if (!user) return FREE_PLAN;
  const admin = Boolean(user.admin ?? user.role === "admin");
  const effective = String(user.effectivePlan || (admin ? "PRO" : "FREE")).toUpperCase();
  const limits = user.limits;
  const planTier = user.planTier || (effective === "PRO" ? "PRO_10" : "FREE");
  const tier = planTier === "STARTER_3" ? "starter" : planTier === "PLUS_5" ? "plus" : planTier === "PRO_10" ? "pro" : "free";
  const name = user.planName || (user.plan && user.plan.toLowerCase() !== "free" ? user.plan : (effective === "PRO" ? "Pro" : "Free"));
  const base: PlanInfo = {
    ...FREE_PLAN,
    tier,
    name,
    dailyTasks: limits?.dailyTasks ?? (effective === "PRO" ? null : FREE_PLAN.dailyTasks),
    remaining: limits?.dailyTasks ?? (effective === "PRO" ? null : FREE_PLAN.dailyTasks),
    maxFileMb: limits?.maxFileMb ?? (effective === "PRO" ? 250 : FREE_PLAN.maxFileMb),
    maxPages: limits?.maxPages ?? (effective === "PRO" ? null : FREE_PLAN.maxPages),
    batch: limits?.batch ?? (effective === "PRO" ? 50 : FREE_PLAN.batch),
    historyDays: limits?.historyDays ?? (effective === "PRO" ? 90 : FREE_PLAN.historyDays),
    admin,
    adFree: Boolean(user.adFree) || effective === "PRO",
    paymentsEnabled: Boolean(user.paymentsEnabled),
    enforced: true,
    effective: effective === "PRO" ? "PRO" : "FREE",
    planTier,
    planName: name,
    subscriptionStatus: user.subscriptionStatus || (effective === "PRO" ? "ACTIVE" : "INACTIVE"),
    currentPeriodEnd: user.currentPeriodEnd ?? null,
  };
  return base;
}

export class AuthRequiredError extends Error {
  constructor(message = "Sign in to use server-side processing.") {
    super(message);
    this.name = "AuthRequiredError";
  }
}

let cached: { value: ServerSession; at: number } | null = null;
let lastSessionFailure: string | null = null;

export async function getServerSession(force = false): Promise<ServerSession> {
  if (!force && cached && Date.now() - cached.at < 20_000) return cached.value;
  lastSessionFailure = null;
  if (isNativeApp()) {
    try {
      const user = await mobileMe(force);
      const normalized: ServerSession = { user, csrfToken: "", plan: planForUser(user) };
      cached = { value: normalized, at: Date.now() };
      return normalized;
    } catch (error) {
      lastSessionFailure = error instanceof Error ? error.message : ALL_SERVERS_FAILED_MESSAGE;
      const fallback: ServerSession = { user: null, csrfToken: "", plan: FREE_PLAN };
      cached = { value: fallback, at: Date.now() };
      return fallback;
    }
  }
  try {
    const response = await apiFetch("/api/session", { cache: "no-store" });
    if (!response.ok) {
      const message = response.status >= 500
        ? await readError(response, ALL_SERVERS_FAILED_MESSAGE)
        : "session unavailable";
      if (response.status >= 500) lastSessionFailure = message;
      throw new Error(message);
    }
    lastSessionFailure = null;
    const data = (await response.json()) as ServerSession;
    const normalized: ServerSession = { user: data.user ?? null, csrfToken: data.csrfToken ?? "", plan: data.plan ?? FREE_PLAN };
    cached = { value: normalized, at: Date.now() };
    return normalized;
  } catch {
    const fallback: ServerSession = { user: null, csrfToken: "", plan: FREE_PLAN };
    cached = { value: fallback, at: Date.now() };
    return fallback;
  }
}

export function clearServerSessionCache(): void {
  cached = null;
  lastSessionFailure = null;
}

async function readError(response: Response, fallback: string): Promise<string> {
  try {
    const text = await response.text();
    try {
      const data = JSON.parse(text) as { error?: string; message?: string };
      if (data.error) return data.error;
      if (data.message) return data.message;
    } catch {
      if (text && text.length < 300 && /[a-z]{3}/i.test(text)) return text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

export type ServerJobResult = {
  blob: Blob;
  name: string;
  mime: string;
  size: number;
  jobId: string;
};

export async function runServerJob(
  toolId: string,
  files: File[],
  options: Record<string, string>,
  report?: ProgressFn,
): Promise<ServerJobResult> {
  const session = await getServerSession(true);
  if (!session.user) {
    if (lastSessionFailure) throw new Error(lastSessionFailure);
    throw new AuthRequiredError("Sign in to use this secure server-side tool. Your files are only sent after you sign in.");
  }
  report?.(4, "Securing upload channel", "Session verified");
  const form = new FormData();
  form.append("tool_id", toolId);
  form.append("options", JSON.stringify(options));
  files.forEach((file) => form.append("files", file, file.name));
  const headers: Record<string, string> = {};
  if (!isNativeApp()) headers["X-CSRF-Token"] = session.csrfToken;
  const response = await mobileFetch("/api/jobs", {
    method: "POST",
    body: form,
    headers,
  });
  if (response.status === 401 || response.status === 403) {
    clearServerSessionCache();
    const message = await readError(response, "Your session expired. Sign in again to continue.");
    if (response.status === 401) throw new AuthRequiredError(message);
    throw new Error(message || "Security token expired. Reload the page and try again.");
  }
  if (!response.ok) throw new Error(await readError(response, ALL_SERVERS_FAILED_MESSAGE));
  const accepted = (await response.json()) as { id: string };
  const jobId = accepted.id;
  report?.(10, "Queued on secure worker", `Job ${jobId.slice(0, 8)}`);
  const started = Date.now();
  let lastProgress = 10;
  while (Date.now() - started < 5 * 60_000) {
    await new Promise((resolve) => setTimeout(resolve, 650));
    const poll = await mobileFetch(`/api/jobs/${jobId}`, { cache: "no-store" });
    if (poll.status === 401) throw new AuthRequiredError("Your session expired while the job was running. Sign in again.");
    if (poll.status >= 500) throw new Error(await readError(poll, ALL_SERVERS_FAILED_MESSAGE));
    if (!poll.ok) continue;
    const job = (await poll.json()) as {
      status: string;
      progress?: number;
      message?: string;
      error?: string;
      download_url?: string | null;
      output_name?: string | null;
    };
    if (typeof job.progress === "number") lastProgress = Math.max(lastProgress, Math.min(96, job.progress));
    if (job.status === "COMPLETED") {
      report?.(95, "Fetching encrypted result", job.message || "Done");
      const blob = await fetchAuthorizedBlob(job.download_url || `/api/jobs/${jobId}/download`);
      report?.(100, "Finished", job.output_name || "Result ready");
      return {
        blob,
        name: job.output_name || "fileora-output",
        size: blob.size,
        mime: blob.type || "application/octet-stream",
        jobId,
      };
    }
    if (job.status === "FAILED" || job.status === "CANCELLED") {
      throw new Error(job.error || job.message || "The server job did not finish.");
    }
    report?.(lastProgress, job.message || "Server is working on your file", `Job ${jobId.slice(0, 8)}`);
  }
  throw new Error("This server job took too long. Try a smaller file or try again in a moment.");
}
