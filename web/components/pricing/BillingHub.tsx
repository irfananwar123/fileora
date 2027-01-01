"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  Check,
  Clock3,
  Crown,
  Download,
  Lock,
  Receipt,
  ShieldCheck,
  Sparkles,
  Tag,
} from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import {
  COMPARISON_ROWS,
  PLAN_TIERS,
  YEARLY_PLAN,
  planCycleOf,
  planKey,
  planTierOf,
  type BillingCycle,
  type PlanTier,
  type PlanUi,
} from "@/lib/plans/ui";
import { mobileFetch } from "@/lib/client/mobileAuth";
import { fetchBillingOrderStatus, startPlanCheckout } from "@/lib/client/billing";
import { clearServerSessionCache } from "@/lib/client/serverJobs";

function formatLimit(value: number | null, suffix: string) {
  return value === null ? `Unlimited ${suffix}` : `${value} ${suffix}`;
}

type BillingOrder = {
  order_id: string;
  plan: string;
  amount_paise: number;
  currency: string;
  duration_days?: number;
  billingCycle?: BillingCycle;
  status: string;
  created_at: string;
  paid_at?: string | null;
};

const TIER_PRICES: Record<string, string> = { FREE: "₹0", STARTER_3: "₹249", PLUS_5: "₹449", PRO_10: "₹999" };
const TIER_USD: Record<string, string> = { FREE: "$0", PRO_YEARLY: "$24", STARTER_3: "$3", PLUS_5: "$5", PRO_10: "$10" };

function priceFor(plan: PlanUi, currency: "USD" | "INR") {
  return currency === "USD" ? TIER_USD[planKey(plan)] || plan.priceLabel : plan.inrLabel;
}

export default function BillingHub() {
  const { account, accountReady, plan, refreshAccount, nativeApp, openAuth, toast } = useStudio() as any;
  const [currency, setCurrency] = useState<"USD" | "INR">("INR");
  const [compareOpen, setCompareOpen] = useState(true);
  const [simTier, setSimTier] = useState<PlanTier>((plan.planTier as PlanTier) || "FREE");
  const [orders, setOrders] = useState<BillingOrder[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [payNotice, setPayNotice] = useState<{ text: string; tone: "info" | "success" | "error"; orderId?: string } | null>(null);
  const [returnOrderId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return new URLSearchParams(window.location.search).get("order_id");
    } catch {
      return null;
    }
  });
  const isAdmin = Boolean(account?.role === "admin");
  const adsEnabled = !(plan.adFree || isAdmin);

  async function loadOrders() {
    if (!account) { setOrders([]); return; }
    try {
      const response = await mobileFetch("/api/billing/orders", { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as { orders?: BillingOrder[] };
      const paidOrders = Array.isArray(data?.orders) ? data.orders.filter((order) => order.status === "PAID") : [];
      setOrders(paidOrders);
    } catch {
      setOrders([]);
    }
  }

  useEffect(() => {
    void loadOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.id]);

  async function verifyOrder(orderId: string, nativeOutcome?: "verified" | "failed") {
    setBusyKey("status");
    setPayNotice({ tone: "info", orderId, text: "Confirming your payment securely with the server." });
    try {
      const result = await fetchBillingOrderStatus(orderId);
      if (result.requiresAuth) {
        clearServerSessionCache();
        refreshAccount?.();
        setPayNotice({ tone: "error", orderId, text: result.error || "Sign in with the account used for payment to confirm this order." });
        return;
      }
      if (result.error) {
        setPayNotice({ tone: "error", orderId, text: result.error });
        return;
      }
      if (result.paid) {
        if (returnOrderId) {
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete("order_id");
            window.history.replaceState({}, "", url.pathname + url.search + url.hash);
          } catch {
            /* URL cleanup is optional */
          }
        }
        setPayNotice({ tone: "success", text: "Payment confirmed. Your plan is active and limits are updated." });
        toast?.("Payment confirmed. Your plan is active.", "success");
        clearServerSessionCache();
        await refreshAccount?.();
        await loadOrders();
        return;
      }
      if (result.status === "FAILED" || result.status === "REFUNDED") {
        setPayNotice({ tone: "error", orderId, text: "Payment was not completed. No paid plan was activated." });
        await loadOrders();
        return;
      }
      setPayNotice({
        tone: "info",
        orderId,
        text: nativeOutcome === "failed"
          ? "Payment was cancelled or not completed. If money was deducted, check the payment status again in a moment."
          : "Payment is not confirmed yet. If you completed payment, check the status again in a moment.",
      });
    } finally {
      setBusyKey(null);
    }
  }

  useEffect(() => {
    if (!returnOrderId || !accountReady) return;
    if (!account) {
      setPayNotice({ tone: "info", orderId: returnOrderId, text: "Sign in with the account used for payment to confirm your order." });
      return;
    }
    void verifyOrder(returnOrderId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnOrderId, accountReady, account?.id]);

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

  async function buy(option: PlanUi) {
    const key = planKey(option);
    if (busyKey) return;
    const isFree = optionTier(option) === "FREE";
    if (isFree) return;
    setBusyKey(key);
    setPayNotice(null);
    try {
      const result = await startPlanCheckout({
        planTier: planTierOf(option),
        billingCycle: planCycleOf(option),
        nativeApp,
      });
      if (!result.ok) {
        if (result.requiresAuth) {
          if (nativeApp) openAuth();
          else window.location.href = `/login?next=${encodeURIComponent("/billing")}`;
          return;
        }
        setPayNotice({ tone: "error", text: result.error });
        toast?.(result.error, "error");
        return;
      }
      if (result.orderId) {
        await verifyOrder(result.orderId, result.nativeOutcome);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Checkout could not be started.";
      setPayNotice({ tone: "error", text: message });
      toast?.(message, "error");
    } finally {
      setBusyKey(null);
    }
  }

  function optionTier(option: PlanUi): PlanTier {
    return option.planTier || option.id;
  }

  const effectiveTier: PlanTier = (plan.planTier as PlanTier) || (plan.effective === "PRO" ? "PRO_10" : "FREE");
  const activeTier = isAdmin ? simTier : effectiveTier;
  const accountPlanText = String(account?.planLabel || account?.plan || plan.planLabel || "").toLowerCase();
  const activeCycle: BillingCycle | null = isAdmin
    ? (simTier === "FREE" ? null : "monthly")
    : (plan.billingCycle || (accountPlanText.includes("yearly") ? "yearly" : effectiveTier === "FREE" ? null : "monthly"));
  const activePlan = activeTier === "PRO_10" && activeCycle === "yearly"
    ? YEARLY_PLAN
    : PLAN_TIERS.find((p) => p.id === activeTier) ?? PLAN_TIERS[0];
  const activeKey = activePlan.key || activePlan.id;
  const isPaid = effectiveTier !== "FREE";
  const latestPaid = orders.find((o) => o.status === "PAID") || null;
  const activePlanLabel = isPaid
    ? (isAdmin ? activePlan.name : account?.planLabel || account?.plan || activePlan.name)
    : "Free";

  const usage = useMemo(() => {
    const used = plan.dailyTasks === null ? 0 : Math.max(0, plan.dailyTasks - (plan.remaining ?? 0));
    const dailyPct = plan.dailyTasks === null ? 100 : Math.min(100, Math.round((used / Math.max(1, plan.dailyTasks)) * 100));
    return { used, dailyPct };
  }, [plan.dailyTasks, plan.remaining]);

  return (
    <div className="billing-hub">
      {payNotice ? (
        <div
          className={`notice ${payNotice.tone === "error" ? "notice--warn" : "notice--info"}`}
          role="status"
          aria-live="polite"
          style={{ marginBottom: 16 }}
        >
          <div>
            <strong>
              {payNotice.tone === "success" ? "Payment confirmed." : payNotice.tone === "error" ? "Payment not confirmed." : "Confirming payment."}
            </strong>{" "}
            {payNotice.text}
            {payNotice.orderId && payNotice.tone !== "success" ? (
              <button
                type="button"
                className="btn btn--small"
                style={{ marginLeft: 10 }}
                disabled={busyKey === "status"}
                onClick={() => void verifyOrder(payNotice.orderId!)}
              >
                {busyKey === "status" ? "Checking..." : "Check payment status"}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {isAdmin ? (
        <div className="billing-sim" aria-label="Admin tier preview simulator">
          <div>
            <strong>Admin tier preview (UI only)</strong>
            <p>Simulate how tier-gated UI looks. This does not change account entitlements or payments.</p>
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

      <div className="billing-grid">
        <section className="panel billing-card billing-card--subscription" aria-label="Current subscription">
          <div className="panel__head">
            <span className="panel__title"><Crown size={16} /> Current subscription</span>
            <span className={`billing-status ${isPaid ? "is-active" : ""}`}>
              {plan.subscriptionStatus === "ACTIVE" ? "Active" : plan.subscriptionStatus === "EXPIRED" ? "Expired" : isPaid ? "Active" : "Active (Free)"}
            </span>
          </div>
          <div className="panel__body">
            <div className="billing-planline">
              <div>
                <div className="billing-planline__name">
                  {activePlanLabel} plan
                  {activePlan.yearlyOffer ? <span className="billing-cycle-badge"><Tag size={12} /> Yearly offer</span> : null}
                </div>
                <div className="billing-planline__sub">
                  {account ? account.email : "Sign in to see your account"} · {priceFor(activePlan, "INR")} {activePlan.yearlyOffer ? "/ year" : activePlan.id === "FREE" ? "forever" : "/ 30 days"}
                </div>
              </div>
              <div className="billing-countdown">
                {activePlan.yearlyOffer ? <CalendarDays size={18} /> : <Clock3 size={18} />}
                <div>
                  <strong>{isPaid && plan.currentPeriodEnd ? `Ends: ${new Date(plan.currentPeriodEnd).toLocaleString()}` : "No paid renewal"}</strong>
                  <span>
                    {isPaid
                      ? `One-time ${activePlan.yearlyOffer ? "yearly (365-day)" : "30-day"} plan (no auto-renew). Reverts to Free after expiry unless you buy again.`
                      : "Free plan — no paid renewal."}
                  </span>
                </div>
              </div>
            </div>

            <div className="billing-note" style={{ marginTop: 12 }}>
              <ShieldCheck size={16} />
              <span>
                <strong>Current Plan:</strong> {activePlanLabel} · <strong>Price:</strong> {priceFor(activePlan, "INR")}
                {activePlan.yearlyOffer ? " / year" : activePlan.id === "FREE" ? "" : " / 30 days"}
                {" "}· <strong>Status:</strong> {plan.subscriptionStatus || (isPaid ? "Active" : "Active")}
                {" "}· <strong>Renewal:</strong> {isPaid ? "No auto-renew (one-time purchase)" : "No paid renewal"}
              </span>
            </div>

            <div className="billing-meters">
              <div className="billing-meter">
                <div className="billing-meter__row"><span>Daily cloud tasks</span><strong>{plan.dailyTasks === null ? "Unlimited" : `${usage.used}/${plan.dailyTasks}`}</strong></div>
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

        <section className="panel billing-card billing-card--details">
          <div className="panel__head">
            <span className="panel__title"><Sparkles size={16} /> Plan details</span>
            <span className="panel__sub">{isAdmin ? "Admin preview" : "Your account"}</span>
          </div>
          <div className="panel__body">
            <div className="billing-preview">
              <div className="billing-preview__price">
                {priceFor(activePlan, "INR")}
                <small>{activePlan.yearlyOffer ? "/ year" : activePlan.id === "FREE" ? "forever" : "/ 30 days"}</small>
              </div>
              <div className="billing-preview__name">{activePlan.name}</div>
              <p>{activePlan.idealFor}.</p>
              <ul className="billing-preview__list">
                {activePlan.unlocks.slice(0, 5).map((item) => <li key={item}><Check size={14} /> {item}</li>)}
              </ul>
              <div className="billing-preview__actions">
                {effectiveTier === "FREE" ? (
                  <a className="btn btn--primary" href="/pricing">Compare all plans</a>
                ) : (
                  <a className="btn btn--secondary" href="/pricing">View plans / buy again</a>
                )}
                <a className="btn btn--ghost" href="/dashboard#pricing">Open dashboard pricing</a>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="billing-toolbar">
        <div>
          <span className="eyebrow eyebrow--violet">Monthly &amp; yearly plans</span>
          <h2 className="section-title" id="billing-plans-heading">Choose the right plan.</h2>
          <p className="billing-toolbar__sub">All prices in INR. One-time payments — no auto-renew. Pro Yearly unlocks every tool and advanced feature for a full year.</p>
        </div>
        <div className="billing-currency" aria-label="Currency display">
          <button type="button" className={`chip ${currency === "USD" ? "is-active" : ""}`} onClick={() => setCurrency("USD")}>USD $</button>
          <button type="button" className={`chip ${currency === "INR" ? "is-active" : ""}`} onClick={() => setCurrency("INR")}>INR ₹</button>
        </div>
      </div>

      <div className="billing-price-strip" aria-label="All plan prices at a glance">
        {PLAN_TIERS.map((tier) => (
          <div key={tier.id} className="billing-price-strip__item">
            <span>{tier.name}</span>
            <strong>{priceFor(tier, currency)}</strong>
            <small>{tier.id === "FREE" ? "forever" : "/ 30d"}</small>
          </div>
        ))}
        <div className="billing-price-strip__item is-offer">
          <span>Pro Yearly</span>
          <strong>{priceFor(YEARLY_PLAN, currency)}</strong>
          <small>/ year · <s>{currency === "USD" ? "$40" : "₹3000"}</s></small>
        </div>
      </div>

      <article className="billing-yearly" aria-label="Pro Yearly plan">
        <div className="billing-yearly__copy">
          <span className="billing-yearly__pill"><Tag size={13} /> Limited yearly offer · Save {currency === "USD" ? "$16" : "₹1001"}</span>
          <h3>All tools &amp; advanced features for a full year.</h3>
          <p>Pro Yearly gives you complete Pro access on File to PDF — all 57 tools, advanced PDF &amp; office conversions, redaction, e-sign, mail merge and priority processing — for 365 days.</p>
          <ul className="billing-yearly__points">
            <li><Check size={14} /> Everything in Pro for 365 days</li>
            <li><Check size={14} /> Full-year access to all tools &amp; advanced features</li>
            <li><Check size={14} /> One-time payment, no auto-renew</li>
          </ul>
        </div>
        <div className="billing-yearly__buy">
          <div className="billing-yearly__old">
            Regular {currency === "USD" ? "$40" : YEARLY_PLAN.listInrLabel}
            <span>{currency === "USD" ? "/ year" : "/ year"}</span>
          </div>
          <div className="billing-yearly__price">
            <strong>{priceFor(YEARLY_PLAN, currency)}</strong>
            <span>/ year</span>
          </div>
          <div className="billing-yearly__save">
            Offer price · {currency === "USD" ? "Save $16" : "Save ₹1001"} vs {currency === "USD" ? "$40" : "₹3000"} regular yearly
          </div>
          {activeKey === "PRO_YEARLY" ? (
            <button type="button" className="btn btn--primary billing-tier__cta" disabled>Current plan</button>
          ) : !plan.paymentsEnabled ? (
            <button type="button" className="btn btn--primary billing-tier__cta" disabled title="Online checkout is currently unavailable">
              <Lock size={14} /> Checkout unavailable
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--primary billing-tier__cta"
              disabled={Boolean(busyKey)}
              onClick={() => void buy(YEARLY_PLAN)}
            >
              {busyKey === "PRO_YEARLY" ? "Starting checkout..." : "Get Pro Yearly — ₹1999/year"}
            </button>
          )}
          <small className="billing-yearly__fine">Secure checkout by Cashfree. One-time ₹1999 (regular ₹3000/year). No auto-renew.</small>
        </div>
      </article>

      <div className="billing-tiers">
        {PLAN_TIERS.map((tier) => {
          const key = tier.key || tier.id;
          const current = activeKey === key;
          const unavailable = tier.id !== "FREE" && !plan.paymentsEnabled;
          const busy = busyKey === key;
          return (
            <article key={key} className={`billing-tier ${tier.featured ? "is-featured" : ""} ${tier.power ? "is-power" : ""}`}>
              {tier.featured ? <div className="billing-tier__pill">Most Popular (Plus ₹449)</div> : null}
              {tier.power ? <div className="billing-tier__pill billing-tier__pill--power">Maximum Power (Pro ₹999)</div> : null}
              <div className="billing-tier__head">
                <div>
                  <div className="billing-tier__name">{tier.name}</div>
                  <div className="billing-tier__ideal">{tier.idealFor}</div>
                </div>
                <div className="billing-tier__price">
                  <strong>{priceFor(tier, currency)}</strong>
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
                current
                  ? <button type="button" className="btn btn--secondary billing-tier__cta" disabled>Current plan</button>
                  : <a className="btn btn--secondary billing-tier__cta" href="/tools">Use free tools</a>
              ) : current ? (
                <button type="button" className="btn btn--primary billing-tier__cta" disabled>Current plan</button>
              ) : unavailable ? (
                <button type="button" className="btn btn--primary billing-tier__cta" disabled title="Online checkout is currently unavailable">
                  <Lock size={14} /> Checkout unavailable
                </button>
              ) : (
                <button type="button" className="btn btn--primary billing-tier__cta" disabled={Boolean(busyKey)} onClick={() => void buy(tier)}>
                  {busy ? "Starting checkout..." : `Choose ${tier.name}`}
                </button>
              )}
              <small className="billing-tier__fine">
                {tier.id === "FREE" ? "No card required." : "One-time 30-day purchase · no auto-renew."}
              </small>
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
                <tr>
                  <th>Feature</th>
                  {PLAN_TIERS.map((t) => <th key={t.id}>{t.name} ({t.inrLabel}{t.id === "FREE" ? "" : "/30d"})</th>)}
                  <th>Pro Yearly (₹1999/yr)</th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.label}>
                    <td><span className="billing-compare__group">{row.group}</span>{row.label}</td>
                    {row.values.map((v, i) => <td key={i} data-label={PLAN_TIERS[i].name}>{v}</td>)}
                    <td data-label="Pro Yearly">{row.values[3]}</td>
                  </tr>
                ))}
                <tr>
                  <td><span className="billing-compare__group">Billing</span>Price &amp; cycle</td>
                  <td data-label="Free">₹0 forever</td>
                  <td data-label="Starter">₹249 / 30 days</td>
                  <td data-label="Plus">₹449 / 30 days</td>
                  <td data-label="Pro">₹999 / 30 days</td>
                  <td data-label="Pro Yearly"><strong>₹1999 / year</strong><br /><s>₹3000</s> regular yearly</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="panel">
        <div className="panel__head">
          <span className="panel__title"><Receipt size={16} /> Payment history &amp; receipts</span>
          <span className="panel__sub">{account ? "Verified paid orders only" : "Sign in to view"}</span>
        </div>
        <div className="panel__body">
          <div className="billing-orders-trust">
            <ShieldCheck size={15} aria-hidden="true" />
            <span>Server-verified payments only. Failed attempts are removed automatically.</span>
          </div>
          {!account ? (
            <p>Sign in to see your plan, payment history, and receipts.</p>
          ) : orders.length === 0 ? (
            <div className="billing-orders-empty">
              <p>No paid receipts yet. When a payment is verified, it appears here.</p>
              <a className="text-link" href="/pricing">Choose a plan</a>
            </div>
          ) : (
            <div className="billing-compare__tablewrap billing-orders-wrap">
              <table className="billing-compare__table">
                <thead><tr><th>Date</th><th>Plan</th><th>Cycle</th><th>Amount</th><th>Status</th><th>Reference</th><th>Receipt</th></tr></thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.order_id}>
                      <td data-label="Date">{new Date(o.paid_at || o.created_at).toLocaleString()}</td>
                      <td data-label="Plan">{o.plan}</td>
                      <td data-label="Cycle">{o.billingCycle === "yearly" || (o.duration_days || 0) >= 365 ? "Yearly (365 days)" : "Monthly (30 days)"}</td>
                      <td data-label="Amount">{o.currency} {(o.amount_paise / 100).toFixed(2)}</td>
                      <td data-label="Status"><span className="badge badge--green">Paid</span></td>
                      <td data-label="Reference"><code style={{ fontSize: 12 }}>{o.order_id}</code></td>
                      <td data-label="Receipt">
                        {o.status === "PAID" ? (
                          <a className="text-link billing-receipt-link" href={`/api/billing/orders/${encodeURIComponent(o.order_id)}/receipt`}>
                            <Download size={13} /> Download PDF
                          </a>
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="policy-note" style={{ marginTop: 12 }}>
            <strong>Renewal:</strong> paid plans are one-time purchases (30-day monthly plans or the 365-day Pro Yearly plan) and do not auto-renew. Buy again to renew or upgrade. If not renewed, the account reverts to Free after expiry.
            {latestPaid?.billingCycle === "yearly" || (latestPaid?.duration_days || 0) >= 365 ? " Your latest paid order is Pro Yearly." : ""}
          </p>
        </div>
      </section>
    </div>
  );
}
