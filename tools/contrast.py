#!/usr/bin/env python3
"""Contrast of every on-screen text line against the frame under it (WCAG 2 ratio).
   node tools/stills.mjs --page "kit/film.html" --times 3.2,8.6 --outdir out/measure --measure
   python3 tools/contrast.py out/measure            (needs numpy and ffmpeg)
For each <t>.boxes.json + <t>.clean.png pair: per line, the background is the clean frame (type hidden) inside the line's
box. Dark text is rated against the brightest-darkest tenth of those pixels (10th percentile: only 1 pixel in 10 is
darker), light text against the 90th percentile; the median background is shown too. Targets: main lines and the
wordmark >= 3 : 1 (large type), the smaller line and other small text >= 4.5 : 1."""
import json, os, re, subprocess, sys
import numpy as np

def lum_rgb(a):
    a = np.asarray(a, dtype=np.float64) / 255.0
    a = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    return 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]

def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
    w, h = 1920, 1080
    return np.frombuffer(raw, np.uint8).reshape(h, w, 3)

def color(s):
    m = re.findall(r"[\d.]+", s)
    return [float(x) for x in m[:3]]

d = sys.argv[1]
rows = []
for f in sorted(x for x in os.listdir(d) if x.endswith(".boxes.json")):
    J = json.load(open(os.path.join(d, f)))
    img = load(os.path.join(d, f.replace(".boxes.json", ".clean.png")))
    L = lum_rgb(img)
    for b in J["boxes"]:
        x0, y0, x1, y1 = [int(round(v)) for v in (b["x0"], b["y0"], b["x1"], b["y1"])]
        x0, y0, x1, y1 = max(0, x0), max(0, y0), min(1920, x1), min(1080, y1)
        if x1 - x0 < 2 or y1 - y0 < 2: continue
        bg = L[y0:y1, x0:x1].ravel()
        lt = float(lum_rgb(np.array([color(b["color"])]))[0])
        dark = lt < 0.18
        ref = np.percentile(bg, 10 if dark else 90); med = np.median(bg)
        rw = (ref + 0.05) / (lt + 0.05) if dark else (lt + 0.05) / (ref + 0.05)
        rm = (med + 0.05) / (lt + 0.05) if dark else (lt + 0.05) / (med + 0.05)
        need = 3.0 if b["role"] in ("main", "main-em", "logo") else 4.5
        rows.append((J["t"], b["id"], b["role"], round(b["size"]), rw, rm, need))
print(f"{'t':>6}  {'block':<8}{'line':<9}{'px':>4}  {'worst':>6}  {'median':>6}  need")
for t, i, r, s, rw, rm, need in rows:
    print(f"{t:6.2f}  {str(i):<8}{r:<9}{s:>4}  {rw:6.1f}  {rm:6.1f}  {need:.1f}  {'ok' if rw >= need else 'LOW'}")
low = [r for r in rows if r[4] < r[6]]
print(f"\n{len(rows)} lines, {len(low)} below target")
