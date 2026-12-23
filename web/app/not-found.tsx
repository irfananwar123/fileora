import { FileQuestion } from "lucide-react";

export default function NotFound() {
  return (
    <section className="section">
      <div className="shell" style={{ display: "grid", justifyItems: "center", textAlign: "center", gap: 16 }}>
        <span className="eyebrow eyebrow--lime">404 · lost page</span>
        <FileQuestion size={54} aria-hidden="true" />
        <h1 className="section-title">This page wandered off.</h1>
        <p className="section-sub">The tool or page you are looking for does not exist. The crew can help you find another.</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
          <a className="btn btn--primary" href="/tools">
            Browse all tools
          </a>
          <a className="btn" href="/">
            Back home
          </a>
        </div>
      </div>
    </section>
  );
}
