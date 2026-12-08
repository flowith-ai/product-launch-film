#!/usr/bin/env node
// Small headless-Chrome helper for the Tonnari example (raw CDP, no npm deps). Same page contract as tools/stills.mjs.
//   node page.mjs --page covers/export.html --export covers      writes every {file, data} returned by window.__export()
//   node page.mjs --page site/index.html --shot out.png --w 1440 --h 900 [--full]   screenshot (full page with --full)
//   node page.mjs --page ui/panel.html?screen=radio&scale=2&bg=none --shot out.png --w 780 --h 1688 --t 2.5 --transparent
// Chrome: --chrome, $CHROME_PATH, or see tools/chrome.mjs.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { findChrome, gpuFlags } from "../../../tools/chrome.mjs";

const args = process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc[a.slice(2)] = all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true;
  return acc;
}, {});
const here = dirname(fileURLToPath(import.meta.url));
const CHROME = findChrome(args.chrome);
if (!CHROME || !args.page) { console.error("need --page (and Chrome)"); process.exit(2); }
const W = +(args.w ?? 1440), H = +(args.h ?? 900);
const [pagePath, query] = args.page.split("?");
const pageUrl = pathToFileURL(resolve(pagePath)).href + (query ? "?" + query : "");

const profile = mkdtempSync(join(tmpdir(), "tonnari-page-"));
const PORT = 9700 + Math.floor(Math.random() * 190);
const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  ...gpuFlags, "--hide-scrollbars", "--force-device-scale-factor=1",
  `--window-size=${W},${H}`, "--allow-file-access-from-files", "--disable-web-security", "--mute-audio",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--no-first-run", "about:blank",
], { stdio: ["ignore", "ignore", "ignore"] });
const cleanup = () => { try { chrome.kill("SIGKILL"); } catch {} try { rmSync(profile, { recursive: true, force: true }); } catch {} };
process.on("exit", cleanup);
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => process.exit(130));
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error(`timeout ${ms}ms: ${what}`)), ms))]);

let ws, seq = 0;
const pending = new Map(), listeners = [], consoleLines = [];
const send = (method, params = {}, sessionId) => {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  return new Promise((res, rej) => pending.set(id, { res, rej, method }));
};
try {
  let ver;
  for (let i = 0; i < 300 && !ver; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) ver = await r.json(); } catch {}
    if (!ver) await new Promise((r) => setTimeout(r, 100));
  }
  if (!ver) throw new Error("Chrome did not start");
  ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(`${p.method}: ${m.error.message}`)) : p.res(m.result); }
    else if (m.method) listeners.forEach((l) => l(m));
  };
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId: S } = await send("Target.attachToTarget", { targetId, flatten: true });
  listeners.push((m) => {
    if (m.method === "Runtime.consoleAPICalled") consoleLines.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
    if (m.method === "Runtime.exceptionThrown") consoleLines.push("EXCEPTION " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
  });
  await send("Runtime.enable", {}, S);
  await send("Page.enable", {}, S);
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false }, S);
  if (args.transparent) await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } }, S);
  const evalP = async (expr, ms, what) => {
    const r = await withTimeout(send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }, S), ms, what);
    if (r.exceptionDetails) throw new Error("page error: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result.value;
  };
  const loaded = new Promise((r) => listeners.push((m) => m.method === "Page.loadEventFired" && r()));
  await send("Page.navigate", { url: pageUrl }, S);
  await withTimeout(loaded, 60000, "load event");
  await evalP(`document.fonts.ready.then(()=>1)`, 90000, "fonts");
  await evalP(`(async()=>{ if (window.__ready) await window.__ready; return 1 })()`, 240000, "__ready");
  if (args.export) {
    const outdir = resolve(args.export);
    const list = await evalP(`Promise.resolve(window.__export())`, 600000, "__export");
    for (const { file, data, text } of list) {
      const p = join(outdir, file); mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, text != null ? text : Buffer.from(data.split(",")[1], "base64"));
    }
    console.log("exported", list.length, "files ->", outdir);
  }
  if (args.shot) {
    if (args.t != null) await evalP(`Promise.resolve(window.__seek && window.__seek(${+args.t})).then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))`, 60000, "seek");
    let clip;
    if (args.full) {
      const h = await evalP(`Math.ceil(document.documentElement.scrollHeight)`, 5000, "height");
      await send("Emulation.setDeviceMetricsOverride", { width: W, height: h, deviceScaleFactor: 1, mobile: false }, S);
      await evalP(`new Promise(r=>setTimeout(r,400))`, 5000, "settle");
      clip = { x: 0, y: 0, width: W, height: h, scale: 1 };
    }
    const fmt = String(args.shot).endsWith(".jpg") ? "jpeg" : "png";
    const { data } = await withTimeout(send("Page.captureScreenshot", { format: fmt, quality: fmt === "jpeg" ? 90 : undefined, fromSurface: true, captureBeyondViewport: !!args.full, clip }, S), 120000, "shot");
    mkdirSync(dirname(resolve(args.shot)), { recursive: true });
    writeFileSync(resolve(args.shot), Buffer.from(data, "base64"));
    console.log("shot ->", args.shot);
  }
  if (consoleLines.length && args.verbose) console.log(consoleLines.join("\n"));
  process.exit(0);
} catch (e) {
  console.error(String(e.message || e));
  console.error("page console (last 15):\n" + consoleLines.slice(-15).join("\n"));
  process.exit(1);
}
