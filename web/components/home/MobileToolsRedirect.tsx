"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function MobileToolsRedirect() {
  const router = useRouter();
  useEffect(() => {
    if (typeof window === "undefined") return;
    const isMobile = window.matchMedia("(max-width: 768px)").matches;
    if (!isMobile) return;
    // Only auto-open tools once per session so users can still tap Home.
    const key = "fileora_mobile_tools_redirected";
    if (sessionStorage.getItem(key) === "1") return;
    sessionStorage.setItem(key, "1");
    router.replace("/tools");
  }, [router]);
  return null;
}
