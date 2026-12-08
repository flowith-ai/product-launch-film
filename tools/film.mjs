#!/usr/bin/env node
// One command for a finished film: mix → (cut the mix) → render the page frame by frame → mux.
//   node tools/film.mjs --lang en                      out/film-en.mp4        (30.8 s, 1080p60, with sound)
//   node tools/film.mjs --lang zh --cut teaser         out/film-zh-teaser.mp4 (14.8 s)
//   node tools/film.mjs --lang en --cut bumper         out/film-en-bumper.mp4 (6 s)
//   options: --inputs my.json (instead of --lang)  --scale 0.5 (draft at 960×540)  --fps 30  --crf 16  --out file.mp4  --silent
// Needs the plates (npm run plates) and the UI sequences (built here if missing). Sound: the cue list in
// inputs.audio (default examples/tonnari/audio/cues.json), mixed to −14 LUFS by tools/mix2.mjs.
import { readFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve, dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "..");
const a = Object.fromEntries(process.argv.slice(2).reduce((acc, x, i, all) => { if (x.startsWith("--")) acc.push([x.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]); return acc; }, []));
const FF = process.env.FFMPEG || "ffmpeg";
const lang = a.lang || "en";
const inputsFile = a.inputs || `inputs.${lang}.json`;
const I = JSON.parse(readFileSync(resolve(ROOT, inputsFile), "utf8"));
const tag = a.inputs ? basename(a.inputs, ".json").replace(/^inputs\.?/, "") || "custom" : lang;
const cut = a.cut && a.cut !== true ? String(a.cut) : null;
const scale = +(a.scale ?? 1), fps = +(a.fps ?? 60);
const outDir = join(ROOT, "out"); mkdirSync(outDir, { recursive: true });
const out = resolve(a.out || join(outDir, `film-${tag}${cut ? "-" + cut : ""}${scale !== 1 ? "-draft" : ""}.mp4`));
const run = (cmd, args, what) => {
  const r = spawnSync(cmd, args, { stdio: "inherit", cwd: ROOT });
  if (r.status !== 0) { console.error(`\n${what} failed (exit ${r.status})`); process.exit(1); }
};

// 1. inputs: plates and UI sequences
const missing = I.shots.filter((S) => !existsSync(resolve(ROOT, "kit", S.plate, "0001.jpg")));
if (missing.length) {
  console.error(`Plates missing for ${missing.map((S) => S.id).join(", ")} (kit/${missing[0].plate}/). Run \`npm run plates\` first.`);
  process.exit(1);
}
const noUI = I.shots.flatMap((S) => S.panels || []).filter((P) => P.seq && !existsSync(resolve(ROOT, "kit", P.seq, "seq.json")));
if (noUI.length) {
  console.log(`UI sequences missing (${noUI.length}); building them for ${inputsFile} …`);
  run(process.execPath, [join(HERE, "build-ui.mjs"), "--inputs", inputsFile], "build-ui");
}

// 2. duration of this version
const segs = cut ? (I.cuts || {})[cut] : null;
if (cut && !segs) { console.error(`No cut "${cut}" in ${inputsFile} (have: ${Object.keys(I.cuts || {}).join(", ")})`); process.exit(1); }
const dur = segs ? segs.reduce((s, [x, y]) => s + (y - x), 0) : I.timing.end;

// 3. sound: the full mix once, then the cut's segments back to back (5 ms fades at the joins), re-normalised
let audio = null;
if (!a.silent) {
  const cues = resolve(ROOT, I.audio || "examples/tonnari/audio/cues.json");
  const mix = join(outDir, "mix.wav");
  run(process.execPath, [join(HERE, "mix2.mjs"), "--cues", cues, "--out", mix], "mix");
  audio = mix;
  if (segs) {
    const cutMix = join(outDir, `mix-${cut}.wav`), pre = join(outDir, `.mix-${cut}.pre.wav`);
    const parts = segs.map(([x, y], k) => `[0:a]atrim=${x}:${y},asetpts=PTS-STARTPTS,afade=t=in:d=0.005,afade=t=out:st=${(y - x - 0.005).toFixed(3)}:d=0.005[s${k}]`);
    const fc = parts.join(";") + ";" + segs.map((_, k) => `[s${k}]`).join("") + `concat=n=${segs.length}:v=0:a=1[o]`;
    run(FF, ["-hide_banner", "-loglevel", "error", "-y", "-i", mix, "-filter_complex", fc, "-map", "[o]", "-c:a", "pcm_s24le", pre], "cut mix");
    const m = spawnSync(FF, ["-hide_banner", "-i", pre, "-af", "loudnorm=I=-14:TP=-1.2:LRA=11:print_format=json", "-f", "null", "-"], { encoding: "utf8" }).stderr;
    const j = JSON.parse(m.slice(m.lastIndexOf("{"), m.lastIndexOf("}") + 1));
    run(FF, ["-hide_banner", "-loglevel", "error", "-y", "-i", pre, "-af", `loudnorm=I=-14:TP=-1.2:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true,aresample=48000`, "-c:a", "pcm_s24le", cutMix], "cut loudness");
    rmSync(pre, { force: true });
    audio = cutMix;
  }
}

// 4. picture (segments with a watchdog), muxed with the sound
const q = `inputs=../${inputsFile}${cut ? "&cut=" + cut : ""}${scale !== 1 ? "&scale=" + scale : ""}`;
const args = [join(HERE, "render-safe.mjs"), "--page", `${join(ROOT, "kit", "film.html")}?${q}`, "--out", out,
  "--dur", dur.toFixed(3), "--fps", String(fps), "--w", String(Math.round(1920 * scale)), "--h", String(Math.round(1080 * scale)), "--crf", String(a.crf ?? 16)];
if (audio) args.push("--audio", audio);
console.log(`render ${basename(out)}: ${dur.toFixed(2)} s at ${fps} fps, ${Math.round(1920 * scale)}×${Math.round(1080 * scale)}`);
run(process.execPath, args, "render");
console.log(`→ ${out}`);
