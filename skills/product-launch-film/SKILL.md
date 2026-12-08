---
name: product-launch-film
description: Make a 30-second launch film for an app or online service with the product-launch-film project (Blender world plates, the product's interface rebuilt in HTML on three.js glass panels, DOM type, headless Chrome + ffmpeg). Use when someone asks for a launch film, promo video or product trailer for their app, website or SaaS, in English or Chinese, including 15 s teaser and 6 s bumper cuts.
---

# Product launch film

The project turns a service into a world: a 3D place that stands for what the service does, rendered in Blender, with
the product's real interface rebuilt in HTML and standing in that world on glass panels drawn by three.js. Type, logo
and end card are DOM. A film is one inputs file (`inputs.en.json` / `inputs.zh.json`); `kit/film.html` plays it, and
`tools/film.mjs` renders it frame by frame with headless Chrome and muxes the mix with ffmpeg.

The sample is Tonnari, a fictional music service whose world is a giant turntable in a sunlit hall. Read
`docs/GUIDE.md` before changing anything: it has the type, pacing and light rules the sample follows.

## 0. Set up

If the repository is not here yet: `git clone https://github.com/flowith-ai/product-launch-film.git`.

```bash
npm install
npm run chrome      # unless Chrome is installed or CHROME_PATH is set
npm run plates      # the sample's 3D plates, CJK fonts and covers from the GitHub release
npm run ui          # glass-panel UI sequences, both languages
npm run stills -- --lang en --times 3.3,9.9,21     # sanity check → out/stills-en/
```

Needs Node 22+, ffmpeg; Python 3 + numpy for `tools/contrast.py` and `tools/beats.py`; Blender 5.3 for new plates.

## 1. Learn the product, from its own words only

Ask for (or fetch) the product's website and app screens. Collect: name, URL, one-line promise, three features with
one concrete number or example each, the brand colour, the logo (SVG if possible). Every word and number in the film
and on the rebuilt screens must come from the product's own site or app. Do not invent claims, metrics, customers or
testimonials. Do not use other companies' logos or name competitors.

## 2. Choose how far to go, and say so

- **New world (the real thing).** A physical place that stands for the service, with a change of scale so it reads as
  architecture (a map service as a city model, a notes app as a library, a payments app as a vault of glass ledgers).
  Every feature gets a place in it. This needs Blender and some hours of rendering (the sample: 1,008 frames at about
  18 s each on Apple silicon; split shots across GPUs with `--device OPTIX`).
- **Interface only (a quick draft).** Keep the sample world's plates and replace the screens, titles, logo, colour and
  end card. Fast, but the world still says "music"; tell the user it is a draft for timing and copy, not the final film.

## 3. Rebuild the interface

Copy `examples/tonnari/` to `examples/<product>/` and rewrite `ui/`: each screen is HTML driven by time through
`set(t)`, sized like the sample (phone 390×844, web 1440×900; `inputs.screens`). Put every visible string in
`ui/content.json` (and `content.en.json`); the screen code reads from it. Accent colour only on focus. Check a screen
alone: `cd examples/<product> && node tools/page.mjs --page "ui/panel.html?screen=<id>&scale=2" --shot out.png --w 780 --h 1688 --t 2.5`.
Point `inputs.ui.page` at the new `panel.html` and `npm run ui -- --inputs inputs.<lang>.json`.

## 4. Build the world and render plates (new world only)

Start from `examples/tonnari/blender/hall.py`; keep its structure: `find()` for assets, materials as node helpers, one
`@shot(name, seconds, panels=[...])` per shot, `aim()` to place a panel in frame, `ride()` to let the camera move with
the world, `HEAD, TAIL` spare frames, `--export` writing camera and panel poses per frame. Quality bar:

- scanned CC0 models and textures (Poly Haven, ambientCG; record them in `tools/fetch_assets.py` and `LICENSES.md`);
- the hero object at real proportions with product-grade detail; no plain primitives in a hero shot;
- one low hard sun through windows: a lit side, a shadow side and cast shadows in every shot;
- one accent colour, as light only (a glowing line, a focus), never as paint on the set;
- a quiet top-left or bottom-left corner in each frame for the type; type never over a panel.

```bash
npm run assets   # if you reuse the sample's assets
blender -b --factory-startup -P examples/<product>/blender/<world>.py -- --shot S03 --still 30 --samples 16 --out out/look   # look-dev
blender -b --factory-startup -P examples/<product>/blender/<world>.py -- --shot S03 --samples 36 \
  --out kit/media/world/S03 --export kit/media/world/S03.json
```

Look at stills before rendering whole shots. Render shots in parallel across machines if available.

## 5. Write the inputs

Copy `inputs.en.json` (and `inputs.zh.json`). Change `product` (name, url, logo SVGs, `tokens` colours, `sampleBadge`:
an empty string removes the badge for a real product), `endcard`, `shots` (`plate`, `cam`, `from` = HEAD + 1,
`count`, `in`/`out`, `enter` transition, `panels` with `screen`, `seq`, `uiT0`), and `titles`:

- at most one block per shot; positions `ul` or `ll` (128 px grid), `center` only for the opening and end card;
- main line 80 px, smaller line 32 px; English main ≤ 4 words, smaller ≤ 6; Chinese smaller ≤ 14 characters;
- each block on screen 1.35–1.85 s, a block at least every 5 s; key numbers as `count`;
- English is written as ad copy, not translated; both languages keep the same times.

Dark or flat plates: `"grade": [lift, gamma]` per shot. Aim for mean brightness 170–185 on a bright world.

## 6. Music and cuts

Generate a 45–60 s track (ask for "a complete one-minute piece"; describe mood and shape only: no artist, brand, genre
or tempo names). `python3 tools/beats.py track.mp3` gives bars and sections. Cut on bar lines, land a section change on a
feature shot and the last chord on the URL, then move shot in/out points onto beats. Write the cue list like
`examples/tonnari/audio/cues.json` (music + effects with times and gains; effects from a CC0 source, recorded in
`LICENSES.md`) and point `inputs.audio` at it. Set `inputs.cuts.teaser` / `bumper` as film-time segments on bar lines.

## 7. Check, then render

```bash
npm run stills -- --lang en --times <one time per title block> --outdir out/measure --measure
npm run contrast -- out/measure        # must end with "0 below target" (main ≥ 3:1, small ≥ 4.5:1)
npm run film -- --lang en --scale 0.5  # draft
npm run film -- --lang en              # 1080p60 master → out/film-en.mp4
npm run film -- --lang en --cut teaser && npm run film -- --lang en --cut bumper
```

Look at the stills yourself before the full render. Then check the film: no jumps, flicker or stutter frame to frame,
loudness −14 LUFS and true peak ≤ −1 dBTP (`ffmpeg -i out/film-en.mp4 -af ebur128=peak=true -f null -`), the URL held
at least 2 s on the end card. Report what was made, where the files are, and anything not done.

## Rules that always apply

- Only material licensed for commercial use and redistribution (CC0, CC BY with credit, MIT, Apache-2.0, OFL); list each
  one in `LICENSES.md`.
- No real people or faces, no AI-generated people, no third-party logos or products in the frame.
- A fictional product is marked "Sample product" and uses a `.example` domain.
- No invented facts about a real product.
