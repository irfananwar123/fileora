/**
 * Frontend mirror of the server entitlement rule. The server always decides
 * (see fileora/entitlements.py); this is only for optimistic UI gating.
 */
export type EntitlementUser = {
  role?: string;
  plan?: string;
  proExpiresAt?: string | null;
} | null;

export type EffectivePlan = "FREE" | "PRO";

export function getEffectivePlan(user: EntitlementUser): EffectivePlan {
  if (!user) return "FREE";
  if (String(user.role || "").toUpperCase() === "ADMIN") return "PRO";
  if (String(user.plan || "").toUpperCase() === "PRO") {
    if (!user.proExpiresAt) return "PRO";
    const expires = new Date(user.proExpiresAt);
    if (!Number.isNaN(expires.getTime()) && expires > new Date()) return "PRO";
  }
  return "FREE";
}

export function isAdFree(user: EntitlementUser): boolean {
  return getEffectivePlan(user) === "PRO";
}
