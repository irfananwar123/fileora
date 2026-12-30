// Screenshot the mockup with Chrome DevTools Protocol so mobile widths are
// emulated accurately (headless --window-size clamps narrow windows).
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const port = 9333;
const profile = join(os.tmpdir(), `filetopdf-shoot-${Date.now()}`);
const outDir = join(here, "screenshots");
mkdirSync(outDir, { recursive: true });

const url = pathToFileURL(join(here, "homepage-mockup.html")).href;
const proc = spawn(
  chrome,
  [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ],
  { stdio: "ignore" }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWs() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
      if (res.ok) {
        const target = await res.json();
        return target.webSocketDebuggerUrl;
      }
    } catch {
      /* not ready yet */
    }
    await sleep(200);
  }
  throw new Error("Chrome did not start");
}

const wsUrl = await getWs();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => {
  ws.addEventListener("open", res, { once: true });
  ws.addEventListener("error", rej, { once: true });
});

let seq = 0;
const pending = new Map();
const events = new Map();
ws.addEventListener("message", (evt) => {
  const msg = JSON.parse(evt.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve: res, reject: rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(JSON.stringify(msg.error)));
    else res(msg.result);
  } else if (msg.method) {
    const waiters = events.get(msg.method);
    if (waiters) {
      events.delete(msg.method);
      waiters.forEach((fn) => fn(msg.params));
    }
  }
});
function send(method, params = {}) {
  seq += 1;
  return new Promise((res, rej) => {
    pending.set(seq, { resolve: res, reject: rej });
    ws.send(JSON.stringify({ id: seq, method, params }));
  });
}
function once(method) {
  return new Promise((res) => {
    const list = events.get(method) || [];
    list.push(res);
    events.set(method, list);
  });
}
async function evaluate(expression) {
  const out = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (out.exceptionDetails) throw new Error(out.exceptionDetails.text || "evaluate failed");
  return out.result.value;
}

await send("Page.enable");
await send("Runtime.enable");

async function capture(name, { width, height, dsf = 1, mobile = false, fullPage = false }) {
  const loaded = once("Page.loadEventFired");
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: dsf,
    mobile,
    screenWidth: width,
    screenHeight: height,
  });
  await send("Page.navigate", { url });
  await loaded;
  await evaluate("document.fonts.ready.then(() => true)");
  await sleep(350);
  const metrics = await evaluate(
    "(() => ({ scrollHeight: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight), scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }))()"
  );
  console.log(name, JSON.stringify(metrics));
  const params = { format: "png", fromSurface: true, captureBeyondViewport: fullPage };
  if (fullPage) {
    params.clip = { x: 0, y: 0, width, height: metrics.scrollHeight, scale: 1 };
  }
  const shot = await send("Page.captureScreenshot", params);
  const file = join(outDir, name);
  writeFileSync(file, Buffer.from(shot.data, "base64"));
  console.log("wrote", file);
}

await capture("home-desktop.png", { width: 1440, height: 950, dsf: 1, fullPage: true });
await capture("home-desktop-top.png", { width: 1440, height: 950, dsf: 1 });
await capture("home-tablet.png", { width: 768, height: 1024, dsf: 1, fullPage: true });
await capture("home-mobile.png", { width: 390, height: 844, dsf: 2, mobile: true });
await capture("home-mobile-full.png", { width: 390, height: 844, dsf: 2, mobile: true, fullPage: true });
await capture("home-mobile-360.png", { width: 360, height: 800, dsf: 1, mobile: true });

ws.close();
proc.kill();
await sleep(300);
try {
  rmSync(profile, { recursive: true, force: true });
} catch {
  /* ignore profile cleanup */
}
