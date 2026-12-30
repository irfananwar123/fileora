import type { Metadata } from "next";
import { ArrowRight, Code2, Lock, ShieldCheck, Zap } from "lucide-react";

export const metadata: Metadata = {
  title: "API",
  description: "File to PDF Studio API: session, tools, jobs, downloads and verified billing webhooks.",
};

const ENDPOINTS = [
  { method: "GET", path: "/api/tools", note: "Public tool catalogue and categories." },
  { method: "GET", path: "/api/session", note: "Signed-in user, CSRF token and plan entitlements." },
  { method: "POST", path: "/api/jobs", note: "Multipart upload: tool_id, options JSON, files. Returns 202 with a job id." },
  { method: "GET", path: "/api/jobs/<id>", note: "Status, progress, message, download_url and output name." },
  { method: "GET", path: "/api/jobs/<id>/download", note: "Signed-in owner (or admin) downloads the finished file." },
  { method: "POST", path: "/api/jobs/<id>/cancel", note: "Cancel a queued job or request cancellation while processing." },
  { method: "GET", path: "/api/me/jobs", note: "Paginated history for the signed-in user." },
  { method: "GET", path: "/api/me/stats", note: "Totals for the dashboard: jobs, bytes in/out, active tasks." },
  { method: "POST", path: "/api/billing/checkout", note: "Returns a configured payment link, or 503 when billing is offline." },
  { method: "POST", path: "/api/webhooks/billing", note: "Stripe / Razorpay webhook - HMAC signature verified, CSRF exempt." },
  { method: "GET", path: "/health", note: "Service + database health for uptime checks." },
];

export default function ApiDocsPage() {
  return (
    <>
      <section className="hero" style={{ paddingBottom: 0 }}>
        <div className="shell">
          <div className="section-head__copy">
            <span className="eyebrow eyebrow--lime">
              <Code2 size={12} aria-hidden="true" /> API
            </span>
            <h1 className="section-title">Small, boring, predictable API.</h1>
            <p className="section-sub">
              Session-cookie auth, CSRF on every write, JSON everywhere and verified billing webhooks. The same API
              the Studio itself uses.
            </p>
          </div>
        </div>
      </section>

      <section className="section section--tight">
        <div className="shell" style={{ display: "grid", gap: 20 }}>
          <div className="history-card">
            <div className="history-card__head">
              <span className="history-card__title">
                <ShieldCheck size={15} aria-hidden="true" /> Authentication
              </span>
              <span className="badge">Cookie + CSRF</span>
            </div>
            <div className="panel__body">
              <ol className="api-steps">
                <li>Sign in with a normal form POST to <code>/login</code> - the session cookie is HttpOnly.</li>
                <li>Read <code>csrfToken</code> from <code>GET /api/session</code>.</li>
                <li>Send it back as <code>X-CSRF-Token</code> on every POST / PUT / PATCH / DELETE.</li>
              </ol>
              <pre className="api-code">{`curl -c jar.txt -b jar.txt https://your-host/api/session
# => {"user": {...}, "csrfToken": "...", "plan": {...}}

curl -b jar.txt -H "X-CSRF-Token: <token>" \\
  -F "tool_id=merge-pdf" -F 'options={"pages":"1-2"}' \\
  -F "files=@one.pdf" -F "files=@two.pdf" \\
  https://your-host/api/jobs
# => 202 {"id": "...", "status": "QUEUED", "progress": 15}`}</pre>
            </div>
          </div>

          <div className="history-card">
            <div className="history-card__head">
              <span className="history-card__title">
                <Zap size={15} aria-hidden="true" /> Endpoints
              </span>
              <span className="badge">JSON · multipart</span>
            </div>
            <div className="api-endpoints">
              {ENDPOINTS.map((endpoint) => (
                <div className="api-endpoint" key={`${endpoint.method}-${endpoint.path}`}>
                  <span className={`api-method api-method--${endpoint.method.toLowerCase()}`}>{endpoint.method}</span>
                  <code>{endpoint.path}</code>
                  <span className="api-note">{endpoint.note}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="history-card">
            <div className="history-card__head">
              <span className="history-card__title">
                <Lock size={15} aria-hidden="true" /> Limits &amp; webhooks
              </span>
              <span className="badge">Plan aware</span>
            </div>
            <div className="panel__body" style={{ display: "grid", gap: 12 }}>
              <p className="field-hint" style={{ fontSize: 13 }}>
                Cloud jobs return <code>413</code> when a file exceeds the plan size and <code>429</code> when the
                daily task quota is used up, with an <code>upgrade</code> object describing the limit. Failed jobs
                never consume quota.
              </p>
              <p className="field-hint" style={{ fontSize: 13 }}>
                Billing updates only arrive through <code>POST /api/webhooks/billing</code>. Stripe is verified with
                the <code>Stripe-Signature</code> HMAC (5-minute window) and Razorpay with
                <code> X-Razorpay-Signature</code>; unsigned or stale requests are rejected with <code>400</code>.
              </p>
              <a className="btn btn--small" href="/pricing">
                See plans <ArrowRight size={14} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
