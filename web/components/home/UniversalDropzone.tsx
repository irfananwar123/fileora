"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import Dropzone from "@/components/workspace/Dropzone";
import { useStudio } from "@/components/providers/StudioProvider";

export default function UniversalDropzone() {
  const { routeFiles } = useStudio();
  const [route, setRoute] = useState<{ toolId: string; reason: string } | null>(null);
  return (
    <div style={{ display: "grid", gap: 10, width: "100%" }}>
      <Dropzone
        variant="hero"
        multiple
        onFiles={(files) => setRoute(routeFiles(files, true))}
        title="Drop any file anywhere"
        hint="We inspect what you dropped and open the right workspace instantly."
      />
      {route ? (
        <div className="route-toast" role="status">
          <Sparkles size={16} aria-hidden="true" />
          <span>{route.reason}</span>
          <span className="badge">0 ms to add</span>
        </div>
      ) : null}
    </div>
  );
}
