// Headers applied by Cloudflare Workers Static Assets to files in dist/.
// Keep these aligned with the security headers emitted by Flask and the Worker.
export const STATIC_SECURITY_HEADERS = [
  ["X-Content-Type-Options", "nosniff"],
  ["X-Frame-Options", "SAMEORIGIN"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["Permissions-Policy", "camera=(), microphone=(), geolocation=()"],
  ["Strict-Transport-Security", "max-age=31536000; includeSubDomains"],
];

export function renderStaticHeaders() {
  const lines = ["/*"];
  for (const [name, value] of STATIC_SECURITY_HEADERS) {
    lines.push(`  ${name}: ${value}`);
  }
  lines.push(
    "/_next/static/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "/static/studio/*",
    "  Cache-Control: public, max-age=86400",
    "",
  );
  return lines.join("\n");
}
