"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

const Scene = dynamic(() => import("./PdfSceneCanvas"), {
  ssr: false,
  loading: () => <CssPdfStage />,
});

export type PdfProcessSceneProps = {
  accent?: string;
  progress: number;
  mood?: "processing" | "done" | "oops" | "cheer" | "idle";
  compact?: boolean;
};

export function CssPdfStage({ accent }: { accent?: string }) {
  const style = accent ? ({ "--tool-accent": accent } as React.CSSProperties) : undefined;
  return (
    <div className="css-stage" style={style} aria-hidden="true">
      <span className="css-stage__glow" />
      <span className="css-stage__ring" />
      <span className="css-stage__ring css-stage__ring--2" />
      <div className="css-stage__stack">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="css-page">
            <span />
            <span />
            <span />
            <span />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Interactive 3D processing stage. Three.js is lazy-loaded after mount so the
 * first paint stays instant; devices without WebGL or users who prefer reduced
 * motion get the CSS 3D fallback.
 */
export default function PdfProcessScene({ accent = "#3a5644", progress, mood = "processing" }: PdfProcessSceneProps) {
  const [use3d, setUse3d] = useState<boolean | null>(null);

  useEffect(() => {
    let ok = false;
    try {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      ok = !reduced && Boolean(gl);
    } catch {
      ok = false;
    }
    setUse3d(ok);
  }, []);

  if (use3d === null) return <CssPdfStage accent={accent} />;
  if (!use3d) return <CssPdfStage accent={accent} />;
  return <Scene accent={accent} progress={progress} mood={mood} />;
}
