/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  trailingSlash: false,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  // Production assets are served by Flask from fileora/static/studio_app.
  assetPrefix: process.env.NODE_ENV === "production" ? "/static/studio_app" : undefined,
};

export default nextConfig;
