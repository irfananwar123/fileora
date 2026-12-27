"use client";

import type { MouseEvent, ReactNode } from "react";

type OpenToolsLinkProps = {
  className?: string;
  children: ReactNode;
  onBeforeOpen?: () => void;
  "aria-label"?: string;
};

/**
 * "All tools" link that opens the full-screen tool library overlay in place.
 * Modifier clicks and right-click still fall back to the /tools page so the
 * page remains accessible in a new tab and without JavaScript.
 */
export default function OpenToolsLink({ className, children, onBeforeOpen, ...rest }: OpenToolsLinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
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
