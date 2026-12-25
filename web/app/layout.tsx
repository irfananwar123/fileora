import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";
import { StudioProvider } from "@/components/providers/StudioProvider";
import StudioShell from "@/components/ui/StudioShell";
import AutoAds from "@/components/ads/AutoAds";

export const metadata: Metadata = {
  title: {
    default: "Fileora Studio — friendly PDF tools",
    template: "%s · Fileora Studio",
  },
  description:
    "32 fast, friendly PDF tools with a mascot crew. Merge, split, compress, convert, OCR, summarize and sign documents on your device by default.",
  applicationName: "Fileora Studio",
  icons: { icon: "/static/assets/logo-mark.svg" },
  openGraph: {
    title: "Fileora Studio",
    description: "Playful, private, fast PDF tools with a mascot crew.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#ECE4D4",
  width: "device-width",
  initialScale: 1,
};

const themeScript = `(function(){try{var t=localStorage.getItem("fileora-studio-theme");if(t==="dark"||t==="light"){document.documentElement.dataset.theme=t;}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="google-adsense-account" content="ca-pub-9399625968173273" />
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
