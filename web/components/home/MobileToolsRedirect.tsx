"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function MobileToolsRedirect() {
  const router = useRouter();
  useEffect(() => {
    if (typeof window === "undefined") return;
    const isMobile = window.matchMedia("(max-width: 768px)").matches;
    if (isMobile) router.replace("/tools");
  }, [router]);
  return null;
}
