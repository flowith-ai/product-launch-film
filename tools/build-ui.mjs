#!/usr/bin/env node
// Render every app-panel UI sequence an inputs file asks for (the 3D stage maps them onto the glass panels).
//   node tools/build-ui.mjs                       both languages (inputs.en.json, inputs.zh.json)
//   node tools/build-ui.mjs --lang en             one language
//   node tools/build-ui.mjs --inputs my.json [--only S03,S06] [--pad 0.4] [--force]
// Each panel: frames from uiT0 for (shot length + pad) x speed at inputs.ui.fps, at inputs.ui.scale, into kit/<seq>/.
// A sequence that is already complete (its seq.json matches) is skipped unless --force.
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "..");
const a = Object.fromEntries(process.argv.slice(2).reduce((acc, x, i, all) => { if (x.startsWith("--")) acc.push([x.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]); return acc; }, []));
const files = a.inputs ? [a.inputs] : a.lang ? [`inputs.${a.lang}.json`] : ["inputs.en.json", "inputs.zh.json"];
const only = a.only ? String(a.only).split(",") : null, pad = +(a.pad ?? 0.4);
let failed = 0;
for (const file of files) {
  const I = JSON.parse(readFileSync(resolve(ROOT, file), "utf8"));
  const kit = join(ROOT, "kit"), page = resolve(kit, I.ui.page), sc = I.ui.scale || 2, fps = I.ui.fps || 30;
  const done = new Set();
  console.log(`${file}:`);
  for (const S of I.shots) {
    if (only && !only.includes(S.id)) continue;
    for (const P of S.panels || []) {
      const out = resolve(kit, P.seq); if (done.has(out)) continue; done.add(out);
      const scr = I.screens[P.screen], len = (S.out - S.in + pad) * (P.speed ?? 1);
      const t0 = P.uiT0 ?? 0, t1 = P.static ? t0 : t0 + len;
      const want = { fps, t0, t1: Math.max(t0, t1), w: scr.w * sc, h: scr.h * sc };
      if (!a.force && existsSync(join(out, "seq.json"))) {
        try {
          const have = JSON.parse(readFileSync(join(out, "seq.json"), "utf8"));
          if (have.fps === want.fps && have.t0 === want.t0 && have.t1 === want.t1 && have.w === want.w && have.h === want.h) { console.log(" ", S.id, P.id, "up to date"); continue; }
        } catch {}
      }
      const args = [join(HERE, "uiseq.mjs"), "--page", `${page}?screen=${P.screen}&scale=${sc}&bg=ink${I.ui.content ? "&content=" + I.ui.content : ""}`, "--w", String(want.w), "--h", String(want.h),
        "--t0", String(t0), "--t1", String(want.t1), "--fps", String(fps), "--outdir", out, "--q", "93"];
      const r = spawnSync(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
      if (r.status !== 0) failed++;
      console.log(" ", S.id, P.id, P.screen, `${t0}–${t1.toFixed(2)}s`, r.status === 0 ? "ok" : "FAILED\n" + r.stderr);
    }
  }
}
process.exit(failed ? 1 : 0);
