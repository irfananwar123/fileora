"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft, X } from "lucide-react";

/**
 * Close / back control for the /tools shelf. Shown at the top of the shelf so
 * mobile users always have an obvious way to leave the shelf without relying
 * on the browser back gesture.
 */
export default function ToolsBackButton() {
  const router = useRouter();

  const goBack = () => {
    if (typeof window !== "undefined") {
      const referrer = document.referrer;
      const fromSameSite = (() => {
        if (!referrer) return false;
        try {
          return new URL(referrer).origin === window.location.origin;
        } catch {
          return false;
        }
      })();
      if (fromSameSite && window.history.length > 1) {
        router.back();
        return;
      }
    }
    router.push("/");
  };

  return (
    <button type="button" className="ts-hero__back" onClick={goBack} aria-label="Close tools shelf and go back">
      <span className="ts-hero__back-icon" aria-hidden="true">
        <X size={16} />
      </span>
      <span className="ts-hero__back-copy">
        <ArrowLeft size={12} aria-hidden="true" /> Back
      </span>
    </button>
  );
}
