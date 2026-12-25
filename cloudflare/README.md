# Fileora Cloudflare frontend (second deployment)

This directory contains an isolated Cloudflare Workers deployment for the
existing Fileora Studio frontend. It does **not** change the Render deployment,
the Flask backend, Cashfree configuration, the production database, or the
Grocery Store project.

## Why this approach

The Next.js app (`web/`) is a static export (`output: "export"`) with no
server-only Next.js features (no route handlers, server actions, `next/headers`,
cookies/headers reads, or server-side rendering). The safest Cloudflare option is
therefore:

1. Serve the root-relative static export from **Cloudflare Workers Static
   Assets**.
2. Use a small **Worker reverse proxy** for the Flask routes that still need a
   server: `/api/*`, `/login`, `/register`, `/logout`, `/dashboard`, `/admin`,
   `/health`, and the legacy `/static/css/*`, `/static/js/*` assets used by the
   Flask login/admin templates.
3. Keep the browser on the Cloudflare origin and proxy to both Render
   backends. The NEW backend (`https://fileora-backend-4sw7.onrender.com`) is
   primary and the OLD backend (`https://fileora-backend.onrender.com`) is the
   backup. Both URLs and the 90-second timeout live in
   `web/lib/client/backendConfig.json`, shared by the Worker and frontend.
   Flask session cookies stay first-party to the Cloudflare host, and no CORS
   changes are needed for normal website requests.

OpenNext Cloudflare is not used. It transforms the Next.js build into a Worker
runtime for server rendering, which this statically exported app does not need
and which would add a larger compatibility surface without adding functionality.

## Files

| File | Purpose |
| --- | --- |
| `wrangler.jsonc` | Worker config: static assets binding, `run_worker_first` routes, guest tool allowlist |
| `src/backend-config.mjs` | Re-exports the shared backend list/timeout from `web/lib/client/backendConfig.json` |
| `src/worker.mjs` | Reverse proxy with backend failover, CSRF-origin rewrite, cookie preservation, guest gate for locked tool pages |
| `build.mjs` | Builds the Next static export with `CLOUDFLARE_BUILD=1`, copies backend static assets, writes `dist/_headers`, validates output |
| `pages.mjs` | Emits the self-contained Pages advanced-mode artifacts: `dist/_worker.js` (esbuild bundle of `src/worker.mjs`) and `dist/_routes.json` |
| `static-headers.mjs` | Shared static asset security-header definitions used by `build.mjs` |
| `validate-config.mjs` | Validates `GUEST_TOOL_IDS` parity across Flask, web, Wrangler, and Worker |
| `package.json` / `package-lock.json` | `wrangler` 4.177.0 and `esbuild` 0.28.2 dev tooling (no runtime dependencies) |
| `web/next.config.mjs` | Added `CLOUDFLARE_BUILD=1` check so only the Cloudflare build drops the Render `/static/studio_app` asset prefix. Default/Render and Android builds are unchanged. |

`fileora/static/studio_app` (Render's committed export) and `render.yaml` are
untouched. `cloudflare/dist`, `cloudflare/node_modules`, and
`cloudflare/.wrangler` are ignored build artifacts.

## Routing behavior

| Path | Handled by | Notes |
| --- | --- | --- |
| `/`, `/tools`, `/pricing`, `/workflows`, `/api-docs`, `/404` | Static Assets | Root-relative `/_next/static/...` assets, immutable caching via `_headers` |
| `/tools/<id>` (guest allowlist: `merge-pdf`, `split-pdf`, `compress-pdf`) | Static Assets | Public pages, same as Render |
| `/tools/<id>` (other known tools) | Worker gate -> Static Assets | Redirects guests to `/login?next=...&locked=1`; unknown tools return 404 |
| `/api/*`, `/api` | Worker proxy -> primary/backup Render | Streaming responses; replayable uploads; `Set-Cookie` preserved; `Origin` rewritten only when it matches the Cloudflare origin |
| `/login`, `/register`, `/logout`, `/dashboard`, `/admin`, `/health` | Worker proxy -> primary/backup Render | Flask templates, CSRF tokens, cookies and redirects unchanged |
| `/static/css/*`, `/static/js/*` | Worker proxy -> Render | Used by Flask-rendered pages |
| `/static/assets/*`, `/static/samples/*`, `/static/studio/*` | Static Assets | Copied from `fileora/static` during the Cloudflare build (PDF.js worker, fonts/cmaps, Tesseract, samples) |
| Other paths | Static Assets | Worker fallback only when no asset matches (404 handling via `404.html`) |

No Cashfree keys, `ENABLE_PAYMENTS`, webhook settings, database credentials, or
billing logic live in this directory. Billing requests are proxied to Render,
where payment behavior remains under Render's existing configuration.

## Prerequisites

- Node.js 20+ (tested with Node 26.13.0) and npm
- Cloudflare account with Workers enabled
- Existing Render backend(s) reachable; override the defaults with Worker `BACKEND_ORIGINS` (comma-separated or JSON array) or `BACKEND_ORIGIN` (single local/dev backend)
- For commands below, run from `C:\fileora` (Windows PowerShell: use `npm.cmd`
  if `npm` is blocked by execution policy)

## Security configuration and behavior

- The Worker requires the shared `CLOUDFLARE_PROXY_SECRET` (at least 32 bytes) for proxied requests. Configure the same secret as a Render environment variable and as a Cloudflare Worker secret:
  `npx wrangler secret put CLOUDFLARE_PROXY_SECRET`
- Optional `CLOUDFLARE_CLIENT_IP_MAX_AGE_SECONDS` (default `120`) controls how old a signed client IP may be.
- The Worker strips client-supplied forwarding headers and signs the Cloudflare-verified client IP with HMAC-SHA256; Flask trusts only a valid signature. Direct Render requests keep the direct peer IP.
- API/private routes and PDF downloads are `private, no-store, max-age=0`. Locked tool pages are gated across `.txt`, nested RSC payloads, encoded paths, case variants, and trailing slashes.
- Every proxied request is tried against the NEW backend first, then the OLD backup. Failover happens on a network/CORS error, timeout, or HTTP status `>= 500`. Each attempt gets the full `UPSTREAM_TIMEOUT_MS` (default 90 seconds from `backendConfig.json`); slow responses within 90 seconds do not trigger failover. If both fail, JSON APIs and pages return a clear user-facing error (`"Fileora couldn't reach either server..."` or `"Both Fileora servers took too long..."`).
- Redirects (`3xx`) and `4xx` responses are returned to the client without failover, so auth/validation/rate-limit behavior is unchanged.
- Optional `UPSTREAM_RETRIES` (default `0`) retries `GET`/`HEAD` on the same backend before moving on; optional `UPSTREAM_RETRY_DELAY_MS` (default `150`) sets the backoff. `POST` requests are not retried on the same backend, but they do move to the backup on a network/CORS failure, timeout, or `5xx`.
- Upload bodies are bounded. Declared `Content-Length` is checked before forwarding; when failover is active, bodies are buffered up to the limit so the same upload can be replayed to the backup. Chunked request bodies are read and bounded before the upstream request is created. Downloads stream back without buffering, and the timer is cleared once headers arrive so long transfers are not cut off mid-stream.
- Backend CORS (`FILEORA_CORS_ALLOWED_ORIGINS`, plus `FILEORA_PUBLIC_URL` automatically) allows exact configured origins on `/api/*` including server-tool uploads/downloads. The Android WebView origin `https://localhost` is allowed by default. No wildcard and no `Access-Control-Allow-Credentials` are used.
- Static assets and Worker responses include the standard security headers, including HSTS.
- `GUEST_TOOL_IDS` parity across `fileora/tools.py`, `web/lib/tools.ts`, `cloudflare/wrangler.jsonc`, and `cloudflare/src/worker.mjs` is validated by `node validate-config.mjs` and during `npm run build`.

## Cloudflare Pages advanced mode (fileora-1ki.pages.dev)

The same `cloudflare/dist` also targets **Cloudflare Pages advanced mode**.
`build.mjs` bundles the Worker with esbuild and writes:

- `dist/_worker.js` — a self-contained ESM bundle of `src/worker.mjs`
  (no external imports; static requests are forwarded to Pages' `env.ASSETS`).
- `dist/_routes.json` — `{"version":1,"include":["/*"],"exclude":[]}`.

With advanced mode, Pages runs `_worker.js` for **every** request, so routes
that Pages alone would answer with 404 (`/login?next=%2Ftools`,
`/api/session`, and the other server-proxied Flask paths) reach the Worker and
are forwarded to the Render backends. `/_worker.js`, `/_routes.json`, and
`/_headers` are never served from the static bundle (the Worker returns 404
for them).

Deploy the Pages project (requires Cloudflare Pages project name
`fileora-1ki`):

```powershell
cd C:\fileora\cloudflare
npm.cmd run build
npm.cmd run deploy:pages
```

The existing Workers Static Assets deployment (`npm.cmd run deploy`) is
unchanged; the emitted `_worker.js`/`_routes.json` are additionally blocked
from static asset serving by the Worker.

## Build and validate locally

```powershell
cd C:\fileora\cloudflare
npm.cmd ci
npm.cmd run build      # Next build with CLOUDFLARE_BUILD=1 -> cloudflare/dist
npm.cmd run check      # wrangler deploy --dry-run (does not deploy)
```

`build.mjs` refuses to proceed if:

- `web/out/pricing.html` still contains the Render `/static/studio_app/` prefix
- root-relative `/_next/static/` assets are missing
- required runtime files (`static/studio/pdf.worker.min.mjs`,
  `static/studio/tesseract/worker.min.js`, `static/studio/tessdata`,
  `static/studio/pdfjs/standard_fonts`, `static/studio/pdfjs/cmaps`,
  `static/samples/sample.pdf`, `static/assets/logo-mark.svg`, etc.) are missing

The build writes only to `cloudflare/dist` (and the ignored `web/out` /
`web/public/static` build locations). It does **not** update
`fileora/static/studio_app`, so Render's deployed export stays intact.

## Local preview and testing

Point the Worker at a local Flask backend so tests never touch production data:

```powershell
# Terminal 1: local backend on port 5000 with a temporary/dev database
cd C:\fileora
python app.py

# Terminal 2: Worker + static assets on http://127.0.0.1:8787
cd C:\fileora\cloudflare
npm.cmd run dev
```

`npm run dev` overrides `BACKEND_ORIGIN` to `http://127.0.0.1:5000`, which
supplies a single local backend instead of the primary/backup Render list. To preview
against the Render origin without mutating production data, browser-test only
public read-only pages (`/`, `/pricing`, `/tools`, guest tools); sign-in,
PDF jobs, registration, and account actions write to the production database
and should be tested against a local/staging backend instead.

Local verification executed against a temporary SQLite database with
`ENABLE_PAYMENTS=False` (no Cashfree calls) passed:

- Home, pricing/subscription, and tool pages served from Cloudflare Static Assets with root-relative `/_next/static/...` URLs; Next.js chunks immutable-cached
- PDF.js worker, Tesseract worker, sample PDF, and logo asset served from the Cloudflare bundle
- Guest allowlist tool renders; locked tool redirects anonymous guest to `/login?next=...&locked=1`; unknown tool returns 404
- Flask `/login` GET/POST through the Worker: CSRF token extracted, form login succeeds, session cookie stored first-party for the Cloudflare host, redirect to `next` works
- Legacy `/static/css/*` and `/static/js/*` proxied and decoded correctly
- Authenticated `/api/session` (user, CSRF token, `paymentsEnabled: false`), `/dashboard`, and `/health` proxied with session cookie
- Checkout POST with valid CSRF token reaches Render's disabled-payment response; same-origin `Origin` accepted via rewrite; missing token rejected; cross-site `Origin` rejected
- Multipart PDF upload to `/api/jobs` through Worker proxy (HTTP 202), compression job reached `COMPLETED`, relative `download_url` fetched through Worker returned a valid PDF, anonymous download denied
- Logout through proxy clears session and locked tool redirects again

## Deploy (requires explicit approval first)

No deploy, push, or DNS change has been performed. When approved:

```powershell
cd C:\fileora\cloudflare
npm.cmd ci
npm.cmd run build
npm.cmd run check
npx.cmd wrangler login
npm.cmd run deploy
```

For CI/non-interactive deploys, set `CLOUDFLARE_API_TOKEN` (Workers Scripts
permission) and `CLOUDFLARE_ACCOUNT_ID` in the deployment environment only; do
not commit tokens.

After the first deploy, Wrangler prints the Worker URL
(`https://fileora-frontend.<subdomain>.workers.dev`). Confirm:

1. `GET /` and `GET /pricing` return the frontend with `/_next/static/...` URLs and no `/static/studio_app/` prefix.
2. `GET /api/session` returns JSON from Render with `paymentsEnabled: false`.
3. `GET /login` renders the Flask login page (and its `/static/css` / `/static/js` assets load).
4. An anonymous visit to a locked tool (for example `/tools/ai-pdf`) redirects to `/login?next=%2Ftools%2Fai-pdf&locked=1`, while `/tools/merge-pdf` loads publicly.

### Custom domain / DNS

Adding a custom domain is a DNS change and requires separate approval. When
approved, attach the domain as a Workers Custom Domain (or a route) in the
Cloudflare dashboard for the `fileora-frontend` Worker. Use a new hostname such
as `studio.<your-domain>`; do not move or replace the existing Render hostname.
Keep the shared backend list in `web/lib/client/backendConfig.json` pointing to
the NEW Render service first and the OLD service as backup. If a browser calls
the Flask API directly from the custom domain instead of through the Worker,
add that exact origin to Render's `FILEORA_CORS_ALLOWED_ORIGINS` (or set
`FILEORA_PUBLIC_URL` to it).

## Caveats and follow-ups

- **Rate limits and audit logs on Render:** with the signed client-IP path
  active, per-IP limits use the HMAC-verified client IP; direct Render requests
  keep the direct peer IP. Without the shared secret, proxied requests fail
  closed and direct Render behavior is unchanged.
- **Render cold starts:** free Render services can take a long time to wake.
  Each backend is allowed 90 seconds before the Worker moves to the next one;
  the second backend also gets its own 90 seconds. If both are unavailable or
  time out, the Worker returns a clear 502/504 JSON or HTML message.
- **Android / bundled app:** native requests try the same primary/backup list
  through the shared client in `web/lib/client/apiClient.ts`; browser requests
  stay same-origin through the Worker. Backend `FILEORA_CORS_ALLOWED_ORIGINS`
  defaults to `https://localhost` and also includes `FILEORA_PUBLIC_URL`.
  `NEXT_PUBLIC_API_BASE` can still point a dev build at a local backend.
- **Upload sizing:** the Worker enforces the configured request byte limit
  (default 60 MB) before forwarding; declared `Content-Length` is checked
  first, and chunked request bodies are read and bounded before the upstream
  request is created. The backend's own `MAX_CONTENT_LENGTH` still applies.
- **Guest tool allowlist duplication:** `GUEST_TOOL_IDS` is validated across
  `fileora/tools.py`, `web/lib/tools.ts`, `cloudflare/wrangler.jsonc`, and
  `cloudflare/src/worker.mjs`. Locked pages are gated in the Worker (with a
  HEAD existence check against static assets); `/api/jobs` authorization and
  job processing remain enforced by Flask.
- **Origin rewriting:** the Worker rewrites `Origin` to the selected Render
  backend origin only when the incoming `Origin` exactly matches the incoming
  Cloudflare origin. Cross-site origins are forwarded unchanged and rejected by
  Flask's CSRF check. Client-supplied `Forwarded` / `X-Forwarded-*` headers are
  stripped before proxying.
- **Direct Render origin remains reachable:** Render is unchanged, so existing
  Render URLs continue to work. DNS/canonical redirects are out of scope until
  approved.
- **Payments stay on Render and disabled:** `ENABLE_PAYMENTS` remains unset/off
  in Render and no Cashfree credentials are present in the Worker. The
  Cashfree production return URL is built from Render's `FILEORA_PUBLIC_URL`.
  If the public origin later moves to Cloudflare and payments are approved for
  enablement, that URL and Cashfree domain approval must be coordinated
  separately while `/api/webhooks/billing` and all merchant webhook settings
  remain on Render. No such change was made here.
