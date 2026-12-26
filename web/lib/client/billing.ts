import { mobileFetch } from "@/lib/client/mobileAuth";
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

export type CheckoutResult = { ok: true } | { ok: false; error: string; requiresAuth?: boolean };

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

export async function startPlanCheckout(opts: {
  planTier: string;
  billingCycle?: "monthly" | "yearly";
  nativeApp: boolean;
}): Promise<CheckoutResult> {
  const session = await getServerSession(true);
  if (!session.user) {
    return { ok: false, error: "Please sign in to continue.", requiresAuth: true };
  }
  if (!session.plan.paymentsEnabled) {
    return { ok: false, error: "Online checkout is currently unavailable. Please contact support." };
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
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
    url?: string; paymentSessionId?: string; mode?: string; error?: string; plan?: string; billingCycle?: string;
  };

  if (response.status === 401) {
    clearServerSessionCache();
    return { ok: false, error: "Please sign in to continue.", requiresAuth: true };
  }
  if (!response.ok) {
    return { ok: false, error: data.error || "Checkout could not be started. Please try again." };
  }

  if (data.paymentSessionId) {
    await loadCashfreeSdk();
    const cashfree = window.Cashfree?.({ mode: data.mode === "production" ? "production" : "sandbox" });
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
