import type { Metadata } from "next";
import NixtioPricing, { type PricingServiceGroup } from "@/components/pricing/NixtioPricing";
import { TOOLS, CATEGORIES } from "@/lib/tools";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "File to PDF pricing: Free ₹0, Starter ₹249, Plus ₹449, Pro ₹999 (30-day one-time plans) and Pro Yearly ₹1999/year (regular ₹3000/year). Prices shown in INR for India and local currency estimates worldwide.",
  alternates: { canonical: "/pricing" },
};

export default function PricingPage() {
  const services: PricingServiceGroup[] = CATEGORIES.filter((category) => category.id !== "all")
    .map((category) => ({
      id: category.id,
      name: category.name,
      tools: TOOLS.filter((tool) => tool.category === category.id).map((tool) => tool.name),
    }))
    .filter((group) => group.tools.length > 0);

  return <NixtioPricing services={services} />;
}
