import type { Metadata } from "next";
import { ReceiptText } from "lucide-react";

export const metadata: Metadata = {
  title: "Refunds & Cancellations",
  description: "Refund and cancellation policy for File to PDF paid plans (Cashfree payments, INR).",
  alternates: { canonical: "/refunds-cancellations" },
};

export default function RefundsCancellationsPage() {
  return (
    <>
      <section className="hero" style={{ paddingBottom: 0 }}>
        <div className="shell">
          <div className="section-head__copy">
            <span className="eyebrow eyebrow--violet">
              <ReceiptText size={12} aria-hidden="true" /> Billing policy
            </span>
            <h1 className="section-title">Refunds &amp; Cancellations</h1>
            <p className="section-sub">
              Clear information about File to PDF paid plan cancellations, refunds, and payment issues.
            </p>
          </div>
        </div>
      </section>

      <section className="section section--tight">
        <div className="shell">
          <div className="history-card">
            <div className="panel__body policy-prose">
              <p className="policy-meta"><strong>Website:</strong> File to PDF (<a href="https://filetopdf.in">https://filetopdf.in</a>)<br /><strong>Support email:</strong> <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a><br /><strong>Last updated:</strong> 25 December 2026</p>

              <div className="policy-note">
                <p><strong>Important:</strong> File to PDF paid plans are currently sold as one-time 30-day purchases and do <strong>not</strong> auto-renew. A cancellation request and a refund request are different things.</p>
              </div>

              <div>
                <h2>1. Plans and pricing</h2>
                <p>Current plans and prices (INR) are shown on the <a href="/pricing">Pricing</a> page. The plans currently offered are: Free (₹0), Starter (₹249), Plus (₹449), and Pro (₹999) for a 30-day period (one-time purchase), unless otherwise shown at checkout.</p>
              </div>

              <div>
                <h2>2. Cancellation procedure</h2>
                <ul>
                  <li><strong>No auto-renewal:</strong> Paid plans do not auto-renew. You do not need to cancel a future recurring charge because no future recurring charge is scheduled by File to PDF for these one-time purchases.</li>
                  <li><strong>Access after purchase:</strong> After a successful payment, the purchased plan remains active until the end of the current 30-day period (unless a refund is approved and processed as described below).</li>
                  <li><strong>To stop using a paid plan:</strong> You can simply not purchase another plan when the current period ends. Your account will revert to the Free plan after expiry.</li>
                  <li><strong>Need help?</strong> Email <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a> with the subject “Cancellation request” and include your registered email address.</li>
                </ul>
              </div>

              <div>
                <h2>3. Refund eligibility</h2>
                <p>Refunds are not automatic for a change of mind after a successful purchase. If you believe you are eligible for a refund, contact support and we will review your request.</p>
                <p>Requests that may be reviewed include:</p>
                <ul>
                  <li><strong>Duplicate payment:</strong> You were charged more than once for the same File to PDF order.</li>
                  <li><strong>Incorrect amount charged:</strong> The amount charged does not match the plan price shown at checkout.</li>
                  <li><strong>Payment captured but plan not activated:</strong> Your payment was successful but the paid plan was not applied to the correct File to PDF account after verification.</li>
                  <li><strong>Other payment issue:</strong> Describe the issue with supporting details.</li>
                </ul>
                <p>Eligibility is assessed case by case based on the payment record, order status, and service usage/activation details. Submitting a request does not guarantee a refund.</p>
              </div>

              <div>
                <h2>4. Failed, pending, or incorrect payments</h2>
                <ul>
                  <li><strong>Failed payment:</strong> If a payment fails, the paid plan is not activated. If money was debited, contact your bank/payment provider and also email us with the payment reference.</li>
                  <li><strong>Pending payment:</strong> Pending payments are not treated as completed until the payment provider confirms success. Do not create duplicate payments unnecessarily; if unsure, contact support.</li>
                  <li><strong>Incorrect amount:</strong> File to PDF verifies the order amount and currency against the File to PDF order before activating a plan. If you were charged an incorrect amount, contact support with the order/payment details.</li>
                </ul>
              </div>

              <div>
                <h2>5. How to request a refund</h2>
                <p>Email <a href="mailto:imirfan7738t@gmail.com?subject=Refund%20request%20-%20File to PDF">imirfan7738t@gmail.com</a> with:</p>
                <ul>
                  <li>Your registered File to PDF email address</li>
                  <li>Order ID / payment reference (if available)</li>
                  <li>Date and amount paid (INR)</li>
                  <li>Reason for the request</li>
                  <li>Any screenshot or receipt from the payment provider (if available)</li>
                </ul>
              </div>

              <div>
                <h2>6. Refund processing</h2>
                <p>If a refund is approved, it will be issued to the original payment method where possible through the payment provider (Cashfree) / original payment channel. Processing time depends on the payment provider and your bank/card/wallet/UPI provider. We will confirm the decision and any refund action by email.</p>
                <p className="policy-note"><strong>Note:</strong> Specific refund timelines may vary by payment method and provider. We do not promise a fixed refund timeline here because it depends on the payment provider and banking channels.</p>
              </div>

              <div>
                <h2>7. Contact</h2>
                <p>For cancellation or refund questions, contact <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a> or use the <a href="/contact">Contact Us</a> page.</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
