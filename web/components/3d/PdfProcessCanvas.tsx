"use client";

import { useEffect, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";

function Stack({ mode, active }: { mode: string; active: boolean }) {
  const g = useRef<THREE.Group>(null!);
  useFrame((state) => {
    if (!g.current) return;
    const t = state.clock.getElapsedTime();
    g.current.rotation.y = Math.sin(t * 0.5) * 0.25;
    g.current.rotation.x = 0.25 + Math.sin(t * 0.3) * 0.05;
    if (active) g.current.position.y = Math.sin(t * 1.5) * 0.05;
  });
  const color = mode === "compress" ? "#10b981" : mode === "merge" ? "#6366f1" : mode === "split" ? "#f59e0b" : mode === "protect" || mode === "sign" ? "#111827" : "#7c3aed";
  return (
    <group ref={g}>
      <ambientLight intensity={0.9} />
      <directionalLight position={[3, 4, 5]} intensity={1.2} />
      {[0,1,2,3,4].map((i)=>(
        <RoundedBox key={i} args={[1.6,2.1,0.06]} radius={0.04} smoothness={2} position={[ (i-2)*0.02, (i-2)*0.05, (i-2)*0.08 ]} rotation={[0,0,(i-2)*0.01]}>
          <meshPhysicalMaterial color={i===4?color:"#f8fafc"} transparent opacity={0.82} roughness={0.2} metalness={0.1} />
        </RoundedBox>
      ))}
    </group>
  );
}

export default function PdfProcessCanvas({ toolId, active=false }: { toolId: string; active?: boolean }) {
  const [ok, setOk] = useState(false);
  const [inView, setInView] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setOk(!reduced);
  }, []);
  useEffect(() => {
    if (!ref.current) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.1 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  const mode =
    toolId.includes("compress") ? "compress" :
    toolId.includes("merge") ? "merge" :
    toolId.includes("split") || toolId.includes("extract") ? "split" :
    toolId.includes("protect") || toolId.includes("sign") || toolId.includes("lock") ? "protect" : "convert";
  if (!ok) return <div className="pdf-process-canvas pdf-process-canvas--fallback" aria-hidden="true" />;
  return (
    <div ref={ref} className="pdf-process-canvas" aria-hidden="true">
      <Canvas camera={{ position: [0, 0, 4.5], fov: 45 }} dpr={[1, 1.5]} frameloop={inView ? "always" : "demand"} gl={{ antialias: true, alpha: true }}>
        <Stack mode={mode} active={active} />
      </Canvas>
    </div>
  );
}
