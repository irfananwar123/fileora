import type { ProgressFn, } from "@/lib/pdf/engine";
import { apiFetch } from "@/lib/client/apiClient";
import { ALL_SERVERS_FAILED_MESSAGE } from "@/lib/client/backendConfig";
import { fetchAuthorizedBlob, mobileFetch, mobileMe } from "@/lib/client/mobileAuth";
import { isNativeApp } from "@/lib/client/runtime";
import type { PlanTier } from "@/lib/plans/ui";

export type PlanTierId = PlanTier;

export type PlanLimitFields = {
  dailyTasks: number | null;
  maxFileMb: number;
  maxPages: number | null;
  batch: number;
  historyDays: number;
  aiCreditsMonth: number | null;
  priorityQueue: boolean;
  serverPriority: number;
  serverDelayMs: number;
  downloadKbps: number | null;
  queueLabel: string;
  highToolsPerDay: number | null;
  usedToday?: number;
  remaining?: number | null;
  highToolsUsedToday?: number;
  highToolsRemaining?: number | null;
};

export type ServerUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  plan: string;
  effectivePlan?: string;
  planTier?: "FREE" | "STARTER_3" | "PLUS_5" | "PRO_10";
  planName?: string;
  planLabel?: string;
  billingCycle?: "monthly" | "yearly" | null;
  subscriptionStatus?: "INACTIVE" | "ACTIVE" | "EXPIRED" | "REVOKED";
  currentPeriodEnd?: string | null;
  adFree?: boolean;
  admin?: boolean;
  paymentsEnabled?: boolean;
  enforced?: boolean;
  autoRenew?: boolean;
  cancelAtPeriodEnd?: boolean;
  nextBillingAt?: string | null;
  limits?: PlanLimitFields;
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
  planLabel?: string;
  billingCycle?: "monthly" | "yearly" | null;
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
  serverPriority?: number;
  serverDelayMs?: number;
  downloadKbps?: number | null;
  queueLabel?: string;
  highToolsPerDay?: number | null;
  highToolsUsedToday?: number;
  highToolsRemaining?: number | null;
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
  serverPriority: 0,
  serverDelayMs: 2500,
  downloadKbps: 96,
  queueLabel: "standard",
  highToolsPerDay: 1,
  highToolsUsedToday: 0,
  highToolsRemaining: 1,
};

export type ServerSession = {
  user: ServerUser;
  csrfToken: string;
  plan: PlanInfo;
};

function defaultPlan(tier: PlanTier): PlanInfo {
  if (tier === "FREE") return { ...FREE_PLAN, planTier: "FREE" };
  if (tier === "STARTER_3") {
    return {
      ...FREE_PLAN,
      tier: "starter",
      name: "Starter",
      dailyTasks: 20,
      remaining: 20,
      maxFileMb: 50,
      maxPages: 100,
      batch: 5,
      historyDays: 7,
      effective: "PRO",
      planTier: "STARTER_3",
      planName: "Starter",
      subscriptionStatus: "ACTIVE",
      autoRenew: false,
      adFree: true,
      admin: false,
      paymentsEnabled: false,
      priorityQueue: true,
      serverPriority: 1,
      serverDelayMs: 0,
      downloadKbps: 1024,
      queueLabel: "priority",
      highToolsPerDay: 20,
      highToolsUsedToday: 0,
      highToolsRemaining: 20,
    };
  }
  if (tier === "PLUS_5") {
    return {
      ...FREE_PLAN,
      tier: "plus",
      name: "Plus",
      dailyTasks: null,
      remaining: null,
      maxFileMb: 150,
      maxPages: null,
      batch: 25,
      historyDays: 30,
      effective: "PRO",
      planTier: "PLUS_5",
      planName: "Plus",
      subscriptionStatus: "ACTIVE",
      autoRenew: false,
      adFree: true,
      admin: false,
      paymentsEnabled: false,
      priorityQueue: true,
      serverPriority: 2,
      serverDelayMs: 0,
      downloadKbps: 4096,
      queueLabel: "priority",
      highToolsPerDay: null,
      highToolsUsedToday: 0,
      highToolsRemaining: null,
    };
  }
  return {
    ...FREE_PLAN,
    tier: "pro",
    name: "Pro",
    dailyTasks: null,
    remaining: null,
    maxFileMb: 500,
    maxPages: null,
    batch: 50,
    historyDays: 90,
    effective: "PRO",
    planTier: "PRO_10",
    planName: "Pro",
    subscriptionStatus: "ACTIVE",
    autoRenew: false,
    adFree: true,
    admin: false,
    paymentsEnabled: false,
    priorityQueue: true,
    serverPriority: 3,
    serverDelayMs: 0,
    downloadKbps: null,
    queueLabel: "pro-priority",
    highToolsPerDay: null,
    highToolsUsedToday: 0,
    highToolsRemaining: null,
  };
}

/**
 * The server is the source of truth for entitlements. Both /api/session and
 * the mobile login/me payloads expose `effectivePlan`, so we never promote a
 * raw stored plan string (expired, unpaid or malformed) to Pro in the UI.
 */
export function planForUser(user: ServerUser): PlanInfo {
  if (!user) return defaultPlan("FREE");
  const admin = Boolean(user.admin ?? user.role === "admin");
  const effective = String(user.effectivePlan || (admin ? "PRO" : "FREE")).toUpperCase();
  let planTier: PlanTier = (user.planTier as PlanTier) || (effective === "PRO" ? "PRO_10" : "FREE");
  if (!["FREE", "STARTER_3", "PLUS_5", "PRO_10"].includes(planTier)) {
    planTier = effective === "PRO" ? "PRO_10" : "FREE";
  }
  const base = defaultPlan(planTier);
  const limits = user.limits;
  const dailyTasks = limits?.dailyTasks ?? base.dailyTasks;
  const usedToday = limits?.usedToday ?? base.usedToday;
  const remaining = limits?.remaining ?? (dailyTasks === null ? null : Math.max(0, dailyTasks - usedToday));
  const highToolsPerDay = limits?.highToolsPerDay ?? base.highToolsPerDay ?? null;
  const highToolsUsedToday = limits?.highToolsUsedToday ?? base.highToolsUsedToday ?? 0;
  const highToolsRemaining = limits?.highToolsRemaining ?? (highToolsPerDay === null ? null : Math.max(0, highToolsPerDay - highToolsUsedToday));
  return {
    ...base,
    planTier,
    name: user.planName || base.name,
    planLabel: user.planLabel || user.planName || base.planName,
    billingCycle: user.billingCycle ?? (planTier === "FREE" ? null : "monthly"),
    dailyTasks,
    usedToday,
    remaining,
    maxFileMb: limits?.maxFileMb ?? base.maxFileMb,
    maxPages: limits?.maxPages ?? base.maxPages,
    batch: limits?.batch ?? base.batch,
    historyDays: limits?.historyDays ?? base.historyDays,
    aiCreditsMonth: limits?.aiCreditsMonth ?? base.aiCreditsMonth,
    priorityQueue: limits?.priorityQueue ?? base.priorityQueue,
    serverPriority: limits?.serverPriority ?? base.serverPriority,
    serverDelayMs: limits?.serverDelayMs ?? base.serverDelayMs,
    downloadKbps: limits?.downloadKbps ?? base.downloadKbps,
    queueLabel: limits?.queueLabel ?? base.queueLabel,
    highToolsPerDay,
    highToolsUsedToday,
    highToolsRemaining,
    effective: planTier === "FREE" ? "FREE" : "PRO",
    admin: Boolean(user.admin ?? admin),
    adFree: user.adFree ?? planTier !== "FREE",
    paymentsEnabled: Boolean(user.paymentsEnabled),
    enforced: user.enforced ?? true,
    subscriptionStatus: user.subscriptionStatus || (planTier === "FREE" ? "INACTIVE" : "ACTIVE"),
    currentPeriodEnd: user.currentPeriodEnd ?? null,
    autoRenew: user.autoRenew ?? false,
    cancelAtPeriodEnd: user.cancelAtPeriodEnd ?? false,
    nextBillingAt: user.nextBillingAt ?? null,
  };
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
    const normalized: ServerSession = {
      user: data.user ?? null,
      csrfToken: data.csrfToken ?? "",
      plan: data.plan ?? FREE_PLAN,
    };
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

export async function purgeServerJob(jobId: string): Promise<{ purged?: boolean; deletedFiles?: number; message?: string }> {
  const headers: Record<string, string> = {};
  if (!isNativeApp()) {
    const session = await getServerSession(true);
    if (session.csrfToken) headers["X-CSRF-Token"] = session.csrfToken;
  }
  const response = await mobileFetch(`/api/jobs/${jobId}/purge`, { method: "POST", headers });
  const data = (await response.json().catch(() => ({}))) as { error?: string; purged?: boolean; deletedFiles?: number; message?: string };
  if (!response.ok) throw new Error(data.error || "Could not delete processed files.");
  return data;
}

export async function purgeAllServerFiles(): Promise<{ purged?: boolean; jobs?: number; deletedFiles?: number; message?: string }> {
  const headers: Record<string, string> = {};
  if (!isNativeApp()) {
    const session = await getServerSession(true);
    if (session.csrfToken) headers["X-CSRF-Token"] = session.csrfToken;
  }
  const response = await mobileFetch("/api/jobs/purge-all", { method: "POST", headers });
  const data = (await response.json().catch(() => ({}))) as { error?: string; purged?: boolean; jobs?: number; deletedFiles?: number; message?: string };
  if (!response.ok) throw new Error(data.error || "Could not delete processed files.");
  return data;
}

export type ServerJobResult = {
  blob: Blob;
  name: string;
  mime: string;
  size: number;
  jobId: string;
  expiresAt?: string | null;
  retentionHours?: number | null;
  serverTime?: string | null;
};

export type ServerJobTracking = {
  jobId: string;
  expiresAt?: string | null;
  retentionHours?: number | null;
  serverTime?: string | null;
  status?: string;
  progress?: number;
  message?: string;
};

export async function runServerJob(
  toolId: string,
  files: File[],
  options: Record<string, string>,
  report?: ProgressFn,
  onJob?: (info: ServerJobTracking) => void,
): Promise<ServerJobResult> {
  const session = await getServerSession(true);
  if (!session.user) {
    if (lastSessionFailure) throw new Error(lastSessionFailure);
    throw new AuthRequiredError("Sign in to use this secure cloud tool. Your files are only sent after you sign in.");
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
  let expiresAt: string | null = null;
  let retentionHours: number | null = null;
  let serverTime: string | null = null;
  onJob?.({ jobId, status: "QUEUED", progress: 15 });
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
      expires_at?: string | null;
      retention_hours?: number | null;
      server_time?: string | null;
    };
    if (job.expires_at !== undefined) expiresAt = job.expires_at;
    if (job.retention_hours !== undefined) retentionHours = job.retention_hours;
    if (job.server_time !== undefined) serverTime = job.server_time;
    onJob?.({
      jobId,
      status: job.status,
      progress: typeof job.progress === "number" ? job.progress : undefined,
      message: job.message,
      expiresAt,
      retentionHours,
      serverTime,
    });
    if (typeof job.progress === "number") lastProgress = Math.max(lastProgress, Math.min(96, job.progress));
    if (job.status === "COMPLETED") {
      report?.(95, "Fetching encrypted result", job.message || "Done");
      const blob = await fetchAuthorizedBlob(job.download_url || `/api/jobs/${jobId}/download`);
      report?.(100, "Finished", job.output_name || "Result ready");
      return {
        blob,
        name: job.output_name || "file-to-pdf-output",
        size: blob.size,
        mime: blob.type || "application/octet-stream",
        jobId,
        expiresAt,
        retentionHours,
        serverTime,
      };
    }
    if (job.status === "FAILED" || job.status === "CANCELLED") {
      throw new Error(job.error || job.message || "The processing job did not finish.");
    }
    report?.(lastProgress, job.message || "Processing your file", `Job ${jobId.slice(0, 8)}`);
  }
  throw new Error("This processing job took too long. Try a smaller file or try again in a moment.");
}
