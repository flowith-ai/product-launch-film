# Product Launch Film

**English** · [中文](README.zh-CN.md)

<a href="https://github.com/flowith-ai/product-launch-film/releases/download/v1/product-launch-film-en.mp4"><img src="docs/hero.webp" width="960" alt="Ten seconds of the sample film: a sunlit hall where a giant turntable carries oak record bins and listening corners, with the app's screens standing on glass panels above it"></a>

<a href="https://flowith.io/community/product-launch-film-your-service-as-a-world?utm_source=github&utm_medium=readme&utm_campaign=product-launch-film&utm_content=hero-button"><img src="docs/btn-remix.svg" height="48" alt="Remix on Flowith"></a>&nbsp;
<a href="#quick-start"><img src="docs/btn-run.svg" height="48" alt="Run it yourself"></a>

A 30-second launch film for an app or online service, made entirely in code: Blender Python builds the 3D world,
HTML/JS draws the interface and the type, ffmpeg puts it together. There is no editing timeline and no `.blend` file:
every shot is a Python script or a web page. It was written and iterated with Claude Code.

The idea: the service becomes a world, a 3D place that stands for what it does, and its real interface, rebuilt in
code, stands in that world on glass panels. The sample product is **Tonnari**, a fictional music service (the film marks
it "Sample product"). Its world is a turntable at 80 times real size in a sunlit hall: the record is the floor, oak bins
hold 2.6 m sleeves for the catalogue, four listening corners stand for the four cities of Listen Together, and the
tonearm is a building whose stylus lights the groove it has just played.

The film comes in English and Chinese. One inputs file switches the type, the app screens on the glass and the end card.
The same project also cuts a 15-second teaser and a 6-second bumper.

Watch it in the [Flowith community](https://flowith.io/community/product-launch-film-your-service-as-a-world?utm_source=github&utm_medium=readme&utm_campaign=product-launch-film&utm_content=intro),
or make your own version on a canvas there. Full films: [English](https://github.com/flowith-ai/product-launch-film/releases/download/v1/product-launch-film-en.mp4) ·
[Chinese](https://github.com/flowith-ai/product-launch-film/releases/download/v1/product-launch-film-zh.mp4) (MP4, 1080p60, 34 MB each).

- **Remix on Flowith**: nothing to install. The template runs on a Flowith canvas with a cloud agent, and the canvas has
  music and voice models for your own soundtrack.
- **Run it yourself**: the steps below, on your own machine.

## How it is built

```
examples/tonnari/blender/hall.py ──► Blender Cycles ──┬─► 3D plates: JPEG frames, 30 fps ────────────┐
                                                      └─► camera + glass-panel pose per frame (JSON) ─┤
examples/tonnari/ui/  (the app, rebuilt in HTML) ──► headless Chrome ──► UI frame sequences ──────────┤
                                                                                                      ▼
                     kit/film.html: three.js puts the glass panels back into the plate's space with the
                     same camera; the type is DOM; inputs.<lang>.json says what the film says
                                                                                                      │ headless Chrome,
                                                                                                      │ frame by frame, 60 fps
examples/tonnari/audio/cues.json ──► tools/mix2.mjs (music + 22 effects, −14 LUFS) ──► ffmpeg ◄──────┘ ──► film.mp4
```

- **The world (`examples/tonnari/blender/`).** `hall.py` builds the whole sample world from nothing: the hall, the
  24 m record, oak bins and sleeves, listening corners furnished with scanned CC0 models, and the cameras of all 14
  shots. Each shot renders as JPEG frames with spare frames at both ends, so cuts can move onto the music without a
  re-render, and exports the camera and the pose of each glass panel for every frame. In Blender the panels are
  invisible emitters, so their light and reflections in the world are real. `tonearm80.py` is the tonearm at 80× real
  size, laid out from real tonearm geometry (effective length, offset angle).
- **The interface (`examples/tonnari/ui/`).** Six app screens (Moment Radio, Now Playing, Spatial Audio, Listen
  Together, Library, web player) as HTML driven by time (`set(t)`). Every word on them is in `content.en.json` or
  `content.json` (Chinese). `tools/build-ui.mjs` records the sequences each shot needs with headless Chrome.
- **The film (`kit/`).** `film.html` is the film as a web page. `js/stage3d.js` draws the plate (30 fps plates blended to
  60 fps) and the glass panels in three.js: transmission, clear coat, bevel highlights, depth of field from the Blender
  camera, then grain, vignette and the transitions. `js/film2.js` is the director: which shot is on screen, the title
  blocks (numbers count up), the sample badge and the end card.
- **Render (`tools/`).** `render.mjs` opens the page in headless Chrome and asks it for frame after frame
  (`window.__seek(t)`), piping them into ffmpeg. `render-safe.mjs` renders in segments with a watchdog and joins them
  without re-encoding. `film.mjs` runs mix, render and mux in one command. `mix2.mjs` lays the music and the effects
  from a cue list; `beats.py` finds the bars and sections of a track so cuts land on the beat; `stills.mjs` and
  `contrast.py` measure every line of type against the frame under it.

Two other stages are included to start from: a black studio in three.js (`kit/styles/dark-studio.html`) and a rainy
street with a billboard in Blender (`examples/tonnari/blender/billboard.py`).

## Quick start

Requirements: Node 22+, ffmpeg, and Chrome (or `npm run chrome`). Python 3 with numpy only for `contrast.py` and
`beats.py`; Blender 5.3 only to render the 3D plates yourself. Tested on macOS on Apple silicon.

```bash
git clone https://github.com/flowith-ai/product-launch-film.git && cd product-launch-film
npm install
npm run chrome                    # Chrome for Testing into .chrome/ (skip it if Chrome is installed, or set CHROME_PATH)
npm run plates                    # 3D plates S01–S14 (~270 MB) + fonts and covers (~100 MB) from the release
npm run ui                        # the app screens for the glass panels, English and Chinese (~40 s each)
npm run stills -- --lang en --times 3.3,9.9,21    # a few frames → out/stills-en/
npm run film -- --lang en         # the English film → out/film-en.mp4 (30.8 s, 1080p60, with sound)
npm run film -- --lang zh         # the Chinese film → out/film-zh.mp4
```

- `--cut teaser` (14.8 s) or `--cut bumper` (6 s) makes the short versions; `--scale 0.5` a 960×540 draft.
- On an Apple-silicon Mac the full film takes 5–7 minutes, the 6-second bumper under a minute.
- To look at any moment in a browser, serve the folder (`python3 -m http.server 8000`) and open
  `http://localhost:8000/kit/film.html?inputs=../inputs.en.json&t=12.3`.
- `--measure` on `stills` also writes each line's box and the frame without type; `npm run contrast -- out/stills-en`
  then prints the contrast of every line against what is really under it.

### English and Chinese

`inputs.en.json` and `inputs.zh.json` are the same film: same shots, cuts and music. Only these differ:

| Field | English | Chinese |
|---|---|---|
| `titles` | written as ad copy, not translated word for word; same in/out times | Chinese title blocks |
| `product.sampleBadge` | Sample product | 示例产品 |
| `endcard.tagline` | Hear the moment. | 听见此刻。 |
| `ui.content` | `content.en.json` | not set (`content.json`) |
| `shots[].panels[].seq` | `media/ui-en/…` | `media/ui-zh/…` |

To add a language: copy `examples/tonnari/ui/content.json` and translate every value (keys stay), copy an inputs file
and change the fields above, then `npm run ui -- --inputs inputs.<lang>.json` and render. Words rendered into the 3D
plates (the song titles on the sleeves) stay as they are; the sample treats them as a multilingual record shop.

## Rendering the 3D plates

The release has the plates, so you only need this to change the world or the cameras. On macOS, `blender` is
`/Applications/Blender.app/Contents/MacOS/Blender`.

```bash
npm run assets      # CC0 models, textures and sky from Poly Haven and ambientCG (~270 MB) → examples/tonnari/blender/assets/
blender -b --factory-startup -P examples/tonnari/blender/hall.py -- --shot S03 --still 30 --samples 36 --out out/plate-test
blender -b --factory-startup -P examples/tonnari/blender/hall.py -- --shot S03 --samples 36 \
  --out kit/media/world/S03 --export kit/media/world/S03.json        # a whole shot, and its camera and panels
```

The released plates use 36 samples per frame with Cycles' denoiser, about 18 s a frame on Apple silicon (Metal), 1,008
frames in all. `--resume` keeps frames already on disk; `--showpanels` draws the glass panels to check a layout.

**On cloud GPUs.** Shots are independent, so they split across machines. On a Linux server with an NVIDIA GPU, install
Blender 5.3, clone this repository, run `npm run assets`, and render with OptiX:

```bash
for s in S01 S02 S03 S04; do      # this machine's share of S01–S14
  blender -b --factory-startup -P examples/tonnari/blender/hall.py -- --shot $s --device OPTIX --samples 36 \
    --out kit/media/world/$s --export kit/media/world/$s.json
done
```

Then copy `kit/media/world/Sxx/` and `Sxx.json` back. `--device` also takes `CUDA`, `HIP`, `ONEAPI`, `METAL` and `CPU`.

## Make it your service

1. **The world.** Think of a physical place that stands for the service, and change its scale so it reads as
   architecture: a map service as a city model, a notes app as a library. Give every feature a place in it. Build it the
   way `hall.py` does: scanned CC0 models and textures, the hero object at real proportions and product-grade detail,
   one low hard sun through the windows so every shot has a lit side, a shadow side and cast shadows.
2. **The interface.** Rebuild the product's screens in HTML like `examples/tonnari/ui/`, driven by `set(t)`. Take every
   word from the product's own app or site and put it in a content file.
3. **The shots.** In `hall.py`, each `@shot` sets a duration, a camera and its glass panels. Place a panel where it
   would stand in the world, then aim it into the frame. Leave one quiet corner (top left or bottom left) for the type.
4. **The plates.** Render each shot with a few spare frames at both ends (`HEAD` / `TAIL`), so cuts can move later.
5. **The inputs.** Register each plate in `shots` (`from` = `HEAD` + 1, `count` = total frames) and write the `titles`.
   A plate that comes out dark or flat gets `"grade": [lift, gamma]`, which lifts the shadows and leaves white alone.
6. **The music.** Generate a 45–60 s track, run `python3 tools/beats.py track.mp3` to find its bars and sections, cut it
   to length on bar lines, and move the shots' in and out points onto the beat (the spare frames make that free). Both
   languages share one track and one set of cuts.

The rules the sample follows for type (two positions, two sizes, contrast measured on the real frame, one accent bar),
for pacing and for light are in [docs/GUIDE.md](docs/GUIDE.md).

## Use it with an agent

`skills/product-launch-film/SKILL.md` teaches Claude Code or Codex to make a launch film for your product with this
project. Install it with:

```bash
npx skills add flowith-ai/product-launch-film --skill product-launch-film
```

## Layout

```
inputs.en.json, inputs.zh.json   everything one film says, English and Chinese
kit/                film.html (the film), js/ (stage3d.js, film2.js, engine.js), css/, fonts/, vendor/three/,
                    media/world/ (camera JSON; plates from npm run plates), media/music/, media/sfx/, styles/
examples/tonnari/   the sample product: blender/ (the world), ui/ (the app), site/ (its website), brand/, covers/,
                    audio/cues.json (the mix: music and 22 effects)
tools/              film, render, render-safe, stills, build-ui, mix2, beats, contrast, fetch scripts
skills/             the agent skill
docs/               the guide, README images
```

## Licence

The code and the original assets in this repository are released under the [MIT licence](LICENSE): the scripts, the
Tonnari sample product (name, logo, app screens, website, covers drawn in code) and the Blender world. Third-party
material keeps its own licence, listed file by file in [LICENSES.md](LICENSES.md): fonts under the SIL Open Font
License (Inter, Instrument Serif, Noto Sans SC, Noto Serif SC), three.js under MIT, models, textures, sky and cover
photos from Poly Haven and ambientCG under CC0, and sound effects from Freesound under CC0. The soundtrack was
generated with the music model on a Flowith canvas; see [NOTICE](NOTICE).

Tonnari is fictional; `tonnari.example` is a reserved example domain. The film shows no real brand, logo or person.

Made with Claude Code on [Flowith](https://flowith.io/?utm_source=github&utm_medium=readme&utm_campaign=product-launch-film&utm_content=footer).
