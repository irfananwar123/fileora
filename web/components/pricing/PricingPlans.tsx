"use client";

import { useEffect, useState } from "react";
import { Check, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { startPlanCheckout } from "@/lib/client/billing";
import { clearServerSessionCache } from "@/lib/client/serverJobs";
import { mobileFetch } from "@/lib/client/mobileAuth";
import {
  COMPARISON_ROWS,
  PLAN_TIERS,
  PRICING_PLANS,
  planKey,
  planTierOf,
  planCycleOf,
  type PlanUi,
} from "@/lib/plans/ui";

export default function PricingPlans() {
  const { account, plan, toast, nativeApp, openAuth, refreshAccount } = useStudio();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderState, setOrderState] = useState<"idle" | "checking" | "pending" | "paid" | "failed">("idle");
  const [paymentNotice, setPaymentNotice] = useState<{ tone: "info" | "success" | "error"; title: string; text: string } | null>(null);

  const checkOrderStatus = async (id: string, nativeCancelled = false) => {
    setBusyKey("status");
    setOrderState("checking");
    setPaymentNotice({
      tone: "info",
      title: "Confirming payment.",
      text: "Checking your payment status securely. Please keep this page open.",
    });
    try {
      const response = await mobileFetch(`/api/billing/orders/${encodeURIComponent(id)}`, { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as { paid?: boolean; status?: string; error?: string };
      if (response.status === 401) {
        throw new Error("Sign in with the account used for payment to confirm this order.");
      }
      if (!response.ok) throw new Error(data.error || "We could not confirm this payment yet.");
      if (data.paid && data.status === "PAID") {
        setOrderState("paid");
        setPaymentNotice({
          tone: "success",
          title: "Payment confirmed.",
          text: "Your plan is active. Your account limits have been updated.",
        });
        clearServerSessionCache();
        refreshAccount();
        toast("Payment confirmed. Your plan is active.", "success");
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete("order_id");
          window.history.replaceState({}, "", url.pathname + url.search + url.hash);
        } catch {
          /* URL cleanup is optional */
        }
        return;
      }
      if (data.status === "FAILED" || data.status === "REFUNDED") {
        setOrderState("failed");
        setPaymentNotice({
          tone: "error",
          title: "Payment not completed.",
          text: "The payment provider did not mark this order as paid, so no paid plan was activated.",
        });
        return;
      }
      setOrderState("pending");
      setPaymentNotice({
        tone: "info",
        title: nativeCancelled ? "Payment not completed." : "Payment pending.",
        text: nativeCancelled
          ? "The checkout was cancelled or not completed. If money was deducted, check the payment status again in a moment."
          : "The order is not marked paid yet. If you completed payment, check again in a moment.",
      });
    } catch (error) {
      setOrderState("failed");
      setPaymentNotice({
        tone: "error",
        title: "Could not confirm payment.",
        text: error instanceof Error ? error.message : "Payment confirmation is temporarily unavailable. Please retry.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  useEffect(() => {
    let returnedOrderId: string | null = null;
    try {
      returnedOrderId = new URLSearchParams(window.location.search).get("order_id");
    } catch {
      returnedOrderId = null;
    }
    if (!returnedOrderId) return;
    setOrderId(returnedOrderId);
    void checkOrderStatus(returnedOrderId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const buy = async (option: PlanUi) => {
    const key = planKey(option);
    if (busyKey) return;
    setBusyKey(key);
    setNotice(null);
    try {
      const result = await startPlanCheckout({
        planTier: planTierOf(option),
        billingCycle: planCycleOf(option),
        nativeApp,
      });
      if (!result.ok) {
        if (result.requiresAuth) {
          if (nativeApp) openAuth();
          else window.location.href = `/login?next=${encodeURIComponent("/pricing")}`;
          return;
        }
        setNotice(result.error);
        toast(result.error, "error");
        return;
      }
      if (result.orderId) {
        setOrderId(result.orderId);
        await checkOrderStatus(result.orderId, result.nativeOutcome === "failed");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Checkout could not be started.";
      setNotice(message);
      toast(message, "error");
    } finally {
      setBusyKey(null);
    }
  };

  const activeTier = plan.planTier ?? "FREE";
  const activeCycle = plan.billingCycle || "monthly";
  const activeKey = activeTier === "PRO_10" && activeCycle === "yearly" ? "PRO_YEARLY" : activeTier;

  return (
    <div className="pricing-wrap">
      <div className="pricing-grid pricing-grid--plans">
        {PRICING_PLANS.map((option) => {
          const key = planKey(option);
          const tierId = planTierOf(option);
          const current = activeTier !== "FREE" ? activeKey === key : key === "FREE";
          const isBusy = busyKey === key;
          const unavailable = tierId !== "FREE" && !plan.paymentsEnabled;
          return (
            <article
              key={key}
              className={`price-card${option.power ? " price-card--pro" : ""}${option.yearlyOffer ? " price-card--yearly" : ""}`}
              data-current={current}
              data-unavailable={unavailable}
            >
              <div className="price-card__head">
                <span className="badge">{option.yearlyOffer ? "Yearly offer" : tierId === "FREE" ? "Free forever" : "One-time 30 days"}</span>
                {current ? <span className="badge badge--green">Current plan</span> : null}
              </div>
              <h2 className="price-card__name">{option.name}</h2>
              <div className="price-card__amount">
                <strong>{option.inrLabel}</strong>
                <span>{option.yearlyOffer ? "/ year" : tierId === "FREE" ? "forever" : "/ 30 days"}</span>
              </div>
              {option.yearlyOffer && option.listInrLabel ? (
                <p className="price-card__offer">Regular <s>{option.listInrLabel}/year</s> · offer price ₹1999/year</p>
              ) : null}
              <p className="price-card__desc">{option.idealFor}</p>
              <ul className="summary-list">
                {option.limits.map((feature) => (
                  <li key={feature}>
                    <Check size={14} aria-hidden="true" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>

              {tierId === "FREE" ? (
                <a className="btn btn--block" href={account ? "/tools" : "/register"}>
                  {account ? "Browse all tools" : "Create free account"}
                </a>
              ) : current ? (
                <button type="button" className="btn btn--block" disabled aria-disabled="true">
                  <ShieldCheck size={15} aria-hidden="true" /> Current plan
                </button>
              ) : unavailable ? (
                <button type="button" className="btn btn--block" disabled aria-disabled="true" title="Online checkout is currently unavailable">
                  <Lock size={15} aria-hidden="true" /> Checkout unavailable
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn--primary btn--block"
                  disabled={Boolean(busyKey)}
                  onClick={() => void buy(option)}
                >
                  {isBusy ? <span className="spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />}
                  {isBusy ? "Starting checkout..." : `${option.cta} — ${option.inrLabel}`}
                </button>
              )}

              <span className="field-hint" style={{ textAlign: "center" }}>
                {tierId === "FREE"
                  ? "No card required. Upgrade anytime."
                  : unavailable
                    ? "Online checkout is currently unavailable. Please contact support."
                    : option.yearlyOffer
                      ? "Secure checkout by Cashfree. One-time yearly plan (365 days, no auto-renew)."
                      : "Secure checkout by Cashfree. One-time 30-day plan (no auto-renew)."}
              </span>
            </article>
          );
        })}
      </div>

      {paymentNotice ? (
        <div className={`notice notice--${paymentNotice.tone === "error" ? "warn" : "info"}`} role="status" aria-live="polite">
          <div>
            <strong>{paymentNotice.title}</strong> {paymentNotice.text}
            {orderId && orderState !== "paid" ? (
              <button type="button" className="btn btn--small" style={{ marginLeft: 10 }} disabled={busyKey === "status"} onClick={() => void checkOrderStatus(orderId)}>
                {busyKey === "status" ? "Checking..." : "Check payment status"}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {notice ? <div className="notice notice--warn" role="status">{notice}</div> : null}

      <div className="compare-card">
        <div className="compare-card__head">
          <div>
            <span className="eyebrow">Compare plans</span>
            <h2 className="section-title section-title--left" style={{ marginTop: 8 }}>Clear differences, real limits.</h2>
          </div>
          <p className="section-sub" style={{ margin: 0 }}>Prices shown in INR (₹). Paid plans are one-time purchases (30 days or yearly) with no auto-renew.</p>
        </div>
        <div className="compare-table-wrap">
          <table className="compare-table">
            <thead>
              <tr>
                <th>Feature</th>
                {PLAN_TIERS.map((t) => <th key={t.id}>{t.name} ({t.inrLabel})</th>)}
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
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
