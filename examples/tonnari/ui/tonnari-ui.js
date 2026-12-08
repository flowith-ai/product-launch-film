// Tonnari · product UI (fictional example product: a music streaming app + web player). Rebuilt in code so the film
// can show crisp, live, seekable screens. Light theme (warm-white glass, ink type, one mint accent): colours live in ui.css;
// the few literals left here are ink rgba(16,17,20,…), white, mint fill (60,230,180) and dark mint text/lines (8,121,91).
//
// API
//   window.ProductUI = { ready: Promise, make(id, opts?) -> { el, w, h, set(t) }, ids, content, covers }
//   make() builds one live instance; set(t) puts it at its own local time t (seconds). set is a pure function of t:
//   call it in any order, no rAF, no Date. opts: { radius: px | null (null = no rounding), cover: (id) => url }.
//   One <script src=".../ui/tonnari-ui.js"> is enough: it loads ui.css, ../fonts/fonts.css, content.json and
//   ../covers/covers.json relative to its own URL (XHR; Chrome needs --allow-file-access-from-files on file://).
//
// Screens and their local timelines (seconds). Each one is complete and still alive at t ≈ 6.
//   radio    390×844  此刻电台
//            0.00 headline, empty field with placeholder, suggestions
//            0.30–1.45 typing 「雨夜，开车回家」 (caret blinks after) · 1.45 send button lights up
//            1.60 send pressed (scale dip) · 1.55–1.80 suggestions leave
//            1.75 result card rises: title, 排歌中 + counter 0→48 and progress bar (1.80–3.80), skeleton rows shimmer
//            2.00–2.30 mood chips 雨声 · 低速 · 合成器 · 深夜 (stagger 0.08)
//            2.20–3.55 track rows replace skeletons one by one (stagger 0.27) · 3.80 status → 已排好
//            3.75 footer 「48 首 · 3 小时 12 分」 + play button · 4.10 play pressed → first row playing (eq bars)
//   playing  390×844  正在播放
//            0.00–0.70 cover settles (scale 0.94→1) · 0.25–0.85 title, badges, lyrics, scrubber, controls rise in
//            song position = 67.4 s + t: playhead and played bars advance, bars near the playhead move with the music
//            lyric lines change at t = 1.2, 3.7, 6.3 (each change eases over 0.5 s); cover breathes with the beat
//   spatial  390×844  空间音频
//            0.00–0.80 sound field draws in (rings, ticks) · 0.50–1.60 sources 人声/贝斯/鼓/铺底 spiral into place
//            1.30–1.50 头部追踪 toggle switches on · from 1.60 the head turns ±28° (period 4.2 s), sources stay put,
//            readout 头部 ±n° · level meters and source pulses run with the music throughout
//   room     390×844  同听 · 周五夜车
//            0.00–0.80 title, sync status, avatars rise in (stagger 0.09) · sync pulses travel the links on every beat
//            0.40–3.40 lyric line 1 fills character by character · 3.70–4.20 lines move up
//            3.90–6.40 line 2 fills · reactions ♪ rise from avatars at 1.2, 2.3, 3.1, 4.6, 5.4
//   library  390×844  曲库
//            0.00–1.30 covers wave in (stagger by position) · 1.20–1.90 history cards slide in
//            2.20–3.60 为你推荐 row swipes left by one cover · 3.80 first recommendation shows playing bars
//   web      1440×900 网页播放器 · 此刻电台结果页
//            0.00–0.90 hero mosaic tiles settle (stagger 0.05) · 0.25–1.10 kicker, title, meta, chips, buttons
//            0.90–2.60 table rows appear (stagger 0.18) · 2.80 row 1 becomes current (eq bars), play → pause
//            continuous: player-bar waveform progress, synced lyrics in the right panel (same song as 正在播放)
//            (player bar and hero button show play until 2.8, then pause)
(function () {
  "use strict";
  const BASE = (document.currentScript && document.currentScript.src) ? document.currentScript.src.replace(/[^/]*$/, "") : "./";
  const NS = "http://www.w3.org/2000/svg";

  // ---------- time helpers (pure)
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const inv = (a, b, x) => clamp((x - a) / (b - a));
  const lerp = (a, b, u) => a + (b - a) * u;
  function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const sx = (t) => ((ax * t + bx) * t + cx) * t, sy = (t) => ((ay * t + by) * t + cy) * t, dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => { if (x <= 0) return 0; if (x >= 1) return 1; let t = x; for (let i = 0; i < 8; i++) { const e = sx(t) - x, d = dx(t); if (Math.abs(e) < 1e-6 || Math.abs(d) < 1e-6) break; t -= e / d; } return sy(t); };
  }
  const E = { out: bezier(0.16, 1, 0.3, 1), std: bezier(0.2, 0.8, 0.2, 1), inOut: bezier(0.65, 0, 0.35, 1), linear: (x) => x };
  const ramp = (t, t0, t1, e = "out") => E[e](inv(t0, t1, t));
  const hash = (n) => { n = Math.sin(n * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); };
  const fmt = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  // music-like levels: a kick envelope on the beat plus slow phrases, deterministic per channel k
  const BPM = 86;
  const beat = (t) => (t * BPM) / 60;
  const kick = (t) => Math.exp(-(beat(t) % 1) * 5.5);
  const level = (t, k) => clamp(0.32 + 0.22 * Math.sin(t * (1.3 + k * 0.37) + k * 2.1) + 0.16 * Math.sin(t * (3.1 + k * 0.9) + k) + 0.3 * (k === 1 ? kick(t) : kick(t + 0.11 * k) * 0.5) + 0.08 * (hash(Math.floor(t * 12) + k * 97) - 0.5));
  function reveal(el, t, t0, d = 0.55, dy = 12) {
    const u = ramp(t, t0, t0 + d);
    el.style.opacity = u >= 1 ? "" : u.toFixed(3);
    el.style.transform = u >= 1 ? "" : `translateY(${((1 - u) * dy).toFixed(2)}px)`;
    return u;
  }

  // ---------- DOM helpers
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null) continue;
      if (k === "class") el.className = v; else if (k === "style") el.style.cssText = v; else if (k === "html") el.innerHTML = v; else el.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
    return el;
  }
  const at = (el, x, y, w, hh) => { el.classList.add("abs"); el.style.left = x + "px"; el.style.top = y + "px"; if (w != null) el.style.width = w + "px"; if (hh != null) el.style.height = hh + "px"; return el; };
  const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

  // original line icons, 24 grid; "c:x,y,r" = filled dot, "f:path" = filled shape
  const P = {
    play: ["f:M8.5 5.6v12.8a.8.8 0 0 0 1.2.7l10-6.4a.8.8 0 0 0 0-1.4l-10-6.4a.8.8 0 0 0-1.2.7z"],
    pause: ["f:M7 5.5h3.2v13H7z", "f:M13.8 5.5H17v13h-3.2z"],
    next: ["f:M5.5 6.4v11.2a.7.7 0 0 0 1.1.6l8.4-5.6a.7.7 0 0 0 0-1.2L6.6 5.8a.7.7 0 0 0-1.1.6z", "f:M16.6 5.8h2.2v12.4h-2.2z"],
    prev: ["f:M18.5 6.4v11.2a.7.7 0 0 1-1.1.6L9 12.6a.7.7 0 0 1 0-1.2l8.4-5.6a.7.7 0 0 1 1.1.6z", "f:M5.2 5.8h2.2v12.4H5.2z"],
    shuffle: ["M3.5 7h3c2 0 3.2.9 4.2 2.6l2.6 4.8c1 1.7 2.2 2.6 4.2 2.6h2.5", "M3.5 17h3c1.3 0 2.3-.4 3.1-1.2", "M13.4 8.2c.8-.8 1.8-1.2 3.1-1.2h3", "M17.5 4.6 19.9 7l-2.4 2.4", "M17.5 14.6 19.9 17l-2.4 2.4"],
    repeat: ["M4.5 11V9.6A2.6 2.6 0 0 1 7.1 7h12", "M16.6 4.5 19.1 7l-2.5 2.5", "M19.5 13v1.4a2.6 2.6 0 0 1-2.6 2.6h-12", "M7.4 19.5 4.9 17l2.5-2.5"],
    heart: ["M12 19.3s-7-4.2-7-9.1A3.8 3.8 0 0 1 12 8.1a3.8 3.8 0 0 1 7 2.1c0 4.9-7 9.1-7 9.1z"],
    heartF: ["f:M12 19.3s-7-4.2-7-9.1A3.8 3.8 0 0 1 12 8.1a3.8 3.8 0 0 1 7 2.1c0 4.9-7 9.1-7 9.1z"],
    more: ["c:6,12,1.6", "c:12,12,1.6", "c:18,12,1.6"],
    search: ["M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z", "M15.4 15.4 20 20"],
    up: ["M12 19V5.5", "M6.5 11 12 5.5l5.5 5.5"],
    down: ["M6 9.5l6 6 6-6"],
    left: ["M14.5 6l-6 6 6 6"],
    right: ["M9.5 6l6 6-6 6"],
    headphones: ["M4.5 15.5V12a7.5 7.5 0 0 1 15 0v3.5", "M4.5 14h2.2a1.3 1.3 0 0 1 1.3 1.3v2.9a1.3 1.3 0 0 1-1.3 1.3H5.8a1.3 1.3 0 0 1-1.3-1.3z", "M19.5 14h-2.2a1.3 1.3 0 0 0-1.3 1.3v2.9a1.3 1.3 0 0 0 1.3 1.3h.9a1.3 1.3 0 0 0 1.3-1.3z"],
    spatial: ["M12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z", "M7.2 7.3a6.7 6.7 0 0 0 0 9.4", "M16.8 7.3a6.7 6.7 0 0 1 0 9.4", "M4.4 4.6a10.6 10.6 0 0 0 0 14.8", "M19.6 4.6a10.6 10.6 0 0 1 0 14.8"],
    lyrics: ["M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H11l-4.5 3.5V16a2 2 0 0 1-2-2z", "M8.5 9h7", "M8.5 12h4.5"],
    queue: ["M4 6.5h13", "M4 11.5h13", "M4 16.5h7.5", "f:M15 14.2v5.6a.5.5 0 0 0 .8.4l4-2.8a.5.5 0 0 0 0-.8l-4-2.8a.5.5 0 0 0-.8.4z"],
    radio: ["c:12,12,1.9", "M8.6 8.6a4.8 4.8 0 0 0 0 6.8", "M15.4 8.6a4.8 4.8 0 0 1 0 6.8", "M5.7 5.7a8.9 8.9 0 0 0 0 12.6", "M18.3 5.7a8.9 8.9 0 0 1 0 12.6"],
    library: ["M5 19.5v-15", "M9 19.5v-15", "M12.6 5.2l5.4 14"],
    users: ["M9 11.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z", "M3.2 19.2a5.8 5.8 0 0 1 11.6 0", "M15.6 5.4a3.2 3.2 0 0 1 0 6", "M17.4 13.6a5.8 5.8 0 0 1 3.4 5.6"],
    user: ["M12 12a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2z", "M5 19.6a7 7 0 0 1 14 0"],
    plus: ["M12 5v14", "M5 12h14"],
    note: ["M9.5 17.5V5.5l8-1.8v11.6", "f:M9.5 17.3a2.6 2.1 0 1 1-5.2 0 2.6 2.1 0 0 1 5.2 0z", "f:M17.5 15.1a2.6 2.1 0 1 1-5.2 0 2.6 2.1 0 0 1 5.2 0z"],
    note1: ["M13 17V4.5c1.2 2.4 3.6 3.2 5 4.8", "f:M13 16.8a3 2.4 0 1 1-6 0 3 2.4 0 0 1 6 0z"],
    clock: ["M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M12 8v4.4l2.9 1.8"],
    volume: ["M4.5 9.5h3l4-3.5v12l-4-3.5h-3z", "M15.5 9a4 4 0 0 1 0 6", "M18 6.5a7.5 7.5 0 0 1 0 11"],
    refresh: ["M19 12a7 7 0 1 1-2.1-5", "M19.2 4.6v3.6h-3.6"],
    lock: ["M7 11V8.5a5 5 0 0 1 10 0V11", "M5.5 11h13v8.5h-13z"],
    sync: ["M4.5 12a7.5 7.5 0 0 1 13-5.1", "M17.8 3.9v3.3h-3.3", "M19.5 12a7.5 7.5 0 0 1-13 5.1", "M6.2 20.1v-3.3h3.3"],
    signal: ["f:M3.5 16.5h2.6v3H3.5z", "f:M8.3 13.5h2.6v6H8.3z", "f:M13.1 10.2h2.6v9.3h-2.6z", "f:M17.9 6.5h2.6v13h-2.6z"],
    wifi: ["M2.8 9.2a13.5 13.5 0 0 1 18.4 0", "M5.8 12.4a9 9 0 0 1 12.4 0", "M8.8 15.5a4.6 4.6 0 0 1 6.4 0", "c:12,18.6,1.3"],
    battery: ["M3 8.6A1.6 1.6 0 0 1 4.6 7h13.3a1.6 1.6 0 0 1 1.6 1.6v6.8a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 15.4z", "M21.3 10.4v3.2", "f:M5 9h10.5v6H5z"],
  };
  function ic(name, size, cls = "ic") {
    const s = svgEl("svg", { viewBox: "0 0 24 24", class: cls });
    if (size) { s.style.width = size + "px"; s.style.height = size + "px"; }
    for (const d of P[name] || []) {
      if (d.startsWith("c:")) { const [x, y, r] = d.slice(2).split(",").map(Number); s.append(svgEl("circle", { cx: x, cy: y, r, class: "f" })); }
      else if (d.startsWith("f:")) s.append(svgEl("path", { d: d.slice(2), class: "f" }));
      else s.append(svgEl("path", { d }));
    }
    return s;
  }

  // ---------- data
  let C = null, COV = null;
  const coverURL = (id) => BASE + "../covers/png/" + String(id).padStart(2, "0") + ".png";
  const T = (id) => COV.covers[id];
  function cover(id, size, radius = 6, opts = {}) {
    const el = h("span", { class: "cv", style: `width:${size}px;height:${size}px;border-radius:${radius}px` }, h("img", { src: (opts.cover || coverURL)(id), alt: "", decoding: "sync" }));
    return el;
  }
  function mosaic(ids, size, radius = 8, cols = 2, opts) {
    const m = h("div", { class: "mosaic" + (cols === 3 ? " m3" : ""), style: `width:${size}px;height:${size}px;border-radius:${radius}px` });
    ids.slice(0, cols * cols).forEach((id) => m.append(cover(id, (size - (cols - 1)) / cols, 0, opts)));
    return m;
  }
  function badge(text, hi) { return h("span", { class: "badge" + (hi ? " hi" : "") }, text); }
  function statusBar() {
    return h("div", { class: "status abs" }, h("span", { class: "tnum" }, C.clock), h("span", { class: "r" }, ic("signal"), ic("wifi"), ic("battery", 24)));
  }
  function tabBar(active) {
    const bar = h("div", { class: "tabbar gl abs" });
    for (const tb of C.tabs) bar.append(h("div", { class: "tab" + (tb.id === active ? " on" : "") }, ic(tb.icon), tb.label));
    return bar;
  }
  function ambient(id, opacity = 0.62, opts) {
    const img = h("img", { src: (opts && opts.cover || coverURL)(id), alt: "" }); img.style.opacity = opacity;
    return h("div", { class: "amb" }, img);
  }
  function eqBars(n = 3, hgt = 14) { const e = h("div", { class: "eq", style: `height:${hgt}px` }); for (let i = 0; i < n; i++) e.append(h("i")); return e; }
  function setEq(e, t, on = 1) { [...e.children].forEach((b, i) => { b.style.transform = `scaleY(${(0.25 + 0.75 * on * level(t * 1.4 + i * 0.37, i + 2)).toFixed(3)})`; }); }
  // waveform peaks for a track: song-shaped envelope × seeded detail
  function peaks(seed, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), env = 0.35 + 0.45 * Math.sin(Math.PI * Math.min(1, u * 1.15)) + 0.2 * (u > 0.3 && u < 0.55 ? 1 : 0) + 0.15 * (u > 0.68 && u < 0.86 ? 1 : 0);
      out.push(clamp(env * (0.55 + 0.45 * hash(seed * 31 + i * 7.3)) * (0.85 + 0.15 * Math.sin(i * 0.9 + seed)), 0.12, 1));
    }
    return out;
  }
  function waveform(seed, n, w, hgt, barW) {
    const el = h("div", { class: "wave", style: `width:${w}px;height:${hgt}px` }), pk = peaks(seed, n), bars = [];
    pk.forEach((p) => { const b = h("i", { style: `width:${barW}px;height:${(p * hgt).toFixed(1)}px` }); el.append(b); bars.push(b); });
    return {
      el, set(frac, t) {
        const cur = frac * n;
        bars.forEach((b, i) => {
          const on = i < cur; b.classList.toggle("on", on);
          const d = Math.abs(i - cur), live = d < 4 ? (1 - d / 4) * 0.35 * level(t * 1.6 + i * 0.21, i % 4) : 0;
          b.style.transform = live > 0.001 ? `scaleY(${(1 + live).toFixed(3)})` : "";
        });
      },
    };
  }
  // lyric column: lines stacked; the current line (eased between changes) sits at `focusY`
  function lyricColumn(lines, opts) {
    const { w, hgt, lh, focusY, cur = 18, rest = 16, songPos } = opts;
    const box = h("div", { class: "lyr", style: `position:absolute;width:${w}px;height:${hgt}px` });
    const els = lines.map((L) => { const e = h("div", { class: "ln" }, L.text); box.append(e); return e; });
    return {
      el: box, set(t) {
        const p = songPos(t);
        let k = 0; for (let i = 0; i < lines.length; i++) if (p >= lines[i].t) k = i;
        const since = p - lines[k].t, f = k - 1 + E.inOut(clamp(since / 0.5));
        els.forEach((e, i) => {
          const d = i - f, ad = Math.abs(d);
          const y = focusY + d * lh;
          const isCur = Math.max(0, 1 - ad);
          e.style.transform = `translateY(${y.toFixed(2)}px) scale(${(rest + (cur - rest) * isCur) / cur})`;
          e.style.fontSize = cur + "px"; e.style.fontWeight = 600;
          e.style.color = `rgba(16,17,20,${(0.3 + 0.7 * isCur).toFixed(3)})`;
          e.style.opacity = ad > 3 ? 0 : 1;
        });
      },
    };
  }

  // =====================================================================================================
  // screens
  const SCREENS = {};

  // ---------------------------------------------------------------- radio · 此刻电台
  SCREENS.radio = { w: 390, h: 844, build(root, o) {
    const R = C.radio;
    const glow = at(h("div", { class: "glow", style: "background:radial-gradient(closest-side, rgba(255,255,255,.85), transparent)" }), -120, -220, 630, 520);
    const amb = ambient(R.tracks[0], 0.5, o);
    root.append(glow, amb, statusBar());
    // header
    const head = at(h("div", { class: "row", style: "justify-content:space-between" }), 20, 56, 350, 40);
    head.append(h("div", { class: "row", style: "gap:9px" }, h("img", { src: BASE + "../brand/mark-on-light.svg", style: "width:22px;height:22px" }), h("span", { style: "font-size:17px;font-weight:650;letter-spacing:-.01em" }, R.title)),
      h("div", { class: "row", style: "gap:10px" }, h("div", { class: "ibtn gl" }, ic("clock")), h("div", { class: "av", style: "width:34px;height:34px;font-size:15px" }, C.room.members[0].mono)));
    const headline = at(h("div", { class: "h-display", style: "font-size:30px;line-height:1.2" }, R.headline), 20, 108, 350);
    // prompt field
    const field = at(h("div", { class: "gl", style: "border-radius:28px" }), 20, 162, 350, 56);
    const ph = at(h("div", { class: "faint ell", style: "font-size:16px;line-height:56px" }, R.placeholder), 20, 0, 270);
    const typedEl = h("span"), caret = h("i", { style: "display:inline-block;width:2px;height:21px;margin-left:2px;vertical-align:-4px;background:var(--tint);border-radius:1px" });
    const val = at(h("div", { style: "font-size:17px;font-weight:550;line-height:56px;letter-spacing:-.01em;white-space:nowrap" }, typedEl, caret), 20, 0, 270);
    const send = at(h("div", { style: "width:40px;height:40px;border-radius:20px;display:flex;align-items:center;justify-content:center;transition:none" }, ic("up", 20)), 302, 8);
    field.append(ph, val, send);
    // suggestions
    const sug = at(h("div"), 20, 238, 350);
    sug.append(h("div", { class: "sub", style: "font-size:13px;margin-bottom:12px" }, R.suggestTitle));
    const sugItems = R.suggestions.map((s) => { const e = h("div", { class: "row gl-flat", style: "height:48px;border-radius:16px;padding:0 16px;margin-bottom:10px;font-size:15px;color:var(--sub)" }, ic("radio", 18), s); sug.append(e); return e; });
    sug.append(h("div", { class: "sub", style: "font-size:13px;margin:22px 0 12px" }, R.recentTitle));
    const recent = h("div", { class: "row", style: "gap:10px" });
    C.library.historyItems.slice(1, 3).forEach((it) => recent.append(h("div", { class: "gl-flat", style: "flex:1;min-width:0;border-radius:18px;padding:12px" }, mosaic(it.covers, 72, 10, 2, o),
      h("div", { class: "ell", style: "font-size:14px;font-weight:600;margin-top:10px" }, it.q), h("div", { class: "sub tnum", style: "font-size:12px;margin-top:2px" }, it.meta))));
    sug.append(recent); sugItems.push(recent);
    // result card
    const card = at(h("div", { class: "gl", style: "border-radius:30px" }), 14, 234, 362, 512);
    const mos = at(mosaic(R.tracks.slice(0, 4), 58, 10, 2, o), 16, 16);
    const kick_ = at(h("div", { class: "kicker" }, R.kicker), 88, 18);
    const title = at(h("div", { class: "tight", style: "font-size:20px;font-weight:650;letter-spacing:-.015em" }, R.query), 88, 34);
    const stat = at(h("div", { class: "row", style: "gap:7px;font-size:12.5px;color:var(--sub)" }), 88, 60, 260, 16);
    const statDot = h("i", { style: "width:6px;height:6px;border-radius:50%;background:var(--tint)" }), statTxt = h("span", { class: "tnum" });
    stat.append(statDot, statTxt);
    const prog = at(h("div", { style: "border-radius:1px;background:rgba(16,17,20,.08);overflow:hidden" }), 16, 88, 330, 2);
    const progFill = h("div", { style: "height:100%;width:0;background:var(--accent-ink)" }); prog.append(progFill);
    const chips = at(h("div", { class: "row", style: "gap:8px" }), 16, 102, 330, 28);
    const chipEls = R.moods.map((m) => { const e = h("span", { class: "chip gl-flat" }, h("i", { class: "d" }), m); chips.append(e); return e; });
    card.append(mos, kick_, title, stat, prog, chips);
    const rows = R.tracks.slice(0, 6).map((id, i) => {
      const tr = T(id), y = 140 + i * 50;
      const sk = at(h("div", { class: "row" }), 16, y, 330, 44);
      sk.append(h("div", { class: "skel", style: "width:44px;height:44px;border-radius:7px" }), h("div", { style: "flex:1" }, h("div", { class: "skel", style: `width:${120 + hash(i) * 90}px;height:11px` }), h("div", { class: "skel", style: `width:${70 + hash(i + 9) * 50}px;height:9px;margin-top:9px;opacity:.7` })));
      const cvEl = cover(id, 44, 7, o), eq = eqBars(3, 13); eq.style.cssText += ";position:absolute;left:14px;top:15px;opacity:0";
      const cvWrap = h("div", { style: "position:relative;flex:none" }, cvEl, eq);
      const ttl = h("div", { class: "tt ell" }, tr.title);
      const row = at(h("div", { class: "row" }), 16, y, 330, 44);
      row.append(cvWrap, h("div", { style: "min-width:0;flex:1" }, ttl, h("div", { class: "meta" }, badge(tr.hires ? C.badges.hires : C.badges.lossless, tr.hires), h("span", { class: "ell" }, tr.artist))),
        h("div", { class: "dur tnum" }, fmt(tr.dur)));
      card.append(sk, row);
      return { sk, row, ttl, eq, cvEl };
    });
    const foot = at(h("div", { class: "row" }), 16, 454, 330, 48);
    foot.append(h("div", {}, h("div", { class: "tnum", style: "font-size:15px;font-weight:600;letter-spacing:-.005em" }, R.footer), h("div", { class: "sub", style: "font-size:12px;margin-top:3px" }, R.footerSub)));
    const shuf = h("div", { class: "ibtn gl-flat", style: "margin-left:auto;width:40px;height:40px;border-radius:20px" }, ic("shuffle"));
    const playIc = ic("play", 22), pauseIc = ic("pause", 22);
    const playBtn = h("div", { class: "play", style: "width:50px;height:50px" }, playIc, pauseIc);
    foot.append(shuf, playBtn);
    const hair = at(h("div", { style: "background:var(--hair)" }), 16, 443, 330, 1);
    card.append(hair, foot);
    root.append(head, headline, field, sug, card, tabBar("radio"), h("div", { class: "homebar abs" }));

    return (t) => {
      // typing
      const q = R.query, u = inv(0.3, 1.45, t), n = Math.round(Array.from(q).length * E.std(u));
      typedEl.textContent = Array.from(q).slice(0, n).join("");
      ph.style.opacity = n > 0 ? 0 : 1; val.style.opacity = t < 0.25 ? 0 : 1;
      caret.style.opacity = t < 1.6 ? ((u > 0 && u < 1) || Math.floor(t * 2.4) % 2 === 0 ? 1 : 0) : 0;
      const lit = ramp(t, 1.35, 1.55, "std");
      send.style.background = `linear-gradient(rgba(60,230,180,${lit.toFixed(3)}),rgba(60,230,180,${lit.toFixed(3)})),rgba(16,17,20,${(0.06 * (1 - lit)).toFixed(3)})`;
      send.style.color = lit > 0.5 ? "var(--text)" : "var(--faint)";
      const press = t > 1.6 && t < 1.85 ? Math.sin(inv(1.6, 1.85, t) * Math.PI) : 0;
      send.style.transform = `scale(${(1 - 0.12 * press).toFixed(3)})`;
      // after send the sent query stays in the field, quieter
      val.style.color = t > 1.8 ? "var(--sub)" : "";
      // suggestions out, card in
      const out = ramp(t, 1.55, 1.85, "std"); sug.style.opacity = (1 - out).toFixed(3); sug.style.transform = `translateY(${(-8 * out).toFixed(2)}px)`;
      sugItems.forEach((e, i) => reveal(e, t, 0.05 + i * 0.07, 0.5, 8));
      const cu = ramp(t, 1.75, 2.35); card.style.opacity = cu.toFixed(3); card.style.transform = `translateY(${((1 - cu) * 26).toFixed(2)}px) scale(${(0.985 + 0.015 * cu).toFixed(4)})`;
      amb.style.opacity = (ramp(t, 2.0, 3.4, "inOut") * 0.75).toFixed(3);
      // picking counter + progress
      const pu = E.inOut(inv(1.8, 3.8, t)), cnt = Math.round(48 * pu);
      const done = t >= 3.8;
      statTxt.textContent = done ? R.picked : `${R.picking} · ${R.pickedOf.replace("{n}", cnt)}`;
      statDot.style.opacity = done ? 1 : (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 9))).toFixed(3);
      progFill.style.width = (pu * 100).toFixed(2) + "%";
      prog.style.opacity = (1 - ramp(t, 4.0, 4.6, "std")).toFixed(3);
      chipEls.forEach((e, i) => reveal(e, t, 2.0 + i * 0.08, 0.5, 8));
      // rows
      rows.forEach((r, i) => {
        const t0 = 2.2 + i * 0.27, ru = reveal(r.row, t, t0, 0.5, 10);
        r.sk.style.opacity = ((1 - ramp(t, t0, t0 + 0.25, "linear")) * (0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 6 - i * 0.7)))).toFixed(3);
        if (i === 0) {
          const pl = ramp(t, 4.1, 4.4, "std");
          r.eq.style.opacity = pl.toFixed(3); setEq(r.eq, t, pl);
          r.cvEl.style.filter = pl > 0 ? `brightness(${(1 - 0.45 * pl).toFixed(3)})` : "";
          r.ttl.style.color = pl > 0.5 ? "var(--tint-2)" : "";
        }
        return ru;
      });
      reveal(foot, t, 3.75, 0.5, 8); reveal(hair, t, 3.7, 0.5, 0);
      const pp = t > 4.1 && t < 4.35 ? Math.sin(inv(4.1, 4.35, t) * Math.PI) : 0;
      playBtn.style.transform = `scale(${(1 - 0.1 * pp).toFixed(3)})`;
      playIc.style.display = t < 4.2 ? "" : "none"; pauseIc.style.display = t < 4.2 ? "none" : "";
    };
  } };

  // ---------------------------------------------------------------- playing · 正在播放
  SCREENS.playing = { w: 390, h: 844, build(root, o) {
    const Pl = C.playing, tr = T(Pl.track), dur = Pl.dur || tr.dur;
    const amb = ambient(Pl.track, 0.85, o);
    root.append(amb, statusBar());
    const top = at(h("div", { class: "row", style: "justify-content:space-between" }), 20, 54, 350, 40);
    top.append(h("div", { class: "ibtn gl" }, ic("down")), h("div", { style: "text-align:center" }, h("div", { class: "sub", style: "font-size:11px;font-weight:500;letter-spacing:.02em" }, Pl.context), h("div", { style: "font-size:13.5px;font-weight:600;margin-top:2px" }, Pl.contextTitle)), h("div", { class: "ibtn gl" }, ic("more")));
    const cvBox = at(h("div", { style: "border-radius:14px;box-shadow:0 30px 60px rgba(16,17,20,.16),0 6px 16px rgba(16,17,20,.08)" }), 45, 110, 300, 300);
    cvBox.append(cover(Pl.track, 300, 14, o));
    const ttlRow = at(h("div", { class: "row" }), 24, 432, 342, 52);
    ttlRow.append(h("div", { style: "min-width:0;flex:1" }, h("div", { class: "ell", style: "font-size:23px;font-weight:700;letter-spacing:-.02em" }, tr.title), h("div", { class: "sub", style: "font-size:15.5px;margin-top:3px" }, tr.artist)),
      h("div", { class: "ibtn gl-flat" }, ic("heartF")), h("div", { class: "ibtn gl-flat" }, ic("more")));
    const bdg = at(h("div", { class: "row", style: "gap:8px" }), 24, 496, 342, 26);
    bdg.append(h("span", { class: "pill gl-flat", style: "height:26px;color:var(--tint-2);font-size:12px;font-weight:600" }, h("span", { style: "display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--tint)" }), h("span", {}, C.badges.losslessFull)),
      h("span", { class: "pill gl-flat", style: "height:26px;color:var(--tint-2);font-size:12px;font-weight:600" }, ic("spatial", 15), C.badges.spatial));
    const songPos = (t) => Pl.start + t;
    const lyr = lyricColumn(C.lyricsA, { w: 342, hgt: 112, lh: 30, focusY: 41, cur: 18, rest: 15.5, songPos });
    at(lyr.el, 24, 532);
    const wv = waveform(tr.id + 11, 64, 342, 34, 3);
    at(wv.el, 24, 652);
    const head_ = at(h("div", { style: "width:2px;height:42px;border-radius:1px;background:var(--text);box-shadow:0 0 0 3px rgba(247,246,243,.9)" }), 24, 648);
    const tA = at(h("div", { class: "tnum sub", style: "font-size:12px" }), 24, 694), tBn = h("span", { class: "tnum" }), tB = at(h("div", { class: "sub", style: "font-size:12px;text-align:right" }, "−", tBn), 286, 694, 80);
    const tp = at(h("div", { class: "row", style: "justify-content:space-between" }), 30, 722, 330, 68);
    const playIc = ic("pause", 28), pBtn = h("div", { class: "play ink", style: "width:68px;height:68px" }, playIc);
    tp.append(h("div", { class: "ibtn", style: "color:var(--tint)" }, ic("shuffle", 21)), h("div", { class: "ibtn" }, ic("prev", 30)), pBtn, h("div", { class: "ibtn" }, ic("next", 30)), h("div", { class: "ibtn sub" }, ic("repeat", 21)));
    const bot = at(h("div", { class: "row", style: "justify-content:space-between" }), 26, 800, 338, 22);
    bot.append(h("div", { class: "row", style: "gap:7px;color:var(--tint-2);font-size:12.5px;font-weight:500" }, ic("headphones", 17), Pl.output), h("div", { class: "row sub", style: "gap:22px" }, ic("lyrics", 19), ic("queue", 19)));
    root.append(top, cvBox, ttlRow, bdg, lyr.el, wv.el, head_, tA, tB, tp, bot, h("div", { class: "homebar abs" }));
    return (t) => {
      const cu = ramp(t, 0, 0.7), k = ramp(t, 0.6, 1.2, "linear") * kick(t);
      cvBox.style.opacity = cu.toFixed(3);
      cvBox.style.transform = `scale(${(0.94 + 0.06 * cu + 0.006 * k).toFixed(4)})`;
      amb.style.opacity = (0.35 + 0.65 * cu).toFixed(3);
      [top, ttlRow, bdg, lyr.el, tp, bot].forEach((e, i) => reveal(e, t, 0.15 + i * 0.07, 0.6, 10));
      [wv.el, head_, tA, tB].forEach((e) => reveal(e, t, 0.45, 0.6, 10));
      const p = songPos(t), frac = p / dur;
      wv.set(frac, t);
      head_.style.left = (24 + frac * 342 - 1).toFixed(2) + "px";
      tA.textContent = fmt(p); tBn.textContent = fmt(dur - p);
      lyr.set(t);
    };
  } };

  // ---------------------------------------------------------------- spatial · 空间音频
  SCREENS.spatial = { w: 390, h: 844, build(root, o) {
    const Sp = C.spatial, tr = T(Sp.track);
    root.append(at(h("div", { class: "glow", style: "background:radial-gradient(closest-side, rgba(255,255,255,.9), transparent)" }), -60, 40, 510, 520), statusBar());
    const top = at(h("div", { class: "row", style: "justify-content:space-between" }), 20, 54, 350, 40);
    top.append(h("div", { class: "ibtn gl" }, ic("left")), h("div", { style: "font-size:17px;font-weight:650" }, Sp.title), h("div", { class: "ibtn gl" }, ic("more")));
    // field
    const F = 350, cx = F / 2, R0 = 134;
    const field = at(h("div"), 20, 104, F, F);
    const svg = svgEl("svg", { width: F, height: F, viewBox: `0 0 ${F} ${F}`, style: "position:absolute;left:0;top:0;overflow:visible" });
    const defs = svgEl("defs");
    defs.innerHTML = `<radialGradient id="tnFan" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(${cx} ${cx}) scale(${R0})"><stop offset="0" stop-color="#3CE6B4" stop-opacity=".28"/><stop offset="1" stop-color="#3CE6B4" stop-opacity="0"/></radialGradient>
      <linearGradient id="tnPad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3CE6B4" stop-opacity="0"/><stop offset=".5" stop-color="#3CE6B4" stop-opacity=".55"/><stop offset="1" stop-color="#3CE6B4" stop-opacity="0"/></linearGradient>`;
    svg.append(defs);
    const grid = svgEl("g");
    [R0, R0 * 0.66, R0 * 0.33].forEach((r, i) => grid.append(svgEl("circle", { cx, cy: cx, r, fill: i === 0 ? "rgba(255,255,255,.55)" : "none", stroke: `rgba(16,17,20,${i === 0 ? 0.14 : 0.08})`, "stroke-width": 1 })));
    grid.append(svgEl("path", { d: `M${cx} ${cx - R0}V${cx + R0}M${cx - R0} ${cx}H${cx + R0}`, stroke: "rgba(16,17,20,.06)", "stroke-width": 1 }));
    const ticks = svgEl("g");
    for (let a = 0; a < 360; a += 5) {
      const big = a % 30 === 0, r1 = R0 + 4, r2 = R0 + (big ? 12 : 7), ra = (a - 90) * Math.PI / 180;
      ticks.append(svgEl("line", { x1: cx + r1 * Math.cos(ra), y1: cx + r1 * Math.sin(ra), x2: cx + r2 * Math.cos(ra), y2: cx + r2 * Math.sin(ra), stroke: `rgba(16,17,20,${big ? 0.34 : 0.13})`, "stroke-width": 1 }));
    }
    svg.append(grid, ticks);
    const fan = svgEl("path", { fill: "url(#tnFan)" });
    const pad = Sp.sources.find((s) => s.wide), padArc = svgEl("path", { fill: "none", stroke: "#3CE6B4", "stroke-width": 7, "stroke-linecap": "round", opacity: 0.3 });
    svg.append(fan, padArc);
    field.append(svg);
    const lbl = (s, x, y) => at(h("div", { class: "faint", style: "font-size:11px;font-weight:600;width:20px;text-align:center;margin-left:-10px" }, s), x, y);
    field.append(lbl(Sp.front, cx, cx - R0 - 34), lbl(Sp.back, cx, cx + R0 + 18), lbl(Sp.left, cx - R0 - 26, cx - 8), lbl(Sp.right, cx + R0 + 26, cx - 8));
    // head (abstract, top-down): a disc with ear pads and a small forward notch
    const head = at(h("div", { style: `width:64px;height:64px;margin:-32px 0 0 -32px;transform-origin:50% 50%` }), cx, cx);
    head.innerHTML = `<svg viewBox="0 0 64 64" width="64" height="64"><rect x="10" y="23" width="7" height="20" rx="3.5" fill="#101114" opacity=".88"/><rect x="47" y="23" width="7" height="20" rx="3.5" fill="#101114" opacity=".88"/><circle cx="32" cy="33" r="17" fill="#FFFFFF" stroke="rgba(16,17,20,.3)"/><path d="M27.5 17.2Q32 10.5 36.5 17.2" fill="none" stroke="#101114" stroke-width="2" stroke-linecap="round"/></svg>`;
    field.append(head);
    const srcs = Sp.sources.filter((s) => !s.wide).map((s, i) => {
      const dot = at(h("div", { style: "width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:#3CE6B4;box-shadow:inset 0 0 0 1.5px rgba(8,121,91,.55),0 0 0 3px rgba(60,230,180,.22)" }), 0, 0);
      const ring = at(h("div", { style: "width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;border:1px solid rgba(8,121,91,.6)" }), 0, 0);
      const lab = at(h("div", { style: "font-size:12.5px;font-weight:600;white-space:nowrap;transform:translateX(-50%)" }, s.label), 0, 0);
      field.append(ring, dot, lab);
      return { s, dot, ring, lab, k: i };
    });
    const padLab = at(h("div", { class: "sub", style: "font-size:12.5px;font-weight:600;white-space:nowrap;transform:translateX(-50%)" }, pad.label), 0, 0);
    field.append(padLab);
    const readL = at(h("div", { class: "tnum", style: "font-size:12px;font-weight:600;color:var(--sub)" }), 0, -2);
    const readR = at(h("div", { class: "row", style: "gap:5px;font-size:12px;font-weight:600;color:var(--tint-2);justify-content:flex-end" }, ic("lock", 13), Sp.locked), F - 110, -2, 110);
    field.append(readL, readR);
    // tracking card
    const tc = at(h("div", { class: "row gl", style: "border-radius:22px;padding:0 14px" }), 20, 484, 350, 66);
    const tog = h("div", { class: "tog" }, h("i")), knob = tog.firstChild;
    tc.append(h("div", { style: "width:38px;height:38px;border-radius:12px;background:rgba(16,17,20,.05);display:flex;align-items:center;justify-content:center;color:var(--accent-ink)" }, ic("spatial", 21)),
      h("div", { style: "flex:1;min-width:0" }, h("div", { style: "font-size:15.5px;font-weight:600" }, Sp.tracking), h("div", { class: "sub", style: "font-size:12.5px;margin-top:2px" }, Sp.trackingSub)), tog);
    // meters card
    const mc = at(h("div", { class: "gl", style: "border-radius:22px" }), 20, 564, 350, 142);
    mc.append(at(h("div", { class: "sub", style: "font-size:12px;font-weight:600" }, Sp.meters), 16, 14), at(h("div", { class: "row", style: "gap:5px;font-size:11px;font-weight:600;color:var(--tint)" }, h("i", { style: "width:5px;height:5px;border-radius:50%;background:var(--tint)" }), Sp.live), 300, 15));
    const meters = Sp.sources.map((s, i) => {
      const row = at(h("div", { class: "row", style: "gap:10px" }), 16, 40 + i * 24, 318, 18);
      const segs = h("div", { class: "row", style: "gap:2px;flex:1" }), seg = [];
      for (let k = 0; k < 30; k++) { const e = h("i", { style: "display:block;height:8px;flex:1;border-radius:1.5px" }); e.dataset.on = k < 20 ? "#3CE6B4" : k < 26 ? "#1FBF90" : "#08795B"; segs.append(e); seg.push(e); }
      const db = h("div", { class: "tnum sub", style: "font-size:11.5px;width:52px;text-align:right" });
      row.append(h("div", { style: "font-size:12.5px;font-weight:500;width:30px" }, s.label), segs, db);
      mc.append(row); return { seg, db, k: i };
    });
    // now playing + format
    const np = at(h("div", { class: "row gl", style: "border-radius:22px;padding:0 12px" }), 20, 720, 350, 74);
    np.append(cover(Sp.track, 50, 8, o), h("div", { style: "flex:1;min-width:0" }, h("div", { class: "ell", style: "font-size:15px;font-weight:600" }, tr.title), h("div", { class: "sub ell", style: "font-size:12.5px;margin-top:2px" }, tr.artist),
      h("div", { class: "row", style: "gap:6px;margin-top:5px" }, badge(C.badges.lossless, true), h("span", { style: "font-size:11.5px;font-weight:600;color:var(--tint-2)" }, C.badges.format), badge(C.badges.spatial))),
      h("div", { class: "play", style: "width:42px;height:42px" }, ic("pause", 18)));
    root.append(top, field, tc, mc, np, h("div", { class: "homebar abs" }));
    const pos = (az, r) => { const a = (az - 90) * Math.PI / 180; return [cx + Math.cos(a) * r * R0, cx + Math.sin(a) * r * R0]; };
    return (t) => {
      const fu = ramp(t, 0, 0.8);
      grid.style.opacity = fu; grid.style.transformOrigin = `${cx}px ${cx}px`; grid.style.transform = `scale(${(0.9 + 0.1 * fu).toFixed(4)})`;
      ticks.style.opacity = ramp(t, 0.15, 0.9);
      const on = ramp(t, 1.3, 1.5, "std");
      knob.style.transform = `translateX(${(20 * on).toFixed(2)}px)`;
      tog.style.background = `rgba(${Math.round(lerp(120, 60, on))},${Math.round(lerp(120, 230, on))},${Math.round(lerp(128, 180, on))},${lerp(0.16, 1, on).toFixed(3)})`;
      const yaw = 28 * Math.sin(Math.max(0, t - 1.6) * Math.PI * 2 / 4.2) * ramp(t, 1.6, 2.4, "inOut");
      head.style.transform = `rotate(${yaw.toFixed(2)}deg) scale(${(0.8 + 0.2 * fu).toFixed(3)})`; head.style.opacity = fu;
      readL.textContent = `${Sp.head} ${yaw >= 0 ? "+" : "−"}${Math.abs(Math.round(yaw))}°`;
      readL.style.opacity = ramp(t, 0.6, 1.0); readR.style.opacity = on;
      // facing fan
      const fa = (yaw - 90) * Math.PI / 180, half = 26 * Math.PI / 180, rr = R0 * 0.95;
      fan.setAttribute("d", `M${cx} ${cx}L${cx + rr * Math.cos(fa - half)} ${cx + rr * Math.sin(fa - half)}A${rr} ${rr} 0 0 1 ${cx + rr * Math.cos(fa + half)} ${cx + rr * Math.sin(fa + half)}Z`);
      fan.style.opacity = fu;
      // sources spiral in, then stay fixed in the room (head tracking)
      srcs.forEach((S) => {
        const u = ramp(t, 0.5 + S.k * 0.12, 1.5 + S.k * 0.12, "out");
        const [x, y] = pos(S.s.az + (1 - u) * 120, S.s.r * u);
        const L = level(t, S.k);
        [S.dot, S.ring].forEach((e) => { e.style.left = x + "px"; e.style.top = y + "px"; });
        S.dot.style.opacity = u; S.lab.style.opacity = ramp(t, 1.2 + S.k * 0.12, 1.7 + S.k * 0.12);
        S.ring.style.transform = `scale(${(1 + 1.6 * L).toFixed(3)})`; S.ring.style.opacity = (u * (0.75 - 0.5 * L)).toFixed(3);
        S.lab.style.left = x + "px"; S.lab.style.top = (y + 13) + "px";
      });
      const pu = ramp(t, 0.9, 1.8, "inOut"), pa = pad.az, pw = pad.wide * pu;
      const a1 = (pa - pw / 2 - 90) * Math.PI / 180, a2 = (pa + pw / 2 - 90) * Math.PI / 180, prr = pad.r * R0;
      padArc.setAttribute("d", `M${cx + prr * Math.cos(a1)} ${cx + prr * Math.sin(a1)}A${prr} ${prr} 0 0 1 ${cx + prr * Math.cos(a2)} ${cx + prr * Math.sin(a2)}`);
      padArc.setAttribute("opacity", (0.18 + 0.25 * level(t, 3)).toFixed(3));
      padArc.style.display = pu > 0.01 ? "" : "none";
      const [plx, ply] = pos(pa, pad.r - 0.16); padLab.style.left = plx + "px"; padLab.style.top = (ply - 8) + "px"; padLab.style.opacity = ramp(t, 1.5, 2.0);
      // meters
      meters.forEach((m) => {
        const L = level(t, m.k) * ramp(t, 0.3, 0.9), lit = Math.round(L * 30);
        m.seg.forEach((e, k) => (e.style.background = k < lit ? e.dataset.on : "rgba(16,17,20,.07)"));
        m.db.textContent = `${(-36 + L * 34).toFixed(1).replace("-", "−")} dB`;
      });
      reveal(top, t, 0, 0.5, 6); reveal(tc, t, 0.35, 0.6, 12); reveal(mc, t, 0.5, 0.6, 12); reveal(np, t, 0.65, 0.6, 12);
    };
  } };

  // ---------------------------------------------------------------- room · 同听
  SCREENS.room = { w: 390, h: 844, build(root, o) {
    const Rm = C.room, tr = T(Rm.track);
    const amb = ambient(Rm.track, 0.7, o);
    root.append(amb, statusBar());
    const top = at(h("div", { class: "row", style: "justify-content:space-between" }), 20, 54, 350, 40);
    top.append(h("div", { class: "ibtn gl" }, ic("down")), h("div", { class: "row", style: "gap:7px;font-size:13.5px;font-weight:600" }, ic("users", 17), Rm.label),
      h("div", { class: "pill gl", style: "height:34px;border-radius:17px;padding:0 13px;font-size:13px;font-weight:600" }, ic("plus", 15), Rm.invite));
    const title = at(h("div", { class: "h-display", style: "font-size:34px;line-height:1.15" }, Rm.title), 24, 104);
    const st = at(h("div", { class: "row", style: "gap:8px;font-size:13px" }), 24, 152, 340, 20);
    const live = h("i", { style: "width:7px;height:7px;border-radius:50%;background:var(--accent-ink);box-shadow:0 0 0 3px rgba(60,230,180,.25)" });
    st.append(live, h("span", { class: "tnum", style: "font-weight:600;color:var(--tint-2)" }, Rm.sync), h("span", { class: "sub" }, "· " + Rm.count));
    // listeners on an arc, linked by hairlines with sync pulses
    const pts = [[56, 258], [148, 234], [242, 234], [334, 258]];
    const map = at(h("div"), 0, 0, 390, 400);
    const svg = svgEl("svg", { width: 390, height: 400, style: "position:absolute;left:0;top:0" });
    const linkD = [];
    for (let i = 0; i < 3; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[i + 1]; const d = `M${x1} ${y1}Q${(x1 + x2) / 2} ${Math.min(y1, y2) - 30} ${x2} ${y2}`; linkD.push(d); svg.append(svgEl("path", { d, fill: "none", stroke: "rgba(16,17,20,.22)", "stroke-width": 1, "stroke-dasharray": "2 4" })); }
    map.append(svg);
    const pulseEls = linkD.map((d) => { const p = svgEl("path", { d }); const c = svgEl("circle", { r: 3, fill: "#3CE6B4", stroke: "#08795B", "stroke-width": 0.75 }); svg.append(c); return { p, c }; });
    const tmpSvg = svgEl("svg", { style: "position:absolute;width:0;height:0" }); pulseEls.forEach((q) => tmpSvg.append(q.p)); map.append(tmpSvg);
    const mems = Rm.members.map((m, i) => {
      const [x, y] = pts[i];
      const g = at(h("div", { style: "width:120px;margin-left:-60px;display:flex;flex-direction:column;align-items:center" }), x, y - 30);
      const ring = h("div", { style: "position:absolute;left:30px;top:-4px;width:60px;height:60px;border-radius:50%;border:1.5px solid rgba(8,121,91,0)" });
      const av = h("div", { class: "av" + (i === 0 ? " host" : ""), style: `width:52px;height:52px;font-size:${/[A-Za-z]/.test(m.mono) ? 21 : 22}px` }, m.mono);
      g.append(ring, av, h("div", { style: "font-size:13.5px;font-weight:600;margin-top:8px" }, m.city), h("div", { class: "tnum sub", style: "font-size:11px;margin-top:2px" }, `${m.time} · ${m.ms}`));
      if (i === 0) g.append(at(h("div", { class: "badge solid", style: "height:15px;font-size:9px" }, Rm.host), 74, 38));
      map.append(g); return { g, ring, x, y };
    });
    // reactions floating up from avatars
    const RE = [[1.2, 1, 0], [2.3, 3, 1], [3.1, 0, 0], [4.6, 2, 2], [5.4, 1, 1]];
    const reEls = RE.map(([, , gi]) => { const e = at(h("div", { style: "width:26px;height:26px;margin-left:-13px;border-radius:13px;display:flex;align-items:center;justify-content:center;color:#101114;background:#3CE6B4;box-shadow:0 6px 14px rgba(16,17,20,.14)" }, ic(Rm.reactions[gi], 15)), 0, 0); map.append(e); return e; });
    // beat strip
    const bs = at(h("div", { class: "gl", style: "border-radius:16px" }), 20, 338, 350, 50);
    bs.append(at(h("div", { class: "sub", style: "font-size:11px;font-weight:600" }, Rm.beatLeft), 14, 8), at(h("div", { style: "font-size:11px;font-weight:600;color:var(--text);text-align:right" }, Rm.beatRight), 236, 8, 100));
    const bw = waveform(tr.id + 3, 56, 322, 18, 3); at(bw.el, 14, 25); bs.append(bw.el);
    const headLine = at(h("div", { style: "width:2px;height:30px;border-radius:1px;background:var(--text);opacity:.9" }), 0, 15); bs.append(headLine);
    const heads = Rm.members.map((m, i) => { const e = at(h("div", { style: `width:7px;height:7px;margin-left:-3.5px;border-radius:50%;background:${i === 0 ? "#3CE6B4" : m.colors[1]};box-shadow:0 0 0 1.5px rgba(255,255,255,.95)` }), 0, 13 + i * 8.5); bs.append(e); return e; });
    // lyrics card (karaoke, per character)
    const lc = at(h("div", { class: "gl", style: "border-radius:24px;overflow:hidden" }), 20, 396, 350, 140);
    const lbox = at(h("div", { style: "overflow:hidden;-webkit-mask:linear-gradient(180deg,transparent,#000 18%,#000 82%,transparent);mask:linear-gradient(180deg,transparent,#000 18%,#000 82%,transparent)" }), 0, 34, 350, 100);
    lc.append(at(h("div", { class: "row sub", style: "gap:6px;font-size:11px;font-weight:600" }, ic("lyrics", 14), Rm.lyricLabel), 18, 14));
    const lines = Rm.lyrics.map((s) => {
      const el = at(h("div", { style: "white-space:nowrap;transform-origin:0 50%" }), 18, 0);
      const chars = Array.from(s).map((ch) => { const c = h("span", { class: "kc" }, ch); el.append(c); return c; });
      lbox.append(el); return { el, chars };
    });
    lc.append(lbox);
    // now playing
    const np = at(h("div", { class: "gl", style: "border-radius:22px" }), 20, 548, 350, 92);
    const npRow = at(h("div", { class: "row" }), 12, 12, 326, 52);
    const npBtn = h("div", { class: "play", style: "width:42px;height:42px" }, ic("pause", 18));
    npRow.append(cover(Rm.track, 52, 8, o), h("div", { style: "flex:1;min-width:0" }, h("div", { class: "ell", style: "font-size:15.5px;font-weight:600" }, tr.title), h("div", { class: "row", style: "gap:6px;margin-top:4px" }, badge(C.badges.lossless, true), h("span", { class: "sub", style: "font-size:12.5px" }, tr.artist))), npBtn);
    const prog = at(h("div", { style: "background:rgba(16,17,20,.1);border-radius:1px" }), 12, 74, 326, 2), progF = h("div", { style: "height:100%;background:var(--text);border-radius:1px" }); prog.append(progF);
    const npT = at(h("div", { class: "tnum faint", style: "font-size:10.5px" }), 12, 79), npD = at(h("div", { class: "tnum faint", style: "font-size:10.5px;text-align:right" }, fmt(tr.dur)), 278, 79, 60);
    np.append(npRow, prog, npT, npD);
    // reactions tray + up next
    const tray = at(h("div", { class: "row" }), 20, 654, 350, 46);
    const rbtn = Rm.reactions.map((r) => h("div", { class: "gl", style: "width:46px;height:46px;border-radius:23px;display:flex;align-items:center;justify-content:center" }, ic(r, 21)));
    tray.append(...rbtn, h("div", { class: "sub", style: "font-size:12.5px;margin-left:4px" }, Rm.reactHint));
    const nx = T(Rm.next);
    const up = at(h("div", { class: "row gl-flat", style: "border-radius:18px;padding:0 12px" }), 20, 714, 350, 60);
    up.append(cover(Rm.next, 38, 6, o), h("div", { style: "flex:1;min-width:0" }, h("div", { class: "faint", style: "font-size:11px;font-weight:600" }, Rm.upNext), h("div", { class: "ell", style: "font-size:14px;font-weight:500;margin-top:2px" }, `${nx.title} · ${nx.artist}`)), h("div", { class: "tnum sub", style: "font-size:12.5px" }, fmt(nx.dur)));
    root.append(top, title, st, map, bs, lc, np, tray, up, h("div", { class: "homebar abs" }));
    const songPos = (t) => 94 + t;
    const LT = [[0.4, 3.4], [3.9, 6.4], [6.9, 9.4]];
    return (t) => {
      reveal(top, t, 0, 0.5, 6); reveal(title, t, 0.05, 0.6, 12); reveal(st, t, 0.15, 0.6, 10);
      live.style.opacity = (0.55 + 0.45 * kick(t)).toFixed(3);
      mems.forEach((m, i) => {
        const u = reveal(m.g, t, 0.2 + i * 0.09, 0.6, 14);
        const r = RE.filter(([te, k]) => k === i && t >= te && t < te + 0.9).length ? 1 : 0;
        m.ring.style.borderColor = `rgba(8,121,91,${(0.75 * r).toFixed(2)})`;
        return u;
      });
      svg.style.opacity = ramp(t, 0.5, 1.1);
      const ph = beat(t) % 1;
      pulseEls.forEach((q, i) => {
        const L = q.p.getTotalLength(), u = (ph + i * 0.0) % 1, pt = q.p.getPointAtLength(L * (i % 2 ? 1 - u : u));
        q.c.setAttribute("cx", pt.x.toFixed(2)); q.c.setAttribute("cy", pt.y.toFixed(2)); q.c.setAttribute("opacity", (Math.sin(u * Math.PI) * ramp(t, 0.8, 1.2)).toFixed(3));
      });
      RE.forEach(([te, k], j) => {
        const u = inv(te, te + 1.6, t), e = reEls[j];
        e.style.display = u > 0 && u < 1 ? "" : "none";
        if (u > 0 && u < 1) { const [x, y] = pts[k]; e.style.left = (x + 18) + "px"; e.style.top = (y - 36 - 20 * E.out(u)) + "px"; e.style.opacity = (Math.min(1, u * 6) * (1 - inv(0.6, 1, u))).toFixed(3); e.style.transform = `scale(${(0.7 + 0.3 * E.out(Math.min(1, u * 3))).toFixed(3)})`; }
      });
      const RIdx = { 0: 0, 1: 1, 2: 2 }; rbtn.forEach((b, i) => { const hit = RE.some(([te, , gi]) => gi === i && t >= te && t < te + 0.35); b.style.transform = hit ? "scale(.9)" : ""; b.style.background = hit ? "rgba(60,230,180,.85)" : ""; });
      void RIdx;
      reveal(bs, t, 0.3, 0.6, 12); reveal(lc, t, 0.4, 0.6, 12); reveal(np, t, 0.5, 0.6, 12); reveal(tray, t, 0.6, 0.6, 12); reveal(up, t, 0.7, 0.6, 12);
      // beat strip: four playheads on one beat (spread = latency, a few px at most)
      const frac = songPos(t) / tr.dur;
      bw.set(frac, t);
      headLine.style.left = (14 + frac * 322 - 1).toFixed(2) + "px"; heads.forEach((e, i) => { e.style.left = (14 + frac * 322 + [0, 0.8, 1.1, 1.6][i]).toFixed(2) + "px"; });
      progF.style.width = (frac * 100).toFixed(2) + "%"; npT.textContent = fmt(songPos(t));
      // karaoke: line k fills over LT[k]; the block scrolls one line up between lines
      const shift = E.inOut(inv(3.6, 4.2, t)) + E.inOut(inv(6.6, 7.2, t));
      lines.forEach((L, k) => {
        const d = k - shift, y = 36 + d * 42;
        const isCur = clamp(1 - Math.abs(d));
        L.el.style.top = y.toFixed(2) + "px";
        L.el.style.fontSize = "20.5px"; L.el.style.fontWeight = 650;
        L.el.style.transform = `scale(${(0.72 + 0.28 * isCur).toFixed(4)})`;
        L.el.style.opacity = d < -0.5 ? Math.max(0, 1 + (d + 0.5) * 1.6).toFixed(3) : d > 1.6 ? 0 : 1;
        const [a, b] = LT[k], n = L.chars.length, prog_ = inv(a, b, t) * n;
        L.chars.forEach((c, j) => {
          const f = clamp(prog_ - j) * 100;
          c.style.backgroundImage = `linear-gradient(90deg, #101114 ${f.toFixed(1)}%, rgba(16,17,20,${(0.24 + 0.08 * isCur).toFixed(2)}) ${f.toFixed(1)}%)`;
        });
      });
    };
  } };

  // ---------------------------------------------------------------- library · 曲库
  SCREENS.library = { w: 390, h: 844, build(root, o) {
    const Lb = C.library;
    root.append(at(h("div", { class: "glow", style: "background:radial-gradient(closest-side, rgba(255,255,255,.85), transparent)" }), -100, -200, 590, 500), statusBar());
    const head = at(h("div", { class: "row", style: "justify-content:space-between" }), 20, 58, 350, 44);
    head.append(h("div", { class: "h-display", style: "font-size:34px;line-height:1" }, Lb.title), h("div", { class: "row", style: "gap:10px" }, h("div", { class: "ibtn gl" }, ic("search")), h("div", { class: "av", style: "width:34px;height:34px;font-size:15px" }, C.room.members[0].mono)));
    const seg = at(h("div", { class: "row", style: "gap:8px" }), 20, 114, 350, 32);
    Lb.segments.forEach((s, i) => seg.append(h("span", { class: "chip " + (i === 0 ? "" : "gl-flat"), style: i === 0 ? "background:var(--text);color:#FFFFFF;font-weight:600;height:32px;border-radius:16px;padding:0 15px" : "height:32px;border-radius:16px;padding:0 15px;color:var(--sub)" }, s)));
    const secHead = (txt, y) => at(h("div", { class: "row", style: "justify-content:space-between" }, h("div", { class: "sec" }, txt), h("div", { class: "row sub", style: "gap:2px;font-size:13px" }, Lb.seeAll, ic("right", 15))), 20, y, 350, 26);
    const s1 = secHead(Lb.forYou, 166);
    const strip = at(h("div", { style: "white-space:nowrap" }), 20, 202, 1200, 220);
    const forYou = Lb.forYouIds.map((id, i) => {
      const tr = T(id), e = h("div", { style: "display:inline-block;vertical-align:top;width:160px;margin-right:12px" }, cover(id, 160, 10, o),
        h("div", { class: "ell", style: "font-size:14px;font-weight:600;margin-top:9px" }, tr.title), h("div", { class: "sub ell", style: "font-size:12px;margin-top:2px" }, tr.artist));
      strip.append(e); return e;
    });
    const eq = eqBars(3, 14); eq.classList.add("on-light"); eq.style.cssText += ";position:absolute;left:12px;top:132px;opacity:0;padding:5px 6px;border-radius:7px;background:rgba(250,249,246,.92);box-shadow:0 2px 8px rgba(16,17,20,.16);height:24px;box-sizing:border-box";
    forYou[0].style.position = "relative"; forYou[0].append(eq);
    const s2 = secHead(Lb.fresh, 432);
    const grid = at(h("div", { style: "display:grid;grid-template-columns:repeat(4,80px);gap:10px" }), 20, 468, 350, 170);
    const fresh = Lb.freshIds.map((id, i) => { const c = cover(id, 80, 8, o); const w = h("div", { style: "position:relative" }, c); if (i < 3) w.append(at(h("span", { class: "badge solid", style: "height:15px;font-size:9px" }, Lb.newBadge), 5, 5)); grid.append(w); return w; });
    const s3 = secHead(Lb.history, 652);
    const hist = at(h("div", { style: "white-space:nowrap" }), 20, 688, 900, 60);
    const hEls = Lb.historyItems.map((it) => { const e = h("div", { class: "gl-flat", style: "display:inline-flex;align-items:center;gap:10px;width:236px;height:60px;border-radius:16px;padding:0 10px;margin-right:10px;vertical-align:top" }, mosaic(it.covers, 42, 8, 2, o), h("div", { style: "min-width:0" }, h("div", { class: "ell", style: "font-size:14px;font-weight:600;max-width:160px" }, it.q), h("div", { class: "sub tnum", style: "font-size:12px;margin-top:2px" }, it.meta))); hist.append(e); return e; });
    root.append(head, seg, s1, strip, s2, grid, s3, hist, tabBar("library"), h("div", { class: "homebar abs" }));
    return (t) => {
      reveal(head, t, 0, 0.5, 8); reveal(seg, t, 0.08, 0.5, 8);
      [s1, s2, s3].forEach((e, i) => reveal(e, t, 0.15 + i * 0.25, 0.5, 8));
      forYou.forEach((e, i) => reveal(e, t, 0.2 + i * 0.08, 0.7, 18));
      fresh.forEach((e, i) => { const u = ramp(t, 0.45 + (i % 4) * 0.07 + Math.floor(i / 4) * 0.12, 1.15 + (i % 4) * 0.07 + Math.floor(i / 4) * 0.12); e.style.opacity = u.toFixed(3); e.style.transform = u < 1 ? `scale(${(0.9 + 0.1 * u).toFixed(4)})` : ""; });
      hEls.forEach((e, i) => { const u = ramp(t, 1.2 + i * 0.1, 1.9 + i * 0.1); e.style.opacity = u.toFixed(3); e.style.transform = `translateX(${((1 - u) * 40).toFixed(2)}px)`; });
      strip.style.transform = `translateX(${(-172 * E.inOut(inv(2.2, 3.6, t))).toFixed(2)}px)`;
      const pl = ramp(t, 3.8, 4.1, "std"); eq.style.opacity = pl.toFixed(3); setEq(eq, t, pl);
    };
  } };

  // ---------------------------------------------------------------- web · 网页播放器
  SCREENS.web = { w: 1440, h: 900, build(root, o) {
    const W = C.web, R = C.radio, playTr = T(C.playing.track), dur = C.playing.dur;
    root.classList.add("web");
    const amb = h("div", { class: "amb", style: "bottom:auto;height:640px;-webkit-mask:linear-gradient(180deg,#000 55%,transparent);mask:linear-gradient(180deg,#000 55%,transparent)" }); const ambImg = h("img", { src: (o.cover || coverURL)(W.mosaic[0]), alt: "", style: "left:10%;top:-60%;width:80%;opacity:.55" }); amb.append(ambImg);
    root.append(amb);
    // sidebar
    const side = h("div", { class: "side abs" });
    side.append(at(h("img", { src: BASE + "../brand/lockup-on-light.svg", style: "height:24px;width:auto" }), 24, 26));
    const sb = at(h("div", { class: "row gl-flat", style: "border-radius:10px;padding:0 12px;gap:9px;color:var(--faint);font-size:13px" }, ic("search", 16), W.search), 16, 72, 216, 38);
    side.append(sb);
    W.nav.forEach((n, i) => side.append(at(h("div", { class: "nav" + (i === 0 ? " on" : "") }, ic(n.icon, 19), n.label), 16, 126 + i * 42, 216)));
    side.append(at(h("div", { style: "background:var(--hair)" }), 24, 262, 200, 1));
    side.append(at(h("div", { class: "row", style: "justify-content:space-between;font-size:12px;font-weight:600;color:var(--faint)" }, W.playlistsTitle, ic("plus", 15)), 28, 280, 192, 18));
    const pls = W.playlists.map((p, i) => { const e = at(h("div", { class: "row", style: `gap:11px;padding:0 12px;border-radius:10px;${p.on ? "background:rgba(16,17,20,.05)" : ""}` }, cover(p.cover, 36, 5, o), h("div", { style: "min-width:0" }, h("div", { class: "ell", style: `font-size:13.5px;font-weight:500;${p.on ? "color:var(--tint-2)" : ""}` }, p.name), h("div", { class: "sub ell", style: "font-size:11.5px;margin-top:1px" }, p.sub))), 16, 308 + i * 52, 216, 48); side.append(e); return e; });
    root.append(side);
    // main
    const M = at(h("div"), 248, 0, 872, 816);
    const crumbs = at(h("div", { class: "row", style: "gap:10px" }), 32, 20, 600, 32);
    crumbs.append(h("div", { class: "ibtn gl-flat", style: "width:32px;height:32px" }, ic("left", 17)), h("div", { class: "ibtn gl-flat faint", style: "width:32px;height:32px" }, ic("right", 17)), h("div", { class: "sub", style: "font-size:13px;margin-left:6px" }, W.crumb[0], h("span", { class: "faint" }, "  /  "), h("span", { style: "color:var(--text)" }, W.crumb[1])));
    const me = at(h("div", { class: "av", style: "width:32px;height:32px;font-size:14px" }, C.room.members[0].mono), 808, 20);
    const mz = at(h("div", { style: "display:grid;grid-template-columns:repeat(3,88px);gap:4px;border-radius:14px;overflow:hidden;box-shadow:0 26px 54px rgba(16,17,20,.14),0 4px 12px rgba(16,17,20,.06)" }), 32, 76, 272, 272);
    const tiles = W.mosaic.map((id) => { const c = cover(id, 88, 0, o); mz.append(c); return c; });
    const hx = 336;
    const kick_ = at(h("div", { class: "kicker", style: "font-size:12px" }, W.kicker), hx, 96);
    const ttl = at(h("div", { class: "h-display", style: "font-size:62px;line-height:1.1;letter-spacing:-.02em" }, W.title), hx, 118);
    const sub = at(h("div", { class: "sub", style: "font-size:15px" }, W.sub), hx, 198);
    const meta = at(h("div", { class: "row tnum", style: "gap:10px;font-size:14px;font-weight:500" }), hx, 230, 520, 22);
    W.meta.forEach((m, i) => { if (i) meta.append(h("span", { class: "faint" }, "·")); meta.append(h("span", {}, m)); });
    meta.append(badge(C.badges.hires, true));
    const chips = at(h("div", { class: "row", style: "gap:8px" }), hx, 264, 520, 28);
    const chipEls = R.moods.map((m) => { const e = h("span", { class: "chip gl-flat" }, h("i", { class: "d" }), m); chips.append(e); return e; });
    const btns = at(h("div", { class: "row", style: "gap:10px" }), hx, 310, 520, 44);
    const pIc = ic("play", 20), paIc = ic("pause", 20), pLab = h("span", {}, W.playLabel);
    const playBtn = h("div", { class: "play", style: "width:auto;height:44px;border-radius:22px;padding:0 22px 0 18px;gap:8px;font-size:15px;font-weight:600" }, pIc, paIc, pLab);
    btns.append(playBtn, h("div", { class: "ibtn gl-flat", style: "width:44px;height:44px;border-radius:22px" }, ic("shuffle")), h("div", { class: "ibtn gl-flat", style: "width:44px;height:44px;border-radius:22px" }, ic("heartF")), h("div", { class: "ibtn gl-flat", style: "width:44px;height:44px;border-radius:22px" }, ic("more")));
    // table
    const TX = 32, TW = 808, cols = [[0, 36], [36, 330], [366, 170], [536, 70], [606, 110], [716, 92]];
    const thead = at(h("div"), TX, 384, TW, 30);
    W.cols.forEach((c, i) => thead.append(at(h("div", { class: "th", style: i === 5 ? "text-align:right" : i === 0 ? "text-align:center" : "" }, c), cols[i][0] + (i === 1 ? 12 : 0), 8, cols[i][1] - (i === 5 ? 16 : 0))));
    thead.append(at(h("div", { style: "background:var(--hair)" }), 0, 29, TW, 1));
    const body = at(h("div"), TX, 420, TW, 400);
    const rows = W.rows.map((r, i) => {
      const tr = T(r.id), row = h("div", { class: "tr" }); row.style.top = i * 56 + "px";
      const num = h("div", { class: "tnum sub", style: "font-size:13px;text-align:center" }, String(i + 1));
      const eq = eqBars(3, 13); eq.classList.add("on-light"); eq.style.cssText += ";position:absolute;left:12px;top:20px;opacity:0";
      const cell = (x, w, ...k) => at(h("div", { style: "display:flex;align-items:center;height:54px" }, ...k), x, 0, w, 54);
      const ttl_ = h("div", { class: "ell", style: "font-size:14.5px;font-weight:500" }, tr.title);
      row.append(cell(0, 36, h("div", { style: "width:36px" }, num)), eq,
        cell(48, 318, cover(r.id, 40, 6, o), h("div", { style: "margin-left:12px;min-width:0" }, ttl_, h("div", { class: "sub ell", style: "font-size:12.5px;margin-top:2px" }, tr.artist))),
        cell(366, 170, ...r.moods.map((m) => h("span", { class: "sub", style: "font-size:12px;margin-right:6px;padding:3px 8px;border-radius:6px;background:rgba(16,17,20,.05)" }, m))),
        cell(536, 70, h("span", { class: "tnum sub", style: "font-size:13px" }, String(tr.bpm))),
        cell(606, 110, badge(tr.hires ? C.badges.hires : C.badges.lossless, tr.hires)),
        cell(716, 76, h("span", { class: "tnum sub", style: "font-size:13px;margin-left:auto" }, fmt(tr.dur))));
      body.append(row); return { row, num, eq, ttl_ };
    });
    M.append(crumbs, me, mz, kick_, ttl, sub, meta, chips, btns, thead, body);
    root.append(M);
    // right panel: now playing + lyrics + up next
    const rp = h("div", { class: "rp abs" });
    rp.append(at(h("div", { class: "row", style: "justify-content:space-between;font-size:13px;font-weight:600" }, W.nowPlaying, h("span", { class: "sub" }, ic("more", 18))), 24, 26, 272, 20));
    const rcv = at(h("div", { style: "border-radius:12px;box-shadow:0 22px 44px rgba(16,17,20,.14),0 4px 12px rgba(16,17,20,.06)" }, cover(C.playing.track, 272, 12, o)), 24, 62);
    const rt = at(h("div", {}, h("div", { style: "font-size:20px;font-weight:700;letter-spacing:-.015em" }, playTr.title), h("div", { class: "sub", style: "font-size:14px;margin-top:3px" }, playTr.artist)), 24, 350, 272);
    const rb = at(h("div", { class: "row", style: "gap:6px" }, badge(C.badges.losslessFull, true), h("span", { class: "badge" }, C.badges.spatial)), 24, 410, 272, 18);
    const rlT = at(h("div", { class: "faint", style: "font-size:11.5px;font-weight:600" }, W.lyricsTitle), 24, 448);
    const songPos = (t) => C.playing.start + 2.2 + t;
    const lyr = lyricColumn(C.lyricsA, { w: 272, hgt: 150, lh: 28, focusY: 50, cur: 16, rest: 14, songPos }); at(lyr.el, 24, 470);
    rp.append(rcv, rt, rb, rlT, lyr.el);
    rp.append(at(h("div", { style: "background:var(--hair)" }), 24, 638, 272, 1), at(h("div", { class: "faint", style: "font-size:11.5px;font-weight:600" }, W.upNext), 24, 654));
    W.nextIds.forEach((id, i) => { const tr = T(id); rp.append(at(h("div", { class: "row" }, cover(id, 40, 6, o), h("div", { style: "min-width:0;flex:1" }, h("div", { class: "ell", style: "font-size:13.5px;font-weight:500" }, tr.title), h("div", { class: "sub ell", style: "font-size:12px;margin-top:1px" }, tr.artist)), h("div", { class: "tnum faint", style: "font-size:12px" }, fmt(tr.dur))), 24, 680 + i * 54, 272, 44)); });
    root.append(rp);
    // player bar
    const bar = h("div", { class: "bar abs" });
    bar.append(at(h("div", { class: "row" }, cover(C.playing.track, 52, 7, o), h("div", { style: "min-width:0" }, h("div", { style: "font-size:14px;font-weight:600" }, playTr.title), h("div", { class: "sub", style: "font-size:12.5px;margin-top:2px" }, playTr.artist)), h("div", { style: "color:var(--text);margin-left:8px" }, ic("heartF", 18))), 16, 16, 300, 52));
    const ctr = at(h("div", { class: "row", style: "justify-content:center;gap:22px" }), 520, 12, 400, 36);
    const bPl = ic("play", 17), bPa = ic("pause", 17), bPlay = h("div", { class: "play ink", style: "width:36px;height:36px" }, bPl, bPa);
    ctr.append(h("div", { style: "color:var(--tint)" }, ic("shuffle", 18)), ic("prev", 20), bPlay, ic("next", 20), h("div", { class: "sub" }, ic("repeat", 18)));
    const bwv = waveform(playTr.id + 11, 110, 480, 20, 2.2); at(bwv.el, 480, 54);
    const bA = at(h("div", { class: "tnum sub", style: "font-size:11.5px;text-align:right" }), 418, 57, 52), bB = at(h("div", { class: "tnum sub", style: "font-size:11.5px" }), 972, 57, 52);
    const right = at(h("div", { class: "row", style: "gap:16px;justify-content:flex-end" }), 1060, 26, 360, 32);
    right.append(badge(C.badges.losslessFull, true), h("div", { style: "color:var(--tint)" }, ic("spatial", 19)), h("div", { class: "row sub", style: "gap:8px" }, ic("volume", 18), h("div", { style: "width:84px;height:3px;border-radius:2px;background:rgba(16,17,20,.12)" }, h("div", { style: "width:66%;height:100%;border-radius:2px;background:var(--text)" }))), h("div", { class: "sub" }, ic("queue", 18)));
    bar.append(ctr, bwv.el, bA, bB, right);
    root.append(bar);
    return (t) => {
      tiles.forEach((c, i) => { const u = ramp(t, 0.05 * i, 0.05 * i + 0.8); c.style.opacity = u.toFixed(3); c.style.transform = u < 1 ? `scale(${(0.9 + 0.1 * u).toFixed(4)})` : ""; });
      ambImg.style.opacity = (0.55 * ramp(t, 0, 1.4, "inOut")).toFixed(3);
      [kick_, ttl, sub, meta, chips, btns].forEach((e, i) => reveal(e, t, 0.25 + i * 0.08, 0.65, 14));
      chipEls.forEach((e, i) => reveal(e, t, 0.65 + i * 0.06, 0.5, 6));
      reveal(thead, t, 0.8, 0.5, 6);
      rows.forEach((r, i) => {
        reveal(r.row, t, 0.9 + i * 0.18, 0.55, 10);
        if (i === 0) {
          const cu = ramp(t, 2.8, 3.1, "std");
          r.row.classList.toggle("cur", cu > 0.5); r.num.style.opacity = (1 - cu).toFixed(3); r.eq.style.opacity = cu.toFixed(3); setEq(r.eq, t, cu);
          r.ttl_.style.color = cu > 0.5 ? "var(--tint-2)" : "";
        }
      });
      pIc.style.display = t < 2.8 ? "" : "none"; paIc.style.display = t < 2.8 ? "none" : ""; pLab.textContent = t < 2.8 ? W.playLabel : W.pauseLabel; bPl.style.display = t < 2.8 ? "" : "none"; bPa.style.display = t < 2.8 ? "none" : "";
      pls.forEach((e, i) => reveal(e, t, 0.1 + i * 0.04, 0.5, 6));
      reveal(rcv, t, 0.3, 0.7, 14); reveal(rt, t, 0.4, 0.6, 10); reveal(rb, t, 0.45, 0.6, 10); reveal(lyr.el, t, 0.5, 0.6, 10);
      const p = songPos(t), frac = p / dur;
      lyr.set(t); bwv.set(frac, t); bA.textContent = fmt(p); bB.textContent = fmt(dur);
    };
  } };

  // =====================================================================================================
  function xhrJSON(url) {
    return new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open("GET", url); x.overrideMimeType("application/json"); x.onload = () => { try { res(JSON.parse(x.responseText)); } catch (e) { rej(e); } }; x.onerror = () => rej(new Error("cannot load " + url)); x.send(); });
  }
  function addCSS(href) { if ([...document.styleSheets].some((s) => s.href === href) || document.querySelector(`link[href="${href}"]`)) return; document.head.append(h("link", { rel: "stylesheet", href })); }
  const fontCSS = BASE + "../fonts/fonts.css", uiCSS = BASE + "ui.css";
  addCSS(fontCSS); addCSS(uiCSS);
  const ready = (async () => {
    // ?content=content.en.json picks another language file (same keys); its coverText overrides track titles/artists by cover id
    const CONTENT = new URLSearchParams(location.search).get("content") || "content.json";
    [C, COV] = await Promise.all([xhrJSON(BASE + CONTENT), xhrJSON(BASE + "../covers/covers.json")]);
    if (C.coverText) COV = { ...COV, covers: COV.covers.map((c) => C.coverText[c.id] ? { ...c, ...C.coverText[c.id] } : c) };
    API.content = C; API.covers = COV;
    await Promise.all(['500 16px "Inter"', '600 16px "Noto Sans SC"', '750 30px "Inter"', '750 30px "Noto Sans SC"'].map((f) => document.fonts.load(f, "Aa 雨夜回家此刻电台").catch(() => {})));
    // decode every cover once so the first set() of any screen is complete
    await Promise.all(COV.covers.map((c) => new Promise((r) => { const i = new Image(); i.onload = i.onerror = () => r(); i.src = coverURL(c.id); })));
    await document.fonts.ready;
  })();
  function make(id, opts = {}) {
    const S = SCREENS[id]; if (!S) throw new Error("unknown screen " + id);
    if (!C) throw new Error("ProductUI.make before ready");
    const el = h("div", { class: "tn " + (S.w === 390 ? "phone" : "web") + " tn-" + id, lang: C.lang });
    el.style.width = S.w + "px"; el.style.height = S.h + "px";
    if (opts.radius === null) el.classList.add("flat"); else if (opts.radius != null) el.style.borderRadius = opts.radius + "px";
    const set = S.build(el, opts);
    set(0);
    return { el, w: S.w, h: S.h, set };
  }
  const API = { ready, make, ids: Object.keys(SCREENS), content: null, covers: null };
  window.ProductUI = API;
})();
