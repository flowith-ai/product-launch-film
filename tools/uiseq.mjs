#!/usr/bin/env node
// Dump a frame sequence of one page (same contract: window.__ready, window.__seek(t)) as numbered JPEGs, one page load.
// Used for the app screens that the 3D stage maps onto glass panels:
//   node uiseq.mjs --page "examples/tonnari/ui/panel.html?screen=radio&scale=2&bg=ink" --w 780 --h 1688 --t0 0 --t1 4 --fps 30 --outdir kit/media/ui-en/radio [--q 92]
//   node stills.mjs --page kit/film.html?inputs=../inputs.json --times 0.2,3,12.4 --outdir out/stills [--events ev.json] [--w 1920 --h 1080] [--chrome PATH] [--eval 'js expr logged after each seek']
// Every step has a timeout and prints the page console on failure, so a stuck asset shows up instead of a silent hang.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { findChrome, gpuFlags } from "./chrome.mjs";

const args = process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc[a.slice(2)] = all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true;
  return acc;
}, {});
const here = dirname(fileURLToPath(import.meta.url));
const CHROME = findChrome(args.chrome);
if (!CHROME || !args.page || !args.outdir) {
  console.error("need --page --outdir [--t0 --t1 --fps --w --h --q]");
  process.exit(2);
}
const W = +(args.w ?? 780), H = +(args.h ?? 1688), FPS = +(args.fps ?? 30), T0 = +(args.t0 ?? 0), T1 = +(args.t1 ?? 4), Q = +(args.q ?? 92);
const times = []; for (let i = 0; T0 + i / FPS <= T1 + 1e-6; i++) times.push(T0 + i / FPS);
const outdir = resolve(args.outdir); mkdirSync(outdir, { recursive: true });
const [pagePath, query] = args.page.split("?");
const pageUrl = pathToFileURL(resolve(pagePath)).href + (query ? "?" + query : "");

const profile = mkdtempSync(join(tmpdir(), "plf-ui-"));
const PORT = 9800 + Math.floor(Math.random() * 90);
const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  ...gpuFlags, "--hide-scrollbars", "--force-device-scale-factor=1",
  `--window-size=${W},${H}`, "--allow-file-access-from-files", "--disable-web-security", "--mute-audio",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--no-first-run", "about:blank",
], { stdio: ["ignore", "ignore", "ignore"], detached: false });
const cleanup = () => { try { chrome.kill("SIGKILL"); } catch {} try { rmSync(profile, { recursive: true, force: true }); } catch {} };
process.on("exit", cleanup);
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => process.exit(130));

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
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
  const evalP = async (expr, ms, what) => {
    const r = await withTimeout(send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }, S), ms, what);
    if (r.exceptionDetails) throw new Error("page error: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result.value;
  };
  const loaded = new Promise((r) => listeners.push((m) => m.method === "Page.loadEventFired" && r()));
  await send("Page.navigate", { url: pageUrl }, S);
  await withTimeout(loaded, 60000, "load event");
  log("loaded");
  await evalP(`document.fonts.ready.then(()=>1)`, 90000, "fonts");
  log("fonts");
  await evalP(`(async()=>{ if (window.__ready) await window.__ready; return typeof window.__seek })()`, 240000, "__ready");
  log("ready");
  if (args.events) {
    const ev = await evalP(`JSON.stringify({ duration: window.__duration, events: window.__events })`, 10000, "events");
    writeFileSync(resolve(args.events), ev);
    log("events ->", args.events);
  }
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    await evalP(`Promise.resolve(window.__seek(${t})).then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))`, 60000, `seek ${t}`);
    const { data } = await withTimeout(send("Page.captureScreenshot", { format: "jpeg", quality: Q, captureBeyondViewport: false, fromSurface: true }, S), 60000, `shot ${t}`);
    writeFileSync(join(outdir, `${String(i + 1).padStart(4, "0")}.jpg`), Buffer.from(data, "base64"));
  }
  writeFileSync(join(outdir, "seq.json"), JSON.stringify({ fps: FPS, t0: T0, t1: T1, count: times.length, w: W, h: H }));
  log("frames", times.length, "->", outdir);
  process.exit(0);
} catch (e) {
  console.error(String(e.message || e));
  console.error("page console (last 15):\n" + consoleLines.slice(-15).join("\n"));
  process.exit(1);
}
