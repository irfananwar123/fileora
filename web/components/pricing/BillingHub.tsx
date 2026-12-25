"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Clock3, Crown, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { COMPARISON_ROWS, PLAN_TIERS, type PlanTier } from "@/lib/plans/ui";
import { mobileFetch } from "@/lib/client/mobileAuth";

function formatLimit(value: number | null, suffix: string) {
  return value === null ? `Unlimited ${suffix}` : `${value} ${suffix}`;
}

type BillingOrder = { order_id: string; plan: string; amount_paise: number; currency: string; status: string; created_at: string; paid_at?: string | null };

export default function BillingHub() {
  const { account, plan, refreshAccount } = useStudio() as any;
  const [currency, setCurrency] = useState<"USD" | "INR">("INR");
  const [compareOpen, setCompareOpen] = useState(true);
  const [simTier, setSimTier] = useState<PlanTier>((plan.planTier as PlanTier) || "FREE");
  const [orders, setOrders] = useState<BillingOrder[]>([]);
  const isAdmin = Boolean(account?.role === "admin");
  const adsEnabled = !(plan.effective === "PRO" || isAdmin);

  useEffect(() => {
    if (!account) { setOrders([]); return; }
    mobileFetch("/api/billing/orders", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setOrders(Array.isArray(d?.orders) ? d.orders : []))
      .catch(() => setOrders([]));
  }, [account?.id]);

  async function applySim(next: PlanTier | "") {
    setSimTier((next || "FREE") as PlanTier);
    try {
      await mobileFetch("/api/admin/simulate-tier", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": (window as any).__CSRF__ || "" },
        body: JSON.stringify({ planTier: next }),
      });
      await refreshAccount?.();
    } catch {}
  }

  async function startCheckout(planTier: PlanTier) {
    if (!plan.paymentsEnabled) return;
    const res = await mobileFetch("/api/billing/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "cashfree", planTier }),
    });
    const data = await res.json().catch(() => ({} as any));
    if (!res.ok) throw new Error((data as any).error || "Checkout could not start.");
    if ((data as any).url) window.location.href = (data as any).url;
  }

  async function cancelRenewal() {
    const res = await mobileFetch("/api/billing/cancel-renewal", { method: "POST", headers: { "Content-Type": "application/json" } });
    const data = await res.json().catch(() => ({} as any));
    alert((data as any).message || (data as any).error || "Done.");
  }

  const effectiveTier: PlanTier = (plan.planTier as PlanTier) || (plan.effective === "PRO" ? "PRO_10" : "FREE");
  const activeTier = isAdmin ? simTier : effectiveTier;
  const activePlan = PLAN_TIERS.find((p) => p.id === activeTier) ?? PLAN_TIERS[0];

  const usage = useMemo(() => {
    const used = plan.dailyTasks === null ? 0 : Math.max(0, plan.dailyTasks - (plan.remaining ?? 0));
    const dailyPct = plan.dailyTasks === null ? 100 : Math.min(100, Math.round((used / Math.max(1, plan.dailyTasks)) * 100));
    return { used, dailyPct };
  }, [plan.dailyTasks, plan.remaining]);

  return (
    <div className="billing-hub">
      {isAdmin ? (
        <div className="billing-sim" aria-label="Admin tier preview simulator">
          <div>
            <strong>Admin tier preview (UI only)</strong>
            <p>Simulate how tier-gated UI looks. This does not change server entitlements or payments.</p>
          </div>
          <div className="billing-sim__controls">
            {PLAN_TIERS.map((t) => (
              <button key={t.id} type="button" className={`chip ${simTier === t.id ? "is-active" : ""}`} onClick={() => void applySim(t.id)}>
                {t.priceLabel} {t.name}
              </button>
            ))}
            <button type="button" className="chip" onClick={() => void applySim("")}>Reset</button>
          </div>
        </div>
      ) : null}

      <div className="billing-grid">
        <section className="panel billing-card">
          <div className="panel__head">
            <span className="panel__title"><Crown size={16} /> Live subscription</span>
            <span className={`billing-status ${plan.effective === "PRO" ? "is-active" : ""}`}>
              {plan.effective === "PRO" ? "Active (server-verified)" : "Free (server-verified)"}
            </span>
          </div>
          <div className="panel__body">
            <div className="billing-planline">
              <div>
                <div className="billing-planline__name">{plan.planName || (plan.effective === "PRO" ? "Pro" : "Free")} plan</div>
                <div className="billing-planline__sub">
                  {account ? account.email : "Sign in to see your account"} · {plan.planTier || (plan.effective === "PRO" ? "PRO_10" : "FREE")} · {plan.paymentsEnabled ? "Payments enabled" : "Payments launching soon (Cashfree)"}
                </div>
              </div>
              <div className="billing-countdown">
                <Clock3 size={18} />
                <div>
                  <strong>{plan.currentPeriodEnd ? `Ends: ${new Date(plan.currentPeriodEnd).toLocaleString()}` : (plan.effective === "PRO" ? "30-day cycle" : "No active subscription")}</strong>
                  <span>{plan.currentPeriodEnd ? `Status: ${plan.subscriptionStatus || "ACTIVE"} · auto-reverts to Free after expiry.` : (plan.effective === "PRO" ? "Auto-expiry/revert is enforced server-side when billing is active." : "You’ll revert/stay on Free limits automatically.")}</span>
                </div>
              </div>
            </div>

            <div className="billing-meters">
              <div className="billing-meter">
                <div className="billing-meter__row"><span>Daily server tasks</span><strong>{plan.dailyTasks === null ? "Unlimited" : `${usage.used}/${plan.dailyTasks}`}</strong></div>
                <div className="billing-meter__bar"><span style={{ width: `${plan.dailyTasks === null ? 100 : usage.dailyPct}%` }} /></div>
              </div>
              <div className="billing-meter">
                <div className="billing-meter__row"><span>Max file size</span><strong>{plan.maxFileMb} MB</strong></div>
                <div className="billing-meter__bar"><span style={{ width: `${Math.min(100, (plan.maxFileMb / 500) * 100)}%` }} /></div>
              </div>
              <div className="billing-meter">
                <div className="billing-meter__row"><span>Batch / history</span><strong>{plan.batch} files · {formatLimit(plan.historyDays, "days history")}</strong></div>
                <div className="billing-meter__bar"><span style={{ width: `${Math.min(100, (plan.batch / 50) * 100)}%` }} /></div>
              </div>
              <div className="billing-meter">
                <div className="billing-meter__row"><span>Ads</span><strong>{adsEnabled ? "Shown on Free" : "Ad-free"}</strong></div>
                <div className="billing-meter__bar"><span style={{ width: adsEnabled ? "35%" : "100%" }} /></div>
              </div>
            </div>

            <div className="billing-note">
              <ShieldCheck size={16} />
              <span>Plan limits shown here come from the current server session. New tier checkout is disabled until payments launch.</span>
            </div>
          </div>
        </section>

        <section className="panel billing-card">
          <div className="panel__head">
            <span className="panel__title"><Sparkles size={16} /> Selected tier preview</span>
            <span className="panel__sub">{isAdmin ? "Admin simulator" : "Your current tier"}</span>
          </div>
          <div className="panel__body">
            <div className="billing-preview">
              <div className="billing-preview__price">{activePlan.priceLabel}<small>/mo</small></div>
              <div className="billing-preview__name">{activePlan.name}</div>
              <p>{activePlan.idealFor}. {activePlan.limits[0]}.</p>
              <ul className="billing-preview__list">
                {activePlan.unlocks.slice(0, 5).map((item) => <li key={item}><Check size={14} /> {item}</li>)}
              </ul>
              <button type="button" className="btn btn--primary" disabled>
                <Lock size={14} /> Launching soon (Cashfree)
              </button>
            </div>
          </div>
        </section>
      </div>

      <div className="billing-toolbar">
        <div>
          <span className="eyebrow eyebrow--violet">4-tier pricing matrix</span>
          <h2 className="section-title" id="billing-plans-heading">Choose the right power level.</h2>
        </div>
        <div className="billing-currency" aria-label="Currency display">
          <button type="button" className={`chip ${currency === "USD" ? "is-active" : ""}`} onClick={() => setCurrency("USD")}>USD $</button>
          <button type="button" className={`chip ${currency === "INR" ? "is-active" : ""}`} onClick={() => setCurrency("INR")}>INR ₹</button>
        </div>
      </div>

      <div className="billing-tiers">
        {PLAN_TIERS.map((tier) => (
          <article key={tier.id} className={`billing-tier ${tier.featured ? "is-featured" : ""} ${tier.power ? "is-power" : ""}`}>
            {tier.featured ? <div className="billing-tier__pill">Most Popular (Plus ₹449)</div> : null}
            {tier.power ? <div className="billing-tier__pill billing-tier__pill--power">Maximum Power (Pro ₹999)</div> : null}
            <div className="billing-tier__head">
              <div>
                <div className="billing-tier__name">{tier.name}</div>
                <div className="billing-tier__ideal">{tier.idealFor}</div>
              </div>
              <div className="billing-tier__price">
                <strong>{currency === "USD" ? tier.priceLabel : tier.inrLabel}</strong>
                <span>{tier.id === "FREE" ? "forever" : "/ 30 days"}</span>
              </div>
            </div>
            <ul className="billing-tier__list">
              {tier.limits.map((item) => <li key={item}><Check size={14} /> {item}</li>)}
            </ul>
            <div className="billing-tier__unlocks">
              {tier.unlocks.slice(0, 4).map((item) => <span key={item}>{item}</span>)}
            </div>
            <button
              type="button"
              className="btn btn--primary billing-tier__cta"
              disabled={tier.id === "FREE" || !plan.paymentsEnabled || tier.id === activeTier}
              onClick={() => { void startCheckout(tier.id).catch(() => {}); }}
            >
              {tier.id === activeTier ? "Current plan" : tier.id === "FREE" ? "Free plan" : (plan.paymentsEnabled ? `Choose ${tier.name}` : "Launching soon (Cashfree)")}
            </button>
          </article>
        ))}
      </div>

      <section className="panel billing-compare">
        <button type="button" className="billing-compare__toggle" onClick={() => setCompareOpen((v) => !v)}>
          <span>Compare features</span>
          <span>{compareOpen ? "Hide" : "Show"}</span>
        </button>
        {compareOpen ? (
          <div className="billing-compare__tablewrap">
            <table className="billing-compare__table">
              <thead>
                <tr><th>Feature</th>{PLAN_TIERS.map((t) => <th key={t.id}>{t.name} ({t.priceLabel})</th>)}</tr>
              </thead>
              <tbody>
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.label}>
                    <td><span className="billing-compare__group">{row.group}</span>{row.label}</td>
                    {row.values.map((v, i) => <td key={i}>{v}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="panel">
        <div className="panel__head">
          <span className="panel__title">Manage subscription</span>
          <span className="panel__sub">Upgrade / downgrade / renewal</span>
        </div>
        <div className="panel__body" style={{ display: "grid", gap: 12 }}>
          <p style={{ color: "#666", margin: 0 }}>One-time plans (30 days): buy any tier anytime (server verifies payment before activation). No auto-renew is charged. To renew or upgrade, purchase again. If you don’t renew, your plan automatically reverts to Free at period end.</p>
          <p style={{ color: "#666", margin: 0 }}><strong>Auto-renew:</strong> {plan.autoRenew ? "On (subscription mode)" : "Off (one-time purchase)"} {plan.cancelAtPeriodEnd ? "· Cancellation requested" : ""}</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn btn--secondary" onClick={() => void cancelRenewal()} disabled={!account}>Cancel auto-renew</button>
            <a className="btn btn--secondary" href="/pricing">View plans</a>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel__head">
          <span className="panel__title">Invoices / receipts</span>
          <span className="panel__sub">{account ? "Your payment history" : "Sign in to view"}</span>
        </div>
        <div className="panel__body">
          {!account ? (
            <p style={{ color: "#666" }}>Sign in to see invoices and download receipts.</p>
          ) : orders.length === 0 ? (
            <p style={{ color: "#666" }}>No invoices yet. When a paid order is verified, its receipt will appear here.</p>
          ) : (
            <div className="billing-compare__tablewrap">
              <table className="billing-compare__table">
                <thead><tr><th>Date</th><th>Plan</th><th>Amount</th><th>Status</th><th>Receipt</th></tr></thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.order_id}>
                      <td>{new Date(o.paid_at || o.created_at).toLocaleString()}</td>
                      <td>{o.plan}</td>
                      <td>{o.currency} {(o.amount_paise / 100).toFixed(2)}</td>
                      <td>{o.status}</td>
                      <td>{o.status === "PAID" ? <a className="text-link" href={`/api/billing/orders/${encodeURIComponent(o.order_id)}/receipt`}>Download PDF</a> : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
