# Guide: how the sample film is put together, and the rules it follows

[中文](GUIDE.zh-CN.md)

The film has 14 shots. Every few seconds a title block appears: one main line and one smaller line, and key numbers
count up. It ends on the logo and the URL; the last 2 seconds show the template name. The same project cuts a 15-second
teaser and a 6-second bumper (`inputs.cuts`).

## Three stages

| Stage | How | Files |
|---|---|---|
| **World** (default, the sample film) | Blender Cycles renders the world plates and exports the camera and the glass panels for every frame; three.js puts the panels and the interface back into the same space from that data; the type is DOM | `examples/tonnari/blender/hall.py` + `tonearm80.py`, `kit/film.html` |
| Dark studio | All three.js, in real time: a black studio, a soft light sweeping across a titanium-framed glass device, the screen lighting up last | `kit/styles/dark-studio.html` |
| City billboard | Blender: a rainy street at night, wet asphalt, a giant billboard playing the interface; camera and screen exported per frame | `examples/tonnari/blender/billboard.py` |

## The page

`kit/film.html` is the film. Query parameters:

- `?inputs=../inputs.en.json` chooses the inputs (default English);
- `&cut=teaser` or `&cut=bumper` plays a cut (segments of film time back to back, from `inputs.cuts`);
- `&scale=0.5` draws a half-size draft; `&t=12.3` shows that second when you open the page in a browser.

For renderers it exposes `window.__ready` (a promise), `window.__seek(t)` (draw the frame at `t` seconds; a pure
function of `t`) and `window.__duration`. Any frame renderer that follows that contract works; `tools/render.mjs` is
the one used here.

`kit/js/stage3d.js` blends the 30 fps plates into 60 fps, draws the glass panels with MeshPhysicalMaterial
(transmission, clear coat, bevel highlights), takes depth of field from the Blender camera, and adds grain, vignette,
optional bloom and the transitions (blur, push, flash). A shot can lift its shadows with `grade`.

`kit/js/film2.js` is the director: which shot is on screen, the title blocks (`titles`, with counting numbers), the
sample badge and the end card. `theme: "day"` is the light theme the sample uses.

## Type

At most one title block per shot, and the same rules across the film.

**Two positions only.**
- Regular blocks are left-aligned on one grid: top left (`"pos": "ul"`, 128 px from the left, 132 px from the top) or
  bottom left (`"pos": "ll"`, 128 px from the left and the bottom). Use whichever corner is quiet and has the contrast.
  In the sample, the lower third is mostly record, so the regular position is top left; only S08 and S13 use bottom left.
- Centred (`"pos": "center"` with `y`) only for the opening wordmark and the end card.
- Type never sits on a glass panel.

**Two levels only.**
- Main line 80 px (Inter / Noto Sans SC, weight 600); smaller line 32 px (520), a fixed 2.5 : 1 ratio. Centred blocks
  scale up together (104 / 42 px).
- No eyebrows or small labels. Nothing in the film is smaller than 30 px at 1080p, the sample badge included.

**Colour.**
- On a bright plate, near-black ink: main `#0E0F12`, smaller `#2F3238`.
- The accent colour appears in one place: a short bar, 40 × 4 px, above each main line, left-aligned, about 16 px above
  the cap height. Not on the opening or the end card; `"bar": false` turns it off for a block.
- Type over something dark (the record in S13) uses `"tone": "light"`.
- Where the frame cannot hold the contrast, `"scrim": 0.45` adds a faint local radial ground (0–1, `true` = 1).

**Contrast is measured on the real frame.** Targets: main lines ≥ 3 : 1, smaller lines and other text ≥ 4.5 : 1.

```bash
npm run stills -- --lang en --times 3.3,4.9,8.6,13.3,21 --outdir out/measure --measure
npm run contrast -- out/measure     # per line: worst case, median, target; the last line counts the lines below target
```

Dark type is rated against the 10th percentile of the background inside its box, light type against the 90th: the
least favourable tenth of the pixels.

**Writing a block** (`inputs.titles`, one object each):

```json
{ "id": "S06", "in": 9.1, "out": 10.45, "pos": "ul", "main": "48 songs. 3 hr 12 min.", "sub": "Rainy night, driving home · Ready" }
{ "id": "S05", "in": 7.55, "out": 8.95, "pos": "ul", "count": { "from": 10, "to": 120, "suffix": " million songs", "dur": 0.9 }, "sub": "Every song, ready for your moment." }
{ "id": "S13", "in": 20.2, "out": 21.55, "pos": "ll", "tone": "light", "scrim": true, "main": "Turning for you." }
{ "id": "S02", "in": 2.05, "out": 3.9, "pos": "center", "y": 118, "logo": "wordmark", "sub": "One library, every moment." }
```

- A block at least every 5 seconds (the sample's longest gap is 4.35 s).
- Each block stays 1.35–1.85 s: an English main line of 4 words at most and a smaller line of 6; a Chinese smaller line
  of 14 characters at most.

## Languages

`inputs.en.json` and `inputs.zh.json` differ only in `lang`, `titles`, `product.sampleBadge`, `endcard.tagline`,
`endcard.templateName`, `ui.content` and the panels' `seq` folders. English titles are rewritten as ad copy, not
translated word for word, and keep the Chinese in/out times.

To add a language:
1. Copy `examples/tonnari/ui/content.json` and replace every value; the keys stay and no code changes. Song titles are
   not translated (the catalogue is multilingual); the featured tracks can be swapped for songs in that language.
2. Copy an inputs file, change the fields above, point `ui.content` to the new content file and the panels' `seq` to a
   new folder.
3. `npm run ui -- --inputs inputs.<lang>.json` builds the screens; then measure stills and render.

Words rendered into the plates (the song titles on the sleeves) do not change with the language.

## Making it your service

1. **World.** A physical world that stands for the service, with a change of scale so it reads as architecture (a map
   service as a city model, a notes service as a library). Every feature gets a place. Following `hall.py`: scanned CC0
   models and textures; the hero object at real proportions and product-grade detail; one low, hard sun through the
   windows, so the frame has a lit side, a shadow side and cast shadows; no plain primitives in a hero shot.
2. **Interface.** Rebuild the screens in HTML like `examples/tonnari/ui/`, driven by `set(t)`. Every word comes from the
   product's own app or site and goes in the content file. The accent colour only for focus.
3. **Shots.** In `hall.py`, each `@shot` sets the duration, the camera and the panels. Place a panel where it would stand
   in the world, then `aim()` it to a spot in the frame. In interface shots the camera can ride with the world (`ride()`).
   Plan a quiet corner (top left or bottom left) for the type.
4. **Plates.** Spare frames at both ends of each shot (`HEAD`, `TAIL` in `hall.py`), so cuts can move to the music later
   without a re-render:

   ```bash
   blender -b --factory-startup -P examples/tonnari/blender/hall.py -- --shot S03 --res 1920x1080 --samples 36 \
     --out kit/media/world/S03 --export kit/media/world/S03.json
   ```
5. **Inputs.** `shots` registers each plate with its in and out points (`from` = `HEAD` + 1, `count` = total frames).
   `titles` as above. A dark or flat plate gets `"grade": [lift, gamma]` (e.g. `[0.0, 0.72]`), which lifts the shadows
   in display space and leaves white alone. The sample grades every shot to a mean brightness of 170–185 with the
   darkest tenth around 90.
6. **Music.** A 45–60 s track. With a text-to-music model, ask for "a complete one-minute piece" (a duration setting
   alone often gives a much shorter clip) and describe only mood and shape: bright, building step by step, fullest
   towards the end, ending on a long held note. Then `python3 tools/beats.py track.mp3` shows the bars and sections:
   cut on bar lines, put a section change on a feature shot, a hit on the climax, the last chord on the URL. Move the
   shots' in and out points onto the beat (the spare frames make that free). Both languages share one track and one set
   of cuts. The mix is a cue list (`examples/tonnari/audio/cues.json`): music, effects, their times and gains;
   `tools/mix2.mjs` lays them out and normalises to −14 LUFS, true peak ≤ −1 dBTP.

## Output

```bash
npm run film -- --lang en                 # master, 30.8 s → out/film-en.mp4
npm run film -- --lang en --cut teaser    # 14.8 s
npm run film -- --lang en --cut bumper    # 6 s
```

`film.mjs` mixes the cue list, cuts the mix for a short version (the same segments as the picture, re-normalised),
renders the page in segments with a watchdog and muxes. For a smaller social copy, re-encode the master with x264
`-crf 18 -maxrate 10M -bufsize 20M` and AAC 192k. The cover is the climax frame (21.1 s in the sample).

## Checks before anyone watches

- **Type:** `contrast.py` ends with "0 below target"; no block on a glass panel or outside the safe margin.
- **Pace:** 14 shots in about 26 s, at most 3 s a shot on average; a title block at least every 5 s.
- **Light:** every world shot has a lit side, a shadow side and dark accents.
- **Interface:** every word on screen exists on the product's site or app; covers, titles and play buttons read at 1080p.
- **End card:** the URL holds for at least 2 s; the last 2 s are the template name.
- **Film:** step through it frame by frame for jumps, flicker and stutter; check loudness (−14 LUFS, true peak ≤ −1 dBTP).
