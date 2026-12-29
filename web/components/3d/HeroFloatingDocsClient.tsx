"use client";
import dynamic from "next/dynamic";
import HeroCssScene from "./HeroCssScene";

const HeroFloatingDocs = dynamic(() => import("./HeroFloatingDocs"), {
  ssr: false,
  loading: () => <HeroCssScene />,
});

export default function HeroFloatingDocsClient() {
  return <HeroFloatingDocs />;
}
