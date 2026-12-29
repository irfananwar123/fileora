const AVATAR_PALETTES: Array<[string, string, string]> = [
  ["#6366f1", "#8b5cf6", "#ec4899"],
  ["#f59e0b", "#f97316", "#ef4444"],
  ["#10b981", "#14b8a6", "#0ea5e9"],
  ["#8b5cf6", "#6366f1", "#06b6d4"],
  ["#ec4899", "#f43f5e", "#fb923c"],
  ["#0ea5e9", "#6366f1", "#a855f7"],
  ["#22c55e", "#84cc16", "#eab308"],
];

export function avatarHash(seed: string): number {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash << 5) - hash + seed.charCodeAt(index);
    hash |= 0;
  }
  return Math.abs(hash);
}

export function avatarPalette(seed: string): [string, string, string] {
  return AVATAR_PALETTES[avatarHash(seed) % AVATAR_PALETTES.length];
}

export function avatarInitials(name?: string | null, email?: string | null): string {
  const display = (name || "").trim();
  if (display) {
    const parts = display.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
  }
  const mail = (email || "").trim();
  if (mail) {
    const local = mail.split("@")[0] || "";
    const chunks = local.split(/[._-]+/).filter(Boolean);
    if (chunks.length > 1) return `${chunks[0][0] ?? ""}${chunks[1][0] ?? ""}`.toUpperCase();
    return local.slice(0, 2).toUpperCase();
  }
  return "";
}
