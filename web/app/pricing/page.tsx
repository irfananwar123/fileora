import type { Metadata } from "next";
import BillingHub from "@/components/pricing/BillingHub";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Fileora plans - Free, $3 Starter, $5 Plus, $10 Pro. Compare limits and manage your subscription.",
  alternates: { canonical: "/pricing" },
};

export default function PricingPage() {
  return (
    <main className="page page--billing">
      <section className="page-hero">
        <div className="shell">
          <span className="eyebrow eyebrow--violet">Simple pricing</span>
          <h1 className="page-hero__title">
            Plans that scale with your <span className="hl hl--violet">real workflow</span>.
          </h1>
          <p className="page-hero__sub">
            Start free. Upgrade when you need more power. Payments are shown as “Launching soon” until checkout is enabled.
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
