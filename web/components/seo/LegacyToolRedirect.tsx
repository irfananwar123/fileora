"use client";

import { useEffect } from "react";

export default function LegacyToolRedirect({ slug }: { slug: string }) {
  useEffect(() => {
    const target = `/${slug}${window.location.search}${window.location.hash}`;
    window.location.replace(target);
  }, [slug]);

  return (
    <main className="page">
      <section className="section">
        <div className="shell">
          <p>Redirecting to <a href={`/${slug}`}>/{slug}</a>…</p>
        </div>
      </section>
    </main>
  );
}
