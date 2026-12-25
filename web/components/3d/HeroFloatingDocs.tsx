"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Float } from "@react-three/drei";
import * as THREE from "three";

function DocSheet({ position, rotation, color, scale=1 }: { position: [number,number,number]; rotation:[number,number,number]; color:string; scale?:number }) {
  const ref = useRef<THREE.Mesh>(null!);
  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    if (!ref.current) return;
    ref.current.position.y = position[1] + Math.sin(t * 0.6 + position[0]) * 0.08;
    ref.current.rotation.z = rotation[2] + Math.sin(t * 0.25 + position[0]) * 0.03;
  });
  return (
    <Float speed={1.2} rotationIntensity={0.25} floatIntensity={0.4}>
      <mesh ref={ref} position={position} rotation={rotation} scale={scale}>
        <boxGeometry args={[1.25, 1.7, 0.03]} />
        <meshPhysicalMaterial color={color} transparent opacity={0.55} roughness={0.15} metalness={0.1} transmission={0.15} clearcoat={0.8} />
      </mesh>
    </Float>
  );
}

function Scene() {
  const group = useRef<THREE.Group>(null!);
  useFrame((state) => {
    if (!group.current) return;
    const mx = state.pointer.x * 0.2;
    const my = state.pointer.y * 0.15;
    group.current.rotation.y = THREE.MathUtils.lerp(group.current.rotation.y, mx, 0.05);
    group.current.rotation.x = THREE.MathUtils.lerp(group.current.rotation.x, -my, 0.05);
  });
  const docs = useMemo(() => ([
    { p:[-2.2,0.4,-0.5] as [number,number,number], r:[0.1,0.3, -0.18] as [number,number,number], c:"#dbeafe", s:1.0 },
    { p:[-0.8,-0.2,0.2] as [number,number,number], r:[-0.05, -0.2, 0.1] as [number,number,number], c:"#ede9fe", s:1.05 },
    { p:[0.8,0.5,0.0] as [number,number,number], r:[0.12,0.15,-0.08] as [number,number,number], c:"#dcfce7", s:0.95 },
    { p:[2.1,-0.1,-0.4] as [number,number,number], r:[-0.08,-0.25,0.16] as [number,number,number], c:"#fef3c7", s:1.0 },
    { p:[0.0,1.1,-0.8] as [number,number,number], r:[0.2,0.05,-0.05] as [number,number,number], c:"#fce7f3", s:0.85 },
  ]), []);
  return (
    <group ref={group}>
      <ambientLight intensity={0.9} />
      <directionalLight position={[3,4,5]} intensity={1.2} />
      <pointLight position={[-3,2,3]} intensity={0.7} color="#ffffff" />
      {docs.map((d,i)=>(<DocSheet key={i} position={d.p} rotation={d.r} color={d.c} scale={d.s} />))}
    </group>
  );
}

export default function HeroFloatingDocs() {
  const [ok, setOk] = useState(false);
  const [inView, setInView] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lowMem = (navigator as any).deviceMemory && (navigator as any).deviceMemory < 4;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    setOk(!reduced && !lowMem && !coarse);
  }, []);
  useEffect(() => {
    if (!ref.current) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.1 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  if (!ok) return <div className="hero-3d hero-3d--fallback" aria-hidden="true" />;
  return (
    <div ref={ref} className="hero-3d" aria-hidden="true">
      <Canvas camera={{ position: [0, 0, 5.2], fov: 45 }} dpr={[1, 1.5]} frameloop={inView ? "always" : "demand"} gl={{ antialias: true, alpha: true }}>
        <Scene />
      </Canvas>
    </div>
  );
}
