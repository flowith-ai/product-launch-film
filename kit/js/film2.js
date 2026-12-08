// Product Launch Film kit v3 · director. Film time t -> the 3D stage (plates + glass panels + post) and the type layer:
//   titles    one block per shot: a main line and one smaller line, fixed grid and size ratio, ink type, a small accent;
//             never over a glass panel (v3, inputs.titles)
//   bigtype   v2 headline statements and numbers placed per shot (still supported for older inputs)
//   endcard   logo + URL (held >= 2 s), then the template name alone for the last 2 s
// Everything is a pure function of t. Times may be numbers or names from inputs.timing with an offset ("logo+0.4").
const { clamp, lerp, inv, ramp, E, h, css } = window.K;

export function director(stage3d, overlay, I) {
  const T = Object.assign({}, I.timing);
  const at = (v) => {
    if (v == null) return null; if (typeof v === "number") return v;
    const m = String(v).replace(/\s/g, "").match(/^([A-Za-z_]\w*)?([+-][\d.]+)?$/);
    if (!m || (m[1] && T[m[1]] == null)) throw new Error("bad time " + v);
    return (m[1] ? T[m[1]] : 0) + (m[2] ? +m[2] : 0);
  };
  const shots = I.shots.map((S) => ({ ...S, t0: at(S.in), t1: at(S.out) }));

  // ------------------------------------------------------------ which shots are on screen at t
  function shotState(t) {
    let i = shots.findIndex((s) => t >= s.t0 && t < s.t1);
    if (i < 0) i = t < shots[0].t0 ? 0 : shots.length - 1;
    const A = shots[i];
    const st = { a: { id: A.id, t: t - A.t0 }, k: 0 };
    // entering transition of this shot (second half) or of the next shot (first half)
    const tr = (B, prev) => {
      const E_ = B.enter || { type: "cut" }; const d = E_.dur ?? 0;
      if (E_.type === "cut" || d <= 0) return null;
      const a0 = B.t0 - d / 2, a1 = B.t0 + d / 2;
      if (t < a0 || t >= a1) return null;
      const u = (t - a0) / d;
      return { A: prev, B, u, type: E_.type, R: E_.blur ?? 30, push: E_.push ?? 0.06 };
    };
    const x = (i + 1 < shots.length && tr(shots[i + 1], A)) || (i > 0 && tr(A, shots[i - 1]));
    if (x) {
      const k = E.inOut(x.u);
      st.a = { id: x.A.id, t: t - x.A.t0 }; st.b = { id: x.B.id, t: t - x.B.t0 }; st.k = k;
      if (x.type === "blur") { st.blurA = Math.sin(Math.PI * Math.min(1, x.u * 1.4) / 2) * x.R; st.blurB = (1 - k) * x.R; }
      if (x.type === "flash") { st.k = x.u < 0.5 ? 0 : 1; st.flash = Math.exp(-Math.pow((x.u - 0.5) / 0.18, 2)) * 0.55; }
      if (x.type === "push") { st.push = x.push; st.blurA = k * 18; st.blurB = (1 - k) * 18; }
    }
    return st;
  }

  // ------------------------------------------------------------ titles (v3): one block per shot, two layers
  // A block is a main line and one smaller line under it, in a fixed size ratio (main : sub = 2.5) on a fixed grid:
  //   pos "ul"  upper-left: left 128 px, top 132 px          (the regular place for every block)
  //   pos "ll"  lower-left: left 128 px, bottom 128 px       (when the lower third is the calm part of the frame)
  //   pos "center"  centred, top = y (opening, climax)        (a larger size, same ratio)
  // Ink type. The only accent is a short mint bar (40 x 4 px) above the main line, left-aligned, the same in every block;
  // none on the centred opening block or the end card ("bar": false turns it off for a block). [ ] in older copy is ignored.
  // tone "light" = white type for a dark background (black vinyl). scrim true (or 0–1 = strength) = a faint local ground,
  // only where the frame cannot give 4.5 : 1 on its own. main may be a count ({count}) or the product wordmark ({logo: "wordmark"}).
  const splitT = (s) => s.match(/[A-Za-z0-9.,%·'’<>+\-/×:!?&]+\s*|[　-〿＀-￯]|[一-鿿]\s*|\s+/g) || [s];
  const titles = (I.titles || []).map((B) => {
    const el = h("div", { class: `tb ${B.pos || "ul"}` + (B.tone === "light" ? " light" : "") + (B.scrim ? " scrim" : "") });
    const main = h("div", { class: "tb-main" }), sub = h("div", { class: "tb-sub" });
    const bar = B.pos !== "center" && !B.logo && B.bar !== false ? h("i", { class: "tb-bar" }) : null;
    const mainSrc = B.count ? `${B.count.prefix || ""}${B.count.suffix || ""}` : B.main || "";
    if (/[一-鿿]/.test(mainSrc)) el.classList.add("cjk-top");   // CJK glyphs reach higher than Latin caps: the bar sits higher
    if (bar) el.append(bar); el.append(main); if (B.sub) el.append(sub); overlay.append(el);
    if (B.pos === "center" && B.y != null) el.style.top = `${B.y}px`;
    if (B.size) el.style.setProperty("--tb", `${B.size}px`);
    const words = (s) => splitT(s).map((p) => { const w = h("span", { class: /[一-鿿]/.test(p) ? "cjk" : "lat" }, p); return w; });
    let subW = []; if (B.sub) { subW = words(B.sub); sub.append(...subW); }
    return { ...B, mainText: (B.main || "").replace(/[[\]]/g, ""), el, main, bar, sub, subW, t0: at(B.in), t1: at(B.out), chars: null, last: null };
  });
  function setTitles(t) {
    for (const B of titles) {
      const on = t >= B.t0 - 0.05 && t < B.t1;
      B.el.style.display = on ? "block" : "none"; if (!on) continue;
      let text = B.mainText ?? "", num = null;
      if (B.count) {
        const fmt = (x) => { const v = x.toFixed(B.count.decimals ?? 0); return B.count.thousands ? v.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : v; };
        num = fmt(lerp(B.count.from, B.count.to, E.out(inv(B.t0, B.t0 + (B.count.dur ?? 0.9), t))));
        text = (B.count.prefix || "") + num + (B.count.suffix || "");
        // the number sits in a box as wide as its final value (tabular figures, right-aligned), so the words after it
        // stay still while it counts up; a count down only shifts them once, when it loses a digit
        if (B.numW == null) { const m = h("span", { class: "lat num" }, fmt(B.count.to)); B.main.append(m); B.numW = m.getBoundingClientRect().width; m.remove(); }
      }
      if (B.logo && B.last == null) {
        B.last = "logo"; B.main.innerHTML = "";
        const s = h("span", { class: "lat logo-wrap" }, h("img", { class: "logo", src: B.logo === "mark" ? I.product.logo.mark : I.product.logo.wordmark }));
        B.main.append(s); B.chars = [s];
      } else if (!B.logo && text !== B.last) {
        B.last = text; B.main.innerHTML = ""; B.chars = [];
        const put = (p, cls) => { const s = h("span", { class: cls || (/[一-鿿]/.test(p) ? "cjk" : "lat") }, p); B.main.append(s); B.chars.push(s); return s; };
        if (num == null) splitT(text).forEach((p) => put(p));
        else {
          splitT(B.count.prefix || "").forEach((p) => put(p));
          put(num, "lat num").style.minWidth = `${B.numW.toFixed(2)}px`;
          splitT(B.count.suffix || "").forEach((p) => put(p));
        }
      }
      const outU = ramp(t, B.t1 - 0.3, B.t1, "std");
      B.chars.forEach((s, i) => {
        const u = B.count ? ramp(t, B.t0, B.t0 + 0.4, "out") : ramp(t, B.t0 + i * 0.03, B.t0 + 0.5 + i * 0.03, "out");
        s.style.opacity = (u * (1 - outU)).toFixed(3);
        s.style.transform = `translateY(${((1 - u) * 0.16).toFixed(4)}em)`;
        s.style.filter = u < 1 || outU > 0 ? `blur(${(((1 - u) + outU) * 8).toFixed(2)}px)` : "";
      });
      if (B.bar) { B.bar.style.transform = `scaleX(${ramp(t, B.t0 - 0.05, B.t0 + 0.4, "out").toFixed(4)})`; B.bar.style.opacity = (1 - outU).toFixed(3); }
      B.subW.forEach((s, i) => {
        const u = ramp(t, B.t0 + 0.22 + i * 0.015, B.t0 + 0.62 + i * 0.015, "out");
        s.style.opacity = (u * (1 - outU)).toFixed(3); s.style.transform = `translateY(${((1 - u) * 8).toFixed(2)}px)`;
      });
      if (B.scrim) B.el.style.setProperty("--scrim", ((B.scrim === true ? 1 : +B.scrim) * ramp(t, B.t0 - 0.1, B.t0 + 0.3, "out") * (1 - outU)).toFixed(3));
    }
  }
  // text boxes for tools/stills.mjs --measure (contrast against the frame under the type)
  window.__typeBoxes = () => {
    const out = [];
    const box = (els, role, B) => {
      const r = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
      if (!r.length || !els.some((e) => +getComputedStyle(e).opacity > 0.5)) return;
      const x0 = Math.min(...r.map((q) => q.left)), y0 = Math.min(...r.map((q) => q.top)), x1 = Math.max(...r.map((q) => q.right)), y1 = Math.max(...r.map((q) => q.bottom));
      const cs = getComputedStyle(els[0]);
      out.push({ id: B.id || B.in, role, color: cs.color, ground: cs.backgroundColor, size: parseFloat(cs.fontSize), x0, y0, x1, y1 });
    };
    for (const B of titles) {
      if (B.el.style.display === "none" || !B.chars) continue;
      if (B.logo) box(B.chars.map((s) => s.querySelector("img")), "logo", B);
      else box(B.chars.filter((s) => s.textContent.trim()), "main", B);
      if (B.subW.length) box(B.subW.filter((s) => s.textContent.trim()), "sub", B);
    }
    for (const [el, role] of [[tag, "tagline"], [url, "url"], [tname, "tname"], [badge, "badge"]])
      if (el.isConnected && +getComputedStyle(el).opacity > 0.5 && getComputedStyle(el.parentElement).display !== "none") box([el], role, { id: role });
    return out;
  };

  // ------------------------------------------------------------ big type (v2 kit; inputs.bigtype still works)
  const bigs = (I.bigtype || []).map((B) => {
    const el = h("div", { class: "big " + (B.kind || "statement") });
    const main = h("div", { class: "big-main" }), sub = h("div", { class: "big-sub" }, B.sub || "");
    if (B.over) el.append(h("div", { class: "big-over" }, B.over));
    el.append(main, sub); overlay.append(el);
    css(el, { left: `${B.x ?? 960}px`, top: `${B.y ?? 540}px`, fontSize: `${B.size ?? 180}px`, textAlign: B.align || "center" });
    el.classList.add("al-" + (B.align || "center"));
    if (B.tone === "light") el.classList.add("tone-light");      // over a dark part of the frame (black vinyl): white type, bright accent
    return { ...B, el, main, sub, t0: at(B.in), t1: at(B.out), chars: null, last: null };
  });
  const fmtNum = (v, B) => {
    const s = v.toFixed(B.count.decimals ?? 0);
    return B.count.thousands ? s.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : s;
  };
  function setBig(t) {
    for (const B of bigs) {
      const on = t >= B.t0 - 0.05 && t < B.t1;
      B.el.style.display = on ? "block" : "none"; if (!on) continue;
      let text = B.text;
      if (B.count) {
        const u = E.out(inv(B.t0, B.t0 + (B.count.dur ?? 0.9), t));
        text = (B.count.prefix || "") + fmtNum(lerp(B.count.from, B.count.to, u), B) + (B.count.suffix || "");
      }
      if (B.logo && B.last == null) {
        // the product's wordmark (same SVG as the end card): one unit, height = font size
        B.last = "logo"; B.main.innerHTML = "";
        const s = h("span", { class: "lat logo-wrap" }, h("img", { class: "logo", src: B.logo === "mark" ? I.product.logo.mark : I.product.logo.wordmark }));
        B.main.append(s); B.chars = [s];
      } else if (!B.logo && text !== B.last) {
        B.last = text; B.main.innerHTML = "";
        // [..] marks the accent word(s) of a statement (big type carries the accent colour); numbers are all accent
        let em = false; B.chars = [];
        for (const ch of text) {
          if (ch === "[") { em = true; continue; } if (ch === "]") { em = false; continue; }
          const s = h("span", { class: (/[一-鿿]/.test(ch) ? "cjk" : "lat") + (em ? " em" : "") }, ch); B.main.append(s); B.chars.push(s);
        }
        // a statement that is all keyword ("[同一拍]。") goes all accent, one weight lighter, so the colour does not shout
        const words = B.chars.filter((s) => /[\p{L}\p{N}]/u.test(s.textContent));
        B.main.classList.toggle("allem", B.kind !== "number" && words.length > 0 && words.every((s) => s.classList.contains("em")));
      }
      const outU = ramp(t, B.t1 - 0.3, B.t1, "std");
      B.chars.forEach((s, i) => {
        const u = B.count ? ramp(t, B.t0, B.t0 + 0.45, "out") : ramp(t, B.t0 + i * 0.035, B.t0 + 0.55 + i * 0.035, "out");
        s.style.opacity = (u * (1 - outU)).toFixed(3);
        s.style.transform = `translateY(${((1 - u) * 0.18 - outU * 0.06).toFixed(4)}em)`;
        s.style.filter = u < 1 || outU > 0 ? `blur(${(((1 - u) + outU) * 10).toFixed(2)}px)` : "";
      });
      const su = ramp(t, B.t0 + 0.25, B.t0 + 0.7, "out");
      B.sub.style.opacity = (su * (1 - outU)).toFixed(3);
      B.sub.style.transform = `translateY(${((1 - su) * 8).toFixed(2)}px)`;
      const ov = B.el.querySelector(".big-over"); if (ov) ov.style.opacity = (ramp(t, B.t0 - 0.05, B.t0 + 0.35, "out") * (1 - outU)).toFixed(3);
      // a slow drift so held type still breathes with the camera
      B.el.style.transform = `translate(${B.align === "left" ? 0 : B.align === "right" ? "-100%" : "-50%"}, -50%) scale(${(1 + 0.025 * inv(B.t0, B.t1, t)).toFixed(4)})`;
    }
  }

  // ------------------------------------------------------------ sample badge
  const badge = h("div", { class: "badge" }, I.product.sampleBadge || ""); if (I.product.sampleBadge) overlay.append(badge);
  if (I.titles) overlay.classList.add("v3");

  // ------------------------------------------------------------ end card
  const EC = I.endcard || {};
  const end = h("div", { class: "endcard" }), eground = h("div", { class: "eground" });
  const mark = h("img", { class: "mark", src: I.product.logo.mark, style: `height:${EC.markSize || 96}px` });
  const word = h("img", { class: "word", src: I.product.logo.wordmark, style: `height:${EC.wordSize || 64}px` });
  const lock = h("div", { class: "lock" }, mark, word);
  const tag = h("div", { class: "tag" }, EC.tagline || "");
  const url = h("div", { class: "url" }, I.product.url);
  const tname = h("div", { class: "tname" }, EC.templateName || "");
  end.append(eground, lock, tag, url, tname); overlay.append(end);
  function setEnd(t) {
    const d0 = at(T.dissolve), on = t >= d0;
    end.style.display = on ? "block" : "none"; if (!on) return;
    eground.style.opacity = ramp(t, d0, d0 + (EC.dissolve ?? 0.6), "inOut").toFixed(3);
    const lu = ramp(t, at(T.logo), at(T.logo) + 0.9, "out");
    const n0 = at(T.tnameIn), nu = ramp(t, n0, n0 + 0.4, "inOut");
    css(mark, { opacity: lu.toFixed(3), transform: `scale(${(0.92 + 0.08 * lu).toFixed(4)})`, filter: lu < 1 ? `blur(${((1 - lu) * 12).toFixed(2)}px)` : "" });
    const wu = ramp(t, at(T.logo) + 0.25, at(T.logo) + 1.0, "out");
    css(word, { opacity: wu.toFixed(3), transform: `translateX(${((1 - wu) * -16).toFixed(2)}px)` });
    const drift = 1 + 0.015 * inv(at(T.logo), n0, t);
    lock.style.transform = `translate(-50%, -50%) scale(${drift.toFixed(5)})`;
    lock.style.opacity = (1 - nu).toFixed(3);
    const tu = ramp(t, at(T.url) - 0.3, at(T.url) + 0.3, "out"); tag.style.opacity = (tu * (1 - nu)).toFixed(3);
    const uu = ramp(t, at(T.url), at(T.url) + 0.55, "out");
    css(url, { opacity: (uu * (1 - nu)).toFixed(3), transform: `translateY(${((1 - uu) * 8).toFixed(2)}px)` });
    tname.style.opacity = ramp(t, n0 + 0.2, n0 + 0.7, "out").toFixed(3);
    badge.style.opacity = (1 - ramp(t, n0, n0 + 0.3, "linear")).toFixed(3);
  }

  async function seek(t) {
    const d0 = at(T.dissolve), full = t >= d0 + (EC.dissolve ?? 0.6);
    if (!full) {
      const st = shotState(Math.min(t, shots[shots.length - 1].t1 - 1e-3));
      await stage3d.draw({ ...st, frame: Math.round(t * 60) });
    }
    setBig(t); setTitles(t); setEnd(t);
  }
  const events = {}; for (const [k, v] of Object.entries(I.events || {})) events[k] = at(v);
  return { seek, T, duration: at(T.end), events, shots };
}
