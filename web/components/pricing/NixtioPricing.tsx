"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronLeft,
  Globe2,
  LayoutGrid,
  ShieldCheck,
} from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { fetchBillingOrderStatus, startPlanCheckout } from "@/lib/client/billing";
import { clearServerSessionCache } from "@/lib/client/serverJobs";
import { currencyCountryLabel, formatPlanPrice, useGeoCurrency } from "@/lib/geoCurrency";
import FlipNumber from "./FlipNumber";
import SilkWaveHeader, { type SilkVariant } from "./SilkWaveHeader";

export type PricingServiceGroup = {
  id: string;
  name: string;
  tools: string[];
};

type PlanId = "FREE" | "STARTER_3" | "PLUS_5" | "PRO_10";
type BillingChoice = "monthly" | "annually";

type PlanDisplay = {
  id: PlanId;
  name: string;
  tagline: string;
  variant: SilkVariant;
  featured?: boolean;
  badge?: string;
  monthlyUsd: number;
  monthlyInr: number;
  limits: string[];
  featuresTitle: string;
  features: string[];
};

/**
 * Pro Yearly is the only annual purchase the backend supports.
 * Backend price: ₹1,999 for 365 days. Regular price: ₹3,000 (33% off / save ₹1,001).
 * Display conversion outside India uses the USD base: $24 vs $40 regular.
 */
const PRO_ANNUAL = {
  usd: 24,
  inr: 1999,
  regularUsd: 40,
  regularInr: 3000,
} as const;

const ACCENTS: Record<SilkVariant, string> = {
  free: "#A7B4C8",
  starter: "#38BDF8",
  plus: "#E9B8FF",
  pro: "#34D399",
};

const PLANS: PlanDisplay[] = [
  {
    id: "FREE",
    name: "Free",
    tagline: "Essential PDF tools for quick everyday tasks — free forever, no card required.",
    variant: "free",
    monthlyUsd: 0,
    monthlyInr: 0,
    limits: [
      "Ads shown on every page",
      "Max 15 MB file, 25 pages, 3 tasks/day",
      "1 high-tier cloud tool trial per day",
      "Batch up to 2 files · standard queue",
      "1-day conversion history",
    ],
    featuresTitle: "Features",
    features: [
      "Core browser tools — merge, split, compress",
      "Private on-device processing",
      "Image tools & ID card maker",
      "No card required",
    ],
  },
  {
    id: "STARTER_3",
    name: "Starter",
    tagline: "For students and daily users who want an ad-free workspace and faster tools.",
    variant: "starter",
    monthlyUsd: 3,
    monthlyInr: 249,
    limits: [
      "100% ad-free workspace",
      "Max 50 MB file, 100 pages, 20 tasks/day",
      "20 high-tier tool runs/day",
      "Batch up to 5 files · priority queue",
      "7-day conversion history",
    ],
    featuresTitle: "Everything in Free, plus:",
    features: [
      "Ad-Free workspace",
      "Print Studio, Scan Enhance & Crop & Repair",
      "Form Filler, Bates Numbering, Organize PDF",
      "PDF to PNG / JPG / Text · Image & Text to PDF",
      "Excel to PDF, Web to PDF, Watermark PDF",
      "Lock & Unlock PDF",
    ],
  },
  {
    id: "PLUS_5",
    name: "Plus",
    tagline: "For office professionals who need OCR, AI summaries and Office conversions.",
    variant: "plus",
    featured: true,
    badge: "Most popular",
    monthlyUsd: 5,
    monthlyInr: 449,
    limits: [
      "100% ad-free workspace",
      "Max 150 MB file, unlimited daily tasks",
      "Batch up to 25 files + ZIP",
      "Higher priority queue · faster downloads",
      "30-day conversion history",
    ],
    featuresTitle: "Everything in Starter, plus:",
    features: [
      "OCR 100+ languages",
      "PDF to Word / Excel / PPT & Office Convert",
      "Summarize PDF, AI PDF Chat & Study AI",
      "Find & Replace PDF Editor",
      "25-file batch + ZIP · 30-day history",
    ],
  },
  {
    id: "PRO_10",
    name: "Pro",
    tagline: "For power users, CAs and teams that need security, e-sign and priority processing.",
    variant: "pro",
    monthlyUsd: 10,
    monthlyInr: 999,
    limits: [
      "100% ad-free + highest-priority queue lane",
      "Max 500 MB file, unlimited tasks & high-tier runs",
      "Batch up to 50 files + ZIP",
      "No processing delay · unthrottled downloads",
      "90-day conversion history",
    ],
    featuresTitle: "Everything in Plus, plus:",
    features: [
      "Bank to Excel & PDF to Excel / PPT",
      "CDR Sanitizer + Redact Audit",
      "E-Sign PAdES & Protect & Sign",
      "Mail Merge & Translate PDF",
      "Repair & Archive · 500 MB files",
    ],
  },
];

type PayNotice = {
  tone: "info" | "success" | "error";
  text: string;
  orderId?: string;
};

type CtaState = {
  label: string;
  disabled?: boolean;
  href?: string;
  onClick?: () => void;
  kind: "current" | "soon" | "upgrade" | "free";
};

function BillingToggle({
  billing,
  onChange,
  compact = false,
  annualTag,
}: {
  billing: BillingChoice;
  onChange: (next: BillingChoice) => void;
  compact?: boolean;
  annualTag?: string;
}) {
  return (
    <div className={`nx-toggle ${compact ? "nx-toggle--compact" : ""}`} role="group" aria-label="Billing period">
      {(["monthly", "annually"] as const).map((option) => {
        const active = billing === option;
        return (
          <button
            key={option}
            type="button"
            className={`nx-toggle__btn ${active ? "is-active" : ""}`}
            aria-pressed={active}
            onClick={() => onChange(option)}
          >
            <span className="nx-toggle__label">{option === "monthly" ? "Monthly" : "Annually"}</span>
            {option === "annually" && annualTag ? (
              <span className="nx-toggle__tag">{annualTag}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function NoticeBanner({
  notice,
  checking,
  onCheck,
}: {
  notice: PayNotice | null;
  checking: boolean;
  onCheck: () => void;
}) {
  if (!notice) return null;
  return (
    <div className={`nx-notice nx-notice--${notice.tone} mb-5`} role="status" aria-live="polite">
      <span className="nx-notice__dot" aria-hidden="true" />
      <div className="min-w-0 flex-1 text-[12.5px] leading-[1.55]">
        <strong>
          {notice.tone === "success"
            ? "Payment confirmed."
            : notice.tone === "error"
              ? "Payment not confirmed."
              : "Confirming payment."}
        </strong>{" "}
        {notice.text}
        {notice.orderId && notice.tone !== "success" ? (
          <button type="button" className="nx-notice__retry" disabled={checking} onClick={onCheck}>
            {checking ? "Checking..." : "Check payment status"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function PlanCard({
  plan,
  billing,
  price,
  period,
  note,
  cta,
}: {
  plan: PlanDisplay;
  billing: BillingChoice;
  price: string;
  period: string;
  note: string;
  cta: CtaState;
}) {
  const accent = ACCENTS[plan.variant];
  const baseCta =
    "nx-cta mt-0.5 inline-flex h-[44px] w-full items-center justify-center gap-2 rounded-full px-3 text-center font-semibold transition-all duration-200 disabled:cursor-not-allowed md:h-auto md:min-h-[38px] md:py-1.5 xl:min-h-[44px]";
  const ctaClass = plan.featured
    ? `nx-cta-metallic ${baseCta} ${cta.disabled ? "cursor-not-allowed opacity-70" : ""}`
    : `${baseCta} border ${
        cta.kind === "current" || cta.disabled
          ? "border-white/10 bg-white/[0.04]"
          : "border-white/15 bg-white/[0.06] hover:border-white/25 hover:bg-white/[0.12]"
      }`;
  const ctaLabel = (
    <span className={plan.featured ? "" : cta.kind === "current" || cta.disabled ? "text-white/60" : "text-white"}>
      {cta.label}
    </span>
  );

  return (
    <article
      data-plan-card={plan.id}
      className={`nx-card relative flex h-full flex-col overflow-hidden rounded-[24px] border bg-[#0F0F15] text-white transition duration-300 ${
        plan.featured
          ? "nx-card--featured border-white/20"
          : "border-white/10 hover:-translate-y-0.5 hover:border-white/[0.18]"
      }`}
    >
      <SilkWaveHeader variant={plan.variant} badge={plan.badge} />

      <div className="relative z-10 flex flex-1 flex-col gap-5 p-5 md:gap-3.5 md:p-3.5 xl:gap-5 xl:p-6">
        <div>
          <h3 className="text-[20px] font-semibold leading-none tracking-[-0.025em] text-white md:text-[16px] xl:text-[21px]">
            {plan.name}
          </h3>
          <p className="mt-2 min-h-[38px] text-[12.5px] leading-[1.55] text-[#8E8E9E] md:min-h-[34px] md:text-[10.5px] md:leading-[1.45] xl:min-h-[40px] xl:text-[12.5px]">
            {plan.tagline}
          </p>
        </div>

        <div>
          <div className="flex flex-wrap items-end gap-x-1.5 gap-y-0.5">
            <FlipNumber
              value={price}
              className="nx-price text-[34px] font-semibold leading-[0.95] tracking-[-0.045em] text-white md:text-[24px] xl:text-[38px]"
            />
            <span className="pb-[3px] text-[12px] font-medium text-[#8E8E9E] md:pb-[1px] md:text-[10px] xl:pb-[3px] xl:text-[13px]">
              {period}
            </span>
          </div>
          <p className="mt-2 min-h-[15px] text-[10.5px] leading-[1.4] text-[#8E8E9E]/85 md:min-h-[28px] xl:min-h-[16px] xl:text-[11px]">
            {note}
          </p>
        </div>

        {cta.href ? (
          <a href={cta.href} className={ctaClass}>
            {ctaLabel}
          </a>
        ) : (
          <button
            type="button"
            className={ctaClass}
            disabled={cta.disabled}
            aria-busy={cta.label === "Starting checkout..." || undefined}
            onClick={cta.onClick}
          >
            {ctaLabel}
          </button>
        )}

        <div>
          <h4 className="mb-2.5 text-[11.5px] font-semibold uppercase tracking-[0.1em] text-white/85 md:mb-2 md:text-[9.5px] xl:mb-2.5 xl:text-[11.5px]">
            Plan Limits
          </h4>
          <ul className="flex flex-col gap-2 md:gap-1.5 xl:gap-2">
            {plan.limits.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2 text-[11.5px] leading-[1.45] text-[#C6C6D4] md:gap-1.5 md:text-[10px] md:leading-[1.4] xl:text-[12.5px]"
              >
                <CheckCircle2 size={15} className="mt-[1px] shrink-0 md:h-[12px] md:w-[12px] xl:h-[15px] xl:w-[15px]" style={{ color: accent }} aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="h-px w-full bg-white/[0.07]" />

        <div className="flex-1">
          <h4 className="mb-2.5 text-[11.5px] font-semibold text-white md:mb-2 md:text-[10px] xl:mb-2.5 xl:text-[12.5px]">
            {plan.featuresTitle}
          </h4>
          <ul className="flex flex-col gap-2 md:gap-1.5 xl:gap-2">
            {plan.features.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2 text-[11.5px] leading-[1.5] text-[#A9A9B8] md:gap-1.5 md:text-[10px] md:leading-[1.4] xl:text-[12.5px]"
              >
                <Check size={13} className="mt-[2px] shrink-0 md:mt-[1px] md:h-[11px] md:w-[11px] xl:h-[13px] xl:w-[13px]" style={{ color: accent }} aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </article>
  );
}

function AnnualProCard({
  plan,
  price,
  regularPrice,
  offPercent,
  saveLabel,
  cta,
}: {
  plan: PlanDisplay;
  price: string;
  regularPrice: string;
  offPercent: number;
  saveLabel: string;
  cta: CtaState;
}) {
  const accent = ACCENTS.pro;
  const baseCta =
    "nx-cta nx-cta-metallic mt-0.5 inline-flex h-[46px] w-full items-center justify-center gap-2 rounded-full px-4 text-center font-semibold transition-all duration-200 disabled:cursor-not-allowed";
  return (
    <article
      data-plan-card={plan.id}
      data-billing="annually"
      className="nx-card nx-card--featured nx-annual relative flex h-full flex-col overflow-hidden rounded-[28px] border border-white/20 bg-[#0F0F15] text-white"
    >
      <SilkWaveHeader variant="pro" badge={`${offPercent}% OFF`} />

      <div className="nx-annual__body relative z-10 grid gap-6 p-5 md:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] md:gap-8 md:p-7 xl:gap-10 xl:p-9">
        <div className="nx-annual__lead flex min-w-0 flex-col gap-4">
          <div>
            <span className="nx-annual__eyebrow">Pro Yearly · 365 days</span>
            <h3 className="nx-annual__title mt-2 text-[30px] font-semibold leading-[1.02] tracking-[-0.035em] text-white md:text-[34px] xl:text-[40px]">
              {plan.name} <span className="nx-annual__title-accent">Yearly</span>
            </h3>
            <p className="mt-2.5 max-w-[420px] text-[12.5px] leading-[1.6] text-[#9A9AAB] xl:text-[13.5px]">
              {plan.tagline}
            </p>
          </div>

          <div className="nx-annual__price">
            <div className="flex flex-wrap items-end gap-x-2 gap-y-1">
              <FlipNumber
                value={price}
                className="nx-price text-[46px] font-semibold leading-[0.9] tracking-[-0.05em] text-white md:text-[50px] xl:text-[60px]"
              />
              <span className="nx-annual__period pb-[5px] text-[13px] font-medium text-[#9A9AAB] md:text-[12px] xl:text-[14px]">
                / yearly
              </span>
            </div>

            <div className="nx-annual__save-row">
              <span className="nx-annual__was">
                <span className="nx-annual__was-label">Regular</span>
                <s>{regularPrice}</s>
              </span>
              <span className="nx-annual__off">{offPercent}% OFF</span>
              <span className="nx-annual__save">Save {saveLabel}</span>
            </div>

            <p className="nx-annual__note">
              One payment of {price} for 365 days · no auto-renew
            </p>
          </div>

          {cta.href ? (
            <a href={cta.href} className={`${baseCta} ${cta.disabled ? "cursor-not-allowed opacity-70" : ""}`}>
              <span>{cta.label}</span>
            </a>
          ) : (
            <button
              type="button"
              className={`${baseCta} ${cta.disabled ? "cursor-not-allowed opacity-70" : ""}`}
              disabled={cta.disabled}
              aria-busy={cta.label === "Starting checkout..." || undefined}
              onClick={cta.onClick}
            >
              <span>{cta.label}</span>
            </button>
          )}

          <ul className="nx-annual__trust">
            <li>
              <ShieldCheck size={13} aria-hidden="true" /> Secure checkout by Cashfree
            </li>
            <li>
              <Check size={13} aria-hidden="true" /> Full Pro access for 365 days
            </li>
          </ul>
        </div>

        <div className="nx-annual__details grid min-w-0 gap-5 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2 xl:gap-6">
          <div>
            <h4 className="mb-2.5 text-[11.5px] font-semibold uppercase tracking-[0.1em] text-white/85">
              Plan Limits
            </h4>
            <ul className="flex flex-col gap-2">
              {plan.limits.map((item) => (
                <li key={item} className="flex items-start gap-2 text-[12px] leading-[1.45] text-[#C6C6D4]">
                  <CheckCircle2 size={15} className="mt-[1px] shrink-0" style={{ color: accent }} aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="mb-2.5 text-[11.5px] font-semibold tracking-[0.01em] text-white">
              {plan.featuresTitle}
            </h4>
            <ul className="flex flex-col gap-2">
              {plan.features.map((item) => (
                <li key={item} className="flex items-start gap-2 text-[12px] leading-[1.5] text-[#A9A9B8]">
                  <Check size={13} className="mt-[2px] shrink-0" style={{ color: accent }} aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function NixtioPricing({ services = [] }: { services?: PricingServiceGroup[] }) {
  const {
    plan: studioPlan,
    account,
    accountReady,
    refreshAccount,
    nativeApp,
    openAuth,
    toast,
  } = useStudio();
  const { info: geo } = useGeoCurrency();

  const [billing, setBilling] = useState<BillingChoice>("monthly");
  const [busy, setBusy] = useState<PlanId | null>(null);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState<PayNotice | null>(null);
  const [returnOrderId, setReturnOrderId] = useState<string | null>(null);
  const [showAllMobile, setShowAllMobile] = useState(false);
  const [slide, setSlide] = useState(0);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const verifiedOrderRef = useRef<string | null>(null);

  const isAdmin = String(account?.role || "").toLowerCase() === "admin" || account?.admin === true;
  const accountTier: PlanId = (studioPlan.planTier ||
    account?.planTier ||
    (isAdmin || studioPlan.effective === "PRO" ? "PRO_10" : "FREE")) as PlanId;
  const proPlan = PLANS.find((plan) => plan.id === "PRO_10") || PLANS[PLANS.length - 1];
  const annualPriceLabel = formatPlanPrice(geo, PRO_ANNUAL.usd, PRO_ANNUAL.inr);
  const annualRegularLabel = formatPlanPrice(geo, PRO_ANNUAL.regularUsd, PRO_ANNUAL.regularInr);
  const annualSaveLabel = formatPlanPrice(
    geo,
    PRO_ANNUAL.regularUsd - PRO_ANNUAL.usd,
    PRO_ANNUAL.regularInr - PRO_ANNUAL.inr,
  );
  const annualOffPercent = Math.max(
    0,
    Math.round(
      (1 - (geo.isIndia ? PRO_ANNUAL.inr / PRO_ANNUAL.regularInr : PRO_ANNUAL.usd / PRO_ANNUAL.regularUsd)) * 100,
    ),
  );
  const planLabelText = `${account?.planLabel || studioPlan.planLabel || account?.plan || studioPlan.name || ""} ${account?.billingCycle || studioPlan.billingCycle || ""}`.toLowerCase();
  const accountCycle: BillingChoice = accountTier !== "FREE" && ((account?.billingCycle || studioPlan.billingCycle) === "yearly" || planLabelText.includes("yearly"))
    ? "annually"
    : "monthly";

  useEffect(() => {
    try {
      const orderId = new URLSearchParams(window.location.search).get("order_id");
      if (orderId) setReturnOrderId(orderId);
    } catch {
      /* URL parsing is optional */
    }
  }, []);

  async function verifyOrder(orderId: string, nativeOutcome?: "verified" | "failed") {
    setChecking(true);
    setNotice({ tone: "info", orderId, text: "Confirming your payment securely with the server." });
    try {
      const result = await fetchBillingOrderStatus(orderId);
      if (result.requiresAuth) {
        clearServerSessionCache();
        refreshAccount?.();
        setNotice({
          tone: "error",
          orderId,
          text: result.error || "Sign in with the account used for payment to confirm this order.",
        });
        return;
      }
      if (result.error) {
        setNotice({ tone: "error", orderId, text: result.error });
        return;
      }
      if (result.paid) {
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete("order_id");
          window.history.replaceState({}, "", url.pathname + url.search + url.hash);
        } catch {
          /* URL cleanup is optional */
        }
        setReturnOrderId(null);
        setNotice({ tone: "success", text: "Your plan is active and limits are updated." });
        toast?.("Payment confirmed. Your plan is active.", "success");
        clearServerSessionCache();
        await refreshAccount?.();
        return;
      }
      if (result.status === "FAILED" || result.status === "REFUNDED") {
        setNotice({ tone: "error", orderId, text: "Payment was not completed. No paid plan was activated." });
        return;
      }
      setNotice({
        tone: "info",
        orderId,
        text:
          nativeOutcome === "failed"
            ? "Payment was cancelled or not completed. If money was deducted, check the payment status again in a moment."
            : "Payment is not confirmed yet. If you completed payment, check the status again in a moment.",
      });
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    if (!returnOrderId || !accountReady) return;
    if (!account) {
      setNotice({
        tone: "info",
        orderId: returnOrderId,
        text: "Sign in with the account used for payment to confirm your order.",
      });
      return;
    }
    if (verifiedOrderRef.current === returnOrderId) return;
    verifiedOrderRef.current = returnOrderId;
    void verifyOrder(returnOrderId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnOrderId, accountReady, account?.id]);

  async function startCheckout(plan: PlanDisplay) {
    if (busy || checking) return;
    if (plan.id === "FREE") return;
    setBusy(plan.id);
    setNotice(null);
    try {
      const result = await startPlanCheckout({
        planTier: plan.id,
        billingCycle: billing === "annually" ? "yearly" : "monthly",
        nativeApp,
      });
      if (!result.ok) {
        if (result.requiresAuth) {
          if (nativeApp) openAuth();
          else window.location.href = `/login?next=${encodeURIComponent("/pricing")}`;
          return;
        }
        setNotice({ tone: "error", text: result.error });
        toast?.(result.error, "error");
        return;
      }
      if (result.orderId) await verifyOrder(result.orderId, result.nativeOutcome);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Checkout could not be started.";
      setNotice({ tone: "error", text: message });
      toast?.(message, "error");
    } finally {
      setBusy(null);
    }
  }

  function ctaFor(plan: PlanDisplay, current: boolean): CtaState {
    if (current) return { label: "Current Plan ✓", disabled: true, kind: "current" };
    if (plan.id === "FREE") return { label: "Start Free", href: "/tools", kind: "free" };
    if (accountReady && !studioPlan.paymentsEnabled) {
      return { label: "Launching Soon (Cashfree)", disabled: true, kind: "soon" };
    }
    return {
      label:
        busy === plan.id
          ? "Starting checkout..."
          : billing === "annually" && plan.id === "PRO_10"
            ? "Get Pro Yearly"
            : "Upgrade",
      disabled: Boolean(busy || checking),
      kind: "upgrade",
      onClick: () => void startCheckout(plan),
    };
  }

  function priceFor(plan: PlanDisplay): string {
    return formatPlanPrice(geo, plan.monthlyUsd, plan.monthlyInr);
  }

  function periodFor(plan: PlanDisplay): string {
    if (plan.id === "FREE") return "/ forever";
    return "/ monthly";
  }

  function noteFor(plan: PlanDisplay): string {
    if (plan.id === "FREE") return "Free forever · no card required";
    return "One-time payment · 30-day access";
  }

  function isCurrentFor(plan: PlanDisplay): boolean {
    if (plan.id === "FREE") return accountTier === "FREE";
    return accountTier === plan.id && accountCycle === billing;
  }

  function renderCard(plan: PlanDisplay) {
    return (
      <PlanCard
        key={plan.id}
        plan={plan}
        billing={billing}
        price={priceFor(plan)}
        period={periodFor(plan)}
        note={noteFor(plan)}
        cta={ctaFor(plan, isCurrentFor(plan))}
      />
    );
  }

  function renderAnnualCard() {
    return (
      <AnnualProCard
        plan={proPlan}
        price={annualPriceLabel}
        regularPrice={annualRegularLabel}
        offPercent={annualOffPercent}
        saveLabel={annualSaveLabel}
        cta={ctaFor(proPlan, isCurrentFor(proPlan))}
      />
    );
  }

  const noticeNode = (
    <NoticeBanner
      notice={notice}
      checking={checking}
      onCheck={() => {
        if (notice?.orderId) void verifyOrder(notice.orderId);
      }}
    />
  );

  const onCarouselScroll = () => {
    const el = trackRef.current;
    if (!el) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>("[data-plan-card]"));
    if (!items.length) return;
    const trackRect = el.getBoundingClientRect();
    const center = trackRect.left + trackRect.width / 2;
    let nearest = 0;
    let distance = Number.POSITIVE_INFINITY;
    items.forEach((item, index) => {
      const itemRect = item.getBoundingClientRect();
      const delta = Math.abs(itemRect.left + itemRect.width / 2 - center);
      if (delta < distance) {
        distance = delta;
        nearest = index;
      }
    });
    setSlide(nearest);
  };

  const goToSlide = (index: number) => {
    const el = trackRef.current;
    if (!el) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>("[data-plan-card]"));
    const item = items[index];
    if (!item) return;
    const trackRect = el.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    const target = el.scrollLeft + (itemRect.left - trackRect.left) - (el.clientWidth - itemRect.width) / 2;
    el.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
    setSlide(index);
  };

  return (
    <div className="nx-page min-h-screen w-full">
      <div className="mx-auto w-full max-w-[1200px] px-4 pb-16 md:px-6 md:py-8 xl:px-8">
        {/* ------------------------------- mobile ------------------------------- */}
        <div className="md:hidden">
          <div className="nx-mobile-top -mx-4 mb-5 flex items-center justify-between border-b border-white/[0.06] bg-[#09090E]/85 px-4 py-3 backdrop-blur-xl">
            <a
              href="/"
              className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#16161F] px-3 py-2 text-[12.5px] font-semibold text-white/90 transition hover:border-white/20 hover:bg-[#1C1C27]"
            >
              <ChevronLeft size={15} aria-hidden="true" />
              Pricing
            </a>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Notifications"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#16161F] text-white/85 transition hover:border-white/20 hover:bg-[#1C1C27]"
                onClick={() => toast?.("You're all caught up — no new notifications.", "default")}
              >
                <Bell size={17} aria-hidden="true" />
              </button>
              <a
                href="/tools"
                aria-label="Open all tools"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#16161F] text-white/85 transition hover:border-white/20 hover:bg-[#1C1C27]"
              >
                <LayoutGrid size={17} aria-hidden="true" />
              </a>
            </div>
          </div>

          {noticeNode}

          <div className="mb-5">
            <h1 className="text-[25px] font-semibold leading-[1.08] tracking-[-0.035em] text-white">
              Choose the Perfect Plan for You
            </h1>
            <p className="mt-2 text-[12.5px] leading-[1.55] text-[#8E8E9E]">
              Choose a plan that works faster with advanced PDF intelligence, zero ads, and priority processing.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <BillingToggle
                billing={billing}
                onChange={setBilling}
                compact
                annualTag={`-${annualOffPercent}%`}
              />
              <span className="nx-currency-hint">
                <Globe2 size={12} aria-hidden="true" /> {currencyCountryLabel(geo)}
              </span>
            </div>
            {billing === "annually" ? (
              <p className="nx-billing-hint mt-2.5">
                Yearly billing is Pro-only · {annualPriceLabel} for 365 days
              </p>
            ) : null}
          </div>

          {billing === "annually" ? (
            <div className="nx-annual-wrap">{renderAnnualCard()}</div>
          ) : showAllMobile ? (
            <div className="flex flex-col gap-4">
              {PLANS.map((plan) => renderCard(plan))}
            </div>
          ) : (
            <>
              <div
                ref={trackRef}
                className="nx-carousel -mx-4"
                onScroll={onCarouselScroll}
                aria-label="Pricing plans carousel"
              >
                {PLANS.map((plan) => (
                  <div key={plan.id} className="nx-carousel__item">
                    {renderCard(plan)}
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-center gap-1.5" aria-label="Carousel position">
                {PLANS.map((plan, index) => (
                  <button
                    key={plan.id}
                    type="button"
                    aria-label={`Show ${plan.name} plan`}
                    aria-current={slide === index ? "true" : undefined}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      slide === index ? "w-5 bg-[#B8A3D9]" : "w-1.5 bg-white/20 hover:bg-white/40"
                    }`}
                    onClick={() => goToSlide(index)}
                  />
                ))}
              </div>
            </>
          )}

          {billing === "monthly" ? (
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 transition hover:border-white/20 hover:bg-white/[0.08]"
                onClick={() => setShowAllMobile((value) => !value)}
              >
                <span className="text-[12px] font-semibold text-white/85">
                  {showAllMobile ? "View as Carousel" : "View All Plans"}
                </span>
              </button>
            </div>
          ) : null}
        </div>

        {/* ------------------------------- desktop ------------------------------ */}
        <div className="hidden md:block">
          {noticeNode}
          <div className="mb-8 flex items-end justify-between gap-5 xl:mb-10">
            <div className="min-w-0">
              <div className="mb-3 lg:hidden">
                <a
                  href="/"
                  className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#16161F] px-3 py-1.5 text-[11.5px] font-semibold text-white/85 transition hover:border-white/20 hover:bg-[#1C1C27]"
                >
                  <ChevronLeft size={14} aria-hidden="true" /> Home
                </a>
              </div>
              <h1 className="text-[27px] font-semibold leading-[1.08] tracking-[-0.035em] text-white md:text-[30px] lg:text-[27px] xl:text-[42px]">
                Choose the Perfect Plan for You
              </h1>
              <p className="mt-3 max-w-[560px] text-[12.5px] leading-[1.6] text-[#9A9AAB] lg:text-[13.5px] xl:text-[14.5px]">
                Choose a plan that works faster with advanced PDF intelligence, zero ads, and priority processing.
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              <BillingToggle billing={billing} onChange={setBilling} annualTag={`-${annualOffPercent}%`} />
              <span className="nx-currency-hint">
                <Globe2 size={12} aria-hidden="true" /> {currencyCountryLabel(geo)}
              </span>
              {billing === "annually" ? (
                <span className="nx-billing-hint">Pro-only yearly · {annualPriceLabel} for 365 days</span>
              ) : null}
            </div>
          </div>

          {billing === "annually" ? (
            <div className="nx-annual-wrap">{renderAnnualCard()}</div>
          ) : (
            <div className="grid grid-cols-4 items-stretch gap-3 lg:gap-4 xl:gap-5">
              {PLANS.map((plan) => renderCard(plan))}
            </div>
          )}

          <div className="mt-7 flex flex-wrap items-center justify-center gap-x-7 gap-y-2 text-[11.5px] text-[#8E8E9E]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-[#B8A3D9]" aria-hidden="true" /> Secure checkout by Cashfree
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check size={14} className="text-[#B8A3D9]" aria-hidden="true" /> One-time payments · no auto-renew
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Globe2 size={14} className="text-[#B8A3D9]" aria-hidden="true" /> Local display currency · billed in INR
            </span>
          </div>
        </div>

        {/* --------------------------- free access split --------------------------- */}
        <section className="mt-10 rounded-[24px] border border-white/10 bg-[#0F0F15]/85 p-5 md:mt-12 md:p-7" aria-label="Free plan access details">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <span className="nx-kicker">Free plan, clearly explained</span>
              <h2 className="mt-2 text-[21px] font-semibold tracking-[-0.03em] text-white md:text-[26px]">
                Free tools you can use anytime ? and cloud tools you can try.
              </h2>
              <p className="mt-2 max-w-[760px] text-[12.5px] leading-[1.7] text-[#9A9AAB] md:text-[13.5px]">
                File to PDF keeps everyday browser tools free, and gives every free account a limited daily trial of advanced cloud tools so you can test premium quality before upgrading.
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <div className="rounded-[20px] border border-emerald-400/20 bg-emerald-400/[0.04] p-5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300"><Check size={16} aria-hidden="true" /></span>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-300/90">Free browser tools</p>
                  <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-white">Unlimited on your device</h3>
                </div>
              </div>
              <p className="mt-3 text-[12.5px] leading-[1.7] text-[#AEB7C6]">
                These run locally in your browser for free users ? no cloud-task quota used.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {["Merge PDF","Split PDF","Split by Size","Compress PDF","Rotate PDF","Extract Pages","Remove Blank Pages","Add Page Numbers","Inspect PDF","JPG to PNG","PNG to JPG","WebP to PNG","Image to WebP","Resize Image","ID Card Maker"].map((t) => (
                  <span key={t} className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-white/85">{t}</span>
                ))}
              </div>
              <p className="mt-4 text-[11.5px] text-emerald-200/85">Unlimited use ? Private on-device processing ? No cloud task consumed</p>
            </div>

            <div className="rounded-[20px] border border-[#B8A3D9]/25 bg-[#B8A3D9]/[0.05] p-5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#B8A3D9]/15 text-[#D7C8F2]"><ShieldCheck size={16} aria-hidden="true" /></span>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#D7C8F2]/90">Free cloud tools</p>
                  <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-white">Limited daily access</h3>
                </div>
              </div>
              <p className="mt-3 text-[12.5px] leading-[1.7] text-[#BDB7CB]">
                Advanced server-powered tools use secure cloud processing. Free accounts get limited daily access so you can try them.
              </p>
              <div className="mt-4 grid gap-2 text-[12px] text-white/88 sm:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-black/10 px-3 py-2"><strong className="text-white">3 cloud tasks/day</strong><div className="mt-0.5 text-[11px] text-[#A9A3B8]">Total server tasks on Free plan</div></div>
                <div className="rounded-xl border border-white/10 bg-black/10 px-3 py-2"><strong className="text-white">1 high-tier trial/day</strong><div className="mt-0.5 text-[11px] text-[#A9A3B8]">Try a premium cloud tool daily</div></div>
                <div className="rounded-xl border border-white/10 bg-black/10 px-3 py-2"><strong className="text-white">15 MB / 25 pages</strong><div className="mt-0.5 text-[11px] text-[#A9A3B8]">Per file on Free cloud tasks</div></div>
                <div className="rounded-xl border border-white/10 bg-black/10 px-3 py-2"><strong className="text-white">Standard queue</strong><div className="mt-0.5 text-[11px] text-[#A9A3B8]">Priority &amp; higher limits on paid plans</div></div>
              </div>
              <p className="mt-4 text-[11.5px] text-[#CFC6DE]">Cloud tools include PDF to Word/Excel/PPT, OCR, Protect/Unlock, Organize, Web to PDF, Watermark, eSign, and more (availability depends on plan/tool).</p>
            </div>
          </div>
        </section>

        {/* ------------------------------- services ----------------------------- */}
        <section className="mt-12 rounded-[24px] border border-white/10 bg-[#0F0F15]/85 p-5 md:mt-14 md:p-7">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <span className="nx-kicker">Included with every plan</span>
              <h2 className="mt-2 text-[21px] font-semibold tracking-[-0.03em] text-white md:text-[26px]">
                Every File to PDF service, in one place.
              </h2>
            </div>
            <a
              href="/tools"
              className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#C9B8E8] transition hover:text-white"
            >
              Browse all tools <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>

          {services.length ? (
            <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {services.map((group) => (
                <div key={group.id}>
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/80">
                    {group.name}
                  </h3>
                  <p className="mt-1.5 text-[12px] leading-[1.65] text-[#8E8E9E]">
                    {group.tools.join(" · ")}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          <div className="mt-6 border-t border-white/[0.07] pt-5 text-[11.5px] leading-[1.7] text-[#8A8A9A]">
            <p>
              <strong className="text-white/80">Plan notes:</strong> Free is ₹0. Monthly paid plans (Starter ₹249,
              Plus ₹449, Pro ₹999) are one-time 30-day purchases. Annual billing is available on Pro only — Pro
              Yearly is ₹1999 for 365 days (regular ₹3000, 33% off, save ₹1001). No auto-renew — after expiry, your
              account reverts to Free unless you purchase again.
              International prices are approximate display conversions; Cashfree checkout is processed in INR. See{" "}
              <a className="text-[#C9B8E8] underline underline-offset-2 hover:text-white" href="/refunds-cancellations">
                Refunds &amp; Cancellations
              </a>{" "}
              and{" "}
              <a className="text-[#C9B8E8] underline underline-offset-2 hover:text-white" href="/billing">
                Billing
              </a>
              .
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
