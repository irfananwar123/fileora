import type { Metadata } from "next";
import PricingPlans from "@/components/pricing/PricingPlans";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Fileora Studio pricing - free browser-side PDF tools, Pro for secure-server processing, big files and unlimited tasks.",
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
            Every browser-side tool is free forever. Pro adds the secure server, bigger files, unlimited tasks and
            the advanced studios.
          </p>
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
