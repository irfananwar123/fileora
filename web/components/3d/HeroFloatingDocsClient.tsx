"use client";
import dynamic from "next/dynamic";

const HeroFloatingDocs = dynamic(() => import("./HeroFloatingDocs"), { ssr: false, loading: () => <div className="hero-3d hero-3d--fallback" aria-hidden="true" /> });

export default function HeroFloatingDocsClient() {
  return <HeroFloatingDocs />;
}
