import { FileText, Layers, Minimize2, ScanText, ShieldCheck, Sparkles } from "lucide-react";

/**
 * Rich CSS-only 3D hero scene used on phones, coarse pointers, reduced-motion
 * devices and while the WebGL scene is loading. It replaces the old empty
 * radial-gradient placeholder with floating documents, studio action cards,
 * orbit rings and a scanning laser line — zero JavaScript, zero WebGL.
 */
export default function HeroCssScene() {
  return (
    <div className="hero-3d hero-3d--css" aria-hidden="true">
      <span className="hero-3d__aura" />
      <span className="hero-3d__grid" />
      <span className="hero-3d__ring hero-3d__ring--1" />
      <span className="hero-3d__ring hero-3d__ring--2" />

      <div className="hero-3d__stage">
        <div className="hero-3d__card hero-3d__card--main">
          <div className="hero-3d__doc-head">
            <span className="hero-3d__pdf">PDF</span>
            <div className="hero-3d__doc-title">
              <strong>annual-report</strong>
              <small>PDF · 12 pages · 2.4 MB</small>
            </div>
            <span className="hero-3d__doc-dot" />
          </div>
          <div className="hero-3d__lines">
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <span className="hero-3d__scan" />
          <div className="hero-3d__progress">
            <span>
              <i />
            </span>
            <em>Ready</em>
          </div>
        </div>

        <div className="hero-3d__card hero-3d__card--a">
          <span className="hero-3d__icon hero-3d__icon--green">
            <Minimize2 size={14} />
          </span>
          <span className="hero-3d__card-copy">
            <strong>Compress</strong>
            <small>18.4 MB → 2.1 MB</small>
          </span>
        </div>

        <div className="hero-3d__card hero-3d__card--b">
          <span className="hero-3d__icon hero-3d__icon--violet">
            <ScanText size={14} />
          </span>
          <span className="hero-3d__card-copy">
            <strong>OCR</strong>
            <small>100+ languages</small>
          </span>
        </div>

        <div className="hero-3d__card hero-3d__card--c">
          <span className="hero-3d__icon hero-3d__icon--rose">
            <ShieldCheck size={14} />
          </span>
          <span className="hero-3d__card-copy">
            <strong>Protect &amp; Sign</strong>
            <small>AES-256 · E-sign</small>
          </span>
        </div>

        <div className="hero-3d__card hero-3d__card--d">
          <span className="hero-3d__icon hero-3d__icon--blue">
            <Sparkles size={14} />
          </span>
          <span className="hero-3d__card-copy">
            <strong>AI Chat</strong>
            <small>Ask your PDF</small>
          </span>
        </div>

        <span className="hero-3d__pill hero-3d__pill--merge">
          <Layers size={11} /> Merge 12 files
        </span>
        <span className="hero-3d__pill hero-3d__pill--private">
          <FileText size={11} /> On-device
        </span>
      </div>
    </div>
  );
}
