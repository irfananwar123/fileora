"use client";

import type { MouseEvent, ReactNode } from "react";

type OpenToolsLinkProps = {
  className?: string;
  children: ReactNode;
  onBeforeOpen?: () => void;
  "aria-label"?: string;
};

/**
 * "All tools" link that opens the full-screen tool library overlay in place on
 * desktop. On phones and small tablets it navigates to the dedicated /tools
 * shelf page. Modifier clicks and right-click always fall back to /tools. */
export default function OpenToolsLink({ className, children, onBeforeOpen, ...rest }: OpenToolsLinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      return;
    }
    event.preventDefault();
    onBeforeOpen?.();
    try {
      window.dispatchEvent(new CustomEvent("fileora:open-tools"));
    } catch {
      /* ignore */
    }
  };

  return (
    <a href="/tools" className={className} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}
