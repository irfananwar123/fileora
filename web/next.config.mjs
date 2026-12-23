/** @type {import('next').NextConfig} */
const androidBuild = process.env.ANDROID_BUILD === "1";

const nextConfig = {
  output: "export",
  trailingSlash: false,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  // Render keeps the Flask /static/studio_app prefix. The Android bundle is
  // served from https://localhost/ by Capacitor, so it must not use a prefix.
  assetPrefix: !androidBuild && process.env.NODE_ENV === "production" ? "/static/studio_app" : undefined,
};

export default nextConfig;
