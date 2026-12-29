import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";
import { StudioProvider } from "@/components/providers/StudioProvider";
import StudioShell from "@/components/ui/StudioShell";
import AutoAds from "@/components/ads/AutoAds";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://www.filetopdf.in";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Fileora - Free Online PDF Tools",
    template: "%s | Fileora",
  },
  description:
    "Free online PDF tools on Fileora. Merge, split, compress, convert, OCR, edit, protect, and summarize PDFs with fast, secure workflows.",
  applicationName: "Fileora",
  alternates: {
    canonical: "/",
    languages: {
      "en-IN": "en-IN",
      en: "en",
      "x-default": "en",
    },
  },
  icons: { icon: "/static/assets/logo-mark.svg", apple: "/static/assets/logo-mark.svg" },
  manifest: "/manifest.json",
  openGraph: {
    title: "Fileora - Free Online PDF Tools",
    description: "Merge, split, compress, convert, OCR, edit, and secure PDFs online with Fileora.",
    url: siteUrl,
    siteName: "FileToPDF.in",
    type: "website",
    locale: "en_IN",
  },
  twitter: {
    card: "summary_large_image",
    title: "Fileora - Free Online PDF Tools",
    description: "Fast, secure PDF tools for merge, compress, convert, OCR, and more.",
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
  themeColor: "#E9E4E6",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const themeScript = `(function(){try{var t=localStorage.getItem("fileora-studio-theme");if(t==="dark"||t==="light"){document.documentElement.dataset.theme=t;}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="google-adsense-account" content="ca-pub-9399625968173273" />
        <link rel="icon" href="/static/assets/logo-mark.svg" type="image/svg+xml" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <StudioProvider>
          <AutoAds />
          <StudioShell>{children}</StudioShell>
        </StudioProvider>
      </body>
    </html>
  );
}
