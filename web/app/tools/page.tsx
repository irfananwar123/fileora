import type { Metadata } from "next";
import AllToolsPage from "@/components/home/AllToolsPage";

export const metadata: Metadata = {
  title: "All tools",
  description: "Browse working File to PDF tools and see whether each one runs on your device or uploads to server.",
  alternates: { canonical: "/tools" },
};

export default function ToolsPage() {
  return <AllToolsPage />;
}
