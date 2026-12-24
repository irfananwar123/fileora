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
3. Keep the browser on the Cloudflare origin and proxy to the existing Render
   backend (`https://fileora-backend.onrender.com`). Flask session cookies stay
   first-party to the Cloudflare host, and no CORS changes are needed.

OpenNext Cloudflare is not used. It transforms the Next.js build into a Worker
runtime for server rendering, which this statically exported app does not need
and which would add a larger compatibility surface without adding functionality.

## Files

| File | Purpose |
| --- | --- |
| `wrangler.jsonc` | Worker config: static assets binding, `run_worker_first` routes, `BACKEND_ORIGIN`, guest tool allowlist |
| `src/worker.mjs` | Reverse proxy, CSRF-origin rewrite, cookie preservation, guest gate for locked tool pages |
| `build.mjs` | Builds the Next static export with `CLOUDFLARE_BUILD=1`, copies backend static assets, writes `dist/_headers`, validates output |
| `static-headers.mjs` | Shared static asset security-header definitions used by `build.mjs` |
| `validate-config.mjs` | Validates `GUEST_TOOL_IDS` parity across Flask, web, Wrangler, and Worker |
| `package.json` / `package-lock.json` | `wrangler` 4.177.0 tooling only (no runtime dependencies) |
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
| `/api/*`, `/api` | Worker proxy -> Render | Streaming request/response bodies; `Set-Cookie` preserved; `Origin` rewritten only when it matches the Cloudflare origin |
| `/login`, `/register`, `/logout`, `/dashboard`, `/admin`, `/health` | Worker proxy -> Render | Flask templates, CSRF tokens, cookies and redirects unchanged |
| `/static/css/*`, `/static/js/*` | Worker proxy -> Render | Used by Flask-rendered pages |
| `/static/assets/*`, `/static/samples/*`, `/static/studio/*` | Static Assets | Copied from `fileora/static` during the Cloudflare build (PDF.js worker, fonts/cmaps, Tesseract, samples) |
| Other paths | Static Assets | Worker fallback only when no asset matches (404 handling via `404.html`) |

No Cashfree keys, `ENABLE_PAYMENTS`, webhook settings, database credentials, or
billing logic live in this directory. Billing requests are proxied to Render,
where payment behavior remains under Render's existing configuration.

## Prerequisites

- Node.js 20+ (tested with Node 26.13.0) and npm
- Cloudflare account with Workers enabled
- Existing Render backend reachable at `BACKEND_ORIGIN`
- For commands below, run from `C:\fileora` (Windows PowerShell: use `npm.cmd`
  if `npm` is blocked by execution policy)

## Security configuration and behavior

- The Worker requires the shared `CLOUDFLARE_PROXY_SECRET` (at least 32 bytes) for proxied requests. Configure the same secret as a Render environment variable and as a Cloudflare Worker secret:
  `npx wrangler secret put CLOUDFLARE_PROXY_SECRET`
- Optional `CLOUDFLARE_CLIENT_IP_MAX_AGE_SECONDS` (default `120`) controls how old a signed client IP may be.
- The Worker strips client-supplied forwarding headers and signs the Cloudflare-verified client IP with HMAC-SHA256; Flask trusts only a valid signature. Direct Render requests keep the direct peer IP.
- API/private routes and PDF downloads are `private, no-store, max-age=0`. Locked tool pages are gated across `.txt`, nested RSC payloads, encoded paths, case variants, and trailing slashes.
- Upstream requests have bounded timeouts; only idempotent `GET`/`HEAD` are retried on transient network errors and retryable statuses. `POST`, checkout, upload, and webhook requests are never retried.
- Upload bodies are bounded. Declared `Content-Length` is checked before forwarding; chunked request bodies are read and bounded before the upstream request is created.
- Static assets and Worker responses include the standard security headers, including HSTS.
- `GUEST_TOOL_IDS` parity across `fileora/tools.py`, `web/lib/tools.ts`, `cloudflare/wrangler.jsonc`, and `cloudflare/src/worker.mjs` is validated by `node validate-config.mjs` and during `npm run build`.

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

`npm run dev` overrides `BACKEND_ORIGIN` to `http://127.0.0.1:5000`. To preview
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
Keep `BACKEND_ORIGIN` pointing to the existing Render service.

## Caveats and follow-ups

- **Rate limits and audit logs on Render:** with the signed client-IP path
  active, per-IP limits use the HMAC-verified client IP; direct Render requests
  keep the direct peer IP. Without the shared secret, proxied requests fail
  closed and direct Render behavior is unchanged.
- **Render cold starts:** if the Render service spins down, the first request
  through the Worker may be slower or fail with 502/503 until Render wakes.
- **Upload sizing:** the Worker enforces the configured request byte limit
  (default 60 MB) before forwarding; declared `Content-Length` is checked
  first, and chunked request bodies are read and bounded before the upstream
  request is created. The backend's own `MAX_CONTENT_LENGTH` still applies.
- **Guest tool allowlist duplication:** `GUEST_TOOL_IDS` is validated across
  `fileora/tools.py`, `web/lib/tools.ts`, `cloudflare/wrangler.jsonc`, and
  `cloudflare/src/worker.mjs`. Locked pages are gated in the Worker (with a
  HEAD existence check against static assets); `/api/jobs` authorization and
  job processing remain enforced by Flask.
- **Origin rewriting:** the Worker rewrites `Origin` to the Render origin only
  when it exactly matches the incoming Cloudflare origin. Cross-site origins are
  forwarded unchanged and rejected by Flask's CSRF check. Client-supplied
  `Forwarded` / `X-Forwarded-*` headers are stripped before proxying.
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
