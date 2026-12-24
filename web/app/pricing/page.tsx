import type { Metadata } from "next";
import PricingPlans from "@/components/pricing/PricingPlans";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Fileora Studio pricing - a free account unlocks every tool; Pro adds big files, unlimited server tasks and priority processing.",
};

export default function PricingPage() {
  return (
    <>
      <section className="hero" style={{ paddingBottom: 8 }}>
        <div className="shell" style={{ display: "grid", justifyItems: "center", textAlign: "center", gap: 16 }}>
          <span className="eyebrow eyebrow--lime">Simple pricing</span>
          <h1 className="section-title" style={{ maxWidth: 820 }}>
            Free to start. Pro when the documents get serious.
          </h1>
          <p className="section-sub" style={{ maxWidth: 640 }}>
            Create a free account to unlock every tool. Pro adds bigger files, unlimited server tasks and
            the advanced studios.
          </p>
          <a className="btn btn--secondary" href="/billing" style={{ marginTop: 6 }}>Open Subscription &amp; Usage Hub</a>
        </div>
      </section>
      <section className="section section--tight">
        <div className="shell">
          <PricingPlans />
        </div>
      </section>
    </>
  );
}
