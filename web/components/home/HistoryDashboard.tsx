"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowRight,
  Download,
  Gauge,
  History,
  Sparkles,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import OpenToolsLink from "@/components/layout/OpenToolsLink";
import ToolGlyph from "@/components/ui/ToolGlyph";
import { deleteRecentFile, downloadBlob, stashPendingFiles } from "@/lib/client/fileStore";
import { fetchAuthorizedBlob, mobileFetch } from "@/lib/client/mobileAuth";
import { navigateTo } from "@/lib/client/runtime";
import { formatBytes, getTool } from "@/lib/tools";

type ServerJob = {
  id: string;
  tool: string;
  tool_name: string;
  status: string;
  source_names: string[];
  total_bytes: number;
  output_name?: string | null;
  output_bytes?: number | null;
  created_at: string;
  can_download?: boolean;
};

type HistoryRow = {
  id: string;
  name: string;
  toolId: string;
  size: number;
  outputSize?: number;
  createdAt: number;
  status: string;
  source: "local" | "server";
  file?: File;
  serverId?: string;
};

type DayBucket = { label: string; dateLabel: string; count: number; bytes: number };

const WIDTH = 560;
const HEIGHT = 170;
const LEFT = 18;
const RIGHT = 542;
const TOP = 16;
const BASELINE = 132;

function statusLabel(status: string): string {
  const map: Record<string, string> = {
    COMPLETED: "Completed",
    FAILED: "Failed",
    CANCELLED: "Cancelled",
    PROCESSING: "Processing",
    QUEUED: "Queued",
    VALIDATING: "Validating",
    FINALIZING: "Finalizing",
  };
  return map[status] ?? status;
}

function timeAgo(timestamp: number): string {
  const seconds = Math.max(1, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function smoothPath(points: { x: number; y: number }[]): string {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] ?? points[index];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[index + 2] ?? p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return path;
}

function TrendChart({ days }: { days: DayBucket[] }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const points = useMemo(() => {
    const max = Math.max(1, ...days.map((day) => day.bytes));
    return days.map((day, index) => ({
      x: LEFT + (index / Math.max(1, days.length - 1)) * (RIGHT - LEFT),
      y: BASELINE - (day.bytes / max) * (BASELINE - TOP),
    }));
  }, [days]);

  const line = smoothPath(points);
  const area = points.length
    ? `${line} L ${points[points.length - 1].x} ${BASELINE} L ${points[0].x} ${BASELINE} Z`
    : "";

  const onMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
    const clamped = Math.max(LEFT, Math.min(RIGHT, x));
    const index = Math.round(((clamped - LEFT) / (RIGHT - LEFT)) * (days.length - 1));
    setActive(Math.max(0, Math.min(days.length - 1, index)));
  };

  return (
    <div className="trend-wrap" ref={wrapRef}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="trend-chart"
        data-visible={visible}
        role="img"
        aria-label="Processing volume over the last seven days"
        onPointerMove={onMove}
        onPointerLeave={() => setActive(null)}
      >
        <defs>
          <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#98849F" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#98849F" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="trend-stroke" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#050505" />
            <stop offset="100%" stopColor="#98849F" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((fraction) => (
          <line
            key={fraction}
            x1={LEFT}
            x2={RIGHT}
            y1={BASELINE - fraction * (BASELINE - TOP)}
            y2={BASELINE - fraction * (BASELINE - TOP)}
            className="trend-grid"
          />
        ))}
        <path d={area} fill="url(#trend-fill)" className="trend-area" />
        <path
          d={line}
          fill="none"
          stroke="url(#trend-stroke)"
          strokeWidth="2.6"
          strokeLinecap="round"
          pathLength={1}
          className="trend-line"
        />
        {active !== null && points[active] ? (
          <line x1={points[active].x} x2={points[active].x} y1={TOP - 4} y2={BASELINE} className="trend-cursor" />
        ) : null}
        {points.map((point, index) => (
          <g key={index}>
            <circle cx={point.x} cy={point.y} r={active === index ? 5 : 3.4} className="trend-dot" data-active={active === index} />
            <text x={point.x} y={156} textAnchor="middle" className="trend-day">
              {days[index].label}
            </text>
          </g>
        ))}
      </svg>
      {active !== null && points[active] ? (
        <div
          className="trend-tip"
          style={{
            left: `${(points[active].x / WIDTH) * 100}%`,
            top: `${(points[active].y / HEIGHT) * 100}%`,
          }}
        >
          <strong>{days[active].dateLabel}</strong>
          <span>
            {days[active].count} file{days[active].count === 1 ? "" : "s"} · {formatBytes(days[active].bytes)}
          </span>
        </div>
      ) : null}
    </div>
  );
}

export default function HistoryDashboard() {
  const { recent, account, plan, refreshRecent, toast, nativeApp } = useStudio();
  const [serverJobs, setServerJobs] = useState<ServerJob[]>([]);
  const [serverLoading, setServerLoading] = useState(false);
  // Optimistically hidden local rows; released again after `recent` updates.
  const [pendingRemoval, setPendingRemoval] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!account) {
      setServerJobs([]);
      setServerLoading(false);
      return;
    }
    let cancelled = false;
    setServerLoading(true);
    mobileFetch("/api/me/jobs?per_page=8", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { jobs?: ServerJob[] } | null) => {
        if (!cancelled && data?.jobs) setServerJobs(data.jobs);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setServerLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [account]);

  useEffect(() => {
    if (!pendingRemoval.size) return;
    const localIds = new Set(recent.map((item) => item.id));
    setPendingRemoval((prev) => {
      const next = new Set<string>();
      prev.forEach((id) => {
        if (localIds.has(id)) next.add(id);
      });
      return next.size === prev.size ? prev : next;
    });
  }, [recent, pendingRemoval]);

  const rows = useMemo<HistoryRow[]>(() => {
    const local: HistoryRow[] = recent.map((item) => ({
      id: item.id,
      name: item.name,
      toolId: item.toolId,
      size: item.role === "output" && item.beforeBytes ? item.beforeBytes : item.size,
      outputSize: item.role === "output" && item.beforeBytes ? item.size : undefined,
      createdAt: item.createdAt,
      status: item.role === "output" ? "On device" : "Source",
      source: "local",
      file: item.file,
    }));
    const server: HistoryRow[] = serverJobs.map((job) => {
      const createdAt = Date.parse(job.created_at) || Date.now();
      const expired = !job.can_download && Date.now() - createdAt > 24 * 60 * 60 * 1000;
      return {
        id: job.id,
        name: job.output_name || job.source_names?.[0] || "document.pdf",
        toolId: job.tool,
        size: job.total_bytes ?? 0,
        outputSize: job.output_bytes ?? undefined,
        createdAt,
        status: expired ? "Expired" : statusLabel(job.status),
        source: "server",
        serverId: job.id,
      };
    });
    return [...local, ...server].sort((a, b) => b.createdAt - a.createdAt);
  }, [recent, serverJobs]);

  const days = useMemo<DayBucket[]>(() => {
    const now = new Date();
    const buckets: (DayBucket & { key: string })[] = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      buckets.push({
        key: date.toDateString(),
        label: date.toLocaleDateString("en-US", { weekday: "short" }),
        dateLabel: date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
        count: 0,
        bytes: 0,
      });
    }
    const position = new Map(buckets.map((bucket, index) => [bucket.key, index]));
    rows.forEach((row) => {
      const index = position.get(new Date(row.createdAt).toDateString());
      if (index === undefined) return;
      buckets[index].count += 1;
      buckets[index].bytes += row.outputSize ?? row.size;
    });
    return buckets.map(({ key, ...bucket }) => {
      void key;
      return bucket;
    });
  }, [rows]);

  const weekTotal = days.reduce((sum, day) => sum + day.bytes, 0);
  const ring = plan.dailyTasks ? Math.round(((plan.remaining ?? 0) / plan.dailyTasks) * 100) : 100;

  const download = async (row: HistoryRow) => {
    try {
      if (row.file) {
        await downloadBlob(row.file, row.name);
        return;
      }
      if (row.serverId) {
        const blob = await fetchAuthorizedBlob(`/api/jobs/${row.serverId}/download`);
        await downloadBlob(blob, row.name);
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "That file could not be downloaded.", "error");
    }
  };

  const chainTo = async (row: HistoryRow, target: string) => {
    try {
      let file = row.file;
      if (!file && row.serverId) {
        const blob = await fetchAuthorizedBlob(`/api/jobs/${row.serverId}/download`);
        const name = row.name.includes(".") ? row.name : `${row.name}.pdf`;
        file = new File([blob], name, { type: blob.type || "application/pdf" });
      }
      if (!file) throw new Error("This entry has no downloadable file.");
      stashPendingFiles([file]);
      window.setTimeout(() => {
        navigateTo(`/${target}`);
      }, 200);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not open that file.", "error");
    }
  };

  const refreshServerJobs = async () => {
    try {
      const r = await mobileFetch("/api/jobs?limit=20");
      if (r.ok) {
        const d = (await r.json()) as { jobs?: ServerJob[] };
        setServerJobs(d.jobs ?? []);
      }
    } catch {
      /* Keep the optimistic list until the next load. */
    }
  };

  const removeLocal = async (row: HistoryRow) => {
    if (row.source !== "local") return;
    // Hide immediately, then release the row again only if deleting failed.
    setPendingRemoval((prev) => new Set(prev).add(row.id));
    try {
      await deleteRecentFile(row.id);
      refreshRecent();
      toast("Removed from history.");
    } catch (error) {
      setPendingRemoval((prev) => {
        const next = new Set(prev);
        next.delete(row.id);
        return next;
      });
      toast(error instanceof Error ? error.message : "Could not remove that item.", "error");
    }
  };

  const purgeServer = async (row: HistoryRow) => {
    if (row.source !== "server" || !row.serverId) return;
    const serverId = row.serverId;
    const previous = serverJobs;
    setServerJobs((jobs) => jobs.filter((job) => job.id !== serverId));
    try {
      const res = await mobileFetch(`/api/jobs/${serverId}/purge`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not delete processed files.");
    } catch (error) {
      setServerJobs(previous);
      toast(error instanceof Error ? error.message : "Could not delete processed files.", "error");
      return;
    }
    toast("Processed files deleted for this job.", "success");
    await refreshServerJobs();
  };

  const clearProcessed = async () => {
    const previous = serverJobs;
    setServerJobs([]);
    try {
      const res = await mobileFetch("/api/jobs/purge-all", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not delete processed files.");
    } catch (error) {
      setServerJobs(previous);
      toast(error instanceof Error ? error.message : "Could not delete processed files.", "error");
      return;
    }
    toast("Processed files deleted.", "success");
    await refreshServerJobs();
  };

  const displayRows = pendingRemoval.size
    ? rows.filter((row) => !(row.source === "local" && pendingRemoval.has(row.id)))
    : rows;
  const showSkeleton = serverLoading && Boolean(account);

  return (
    <section className="section" id="history" data-live-panel aria-labelledby="history-title">
      <div className="shell">
        <div className="section-head">
          <div className="section-head__copy">
            <span className="eyebrow">Live workspace</span>
            <h2 className="section-title" id="history-title">
              Your PDF history, in real time.
            </h2>
            <p className="section-sub">
              Every run lands here instantly - local results from this device and secure cloud jobs from your
              account, with one-click re-download and chaining.
            </p>
          </div>
          <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"center"}}>
            {account ? (
              <button type="button" className="btn btn--small btn--ghost" onClick={() => void clearProcessed()}>
                <Trash2 size={14} aria-hidden="true" /> Clear processed files
              </button>
            ) : null}
            {!nativeApp ? (
              <a className="btn btn--small" href="/dashboard">
                Full history <ArrowRight size={14} aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </div>

        <div className="history-layout">
          <div className="history-card history-card--chart">
            <div className="history-card__head">
              <span className="history-card__title">
                <TrendingUp size={15} aria-hidden="true" /> Processing trend
              </span>
              <span className="badge num">{formatBytes(weekTotal)} this week</span>
            </div>
            <TrendChart days={days} />
          </div>

          <aside className="history-card history-card--quota" aria-label="Plan and quota">
            <div className="history-card__head">
              <span className="history-card__title">
                <Gauge size={15} aria-hidden="true" /> {plan.name} plan
              </span>
              <span className="badge badge--green">{plan.effective === "PRO" ? "PRO" : "FREE"}</span>
            </div>
            <div className="quota-ring quota-ring--big" style={{ "--ring": ring } as CSSProperties}>
              <div className="quota-ring__inner">
                <strong className="num">{plan.effective === "PRO" ? "∞" : plan.remaining ?? 0}</strong>
                <span>tasks left</span>
              </div>
            </div>
            <div className="quota-row">
              <span>Daily cloud tasks</span>
              <strong className="num">
                {plan.dailyTasks === null ? "Unlimited" : `${plan.usedToday} / ${plan.dailyTasks}`}
              </strong>
            </div>
            <div className="quota-row">
              <span>Max file size</span>
              <strong className="num">{plan.maxFileMb} MB</strong>
            </div>
            <div className="quota-row">
              <span>History kept</span>
              <strong>{plan.historyDays === 1 ? "24 hours" : `${plan.historyDays} days`}</strong>
            </div>
            <a className="btn btn--primary btn--block" href="/pricing">
              {plan.effective === "PRO" ? "Manage plan" : "Unlock unlimited + 250 MB files"}
              <ArrowRight size={15} aria-hidden="true" />
            </a>
            <span className="field-hint">
              A free account unlocks every tool. Pro covers bigger secure cloud files and longer
              history.
            </span>
          </aside>

          <div className="history-card history-card--list">
            <div className="history-card__head">
              <span className="history-card__title">
                <History size={15} aria-hidden="true" /> Recent documents
              </span>
              <span className="badge num" aria-live="polite">{displayRows.length} entries</span>
            </div>
            {displayRows.length || showSkeleton ? (
              <ul className="history-list" aria-busy={showSkeleton} data-history-list="true">
                {displayRows.slice(0, 7).map((row) => {
                  const tool = getTool(row.toolId);
                  const done = row.status === "Completed" || row.status === "On device";
                  return (
                    <li key={`${row.source}-${row.id}`} className="history-row">
                      <span
                        className="history-row__icon"
                        style={{ background: tool?.accentSoft ?? "#E2DDE0" }}
                        aria-hidden="true"
                      >
                        <ToolGlyph toolId={row.toolId} category={tool?.category} size={16} />
                      </span>
                      <span className="history-row__main">
                        <span className="history-row__name" title={row.name}>
                          {row.name}
                        </span>
                        <span className="history-row__meta">
                          {tool?.name ?? row.toolId} · {timeAgo(row.createdAt)} ·{" "}
                          {row.source === "server" ? "secure cloud" : "on device"}
                        </span>
                      </span>
                      <span className="history-row__sizes num">
                        {row.outputSize ? (
                          <>
                            <span className="history-row__before">{formatBytes(row.size)}</span>
                            <ArrowRight size={11} aria-hidden="true" />
                            <strong>{formatBytes(row.outputSize)}</strong>
                          </>
                        ) : (
                          formatBytes(row.size)
                        )}
                      </span>
                      <span className={`badge${done ? " badge--green" : ""}`}>{row.status}</span>
                      <span className="history-row__actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Download"
                          aria-label={`Download ${row.name}`}
                          onClick={() => void download(row)}
                        >
                          <Download size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title={row.toolId === "compress-pdf" ? "Send to Merge" : "Send to Compress"}
                          aria-label={`Send ${row.name} to another tool`}
                          onClick={() => void chainTo(row, row.toolId === "compress-pdf" ? "merge-pdf" : "compress-pdf")}
                        >
                          <ArrowRight size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="AI summarize"
                          aria-label={`Summarize ${row.name} with AI PDF`}
                          onClick={() => void chainTo(row, "ai-pdf")}
                        >
                          <Sparkles size={14} />
                        </button>
                        {row.source === "local" ? (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Delete from history"
                            aria-label={`Delete ${row.name} from history`}
                            onClick={() => void removeLocal(row)}
                          >
                            <Trash2 size={14} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Delete processed files"
                            aria-label={`Delete processed files for ${row.name}`}
                            onClick={() => void purgeServer(row)}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </span>
                    </li>
                  );
                })}
                {showSkeleton
                  ? Array.from({ length: displayRows.length ? 2 : 3 }, (_, index) => (
                      <li className="history-row history-row--skeleton" key={`history-skeleton-${index}`} aria-hidden="true">
                        <span className="history-skeleton history-skeleton--icon" />
                        <span className="history-row__main">
                          <span className="history-skeleton history-skeleton--line" />
                          <span className="history-skeleton history-skeleton--short" />
                        </span>
                        <span className="history-skeleton history-skeleton--pill" />
                      </li>
                    ))
                  : null}
              </ul>
            ) : (
              <div className="history-empty">
                <History size={26} aria-hidden="true" />
                <strong>No history yet</strong>
                <span>Run any tool and the file appears here instantly. Files stay on your device unless you choose a cloud-powered tool.</span>
                <OpenToolsLink className="btn btn--small btn--primary">
                  Browse tools
                </OpenToolsLink>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
