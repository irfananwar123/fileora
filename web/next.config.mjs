/** @type {import('next').NextConfig} */
const androidBuild = process.env.ANDROID_BUILD === "1";
// Cloudflare serves the static export from the root origin and proxies Flask
// routes (/api, /login, ...) through a Worker. Render keeps its /static/studio_app
// asset prefix because this flag is never set by the existing Render build.
const cloudflareBuild = process.env.CLOUDFLARE_BUILD === "1";

const nextConfig = {
  output: "export",
  trailingSlash: false,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  // Render keeps the Flask /static/studio_app prefix. The Android bundle is
  // served from https://localhost/ by Capacitor, so it must not use a prefix.
  assetPrefix:
    !androidBuild && !cloudflareBuild && process.env.NODE_ENV === "production"
      ? "/static/studio_app"
      : undefined,
};

export default nextConfig;
