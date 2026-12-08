// Product Launch Film kit · engine: easing, keyframe tracks, cameras, small DOM helpers.
// Everything is a pure function of time t (seconds) so any frame renders on its own (render.mjs calls __seek(t)).
(function () {
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, u) => a + (b - a) * u;
  const inv = (a, b, x) => clamp((x - a) / (b - a));

  // cubic-bezier solver (same curves as CSS)
  function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const sx = (t) => ((ax * t + bx) * t + cx) * t, sy = (t) => ((ay * t + by) * t + cy) * t;
    const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
      if (x <= 0) return 0; if (x >= 1) return 1;
      let t = x;
      for (let i = 0; i < 8; i++) { const e = sx(t) - x; const d = dx(t); if (Math.abs(e) < 1e-6 || Math.abs(d) < 1e-6) break; t -= e / d; }
      let lo = 0, hi = 1; for (let i = 0; i < 20 && Math.abs(sx(t) - x) > 1e-6; i++) { if (sx(t) < x) lo = t; else hi = t; t = (lo + hi) / 2; }
      return sy(t);
    };
  }
  const E = {
    linear: (x) => x,
    out: bezier(0.16, 1, 0.3, 1),        // flowith.io reveal curve
    std: bezier(0.2, 0.8, 0.2, 1),       // flowith.io UI curve
    inOut: bezier(0.65, 0, 0.35, 1),
    cam: bezier(0.55, 0, 0.15, 1),       // Screen Studio-like: gentle start, long settle
    whip: bezier(0.7, 0, 0.1, 1),
    in: bezier(0.5, 0, 0.75, 0),
    spring: bezier(0.2, 0, 0, 1),        // better-motion stand-in for a no-bounce spring
    back: (x) => { const c = 1.7; x = clamp(x); return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); },
  };

  // track(t, [[t0, v0, ease?], [t1, v1, ease?], ...]) — ease on a key shapes the segment that ends at it
  function track(t, keys) {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      const [t1, v1, e] = keys[i];
      if (t <= t1) {
        const [t0, v0] = keys[i - 1];
        const u = (E[e] || e || E.inOut)(inv(t0, t1, t));
        return Array.isArray(v0) ? v0.map((a, k) => lerp(a, v1[k], u)) : lerp(v0, v1, u);
      }
    }
    return keys[keys.length - 1][1];
  }
  // tween helper for a single ramp. SOFT.v widens every ramp by v (half each side): the director raises it while the
  // canvas rewinds, so a fade that the fast rewind would squeeze into one or two frames still spans several.
  const SOFT = { v: 0 };
  // It also blends the ease toward linear: an expo-out played backwards would otherwise drop most of its change into
  // its last frames.
  const ramp = (t, t0, t1, e = "out") => {
    const s = SOFT.v, u = inv(t0 - s * 0.5, t1 + s * 0.5, t), v = (E[e] || e)(u);
    return s > 0 ? v + (u - v) * Math.min(1, s) : v;
  };

  // camera keys [t, cx, cy, zoom, ease]: zoom interpolated in log space, centre so the motion reads as one move
  function camAt(t, keys) {
    if (t <= keys[0][0]) return { x: keys[0][1], y: keys[0][2], z: keys[0][3] };
    for (let i = 1; i < keys.length; i++) {
      const k1 = keys[i];
      if (t <= k1[0]) {
        const k0 = keys[i - 1];
        const u = (E[k1[4]] || k1[4] || E.cam)(inv(k0[0], k1[0], t));
        const z0 = Math.log(k0[3]), z1 = Math.log(k1[3]);
        const z = Math.exp(lerp(z0, z1, u));
        // keep the centre moving proportionally to screen distance (zoom-aware)
        let w = u;
        if (Math.abs(z1 - z0) > 1e-4) { const a = 1 / k0[3], b = 1 / z; const c = 1 / k1[3]; w = (a - b) / (a - c); }
        w = clamp(Number.isFinite(w) ? w : u);
        return { x: lerp(k0[1], k1[1], w), y: lerp(k0[2], k1[2], w), z };
      }
    }
    const k = keys[keys.length - 1]; return { x: k[1], y: k[2], z: k[3] };
  }

  // deterministic noise
  function hash(n) { n = Math.sin(n * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); }

  // DOM
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") el.className = v; else if (k === "style") el.style.cssText = v; else if (k === "html") el.innerHTML = v; else el.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null) el.append(c.nodeType ? c : document.createTextNode(c));
    return el;
  }
  let ICONS = {};
  function icon(name, cls = "i") {
    const d = ICONS[name]; if (!d) return h("span");
    const ns = "http://www.w3.org/2000/svg";
    const s = document.createElementNS(ns, "svg"); s.setAttribute("viewBox", "0 0 256 256"); s.setAttribute("class", cls);
    for (const p of d) { const e = document.createElementNS(ns, "path"); e.setAttribute("d", p); s.append(e); }
    return s;
  }
  const css = (el, o) => { for (const k in o) el.style[k] = o[k]; };
  const show = (el, on) => { el.style.display = on ? "" : "none"; };

  // typing: how many characters are visible at t (typing between t0 and t1, accelerating a little like a person)
  function typed(text, t, t0, t1) {
    const u = inv(t0, t1, t); if (u <= 0) return ""; if (u >= 1) return text;
    return text.slice(0, Math.round(text.length * E.std(u)));
  }

  window.K = { clamp, lerp, inv, bezier, E, track, ramp, SOFT, camAt, hash, h, icon, css, show, typed, setIcons: (o) => (ICONS = o) };
})();
