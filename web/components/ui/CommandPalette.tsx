"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, History, Lock, Moon, Search, Sparkles, Sun, Upload } from "lucide-react";
import { ALL_TOOLS, categoryName, isGuestTool } from "@/lib/tools";
import { useStudio } from "@/components/providers/StudioProvider";
import { navigateTo } from "@/lib/client/runtime";
import ToolGlyph from "./ToolGlyph";

type Row =
  | { kind: "tool"; id: string; title: string; desc: string; color: string; toolId: string; category: string }
  | { kind: "action"; id: string; title: string; desc: string; color: string; action: "theme" | "recent" | "upload" };

export default function CommandPalette() {
  const { paletteOpen, setPaletteOpen, toggleTheme, setDrawerOpen, routeFiles, toast, account, accountReady } = useStudio();
  const guestLocked = accountReady && !account;
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!paletteOpen) return;
    setQuery("");
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [paletteOpen]);

  const rows = useMemo<Row[]>(() => {
    const q = query.trim().toLowerCase();
    const tools = ALL_TOOLS.filter((tool) => {
      if (!q) return tool.popular;
      const haystack = `${tool.name} ${tool.id} ${tool.description} ${categoryName(tool.category)} ${tool.mascot}`.toLowerCase();
      return q.split(/\s+/).every((part) => haystack.includes(part));
    }).slice(0, 9);
    const toolRows: Row[] = tools.map((tool) => ({
      kind: "tool",
      id: tool.id,
      title: tool.name,
      desc: tool.description,
      color: tool.accent,
      toolId: tool.id,
      category: tool.category,
    }));
    const actions: Row[] = [
      { kind: "action", id: "action-theme", title: "Switch warm / dark mode", desc: "Toggle the studio palette", color: "#758A89", action: "theme" },
      { kind: "action", id: "action-recent", title: "Open recent files", desc: "Your on-device IndexedDB history", color: "#2327D6", action: "recent" },
      { kind: "action", id: "action-upload", title: "Drop a file anywhere…", desc: "Choose a file and let us auto-route it", color: "#3A5644", action: "upload" },
    ];
    const filteredActions = q
      ? actions.filter((action) => `${action.title} ${action.desc}`.toLowerCase().includes(q))
      : actions;
    return [...toolRows, ...filteredActions];
  }, [query]);

  useEffect(() => {
    if (active >= rows.length) setActive(0);
  }, [rows, active]);

  if (!paletteOpen) return null;

  const runRow = (row: Row | undefined) => {
    if (!row) return;
    if (row.kind === "tool") {
      setPaletteOpen(false);
      navigateTo(`/tools/${row.toolId}`);
      return;
    }
    if (row.action === "theme") {
      toggleTheme();
      setPaletteOpen(false);
    } else if (row.action === "recent") {
      setPaletteOpen(false);
      setDrawerOpen(true);
    } else if (row.action === "upload") {
      fileRef.current?.click();
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      setPaletteOpen(false);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (rows.length ? (index + 1) % rows.length : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (rows.length ? (index - 1 + rows.length) % rows.length : 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      runRow(rows[active]);
    }
  };

  const toolRows = rows.filter((row): row is Extract<Row, { kind: "tool" }> => row.kind === "tool");
  const actionRows = rows.filter((row): row is Extract<Row, { kind: "action" }> => row.kind === "action");
  const indexOf = (row: Row) => rows.findIndex((entry) => entry.id === row.id);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setPaletteOpen(false);
      }}
      onKeyDown={onKeyDown}
    >
      <div className="palette">
        <div className="palette__input-row">
          <Search size={20} aria-hidden="true" />
          <input
            ref={inputRef}
            className="palette__input"
            placeholder={`Search ${ALL_TOOLS.length} tools or type a command…`}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            aria-label="Search tools and commands"
            autoComplete="off"
            spellCheck={false}
          />
          <span className="kbd">ESC</span>
        </div>
        <div className="palette__list" role="listbox" aria-label="Results">
          {toolRows.length ? <div className="palette__group-label">Tools</div> : null}
          {toolRows.map((row) => (
            <button
              key={row.id}
              type="button"
              role="option"
              aria-selected={rows[active]?.id === row.id}
              className={`palette__item${rows[active]?.id === row.id ? " palette__item--active" : ""}`}
              onMouseEnter={() => setActive(indexOf(row))}
              onClick={() => runRow(row)}
            >
              <span className="palette__item-icon" style={{ ["--item-color" as string]: row.color }}>
                <ToolGlyph toolId={row.toolId} category={row.category} size={18} />
              </span>
              <span className="palette__item-text">
                <span className="palette__item-title">{row.title}</span>
                <span className="palette__item-desc">{row.desc}</span>
              </span>
              {guestLocked && !isGuestTool(row.toolId) ? (
                <Lock size={13} className="palette__lock" aria-label="Sign in required" />
              ) : null}
              <ArrowRight size={16} className="palette__arrow" aria-hidden="true" />
            </button>
          ))}
          {actionRows.length ? <div className="palette__group-label">Quick actions</div> : null}
          {actionRows.map((row) => (
            <button
              key={row.id}
              type="button"
              role="option"
              aria-selected={rows[active]?.id === row.id}
              className={`palette__item${rows[active]?.id === row.id ? " palette__item--active" : ""}`}
              onMouseEnter={() => setActive(indexOf(row))}
              onClick={() => runRow(row)}
            >
              <span className="palette__item-icon" style={{ ["--item-color" as string]: row.color }}>
                {row.action === "theme" ? <Moon size={18} /> : row.action === "recent" ? <History size={18} /> : <Upload size={18} />}
              </span>
              <span className="palette__item-text">
                <span className="palette__item-title">{row.title}</span>
                <span className="palette__item-desc">{row.desc}</span>
              </span>
              <Sparkles size={15} className="palette__arrow" aria-hidden="true" />
            </button>
          ))}
          {!rows.length ? (
            <div className="palette__empty">
              No tool matches “{query}”. Try “compress”, “convert”, “sign” or “ocr”.
            </div>
          ) : null}
        </div>
        <div className="palette__footer">
          <div className="palette__hints">
            <span><span className="kbd">↑</span><span className="kbd">↓</span> navigate</span>
            <span><span className="kbd">↵</span> open</span>
            <span><span className="kbd">esc</span> close</span>
          </div>
          <span>{ALL_TOOLS.length} tools · on-device by default</span>
        </div>
        <input
          ref={fileRef}
          type="file"
          multiple
          className="sr-only"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (!files.length) return;
            setPaletteOpen(false);
            const route = routeFiles(files, true);
            toast(`Routing ${files.length} file${files.length === 1 ? "" : "s"} → ${route.toolId.replace(/-/g, " ")}`);
          }}
        />
      </div>
    </div>
  );
}
