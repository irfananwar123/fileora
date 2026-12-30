"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { usePathname } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Crown,
  History,
  Home,
  LayoutDashboard,
  LayoutGrid,
  Layers,
  LogOut,
  Minimize2,
  MoreHorizontal,
  PenLine,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  UserRound,
  ChevronsUpDown,
  type LucideIcon,
} from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { ALL_TOOLS, categoryName, getTool, type Tool } from "@/lib/tools";

const PIN_KEY = "fileora-pinned-tools";

const PLAN_SHORTCUTS = [
  { tier: "FREE", name: "Free", price: "₹0" },
  { tier: "STARTER_3", name: "Starter", price: "₹249" },
  { tier: "PLUS_5", name: "Plus", price: "₹449" },
  { tier: "PRO_10", name: "Pro", price: "₹999" },
] as const;

type CategoryLink = {
  group: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  from: string;
  to: string;
  glow: string;
};

const CATEGORY_LINKS: CategoryLink[] = [
  { group: "organize", label: "Organize & Merge", hint: "Join, split, rotate & arrange", icon: Layers, from: "#5B7CFF", to: "#2327D6", glow: "rgba(59,91,255,0.55)" },
  { group: "optimize", label: "Compress & Scan", hint: "Shrink size & clean scans", icon: Minimize2, from: "#34D399", to: "#0E9F6E", glow: "rgba(16,185,129,0.5)" },
  { group: "office-ai", label: "Office & AI", hint: "Convert, OCR & summarize", icon: Sparkles, from: "#A78BFA", to: "#7C3AED", glow: "rgba(139,92,246,0.5)" },
  { group: "security", label: "Sign & Security", hint: "Sign, lock, redact & protect", icon: ShieldCheck, from: "#F59E0B", to: "#E11D48", glow: "rgba(225,29,72,0.45)" },
];

function SectionLabel({ children, dark, hint }: { children: ReactNode; dark: boolean; hint?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-2 px-2.5 pb-1.5 pt-1 ${dark ? "text-white/35" : "text-[#3d3b45]"}`}>
      <span className="text-[10px] font-bold uppercase tracking-[0.14em]">{children}</span>
      {hint ? <span className={`text-[9.5px] font-semibold normal-case tracking-normal ${dark ? "text-white/30" : "text-[#4c4a55]"}`}>{hint}</span> : null}
    </div>
  );
}

function SidebarLink({
  href,
  icon: Icon,
  label,
  sublabel,
  active = false,
  dark,
  onClick,
  trailing,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  sublabel?: string;
  active?: boolean;
  dark: boolean;
  onClick?: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
  trailing?: ReactNode;
}) {
  const activeCls = dark
    ? "border-white/10 bg-[#181820] shadow-[0_1px_0_rgba(255,255,255,0.04)]"
    : "border-black/[0.06] bg-white shadow-[0_6px_18px_-12px_rgba(5,5,5,0.35)]";
  const idleCls = dark ? "border-transparent hover:bg-white/[0.05]" : "border-transparent hover:bg-black/[0.04]";
  /* NOTE: unlayered `a { color: inherit }` in globals.css outranks Tailwind text colors on
     anchors, so label colors live on inner spans/icons instead. */
  const textActive = dark ? "text-white" : "text-[#050505]";
  const textIdle = dark ? "text-white/65 group-hover:text-white" : "text-[#111015] group-hover:text-[#050505]";
  const subActive = dark ? "text-white/55" : "text-[#2f2d37]";
  const subIdle = dark ? "text-white/40" : "text-[#3d3b45]";

  return (
    <a
      href={href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`group relative flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2.5 text-[12.5px] font-medium transition ${active ? activeCls : idleCls}`}
    >
      {active ? (
        <span
          aria-hidden="true"
          className={`absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full ${dark ? "bg-[#B8A3D9]" : "bg-[#050505]"}`}
        />
      ) : null}
      <Icon
        size={16}
        strokeWidth={1.9}
        className={`mt-0.5 shrink-0 ${active ? textActive : textIdle}`}
        aria-hidden="true"
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`block break-words leading-snug ${active ? textActive : textIdle}`}>{label}</span>
        {sublabel ? (
          <span className={`mt-1 block break-words text-[10.5px] font-normal leading-[1.4] ${active ? subActive : subIdle}`}>
            {sublabel}
          </span>
        ) : null}
      </span>
      {trailing ? <span className="mt-0.5 shrink-0 self-start">{trailing}</span> : null}
    </a>
  );
}

export default function AppSidebar() {
  const pathname = usePathname() || "/";
  const {
    account,
    accountReady,
    plan,
    setPaletteOpen,
    setDrawerOpen,
    openAuth,
    signOut,
    nativeApp,
  } = useStudio();

  const dark = pathname === "/pricing" || pathname.startsWith("/pricing/");
  const [wsOpen, setWsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [pins, setPins] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [hash, setHash] = useState("");
  const wsRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const [navScroll, setNavScroll] = useState({ up: false, down: false });

  /* ------------------------------ route sync ------------------------------ */
  useEffect(() => {
    const sync = () => {
      setSearch(window.location.search || "");
      setHash(window.location.hash || "");
    };
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    window.addEventListener("fileora:tools-filter", sync as EventListener);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("fileora:tools-filter", sync as EventListener);
    };
  }, []);

  useEffect(() => {
    setWsOpen(false);
    setProfileOpen(false);
  }, [pathname]);

  /* -------------------------- pinned tools (local) -------------------------- */
  useEffect(() => {
    const load = () => {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(PIN_KEY) || "[]");
        setPins(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : []);
      } catch {
        setPins([]);
      }
    };
    load();
    const onPins = () => load();
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === PIN_KEY) load();
    };
    window.addEventListener("fileora:pins-changed", onPins);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("fileora:pins-changed", onPins);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const pinnedTools = useMemo(
    () => pins.map((id) => getTool(id)).filter((tool): tool is Tool => Boolean(tool)),
    [pins],
  );

  /* --------------------------- outside click close -------------------------- */
  useEffect(() => {
    if (!wsOpen && !profileOpen) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (wsOpen && !wsRef.current?.contains(target)) setWsOpen(false);
      if (profileOpen && !profileRef.current?.contains(target)) setProfileOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setWsOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [wsOpen, profileOpen]);

  /* ------------------ scroll to History after /#history nav ----------------- */
  useEffect(() => {
    if (pathname !== "/" || typeof window === "undefined") return;
    if (window.location.hash !== "#history") return;
    let tries = 0;
    let timer: number | undefined;
    const attempt = () => {
      const element = document.getElementById("history");
      if (element) {
        element.scrollIntoView({ behavior: "smooth", block: "start" });
        return true;
      }
      return false;
    };
    if (attempt()) return;
    timer = window.setInterval(() => {
      tries += 1;
      if (attempt() || tries >= 16) window.clearInterval(timer);
    }, 250);
    return () => {
      if (timer) window.clearInterval(timer);
    };
  }, [pathname]);

  /* --------------------------- sidebar wheel scroll ------------------------- */
  const updateNavScroll = useCallback(() => {
    const element = navRef.current;
    if (!element) return;
    const up = element.scrollTop > 6;
    const down = element.scrollTop + element.clientHeight < element.scrollHeight - 6;
    setNavScroll((current) => (current.up === up && current.down === down ? current : { up, down }));
  }, []);

  useEffect(() => {
    const element = navRef.current;
    if (!element) return;
    updateNavScroll();
    element.addEventListener("scroll", updateNavScroll, { passive: true });
    window.addEventListener("resize", updateNavScroll);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updateNavScroll);
      observer.observe(element);
      Array.from(element.children).forEach((child) => observer?.observe(child));
    }
    return () => {
      element.removeEventListener("scroll", updateNavScroll);
      window.removeEventListener("resize", updateNavScroll);
      observer?.disconnect();
    };
  }, [updateNavScroll, pathname, pins.length, account, accountReady]);

  const scrollNav = (direction: 1 | -1) => {
    const element = navRef.current;
    if (!element) return;
    element.scrollBy({ top: direction * 190, behavior: "smooth" });
  };

  /* Native wheel scrolling for the sidebar: Lenis is bypassed via
     data-lenis-prevent, and stopping propagation keeps the page still while
     the pointer is over the menu. */
  const onNavWheel = (event: ReactWheelEvent<HTMLElement>) => {
    event.stopPropagation();
  };

  /* -------------------------------- derived -------------------------------- */
  const isAdmin = String(account?.role || "").toLowerCase() === "admin" || account?.admin === true;
  const tier = (plan.planTier || account?.planTier || (plan.effective === "PRO" ? "PRO_10" : "FREE")) as string;
  const planSubtitle =
    tier === "STARTER_3"
      ? "Starter ₹249"
      : tier === "PLUS_5"
        ? "Plus ₹449"
        : tier === "PRO_10"
          ? plan.billingCycle === "yearly"
            ? "Pro Yearly ₹1,999"
            : "Pro ₹999"
          : "Free Plan";

  const toolsPage = pathname === "/tools" || pathname.startsWith("/tools/");
  const activeGroup = toolsPage ? new URLSearchParams(search).get("group") || "" : "";
  const isToolPage = pathname !== "/" && !toolsPage && Boolean(getTool(pathname.slice(1)));
  const allToolsActive = toolsPage ? !activeGroup : isToolPage;

  const shell = dark
    ? "bg-[#0B0B0F] border-white/[0.08] text-white"
    : "bg-[#FAF9FA] border-black/[0.07] text-[#050505]";
  const muted = dark ? "text-white/45" : "text-[#35333d]";
  const divider = dark ? "border-white/[0.07]" : "border-black/[0.06]";
  const popPanel = dark
    ? "border-white/10 bg-[#14141C] text-white shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]"
    : "border-black/[0.08] bg-white text-[#050505] shadow-[0_24px_60px_-24px_rgba(5,5,5,0.35)]";
  const popItem = dark
    ? "nx-pop-item flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/75 transition hover:bg-white/[0.06] hover:text-white"
    : "nx-pop-item flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[#1d1c22] transition hover:bg-black/[0.04] hover:text-[#050505]";

  const cardCls = dark
    ? "border-white/[0.08] bg-white/[0.035] hover:border-white/[0.15] hover:bg-white/[0.06]"
    : "border-black/[0.07] bg-white/70 hover:border-black/[0.12] hover:bg-white";

  const openToolsOverlay = () => {
    try {
      window.dispatchEvent(new CustomEvent("fileora:open-tools"));
    } catch {
      /* ignore */
    }
  };

  const onHistoryClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (pathname !== "/") return;
    const element = document.getElementById("history");
    if (!element) return;
    event.preventDefault();
    element.scrollIntoView({ behavior: "smooth", block: "start" });
    try {
      window.history.replaceState({}, "", "/#history");
    } catch {
      /* ignore */
    }
    setHash("#history");
  };

  const goToolsGroup = (event: ReactMouseEvent<HTMLAnchorElement>, group: string) => {
    if (pathname !== "/tools") return;
    event.preventDefault();
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("group");
      url.searchParams.set("group", group);
      window.history.pushState({}, "", url.pathname + url.search);
      setSearch(url.search);
      window.dispatchEvent(new CustomEvent("fileora:tools-filter"));
    } catch {
      window.location.href = `/tools?group=${encodeURIComponent(group)}`;
    }
  };

  const goAllTools = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (pathname !== "/tools") return;
    event.preventDefault();
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("group");
      window.history.pushState({}, "", url.pathname + url.search);
      setSearch(url.search);
      window.dispatchEvent(new CustomEvent("fileora:tools-filter"));
    } catch {
      /* ignore */
    }
  };

  const loginHref = `/login?next=${encodeURIComponent(pathname)}`;

  return (
    <aside
      className={`nx-sidebar hidden h-screen w-[272px] shrink-0 flex-col justify-between gap-2 overflow-hidden border-r p-3.5 lg:flex ${shell}`}
      aria-label="File to PDF workspace sidebar"
      data-lenis-prevent
      style={{ "--nx-sidebar-bg": dark ? "#0B0B0F" : "#FAF9FA" } as CSSProperties}
    >
      {/* ------------------------------- top ------------------------------- */}
      <div className="flex flex-col gap-2.5">
        <div ref={wsRef} className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={wsOpen}
            onClick={() => {
              setWsOpen((value) => !value);
              setProfileOpen(false);
            }}
            className={`flex w-full items-center gap-2.5 rounded-2xl border p-2.5 text-left transition ${cardCls}`}
          >
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
              style={{
                backgroundImage: dark ? "linear-gradient(135deg,#2A2A3A,#14141C)" : "linear-gradient(135deg,#1B1B22,#3A3748)",
                boxShadow: dark ? "inset 0 0 0 1px rgba(255,255,255,0.08)" : "0 6px 14px -8px rgba(5,5,5,0.55)",
              }}
              aria-hidden="true"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path d="M12 2.6 20.2 7v10L12 21.4 3.8 17V7L12 2.6Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                <path d="M12 7.4 16 9.7v4.6L12 16.6l-4-2.3V9.7L12 7.4Z" fill="currentColor" fillOpacity="0.6" />
              </svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-[10px] font-semibold uppercase tracking-[0.14em] ${dark ? "text-white/35" : "text-[#3d3b45]"}`}>
                Workspace
              </span>
              <span className={`block break-words text-[13px] font-semibold leading-snug ${dark ? "text-white" : "text-[#050505]"}`}>{planSubtitle}</span>
            </span>
            <ChevronsUpDown size={14} className={`shrink-0 ${muted}`} aria-hidden="true" />
          </button>

          {wsOpen ? (
            <div
              role="menu"
              aria-label="Workspace and plans"
              className={`absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-[70vh] overflow-y-auto rounded-2xl border p-2 ${popPanel}`}
            >
              <div className={`mb-1.5 rounded-xl px-2.5 py-2 ${dark ? "bg-white/[0.04]" : "bg-black/[0.035]"}`}>
                <div className="break-words text-[12px] font-semibold leading-snug">
                  {account ? account.name || account.email : "Guest workspace"}
                </div>
                <div className={`mt-0.5 break-words text-[10.5px] leading-snug ${muted}`}>
                  {account ? account.email : accountReady ? "Sign in when you add a file to use the Free plan" : "Checking session..."}
                </div>
                <div
                  className={`mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    dark ? "bg-[#B8A3D9]/15 text-[#D9CCEF]" : "bg-[#E0E1FF] text-[#2327D6]"
                  }`}
                >
                  <Crown size={10} aria-hidden="true" /> {planSubtitle}
                </div>
              </div>

              <div className="grid gap-0.5">
                {nativeApp ? (
                  <button
                    type="button"
                    role="menuitem"
                    className={popItem}
                    onClick={() => {
                      setWsOpen(false);
                      setDrawerOpen(true);
                    }}
                  >
                    <LayoutDashboard size={15} aria-hidden="true" /> Dashboard &amp; history
                  </button>
                ) : (
                  <a role="menuitem" href="/dashboard" className={popItem} onClick={() => setWsOpen(false)}>
                    <LayoutDashboard size={15} aria-hidden="true" /> Dashboard &amp; history
                  </a>
                )}
                <a role="menuitem" href="/billing" className={popItem} onClick={() => setWsOpen(false)}>
                  <CreditCard size={15} aria-hidden="true" /> Account &amp; billing
                </a>
                <a role="menuitem" href="/pricing" className={popItem} onClick={() => setWsOpen(false)}>
                  <Crown size={15} aria-hidden="true" /> Pricing &amp; plans
                </a>
                {isAdmin ? (
                  <a role="menuitem" href="/admin" className={popItem} onClick={() => setWsOpen(false)}>
                    <ShieldCheck size={15} aria-hidden="true" /> Admin console
                  </a>
                ) : null}
              </div>

              <div className={`mt-1.5 border-t pt-2 ${divider}`}>
                <div className={`px-2 pb-1 text-[9.5px] font-bold uppercase tracking-[0.12em] ${dark ? "text-white/35" : "text-[#3d3b45]"}`}>
                  Plans
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {PLAN_SHORTCUTS.map((option) => {
                    const current = tier === option.tier;
                    return (
                      <a
                        key={option.tier}
                        href="/pricing"
                        onClick={() => setWsOpen(false)}
                        aria-current={current ? "true" : undefined}
                        className={`flex flex-col items-center gap-0.5 rounded-lg border px-1 py-1.5 text-center transition ${
                          current
                            ? dark
                              ? "border-[#B8A3D9]/40 bg-[#B8A3D9]/15"
                              : "border-black/10 bg-[#050505]"
                            : dark
                              ? "border-white/[0.07] hover:bg-white/[0.06]"
                              : "border-black/[0.07] hover:bg-black/[0.04]"
                        }`}
                      >
                        <span
                          className={`text-[10px] font-semibold leading-none ${
                            current ? "text-white" : dark ? "text-white/65" : "text-[#22212a]"
                          }`}
                        >
                          {option.name}
                        </span>
                        <span
                          className={`text-[9.5px] leading-none ${
                            current ? "text-white/80" : dark ? "text-white/45" : "text-[#3d3b45]"
                          }`}
                        >
                          {option.price}
                        </span>
                      </a>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => {
            setPaletteOpen(true);
            setWsOpen(false);
            setProfileOpen(false);
          }}
          aria-label="Search tools and pages (Cmd+K)"
          className={`flex w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition ${cardCls}`}
        >
          <Search size={14} className={`shrink-0 ${muted}`} aria-hidden="true" />
          <span className={`flex-1 break-words text-[11.5px] leading-snug ${muted}`}>Search tools, pages &amp; commands...</span>
          <kbd
            className={`rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold leading-none ${
              dark ? "border-white/10 bg-white/[0.06] text-white/60" : "border-black/10 bg-white text-[#33313b]"
            }`}
          >
            ⌘K
          </kbd>
        </button>
      </div>

      {/* ------------------------------- nav ------------------------------- */}
      <div className="nx-sidebar-nav relative mt-1 flex min-h-0 flex-1 flex-col">
        <div
          aria-hidden="true"
          className={`nx-sidebar-fade nx-sidebar-fade--top ${navScroll.up ? "is-visible" : ""}`}
        />
        <nav
          ref={navRef}
          data-lenis-prevent
          onWheel={onNavWheel}
          className="nx-sidebar-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain pb-3 pr-1"
          aria-label="Sidebar navigation"
        >
        <SectionLabel dark={dark}>MAIN MENU</SectionLabel>
        <SidebarLink
          href="/"
          icon={Home}
          label="Home"
          sublabel="Dashboard, drops & history"
          active={pathname === "/" && hash !== "#history"}
          dark={dark}
          onClick={() => {}}
        />
        <SidebarLink
          href="/tools"
          icon={LayoutGrid}
          label="All Tools"
          sublabel="Browse the full tool library"
          active={allToolsActive}
          dark={dark}
          onClick={goAllTools}
          trailing={
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                dark ? "bg-white/[0.07] text-white/60" : "bg-black/[0.07] text-[#2c2a34]"
              }`}
            >
              {ALL_TOOLS.length}
            </span>
          }
        />
        <SidebarLink
          href="/#history"
          icon={History}
          label="History & Vault"
          sublabel="Recent files & outputs"
          active={pathname === "/" && hash === "#history"}
          dark={dark}
          onClick={onHistoryClick}
        />
        <SidebarLink
          href="/pricing"
          icon={Crown}
          label="Pricing & Plans"
          sublabel="Compare plans · Pro Yearly ₹1,999"
          active={dark}
          dark={dark}
        />

        <div className="h-2" />
        <SectionLabel dark={dark}>WORKSPACE</SectionLabel>
        <SidebarLink
          href="/esign-studio"
          icon={PenLine}
          label="Brand Kits & E-Sign"
          sublabel="Signatures, logos & stamps"
          active={pathname === "/esign-studio"}
          dark={dark}
        />
        <SidebarLink
          href="/billing"
          icon={CreditCard}
          label="Account & Billing"
          sublabel="Plan, invoices & payments"
          active={pathname === "/billing" || pathname.startsWith("/billing/")}
          dark={dark}
        />
        <SidebarLink
          href="/workflows"
          icon={BookOpen}
          label="Saved Templates"
          sublabel="Reusable workflows & presets"
          active={pathname === "/workflows" || pathname.startsWith("/workflows/")}
          dark={dark}
        />
        {isAdmin ? (
          <SidebarLink
            href="/admin"
            icon={ShieldCheck}
            label="Admin Console"
            sublabel="Users, plans & system health"
            active={pathname === "/admin" || pathname.startsWith("/admin/")}
            dark={dark}
          />
        ) : null}

        <div className="h-2" />
        <SectionLabel dark={dark} hint={pinnedTools.length ? `${pinnedTools.length} saved` : undefined}>
          PINNED TOOLS
        </SectionLabel>
        <button
          type="button"
          onClick={openToolsOverlay}
          className={`group flex w-full items-start gap-2.5 rounded-xl border border-transparent px-2.5 py-2 text-left transition ${
            dark ? "hover:bg-white/[0.05]" : "hover:bg-black/[0.04]"
          }`}
        >
          <Star size={16} strokeWidth={1.9} className="mt-0.5 shrink-0 text-[#F5A822]" aria-hidden="true" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span
              className={`block text-[12.5px] font-medium leading-snug ${
                dark ? "text-white/70 group-hover:text-white" : "text-[#111015] group-hover:text-[#050505]"
              }`}
            >
              Open pinned tools
            </span>
            <span className={`mt-0.5 block text-[10.5px] font-normal leading-[1.4] ${dark ? "text-white/40" : "text-[#3d3b45]"}`}>
              {pinnedTools.length ? "Jump straight to your starred tools" : "Star any tool in All Tools to pin it here"}
            </span>
          </span>
          {pinnedTools.length ? (
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                dark ? "bg-white/[0.07] text-white/60" : "bg-black/[0.07] text-[#2c2a34]"
              }`}
            >
              {pinnedTools.length}
            </span>
          ) : null}
        </button>
        {pinnedTools.length ? (
          <div className="flex flex-col gap-0.5">
            {pinnedTools.slice(0, 6).map((tool) => (
              <a
                key={tool.id}
                href={`/${tool.id}`}
                title={tool.name}
                className={`group flex items-start gap-2 rounded-lg py-1.5 pl-6 pr-2 text-[11.5px] font-medium transition ${
                  dark ? "hover:bg-white/[0.05]" : "hover:bg-black/[0.04]"
                }`}
              >
                <Star size={10} className="mt-1 shrink-0 fill-[#F5A822] text-[#F5A822]" aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`break-words leading-snug ${dark ? "text-white/60 group-hover:text-white" : "text-[#111015] group-hover:text-[#050505]"}`}>
                    {tool.name}
                  </span>
                  <span className={`mt-0.5 block break-words text-[10px] font-normal leading-[1.35] ${dark ? "text-white/35" : "text-[#3d3b45]"}`}>
                    {categoryName(tool.category)}
                  </span>
                </span>
              </a>
            ))}
            {pinnedTools.length > 6 ? (
              <a
                href="/tools"
                className={`rounded-lg py-1.5 pl-6 pr-2 text-[10.5px] font-medium leading-snug transition ${
                  dark
                    ? "text-white/45 hover:bg-white/[0.05] hover:text-white"
                    : "text-[#33313b] hover:bg-black/[0.04] hover:text-[#050505]"
                }`}
              >
                +{pinnedTools.length - 6} more pinned tools
              </a>
            ) : null}
          </div>
        ) : null}

        <div className="h-2" />
        <SectionLabel dark={dark}>CATEGORIES</SectionLabel>
        {CATEGORY_LINKS.map((category) => {
          const Icon = category.icon;
          const active = toolsPage && activeGroup === category.group;
          return (
            <a
              key={category.group}
              href={`/tools?group=${category.group}`}
              onClick={(event) => goToolsGroup(event, category.group)}
              aria-current={active ? "page" : undefined}
              className={`group flex w-full items-start gap-2.5 rounded-xl border px-2 py-2 text-[12px] font-medium transition ${
                active
                  ? dark
                    ? "border-white/10 bg-[#181820]"
                    : "border-black/[0.06] bg-white shadow-sm"
                  : dark
                    ? "border-transparent hover:bg-white/[0.05]"
                    : "border-transparent hover:bg-black/[0.04]"
              }`}
            >
              <span
                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] text-white"
                style={{
                  backgroundImage: `linear-gradient(135deg, ${category.from}, ${category.to})`,
                  boxShadow: `0 6px 14px -6px ${category.glow}, inset 0 1px 0 rgba(255,255,255,0.28)`,
                }}
                aria-hidden="true"
              >
                <Icon size={14} strokeWidth={2} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span
                  className={`break-words leading-snug ${
                    active
                      ? dark
                        ? "text-white"
                        : "text-[#050505]"
                      : dark
                        ? "text-white/65 group-hover:text-white"
                        : "text-[#111015] group-hover:text-[#050505]"
                  }`}
                >
                  {category.label}
                </span>
                <span
                  className={`mt-0.5 break-words text-[10px] font-normal leading-[1.35] ${
                    active
                      ? dark
                        ? "text-white/45"
                        : "text-[#2f2d37]"
                      : dark
                        ? "text-white/35"
                        : "text-[#3d3b45]"
                  }`}
                >
                  {category.hint}
                </span>
              </span>
            </a>
          );
        })}
        </nav>
        <div
          aria-hidden="true"
          className={`nx-sidebar-fade nx-sidebar-fade--bottom ${navScroll.down ? "is-visible" : ""}`}
        />
        {navScroll.up || navScroll.down ? (
          <div className="nx-sidebar-scrollbtns">
            <button
              type="button"
              onClick={() => scrollNav(-1)}
              disabled={!navScroll.up}
              aria-label="Scroll sidebar up"
              className={`nx-sidebar-scrollbtn ${dark ? "nx-sidebar-scrollbtn--dark" : ""}`}
            >
              <ChevronUp size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => scrollNav(1)}
              disabled={!navScroll.down}
              aria-label="Scroll sidebar down"
              className={`nx-sidebar-scrollbtn ${dark ? "nx-sidebar-scrollbtn--dark" : ""}`}
            >
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {/* ------------------------------ footer ------------------------------ */}
      <div ref={profileRef} className={`relative border-t pt-3 ${divider}`}>
        {account ? (
          <>
            {profileOpen ? (
              <div
                role="menu"
                aria-label="Account menu"
                className={`absolute bottom-[calc(100%+8px)] left-0 right-0 z-50 overflow-hidden rounded-2xl border p-1.5 ${popPanel}`}
              >
                {nativeApp ? (
                  <button
                    type="button"
                    role="menuitem"
                    className={popItem}
                    onClick={() => {
                      setProfileOpen(false);
                      setDrawerOpen(true);
                    }}
                  >
                    <LayoutDashboard size={15} aria-hidden="true" /> Dashboard &amp; history
                  </button>
                ) : (
                  <a role="menuitem" href="/dashboard" className={popItem} onClick={() => setProfileOpen(false)}>
                    <LayoutDashboard size={15} aria-hidden="true" /> Dashboard &amp; history
                  </a>
                )}
                <a role="menuitem" href="/billing" className={popItem} onClick={() => setProfileOpen(false)}>
                  <CreditCard size={15} aria-hidden="true" /> Account &amp; billing
                </a>
                {isAdmin ? (
                  <a role="menuitem" href="/admin" className={popItem} onClick={() => setProfileOpen(false)}>
                    <ShieldCheck size={15} aria-hidden="true" /> Admin console
                  </a>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  className={`${popItem} hover:bg-red-500/[0.08]`}
                  style={{ color: dark ? "#F2A7B5" : "#B42318" }}
                  onClick={() => {
                    setProfileOpen(false);
                    signOut();
                  }}
                >
                  <LogOut size={15} aria-hidden="true" /> <span>Sign out</span>
                </button>
              </div>
            ) : null}

            <div
              className={`flex items-center gap-2 rounded-2xl border p-2 ${
                dark ? "border-white/[0.08] bg-white/[0.035]" : "border-black/[0.07] bg-white/70"
              }`}
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11.5px] font-bold ${
                  dark ? "bg-[#B8A3D9] text-[#0B0B0F]" : "bg-[#050505] text-white"
                }`}
                aria-hidden="true"
              >
                {(account.name?.trim()?.[0] || account.email?.[0] || "U").toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <div className="break-words text-[12px] font-semibold leading-snug">
                  {account.name?.trim() || account.email?.split("@")[0] || "Account"}
                </div>
                <div className={`mt-0.5 break-words text-[10.5px] leading-[1.4] ${muted}`}>{account.email}</div>
              </div>
              <button
                type="button"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                onClick={() => {
                  setProfileOpen((value) => !value);
                  setWsOpen(false);
                }}
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
                  dark ? "text-white/55 hover:bg-white/[0.08] hover:text-white" : "text-[#33313b] hover:bg-black/[0.06] hover:text-[#050505]"
                }`}
              >
                <MoreHorizontal size={15} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : (
          <div
            className={`rounded-2xl border p-2.5 ${
              dark ? "border-white/[0.08] bg-white/[0.03]" : "border-black/[0.07] bg-white/70"
            }`}
          >
            <div className="flex items-start gap-2.5">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                  dark ? "bg-white/[0.07] text-white/70" : "bg-black/[0.06] text-[#2c2a34]"
                }`}
                aria-hidden="true"
              >
                <UserRound size={15} strokeWidth={1.9} />
              </span>
              <div className="min-w-0 flex-1">
                <div className={`text-[11.5px] font-semibold leading-snug ${dark ? "text-white/85" : "text-[#050505]"}`}>
                  Guest workspace
                </div>
                <p className={`mt-0.5 text-[10.5px] font-normal leading-[1.45] ${muted}`}>
                  Browse every tool freely. Sign in when you add a file to use the Free plan.
                </p>
              </div>
            </div>
            <div className={`mt-2.5 flex items-center justify-between gap-2 border-t pt-2 ${divider}`}>
              {nativeApp ? (
                <button
                  type="button"
                  onClick={openAuth}
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold underline-offset-2 transition hover:underline ${
                    dark ? "text-[#D9CCEF]" : "text-[#1d1c22] hover:text-[#050505]"
                  }`}
                >
                  Sign in <ArrowRight size={12} aria-hidden="true" />
                </button>
              ) : (
                <a
                  href={loginHref}
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold underline-offset-2 transition hover:underline ${
                    dark ? "text-[#D9CCEF]" : "text-[#1d1c22] hover:text-[#050505]"
                  }`}
                >
                  Sign in <ArrowRight size={12} aria-hidden="true" />
                </a>
              )}
              <a
                href="/pricing"
                className={`text-[10.5px] font-medium underline-offset-2 transition hover:underline ${
                  dark ? "text-white/45 hover:text-white/75" : "text-[#33313b] hover:text-[#050505]"
                }`}
              >
                See plans
              </a>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
