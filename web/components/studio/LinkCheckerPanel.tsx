"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileWarning,
  Link2,
  Loader2,
  Search,
} from "lucide-react";
import { downloadBlob } from "@/lib/client/fileStore";
import {
  parseLinkReport,
  type LinkReport,
  type LinkRow,
} from "@/lib/client/linkReport";
import type { ResultFile } from "@/lib/types";
import type { Phase } from "@/components/workspace/types";

function replacementsToText(raw: string): string {
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw) as unknown;
    const entries: Array<[string, string]> = Array.isArray(parsed)
      ? parsed.map((item) => {
          const entry = item as { from?: string; to?: string };
          return [entry.from ?? "", entry.to ?? ""];
        })
      : Object.entries(parsed as Record<string, string>);
    return entries
      .filter(([from, to]) => from && to)
      .map(([from, to]) => `${from} -> ${to}`)
      .join("\n");
  } catch {
    return raw;
  }
}

function ReplacementsBox({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="link-checker__replacements">
      <label htmlFor="link-replacements">
        URL replacements
        <span>old URL -&gt; new URL, one per line</span>
      </label>
      <textarea
        id="link-replacements"
        rows={3}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={"https://old.example.com/page -> https://new.example.com/page"}
        spellCheck={false}
      />
      <small>
        Applied to the fixed PDF when you run the audit. Leave blank to
        auto-fix HTTPS links only.
      </small>
    </div>
  );
}

export default function LinkCheckerPanel({
  result,
  phase,
  options,
  setOption,
}: {
  result: ResultFile | null;
  phase: Phase;
  options: Record<string, string>;
  setOption: (key: string, value: string) => void;
}) {
  const [report, setReport] = useState<LinkReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [replacementsText, setReplacementsText] = useState(() =>
    replacementsToText(options.replacements_json || ""),
  );

  useEffect(() => {
    setReplacementsText(replacementsToText(options.replacements_json || ""));
  }, [options.replacements_json]);

  const onReplacementsChange = (value: string) => {
    setReplacementsText(value);
    const map: Record<string, string> = {};
    value.split("\n").forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const parts = trimmed.split("->");
      if (parts.length === 2) {
        const from = parts[0].trim();
        const to = parts[1].trim();
        if (from && to) map[from] = to;
      }
    });
    setOption("replacements_json", JSON.stringify(map));
  };

  useEffect(() => {
    if (!result) {
      setReport(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    parseLinkReport(result.blob)
      .then((next) => {
        if (!cancelled) setReport(next);
      })
      .catch((error) => {
        if (!cancelled)
          setReport({
            rows: [],
            summary: {},
            error: error instanceof Error ? error.message : String(error),
          });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [result]);

  const summary = useMemo(() => {
    const rows = report?.rows || [];
    const broken = rows.filter((row) =>
      /^(4|5)\d\d|timeout|error|failed/i.test(row.status),
    );
    const external = rows.filter((row) => row.kind === "external");
    return {
      total: rows.length,
      external: external.length,
      broken: broken.length,
      ok: rows.length - broken.length,
      https:
        report?.summary["HTTPS auto-fixes applied"] ||
        report?.summary["https fixes"] ||
        "",
    };
  }, [report]);

  if (!result) {
    return (
      <div className="link-checker">
        <div className="link-checker__empty">
          <Search size={22} aria-hidden="true" />
          <strong>No audit report yet</strong>
          <p>
            Run the link checker and it will build a Links workbook plus a
            Summary sheet you can open in any spreadsheet app.
          </p>
          <ol>
            <li>Upload a PDF with hyperlinks.</li>
            <li>Choose external-only, broken-only, or every link.</li>
            <li>
              Run the audit — the result ZIP includes the report and, when fixes
              are possible, a repaired PDF.
            </li>
          </ol>
          <div style={{ marginTop: 16 }}>
            <ReplacementsBox
              value={replacementsText}
              onChange={onReplacementsChange}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="link-checker">
      <div className="link-checker__head">
        <div>
          <p className="link-checker__kicker">Hyperlink &amp; citation audit</p>
          <h4 className="link-checker__title">{result.name}</h4>
        </div>
        <button
          type="button"
          className="btn btn--small btn--ghost"
          onClick={() => downloadBlob(result.blob, result.name)}
        >
          <Download size={14} /> Report
        </button>
      </div>

      <ReplacementsBox value={replacementsText} onChange={onReplacementsChange} />

      {loading ? (
        <div className="link-checker__loading">
          <Loader2 size={18} aria-hidden="true" /> Reading the audit workbook…
        </div>
      ) : report ? (
        report.error ? (
          <div className="link-checker__error">
            <FileWarning size={18} aria-hidden="true" />
            <span>{report.error}</span>
          </div>
        ) : (
          <>
            <div className="link-checker__summary">
              <div className="link-stat">
                <span>Links</span>
                <strong>{summary.total}</strong>
              </div>
              <div className="link-stat">
                <span>External</span>
                <strong>{summary.external}</strong>
              </div>
              <div className="link-stat is-ok">
                <span>Checked OK</span>
                <strong>{summary.ok}</strong>
              </div>
              <div className="link-stat is-bad">
                <span>Broken</span>
                <strong>{summary.broken}</strong>
              </div>
              {summary.https ? (
                <div className="link-stat is-accent">
                  <span>HTTPS fixes</span>
                  <strong>{summary.https}</strong>
                </div>
              ) : null}
            </div>

            {report.rows.length ? (
              <div className="link-table-wrap">
                <table className="link-table">
                  <thead>
                    <tr>
                      <th>Page</th>
                      <th>Kind</th>
                      <th>Target</th>
                      <th>Status</th>
                      <th>Final URL</th>
                      <th>Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row: LinkRow, index) => (
                      <tr
                        key={`${row.page}-${row.target}-${index}`}
                        className={
                          /^(4|5)\d\d|timeout|error|failed/i.test(row.status)
                            ? "is-bad"
                            : "is-ok"
                        }
                      >
                        <td className="num">{row.page}</td>
                        <td>
                          {row.kind === "internal" ? "Internal" : "External"}
                        </td>
                        <td className="link-cell" title={row.target}>
                          {row.target}
                        </td>
                        <td>
                          <span
                            className={`link-status${/^(4|5)\d\d|timeout|error|failed/i.test(row.status) ? " is-bad" : " is-ok"}`}
                          >
                            {row.status}
                          </span>
                        </td>
                        <td className="link-cell" title={row.finalUrl}>
                          {row.finalUrl || "—"}
                        </td>
                        <td className="link-note" title={row.note}>
                          {row.note || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="link-checker__empty">
                <Link2 size={22} aria-hidden="true" />
                <strong>No hyperlinks found</strong>
                <p>
                  This PDF has no clickable links or internal page jumps to
                  audit.
                </p>
              </div>
            )}

            {report.fixedPdf && report.fixedPdfName ? (
              <div className="link-checker__patch">
                <CheckCircle2 size={18} aria-hidden="true" />
                <span>{report.fixedPdfName} is included in this result.</span>
                <button
                  type="button"
                  className="btn btn--small"
                  onClick={() =>
                    downloadBlob(
                      report.fixedPdf as Blob,
                      report.fixedPdfName as string,
                    )
                  }
                >
                  <Download size={14} /> Download repaired PDF
                </button>
              </div>
            ) : null}
          </>
        )
      ) : null}

      {phase === "error" ? (
        <div className="link-checker__error">
          <AlertTriangle size={18} aria-hidden="true" />
          <span>
            The audit finished with an error. Try again with a smaller PDF.
          </span>
        </div>
      ) : null}
    </div>
  );
}
