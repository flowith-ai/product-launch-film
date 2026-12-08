# Third-party material and its licences

Everything in this repository that was not made for it, file by file. The rest (code, the Tonnari sample product, the
Blender world) is original and under the [MIT licence](LICENSE). Only material whose licence allows commercial use and
redistribution is included: CC0, MIT and the SIL Open Font License.

**Checked:** no AI-generated people, no real person, face or readable real-world sign in any frame; no real brand's
product, logo or interface; the sample product is marked "Sample product" in the film and on its website.

## Fonts (SIL Open Font License 1.1)

| Font | Used for | Upstream | Files |
|---|---|---|---|
| Inter (variable) | The film's type in English, big numbers, the app and website in Latin script | [rsms/inter](https://github.com/rsms/inter) via Google Fonts `ofl/inter` | `kit/fonts/Inter[opsz,wght].ttf`, licence `kit/fonts/licenses/OFL-inter.txt` |
| Noto Sans SC (variable) | The film's type in Chinese, the app and website in Chinese, the end card | Google Fonts `ofl/notosanssc` (Google, Adobe) | `kit/fonts/NotoSansSC[wght].ttf` (media pack), licence `OFL-notosanssc.txt` |
| Instrument Serif (Regular, Italic) | Serif titles on the sample website and covers; the night theme | Google Fonts `ofl/instrumentserif` (Rodrigo Fuenzalida, Jordan Egstad) | `kit/fonts/InstrumentSerif-*.ttf`, licence `OFL-instrumentserif.txt` |
| Noto Serif SC (variable) | Song titles in the app, website and covers; the night theme in Chinese | Google Fonts `ofl/notoserifsc` (Google, Adobe) | `kit/fonts/NotoSerifSC[wght].ttf` (media pack), licence `OFL-notoserifsc.txt` |

The two Noto fonts (43 MB) are in `media-v1.zip` on the release, downloaded by `npm run plates`, with their licences.

## Code

| Item | Source | Licence | Where |
|---|---|---|---|
| three.js r187: `three.module.js`, `three.core.js`, and from `examples/jsm` the postprocessing passes, shaders, the rect-area light libraries, `RoundedBoxGeometry`, `Reflector` | npm `three@0.187.0`, mrdoob and three.js authors | MIT ([`kit/vendor/three/LICENSE`](kit/vendor/three/LICENSE)) | `kit/vendor/three/` |
| Chrome / Chrome for Testing, Blender, ffmpeg | their official downloads | their own licences; used as tools only, not distributed here | — |

## 3D world: models, textures, sky (CC0 1.0)

Not stored in git. `npm run assets` (`tools/fetch_assets.py`) downloads them from the sites below into
`examples/tonnari/blender/assets/`, with a `meta.json` (author, page) next to each model. Only needed to render the
plates yourself. Poly Haven and ambientCG publish everything under CC0 1.0: commercial use allowed, no attribution
required. Authors are listed as thanks.

| Asset | Used for | Page | Authors |
|---|---|---|---|
| Modern Arm Chair 01 | listening corners, hall | https://polyhaven.com/a/modern_arm_chair_01 | Vibrant Nordic |
| Mid Century Lounge Chair | listening corners | https://polyhaven.com/a/mid_century_lounge_chair | Kuutti Siitonen |
| Side Table 01 | listening corners | https://polyhaven.com/a/side_table_01 | James Ray Cock |
| Coffee Table Round 01 | listening corners | https://polyhaven.com/a/coffee_table_round_01 | Ulan Cabanilla |
| Modern Coffee Table 01 | listening corners, hall | https://polyhaven.com/a/modern_coffee_table_01 | Amin |
| Ceramic Vase 01, 02, 04 | details | https://polyhaven.com/a/ceramic_vase_01 (and _02, _04) | James Ray Cock |
| Potted Plant 02, 04 | hall corners, listening corners | https://polyhaven.com/a/potted_plant_02, https://polyhaven.com/a/potted_plant_04 | Rico Cilliers; James Ray Cock |
| Tree Small 02, Island Tree 02 | trees outside the windows | https://polyhaven.com/a/tree_small_02, https://polyhaven.com/a/island_tree_02 | Rico Cilliers; Rob Tuytel, Rico Cilliers |
| HDRI Kloofendal 48d Partly Cloudy (Pure Sky) | sky light and the sky in the windows | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | Greg Zaal, Jarod Guest |
| Plaster003 | walls, floor micro-relief | https://ambientcg.com/view?id=Plaster003 | ambientCG |
| Travertine009 | courtyard paving, lamp bases | https://ambientcg.com/view?id=Travertine009 | ambientCG |
| Wood095 | oak record bins | https://ambientcg.com/view?id=Wood095 | ambientCG |
| Paper001 | sleeve paper, record label | https://ambientcg.com/view?id=Paper001 | ambientCG |
| Cardboard002 | sleeve edges | https://ambientcg.com/view?id=Cardboard002 | ambientCG |
| Carpet016 | rugs | https://ambientcg.com/view?id=Carpet016 | ambientCG |
| Material values (aluminium, stainless steel, brass, chrome, diamond IOR, PVC IOR) | tonearm, platter, record | https://physicallybased.info (data CC0 1.0) | Anton Palmqvist and contributors |

Made for this project (MIT): the tonearm (`tonearm80.py`), the platter and record with real groove geometry near the
stylus, the hall, the oak bins, sleeves and floor lamps (`hall.py`), the record label (`examples/tonnari/tools/label.html`).
The two other stages, the city billboard (`billboard.py`) and the dark studio (`kit/styles/dark-studio.html`), are
original too and use no outside models. No BlenderKit, Sketchfab or CC BY material is used, so the film needs no credits.

## Covers (`examples/tonnari/covers/`)

| Item | Source | Licence |
|---|---|---|
| 12 photographic covers | Square crops of Poly Haven HDRI previews, colour-graded, with original type: rooftop_night (Greg Zaal), sunset_jhbcentral (Dimitrios Savva, Greg Zaal), aarfontein_dawn_2 (Dario Barresi), misty_pines (Greg Zaal), kloppenheim_04 (Greg Zaal), lakeside_night (Greg Zaal, Jarod Guest), qwantani_dusk_2 (Greg Zaal, Jarod Guest), the_sky_is_on_fire (Greg Zaal, Rico Cilliers), goegap_road (Greg Zaal, James Ray Cock), rogland_moonlit_night (Greg Zaal), misty_dawn (Greg Zaal), glasshouse_sunset (Greg Zaal, Jarod Guest); pages at `https://polyhaven.com/a/<id>` | CC0 1.0 ([polyhaven.com/license](https://polyhaven.com/license)). Crops in `covers/photo/`; finished covers in the media pack |
| The other 52 covers | Drawn in code (`covers.js`): gradients, geometry, noise, rain on glass | Original (MIT) |

Every cover was checked at full size: no people, faces, logos or readable real signs. All titles and artists are made up.

## Sample product Tonnari

| Item | Source | Licence |
|---|---|---|
| Name, wordmark, round logo, app icon | Original (`examples/tonnari/brand/`, made by `tools/brand.mjs`) | MIT |
| App screens in Chinese and English | Original HTML/CSS/JS (`examples/tonnari/ui/`); all song titles, artists, lyrics and station names are made up, the English lyrics written separately rather than translated | MIT |
| Sample website | Original (`examples/tonnari/site/`) | MIT |

## Sound effects (CC0 1.0, Freesound)

The 14 files the mix uses, in `kit/media/sfx/`. Each page shows the licence "Creative Commons 0" (checked on
2026-12-07). Authors and pages listed as thanks.

| File | Original title | Author | Page |
|---|---|---|---|
| `dramatic-hit_222517.wav` | Dramatic Hit | qubodup | https://freesound.org/people/qubodup/sounds/222517/ |
| `envelope-slide_444431.wav` | Sliding Envelope.wav | MTJohnson | https://freesound.org/people/MTJohnson/sounds/444431/ |
| `glass-ping_745014.wav` | Glass Ping | tix99 | https://freesound.org/people/tix99/sounds/745014/ |
| `glass-tap_262958.wav` | Glass Tap.wav | Unicornaphobist | https://freesound.org/people/Unicornaphobist/sounds/262958/ |
| `impact-short-heavy_522091.wav` | Pound of Flesh 1 | magnuswaker | https://freesound.org/people/magnuswaker/sounds/522091/ |
| `riser-short_685256.wav` | Riser sound effect short.wav | syntheffects | https://freesound.org/people/syntheffects/sounds/685256/ |
| `shimmer-chime_879797.wav` | Shine Chime | Qvantor | https://freesound.org/people/Qvantor/sounds/879797/ |
| `shimmer-fragment_562196.wav` | snd_fragment_retrieve.wav | gristi | https://freesound.org/people/gristi/sounds/562196/ |
| `sub-impact_394642.wav` | Sub Impact | Poligonstudio | https://freesound.org/people/Poligonstudio/sounds/394642/ |
| `swell-rise_334525.wav` | rise5.wav | soneproject | https://freesound.org/people/soneproject/sounds/334525/ |
| `swoosh-light_59988.wav` | SWOSH-01 44.1kHz | qubodup | https://freesound.org/people/qubodup/sounds/59988/ |
| `swoosh-medium_169867.wav` | swoosh | Halgrimm | https://freesound.org/people/Halgrimm/sounds/169867/ |
| `tick-soft_528561.wav` | Soft UI Button Click | Jummit | https://freesound.org/people/Jummit/sounds/528561/ |
| `whoosh-low_830856.wav` | whoosh low | MeanRaccoon | https://freesound.org/people/MeanRaccoon/sounds/830856/ |

## Music

| File | Source | Terms |
|---|---|---|
| `kit/media/music/bgm-source.mp3` (56.6 s) | Generated for this film with the music model (Seed Audio 1.5) on a Flowith canvas. Prompt (translated): "A complete one-minute piece. Bright, clear, modern; a light groove that builds step by step, opening up and gaining energy, fullest towards the end, finishing on a bright long note that decays naturally." The prompt names no tempo, key, instrument, genre, brand or artist. | Not under the MIT licence; included so the sample film can be rebuilt as released (see [NOTICE](NOTICE)) |
| `kit/media/music/bgm.mp3` (30.8 s) | The same track cut to the film on bar lines: 12.80–36.80 s of the source at film 0 s, 48.80–56.59 s at film 24.0 s | as above |
