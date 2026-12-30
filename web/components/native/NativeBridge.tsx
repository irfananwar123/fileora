"use client";

import { useEffect, useRef } from "react";
import { useStudio } from "@/components/providers/StudioProvider";

/**
 * Client-only Android lifecycle wiring: back button, status bar, keyboard,
 * splash screen, network state and clean-URL rewriting for the static export.
 * All native modules are imported lazily so the web export keeps working.
 */
export default function NativeBridge() {
  const {
    nativeApp,
    authOpen,
    closeAuth,
    paletteOpen,
    setPaletteOpen,
    drawerOpen,
    setDrawerOpen,
    openAuth,
    signOut,
    theme,
    toast,
  } = useStudio();

  const uiState = useRef({ authOpen, paletteOpen, drawerOpen });
  uiState.current = { authOpen, paletteOpen, drawerOpen };

  useEffect(() => {
    if (!nativeApp) return;
    document.body.classList.add("native-app");
    return () => document.body.classList.remove("native-app");
  }, [nativeApp]);

  useEffect(() => {
    if (!nativeApp) return;
    let cancelled = false;
    let remove: (() => void) | null = null;
    void import("@capacitor/app").then(async ({ App }) => {
      if (cancelled) return;
      const handle = await App.addListener("backButton", ({ canGoBack }) => {
        const state = uiState.current;
        if (state.authOpen) {
          closeAuth();
          return;
        }
        if (state.paletteOpen) {
          setPaletteOpen(false);
          return;
        }
        if (state.drawerOpen) {
          setDrawerOpen(false);
          return;
        }
        if (canGoBack || window.history.length > 1) {
          window.history.back();
          return;
        }
        void App.minimizeApp();
      });
      remove = () => void handle.remove();
    });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [nativeApp, closeAuth, setPaletteOpen, setDrawerOpen]);

  useEffect(() => {
    if (!nativeApp) return;
    void import("@capacitor/status-bar").then(({ StatusBar, Style }) => {
      // Style.Dark = light status-bar text for dark backgrounds.
      void StatusBar.setStyle({ style: theme === "dark" ? Style.Dark : Style.Light });
      void StatusBar.setBackgroundColor({ color: theme === "dark" ? "#141215" : "#E9E4E6" });
    });
  }, [nativeApp, theme]);

  useEffect(() => {
    if (!nativeApp) return;
    const cleanups: (() => void)[] = [];
    void import("@capacitor/keyboard").then(async ({ Keyboard }) => {
      const shown = await Keyboard.addListener("keyboardWillShow", () => {
        document.body.classList.add("keyboard-open");
      });
      const hidden = await Keyboard.addListener("keyboardWillHide", () => {
        document.body.classList.remove("keyboard-open");
      });
      cleanups.push(() => void shown.remove(), () => void hidden.remove());
    });
    return () => cleanups.forEach((cleanup) => cleanup());
  }, [nativeApp]);

  useEffect(() => {
    if (!nativeApp) return;
    void import("@capacitor/splash-screen").then(({ SplashScreen }) => {
      void SplashScreen.hide({ fadeOutDuration: 250 });
    });
  }, [nativeApp]);

  useEffect(() => {
    if (!nativeApp) return;
    let cancelled = false;
    let remove: (() => void) | null = null;
    void import("@capacitor/network").then(async ({ Network }) => {
      if (cancelled) return;
      const status = await Network.getStatus();
      if (!status.connected) toast("You are offline. On-device tools still work.", "error");
      const handle = await Network.addListener("networkStatusChange", (next) => {
        toast(
          next.connected ? "Back online." : "You are offline. On-device tools still work.",
          next.connected ? "success" : "error",
        );
      });
      remove = () => void handle.remove();
    });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [nativeApp, toast]);

  useEffect(() => {
    if (!nativeApp) return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || !href.startsWith("/")) return;
      if (/^\/(api|static)\//.test(href)) return;
      const path = href.split(/[?#]/)[0];
      if (path === "/login" || path.startsWith("/login/")) {
        event.preventDefault();
        openAuth();
        return;
      }
      if (path === "/logout") {
        event.preventDefault();
        signOut();
        return;
      }
      if (["/dashboard", "/admin"].some((route) => path === route || path.startsWith(`${route}/`))) {
        event.preventDefault();
        toast("Open the File to PDF website for account and admin pages.");
        return;
      }
      const last = path.split("/").filter(Boolean).pop() ?? "";
      if (last && !last.includes(".")) {
        const url = new URL(anchor.href);
        url.pathname = `${url.pathname.replace(/\/$/, "")}.html`;
        anchor.href = url.toString();
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [nativeApp, openAuth, signOut, toast]);

  return null;
}
