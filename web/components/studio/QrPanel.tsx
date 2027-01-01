"use client";

import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  Copy,
  ExternalLink,
  Lock,
  QrCode,
  ShieldCheck,
} from "lucide-react";

type QrPanelProps = {
  file: File | null;
  options: Record<string, string>;
  setOption: (key: string, value: string) => void;
};

function fileHash(file: File): Promise<string> {
  return file.arrayBuffer().then((buffer) =>
    crypto.subtle.digest("SHA-256", buffer).then((digest) =>
      Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join(""),
    ),
  );
}

export default function QrPanel({ file, options, setOption }: QrPanelProps) {
  const [hash, setHash] = useState("");
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!file) {
      setHash("");
      setQr("");
      return;
    }
    let cancelled = false;
    setBusy(true);
    void fileHash(file)
      .then((value) => {
        if (cancelled) return;
        setHash(value);
        const baseUrl = (
          options.base_url || "https://www.filetopdf.in"
        ).replace(/\/+$/, "");
        const verifyUrl = `${baseUrl}/verify/${value}`;
        QRCode.toDataURL(verifyUrl, {
          width: 280,
          margin: 1,
          errorCorrectionLevel: "M",
        })
          .then((dataUrl) => {
            if (!cancelled) setQr(dataUrl);
          })
          .catch(() => {
            if (!cancelled) setQr("");
          });
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file, options.base_url]);

  const verifyUrl = useMemo(
    () =>
      hash
        ? `${(options.base_url || "https://www.filetopdf.in").replace(/\/+$/, "")}/verify/${hash}`
        : "",
    [hash, options.base_url],
  );

  const copy = async () => {
    if (!verifyUrl) return;
    try {
      await navigator.clipboard.writeText(verifyUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="qr-panel">
      <div className="qr-panel__head">
        <div>
          <p className="qr-panel__kicker">Dynamic QR verification seal</p>
          <h4 className="qr-panel__title">Anti-tamper certificate stamp</h4>
        </div>
        <ShieldCheck size={20} aria-hidden="true" />
      </div>

      {!file ? (
        <div className="qr-panel__empty">
          <QrCode size={24} aria-hidden="true" />
          <strong>Add a certificate or invoice</strong>
          <p>
            Upload a PDF in the Input pane and this panel will compute its
            SHA-256 hash and build a scannable verification seal.
          </p>
        </div>
      ) : (
        <>
          <div className="qr-panel__seal">
            <div className="qr-panel__qr">
              {busy ? (
                <span className="num">Hashing…</span>
              ) : qr ? (
                <img
                  src={qr}
                  alt="QR verification seal"
                  width={220}
                  height={220}
                />
              ) : (
                <span className="num">QR unavailable</span>
              )}
            </div>
            <div className="qr-panel__meta">
              <span className="qr-panel__badge">
                <Lock size={13} /> SHA-256
              </span>
              <code className="qr-panel__hash">{hash || "—"}</code>
              <span className="qr-panel__file">{file.name}</span>
              <span className="qr-panel__url">{verifyUrl || "—"}</span>
              <div className="qr-panel__actions">
                <button
                  type="button"
                  className="btn btn--small"
                  onClick={copy}
                  disabled={!verifyUrl}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}{" "}
                  {copied ? "Copied" : "Copy link"}
                </button>
                <a
                  className="btn btn--small btn--ghost"
                  href={verifyUrl || "#"}
                  target="_blank"
                  rel="noreferrer"
                  aria-disabled={!verifyUrl}
                  onClick={(event) => {
                    if (!verifyUrl) event.preventDefault();
                  }}
                >
                  <ExternalLink size={14} /> Verify
                </a>
              </div>
            </div>
          </div>

          <div className="qr-panel__note">
            <ShieldCheck size={16} aria-hidden="true" />
            <p>
              The seal embeds <code>{hash || "the document hash"}</code>. Scan
              it to open <code>{verifyUrl || "the verification page"}</code>.
              The server re-hashes the uploaded PDF, so any edit, page removal
              or metadata change breaks the seal.
            </p>
          </div>

          <label className="qr-panel__field">
            <span>Verify link base URL</span>
            <input
              value={options.base_url || "https://www.filetopdf.in"}
              onChange={(event) => setOption("base_url", event.target.value)}
              placeholder="https://www.filetopdf.in"
            />
          </label>
          <label className="qr-panel__field">
            <span>Stamp label</span>
            <input
              value={options.stamp_label || "VERIFIED"}
              onChange={(event) => setOption("stamp_label", event.target.value)}
              maxLength={40}
            />
          </label>
          <p className="qr-panel__hint">
            The server draws the seal, QR and a human-readable certificate stamp
            onto the PDF. Downloads keep the original file name with{" "}
            <code>-stamped</code> appended.
          </p>
        </>
      )}
    </div>
  );
}
