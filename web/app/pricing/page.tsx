import type { Metadata } from "next";
import BillingHub from "@/components/pricing/BillingHub";
import { TOOLS, CATEGORIES } from "@/lib/tools";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Fileora pricing in INR. Free ₹0, Starter ₹249, Plus ₹449, Pro ₹999 (30-day one-time plans) and Pro Yearly ₹1999/year (regular ₹3000/year) for all tools and advanced features.",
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
            Start free. Upgrade when you need more power. Monthly plans are shown in INR (₹) as one-time 30-day purchases, and Pro Yearly gives you every tool and advanced feature for a full year at ₹1999/year (regular ₹3000/year). No auto-renew — after expiry, your account reverts to Free unless you purchase again.
          </p>
        </div>
      </section>
      <section className="section" aria-labelledby="billing-plans-heading">
        <div className="shell">
          <BillingHub />
        </div>
      </section>

      <section className="section section--tight" aria-labelledby="pricing-services">
        <div className="shell" style={{ display: "grid", gap: 20 }}>
          <div className="history-card">
            <div className="history-card__head">
              <span className="history-card__title" id="pricing-services">Actual services included</span>
              <span className="badge">{TOOLS.length} tools</span>
            </div>
            <div className="panel__body policy-prose">
              <p>Fileora provides the following PDF and file-processing services (availability depends on your plan and the tool’s processing mode):</p>
              <div style={{ display: "grid", gap: 14 }}>
                {CATEGORIES.filter((c) => c.id !== "all").map((cat) => {
                  const items = TOOLS.filter((t) => t.category === cat.id);
                  if (!items.length) return null;
                  return (
                    <div key={cat.id}>
                      <h3>{cat.name}</h3>
                      <p>{items.map((t) => t.name).join(", ")}.</p>
                    </div>
                  );
                })}
              </div>
              <p className="policy-note"><strong>Plan notes:</strong> Free plan is ₹0. Monthly paid plans (Starter ₹249, Plus ₹449, Pro ₹999) are one-time 30-day purchases in INR with no auto-renew. Pro Yearly is ₹1999/year (regular ₹3000/year) for 365 days and unlocks all tools and advanced features, also one-time with no auto-renew. Feature/limit access is shown in the plan cards above. For payment issues, see <a href="/refunds-cancellations">Refunds &amp; Cancellations</a>.</p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
