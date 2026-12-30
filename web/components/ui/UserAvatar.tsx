"use client";

import type { CSSProperties } from "react";
import { UserRound } from "lucide-react";
import { avatarInitials } from "@/lib/profileAvatar";

type UserAvatarProps = {
  name?: string | null;
  email?: string | null;
  id?: string | null;
  size?: number;
  online?: boolean;
  className?: string;
};

/**
 * Deterministically generated gradient avatar. Uses the user's initials (or a
 * guest glyph) painted on a palette derived from the account identity so every
 * user gets a consistent, auto-generated profile picture with no uploads.
 */
export default function UserAvatar({
  name,
  email,
  id,
  size = 34,
  online = false,
  className = "",
}: UserAvatarProps) {
  const seed = `${id || ""}|${email || ""}|${name || "guest"}`;
  const initials = avatarInitials(name, email);
  const style = {
    width: size,
    height: size,
    fontSize: Math.max(10, Math.round(size * 0.36)),
    background: "#E9E7EA",
    color: "#17171A",
  } as CSSProperties;

  return (
    <span
      className={`user-avatar${className ? ` ${className}` : ""}`}
      style={style}
      aria-hidden="true"
    >
      {initials ? (
        <span className="user-avatar__initials">{initials}</span>
      ) : (
        <UserRound size={Math.round(size * 0.48)} strokeWidth={2.2} />
      )}
      {online ? <i className="user-avatar__status" /> : null}
    </span>
  );
}
