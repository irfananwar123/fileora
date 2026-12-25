"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Clock3, Crown, Lock, Receipt, ShieldCheck, Sparkles } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { COMPARISON_ROWS, PLAN_TIERS, type PlanTier } from "@/lib/plans/ui";
import { mobileFetch } from "@/lib/client/mobileAuth";
import { startPlanCheckout } from "@/lib/client/billing";

function formatLimit(value: number | null, suffix: string) {
  return value === null ? `Unlimited ${suffix}` : `${value} ${suffix}`;
}

type BillingOrder = {
  order_id: string;
  plan: string;
  amount_paise: number;
  currency: string;
  status: string;
  created_at: string;
  paid_at?: string | null;
};

const TIER_PRICES: Record<string, string> = { FREE: "₹0", STARTER_3: "₹249", PLUS_5: "₹449", PRO_10: "₹999" };

export default function BillingHub() {
  const { account, plan, refreshAccount, nativeApp, openAuth, toast, testOffer } = useStudio() as any;
  const [currency, setCurrency] = useState<"USD" | "INR">("INR");
  const [compareOpen, setCompareOpen] = useState(true);
  const [simTier, setSimTier] = useState<PlanTier>((plan.planTier as PlanTier) || "FREE");
  const [orders, setOrders] = useState<BillingOrder[]>([]);
  const [busyTier, setBusyTier] = useState<string | null>(null);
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

  async function buy(planTier: PlanTier) {
    if (busyTier) return;
    setBusyTier(planTier);
    try {
      const result = await startPlanCheckout({ planTier, nativeApp });
      if (!result.ok) {
        if (result.requiresAuth) {
          if (nativeApp) openAuth();
          else window.location.href = `/login?next=${encodeURIComponent("/billing")}`;
          return;
        }
        toast?.(result.error, "error");
      }
    } catch (e) {
      toast?.(e instanceof Error ? e.message : "Checkout could not be started.", "error");
    } finally {
      setBusyTier(null);
    }
  }

  async function buyTestOffer() {
    if (busyTier || !testOffer?.code) return;
    setBusyTier("TEST_OFFER");
    try {
      const result = await startPlanCheckout({ offerCode: testOffer.code, nativeApp });
      if (!result.ok) {
        if (result.requiresAuth) {
          if (nativeApp) openAuth();
          else window.location.href = `/login?next=${encodeURIComponent("/billing")}`;
          return;
        }
        toast?.(result.error, "error");
      }
    } catch (e) {
      toast?.(e instanceof Error ? e.message : "Checkout could not be started.", "error");
    } finally {
      setBusyTier(null);
    }
  }

  const effectiveTier: PlanTier = (plan.planTier as PlanTier) || (plan.effective === "PRO" ? "PRO_10" : "FREE");
  const activeTier = isAdmin ? simTier : effectiveTier;
  const activePlan = PLAN_TIERS.find((p) => p.id === activeTier) ?? PLAN_TIERS[0];
  const isPaid = effectiveTier !== "FREE";
  const latestPaid = orders.find((o) => o.status === "PAID") || null;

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
                {t.inrLabel} {t.name}
              </button>
            ))}
            <button type="button" className="chip" onClick={() => void applySim("")}>Reset</button>
          </div>
        </div>
      ) : null}

      {testOffer?.eligible ? (
        <section className="panel billing-card" aria-label="Private test offer">
          <div className="panel__head">
            <span className="panel__title"><ShieldCheck size={16} /> Private test purchase</span>
            <span className="panel__sub">Server-restricted</span>
          </div>
          <div className="panel__body">
            <p style={{ marginTop: 0 }}>
              Eligible for a one-time production test: <strong>₹{testOffer.amountInr} Starter</strong> for <strong>{testOffer.durationDays} days</strong>.
              Normal public pricing remains unchanged.
            </p>
            {testOffer.used ? (
              <button type="button" className="btn btn--secondary" disabled>Test offer already used</button>
            ) : !plan.paymentsEnabled ? (
              <button type="button" className="btn btn--secondary" disabled>Checkout unavailable</button>
            ) : (
              <button type="button" className="btn btn--primary" disabled={Boolean(busyTier)} onClick={() => void buyTestOffer()}>
                {busyTier === "TEST_OFFER" ? "Starting checkout..." : `Pay ₹${testOffer.amountInr} (test)` }
              </button>
            )}
            <p className="policy-note" style={{ marginTop: 10 }}>
              This option is only shown to this allowlisted account. It creates a real ₹{testOffer.amountInr} Cashfree order and activates Starter only after verified payment.
            </p>
          </div>
        </section>
      ) : null}

      <div className="billing-grid">
        <section className="panel billing-card" aria-label="Current subscription">
          <div className="panel__head">
            <span className="panel__title"><Crown size={16} /> Current subscription</span>
            <span className={`billing-status ${isPaid ? "is-active" : ""}`}>
              {plan.subscriptionStatus === "ACTIVE" ? "Active" : plan.subscriptionStatus === "EXPIRED" ? "Expired" : isPaid ? "Active" : "Active (Free)"}
            </span>
          </div>
          <div className="panel__body">
            <div className="billing-planline">
              <div>
                <div className="billing-planline__name">{activePlan.name} plan</div>
                <div className="billing-planline__sub">
                  {account ? account.email : "Sign in to see your account"} · {TIER_PRICES[effectiveTier] || "₹0"} / 30 days
                </div>
              </div>
              <div className="billing-countdown">
                <Clock3 size={18} />
                <div>
                  <strong>{isPaid && plan.currentPeriodEnd ? `Ends: ${new Date(plan.currentPeriodEnd).toLocaleString()}` : "No paid renewal"}</strong>
                  <span>{isPaid ? "One-time 30-day plan (no auto-renew). Reverts to Free after expiry unless you buy again." : "Free plan — no paid renewal."}</span>
                </div>
              </div>
            </div>

            <div className="billing-note" style={{ marginTop: 12 }}>
              <ShieldCheck size={16} />
              <span><strong>Current Plan:</strong> {activePlan.name} · <strong>Price:</strong> {TIER_PRICES[effectiveTier] || "₹0"} · <strong>Status:</strong> {plan.subscriptionStatus || (isPaid ? "Active" : "Active")} · <strong>Renewal:</strong> {isPaid ? "No auto-renew (one-time 30-day purchase)" : "No paid renewal"}</span>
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
          </div>
        </section>

        <section className="panel billing-card">
          <div className="panel__head">
            <span className="panel__title"><Sparkles size={16} /> Plan details</span>
            <span className="panel__sub">{isAdmin ? "Admin preview" : "Your account"}</span>
          </div>
          <div className="panel__body">
            <div className="billing-preview">
              <div className="billing-preview__price">{activePlan.inrLabel}<small>/ 30 days</small></div>
              <div className="billing-preview__name">{activePlan.name}</div>
              <p>{activePlan.idealFor}. {activePlan.limits[0]}.</p>
              <ul className="billing-preview__list">
                {activePlan.unlocks.slice(0, 5).map((item) => <li key={item}><Check size={14} /> {item}</li>)}
              </ul>
              {effectiveTier === "FREE" ? (
                <a className="btn btn--primary" href="/pricing">Upgrade plan</a>
              ) : (
                <a className="btn btn--secondary" href="/pricing">View plans / buy again</a>
              )}
            </div>
          </div>
        </section>
      </div>

      <div className="billing-toolbar">
        <div>
          <span className="eyebrow eyebrow--violet">4-tier pricing matrix</span>
          <h2 className="section-title" id="billing-plans-heading">Choose the right plan.</h2>
        </div>
        <div className="billing-currency" aria-label="Currency display">
          <button type="button" className={`chip ${currency === "USD" ? "is-active" : ""}`} onClick={() => setCurrency("USD")}>USD $</button>
          <button type="button" className={`chip ${currency === "INR" ? "is-active" : ""}`} onClick={() => setCurrency("INR")}>INR ₹</button>
        </div>
      </div>

      <div className="billing-tiers">
        {PLAN_TIERS.map((tier) => {
          const current = effectiveTier === tier.id;
          const unavailable = tier.id !== "FREE" && !plan.paymentsEnabled;
          return (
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
              {tier.id === "FREE" ? (
                <a className="btn btn--secondary billing-tier__cta" href="/tools">Use free tools</a>
              ) : current ? (
                <button type="button" className="btn btn--primary billing-tier__cta" disabled>Current plan</button>
              ) : unavailable ? (
                <button type="button" className="btn btn--primary billing-tier__cta" disabled title="Online checkout is currently unavailable">
                  <Lock size={14} /> Checkout unavailable
                </button>
              ) : (
                <button type="button" className="btn btn--primary billing-tier__cta" disabled={Boolean(busyTier)} onClick={() => void buy(tier.id)}>
                  {busyTier === tier.id ? "Starting checkout..." : `Choose ${tier.name}`}
                </button>
              )}
            </article>
          );
        })}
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
                <tr><th>Feature</th>{PLAN_TIERS.map((t) => <th key={t.id}>{t.name} ({t.inrLabel})</th>)}</tr>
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
          <span className="panel__title"><Receipt size={16} /> Payment history &amp; receipts</span>
          <span className="panel__sub">{account ? "Verified orders for your account" : "Sign in to view"}</span>
        </div>
        <div className="panel__body">
          {!account ? (
            <p style={{ color: "#666" }}>Sign in to see your plan, payment history, and receipts.</p>
          ) : orders.length === 0 ? (
            <p style={{ color: "#666" }}>No payment orders yet. When a paid order is verified, its receipt will appear here.</p>
          ) : (
            <div className="billing-compare__tablewrap">
              <table className="billing-compare__table">
                <thead><tr><th>Date</th><th>Plan</th><th>Amount</th><th>Status</th><th>Reference</th><th>Receipt</th></tr></thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.order_id}>
                      <td>{new Date(o.paid_at || o.created_at).toLocaleString()}</td>
                      <td>{o.plan}</td>
                      <td>{o.currency} {(o.amount_paise / 100).toFixed(2)}</td>
                      <td>{o.status}</td>
                      <td><code style={{ fontSize: 12 }}>{o.order_id}</code></td>
                      <td>{o.status === "PAID" ? <a className="text-link" href={`/api/billing/orders/${encodeURIComponent(o.order_id)}/receipt`}>Download PDF</a> : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="policy-note" style={{ marginTop: 12 }}>
            <strong>Renewal:</strong> paid plans are one-time 30-day purchases and do not auto-renew. Buy again to renew/upgrade. If not renewed, the account reverts to Free after expiry.
          </p>
        </div>
      </section>
    </div>
  );
}
