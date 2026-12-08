// Product Launch Film kit v2 · stage3d: the rendered world plates + glowing glass app panels, one WebGL pipeline.
//   plate   a Blender frame sequence (30 fps), blended between frames for the 60 fps master
//   camera  Blender's camera, exported per frame (hall.py --export), so panels sit exactly in the plate's space
//   panels  glass slabs (extruded rounded rect, bevelled, physical transmission + clearcoat), the app screen inside
//           (a pre-rendered frame sequence of the live UI, tools/uiseq.mjs), lit by an environment built from the
//           shot's key light direction so their highlights agree with the plate
//   post    shot transitions (cut, blur-dissolve, flash, push), bloom, grain, vignette: applied to plate and panels
//           together so Blender and three.js share one finish
// Everything is a pure function of t; assets are fetched on demand and awaited inside seek().
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

// ------------------------------------------------------------------ image cache (decode once, keep a window)
const imgCache = new Map();
function loadImage(url) {
  let p = imgCache.get(url);
  if (!p) {
    p = new Promise((res, rej) => { const im = new Image(); im.decoding = "async"; im.onload = () => res(im); im.onerror = () => rej(new Error("image " + url)); im.src = url; });
    imgCache.set(url, p);
    if (imgCache.size > 160) imgCache.delete(imgCache.keys().next().value);
  }
  return p;
}
let _black = null;
const BLACK = () => { if (!_black) { const c = document.createElement("canvas"); c.width = c.height = 4; c.getContext("2d").fillRect(0, 0, 4, 4); _black = c; } return _black; };
// WebGL2 texture storage is immutable: a new image of another size needs a fresh allocation
function setTex(tex, img) {
  if (tex.image === img) return;
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  if (tex.image && ((tex.image.naturalWidth || tex.image.width) !== w || (tex.image.naturalHeight || tex.image.height) !== h)) tex.dispose();
  tex.image = img; tex.needsUpdate = true;
}
const jsonCache = new Map();
const loadJSON = (url) => { if (!jsonCache.has(url)) jsonCache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(url); return r.json(); })); return jsonCache.get(url); };

// ------------------------------------------------------------------ environment: a dark room with the shot's lights
function envFor(renderer, keyDir, brand, day = false) {
  const sc = new THREE.Scene();
  sc.background = new THREE.Color(day ? 0xb9b7b2 : 0x020203);   // day: the glass mirrors a warm-white hall, not a black room
  const box = (w, h, color, intensity, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.copy(pos); m.lookAt(0, 0, 0); sc.add(m); return m;
  };
  const k = new THREE.Vector3(...keyDir).normalize();
  // neutral key softbox where the sun comes from (low), a long neutral rim strip opposite, a faint top. No coloured
  // light in the environment: the accent colour stays on the focus only, never in reflections.
  box(9, 2.2, 0xfff1e2, 7.0, k.clone().multiplyScalar(10).setZ(Math.max(1.2, k.z * 10)));
  box(14, 1.0, 0xe6ecf2, 2.4, new THREE.Vector3(-k.x * 10, -k.y * 10, 4.0));
  box(10, 10, 0x9a9ea6, 0.25, new THREE.Vector3(0, 0, 12));
  box(3, 8, 0xffffff, 1.2, new THREE.Vector3(k.y * 10, -k.x * 10, 3.0)); // side strip: a crisp edge line on the bevels
  if (day) { box(16, 16, 0xffffff, 1.6, new THREE.Vector3(0, 0, 11)); box(20, 3, 0xf3f1ec, 0.9, new THREE.Vector3(0, 0, -6)); }   // skylight above, bright floor below
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(sc, 0.02).texture; pm.dispose();
  return tex;
}

// ------------------------------------------------------------------ glass panel
function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
function screenMaterial() {
  // the UI as a texture: rounded corners by an SDF mask, a small glow gain, optional blur by texture LOD (depth of field)
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, aspect: { value: 0.5 }, radius: { value: 0.06 }, gain: { value: 1.08 }, lod: { value: 0 }, opacity: { value: 1 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: `uniform sampler2D map; uniform float aspect, radius, gain, lod, opacity; varying vec2 vUv;
      void main(){
        vec2 p = (vUv - .5) * vec2(aspect, 1.); vec2 b = vec2(aspect, 1.) * .5 - radius;
        float d = length(max(abs(p) - b, 0.)) - radius;
        if (d > 0.) discard;
        vec4 c = texture2D(map, vUv, lod);
        gl_FragColor = vec4(c.rgb * gain * opacity, 1.);
        #include <colorspace_fragment>
      }`,
    transparent: false, depthWrite: true,
  });
}
class Panel {
  constructor(w, h, radiusPx, pxH) {
    this.group = new THREE.Group(); this.group.matrixAutoUpdate = false;
    const r = (radiusPx / pxH) * h, depth = h * 0.012, bev = h * 0.006;
    const geo = new THREE.ExtrudeGeometry(roundedRect(w, h, r), { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 4, curveSegments: 24 });
    geo.translate(0, 0, -depth / 2);
    this.glass = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({
      color: 0xffffff, metalness: 0, roughness: 0.0, transmission: 1, thickness: depth + bev * 2, ior: 1.5,
      clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1, envMapIntensity: 1.25,
      attenuationColor: new THREE.Color(0xdfe3ff), attenuationDistance: h * 0.4, transparent: true,
    }));
    this.glass.renderOrder = 2;
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), screenMaterial());
    this.screen.position.z = -depth * 0.15; this.screen.renderOrder = 1;
    this.screen.material.uniforms.aspect.value = w / h; this.screen.material.uniforms.radius.value = r / h * 0.96;
    this.group.add(this.screen, this.glass);
    this.tex = new THREE.Texture(); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.tex.generateMipmaps = true; this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.screen.material.uniforms.map.value = this.tex;
  }
  setImage(img) { setTex(this.tex, img); }
}

// ------------------------------------------------------------------ one shot = plate + camera + panels
const PLATE_VS = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }";
// per-shot grade, done in display space: lift raises the floor, gamma < 1 opens the shadows and mids, white stays white
const PLATE_FS = `uniform sampler2D a, b; uniform float k, exposure; uniform vec3 tint; uniform vec2 grade; varying vec2 vUv;
  void main(){ vec3 c = mix(texture2D(a, vUv).rgb, texture2D(b, vUv).rgb, k);
    vec3 d = pow(max(c, 0.), vec3(1. / 2.2)); d = grade.x + (1. - grade.x) * pow(d, vec3(grade.y)); c = pow(d, vec3(2.2));
    c *= exposure * tint; gl_FragColor = vec4(c, 1.);
  #include <colorspace_fragment>
  }`;
class Shot {
  constructor(S, opts) {
    this.S = S; this.opts = opts;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.01, 2000); this.cam.matrixAutoUpdate = false;
    this.ta = new THREE.Texture(); this.tb = new THREE.Texture();
    for (const t of [this.ta, this.tb]) { t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
    this.plateMat = new THREE.ShaderMaterial({ uniforms: { a: { value: this.ta }, b: { value: this.tb }, k: { value: 0 }, exposure: { value: S.exposure ?? 1 }, tint: { value: new THREE.Vector3(...(S.tint || [1, 1, 1])) }, grade: { value: new THREE.Vector2(...(S.grade || [0, 1])) } },
      vertexShader: PLATE_VS, fragmentShader: PLATE_FS, depthWrite: false, depthTest: false });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.plateMat); q.frustumCulled = false; q.renderOrder = -10; this.scene.add(q);
    this.panels = {};
  }
  async init(renderer) {
    const S = this.S;
    try { this.camData = S.cam ? await loadJSON(S.cam) : null; } catch { this.camData = null; console.warn("no camera for", S.id); }
    const kd = this.camData?.keydir || S.keydir || [0.6, 0.6, 0.25];
    this.day = (this.camData?.look || S.look) === "day";
    this.scene.environment = envFor(renderer, kd, this.opts.brand, this.day);
    this.attenuation = this.day ? 0xf2f2f0 : 0xdfe3ff;
    for (const P of S.panels || []) {
      const def = this.opts.screens[P.screen];
      const fr0 = this.camData?.frames?.[0]?.panels?.[P.id];
      const w = fr0 ? fr0.w : P.w, h = fr0 ? fr0.h : P.h;
      const panel = new Panel(w, h, def.radius ?? 52, def.h);
      panel.P = P; panel.def = def; this.panels[P.id] = panel; this.scene.add(panel.group);
      panel.glass.material.attenuationColor = new THREE.Color(this.attenuation);
      if (P.seq) { try { panel.seqInfo = await loadJSON(`${P.seq}/seq.json`); } catch { panel.seqInfo = { count: 1, fps: 30 }; } }
    }
  }
  // camera + panel matrices at fractional plate frame fr (blend between exported frames)
  pose(fr) {
    const F = this.camData.frames, i0 = clamp(Math.floor(fr) - F[0].f, 0, F.length - 1), i1 = Math.min(F.length - 1, i0 + 1), k = clamp(fr - Math.floor(fr));
    const A = F[i0], B = F[i1];
    const lerpM = (ma, mb) => {
      const pa = new THREE.Vector3(), qa = new THREE.Quaternion(), sa = new THREE.Vector3(), pb = new THREE.Vector3(), qb = new THREE.Quaternion(), sb = new THREE.Vector3();
      new THREE.Matrix4().fromArray(ma).decompose(pa, qa, sa); new THREE.Matrix4().fromArray(mb).decompose(pb, qb, sb);
      return new THREE.Matrix4().compose(pa.lerp(pb, k), qa.slerp(qb, k), sa.lerp(sb, k));
    };
    const cm = lerpM(A.cam, B.cam); this.cam.matrixWorld.copy(cm); this.cam.matrixWorldInverse.copy(cm).invert();
    const lens = A.lens + (B.lens - A.lens) * k, sensorH = (this.camData.sensor || 36) * 9 / 16;
    this.cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(sensorH / 2 / lens)); this.cam.updateProjectionMatrix();
    for (const [id, p] of Object.entries(this.panels)) {
      const pa = A.panels[id], pb = B.panels[id];
      if (pa && pb) { p.group.matrix.copy(lerpM(pa.m, pb.m)); p.group.matrixWorldNeedsUpdate = true; p.group.visible = true; }
      else p.group.visible = false;
    }
    return { focus: A.focus + (B.focus - A.focus) * k, fstop: A.fstop, lens };
  }
  async set(tLocal, renderer) {
    const S = this.S, fps = S.fps || 30, n = S.count;
    const fr = clamp((S.from ?? 1) + tLocal * fps * (S.speed ?? 1), 1, n);
    const f0 = Math.floor(fr), f1 = Math.min(n, f0 + 1), k = fr - f0;
    const pad = (f) => String(f).padStart(4, "0");
    // a missing frame (single-frame stills, partial renders) falls back to its neighbour, then to black
    const ia = await loadImage(`${S.plate}/${pad(f0)}.jpg`).catch(() => loadImage(`${S.plate}/${pad(f1)}.jpg`)).catch(() => BLACK());
    const ib = k > 0.002 ? await loadImage(`${S.plate}/${pad(f1)}.jpg`).catch(() => ia) : ia;
    setTex(this.ta, ia); setTex(this.tb, ib);
    this.plateMat.uniforms.k.value = k;
    const cam = this.camData && this.camData.frames.length ? this.pose(fr) : null;
    // panels: the UI frame at the panel's own time
    await Promise.all(Object.values(this.panels).map(async (p) => {
      const P = p.P, info = p.seqInfo || { fps: 30, count: 1 };
      const uf = clamp(Math.round(tLocal * (P.speed ?? 1) * info.fps) + 1, 1, info.count);
      const img = await loadImage(P.seq ? `${P.seq}/${pad(uf)}.jpg` : P.image).catch(() => BLACK());
      p.setImage(img);
      const u = p.screen.material.uniforms;
      u.opacity.value = P.opacity ?? 1; u.gain.value = P.gain ?? (this.day ? 0.97 : 1.06);   // the light UI must not clip to white
      // depth of field on the screen (plates already carry theirs): circle of confusion from Blender's camera
      if (cam && p.group.visible && this.camData.frames.length) {
        const pos = new THREE.Vector3().setFromMatrixPosition(p.group.matrix), d = pos.distanceTo(new THREE.Vector3().setFromMatrixPosition(this.cam.matrixWorld));
        const f = cam.lens / 1000, N = cam.fstop, s = cam.focus;
        const coc = Math.abs((f * f) / (N * (s - f)) * (d - s) / d);       // metres on a 36 mm sensor
        const px = coc / 0.036 * this.opts.W;
        u.lod.value = clamp(Math.log2(Math.max(1, px * (p.def.h * (P.scale || 2)) / (this.opts.H * 0.6))), 0, 6) * (P.dof ?? 1);
        p.glass.material.roughness = clamp(px / 40, 0, 0.3);
      }
    }));
  }
}

// ------------------------------------------------------------------ post: mix up to two shots, then bloom, grain
const MIX_FS = `uniform sampler2D a, b; uniform float k, blurA, blurB, flash, push; uniform vec2 px; varying vec2 vUv;
  vec3 tap(sampler2D t, vec2 uv, float r){
    if (r < .5) return texture2D(t, uv).rgb;
    vec3 s = vec3(0.); float w = 0.;
    for (int i = 0; i < 24; i++){ float a = float(i) * 2.39996; float rr = sqrt(float(i) + .5) / sqrt(24.) * r;
      vec2 o = vec2(cos(a), sin(a)) * rr * px; s += texture2D(t, uv + o).rgb; w += 1.; }
    return s / w; }
  void main(){
    vec2 ua = (vUv - .5) / (1. + push * k) + .5, ub = (vUv - .5) * (1. + push * (1. - k) * .6) + .5;
    vec3 ca = tap(a, ua, blurA), cb = tap(b, ub, blurB);
    vec3 c = mix(ca, cb, k) + flash;
    gl_FragColor = vec4(c, 1.); }`;
class ShotMixPass extends Pass {
  constructor(stage) {
    super(); this.stage = stage; this.needsSwap = true;
    const mk = () => new THREE.WebGLRenderTarget(stage.W, stage.H, { type: THREE.HalfFloatType, samples: 4, colorSpace: THREE.LinearSRGBColorSpace });
    this.rtA = mk(); this.rtB = mk();
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { a: { value: null }, b: { value: null }, k: { value: 0 }, blurA: { value: 0 }, blurB: { value: 0 }, flash: { value: 0 }, push: { value: 0 }, px: { value: new THREE.Vector2(1 / stage.W, 1 / stage.H) } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }", fragmentShader: MIX_FS,
    }));
  }
  render(renderer, writeBuffer) {
    const st = this.stage.state, u = this.quad.material.uniforms;
    renderer.setRenderTarget(this.rtA); renderer.clear(); if (st.a) renderer.render(st.a.scene, st.a.cam);
    if (st.b) { renderer.setRenderTarget(this.rtB); renderer.clear(); renderer.render(st.b.scene, st.b.cam); }
    u.a.value = this.rtA.texture; u.b.value = st.b ? this.rtB.texture : this.rtA.texture;
    u.k.value = st.b ? st.k : 0; u.blurA.value = st.blurA || 0; u.blurB.value = st.blurB || 0; u.flash.value = st.flash || 0; u.push.value = st.push || 0;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
  }
}
const GRAIN = {
  uniforms: { tDiffuse: { value: null }, seed: { value: 0 }, amount: { value: 0.035 }, vignette: { value: 0.32 }, aberr: { value: 0.0009 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform float seed, amount, vignette, aberr; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed * 17.13) * 43758.5453); }
    void main(){
      vec2 d = vUv - .5; float r2 = dot(d, d);
      vec3 c = vec3(texture2D(tDiffuse, vUv - d * aberr * r2 * 4.).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + d * aberr * r2 * 4.).b);
      c *= 1. - vignette * smoothstep(.12, .62, r2 * 1.6);
      float g = (h(vUv * vec2(1920., 1080.)) + h(vUv * vec2(1920., 1080.) + 3.1) - 1.) * amount;
      float lum = dot(c, vec3(.299, .587, .114));
      c += g * (1. - lum * .6);
      gl_FragColor = vec4(c, 1.); }`,
};

export class Stage3D {
  constructor(canvas, { W = 1920, H = 1080, brand = 0x3ce6b4, screens = {}, bloom = {}, grain = {} } = {}) {
    this.W = W; this.H = H;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false);
    this.renderer.toneMapping = THREE.NoToneMapping; this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.opts = { W, H, brand, screens };
    this.shots = new Map(); this.state = {};
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType }));
    this.composer.setPixelRatio(1); this.composer.setSize(W, H);
    this.mix = new ShotMixPass(this); this.composer.addPass(this.mix);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(W, H), bloom.strength ?? 0.32, bloom.radius ?? 0.55, bloom.threshold ?? 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grain = new ShaderPass(GRAIN); this.grain.uniforms.amount.value = grain.amount ?? 0.035; this.grain.uniforms.vignette.value = grain.vignette ?? 0.32;
    this.composer.addPass(this.grain);
  }
  async add(S) { const sh = new Shot(S, this.opts); await sh.init(this.renderer); this.shots.set(S.id, sh); return sh; }
  // a: { id, t }, b: optional { id, t } with k (0..1 toward b), blur, flash, push
  async draw({ a, b, k = 0, blurA = 0, blurB = 0, flash = 0, push = 0, frame = 0 }) {
    const sa = a ? this.shots.get(a.id) : null, sb = b ? this.shots.get(b.id) : null;
    await Promise.all([sa && sa.set(a.t, this.renderer), sb && sb.set(b.t, this.renderer)]);
    this.state = { a: sa, b: sb, k, blurA, blurB, flash, push };
    this.grain.uniforms.seed.value = frame % 997;
    this.composer.render();
  }
}
