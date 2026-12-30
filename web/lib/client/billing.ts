import { mobileFetch } from "@/lib/client/mobileAuth";
import { startNativeCashfreeCheckout } from "@/lib/client/nativeCheckout";
import { clearServerSessionCache, getServerSession } from "@/lib/client/serverJobs";

type CashfreeCheckout = {
  checkout: (options: { paymentSessionId: string; redirectTarget?: string }) => void;
};
type CashfreeFactory = (options: { mode: "sandbox" | "production" }) => CashfreeCheckout;

declare global {
  interface Window {
    Cashfree?: CashfreeFactory;
  }
}

export type CheckoutResult =
  | { ok: true; orderId?: string; nativeOutcome?: "verified" | "failed" }
  | { ok: false; error: string; requiresAuth?: boolean };

export type BillingOrderStatus = {
  status: string;
  paid: boolean;
  requiresAuth?: boolean;
  error?: string;
};

async function loadCashfreeSdk(): Promise<void> {
  if (window.Cashfree) return;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-cashfree-sdk="1"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("The payment SDK could not be loaded.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
    script.async = true;
    script.dataset.cashfreeSdk = "1";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("The payment SDK could not be loaded."));
    document.head.appendChild(script);
  });
}

function newIdempotencyKey(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `ck_${crypto.randomUUID()}`;
    }
  } catch {
    /* fall through */
  }
  return `ck_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
}

export async function startPlanCheckout(opts: {
  planTier: string;
  billingCycle?: "monthly" | "yearly";
  nativeApp: boolean;
  idempotencyKey?: string;
}): Promise<CheckoutResult> {
  const session = await getServerSession(true);
  if (!session.user) {
    return { ok: false, error: "Please sign in to continue.", requiresAuth: true };
  }
  if (!session.plan.paymentsEnabled) {
    return { ok: false, error: "Online checkout is currently unavailable. Please contact support." };
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Idempotency-Key": opts.idempotencyKey || newIdempotencyKey(),
  };
  if (!opts.nativeApp) headers["X-CSRF-Token"] = session.csrfToken;
  const response = await mobileFetch("/api/billing/checkout", {
    method: "POST",
    headers,
    body: JSON.stringify({
      provider: "cashfree",
      planTier: opts.planTier,
      ...(opts.billingCycle ? { billingCycle: opts.billingCycle } : {}),
    }),
  });
  const data = (await response.json().catch(() => ({}))) as {
    url?: string; orderId?: string; paymentSessionId?: string; mode?: string; error?: string; plan?: string; billingCycle?: string;
  };

  if (response.status === 401) {
    clearServerSessionCache();
    return { ok: false, error: "Please sign in to continue.", requiresAuth: true };
  }
  if (!response.ok) {
    return { ok: false, error: data.error || "Checkout could not be started. Please try again." };
  }

  if (data.paymentSessionId) {
    // Never guess the provider environment: checkout must match the server.
    const mode = data.mode === "production" ? "production" : data.mode === "sandbox" ? "sandbox" : null;
    if (!mode) {
      return { ok: false, error: "The payment provider returned an invalid checkout mode. Please try again." };
    }
    if (opts.nativeApp) {
      if (!data.orderId) {
        return { ok: false, error: "The payment provider returned an incomplete checkout session. Please try again." };
      }
      try {
        const outcome = await startNativeCashfreeCheckout({
          orderId: data.orderId,
          paymentSessionId: data.paymentSessionId,
          mode,
        });
        return {
          ok: true,
          orderId: outcome.orderId,
          nativeOutcome: outcome.verified ? "verified" : "failed",
        };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error && error.message
            ? error.message
            : "In-app checkout could not be opened. Please try again.",
        };
      }
    }
    await loadCashfreeSdk();
    const cashfree = window.Cashfree?.({ mode });
    if (!cashfree) return { ok: false, error: "The payment SDK is unavailable in this browser." };
    cashfree.checkout({ paymentSessionId: data.paymentSessionId, redirectTarget: "_self" });
    return { ok: true };
  }
  if (data.url) {
    window.location.href = data.url;
    return { ok: true };
  }
  return { ok: false, error: "The payment provider returned no checkout session. Please try again." };
}

/**
 * Verifies a File to PDF order with the backend (which in turn checks Cashfree).
 * Never trusts a client-side "success" callback to activate a plan.
 */
export async function fetchBillingOrderStatus(orderId: string): Promise<BillingOrderStatus> {
  let response: Response;
  try {
    response = await mobileFetch(`/api/billing/orders/${encodeURIComponent(orderId)}`, { cache: "no-store" });
  } catch (error) {
    return {
      status: "UNKNOWN",
      paid: false,
      error: error instanceof Error ? error.message : "We could not confirm this payment yet.",
    };
  }
  const data = (await response.json().catch(() => ({}))) as { paid?: boolean; status?: string; error?: string };
  if (response.status === 401) {
    return {
      status: "UNKNOWN",
      paid: false,
      requiresAuth: true,
      error: "Sign in with the account used for payment to confirm this order.",
    };
  }
  if (!response.ok) {
    return { status: "UNKNOWN", paid: false, error: data.error || "We could not confirm this payment yet." };
  }
  const status = String(data.status || "PENDING").toUpperCase();
  return { status, paid: Boolean(data.paid) && status === "PAID" };
}
