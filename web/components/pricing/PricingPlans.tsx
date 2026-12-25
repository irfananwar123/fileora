"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Check, Lock, Sparkles } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { mobileFetch } from "@/lib/client/mobileAuth";
import { clearServerSessionCache, getServerSession } from "@/lib/client/serverJobs";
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

type CheckoutResponse = {
  url?: string;
  paymentSessionId?: string;
  mode?: string;
  provider?: string;
  error?: string;
  adminOnly?: boolean;
};

export default function PricingPlans() {
  const { account, plan, toast, nativeApp, openAuth, refreshAccount } = useStudio();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderState, setOrderState] = useState<"idle" | "checking" | "pending" | "paid" | "failed">("idle");
  const [paymentNotice, setPaymentNotice] = useState<{ tone: "info" | "success" | "error"; title: string; text: string } | null>(null);

  const checkOrderStatus = async (id: string) => {
    setBusy(true);
    setOrderState("checking");
    setPaymentNotice({
      tone: "info",
      title: "Confirming payment.",
      text: "Checking the payment status directly with Cashfree. Please keep this page open.",
    });
    try {
      const response = await mobileFetch(`/api/billing/orders/${encodeURIComponent(id)}`, { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as {
        paid?: boolean;
        status?: string;
        error?: string;
      };
      if (response.status === 401) {
        throw new Error("Sign in with the account used for payment to confirm this order.");
      }
      if (!response.ok) throw new Error(data.error || "We could not confirm this payment yet.");
      if (data.paid && data.status === "PAID") {
        setOrderState("paid");
        setPaymentNotice({
          tone: "success",
          title: "Payment confirmed.",
          text: "Your Pro plan is active. Your account limits have been updated.",
        });
        clearServerSessionCache();
        refreshAccount();
        toast("Payment confirmed. Pro is active.", "success");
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
          text: "Cashfree did not mark this order as paid, so Pro was not activated.",
        });
        return;
      }
      setOrderState("pending");
      setPaymentNotice({
        tone: "info",
        title: "Payment pending.",
        text: "Cashfree has not marked this order as paid yet. If you completed payment, check again in a moment.",
      });
    } catch (error) {
      setOrderState("failed");
      setPaymentNotice({
        tone: "error",
        title: "Could not confirm payment.",
        text: error instanceof Error ? error.message : "Payment confirmation is temporarily unavailable. Please retry.",
      });
    } finally {
      setBusy(false);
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
    // Only check once on page load; the user can retry with the button below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const upgrade = async (provider: "cashfree" | "stripe" | "razorpay", planTier?: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const session = await getServerSession(true);
      if (!session.user) {
        if (nativeApp) openAuth();
        else window.location.href = `/login?next=${encodeURIComponent("/pricing")}`;
        return;
      }
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (!nativeApp) headers["X-CSRF-Token"] = session.csrfToken;
      const response = await mobileFetch("/api/billing/checkout", {
        method: "POST",
        headers,
        body: JSON.stringify({ provider, planTier }),
      });
      const data = (await response.json().catch(() => ({}))) as CheckoutResponse;
      if (!response.ok) throw new Error(data.error || "Billing is not configured on this deployment yet.");
      if (data.paymentSessionId) {
        await new Promise<void>((resolve, reject) => {
          if (window.Cashfree) {
            resolve();
            return;
          }
          const script = document.createElement("script");
          script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("The payment SDK could not be loaded."));
          document.head.appendChild(script);
        });
        const cashfree = window.Cashfree?.({ mode: data.mode === "production" ? "production" : "sandbox" });
        if (!cashfree) throw new Error("The payment SDK is unavailable in this browser.");
        cashfree.checkout({ paymentSessionId: data.paymentSessionId, redirectTarget: "_self" });
        return;
      }
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      throw new Error("The payment provider returned no checkout.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Billing is unavailable right now.");
      toast("Billing is unavailable right now.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pricing-wrap">
      <div className="pricing-grid">
        {PLAN_TIERS.map((tier) => {
          const current = (plan.planTier ?? "FREE") === tier.id;
          return (
            <article
              key={tier.id}
              className={`price-card${tier.power ? " price-card--pro" : ""}`}
              data-current={current}
            >
              <div className="price-card__head">
                <span className="badge">{tier.id === "FREE" ? "Free forever" : tier.name}</span>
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
              ) : (
                <button
                  type="button"
                  className="btn btn--primary btn--block"
                  disabled={busy || !plan.paymentsEnabled || current}
                  onClick={() => void upgrade("cashfree", tier.id)}
                >
                  {plan.paymentsEnabled ? <Sparkles size={15} aria-hidden="true" /> : <Lock size={15} aria-hidden="true" />}
                  {!plan.paymentsEnabled
                    ? plan.admin
                      ? `${tier.name} active (admin)`
                      : "Checkout launching soon (Cashfree)"
                    : current
                      ? `${tier.name} active`
                      : `Buy ${tier.name} — ${tier.inrLabel}`}
                </button>
              )}
              <span className="field-hint" style={{ textAlign: "center" }}>
                {plan.paymentsEnabled ? "Secure checkout by Cashfree · UPI, cards & netbanking. One-time 30-day plan (no auto-renew)." : "Payments are not connected yet. Prices shown in INR (₹)."}
              </span>
            </article>
          );
        })}
      </div>
      {paymentNotice ? (
        <div className="notice notice--info" role="status" aria-live="polite">
          <div>
            <strong>{paymentNotice.title}</strong> {paymentNotice.text}
            {orderState === "pending" && orderId ? (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn--secondary btn--block"
                  disabled={busy}
                  onClick={() => void checkOrderStatus(orderId)}
                >
                  Check payment status again
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {!plan.paymentsEnabled ? (
        <div className="notice notice--info">
          <div>
            <strong>Admin-only Pro for now.</strong> Administrator accounts automatically get full Pro access and
            an ad-free workspace. Connect Cashfree (<code>ENABLE_PAYMENTS</code>) to sell Pro to everyone.
          </div>
        </div>
      ) : null}
      {notice ? (
        <div className="notice notice--info">
          <div>
            <strong>{notice}</strong> An administrator can grant Pro from the admin console while billing is
            offline.
          </div>
        </div>
      ) : null}
      {!account ? <span className="field-hint">Sign in first to upgrade - your account keeps the plan.</span> : null}

      <div className="history-card" style={{ marginTop: 28 }}>
        <div className="history-card__head">
          <span className="history-card__title">Free vs Pro, line by line</span>
          <a className="badge" href="/api-docs">
            API access <ArrowRight size={11} aria-hidden="true" />
          </a>
        </div>
        <div className="table-wrap">
          <table className="plan-table">
            <thead>
              <tr>
                <th>Feature</th>
                {PLAN_TIERS.map((tier) => <th key={tier.id}>{tier.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  {row.values.map((value, index) => (
                    <td key={index}>
                      {index === row.values.length - 1 ? <strong>{value}</strong> : value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="field-hint" style={{ padding: "0 14px 14px" }}>
          Plan limits are enforced by the server before a job is accepted. Failed jobs never consume quota, and
          browser-side tools are always free.
        </p>
      </div>
    </div>
  );
}
