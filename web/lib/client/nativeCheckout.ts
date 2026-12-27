import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

type CheckoutStarted = { started: boolean };
type CheckoutResultEvent = { verified?: boolean; orderId?: string };

interface CashfreeCheckoutPlugin {
  checkout(options: {
    orderId: string;
    paymentSessionId: string;
    mode: "sandbox" | "production";
    navigationBarBackgroundColor?: string;
    navigationBarTextColor?: string;
  }): Promise<CheckoutStarted>;
  addListener(
    eventName: "checkoutResult",
    listener: (event: CheckoutResultEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const CashfreeCheckout = registerPlugin<CashfreeCheckoutPlugin>("CashfreeCheckout");

export type NativeCheckoutOutcome = {
  verified: boolean;
  orderId: string;
};

/**
 * Opens the Cashfree native checkout Activity inside the Android app.
 * Resolves when the SDK returns control to the app; the backend order status
 * is still the single source of truth for activating a paid plan.
 */
export function startNativeCashfreeCheckout(opts: {
  orderId: string;
  paymentSessionId: string;
  mode: "sandbox" | "production";
}): Promise<NativeCheckoutOutcome> {
  return new Promise<NativeCheckoutOutcome>((resolve, reject) => {
    let settled = false;
    let handle: PluginListenerHandle | null = null;

    const finish = (outcome: NativeCheckoutOutcome) => {
      if (settled) return;
      settled = true;
      void handle?.remove();
      resolve(outcome);
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      void handle?.remove();
      reject(new Error(message));
    };

    void (async () => {
      try {
        handle = await CashfreeCheckout.addListener("checkoutResult", (event) => {
          const orderId = event.orderId || opts.orderId;
          if (orderId !== opts.orderId) return; // Ignore a stale provider callback.
          finish({ verified: Boolean(event.verified), orderId });
        });
        await CashfreeCheckout.checkout({
          orderId: opts.orderId,
          paymentSessionId: opts.paymentSessionId,
          mode: opts.mode,
          navigationBarBackgroundColor: "#3A5644",
          navigationBarTextColor: "#FFFFFF",
        });
      } catch (error) {
        fail(error instanceof Error && error.message ? error.message : "In-app checkout could not be opened. Please try again.");
      }
    })();
  });
}
