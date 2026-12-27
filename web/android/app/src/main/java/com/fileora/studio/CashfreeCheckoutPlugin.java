package com.fileora.studio;

import android.os.Handler;
import android.os.Looper;
import androidx.appcompat.app.AppCompatActivity;
import com.cashfree.pg.api.CFPaymentGatewayService;
import com.cashfree.pg.core.api.CFSession;
import com.cashfree.pg.core.api.exception.CFException;
import com.cashfree.pg.core.api.webcheckout.CFWebCheckoutPayment;
import com.cashfree.pg.core.api.webcheckout.CFWebCheckoutTheme;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Opens Cashfree's native checkout inside the Fileora Android app.
 *
 * The backend creates the order and owns the secret key; this plugin only
 * receives the short-lived payment session id. The final outcome is always
 * verified server-side (GET /api/billing/orders/<id>) before a plan is
 * activated. No raw provider error details are sent to JavaScript.
 */
@CapacitorPlugin(name = "CashfreeCheckout")
public class CashfreeCheckoutPlugin extends Plugin {

    private static final String EVENT_RESULT = "checkoutResult";
    private static final String DEFAULT_NAV_BACKGROUND = "#3A5644";
    private static final String DEFAULT_NAV_TEXT = "#FFFFFF";
    private static final String HEX_COLOR = "^#[0-9A-Fa-f]{6}$";

    private static volatile CashfreeCheckoutPlugin activeInstance;
    private static volatile String activeOrderId;

    @Override
    public void load() {
        activeInstance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void checkout(PluginCall call) {
        String orderId = safeTrim(call.getString("orderId"));
        String paymentSessionId = safeTrim(call.getString("paymentSessionId"));
        String mode = safeTrim(call.getString("mode")).toLowerCase(java.util.Locale.ROOT);
        String navBackground = safeColor(call.getString("navigationBarBackgroundColor"), DEFAULT_NAV_BACKGROUND);
        String navText = safeColor(call.getString("navigationBarTextColor"), DEFAULT_NAV_TEXT);

        if (orderId.isEmpty() || paymentSessionId.isEmpty()) {
            call.reject("A payment session is required.");
            return;
        }
        if (!"production".equals(mode) && !"sandbox".equals(mode)) {
            call.reject("The payment checkout mode is not supported.");
            return;
        }

        AppCompatActivity activity = getActivity();
        if (activity == null) {
            call.reject("Checkout is unavailable right now.");
            return;
        }

        final CFWebCheckoutPayment payment;
        try {
            CFSession.Environment environment = "production".equals(mode)
                ? CFSession.Environment.PRODUCTION
                : CFSession.Environment.SANDBOX;
            CFSession session = new CFSession.CFSessionBuilder()
                .setEnvironment(environment)
                .setOrderId(orderId)
                .setPaymentSessionID(paymentSessionId)
                .build();
            CFWebCheckoutTheme theme = new CFWebCheckoutTheme.CFWebCheckoutThemeBuilder()
                .setNavigationBarBackgroundColor(navBackground)
                .setNavigationBarTextColor(navText)
                .build();
            payment = new CFWebCheckoutPayment.CFWebCheckoutPaymentBuilder()
                .setSession(session)
                .setCFWebCheckoutUITheme(theme)
                .build();
        } catch (CFException error) {
            call.reject("Checkout could not be prepared. Please try again.");
            return;
        } catch (RuntimeException error) {
            call.reject("Checkout could not be prepared. Please try again.");
            return;
        }

        activeOrderId = orderId;
        activity.runOnUiThread(() -> {
            try {
                CFPaymentGatewayService.getInstance().doPayment(activity, payment);
            } catch (CFException error) {
                activeOrderId = null;
                call.reject("Checkout could not be opened. Please try again.");
                return;
            } catch (RuntimeException error) {
                activeOrderId = null;
                call.reject("Checkout could not be opened. Please try again.");
                return;
            }
            JSObject result = new JSObject();
            result.put("started", true);
            call.resolve(result);
        });
    }

    /** Called from MainActivity's CFCheckoutResponseCallback on the UI thread. */
    public static void dispatchPaymentResult(final boolean verified, final String orderId) {
        final CashfreeCheckoutPlugin plugin = activeInstance;
        if (plugin == null) return;
        String resolvedOrderId = safeTrim(orderId);
        if (resolvedOrderId.isEmpty()) resolvedOrderId = activeOrderId;
        if (resolvedOrderId.isEmpty()) return;
        activeOrderId = null;
        final String callbackOrderId = resolvedOrderId;
        new Handler(Looper.getMainLooper()).post(() -> {
            JSObject data = new JSObject();
            data.put("verified", verified);
            data.put("orderId", callbackOrderId);
            plugin.notifyListeners(EVENT_RESULT, data);
        });
    }

    private static String safeTrim(String value) {
        return value == null ? "" : value.trim();
    }

    private static String safeColor(String value, String fallback) {
        String candidate = safeTrim(value);
        return candidate.matches(HEX_COLOR) ? candidate : fallback;
    }
}
