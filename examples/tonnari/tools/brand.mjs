#!/usr/bin/env node
// Tonnari brand (fictional example product): writes the mark, wordmark, lockups and app icon as plain SVG paths
// (no fonts needed). Run: node tools/brand.mjs  (from examples/tonnari/)
//
// The mark: a record seen from above, reduced to one thick groove (a ring) with a gap where the stylus sits;
// the stylus point is the dot in the gap, the spindle is the small dot in the centre. "Now playing", as geometry.
// The wordmark: lowercase geometric letters drawn from the same stroke; the "o" is the mark's ring.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "brand");
mkdirSync(OUT, { recursive: true });
const C = { ultra: "#3CE6B4", tint: "#8FF0D2", ink: "#07080B", paper: "#F2F1EE" };
const f = (n) => +n.toFixed(2);
const rad = (d) => (d * Math.PI) / 180;
const pt = (cx, cy, r, a) => [f(cx + r * Math.cos(rad(a))), f(cy + r * Math.sin(rad(a)))];

// ring with a gap centred on angle `at` (screen degrees, 0 = 3 o'clock, -90 = 12 o'clock)
function ringWithGap(cx, cy, r, at, gap) {
  const [x1, y1] = pt(cx, cy, r, at + gap / 2), [x2, y2] = pt(cx, cy, r, at - gap / 2 + 360);
  return `M${x1} ${y1}A${r} ${r} 0 1 1 ${x2} ${y2}`;
}

// ---- mark (viewBox 64)
const MARK = { cx: 32, cy: 32, r: 21.5, w: 8.6, at: -45, gap: 58, dot: 6.4, spindle: 3.3 };
function markSVG(ring, dot, spindle = ring, bg = null, size = 64) {
  const m = MARK;
  const [dx, dy] = pt(m.cx, m.cy, m.r, m.at);
  const body =
    `<path d="${ringWithGap(m.cx, m.cy, m.r, m.at, m.gap)}" fill="none" stroke="${ring}" stroke-width="${m.w}"/>` +
    `<circle cx="${dx}" cy="${dy}" r="${m.dot}" fill="${dot}"/>` +
    `<circle cx="${m.cx}" cy="${m.cy}" r="${m.spindle}" fill="${spindle}"/>`;
  return { body, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}">${bg || ""}${body}</svg>\n` };
}

// ---- wordmark: baseline 56, x-height top 20, stroke 7
const W = 7, hw = W / 2, BASE = 56, XT = 20;
function glyphs() {
  const P = []; // stroke paths
  const D = []; // filled dots
  let x = 0;
  const gapAfter = (g) => (x += g);
  // t
  { const sx = x + 7.5; P.push(`M${f(sx)} 9V${f(BASE - hw - 9.5)}a9.5 9.5 0 0 0 9.5 9.5H${f(sx + 13.5)}`, `M${f(x)} ${XT + hw}H${f(x + 19)}`); x += 21; }
  gapAfter(5);
  // o = the mark's ring (gap + stylus dot)
  let o;
  { const r = 18.6 - hw, cx = x + 18.6, cy = (BASE + XT) / 2; o = { cx, cy, r };
    P.push(ringWithGap(cx, cy, r, -45, 56)); const [dx, dy] = pt(cx, cy, r, -45); D.push([dx, dy, 4.9]); x += 37.2; }
  gapAfter(7);
  // n ×2
  for (let k = 0; k < 2; k++) {
    const a = x + hw, b = x + 31 - hw, rr = (b - a) / 2, yc = XT + hw + rr;
    P.push(`M${f(a)} ${XT}V${BASE}`, `M${f(a)} ${f(yc)}A${f(rr)} ${f(rr)} 0 0 1 ${f(b)} ${f(yc)}V${BASE}`);
    x += 31; gapAfter(k === 0 ? 7.5 : 6.5);
  }
  // a (single storey)
  { const r = 18 - hw, cx = x + 18, cy = (BASE + XT) / 2;
    P.push(`M${f(cx + r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 1 ${f(cx - r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 1 ${f(cx + r)} ${f(cy)}Z`, `M${f(cx + r)} ${XT}V${BASE}`);
    x += 18 + r + hw; }
  gapAfter(7.5);
  // r
  { const a = x + hw, rr = 12, yc = XT + hw + rr;
    P.push(`M${f(a)} ${XT}V${BASE}`, `M${f(a)} ${f(yc)}A${rr} ${rr} 0 0 1 ${f(a + rr)} ${f(XT + hw)}H${f(a + rr + 4)}`);
    x += hw + rr + 4; }
  gapAfter(6);
  // i
  { const a = x + hw; P.push(`M${f(a)} ${XT}V${BASE}`); D.push([a, 9, 4.3]); x += W; }
  return { P, D, width: x, o };
}
function wordmarkSVG(color, dotColor = color) {
  const g = glyphs(), pad = 2, vw = f(g.width + pad * 2);
  const body = `<g transform="translate(${pad} 0)"><path d="${g.P.join("")}" fill="none" stroke="${color}" stroke-width="${W}"/>` +
    g.D.map(([x, y, r], i) => `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="${i === 0 ? dotColor : color}"/>`).join("") + `</g>`;
  return { body, vw, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} 64" width="${f(vw * 2)}" height="128">${body}</svg>\n` };
}
function lockupSVG(markRing, markDot, word, wordDot) {
  const m = markSVG(markRing, markDot), w = wordmarkSVG(word, wordDot);
  const vw = f(64 + 18 + w.vw);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} 64" width="${f(vw * 2)}" height="128"><g>${m.body}</g><g transform="translate(${64 + 18} 0)">${w.body}</g></svg>\n`;
}

const files = {
  "mark.svg": markSVG(C.ultra, C.ultra).svg,                       // brand colour, on dark or light
  "mark-on-dark.svg": markSVG(C.paper, C.tint, C.paper).svg,
  "mark-on-light.svg": markSVG(C.ink, C.ultra, C.ink).svg,
  "wordmark.svg": wordmarkSVG(C.paper, C.tint).svg,                // default: on dark (the product is dark-first)
  "wordmark-on-dark.svg": wordmarkSVG(C.paper, C.tint).svg,
  "wordmark-on-light.svg": wordmarkSVG(C.ink, C.ultra).svg,
  "lockup-on-dark.svg": lockupSVG(C.paper, C.tint, C.paper, C.tint),
  "lockup-on-light.svg": lockupSVG(C.ink, C.ultra, C.ink, C.ultra),
  "app-icon.svg": (() => {
    const bg = `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#52EBC0"/><stop offset="1" stop-color="#17A57C"/></linearGradient></defs>` +
      `<rect width="64" height="64" rx="14.3" fill="url(#g)"/><rect x=".25" y=".25" width="63.5" height="63.5" rx="14.1" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width=".5"/>`;
    const m = markSVG(C.paper, C.paper);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="256" height="256">${bg}<g transform="translate(32 32) scale(.62) translate(-32 -32)">${m.body}</g></svg>\n`;
  })(),
};
for (const [n, s] of Object.entries(files)) writeFileSync(join(OUT, n), s);
console.log("wrote", Object.keys(files).join(", "));
