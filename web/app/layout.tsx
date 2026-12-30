import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";
import "./brand.css";
import { StudioProvider } from "@/components/providers/StudioProvider";
import StudioShell from "@/components/ui/StudioShell";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://www.filetopdf.in";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "File to PDF — Every PDF tool in one place",
    template: "%s | File to PDF",
  },
  description:
    "Convert, edit, compress and sign PDFs, plus tools for exam photos, passport photos, Aadhaar masking, resumes and GST invoices. Every tool says whether it runs on your device or uploads to server.",
  applicationName: "File to PDF",
  alternates: {
    canonical: "/",
    languages: {
      "en-IN": "en-IN",
      en: "en",
      "x-default": "en",
    },
  },
  icons: {
    icon: [{ url: "/brand/favicon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/brand/app-icon.svg" }],
  },
  manifest: "/manifest.json",
  openGraph: {
    title: "File to PDF — Every PDF tool in one place",
    description:
      "PDF tools with clear privacy labels: every tool tells you whether it runs on your device or uploads to server.",
    url: siteUrl,
    siteName: "File to PDF",
    type: "website",
    locale: "en_IN",
  },
  twitter: {
    card: "summary_large_image",
    title: "File to PDF — Every PDF tool in one place",
    description: "PDF tools with clear privacy labels and no blanket “everything stays on your device” promises.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
};

export const viewport: Viewport = {
  themeColor: "#1E3A8A",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const themeScript = `(function(){try{var t=localStorage.getItem("fileora-studio-theme");if(t==="dark"){document.documentElement.dataset.theme="light";}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <StudioProvider>
          <StudioShell>{children}</StudioShell>
        </StudioProvider>
      </body>
    </html>
  );
}
