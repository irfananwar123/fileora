"use client";

import { useEffect, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";

export default function FocusModeToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    document.body.classList.toggle("focus-mode", on);
    return () => document.body.classList.remove("focus-mode");
  }, [on]);
  return (
    <button type="button" className="btn btn--small btn--ghost focus-mode-btn" onClick={() => setOn((v) => !v)} aria-pressed={on}>
      {on ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
      <span>{on ? "Exit focus" : "Focus mode"}</span>
    </button>
  );
}
