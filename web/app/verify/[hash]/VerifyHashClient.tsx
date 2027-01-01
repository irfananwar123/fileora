"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, FileCheck2, Hash, ShieldAlert, Upload } from "lucide-react";

function normalizeHash(value: string): string {
  return (value || "").trim().toLowerCase().replace(/[^a-f0-9]/g, "").slice(0, 128);
}

async function sha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default function VerifyHashClient({ initialHash }: { initialHash: string }) {
  const [hash, setHash] = useState(() => normalizeHash(initialHash === "_" ? "" : initialHash));
  const [fileName, setFileName] = useState<string>("");
  const [actual, setActual] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>("");

  useEffect(() => {
    // Static export builds /verify/_; real deployments serve /verify/<hash>.
    const fromPath = normalizeHash(window.location.pathname.split("/").filter(Boolean).pop() || "");
    if (fromPath && fromPath !== "_") setHash(fromPath);
    const fromQuery = normalizeHash(new URLSearchParams(window.location.search).get("hash") || "");
    if (!fromPath && fromQuery) setHash(fromQuery);
  }, []);

  const match = useMemo(() => Boolean(hash && actual && hash === actual), [hash, actual]);

  const onFile = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setError("");
    setFileName(file.name);
    try {
      const next = await sha256Hex(file);
      setActual(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not hash this file in the browser.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="legal-page" style={{ maxWidth: 920, margin: "0 auto", padding: "48px 20px 80px" }}>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "8px 12px", borderRadius: 999, background: "#eef5ff", color: "#2457d6", fontWeight: 700, fontSize: 12, marginBottom: 18 }}>
        <ShieldAlert size={14} /> Fileora document verification
      </div>
      <h1 style={{ fontSize: "clamp(30px,4vw,48px)", lineHeight: 1.05, margin: "0 0 14px", letterSpacing: "-0.03em" }}>Verify a stamped document</h1>
      <p style={{ fontSize: 17, lineHeight: 1.75, color: "#556274", maxWidth: 760, margin: "0 0 28px" }}>
        This page verifies the SHA-256 seal embedded by Fileora&apos;s QR Verify Stamp. The hash is computed locally in your browser — the document is not uploaded.
      </p>

      <section style={{ background: "#fff", border: "1px solid #dbe4f0", borderRadius: 24, padding: 24, boxShadow: "0 12px 30px rgba(15,23,42,0.05)" }}>
        <div style={{ display: "grid", gap: 16 }}>
          <label style={{ display: "grid", gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "#24324d" }}><Hash size={14} style={{ verticalAlign: "-2px" }} /> Expected SHA-256 hash</span>
            <input
              value={hash}
              onChange={(e) => setHash(normalizeHash(e.target.value))}
              placeholder="Paste the document hash"
              style={{ width: "100%", padding: "14px 16px", borderRadius: 14, border: "1px solid #cfd9e8", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 14 }}
            />
          </label>

          <label style={{ display: "grid", gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "#24324d" }}><Upload size={14} style={{ verticalAlign: "-2px" }} /> Original file to verify</span>
            <input type="file" accept=".pdf,application/pdf" onChange={(e) => void onFile(e.target.files?.[0] || null)} style={{ padding: "10px 0" }} />
          </label>

          {busy ? <p style={{ color: "#5f6f86" }}>Computing SHA-256 locally…</p> : null}
          {error ? <p style={{ color: "#b42318" }}>{error}</p> : null}

          {actual ? (
            <div style={{ borderRadius: 18, padding: 18, background: match ? "#ecfdf5" : "#fff7ed", border: `1px solid ${match ? "#a7f3d0" : "#fed7aa"}` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 800, color: match ? "#047857" : "#c2410c", marginBottom: 10 }}>
                {match ? <CheckCircle2 size={20} /> : <ShieldAlert size={20} />}
                {match ? "Hash match — this file matches the stamped seal." : "No match — this file does not match the stamped hash."}
              </div>
              <div style={{ display: "grid", gap: 8, fontSize: 13 }}>
                <div><strong>File:</strong> {fileName || "—"}</div>
                <div><strong>Expected:</strong> <code style={{ wordBreak: "break-all" }}>{hash || "—"}</code></div>
                <div><strong>Actual:</strong> <code style={{ wordBreak: "break-all" }}>{actual}</code></div>
              </div>
            </div>
          ) : (
            <div style={{ borderRadius: 18, padding: 18, background: "#f8fafc", border: "1px solid #e5ebf3", color: "#5f6f86", display: "flex", gap: 10, alignItems: "flex-start" }}>
              <FileCheck2 size={18} style={{ marginTop: 2 }} />
              <div>
                <strong style={{ display: "block", color: "#24324d", marginBottom: 4 }}>Ready to verify</strong>
                Select the original PDF. We&apos;ll compute its SHA-256 locally and compare it to the seal hash.
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
