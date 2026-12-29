"use client";

import { usePathname } from "next/navigation";
import { Crown, Sparkles } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import UserAvatar from "@/components/ui/UserAvatar";

function displayPlanName(plan: { planName?: string; name?: string; tier?: string }): string {
  const raw = (plan.planName || plan.name || "Free").replace(/\s*yearly$/i, "").trim();
  return raw || "Free";
}

/**
 * Mobile/desktop header identity chip: auto-generated profile picture plus the
 * signed-in user's plan label (Pro, Starter, Plus, Free). Replaces the old
 * dark-mode toggle spot in the header.
 */
export default function HeaderProfile() {
  const { account, accountReady, plan, nativeApp, openAuth } = useStudio();
  const pathname = usePathname() || "/";
  const paid = plan.effective === "PRO" || plan.tier !== "free";
  const planName = displayPlanName(plan);
  const firstName = account?.name?.trim().split(/\s+/)[0] || account?.email?.split("@")[0] || "";

  const body = (
    <>
      <span className="header-profile__avatar">
        <UserAvatar name={account?.name} email={account?.email} id={account?.id} size={32} online={Boolean(account)} />
      </span>
      <span className="header-profile__meta">
        <span className="header-profile__name">
          {accountReady ? (firstName || "Guest") : "…"}
        </span>
        <span className="header-profile__plan" data-tier={plan.tier} data-paid={paid ? "true" : "false"}>
          {paid ? <Crown size={10} aria-hidden="true" /> : <Sparkles size={10} aria-hidden="true" />}
          {planName}
        </span>
      </span>
    </>
  );

  const ariaLabel = account
    ? `${account.name || account.email} · ${planName} plan`
    : `Guest workspace · ${planName} plan — sign in`;

  const className = `header-profile${!accountReady ? " header-profile--loading" : ""}`;

  if (accountReady && account) {
    return (
      <a className={className} href="/dashboard" aria-label={ariaLabel} title={ariaLabel}>
        {body}
      </a>
    );
  }

  if (nativeApp) {
    return (
      <button type="button" className={className} aria-label={ariaLabel} title={ariaLabel} onClick={openAuth}>
        {body}
      </button>
    );
  }

  return (
    <a
      className={className}
      href={`/login?next=${encodeURIComponent(pathname)}`}
      aria-label={ariaLabel}
      title={ariaLabel}
    >
      {body}
    </a>
  );
}
