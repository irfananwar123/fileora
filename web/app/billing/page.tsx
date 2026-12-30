import type { Metadata } from "next";
import BillingHub from "@/components/pricing/BillingHub";

export const metadata: Metadata = {
  title: "My Subscription",
  description: "View your File to PDF plan, usage limits, payment history, receipts and Pro Yearly billing options.",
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
            See your current plan, usage, verified payment history and receipts. Paid plans are one-time purchases in INR — 30-day monthly tiers or Pro Yearly at ₹1999/year (regular ₹3000/year) — with no auto-renew.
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
