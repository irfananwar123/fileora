"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Check, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { startPlanCheckout } from "@/lib/client/billing";
import { clearServerSessionCache, getServerSession } from "@/lib/client/serverJobs";
import { mobileFetch } from "@/lib/client/mobileAuth";
import { COMPARISON_ROWS, PLAN_TIERS } from "@/lib/plans/ui";

type CashfreeCheckout = {
  checkout: (options: { paymentSessionId: string; redirectTarget?: string }) => void;
};
type CashfreeFactory = (options: { mode: "sandbox" | "production" }) => CashfreeCheckout;

declare global {
  interface Window {
    Cashfree?: CashfreeFactory;
  }
}

export default function PricingPlans() {
  const { account, plan, toast, nativeApp, openAuth, refreshAccount } = useStudio();
  const [busyTier, setBusyTier] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderState, setOrderState] = useState<"idle" | "checking" | "pending" | "paid" | "failed">("idle");
  const [paymentNotice, setPaymentNotice] = useState<{ tone: "info" | "success" | "error"; title: string; text: string } | null>(null);

  const checkOrderStatus = async (id: string) => {
    setBusyTier("status");
    setOrderState("checking");
    setPaymentNotice({
      tone: "info",
      title: "Confirming payment.",
      text: "Checking the payment status with the server. Please keep this page open.",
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
          text: "Your plan is active. Your account limits have been updated after server verification.",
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
        title: "Payment pending.",
        text: "The order is not marked paid yet. If you completed payment, check again in a moment.",
      });
    } catch (error) {
      setOrderState("failed");
      setPaymentNotice({
        tone: "error",
        title: "Could not confirm payment.",
        text: error instanceof Error ? error.message : "Payment confirmation is temporarily unavailable. Please retry.",
      });
    } finally {
      setBusyTier(null);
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

  const buy = async (planTier: string) => {
    if (busyTier) return;
    setBusyTier(planTier);
    setNotice(null);
    try {
      const result = await startPlanCheckout({ planTier, nativeApp });
      if (!result.ok) {
        if (result.requiresAuth) {
          if (nativeApp) openAuth();
          else window.location.href = `/login?next=${encodeURIComponent("/pricing")}`;
          return;
        }
        setNotice(result.error);
        toast(result.error, "error");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Checkout could not be started.";
      setNotice(message);
      toast(message, "error");
    } finally {
      setBusyTier(null);
    }
  };

  const paidPlans = PLAN_TIERS.filter((t) => t.id !== "FREE");

  return (
    <div className="pricing-wrap">
      <div className="pricing-grid">
        {PLAN_TIERS.map((tier) => {
          const current = (plan.planTier ?? "FREE") === tier.id;
          const isBusy = busyTier === tier.id;
          const unavailable = tier.id !== "FREE" && !plan.paymentsEnabled;
          return (
            <article
              key={tier.id}
              className={`price-card${tier.power ? " price-card--pro" : ""}`}
              data-current={current}
              data-unavailable={unavailable}
            >
              <div className="price-card__head">
                <span className="badge">{tier.id === "FREE" ? "Free forever" : "One-time 30 days"}</span>
                {current ? <span className="badge badge--green">Current plan</span> : null}
              </div>
              <h2 className="price-card__name">{tier.id === "FREE" ? "Studio Free" : `Studio ${tier.name}`}</h2>
              <div className="price-card__amount">
                <strong>{tier.inrLabel}</strong>
                <span>{tier.id === "FREE" ? "forever" : "/ 30 days"}</span>
              </div>
              <p className="price-card__desc">{tier.idealFor}</p>
              <ul className="summary-list">
                {tier.limits.map((feature) => (
                  <li key={feature}>
                    <Check size={14} aria-hidden="true" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>

              {tier.id === "FREE" ? (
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
                  disabled={Boolean(busyTier)}
                  onClick={() => void buy(tier.id)}
                >
                  {isBusy ? <span className="spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />}
                  {isBusy ? "Starting checkout..." : `Choose ${tier.name} — ${tier.inrLabel}`}
                </button>
              )}

              <span className="field-hint" style={{ textAlign: "center" }}>
                {tier.id === "FREE"
                  ? "No card required. Upgrade anytime."
                  : unavailable
                    ? "Online checkout is currently unavailable. Please contact support."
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
              <button type="button" className="btn btn--small" style={{ marginLeft: 10 }} disabled={busyTier === "status"} onClick={() => void checkOrderStatus(orderId)}>
                {busyTier === "status" ? "Checking..." : "Check payment status"}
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
          <p className="section-sub" style={{ margin: 0 }}>Prices shown in INR (₹). Paid plans are one-time 30-day purchases with no auto-renew.</p>
        </div>
        <div className="compare-table-wrap">
          <table className="compare-table">
            <thead>
              <tr>
                <th>Feature</th>
                {PLAN_TIERS.map((t) => <th key={t.id}>{t.name} ({t.inrLabel})</th>)}
              </tr>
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
      </div>
    </div>
  );
}
