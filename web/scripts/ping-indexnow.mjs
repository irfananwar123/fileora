/**
 * ping-indexnow.mjs
 * Instant search indexing via IndexNow API.
 *
 * Usage:
 *   node scripts/ping-indexnow.mjs <url1> [url2] [...]
 *   node scripts/ping-indexnow.mjs https://www.filetopdf.in/compress-pdf-under-200kb
 *
 * Generates an IndexNow API key file at public/<key>.txt on first run
 * and submits URLs to https://api.indexnow.org/indexnow
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const HOST = "www.filetopdf.in";
const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const KEY_FILE = path.join(PUBLIC_DIR, "indexnow-key.txt");
const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";

// Generate or load the IndexNow key
let key;
if (fs.existsSync(KEY_FILE)) {
  key = fs.readFileSync(KEY_FILE, "utf8").trim();
} else {
  key = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(KEY_FILE, key, { mode: 0o644 });
  console.log(`Generated new IndexNow key: ${key}`);
  console.log(`Host key file at: https://${HOST}/indexnow-key.txt`);
}

const urls = process.argv.slice(2);
if (!urls.length) {
  console.error("Usage: node scripts/ping-indexnow.mjs <url> [url] ...");
  process.exit(1);
}

// Normalize URLs to absolute https://www.filetopdf.in URLs
const normalized = urls.map((u) => {
  try {
    const url = new URL(u);
    if (!url.hostname.includes("filetopdf.in")) {
      throw new Error(`URL not on filetopdf.in: ${u}`);
    }
    return url.toString();
  } catch {
    // Treat as path
    return `https://${HOST}${u.startsWith("/") ? u : "/" + u}`;
  }
});

async function ping() {
  const body = {
    host: HOST,
    key,
    urlList: normalized,
  };

  try {
    const res = await fetch(INDEXNOW_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });

    const text = await res.text();
    if (res.ok) {
      console.log(`IndexNow: submitted ${normalized.length} URL(s) — HTTP ${res.status}`);
      for (const u of normalized) console.log(`  ${u}`);
    } else {
      console.error(`IndexNow: HTTP ${res.status} — ${text}`);
      process.exit(1);
    }
  } catch (err) {
    console.error("IndexNow: request failed:", err.message);
    process.exit(1);
  }
}

ping();
