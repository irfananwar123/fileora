import type { Metadata } from "next";
import BillingHub from "@/components/pricing/BillingHub";

export const metadata: Metadata = {
  title: "Billing & Plans",
  description: "Compare Fileora plans, see usage limits, and manage your subscription lifecycle.",
  alternates: { canonical: "/billing" },
};

export default function BillingPage() {
  return (
    <main className="page page--billing">
      <section className="page-hero">
        <div className="shell">
          <span className="eyebrow eyebrow--violet">Subscription &amp; usage</span>
          <h1 className="page-hero__title">
            Plans that scale with your <span className="hl hl--violet">real workflow</span>.
          </h1>
          <p className="page-hero__sub">
            Compare tiers, track limits, and manage your plan. Public checkout stays in “Launching soon” mode until
            payments are enabled.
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
