# Deployment, health checks and rollback

Fileora has two deployable parts:

| Component | Runs on | Deploy source | Health / readiness |
| --- | --- | --- | --- |
| Flask backend, API and job worker | Render web service `fileora` | `render.yaml`, `gunicorn app:app` | `GET /health` |
| Static Studio frontend + reverse-proxy Worker | Cloudflare Worker / Pages | `cloudflare/` | Static assets + backend proxy |

`GET /health` returns `200` only when the database is reachable and a real
application query against `settings` succeeds within a 5 second statement
timeout:

```json
{"ok": true, "service": "fileora", "database": "ok"}
```

Otherwise it returns `503` with `"database": "unavailable"`. It never includes
connection strings, credentials or stack traces.

## Built-in Render protection

`render.yaml` sets `healthCheckPath: /health`, so Render already gates deploys
on application health:

- **New deploy:** Render starts the new instance alongside the live one and
  sends it HTTP health checks. Traffic moves only after all new instances pass
  at the same time. If that does not happen within 15 minutes, Render cancels
  the deploy and keeps the previous live deploy serving traffic.
- **Scaled deploys:** if any new instance fails to become healthy, Render cancels
  the deploy and reverts to the previous version.
- **Running instance:** after 15 seconds of consecutive health-check failures
  Render stops routing traffic to that instance; after 60 seconds it restarts
  the instance.

This protects against deploys that fail to start or become ready. It is not a
rollback of code that already went live and later misbehaves (for example a
broken page that still returns `200` on `/health`), so use the health-gated
deploy script below or the manual rollback runbook.

## Health-gated deploy with automatic rollback

`scripts/deploy.py` adds post-live verification and automatic rollback through
the Render API. It uses only the Python standard library and the existing Render
account/API (no new service or dependency).

### What the script does

1. Reads the current live deploy for the service and keeps its deploy ID as the
   rollback target.
2. Triggers a new Render deploy (branch head, or `--commit <sha>`).
3. Waits up to `--deploy-timeout` (default 1200s) for the deploy to become
   `live` or fail terminally.
   - If the deploy fails or is canceled, Render already keeps the previous live
     deploy in place. The script exits `1` without calling rollback.
4. Polls `/health` for up to `--health-timeout` (default 90s), requiring HTTP
     `200` and the exact Fileora JSON contract above.
5. If the new deploy is `live` but `/health` does not pass:
   - Calls the Render rollback API with the previous live deploy ID.
   - Waits for the rollback deploy to become `live`.
   - Verifies `/health` again and reports whether service health was restored.
   - Exits `1` because the release itself failed, even when rollback restored
     service.

It prints a JSON summary containing deploy IDs, statuses, health attempts and an
`error`/reason. The API key is read only from the environment, sent only in the
`Authorization` header and never printed (including in redacted API errors).

### Prerequisites

- A Render API key stored outside the repository, for example in your shell
  profile, password manager, or CI secret store. Never commit it and do not pass
  it as a command-line argument.
- The Render service ID (`srv-...`) from the service URL or Render Dashboard.
- The health URL. Prefer the **direct Render origin**, for example
  `https://<service>.onrender.com/health`, so a Cloudflare edge/Worker issue
  does not cause an unnecessary backend rollback. If `FILEORA_HEALTH_URL` is not
  set, the script derives `${FILEORA_PUBLIC_URL}/health`. Only `https://` URLs
  without embedded credentials are accepted.
- The target deploy must be rollback-eligible: a previous successful deploy,
  same runtime, with its build artifact still retained. Free web service build
  artifacts expire 7 days after creation; Hobby workspaces retain the 5 most
  recent builds plus the live build.
- No other Render deploy should be in progress, and auto-deploy should not race
  the script (see the note below).

### Run it

PowerShell:

```powershell
$env:RENDER_API_KEY = "<read from your secret store; do not commit>"
$env:RENDER_SERVICE_ID = "srv-..."
$env:FILEORA_HEALTH_URL = "https://<service>.onrender.com/health"

python scripts\deploy.py
# Deploy a specific commit and clear the build cache:
python scripts\deploy.py --commit <7-40-char-sha> --clear-cache
```

bash:

```bash
export RENDER_API_KEY="..."          # from a protected env file/secret store
export RENDER_SERVICE_ID="srv-..."
export FILEORA_HEALTH_URL="https://<service>.onrender.com/health"
python scripts/deploy.py
```

Exit codes:

| Code | Meaning |
| --- | --- |
| `0` | New deploy is live and `/health` passed. |
| `1` | Deploy failed, timed out, was rolled back, or remained unhealthy. |
| `2` | Missing/invalid configuration (service ID, health URL, commit SHA, or API key). |

Tuning options: `--deploy-timeout`, `--deploy-poll-interval`, `--health-timeout`,
`--health-interval`, `--rollback-timeout`, `--rollback-health-timeout`,
`--request-timeout`.

### Auto-deploy vs. scripted deploy

The Render service's existing auto-deploy setting is intentionally unchanged.
Choose one release path per change:

- **Render auto-deploy (current default):** Render's health check gate protects
  against startup failures automatically; use the manual rollback runbook below
  for post-live regressions, or run `scripts/deploy.py` only when needed.
- **Scripted release:** disable auto-deploy for the service in Render Dashboard
  → Settings → Auto-Deploy, merge the change, then run `scripts/deploy.py`. This
  gives you automatic rollback after a live health failure. Do not run it while
  another deploy is already building/updating.

## Pre-deploy checklist

1. Run the test suite: `python -m pytest tests -q` (expect the known unrelated
   silver-palette regression until it is fixed); run the Cloudflare build if the
   frontend changed (`npm.cmd run build` in `cloudflare/`).
2. Take a fresh verified database backup before schema migrations or risky
   releases: `python scripts/backup.py --output-dir <private-dir> --keep 14`.
3. Note the current live deploy ID and commit from the Render Dashboard or API;
   confirm it is healthy before deploying.
4. Deploy one component at a time during low traffic. For coordinated frontend
   and backend changes, deploy backend first and verify `/health` and API smoke
   checks before publishing the frontend.
5. After deploying, confirm `GET /health` returns `200` and the exact JSON
   contract, then smoke-test login, `/api/tools`, `/api/session`, a tool page
   and (without charging a real card) the billing status endpoint.

## Manual rollback runbook

Use this when a deploy is already live and misbehaving, when the Render
dashboard/build pipeline was used, or when automatic rollback needs manual
completion.

### 1. Contain the incident

- If the bad commit is on the deployed branch, disable **Auto-Deploy** for the
  Render service first (Settings → Auto-Deploy → Off), otherwise the next push
  could redeploy the bad code.
- If the problem affects payments, set `ENABLE_PAYMENTS=false` in Render and
  allow the service to restart if appropriate; never expose or rotate keys in
  logs.
- If data is being corrupted, stop writes by blocking traffic at the proxy or
  pausing the service before restoring a backup.

### 2. Roll back the Render backend

**Render Dashboard (recommended):**

1. Open the `fileora` service → **Deploys**.
2. Find the last known-good successful deploy and click **Rollback** → confirm.
3. Dashboard rollback creates a new deploy from that build artifact and
   disables automatic deploys. Wait for the rollback deploy to become **Live**.
4. Skip to [Post-rollback verification](#post-rollback-verification).

**Render API (PowerShell):**

```powershell
$headers = @{ Authorization = "Bearer $env:RENDER_API_KEY" }
$service = $env:RENDER_SERVICE_ID

# List recent deploys and find the last known-good deploy ID.
Invoke-RestMethod -Headers $headers `
  -Uri "https://api.render.com/v1/services/$service/deploys?limit=20"

# Roll back to that deploy. The API returns the new rollback deploy.
Invoke-RestMethod -Method Post -Headers $headers `
  -ContentType "application/json" `
  -Uri "https://api.render.com/v1/services/$service/rollback" `
  -Body (@{ deployId = "dep-..." } | ConvertTo-Json)
```

**Render API (bash):**

```bash
curl -sS -H "Authorization: Bearer $RENDER_API_KEY" \
  "https://api.render.com/v1/services/$RENDER_SERVICE_ID/deploys?limit=20"
curl -sS -X POST -H "Authorization: Bearer $RENDER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"deployId":"dep-..."}' \
  "https://api.render.com/v1/services/$RENDER_SERVICE_ID/rollback"
```

Render's API rollback does **not** disable auto-deploy (unlike Dashboard
rollback), so turn auto-deploy off manually if the bad commit is still on the
branch. Poll the returned deploy ID (or the deploy list) until its status is
`live`, then verify health.

### 3. Fix the source branch

Rollback reuses an older build artifact; it does not change Git. Revert the bad
commit (or prepare a corrected commit) so the branch matches the intended good
version. Re-enable auto-deploy only after the fix is tested and deployed.

### 4. Roll back the database only if needed

Application rollback and database rollback are separate. The schema changes
added so far are additive and ignored by older code, so code rollback usually
does not require restoring data. If a migration or bad data change corrupted
state:

1. Read [docs/BACKUPS.md](BACKUPS.md) first.
2. Stop writers / block traffic, verify the chosen backup with
   `python scripts/restore.py <backup> --dry-run`.
3. Run `python scripts/restore.py <backup> --yes` (it takes a pre-restore
   safety backup automatically and commits transactionally).
4. Restart/verify the app and note that writes after the backup timestamp are
   lost.

### 5. Roll back the Cloudflare frontend separately if it is the cause

A backend rollback does **not** require a Cloudflare rollback: the Worker proxies
to the Render service's current live deploy.

Workers (Static Assets/Worker deployment):

```powershell
cd C:\fileora\cloudflare
npx.cmd wrangler deployments list
npx.cmd wrangler rollback <version-id> -y -m "Rollback bad frontend release"
```

Cloudflare Pages (`fileora-1ki`): Dashboard → Workers & Pages → project →
Deployments → three-dot menu on the last known-good production deployment →
**Rollback to this deployment** → confirm. Preview deployments and deleted
deployments older than 30 days are not valid targets.

If a frontend and backend contract changed together, roll back both and verify
the paired version.

### 6. Post-rollback verification

1. Check `/health` directly on Render and through the public/Cloudflare origin:
   HTTP `200`, `{"ok": true, "service": "fileora", "database": "ok"}`.
2. Confirm `X-Request-ID` is present and error responses no longer spike in
   logs.
3. Smoke-test without creating real charges: `/`, `/pricing`, login page,
   `/api/tools`, `/api/session`, an authenticated dashboard/job history, and a
   guest tool page if applicable.
4. Inspect recent Render logs for a new deploy ID and no repeated unhandled
   exceptions.
5. Record the incident: deploy IDs, commit SHAs, rollback target, health results,
   whether a database restore or payment disable was used, and any data loss
   window.

## Limitations and notes

- `scripts/deploy.py` is an explicit release/operations tool. It does not run
  automatically on push or watch Dashboard-triggered deploys; the Render
  platform health gate covers startup failures on the existing auto-deploy path.
- If `/health` fails because of a shared database outage, network failure or
  proxy problem rather than the new code, rollback cannot fix the root cause.
  The script still attempts rollback as configured, rechecks health and exits
  non-zero when the rollback deploy is also unhealthy.
- Render free web services have an ephemeral filesystem; files under
  `FILEORA_UPLOAD_ROOT` are lost on any deploy or rollback by design. Durable
  state is the database, covered by [docs/BACKUPS.md](BACKUPS.md).
- Rollback eligibility depends on Render retaining the target build artifact;
  very old deploys (or free builds older than 7 days) may not be rollback
  targets. The Git revert + redeploy path remains available.

## Scaling, load balancing and Phase 5 notes

See [docs/SCALING.md](SCALING.md) for the architecture constraints of the
single-instance Render free deployment, what already supports horizontal
scaling (stateless request handling, database-backed job queue, idempotency
keys, circuit breaker, dead-letter requeue), and which pieces would require a
paid service (shared Redis cache, multi-instance minimum, managed queue).
