"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Check,
  Clock3,
  Code2,
  Copy,
  KeyRound,
  LoaderCircle,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { PurgePanel } from "@/components/workspace/StudioParts";
import { purgeAllServerFiles } from "@/lib/client/serverJobs";
import {
  createApiKey,
  getDeveloperOverview,
  getLatestJobRetention,
  revokeApiKey,
  rotateApiKey,
  runApiTest,
  type ApiKeyRecord,
  type ApiTestResult,
  type DeveloperOverview,
  type JobRetentionSummary,
} from "@/lib/client/developerApi";
import { tierLabel, type PlanTier } from "@/lib/plans/ui";

const FALLBACK_SCOPES = ["jobs:read", "jobs:write", "files:purge"];

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}

async function copyText(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
}

function statusLabel(key: ApiKeyRecord): string {
  if (key.revoked_at) return key.revoked_reason ? `Revoked · ${key.revoked_reason}` : "Revoked";
  if (!key.active) return "Expired";
  return "Active";
}

export default function DeveloperApiStudio({
  tierLocked,
  requiredTier,
}: {
  tierLocked: boolean;
  requiredTier: PlanTier;
}) {
  const { account, accountReady, toast, openAuth, nativeApp } = useStudio();
  const [overview, setOverview] = useState<DeveloperOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [keyName, setKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>(FALLBACK_SCOPES);
  const [expiresInDays, setExpiresInDays] = useState("90");
  const [creating, setCreating] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<ApiKeyRecord | null>(null);

  const [endpointIndex, setEndpointIndex] = useState(0);
  const [jobId, setJobId] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ApiTestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const [latestJob, setLatestJob] = useState<JobRetentionSummary | null>(null);
  const [purging, setPurging] = useState(false);
  const [purgedAll, setPurgedAll] = useState(false);

  const canUse = Boolean(account) && !tierLocked;

  const refreshOverview = useCallback(async () => {
    if (!canUse) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await getDeveloperOverview();
      setOverview(data);
      setSelectedScopes((current) => {
        const allowed = data.scopes.length ? data.scopes : FALLBACK_SCOPES;
        const kept = current.filter((scope) => allowed.includes(scope));
        return kept.length ? kept : allowed;
      });
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load the developer API workspace.");
    } finally {
      setLoading(false);
    }
  }, [canUse]);

  const refreshLatestJob = useCallback(async () => {
    if (!account) return;
    try {
      const job = await getLatestJobRetention();
      setLatestJob(job);
      if (job && !job.purged) setPurgedAll(false);
    } catch {
      /* retention summary is best-effort; the purge endpoint remains available */
    }
  }, [account]);

  useEffect(() => {
    if (!accountReady || !canUse) return;
    void refreshOverview();
    void refreshLatestJob();
  }, [accountReady, canUse, refreshOverview, refreshLatestJob]);

  const scopes = overview?.scopes?.length ? overview.scopes : FALLBACK_SCOPES;
  const endpoints = overview?.endpoints ?? [];
  const selectedEndpoint = endpoints[Math.min(endpointIndex, Math.max(0, endpoints.length - 1))] ?? null;
  const needsJobId = Boolean(selectedEndpoint?.path.includes("{id}"));

  useEffect(() => {
    if (endpointIndex >= endpoints.length && endpoints.length) setEndpointIndex(0);
  }, [endpoints.length, endpointIndex]);

  const activeKeys = useMemo(() => (overview?.keys ?? []).filter((key) => key.active), [overview]);
  const revokedKeys = useMemo(() => (overview?.keys ?? []).filter((key) => !key.active), [overview]);

  const toggleScope = (scope: string) => {
    setSelectedScopes((current) =>
      current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope],
    );
  };

  const handleCreate = async () => {
    const name = keyName.trim();
    if (!name) {
      toast("Give the API key a short name first.", "error");
      return;
    }
    if (!selectedScopes.length) {
      toast("Select at least one scope for the key.", "error");
      return;
    }
    setCreating(true);
    try {
      const data = await createApiKey({ name, scopes: selectedScopes, expiresInDays });
      setNewKey(data.key);
      setKeyName("");
      if (data.key.secret) setApiKeyInput(data.key.secret);
      await refreshOverview();
      toast("API key created. Copy the secret now - it will not be shown again.", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not create the API key.", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setRowBusy(id);
    try {
      await revokeApiKey(id);
      if (newKey?.id === id) setNewKey(null);
      await refreshOverview();
      toast("API key revoked.", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not revoke the API key.", "error");
    } finally {
      setRowBusy(null);
    }
  };

  const handleRotate = async (id: string) => {
    setRowBusy(id);
    try {
      const data = await rotateApiKey(id);
      setNewKey(data.key);
      if (data.key.secret) setApiKeyInput(data.key.secret);
      await refreshOverview();
      toast("API key rotated. Copy the replacement secret now - it is shown once.", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not rotate the API key.", "error");
    } finally {
      setRowBusy(null);
    }
  };

  const copySecret = async () => {
    if (!newKey?.secret) return;
    try {
      await copyText(newKey.secret);
      toast("API secret copied to the clipboard.", "success");
    } catch {
      toast("Clipboard access was blocked - select the key and copy it manually.", "error");
    }
  };

  const handleTest = async () => {
    if (!selectedEndpoint) return;
    setTesting(true);
    setTestError(null);
    setTestResult(null);
    try {
      const result = await runApiTest({
        apiKey: apiKeyInput,
        method: selectedEndpoint.method,
        path: selectedEndpoint.path,
        jobId,
      });
      setTestResult(result);
      if (selectedEndpoint.path.endsWith("/purge") && result.ok) void refreshLatestJob();
    } catch (error) {
      setTestError(error instanceof Error ? error.message : "The test request failed.");
    } finally {
      setTesting(false);
    }
  };

  const handlePurgeAll = async () => {
    setPurging(true);
    try {
      const response = await purgeAllServerFiles();
      setPurgedAll(true);
      const count = typeof response.deletedFiles === "number" ? ` ${response.deletedFiles} file(s)` : "";
      toast(response.message || `Server copies deleted.${count}`, "success");
      await refreshLatestJob();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not delete server files.", "error");
    } finally {
      setPurging(false);
    }
  };

  const jobStillStored = Boolean(latestJob && !latestJob.purged && !purgedAll);
  const purgeExpired = Boolean(purgedAll || latestJob?.purged);

  if (!accountReady) {
    return (
      <div className="studio-shell" data-studio-layout="3-pane" data-studio-tool="developer-api">
        <aside className="studio-left w-[220px]" aria-label="Developer API navigation">
          <div className="studio-pane-head">
            <span className="studio-pane-title">
              <Code2 size={15} aria-hidden="true" /> Developer API
            </span>
          </div>
        </aside>
        <section className="studio-center">
          <div className="studio-canvas-empty">
            <LoaderCircle size={26} className="spin" aria-hidden="true" />
            <strong>Checking your session</strong>
            <p>Loading account and plan details for the API-key studio.</p>
          </div>
        </section>
        <aside className="studio-right w-[300px]" aria-label="Developer API inspector" />
      </div>
    );
  }

  return (
    <div className="studio-shell" data-studio-layout="3-pane" data-studio-tool="developer-api">
      {/* ------------------------------ left pane ------------------------------ */}
      <aside className="studio-left w-[220px]" aria-label="Developer API navigation">
        <div className="studio-pane-head">
          <span className="studio-pane-title">
            <Code2 size={15} aria-hidden="true" /> Developer API
          </span>
          <span className="badge">PRO</span>
        </div>
        <nav className="studio-nav" aria-label="Studio sections">
          <a className="studio-nav__item" href="#api-keys">
            <KeyRound size={14} aria-hidden="true" /> API keys
            <span className="num">{overview?.keys.length ?? 0}</span>
          </a>
          <a className="studio-nav__item" href="#api-endpoints">
            <Code2 size={14} aria-hidden="true" /> Endpoints
            <span className="num">{endpoints.length}</span>
          </a>
          <a className="studio-nav__item" href="#api-test">
            <Play size={14} aria-hidden="true" /> Test console
          </a>
          <a className="studio-nav__item" href="#api-retention">
            <Clock3 size={14} aria-hidden="true" /> Server retention
          </a>
        </nav>

        <div className="studio-pages">
          <div className="studio-pane-subhead">
            <span>Active keys</span>
            <span className="num">{activeKeys.length}</span>
          </div>
          <div className="studio-file-list">
            {activeKeys.length ? (
              activeKeys.map((key) => (
                <div className="studio-file studio-file--static" key={key.id}>
                  <span className="studio-file__main">
                    <span className="studio-file__thumb studio-file__thumb--out">
                      <KeyRound size={16} aria-hidden="true" />
                    </span>
                    <span className="studio-file__meta">
                      <strong title={key.name}>{key.name}</strong>
                      <small className="num">{key.prefix}…</small>
                    </span>
                  </span>
                </div>
              ))
            ) : (
              <p className="studio-empty-note">
                {account ? "No active keys yet. Create one in the inspector." : "Sign in to manage API keys."}
              </p>
            )}
          </div>
        </div>
      </aside>

      {/* ----------------------------- center pane ----------------------------- */}
      <section className="studio-center" aria-label="Developer API workspace">
        <div className="studio-toolbar">
          <div className="studio-toolbar__group">
            <span className="studio-toolbar__page">
              <KeyRound size={14} aria-hidden="true" /> API-key studio
            </span>
          </div>
          <span className="studio-toolbar__name">
            {account ? `${account.name} · ${tierLabel(requiredTier)} workspace` : "Not signed in"}
          </span>
          {canUse ? (
            <button
              type="button"
              className="studio-tool studio-tool--label"
              onClick={() => void refreshOverview()}
              disabled={loading}
            >
              <RefreshCw size={13} className={loading ? "spin" : undefined} aria-hidden="true" /> Refresh
            </button>
          ) : null}
        </div>

        {!account ? (
          <div className="studio-canvas-empty studio-canvas-empty--padded">
            <span className="studio-canvas-empty__icon" aria-hidden="true">
              <KeyRound size={28} />
            </span>
            <strong>Sign in to open the Developer API studio</strong>
            <p>
              API keys are tied to your File to PDF account. Sign in to create scoped keys, inspect rate limits and test
              authenticated endpoints.
            </p>
            {nativeApp ? (
              <button type="button" className="btn btn--primary" onClick={openAuth}>
                Sign in
              </button>
            ) : (
              <a className="btn btn--primary" href="/login?next=%2Fdeveloper-api">
                Sign in
              </a>
            )}
          </div>
        ) : tierLocked ? (
          <div className="studio-canvas-empty studio-canvas-empty--padded">
            <span className="studio-canvas-empty__icon" aria-hidden="true">
              <Lock size={28} />
            </span>
            <strong>{tierLabel(requiredTier)} feature</strong>
            <p>
              The Developer API studio requires the {tierLabel(requiredTier)} plan. Public API endpoints remain protected
              by scoped keys and per-key rate limits.
            </p>
            <a className="btn btn--primary" href="/billing">
              Upgrade to {tierLabel(requiredTier)}
            </a>
          </div>
        ) : (
          <div className="api-center">
            {loadError ? (
              <div className="notice notice--error" role="alert">
                <ShieldCheck size={16} aria-hidden="true" />
                <div>
                  <strong>Could not load keys.</strong> {loadError}
                </div>
              </div>
            ) : null}

            {newKey?.secret ? (
              <div className="api-secret" role="status">
                <div className="api-secret__head">
                  <span>
                    <ShieldCheck size={15} aria-hidden="true" /> Secret for “{newKey.name}” (shown once)
                  </span>
                  <button type="button" className="btn btn--small" onClick={() => void copySecret()}>
                    <Copy size={13} aria-hidden="true" /> Copy key
                  </button>
                </div>
                <code className="api-secret__value">{newKey.secret}</code>
                <p>{newKey.warning || "Copy this key now. It cannot be recovered later."}</p>
              </div>
            ) : null}

            <section className="studio-section" id="api-keys">
              <div className="studio-section__head">
                <span className="studio-section-title">
                  <KeyRound size={15} aria-hidden="true" /> API keys
                </span>
                <span className="studio-section__meta num">
                  {activeKeys.length} active · {revokedKeys.length} revoked
                </span>
              </div>
              <div className="studio-section__body">
                {loading && !overview ? (
                  <p className="studio-empty-note">Loading keys…</p>
                ) : overview?.keys.length ? (
                  <div className="api-key-list">
                    {overview.keys.map((key) => (
                      <article className="api-key" key={key.id} data-active={key.active ? "true" : "false"}>
                        <div className="api-key__main">
                          <div className="api-key__title">
                            <strong>{key.name}</strong>
                            <span className={`api-status ${key.active ? "api-status--ok" : "api-status--off"}`}>
                              {statusLabel(key)}
                            </span>
                          </div>
                          <code className="api-key__prefix">{key.prefix}…</code>
                          <div className="api-key__scopes">
                            {key.scopes.map((scope) => (
                              <span className="badge" key={scope}>
                                {scope}
                              </span>
                            ))}
                          </div>
                          <div className="api-key__meta">
                            <span>Created {formatDateTime(key.created_at)}</span>
                            <span>Last used {key.last_used_at ? formatDateTime(key.last_used_at) : "never"}</span>
                            <span>Expires {key.expires_at ? formatDateTime(key.expires_at) : "never"}</span>
                          </div>
                        </div>
                        {key.active ? (
                          <div className="api-key__actions">
                            <button
                              type="button"
                              className="btn btn--small"
                              onClick={() => void handleRotate(key.id)}
                              disabled={rowBusy === key.id}
                            >
                              <RefreshCw size={12} aria-hidden="true" /> Rotate
                            </button>
                            <button
                              type="button"
                              className="btn btn--small btn--ghost"
                              onClick={() => void handleRevoke(key.id)}
                              disabled={rowBusy === key.id}
                            >
                              <Trash2 size={12} aria-hidden="true" /> Revoke
                            </button>
                          </div>
                        ) : null}
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="studio-empty-note">
                    No API keys yet. Create a scoped key in the inspector on the right; only its SHA-256 hash is stored on
                    the server.
                  </p>
                )}
              </div>
            </section>

            <section className="studio-section" id="api-endpoints">
              <div className="studio-section__head">
                <span className="studio-section-title">
                  <Code2 size={15} aria-hidden="true" /> Endpoints
                </span>
                <span className="studio-section__meta">Authenticated with Bearer keys</span>
              </div>
              <div className="studio-section__body">
                <div className="api-endpoint-list">
                  {endpoints.map((endpoint) => (
                    <div className="api-endpoint" key={`${endpoint.method} ${endpoint.path}`}>
                      <span className={`api-method api-method--${endpoint.method.toLowerCase()}`}>{endpoint.method}</span>
                      <code>{endpoint.path}</code>
                      <span className="badge">{endpoint.scope}</span>
                      <p>{endpoint.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="studio-section" id="api-test">
              <div className="studio-section__head">
                <span className="studio-section-title">
                  <Activity size={15} aria-hidden="true" /> Test console
                </span>
                <span className="studio-section__meta">Live requests to /api/v1</span>
              </div>
              <div className="studio-section__body api-test">
                <div className="api-test__form">
                  <label className="option-field">
                    <span className="option-field__label">API key</span>
                    <input
                      type="password"
                      className="input"
                      value={apiKeyInput}
                      onChange={(event) => setApiKeyInput(event.target.value)}
                      placeholder="ftp_live_…"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </label>
                  <label className="option-field">
                    <span className="option-field__label">Endpoint</span>
                    <select
                      className="select"
                      value={endpointIndex}
                      onChange={(event) => setEndpointIndex(Number(event.target.value))}
                    >
                      {endpoints.map((endpoint, index) => (
                        <option key={`${endpoint.method} ${endpoint.path}`} value={index}>
                          {endpoint.method} {endpoint.path}
                        </option>
                      ))}
                    </select>
                  </label>
                  {needsJobId ? (
                    <label className="option-field">
                      <span className="option-field__label">Job id</span>
                      <input
                        type="text"
                        className="input"
                        value={jobId}
                        onChange={(event) => setJobId(event.target.value)}
                        placeholder="Paste a job id"
                        spellCheck={false}
                      />
                    </label>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => void handleTest()}
                    disabled={testing || !selectedEndpoint}
                  >
                    {testing ? (
                      <LoaderCircle size={15} className="spin" aria-hidden="true" />
                    ) : (
                      <Play size={15} aria-hidden="true" />
                    )}
                    {testing ? "Sending…" : "Send request"}
                  </button>
                </div>

                {selectedEndpoint ? (
                  <pre className="api-curl" aria-label="curl example">
{`curl -X ${selectedEndpoint.method} "${typeof window !== "undefined" ? window.location.origin : ""}${selectedEndpoint.path.replace("{id}", jobId || "<job-id>")}" \\
  -H "Authorization: Bearer $FTP_API_KEY"`}
                  </pre>
                ) : null}

                {testError ? (
                  <div className="notice notice--error" role="alert">
                    <ShieldCheck size={15} aria-hidden="true" />
                    <div>{testError}</div>
                  </div>
                ) : null}
                {testResult ? (
                  <div className="api-test__result" data-ok={testResult.ok ? "true" : "false"}>
                    <div className="api-test__result-head">
                      <span className={`api-status ${testResult.ok ? "api-status--ok" : "api-status--off"}`}>
                        HTTP {testResult.status}
                      </span>
                      <span className="num">{testResult.ms} ms</span>
                      <span className="num">{testResult.bytes} bytes</span>
                      {testResult.contentType ? <span>{testResult.contentType}</span> : null}
                    </div>
                    <pre>{testResult.body || "(empty response body)"}</pre>
                  </div>
                ) : null}
                <p className="field-hint">
                  Requests go straight from this browser to the API with your Bearer key. The key is kept only in page
                  memory and is never saved in this workspace.
                </p>
              </div>
            </section>
          </div>
        )}
      </section>

      {/* ------------------------------ right pane ----------------------------- */}
      <aside className="studio-right w-[300px]" aria-label="Developer API inspector">
        {account && !tierLocked ? (
          <>
            <section className="studio-section">
              <div className="studio-section__head">
                <span className="studio-section-title">
                  <KeyRound size={15} aria-hidden="true" /> New API key
                </span>
                <span className="studio-section__meta">Shown once</span>
              </div>
              <div className="studio-section__body studio-run">
                <label className="option-field">
                  <span className="option-field__label">Key name</span>
                  <input
                    type="text"
                    className="input"
                    value={keyName}
                    onChange={(event) => setKeyName(event.target.value)}
                    placeholder="e.g. Production batch worker"
                    maxLength={80}
                  />
                </label>
                <div className="option-field">
                  <span className="option-field__label">Scopes</span>
                  <div className="api-scope-list">
                    {scopes.map((scope) => (
                      <label className="api-scope" key={scope}>
                        <input
                          type="checkbox"
                          checked={selectedScopes.includes(scope)}
                          onChange={() => toggleScope(scope)}
                        />
                        <span>{scope}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <label className="option-field">
                  <span className="option-field__label">Expiry</span>
                  <select
                    className="select"
                    value={expiresInDays}
                    onChange={(event) => setExpiresInDays(event.target.value)}
                  >
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                    <option value="365">365 days</option>
                    <option value="never">No expiry</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="btn btn--primary studio-run__btn"
                  onClick={() => void handleCreate()}
                  disabled={creating}
                >
                  {creating ? (
                    <LoaderCircle size={15} className="spin" aria-hidden="true" />
                  ) : (
                    <KeyRound size={15} aria-hidden="true" />
                  )}
                  {creating ? "Creating…" : "Create API key"}
                </button>
                <p className="field-hint">
                  Only a SHA-256 digest of the key is stored. Copy the secret immediately after creation.
                </p>
              </div>
            </section>

            <section className="studio-section">
              <div className="studio-section__head">
                <span className="studio-section-title">
                  <Activity size={15} aria-hidden="true" /> Rate limits
                </span>
                <span className="studio-section__meta">Per key</span>
              </div>
              <div className="studio-section__body">
                {overview?.rateLimit ? (
                  <div className="studio-props">
                    <div className="studio-prop">
                      <span className="studio-prop__label">Limit</span>
                      <span className="studio-prop__value num">
                        {overview.rateLimit.limit} req / {overview.rateLimit.windowSeconds}s
                      </span>
                    </div>
                    <div className="studio-prop">
                      <span className="studio-prop__label">Backend</span>
                      <span className="studio-prop__value">{overview.rateLimit.backend}</span>
                    </div>
                    <div className="studio-prop">
                      <span className="studio-prop__label">Key storage</span>
                      <span className="studio-prop__value">SHA-256 hash</span>
                    </div>
                  </div>
                ) : (
                  <p className="studio-empty-note">Rate-limit configuration loads with the workspace.</p>
                )}
              </div>
            </section>
          </>
        ) : (
          <section className="studio-section">
            <div className="studio-section__head">
              <span className="studio-section-title">
                <ShieldCheck size={15} aria-hidden="true" /> Developer API
              </span>
            </div>
            <div className="studio-section__body">
              <p className="studio-empty-note">
                {account
                  ? `API keys require the ${tierLabel(requiredTier)} plan.`
                  : "Sign in to create and manage scoped API keys."}
              </p>
            </div>
          </section>
        )}

        <section className="studio-section studio-section--purge" id="api-retention">
          <PurgePanel
            expiresAt={latestJob?.expires_at}
            serverTime={latestJob?.server_time}
            retentionHours={latestJob?.retention_hours}
            purged={purgeExpired}
            hasJob={Boolean(latestJob) && jobStillStored}
            busy={purging}
            onPurge={handlePurgeAll}
            emptyNote="No stored server files were found for this account. Completed jobs are removed automatically after their retention window."
          />
        </section>
      </aside>
    </div>
  );
}
