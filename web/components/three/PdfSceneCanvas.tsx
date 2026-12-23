"use client";

import { useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Float, OrbitControls, RoundedBox } from "@react-three/drei";
import * as THREE from "three";

type SceneProps = {
  accent: string;
  progress: number;
  mood: string;
};

const PAGE_TINTS = ["#fffdf8", "#e0e1ff", "#e2ecd9", "#fcebc6", "#faddd7"];

function PaperDeck({ accent, progress, mood }: SceneProps) {
  const group = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const orb = useRef<THREE.Mesh>(null);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    if (group.current) {
      const spin = Math.sin(t * 0.55) * 0.32 + (progress / 100) * Math.PI * 0.55;
      group.current.rotation.y += (spin - group.current.rotation.y) * Math.min(1, delta * 3.2);
      const hop = mood === "done" ? Math.abs(Math.sin(t * 6.2)) * 0.32 : Math.sin(t * 1.35) * 0.07;
      group.current.position.y += (hop - group.current.position.y) * Math.min(1, delta * 5);
    }
    if (ring.current) {
      ring.current.rotation.z += delta * (mood === "done" ? 2.4 : 1.05);
      ring.current.rotation.x = Math.PI / 2.4 + Math.sin(t * 0.8) * 0.18;
      const target = 0.9 + (progress / 100) * 0.55;
      ring.current.scale.setScalar(ring.current.scale.x + (target - ring.current.scale.x) * Math.min(1, delta * 4));
    }
    if (orb.current) {
      orb.current.position.x = Math.cos(t * 1.4) * 1.85;
      orb.current.position.z = Math.sin(t * 1.4) * 1.2;
      orb.current.position.y = 0.55 + Math.sin(t * 2.1) * 0.22;
    }
  });

  return (
    <>
      <ambientLight intensity={0.85} />
      <directionalLight position={[3, 5, 4]} intensity={1.7} color="#fff5df" castShadow />
      <pointLight position={[-3, -1, 2]} intensity={10} color={accent} distance={8} />
      <group ref={group} position={[0, 0.05, 0]}>
        {[0, 1, 2, 3, 4].map((index) => {
          const offset = index - 2;
          return (
            <Float key={index} speed={1.1 + index * 0.22} rotationIntensity={0.18} floatIntensity={0.42}>
              <group
                position={[offset * 0.36, Math.sin(index * 1.9) * 0.1, -index * 0.22]}
                rotation={[0.05, offset * -0.28, offset * 0.055]}
              >
                <RoundedBox args={[1.32, 1.72, 0.05]} radius={0.07} smoothness={4} castShadow receiveShadow>
                  <meshStandardMaterial color={PAGE_TINTS[index % PAGE_TINTS.length]} roughness={0.55} metalness={0.03} />
                </RoundedBox>
                <mesh position={[-0.32, 0.56, 0.04]}>
                  <boxGeometry args={[0.52, 0.1, 0.03]} />
                  <meshStandardMaterial color={accent} roughness={0.4} />
                </mesh>
                <mesh position={[-0.08, 0.32, 0.04]}>
                  <boxGeometry args={[0.98, 0.055, 0.03]} />
                  <meshStandardMaterial color="#b9ad9b" roughness={0.7} />
                </mesh>
                <mesh position={[-0.2, 0.13, 0.041]}>
                  <boxGeometry args={[0.74, 0.055, 0.03]} />
                  <meshStandardMaterial color="#c9bfae" roughness={0.7} />
                </mesh>
                <mesh position={[-0.22, -0.06, 0.041]}>
                  <boxGeometry args={[0.7, 0.055, 0.03]} />
                  <meshStandardMaterial color="#c9bfae" roughness={0.7} />
                </mesh>
              </group>
            </Float>
          );
        })}
      </group>
      <mesh ref={ring} rotation={[Math.PI / 2.4, 0, 0]} position={[0, -0.04, 0]}>
        <torusGeometry args={[1.75, 0.028, 12, 96]} />
        <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={0.7} roughness={0.3} />
      </mesh>
      <mesh ref={orb} position={[1.8, 0.6, 0.6]}>
        <icosahedronGeometry args={[0.18, 1]} />
        <meshStandardMaterial color="#d8f36b" emissive="#d8f36b" emissiveIntensity={0.45} roughness={0.35} />
      </mesh>
      <ContactShadows position={[0, -1.28, 0]} opacity={0.42} scale={7} blur={2.4} far={3.4} color="#000000" />
      <OrbitControls enableZoom={false} enablePan={false} autoRotate autoRotateSpeed={0.8} rotateSpeed={0.55} minPolarAngle={Math.PI / 3.2} maxPolarAngle={Math.PI / 1.8} makeDefault />
    </>
  );
}

export default function PdfSceneCanvas(props: SceneProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.6]}
      camera={{ position: [0, 0.35, 5.6], fov: 40 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      style={{ position: "absolute", inset: 0 }}
      aria-hidden="true"
    >
      <PaperDeck {...props} />
    </Canvas>
  );
}
