// Tonnari · generative cover art (fictional catalogue for an example product).
// Deterministic: draw(ctx, size, entry, images) paints the same cover for the same entry every time (seeded RNG,
// seeded gradient noise, no Math.random / Date). Ten styles; every title and artist below is original and fictional.
// Photographic covers use CC0 Poly Haven panoramas (crops in covers/photo/, credits in LICENSES.md §3c).
(function (root) {
  "use strict";
  const TAU = Math.PI * 2;

  // ---------- seeded helpers
  function mulberry32(a) {
    return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function strSeed(s) { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function makeNoise(R) {
    const p = new Uint8Array(512), g = [];
    const perm = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
    for (let i = 0; i < 256; i++) { const a = R() * TAU; g.push([Math.cos(a), Math.sin(a)]); }
    const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    const dot = (h, x, y) => { const q = g[h]; return q[0] * x + q[1] * y; };
    return function (x, y) {
      const X = Math.floor(x), Y = Math.floor(y), xf = x - X, yf = y - Y, xi = X & 255, yi = Y & 255;
      const aa = p[p[xi] + yi], ab = p[p[xi] + yi + 1], ba = p[p[xi + 1] + yi], bb = p[p[xi + 1] + yi + 1];
      const u = fade(xf), v = fade(yf);
      const x1 = dot(aa, xf, yf) + u * (dot(ba, xf - 1, yf) - dot(aa, xf, yf));
      const x2 = dot(ab, xf, yf - 1) + u * (dot(bb, xf - 1, yf - 1) - dot(ab, xf, yf - 1));
      return (x1 + v * (x2 - x1)) * 1.42;
    };
  }
  const fbm = (n, x, y, o = 4) => { let s = 0, a = 0.5, f = 1, t = 0; for (let i = 0; i < o; i++) { s += a * n(x * f, y * f); t += a; a *= 0.5; f *= 2.03; } return s / t; };
  const hex = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgba = (c, a) => { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})`; };
  const lum = (c) => { const [r, g, b] = hex(c).map((v) => v / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const mix = (a, b, u) => { const A = hex(a), B = hex(b); return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * u).toString(16).padStart(2, "0")).join(""); };
  const pick = (R, arr) => arr[Math.floor(R() * arr.length)];

  // ---------- palettes [ground, accent, ink/contrast, second accent]
  const PALETTES = {
    vermilion: ["#EFE7D8", "#E04A2A", "#16161A", "#E8B23A"],
    cobalt: ["#E9E1D0", "#2C46D6", "#121318", "#F08A5D"],
    nightAmber: ["#0D1630", "#F2A541", "#E9E4D8", "#3C4E8C"],
    dusk: ["#251D3A", "#E58F6B", "#F4C9A1", "#7A5A8E"],
    ochreTeal: ["#F0E8D9", "#D69A2D", "#1F4D59", "#B7462F"],
    rose: ["#F3E7E2", "#D99A9A", "#6B1E2A", "#2A2224"],
    sage: ["#E7E6DC", "#8DA28A", "#2D3A33", "#C6703F"],
    lilac: ["#1F1C26", "#B4A6E0", "#EDE9F6", "#5E4E9C"],
    orangeNavy: ["#F4ECE0", "#EE6A2C", "#1B2A66", "#E9B8A0"],
    lemon: ["#17171B", "#E8D04A", "#F3F0E6", "#6C6A62"],
    clay: ["#2A1D19", "#C25E40", "#E8D3BF", "#8A3B2A"],
    steel: ["#1B2027", "#8FA3B8", "#E4E8EC", "#4A5B70"],
    plumGold: ["#3A1733", "#D8A657", "#F1E6D8", "#8C3B6E"],
    redBlack: ["#0D0D0E", "#B3191F", "#E9E2D6", "#4B4B4F"],
    forestPeach: ["#1D3329", "#F2B49B", "#EEE6DA", "#5F8A6E"],
    ultra: ["#0B0D2A", "#3340FF", "#C3C8FF", "#F2F1EE"],
    sand: ["#E6D7BE", "#A5643A", "#2B2420", "#D9B88A"],
    inkPaper: ["#F1EEE6", "#1E2A78", "#16171D", "#9AA8D8"],
    coral: ["#F2E4D4", "#E8755A", "#2F6F7A", "#F4C77A"],
    midnight: ["#120F24", "#6D5BD0", "#F0E6EA", "#E07A8F"],
    olive: ["#2C2A1A", "#C9A23A", "#E7DFC8", "#7A7B3C"],
    glacier: ["#DDE3E6", "#2F3E52", "#16191E", "#8098B0"],
  };

  // ---------- catalogue: 64 original tracks (title, artist, style, palette[, photo])
  const C = (title, artist, style, pal, photo, rain) => ({ title, artist, style, pal, photo, rain: !!rain });
  const CATALOG = [
    C("雨刷器的节拍", "低空信号", "photo", "nightAmber", "rooftop_night", true),
    C("Sodium Ballad", "Juniper Static", "halftone", "nightAmber"),
    C("夜车 03:12", "南方慢车", "type", "redBlack"),
    C("Glass Motorway", "Halvard Lune", "flow", "ultra"),
    C("隧道尽头有光", "霓虹以北", "opart", "lemon"),
    C("Slow Rain, Fast Hearts", "Kestrel Avenue", "grain", "dusk"),
    C("后视镜里的城市", "沈一苇", "photo", "dusk", "sunset_jhbcentral"),
    C("Static 97.4", "盐湖电台", "swiss", "vermilion"),
    C("潮湿的柏油路", "白噪公寓", "topo", "steel"),
    C("Blue Hour Exit", "Sora Vell", "photo", "steel", "aarfontein_dawn_2"),
    C("环线上的月亮", "北纬三十一度", "bauhaus", "ochreTeal"),
    C("Lantern Mile", "Paper Moth", "minimal", "clay"),
    C("四十二条未读", "午夜洗衣房", "type", "lilac"),
    C("Paper Planetarium", "Ostra Bloom", "bauhaus", "cobalt"),
    C("北站以北", "渡口", "photo", "sage", "misty_pines"),
    C("Low Tide Transmission", "Tide & Tally", "halftone", "coral"),
    C("晚风过境", "季风小组", "grain", "forestPeach"),
    C("Summer on Tape No. 2", "Lio Marrant", "swiss", "orangeNavy"),
    C("灰鹭飞过高架桥", "灰鹭", "topo", "sand"),
    C("Velvet Interference", "Marlow Kite", "opart", "plumGold"),
    C("青砖巷的雨", "青砖巷", "photo", "lilac", "kloppenheim_04", true),
    C("Night Swim at Pier 9", "Ilse Varga", "flow", "midnight"),
    C("慢速岛屿", "慢速岛屿", "minimal", "sage"),
    C("Neon Is a Weather", "Auren", "halftone", "rose"),
    C("观星指南", "周末天文台", "photo", "ultra", "lakeside_night"),
    C("Undertow Arithmetic", "Noa Ferrante", "swiss", "inkPaper"),
    C("第七个红灯", "低空信号", "bauhaus", "redBlack"),
    C("Polaroid of a Grey Sea", "Kestrel Avenue", "grain", "glacier"),
    C("苔藓与磁带", "林间观测站", "topo", "olive"),
    C("Halfway Home on Line 2", "Halvard Lune", "type", "cobalt"),
    C("凌晨两点的便利店", "午夜洗衣房", "opart", "ultra"),
    C("Monsoon Letters", "季风小组", "photo", "midnight", "qwantani_dusk_2"),
    C("远光灯请调低一点", "霓虹以北", "flow", "nightAmber"),
    C("Orbit of Small Things", "Ostra Bloom", "minimal", "orangeNavy"),
    C("旧城区地图", "沈一苇", "topo", "clay"),
    C("Fog Index", "Juniper Static", "grain", "steel"),
    C("收音机里的海", "盐湖电台", "photo", "coral", "the_sky_is_on_fire"),
    C("Cassette Weather", "Paper Moth", "bauhaus", "sand"),
    C("二十四小时营业", "白噪公寓", "swiss", "lemon"),
    C("Long Exposure, 4 AM", "Sora Vell", "flow", "dusk"),
    C("雨停之前", "渡口", "type", "steel"),
    C("Driftwood Choir", "Tide & Tally", "halftone", "sage"),
    C("西行公路", "北纬三十一度", "photo", "sand", "goegap_road"),
    C("Lullaby for a Weather Satellite", "Auren", "opart", "midnight"),
    C("车窗起雾", "南方慢车", "grain", "lilac"),
    C("Mercury Lanes", "Marlow Kite", "swiss", "cobalt"),
    C("小雨转中雨", "青砖巷", "topo", "inkPaper"),
    C("Quiet Engines, Wet Roads", "Lio Marrant", "photo", "nightAmber", "rogland_moonlit_night"),
    C("晚安，高速公路", "低空信号", "type", "ultra"),
    C("Silver Ferry", "Ilse Varga", "minimal", "glacier"),
    C("积水里的霓虹", "灰鹭", "halftone", "plumGold"),
    C("Tape Hiss Romance", "Noa Ferrante", "bauhaus", "rose"),
    C("城市是一座钟", "林间观测站", "photo", "olive", "misty_dawn"),
    C("Lowland Radar", "Halvard Lune", "topo", "forestPeach"),
    C("回家的第三条路", "慢速岛屿", "flow", "sand"),
    C("Sundown Protocol", "Kestrel Avenue", "opart", "vermilion"),
    C("一盏一盏", "周末天文台", "grain", "nightAmber"),
    C("Warm Circuitry", "Juniper Static", "swiss", "clay"),
    C("等一个绿灯", "霓虹以北", "minimal", "redBlack"),
    C("Canyon, After Hours", "Tide & Tally", "photo", "rose", "glasshouse_sunset"),
    C("月台广播", "渡口", "halftone", "inkPaper"),
    C("Machines That Hum in Rain", "Ostra Bloom", "type", "orangeNavy"),
    C("夜行的猫", "沈一苇", "bauhaus", "midnight"),
    C("Credits Roll on the Expressway", "Sora Vell", "flow", "coral"),
  ].map((e, i) => {
    const R = mulberry32(strSeed(e.title + "|" + e.artist));
    // track facts (deterministic): duration 2:48–5:12, tempo 68–104 BPM, ~1 in 3 tracks Hi-Res 24/192
    return { id: i, ...e, seed: strSeed(e.title + e.artist + i), dur: 168 + Math.floor(R() * 144), bpm: 68 + Math.floor(R() * 37), hires: R() < 0.4 };
  });

  // ---------- type helpers
  const SANS = '"Inter", "Noto Sans SC", sans-serif', SERIF = '"Instrument Serif", "Noto Serif SC", serif', SERIF_SC = '"Noto Serif SC", "Instrument Serif", serif';
  const hasCJK = (s) => /[㐀-鿿]/.test(s);
  function text(ctx, s, x, y, o = {}) {
    ctx.save();
    ctx.font = `${o.style || ""} ${o.weight || 500} ${o.size}px ${o.family || SANS}`;
    ctx.fillStyle = o.color || "#fff"; ctx.textAlign = o.align || "left"; ctx.textBaseline = o.base || "alphabetic";
    ctx.letterSpacing = (o.track || 0) + "px";
    if (o.alpha != null) ctx.globalAlpha = o.alpha;
    ctx.fillText(s, x, y); ctx.restore();
  }
  // wrap a title into lines that fit width w (Latin by words, CJK by characters; never start a line with punctuation)
  function wrap(ctx, s, w, font) {
    ctx.save(); ctx.font = font; const out = []; let line = "";
    const tokens = hasCJK(s) ? Array.from(s) : s.split(/(\s+)/).filter((x) => x.length);
    for (const tk of tokens) {
      const test = line + tk;
      if (ctx.measureText(test.trim()).width > w && line.trim() && !/^[，。、：；！？,.:;!?)\]」』]/.test(tk)) { out.push(line.trim()); line = tk.trimStart(); }
      else line = test;
    }
    if (line.trim()) out.push(line.trim());
    ctx.restore(); return out;
  }
  function grain(ctx, S, R, amt = 14, mono = true) {
    const img = ctx.getImageData(0, 0, S, S), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (R() + R() + R() - 1.5) * amt;
      if (mono) { d[i] += n; d[i + 1] += n; d[i + 2] += n; }
      else { d[i] += n * (0.8 + R() * 0.4); d[i + 1] += n; d[i + 2] += n * (0.8 + R() * 0.4); }
    }
    ctx.putImageData(img, 0, 0);
  }
  function vignette(ctx, S, a = 0.45, col = "0,0,0") {
    const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.25, S / 2, S / 2, S * 0.75);
    g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(1, `rgba(${col},${a})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  }
  // rain on glass: blurred city lights, fine streaks and a few lit droplets
  function rain(ctx, S, R) {
    ctx.save(); ctx.filter = `blur(${S * 0.012}px)`; ctx.globalCompositeOperation = "screen";
    for (let i = 0; i < 16; i++) { const warm = R() < 0.7; ctx.fillStyle = warm ? `rgba(255,190,120,${0.12 + R() * 0.2})` : `rgba(120,135,255,${0.12 + R() * 0.18})`; ctx.beginPath(); ctx.arc(R() * S, S * (0.35 + R() * 0.45), S * (0.012 + R() * 0.03), 0, TAU); ctx.fill(); }
    ctx.restore(); ctx.save(); ctx.lineCap = "round";
    for (let i = 0; i < 260; i++) { const x = R() * S, y = R() * S, l = S * (0.012 + R() * 0.05); ctx.strokeStyle = `rgba(235,238,255,${0.04 + R() * 0.1})`; ctx.lineWidth = S * (0.0008 + R() * 0.0016); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - l * 0.18, y + l); ctx.stroke(); }
    for (let i = 0; i < 70; i++) { const x = R() * S, y = R() * S, r = S * (0.002 + R() * 0.006); const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r); g.addColorStop(0, "rgba(255,255,255,.55)"); g.addColorStop(0.6, "rgba(255,255,255,.08)"); g.addColorStop(1, "rgba(0,0,0,.18)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  const catNo = (e) => "TNR " + String(e.id + 101).padStart(3, "0");

  // ---------- styles
  const STYLES = {};

  // 1 Swiss geometric poster: flat colour, one big geometric gesture on a grid, tight sans type
  STYLES.swiss = (ctx, S, R, P, e) => {
    const [bg, a, ink, b] = P; const dark = lum(bg) < 0.4; const fg = dark ? P[2] : ink;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
    const v = Math.floor(R() * 3), m = S * 0.07;
    ctx.strokeStyle = rgba(fg, 0.12); ctx.lineWidth = Math.max(1, S / 512);
    for (let i = 1; i < 6; i++) { const x = Math.round((S / 6) * i) + 0.5; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke(); }
    if (v === 0) {
      ctx.fillStyle = a; ctx.beginPath(); ctx.arc(S * 0.64, S * 0.46, S * 0.34, 0, TAU); ctx.fill();
      ctx.fillStyle = fg; ctx.fillRect(0, S * 0.71, S * 0.8, S * 0.052);
      ctx.fillStyle = b; ctx.beginPath(); ctx.arc(S * 0.23, S * 0.3, S * 0.07, 0, TAU); ctx.fill();
    } else if (v === 1) {
      ctx.save(); ctx.translate(S * 0.55, S * 0.52); ctx.rotate(-Math.PI / 6);
      const L = [0.95, 0.62, 0.8, 0.45, 0.7], cols = [a, fg, b, a, fg];
      L.forEach((l, i) => { ctx.fillStyle = cols[i]; ctx.fillRect(-S * 0.5, -S * 0.2 + i * S * 0.085, S * l, S * 0.055); });
      ctx.restore();
    } else {
      for (let i = 7; i >= 1; i--) { ctx.fillStyle = i % 2 ? a : bg; ctx.beginPath(); ctx.arc(0, S, S * 0.13 * i, -Math.PI / 2, 0); ctx.lineTo(0, S); ctx.fill(); }
      ctx.fillStyle = fg; ctx.fillRect(S * 0.66, S * 0.5, S * 0.2, S * 0.2);
      ctx.fillStyle = b; ctx.beginPath(); ctx.arc(S * 0.76, S * 0.6, S * 0.06, 0, TAU); ctx.fill();
    }
    const f = `700 ${S * 0.072}px ${SANS}`, lines = wrap(ctx, e.title, S * 0.7, f).slice(0, 2);
    text(ctx, e.artist.toUpperCase(), m, m + S * 0.02, { size: S * 0.03, weight: 600, color: fg, track: S * 0.004 });
    lines.forEach((l, i) => text(ctx, l, m, m + S * 0.1 + i * S * 0.078, { size: S * 0.072, weight: 700, color: fg, track: -S * 0.002 }));
    text(ctx, catNo(e), S - m, S - m * 0.7, { size: S * 0.024, weight: 600, color: fg, align: "right", track: S * 0.003 });
    grain(ctx, S, R, 7);
  };

  // 2 Halftone / risograph: two spot inks as rotated dot screens, slight misregistration, paper grain
  STYLES.halftone = (ctx, S, R, P, e) => {
    const [bg, a, ink, b] = P; const dark = lum(bg) < 0.4;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
    const n = makeNoise(R);
    const cx = S * (0.3 + R() * 0.4), cy = S * (0.32 + R() * 0.25), rr = S * (0.22 + R() * 0.1);
    const f1 = (x, y) => { const d = Math.hypot(x - cx, y - cy) / rr; return Math.max(0, Math.min(1, 1.15 - d * d * 0.9)) * 0.95; };
    const f2 = (x, y) => { const h = (y / S - 0.55) * 2.2 + fbm(n, x / S * 2, y / S * 2) * 0.7; return Math.max(0, Math.min(1, h)); };
    const screen = (fn, col, ang, step, off) => {
      ctx.save(); ctx.fillStyle = col; ctx.globalCompositeOperation = dark ? "screen" : "multiply";
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (let u = -S; u < S * 2; u += step) for (let v = -S; v < S * 2; v += step) {
        const x = S / 2 + (u - S / 2) * ca - (v - S / 2) * sa + off, y = S / 2 + (u - S / 2) * sa + (v - S / 2) * ca + off * 0.6;
        if (x < -step || y < -step || x > S + step || y > S + step) continue;
        const val = fn(x, y); if (val < 0.02) continue;
        ctx.beginPath(); ctx.arc(x, y, step * 0.62 * Math.sqrt(val), 0, TAU); ctx.fill();
      }
      ctx.restore();
    };
    const step = S / (46 + Math.floor(R() * 14));
    screen(f2, b, Math.PI / 12, step, 0);
    screen(f1, a, Math.PI / 4, step, S * 0.006);
    const fg = dark ? P[2] : ink, m = S * 0.07;
    text(ctx, e.title, m, S - m - S * 0.045, { size: S * 0.05, weight: 600, color: fg, track: -S * 0.001 });
    text(ctx, e.artist, m, S - m, { size: S * 0.032, weight: 400, color: fg, alpha: 0.8 });
    grain(ctx, S, R, 18);
  };

  // 3 Bauhaus: a grid of primitives (quarter circles, half circles, squares) in a muted palette
  STYLES.bauhaus = (ctx, S, R, P, e) => {
    const [bg, a, ink, b] = P; const dark = lum(bg) < 0.4; const fg = dark ? P[2] : ink;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
    const N = R() < 0.5 ? 3 : 4, band = S * 0.2, cs = (S - band) / N, ox = (S - cs * N) / 2;
    const cols = [a, b, fg, bg];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = ox + i * cs, y = j * cs, k = Math.floor(R() * 6), c1 = pick(R, cols), c2 = pick(R, cols.filter((c) => c !== c1));
      ctx.fillStyle = c2; if (R() < 0.45) ctx.fillRect(x, y, cs + 0.5, cs + 0.5);
      ctx.fillStyle = c1; ctx.beginPath();
      if (k === 0) { const cx = x + (R() < 0.5 ? 0 : cs), cy = y + (R() < 0.5 ? 0 : cs); ctx.moveTo(cx, cy); ctx.arc(cx, cy, cs, 0, TAU); ctx.save(); ctx.clip(new Path2D(`M${x} ${y}h${cs}v${cs}h${-cs}z`)); ctx.fill(); ctx.restore(); continue; }
      if (k === 1) { const r = Math.floor(R() * 4) * Math.PI / 2; ctx.save(); ctx.translate(x + cs / 2, y + cs / 2); ctx.rotate(r); ctx.arc(0, cs / 2, cs / 2, Math.PI, 0); ctx.fill(); ctx.restore(); continue; }
      if (k === 2) { ctx.arc(x + cs / 2, y + cs / 2, cs * 0.4, 0, TAU); ctx.fill(); continue; }
      if (k === 3) { ctx.fillRect(x + cs * 0.18, y + cs * 0.18, cs * 0.64, cs * 0.64); continue; }
      if (k === 4) { ctx.moveTo(x, y + cs); ctx.lineTo(x + cs, y + cs); ctx.lineTo(x + (R() < 0.5 ? 0 : cs), y); ctx.fill(); continue; }
    }
    ctx.fillStyle = fg; ctx.fillRect(0, S - band, S, band);
    const tc = bg; const m = S * 0.06;
    text(ctx, e.title, m, S - band + band * 0.46, { size: S * 0.052, weight: 700, color: tc, track: -S * 0.001 });
    text(ctx, e.artist, m, S - band + band * 0.78, { size: S * 0.03, weight: 500, color: tc, alpha: 0.75 });
    text(ctx, catNo(e), S - m, S - band + band * 0.78, { size: S * 0.024, weight: 600, color: tc, alpha: 0.6, align: "right" });
    grain(ctx, S, R, 8);
  };

  // 4 Flow field: thousands of thin curves following seeded noise
  STYLES.flow = (ctx, S, R, P, e) => {
    const dark = lum(P[0]) < 0.4; const bg = dark ? P[0] : P[0];
    ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
    const n = makeNoise(R), sc = 1.6 + R() * 1.4, twist = 1.2 + R() * 1.6, cols = [P[1], P[3], P[2]];
    ctx.lineCap = "round";
    const count = Math.floor(S * 1.9);
    for (let i = 0; i < count; i++) {
      let x = R() * S, y = R() * S; const c = cols[Math.floor((fbm(n, x / S + 7, y / S + 3, 2) * 0.5 + 0.5) * 2.999) % 3] || cols[0];
      ctx.strokeStyle = rgba(c, dark ? 0.55 : 0.7); ctx.lineWidth = S * (0.0015 + R() * 0.0022);
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 46; k++) { const a = fbm(n, (x / S) * sc, (y / S) * sc, 3) * TAU * twist; x += Math.cos(a) * S * 0.006; y += Math.sin(a) * S * 0.006; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    if (dark) vignette(ctx, S, 0.55);
    const band = ctx.createLinearGradient(0, S * 0.68, 0, S); band.addColorStop(0, rgba(bg, 0)); band.addColorStop(0.55, rgba(bg, 0.86)); band.addColorStop(1, rgba(bg, 0.94));
    ctx.fillStyle = band; ctx.fillRect(0, S * 0.68, S, S * 0.32);
    const fg = dark ? P[2] : P[2];
    text(ctx, e.title, S / 2, S * 0.86, { size: S * 0.064, weight: 400, family: SERIF, style: "italic", color: fg, align: "center" });
    text(ctx, e.artist.toUpperCase(), S / 2, S * 0.92, { size: S * 0.025, weight: 600, color: fg, align: "center", track: S * 0.006, alpha: 0.8 });
    grain(ctx, S, R, 9);
  };

  // 5 Typographic: the title as the image, oversized serif, cropped by the edge
  STYLES.type = (ctx, S, R, P, e) => {
    const [bg, a, ink, b] = P; const dark = lum(bg) < 0.4;
    const ground = R() < 0.5 ? bg : a, fg = ground === a ? (lum(a) > 0.5 ? P[2] === ink ? ink : "#111" : bg) : (dark ? P[2] : ink);
    ctx.fillStyle = ground; ctx.fillRect(0, 0, S, S);
    const m = S * 0.065;
    if (hasCJK(e.title)) {
      // rows: CJK characters two (or one) per row, Latin/digit runs on their own row; size fits the widest row
      const toks = e.title.replace(/[，,]/g, " ").match(/[\u3400-\u9fff]|[^\u3400-\u9fff\s]+/g);
      const nCJK = toks.filter(hasCJK).length, per = nCJK > 4 ? 2 : 1, rows = [];
      let cur = "";
      for (const tk of toks) {
        if (!hasCJK(tk)) { if (cur) rows.push(cur); rows.push(tk); cur = ""; continue; }
        cur += tk; if (Array.from(cur).length >= per) { rows.push(cur); cur = ""; }
      }
      if (cur) rows.push(cur);
      ctx.save(); ctx.font = `700 100px ${SERIF_SC}`;
      const wmax = Math.max(...rows.map((r) => ctx.measureText(r).width)) / 100;
      const size = Math.min(S * 0.84 / rows.length, (S * 0.8) / wmax);
      ctx.font = `700 ${size}px ${SERIF_SC}`; ctx.fillStyle = fg; ctx.textBaseline = "top";
      rows.forEach((r, i) => ctx.fillText(r, m * 0.8, m * 0.6 + i * size * 0.98));
      ctx.restore();
    } else {
      const words = e.title.split(" "), size = S * (words.length > 3 ? 0.21 : 0.27);
      ctx.save(); ctx.font = `400 ${size}px ${SERIF}`; ctx.fillStyle = fg; ctx.textBaseline = "alphabetic"; ctx.letterSpacing = -size * 0.02 + "px";
      words.slice(0, 5).forEach((w, i) => ctx.fillText(w, m * 0.6 - size * 0.02, size * 0.86 + i * size * 0.84));
      ctx.restore();
    }
    ctx.fillStyle = fg; ctx.fillRect(m, S - m - S * 0.075, S - 2 * m, Math.max(1, S * 0.003));
    text(ctx, e.artist, m, S - m, { size: S * 0.032, weight: 600, color: fg });
    text(ctx, catNo(e), S - m, S - m, { size: S * 0.026, weight: 500, color: fg, align: "right", alpha: 0.7 });
    ctx.fillStyle = b; ctx.beginPath(); ctx.arc(S - m - S * 0.03, m + S * 0.03, S * 0.03, 0, TAU); ctx.fill();
    grain(ctx, S, R, 9);
  };

  // 6 Grain + soft shapes: blurred colour fields under heavy film grain
  STYLES.grain = (ctx, S, R, P, e) => {
    const [bg] = P; const dark = lum(bg) < 0.4;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
    ctx.save(); ctx.filter = `blur(${S * 0.07}px)`;
    const cols = [P[1], P[3], P[2], P[1]];
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = rgba(cols[i], i === 2 ? 0.35 : 0.85);
      ctx.beginPath(); ctx.ellipse(S * (0.2 + R() * 0.6), S * (0.2 + R() * 0.6), S * (0.16 + R() * 0.2), S * (0.12 + R() * 0.2), R() * TAU, 0, TAU); ctx.fill();
    }
    ctx.restore();
    if (R() < 0.6) { ctx.strokeStyle = rgba(dark ? P[2] : "#111111", 0.5); ctx.lineWidth = Math.max(1, S * 0.003); ctx.beginPath(); ctx.arc(S * 0.5, S * 0.44, S * 0.2, 0, TAU); ctx.stroke(); }
    grain(ctx, S, R, 30, false);
    const fg = dark ? P[2] : "#16161A", m = S * 0.07;
    text(ctx, e.title, m, S - m - S * 0.042, { size: S * 0.046, weight: 500, color: fg, track: -S * 0.0005 });
    text(ctx, e.artist, m, S - m, { size: S * 0.03, weight: 400, color: fg, alpha: 0.72 });
  };

  // 7 Op-art: warped concentric rings or bent stripes in two colours
  STYLES.opart = (ctx, S, R, P, e) => {
    const [bg, a, ink] = P; const dark = lum(bg) < 0.4;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
    const v = R() < 0.5 ? 0 : 1, k = 3 + Math.floor(R() * 4), amp = 0.04 + R() * 0.05, ph = R() * TAU;
    ctx.fillStyle = a;
    if (v === 0) {
      const cx = S * (0.4 + R() * 0.2), cy = S * (0.4 + R() * 0.2), w = S * 0.034;
      for (let r = S * 1.1; r > w; r -= w * 2) {
        ctx.beginPath();
        for (let i = 0; i <= 180; i++) { const t = (i / 180) * TAU, rr = r * (1 + amp * Math.sin(t * k + ph + r / S * 6)); const x = cx + Math.cos(t) * rr, y = cy + Math.sin(t) * rr; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
        for (let i = 180; i >= 0; i--) { const t = (i / 180) * TAU, rr = (r - w) * (1 + amp * Math.sin(t * k + ph + (r - w) / S * 6)); ctx.lineTo(cx + Math.cos(t) * rr, cy + Math.sin(t) * rr); }
        ctx.fill();
      }
    } else {
      const w = S / 36, cy = S * (0.35 + R() * 0.3), sg = S * (0.12 + R() * 0.1), A = S * (0.08 + R() * 0.08);
      for (let x0 = -S * 0.2; x0 < S * 1.2; x0 += w * 2) {
        ctx.beginPath();
        for (let y = 0; y <= S; y += S / 120) { const d = A * Math.exp(-((y - cy) ** 2) / (2 * sg * sg)); ctx.lineTo(x0 + d * Math.sin(x0 / S * 5 + ph), y); }
        for (let y = S; y >= 0; y -= S / 120) { const d = A * Math.exp(-((y - cy) ** 2) / (2 * sg * sg)); ctx.lineTo(x0 + w + d * Math.sin((x0 + w) / S * 5 + ph) * 1.6, y); }
        ctx.fill();
      }
    }
    const fg = dark ? P[2] : ink, m = S * 0.06, bw = S * 0.5, bh = S * 0.15;
    ctx.fillStyle = bg; ctx.fillRect(m, S - m - bh, bw, bh);
    text(ctx, e.title, m + S * 0.03, S - m - bh + S * 0.068, { size: S * (e.title.length > 18 ? 0.03 : 0.038), weight: 700, color: fg });
    text(ctx, e.artist, m + S * 0.03, S - m - S * 0.034, { size: S * 0.027, weight: 500, color: fg, alpha: 0.75 });
    grain(ctx, S, R, 8);
  };

  // 8 Topographic: contour lines of a seeded height field (marching squares)
  STYLES.topo = (ctx, S, R, P, e) => {
    const [bg, a, ink, b] = P; const dark = lum(bg) < 0.4; const fg = dark ? P[2] : ink;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
    const n = makeNoise(R), G = 128, cell = S / G, sc = 2 + R() * 1.5, off = R() * 10;
    const H = new Float32Array((G + 1) * (G + 1));
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) H[j * (G + 1) + i] = fbm(n, (i / G) * sc + off, (j / G) * sc, 5);
    const levels = 22, lo = -0.6, hi = 0.6;
    for (let L = 0; L < levels; L++) {
      const iso = lo + ((hi - lo) * L) / (levels - 1), major = L % 5 === 0;
      ctx.strokeStyle = major ? rgba(a, 0.95) : rgba(fg, dark ? 0.42 : 0.5); ctx.lineWidth = S * (major ? 0.004 : 0.0018);
      ctx.beginPath();
      for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
        const v0 = H[j * (G + 1) + i], v1 = H[j * (G + 1) + i + 1], v2 = H[(j + 1) * (G + 1) + i + 1], v3 = H[(j + 1) * (G + 1) + i];
        const c = (v0 > iso) | ((v1 > iso) << 1) | ((v2 > iso) << 2) | ((v3 > iso) << 3); if (c === 0 || c === 15) continue;
        const x = i * cell, y = j * cell, t = (p, q) => (iso - p) / (q - p);
        const E = [[x + t(v0, v1) * cell, y], [x + cell, y + t(v1, v2) * cell], [x + t(v3, v2) * cell, y + cell], [x, y + t(v0, v3) * cell]];
        const segs = { 1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 5: [[3, 0], [1, 2]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]], 9: [[0, 2]], 10: [[0, 1], [2, 3]], 11: [[1, 2]], 12: [[1, 3]], 13: [[0, 1]], 14: [[0, 3]] }[c];
        for (const [p, q] of segs) { ctx.moveTo(E[p][0], E[p][1]); ctx.lineTo(E[q][0], E[q][1]); }
      }
      ctx.stroke();
    }
    const m = S * 0.065, bw = S * 0.42;
    ctx.fillStyle = bg; ctx.fillRect(S - m - bw, m, bw, S * 0.16);
    ctx.strokeStyle = fg; ctx.lineWidth = Math.max(1, S * 0.002); ctx.strokeRect(S - m - bw, m, bw, S * 0.16);
    text(ctx, e.title, S - m - bw + S * 0.025, m + S * 0.062, { size: S * (e.title.length > 14 ? 0.03 : 0.036), weight: 700, color: fg });
    text(ctx, e.artist, S - m - bw + S * 0.025, m + S * 0.112, { size: S * 0.026, weight: 500, color: fg, alpha: 0.75 });
    text(ctx, `${(20 + R() * 20).toFixed(2)}°N  ${(100 + R() * 22).toFixed(2)}°E`, m, S - m, { size: S * 0.022, weight: 500, color: fg, alpha: 0.7, track: S * 0.002 });
    grain(ctx, S, R, 6);
  };

  // 9 Photographic: a CC0 panorama crop, graded, with restrained type
  STYLES.photo = (ctx, S, R, P, e, images) => {
    const img = images && images[e.photo];
    if (!img) return STYLES.grain(ctx, S, R, P, e);
    const iw = img.width, ih = img.height, side = Math.min(iw, ih) * (0.9 + R() * 0.08);
    const sx = (iw - side) / 2 + (R() - 0.5) * (iw - side) * 0.35, sy = (ih - side) / 2 + (R() - 0.5) * (ih - side) * 0.3;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, S, S);
    // grade toward the palette's ground in the shadows, keep highlights
    ctx.save(); ctx.globalCompositeOperation = "soft-light"; ctx.fillStyle = rgba(P[0], 0.55); ctx.fillRect(0, 0, S, S); ctx.restore();
    if (e.rain) rain(ctx, S, R);
    vignette(ctx, S, 0.5);
    grain(ctx, S, R, 12);
    const v = e.id % 3, m = S * 0.07, fg = "#F4F1EA";
    if (v === 0) {
      text(ctx, e.title, m, m + S * 0.06, { size: S * 0.068, weight: 400, family: hasCJK(e.title) ? SERIF_SC : SERIF, color: fg });
      text(ctx, e.artist, m, m + S * 0.112, { size: S * 0.03, weight: 500, color: fg, alpha: 0.85 });
    } else if (v === 1) {
      text(ctx, e.artist.toUpperCase(), S / 2, S - m - S * 0.045, { size: S * 0.026, weight: 600, color: fg, align: "center", track: S * 0.008 });
      text(ctx, e.title, S / 2, S - m, { size: S * 0.04, weight: 500, color: fg, align: "center" });
    } else {
      ctx.strokeStyle = rgba(fg, 0.85); ctx.lineWidth = Math.max(1, S * 0.003); ctx.strokeRect(m * 0.6, m * 0.6, S - m * 1.2, S - m * 1.2);
      text(ctx, e.title, m * 1.1, S - m * 1.1, { size: S * 0.042, weight: 600, color: fg });
      text(ctx, e.artist, S - m * 1.1, S - m * 1.1, { size: S * 0.03, weight: 400, color: fg, align: "right", alpha: 0.85 });
    }
  };

  // 10 Minimal: one quiet element on a large field, tiny type (gallery-label restraint)
  STYLES.minimal = (ctx, S, R, P, e) => {
    const [bg, a, ink, b] = P; const dark = lum(bg) < 0.4; const fg = dark ? P[2] : ink;
    const g = ctx.createLinearGradient(0, 0, 0, S); g.addColorStop(0, mix(bg, "#ffffff", dark ? 0.04 : 0.05)); g.addColorStop(1, mix(bg, "#000000", dark ? 0.2 : 0.06));
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    const v = Math.floor(R() * 3), y = S * (0.5 + (R() - 0.5) * 0.18);
    if (v === 0) { ctx.fillStyle = rgba(fg, 0.85); ctx.fillRect(S * 0.12, y, S * 0.76, Math.max(1, S * 0.0025)); ctx.fillStyle = a; ctx.beginPath(); ctx.arc(S * (0.3 + R() * 0.4), y, S * 0.028, 0, TAU); ctx.fill(); }
    else if (v === 1) { ctx.fillStyle = a; ctx.fillRect(S * 0.46, y - S * 0.04, S * 0.08, S * 0.08); ctx.fillStyle = rgba(fg, 0.6); ctx.fillRect(S * 0.5 - 0.5, y + S * 0.08, Math.max(1, S * 0.002), S * 0.22); }
    else { ctx.strokeStyle = a; ctx.lineWidth = S * 0.012; ctx.beginPath(); ctx.arc(S / 2, y, S * 0.2, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke(); ctx.fillStyle = b; ctx.beginPath(); ctx.arc(S / 2, y + S * 0.02, S * 0.012, 0, TAU); ctx.fill(); }
    const m = S * 0.075;
    text(ctx, e.artist, m, m + S * 0.02, { size: S * 0.028, weight: 500, color: fg, alpha: 0.85, track: S * 0.001 });
    text(ctx, e.title, m, S - m, { size: S * 0.03, weight: 600, color: fg });
    text(ctx, catNo(e), S - m, S - m, { size: S * 0.024, weight: 500, color: fg, align: "right", alpha: 0.55 });
    grain(ctx, S, R, 7);
  };

  function draw(ctx, S, e, images) {
    const R = mulberry32(e.seed);
    ctx.save(); ctx.clearRect(0, 0, S, S);
    (STYLES[e.style] || STYLES.minimal)(ctx, S, R, PALETTES[e.pal], e, images);
    ctx.restore();
  }
  // dominant colours of a drawn cover (coarse quantisation of a 32×32 downsample)
  function dominant(canvas, k = 3) {
    const c = document.createElement("canvas"); c.width = c.height = 32; const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(canvas, 0, 0, 32, 32); const d = x.getImageData(0, 0, 32, 32).data, bins = new Map();
    for (let i = 0; i < d.length; i += 4) { const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4); const b = bins.get(key) || { n: 0, r: 0, g: 0, b: 0 }; b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2]; bins.set(key, b); }
    const sorted = [...bins.values()].sort((p, q) => q.n - p.n), out = [];
    for (const b of sorted) {
      const col = [b.r / b.n, b.g / b.n, b.b / b.n].map(Math.round);
      if (out.every((o) => Math.hypot(o[0] - col[0], o[1] - col[1], o[2] - col[2]) > 48)) out.push(col);
      if (out.length >= k) break;
    }
    return out.map((c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join(""));
  }

  root.TonnariCovers = { CATALOG, PALETTES, STYLES: Object.keys(STYLES), draw, dominant, mulberry32, strSeed };
})(typeof window !== "undefined" ? window : globalThis);
