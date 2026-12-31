"use client";

import { useEffect, useState } from "react";
import { Clock3, Trash2 } from "lucide-react";

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function useRetentionCountdown(
  expiresAt?: string | null,
  serverTime?: string | null,
  purged = false,
) {
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!serverTime) return;
    const parsed = Date.parse(serverTime);
    if (Number.isFinite(parsed)) setSkew(parsed - Date.now());
  }, [serverTime]);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const expiresMs = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  const valid = Number.isFinite(expiresMs);
  const remaining = purged
    ? 0
    : valid && now > 0
      ? Math.max(0, (expiresMs - (now + skew)) / 1000)
      : null;
  const expired = purged || (remaining !== null && remaining <= 0);
  return { remaining, expired, mounted: now > 0, purged };
}

export function PurgePanel({
  expiresAt,
  serverTime,
  retentionHours,
  purged,
  hasJob,
  busy,
  onPurge,
  emptyNote = "No server files are retained for this run.",
}: {
  expiresAt?: string | null;
  serverTime?: string | null;
  retentionHours?: number | null;
  purged: boolean;
  hasJob: boolean;
  busy?: boolean;
  onPurge: () => Promise<void> | void;
  emptyNote?: string;
}) {
  const { remaining, expired, mounted } = useRetentionCountdown(expiresAt, serverTime, purged);
  const totalSeconds = retentionHours && retentionHours > 0 ? retentionHours * 3600 : null;
  const percent =
    remaining !== null && totalSeconds
      ? Math.min(100, Math.max(0, (remaining / totalSeconds) * 100))
      : 0;
  const label = !hasJob
    ? "No job"
    : !mounted
      ? "--:--:--"
      : !expiresAt
        ? "--:--:--"
        : purged
          ? "Deleted"
          : expired
            ? "Window ended"
            : formatCountdown(remaining ?? 0);

  return (
    <div className="studio-purge" data-purge-panel="true">
      <div className="studio-purge__head">
        <span className="studio-section-title">
          <Clock3 size={14} aria-hidden="true" /> Server retention
        </span>
        <span className="studio-purge__clock num" aria-live="polite" data-testid="purge-countdown">
          {label}
        </span>
      </div>
      <div className="studio-purge__meter" aria-hidden="true">
        <span style={{ width: `${purged ? 0 : percent}%` }} />
      </div>
      <p className="studio-purge__note">
        {!hasJob
          ? emptyNote
          : purged
            ? "The server copy of this run has been deleted."
            : expired
              ? "The retention window ended; files are removed by the server."
              : `Server files are automatically removed after ${retentionHours ?? 24}h. Delete them now at any time.`}
      </p>
      <button
        type="button"
        className="btn btn--small studio-purge__btn"
        onClick={() => void onPurge()}
        disabled={!hasJob || purged || busy}
      >
        <Trash2 size={14} aria-hidden="true" />
        Delete My Files From Server Now
      </button>
    </div>
  );
}
