package com.fileora.studio;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.cashfree.pg.api.CFPaymentGatewayService;
import com.cashfree.pg.core.api.callback.CFCheckoutResponseCallback;
import com.cashfree.pg.core.api.exception.CFException;
import com.cashfree.pg.core.api.utils.CFErrorResponse;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity implements CFCheckoutResponseCallback {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecureTokenStorePlugin.class);
        registerPlugin(CashfreeCheckoutPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        try {
            // Register in onCreate as recommended by Cashfree so returning from
            // a UPI app (including after activity recreation) is handled.
            CFPaymentGatewayService.getInstance().setCheckoutCallback(this);
        } catch (CFException error) {
            // The in-app payment SDK stays unavailable; no crash, user can retry.
        } catch (RuntimeException error) {
            // Same defensive handling for provider initialization failures.
        }
    }

    @Override
    public void onPaymentVerify(String orderId) {
        CashfreeCheckoutPlugin.dispatchPaymentResult(true, orderId);
    }

    @Override
    public void onPaymentFailure(CFErrorResponse cfErrorResponse, String orderId) {
        CashfreeCheckoutPlugin.dispatchPaymentResult(false, orderId);
    }
}
