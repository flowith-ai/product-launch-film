#!/usr/bin/env node
// Full-length render that cannot hang: the film is rendered in segments by tools/render.mjs,
// each segment in its own process group with a watchdog. If no new frame shows for --stall seconds (default 120: a
// Chrome that stops answering a screenshot call leaves render.mjs waiting forever, using no CPU), the whole group
// (node, Chrome, ffmpeg) is stopped and only that segment is rendered again, up to --tries times. Finished segments
// are kept (<out>.parts/), so a rerun picks up where it stopped. Segments are joined without re-encoding (same x264
// settings, each starts on a keyframe) and the mix is muxed last, so the result equals one long render.mjs run.
//
//   node tools/render-safe.mjs --page kit/film.html --out film.mp4 --dur 30.8 --fps 60 [--w 1920 --h 1080]
//        [--audio mix.wav] [--seg 12.5] [--stall 120] [--tries 3] [--crf 14] [--keep]      (FFMPEG / FFPROBE override the binaries)
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync, renameSync, appendFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
  return acc;
}, []));
const HERE = dirname(fileURLToPath(import.meta.url));
const RENDER = process.env.RENDER || resolve(HERE, "render.mjs");
const FF = process.env.FFMPEG || "ffmpeg", FP = process.env.FFPROBE || "ffprobe";
const FPS = +(args.fps ?? 30), DUR = +args.dur, SEG = +(args.seg ?? 12.5), STALL = +(args.stall ?? 120), TRIES = +(args.tries ?? 3);
if (!args.page || !args.out || !DUR) { console.error("need --page --out --dur"); process.exit(2); }
if (!existsSync(RENDER)) { console.error(`render.mjs not found at ${RENDER} (set RENDER=…)`); process.exit(2); }
const out = resolve(args.out), parts = out + ".parts", tmp = join(parts, "tmp");
mkdirSync(tmp, { recursive: true });
const log = (s) => { const line = `${new Date().toTimeString().slice(0, 8)} ${s}`; console.log(line); try { appendFileSync(join(parts, "log.txt"), line + "\n"); } catch {} };

// frame-exact segments: segment k = frames [k·n, (k+1)·n), so every frame is rendered at the same t as in one long run
const total = Math.round(DUR * FPS), per = Math.round(SEG * FPS), segs = [];
for (let f = 0; f < total; f += per) segs.push({ f0: f, n: Math.min(per, total - f) });
const frames = (file) => +spawnSync(FP, ["-v", "error", "-count_packets", "-select_streams", "v:0", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", file], { encoding: "utf8" }).stdout.trim();

let child = null;
const stop = (sig, pid = child && child.pid) => { if (pid) { try { process.kill(-pid, sig); } catch {} } };
process.on("SIGINT", () => { stop("SIGKILL"); process.exit(130); });
process.on("SIGTERM", () => { stop("SIGKILL"); process.exit(143); });

function renderSegment(i, { f0, n }, file) {
  return new Promise((res) => {
    const a = ["--page", args.page, "--out", file, "--w", String(args.w ?? 1920), "--h", String(args.h ?? 1080), "--fps", String(FPS),
      "--start", String(f0 / FPS), "--dur", String(n / FPS)];
    if (args.crf) a.push("--crf", String(args.crf));
    // own process group (detached) so the watchdog can stop node, Chrome and ffmpeg together; Chrome's temp profile
    // goes under parts/tmp so it can be cleared even when the group had to be killed
    child = spawn(process.execPath, [RENDER, ...a], { detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TMPDIR: tmp } });
    let last = Date.now(), lastFrame = 0, stalled = false, err = "";
    child.stdout.on("data", (d) => {
      const m = [...d.toString().matchAll(/frame (\d+)\//g)].pop();
      if (m && +m[1] !== lastFrame) { lastFrame = +m[1]; last = Date.now(); }
    });
    child.stderr.on("data", (d) => { err = (err + d.toString()).slice(-2000); });
    const dog = setInterval(() => {
      if (Date.now() - last > STALL * 1000) {
        stalled = true; clearInterval(dog);
        log(`segment ${i + 1}: no new frame for ${STALL} s (last ${lastFrame}/${n}) — stopping its process group`);
        const pid = child.pid; stop("SIGTERM", pid); setTimeout(() => stop("SIGKILL", pid), 5000);   // this group only, never a retry's
      }
    }, 5000);
    child.on("close", (code) => {
      clearInterval(dog); child = null;
      res({ ok: !stalled && code === 0, stalled, code, err: err.trim().split("\n").slice(-3).join(" | ") });
    });
  });
}

const t0 = Date.now();
log(`${segs.length} segments of ≤ ${per} frames, ${total} frames at ${FPS} fps, watchdog ${STALL} s, ${TRIES} tries each`);
for (const [i, s] of segs.entries()) {
  const file = join(parts, `part-${String(i).padStart(2, "0")}.mp4`);
  if (existsSync(file + ".ok") && frames(file) === s.n) { log(`segment ${i + 1}/${segs.length}: kept from an earlier run`); continue; }
  let done = false;
  for (let k = 1; k <= TRIES && !done; k++) {
    const ts = Date.now(), r = await renderSegment(i, s, file);
    rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
    const got = existsSync(file) ? frames(file) : 0;
    done = r.ok && got === s.n;
    log(`segment ${i + 1}/${segs.length} try ${k}: ${done ? "ok" : r.stalled ? "stalled" : `failed (exit ${r.code}, ${got}/${s.n} frames) ${r.err}`} ${((Date.now() - ts) / 1000).toFixed(0)} s`);
  }
  if (!done) { log(`segment ${i + 1} failed ${TRIES} times — giving up (finished segments are kept; rerun to resume)`); process.exit(1); }
  writeFileSync(file + ".ok", "");
}

// join (stream copy) and mux the mix
const list = join(parts, "list.txt"), video = join(parts, "video.mp4");
writeFileSync(list, segs.map((_, i) => `file 'part-${String(i).padStart(2, "0")}.mp4'`).join("\n") + "\n");
const run = (a) => { const r = spawnSync(FF, ["-y", "-hide_banner", "-loglevel", "error", ...a], { stdio: "inherit" }); if (r.status !== 0) { log(`ffmpeg failed: ${a.join(" ")}`); process.exit(1); } };
run(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", video]);
const tmpOut = out + ".tmp.mp4";
if (args.audio) run(["-i", video, "-i", resolve(args.audio), "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-shortest", "-movflags", "+faststart", tmpOut]);
else run(["-i", video, "-c", "copy", "-movflags", "+faststart", tmpOut]);
const got = frames(tmpOut);
if (got !== total) { log(`joined film has ${got} frames, expected ${total} — not replacing ${out}`); process.exit(1); }
renameSync(tmpOut, out);
if (!args.keep) rmSync(parts, { recursive: true, force: true });
log(`done -> ${out} (${total} frames, ${((Date.now() - t0) / 60000).toFixed(1)} min)`);
