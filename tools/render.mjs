#!/usr/bin/env node
// Deterministic HTML -> video renderer (headless Chrome over raw CDP, no npm deps).
//
// Page contract (in the page's own JS):
//   window.__ready  : Promise that resolves once fonts/assets are loaded (optional)
//   window.__seek(t): set the whole scene to time t (seconds) and draw it; may return a Promise.
//                     Must be a pure function of t (no Date.now / rAF timing), so any frame renders alone.
//
// Usage:
//   node render.mjs --page <file|url> --out out.mp4 --dur 70 [--fps 30] [--w 1920] [--h 1080]
//                   [--start 0] [--alpha] [--crf 14] [--audio mix.wav] [--still 12.5 --out frame.png]
// --alpha writes ProRes 4444 .mov with transparency (page background must be transparent).
// Long renders: tools/render-safe.mjs runs this in segments with a watchdog; tools/film.mjs does the whole film.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { findChrome, gpuFlags } from "./chrome.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FFMPEG = process.env.FFMPEG || "ffmpeg";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
    return acc;
  }, [])
);
const W = +(args.w ?? 1920), H = +(args.h ?? 1080), FPS = +(args.fps ?? 30);
const START = +(args.start ?? 0);
const DUR = args.still !== undefined ? 0 : +args.dur;
const ALPHA = !!args.alpha;
if (!args.page || !args.out || (args.still === undefined && !DUR)) {
  console.error("need --page --out and --dur (or --still <t>)");
  process.exit(2);
}
const CHROME = findChrome(args.chrome);
const pageUrl = /^(https?|file):/.test(args.page) ? args.page : pathToFileURL(resolve(args.page.split("?")[0])).href + (args.page.includes("?") ? "?" + args.page.split("?")[1] : "");

const profile = mkdtempSync(join(tmpdir(), "plf-render-"));
const PORT = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  ...gpuFlags, "--enable-gpu-rasterization",
  "--hide-scrollbars", "--force-device-scale-factor=1", `--window-size=${W},${H}`,
  "--allow-file-access-from-files", "--disable-web-security", "--autoplay-policy=no-user-gesture-required",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--mute-audio",
  "--no-first-run", "--no-default-browser-check", "about:blank",
], { stdio: ["ignore", "ignore", "pipe"] });
chrome.stderr.on("data", () => {});

const cleanup = () => { try { chrome.kill("SIGKILL"); } catch {} try { rmSync(profile, { recursive: true, force: true }); } catch {} };
process.on("exit", cleanup);
process.on("SIGINT", () => process.exit(130));

async function waitPort() {
  for (let i = 0; i < 600; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) return PORT; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Chrome did not start");
}

let ws, seq = 0;
const pending = new Map();
const listeners = [];
function send(method, params = {}, sessionId) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  return new Promise((res, rej) => pending.set(id, { res, rej, method }));
}

const port = await waitPort();
const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.rej(new Error(`${p.method}: ${m.error.message}`)) : p.res(m.result);
  } else if (m.method) listeners.forEach((l) => l(m));
};

const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId: S } = await send("Target.attachToTarget", { targetId, flatten: true });
const consoleLines = [];
listeners.push((m) => {
  if (m.method === "Runtime.consoleAPICalled") consoleLines.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  if (m.method === "Runtime.exceptionThrown") consoleLines.push("EXCEPTION " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
});
await send("Runtime.enable", {}, S);
await send("Page.enable", {}, S);
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false }, S);
if (ALPHA) await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } }, S);
const loaded = new Promise((r) => listeners.push((m) => m.method === "Page.loadEventFired" && r()));
await send("Page.navigate", { url: pageUrl }, S);
await loaded;

async function evalP(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }, S);
  if (r.exceptionDetails) throw new Error("page error: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text) + "\n" + consoleLines.slice(-10).join("\n"));
  return r.result.value;
}
await evalP(`(async()=>{ await document.fonts.ready; if (window.__ready) await window.__ready; return typeof window.__seek })()`).then((t) => {
  if (t !== "function") throw new Error("page has no window.__seek(t)\n" + consoleLines.slice(-10).join("\n"));
});

async function grab(t) {
  await evalP(`Promise.resolve(window.__seek(${t})).then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))`);
  const { data } = await send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, captureBeyondViewport: false, fromSurface: true }, S);
  return Buffer.from(data, "base64");
}

if (args.still !== undefined) {
  writeFileSync(args.out, await grab(+args.still));
  console.log(`still ${args.still}s -> ${args.out}`);
  if (consoleLines.length) console.log("console:\n" + consoleLines.slice(-20).join("\n"));
  process.exit(0);
}

const total = Math.round(DUR * FPS);
const out = resolve(args.out);
const enc = ALPHA
  ? ["-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le", "-vendor", "apl0"]
  : ["-c:v", "libx264", "-preset", "slow", "-crf", String(args.crf ?? 14), "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-tune", "film"];
const audio = args.audio ? ["-i", resolve(args.audio), "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "256k", "-shortest"] : [];
const ff = spawn(FFMPEG, ["-y", "-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-c:v", "png", "-framerate", String(FPS), "-i", "-", ...audio, ...enc, "-r", String(FPS), out], { stdio: ["pipe", "inherit", "inherit"] });
const ffDone = new Promise((r, j) => ff.on("close", (c) => (c === 0 ? r() : j(new Error("ffmpeg exit " + c)))));

const t0 = Date.now();
for (let i = 0; i < total; i++) {
  const png = await grab(START + i / FPS);
  if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
  if (i % FPS === 0 || i === total - 1) {
    const el = (Date.now() - t0) / 1000;
    process.stdout.write(`\rframe ${i + 1}/${total}  ${(el / (i + 1) * 1000).toFixed(0)} ms/f  eta ${((total - i - 1) * el / (i + 1) / 60).toFixed(1)} min   `);
  }
}
ff.stdin.end();
await ffDone;
console.log(`\ndone -> ${out} (${((Date.now() - t0) / 60000).toFixed(1)} min)`);
if (consoleLines.length) console.log("console (last 20):\n" + consoleLines.slice(-20).join("\n"));
process.exit(0);
