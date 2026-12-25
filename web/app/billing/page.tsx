import type { Metadata } from "next";
import BillingHub from "@/components/pricing/BillingHub";

export const metadata: Metadata = {
  title: "My Subscription",
  description: "View your Fileora plan, usage limits, and billing history.",
  alternates: { canonical: "/billing" },
};

export default function BillingPage() {
  return (
    <main className="page page--billing">
      <section className="page-hero">
        <div className="shell">
          <span className="eyebrow eyebrow--violet">Account &amp; subscription</span>
          <h1 className="page-hero__title">
            Your plan, <span className="hl hl--violet">limits</span>, and billing.
          </h1>
          <p className="page-hero__sub">
            See your current plan, usage, and verified payment history. Paid plans are one-time 30-day purchases in INR (no auto-renew).
          </p>
        </div>
      </section>
      <section className="section" aria-labelledby="billing-plans-heading">
        <div className="shell">
          <BillingHub />
        </div>
      </section>
    </main>
  );
}
