#!/usr/bin/env node
// Mix a music bed and timed sound effects from a cue list, loudness-normalised (two-pass loudnorm, -14 LUFS, TP -1).
//   node tools/mix2.mjs --cues cues.json --out mix.wav [--from 0 --to 12.2]
// cues.json: { "music": { "src": "...", "offset": 0.0, "gain": 0, "fadeIn": 0, "fadeOut": 1.2, "duckAt": [[t0,t1,dB]] },
//              "dur": 30.8, "sfx": [ { "t": 1.6, "src": "...", "gain": -10, "trim": 0 } ] }
// Paths in cues.json are relative to the cues file. --from/--to cut a window (both music and effects shift with it).
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve, dirname, join } from "node:path";
import { tmpdir } from "node:os";
const a = Object.fromEntries(process.argv.slice(2).reduce((acc, x, i, all) => { if (x.startsWith("--")) acc.push([x.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]); return acc; }, []));
const FF = process.env.FFMPEG || "ffmpeg";
const cuesPath = resolve(a.cues), base = dirname(cuesPath), C = JSON.parse(readFileSync(cuesPath, "utf8"));
const from = +(a.from ?? 0), to = +(a.to ?? C.dur), dur = to - from;
const P = (p) => resolve(base, p);
const inputs = [], parts = [];
// music: start at film time -offset (offset > 0 means the music file starts before the film)
const M = C.music;
if (M) {
  const ss = Math.max(0, from + (M.offset || 0));
  inputs.push("-ss", String(ss), "-t", String(dur + 1), "-i", P(M.src));
  let f = `[0:a]aresample=48000,aformat=channel_layouts=stereo,volume=${M.gain || 0}dB`;
  if (M.fadeIn) f += `,afade=t=in:st=0:d=${M.fadeIn}`;
  if (M.fadeOut) f += `,afade=t=out:st=${Math.max(0, dur - M.fadeOut)}:d=${M.fadeOut}`;
  for (const [t0, t1, db] of M.duckAt || []) f += `,volume=enable='between(t,${t0 - from},${t1 - from})':volume=${Math.pow(10, db / 20).toFixed(4)}`;
  parts.push(f + "[m]");
}
let k = inputs.length ? 1 : 0; const labels = M ? ["[m]"] : [];
for (const s of C.sfx || []) {
  if (s.t < from - 2 || s.t > to) continue;
  const delay = Math.round((s.t - from) * 1000);
  inputs.push("-i", P(s.src));
  const trim = s.trim ? `atrim=start=${s.trim},asetpts=PTS-STARTPTS,` : "";
  const len = s.len ? `atrim=0:${s.len},afade=t=out:st=${Math.max(0, s.len - 0.15)}:d=0.15,` : "";
  if (delay >= 0) parts.push(`[${k}:a]${trim}${len}aresample=48000,aformat=channel_layouts=stereo,volume=${s.gain ?? -10}dB,adelay=${delay}|${delay}[s${k}]`);
  else parts.push(`[${k}:a]atrim=start=${-delay / 1000},asetpts=PTS-STARTPTS,${len}aresample=48000,aformat=channel_layouts=stereo,volume=${s.gain ?? -10}dB[s${k}]`);
  labels.push(`[s${k}]`); k++;
}
parts.push(`${labels.join("")}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,atrim=0:${dur}[pre]`);
const tmp = mkdtempSync(join(tmpdir(), "mix2-")), pre = join(tmp, "pre.wav");
const run = (args) => { const r = spawnSync(FF, args, { encoding: "utf8" }); if (r.status !== 0) { console.error(r.stderr.slice(-2000)); process.exit(1); } return r.stderr; };
run(["-hide_banner", "-y", ...inputs, "-filter_complex", parts.join(";"), "-map", "[pre]", "-c:a", "pcm_s24le", pre]);
const meas = run(["-hide_banner", "-i", pre, "-af", "loudnorm=I=-14:TP=-1.2:LRA=11:print_format=json", "-f", "null", "-"]);
const j = JSON.parse(meas.slice(meas.lastIndexOf("{"), meas.lastIndexOf("}") + 1));
run(["-hide_banner", "-y", "-i", pre, "-af", `loudnorm=I=-14:TP=-1.2:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true,aresample=48000`, "-c:a", "pcm_s24le", resolve(a.out)]);
const fin = run(["-hide_banner", "-i", resolve(a.out), "-af", "loudnorm=I=-14:TP=-1.2:print_format=json", "-f", "null", "-"]);
const jf = JSON.parse(fin.slice(fin.lastIndexOf("{"), fin.lastIndexOf("}") + 1));
console.log(`mix ${a.out}: ${dur.toFixed(2)} s, ${jf.input_i} LUFS, TP ${jf.input_tp} dBTP, ${labels.length - (M ? 1 : 0)} effects`);
rmSync(tmp, { recursive: true, force: true });
