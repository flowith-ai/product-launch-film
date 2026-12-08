#!/usr/bin/env python3
"""Objective look at a music file for cutting: loudness curve, onsets, tempo, bar grid, quiet gaps, the loudest stretch.
   python3 beats.py music.mp3 [--json out.json]
Needs numpy and ffmpeg. Prints a per-second RMS strip, the tempo estimate (autocorrelation of the onset envelope),
beat and bar times aligned to the strongest onset phase, gaps (≥0.25 s under -35 dBFS) and the loudest 4 s window."""
import sys, json, subprocess
import numpy as np

f = sys.argv[1]
SR, HOP = 22050, 256
raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", f, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                     capture_output=True, check=True).stdout
x = np.frombuffer(raw, dtype=np.float32)
dur = len(x) / SR
n = len(x) // HOP
frames = x[: n * HOP].reshape(n, HOP)
rms = np.sqrt((frames ** 2).mean(axis=1) + 1e-12)
db = 20 * np.log10(rms + 1e-9)
t = np.arange(n) * HOP / SR

# onset envelope: positive spectral flux on 1024-pt frames
win = 1024
pad = np.concatenate([x, np.zeros(win)])
idx = np.arange(n) * HOP
spec = np.abs(np.fft.rfft(np.stack([pad[i:i + win] * np.hanning(win) for i in idx]), axis=1))
logs = np.log1p(spec * 10)
flux = np.maximum(0, np.diff(logs, axis=0, prepend=logs[:1])).sum(axis=1)
flux = (flux - flux.mean()) / (flux.std() + 1e-9)

# tempo by autocorrelation in 70–170 BPM
fps = SR / HOP
ac = np.correlate(flux, flux, mode="full")[len(flux) - 1:]
lags = np.arange(len(ac))
bpm_l = 60 * fps / np.maximum(lags, 1)
mask = (bpm_l >= 70) & (bpm_l <= 170)
lag = lags[mask][np.argmax(ac[mask])]
bpm = 60 * fps / lag
period = lag / fps
# beat phase: the offset whose comb sums the most flux
best, phase = -1, 0.0
for k in range(int(lag)):
    s = flux[k::int(round(lag))].sum() if lag >= 1 else 0
    if s > best: best, phase = s, k / fps
beats = np.arange(phase, dur, period)
# bar phase: which of the 4 beat offsets carries the most flux on its first beat
fb = [flux[np.clip((beats[o::4] * fps).astype(int), 0, n - 1)].sum() for o in range(4)]
bar0 = int(np.argmax(fb))
bars = beats[bar0::4]

# quiet gaps
quiet = db < -35
gaps, i = [], 0
while i < n:
    if quiet[i]:
        j = i
        while j < n and quiet[j]: j += 1
        if (j - i) / fps >= 0.25: gaps.append((round(t[i], 2), round(t[min(j, n - 1)], 2)))
        i = j
    else: i += 1
# loudest 4 s
w = int(4 * fps)
csum = np.convolve(rms ** 2, np.ones(w), "valid")
lo = int(np.argmax(csum)); loud = (round(t[lo], 2), round(t[lo] + 4, 2))
# strongest onsets
pk = [(round(t[i], 2), round(float(flux[i]), 2)) for i in np.argsort(flux)[::-1][:40]]
pk = sorted(pk, key=lambda p: -p[1])
strong = []
for p in pk:
    if all(abs(p[0] - q[0]) > 0.35 for q in strong): strong.append(p)
    if len(strong) >= 16: break

print(f"{f}: {dur:.2f} s")
print("RMS dBFS per second:", " ".join(f"{int(round(db[int(s * fps):int((s + 1) * fps)].mean()))}" for s in range(int(dur))))
print(f"tempo ≈ {bpm:.1f} BPM  (beat {period:.3f} s, bar {4 * period:.3f} s)  first beat {phase:.3f} s, bars from beat {bar0}")
print("bars:", " ".join(f"{b:.2f}" for b in bars))
print("quiet gaps:", gaps)
print("loudest 4 s:", loud)
print("strongest onsets:", sorted(strong))
if "--json" in sys.argv:
    json.dump({"duration": dur, "bpm": bpm, "beat": period, "beats": beats.round(3).tolist(), "bars": bars.round(3).tolist(),
               "gaps": gaps, "loudest": loud, "strong": sorted(strong),
               "rms_db_per_s": [float(db[int(s * fps):int((s + 1) * fps)].mean()) for s in range(int(dur))]},
              open(sys.argv[sys.argv.index("--json") + 1], "w"), indent=1)
