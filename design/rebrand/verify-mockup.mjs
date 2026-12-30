// Interaction and overflow checks for the static homepage mockup.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const port = 9334;
const profile = join(os.tmpdir(), `filetopdf-verify-${Date.now()}`);
const url = pathToFileURL(join(here, "homepage-mockup.html")).href;
const proc = spawn(
  chrome,
  ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"],
  { stdio: "ignore" }
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWs() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
      if (res.ok) return (await res.json()).webSocketDebuggerUrl;
    } catch {
      /* starting */
    }
    await sleep(200);
  }
  throw new Error("Chrome did not start");
}

const ws = new WebSocket(await getWs());
await new Promise((res, rej) => {
  ws.addEventListener("open", res, { once: true });
  ws.addEventListener("error", rej, { once: true });
});
let seq = 0;
const pending = new Map();
const events = new Map();
const errors = [];
ws.addEventListener("message", (evt) => {
  const msg = JSON.parse(evt.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve: res, reject: rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(JSON.stringify(msg.error)));
    else res(msg.result);
  } else if (msg.method) {
    if (msg.method === "Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails.text || "exception");
    const list = events.get(msg.method);
    if (list) {
      events.delete(msg.method);
      list.forEach((fn) => fn(msg.params));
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
const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

await send("Page.enable");
await send("Runtime.enable");

async function load(width, height, mobile) {
  const loaded = once("Page.loadEventFired");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height });
  await send("Page.navigate", { url });
  await loaded;
  await evaluate("document.fonts.ready.then(() => true)");
  await sleep(250);
}

// Mobile checks
await load(390, 844, true);
const mobileMetrics = await evaluate("({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, ph: document.getElementById('tool-search').placeholder})");
check("Mobile has no horizontal overflow", mobileMetrics.sw <= mobileMetrics.cw, JSON.stringify(mobileMetrics));
check("Mobile placeholder is the short version", mobileMetrics.ph === "Search tools — exam photo, Aadhaar", mobileMetrics.ph);

await evaluate("document.getElementById('menuOpen').click()");
let drawerState = await evaluate("({open: document.getElementById('drawer').classList.contains('is-open'), hidden: document.getElementById('drawer').getAttribute('aria-hidden')})");
check("Mobile menu opens", drawerState.open && drawerState.hidden === "false", JSON.stringify(drawerState));
await evaluate("document.getElementById('menuClose').click()");
drawerState = await evaluate("({open: document.getElementById('drawer').classList.contains('is-open'), hidden: document.getElementById('drawer').getAttribute('aria-hidden')})");
check("Mobile menu closes", !drawerState.open && drawerState.hidden === "true", JSON.stringify(drawerState));

await evaluate("document.querySelector('.quick-links .chip[data-q=\"passport\"]').click()");
let state = await evaluate("({q: document.getElementById('tool-search').value, visible: [...document.querySelectorAll('.tool-card')].filter(c => !c.hidden).map(c => c.querySelector('h3').textContent.trim()), count: document.getElementById('resultCount').textContent})");
check("Quick chip filters to Passport Photo Maker", state.q === "passport" && state.visible.length === 1 && state.visible[0] === "Passport Photo Maker" && state.count === "1 tool", JSON.stringify(state));

await evaluate("(() => { const i = document.getElementById('tool-search'); i.value = 'zzzz'; i.dispatchEvent(new Event('input', {bubbles:true})); })()");
state = await evaluate("({visible: [...document.querySelectorAll('.tool-card')].filter(c => !c.hidden).length, emptyHidden: document.getElementById('emptyState').hidden, query: document.getElementById('emptyQuery').textContent, count: document.getElementById('resultCount').textContent})");
check("No-results state appears", state.visible === 0 && state.emptyHidden === false && state.query.includes("zzzz") && state.count === "0 tools", JSON.stringify(state));

await evaluate("document.getElementById('resetSearch').click()");
state = await evaluate("({q: document.getElementById('tool-search').value, visible: [...document.querySelectorAll('.tool-card')].filter(c => !c.hidden).length, emptyHidden: document.getElementById('emptyState').hidden, count: document.getElementById('resultCount').textContent})");
check("Clear search restores all tools", state.q === "" && state.visible === 16 && state.emptyHidden === true && state.count === "16 tools", JSON.stringify(state));

await evaluate("document.querySelector('.tab[data-cat=\"id\"]').click()");
state = await evaluate("({visible: [...document.querySelectorAll('.tool-card')].filter(c => !c.hidden).map(c => c.querySelector('h3').textContent.trim()), count: document.getElementById('resultCount').textContent})");
check("Images & ID tab shows 3 tools", state.visible.length === 3 && state.count === "3 tools" && state.visible.includes("Aadhaar Masking"), JSON.stringify(state));

await evaluate("(() => { const i = document.getElementById('tool-search'); i.value = 'aadhaar'; i.dispatchEvent(new Event('input', {bubbles:true})); })()");
state = await evaluate("({visible: [...document.querySelectorAll('.tool-card')].filter(c => !c.hidden).map(c => c.querySelector('h3').textContent.trim()), clearHidden: document.getElementById('clearSearch').hidden})");
check("Search and category combine", state.visible.length === 1 && state.visible[0] === "Aadhaar Masking" && state.clearHidden === false, JSON.stringify(state));

// Desktop check
await load(1440, 900, false);
const desktop = await evaluate("({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, cols: getComputedStyle(document.getElementById('toolGrid')).gridTemplateColumns.split(' ').length, ph: document.getElementById('tool-search').placeholder})");
check("Desktop has no horizontal overflow", desktop.sw <= desktop.cw, JSON.stringify(desktop));
check("Desktop grid uses 4 columns", desktop.cols === 4, String(desktop.cols));
check("Desktop uses full search placeholder", desktop.ph.includes("merge PDF"), desktop.ph);

// Tablet check
await load(768, 1024, false);
const tablet = await evaluate("({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, cols: getComputedStyle(document.getElementById('toolGrid')).gridTemplateColumns.split(' ').length, menu: getComputedStyle(document.getElementById('menuOpen')).display, nav: getComputedStyle(document.querySelector('.nav-desktop')).display})");
check("Tablet switches to mobile nav", tablet.sw <= tablet.cw && tablet.menu !== "none" && tablet.nav === "none", JSON.stringify(tablet));
check("Tablet grid uses 3 columns", tablet.cols === 3, String(tablet.cols));

// 360px check
await load(360, 800, true);
const small = await evaluate("({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, h1: document.querySelector('.hero h1').getBoundingClientRect().width})");
check("360px viewport has no horizontal overflow", small.sw <= small.cw, JSON.stringify(small));

check("No uncaught JavaScript errors", errors.length === 0, errors.join("; "));

ws.close();
proc.kill();
await sleep(300);
try {
  rmSync(profile, { recursive: true, force: true });
} catch {
  /* ignore */
}
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
