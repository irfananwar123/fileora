/**
 * Frontend mirror of the server entitlement rule. The server always decides
 * (see fileora/entitlements.py); this is only for optimistic UI gating.
 */
export type EntitlementUser = {
  role?: string;
  plan?: string;
  proExpiresAt?: string | null;
  effectivePlan?: string;
  paymentsEnabled?: boolean;
} | null;

export type EffectivePlan = "FREE" | "PRO";

export function getEffectivePlan(user: EntitlementUser): EffectivePlan {
  if (!user) return "FREE";
  if (String(user.effectivePlan || "").toUpperCase() === "PRO") return "PRO";
  if (String(user.role || "").toUpperCase() === "ADMIN") return "PRO";
  if (user.paymentsEnabled !== true) return "FREE";
  const stored = String(user.plan || "").toUpperCase();
  if (!["PRO", "TEAM", "ENTERPRISE", "BUSINESS", "PREMIUM"].includes(stored)) return "FREE";
  if (!user.proExpiresAt) return "FREE";
  const expires = new Date(user.proExpiresAt);
  if (!Number.isNaN(expires.getTime()) && expires > new Date()) return "PRO";
  return "FREE";
}

export function isAdFree(user: EntitlementUser): boolean {
  return getEffectivePlan(user) === "PRO";
}
