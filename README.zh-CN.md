# 产品发布宣传片

[English](README.md) · **中文**

<a href="https://github.com/flowith-ai/product-launch-film/releases/download/v1/product-launch-film-zh.mp4"><img src="docs/hero.webp" width="960" alt="示例片里的 10 秒：阳光大厅里一台巨大的唱机，唱片上立着橡木唱片箱和听歌角，App 界面立在上方的玻璃屏上"></a>

<a href="https://flowith.io/community/product-launch-film-your-service-as-a-world?utm_source=github&utm_medium=readme&utm_campaign=product-launch-film&utm_content=hero-button-zh"><img src="docs/btn-remix.zh.svg" height="48" alt="在 Flowith 上做同款"></a>&nbsp;
<a href="#快速开始"><img src="docs/btn-run.zh.svg" height="48" alt="自己本地跑"></a>

一支 30 秒的 App / 线上服务发布片，全部用代码做：Blender Python 搭 3D 世界，HTML/JS 做界面和字，ffmpeg 合成。
没有剪辑时间线，也没有 `.blend` 文件：每个镜头都是一段 Python 脚本或一个网页。整个工程用 Claude Code 写出来、一轮轮改出来。

做法是：给服务搭一个能代表它的 3D 世界，产品自己的界面用代码重建，装在立在世界里的玻璃屏上。示例产品是虚构的音乐服务
**Tonnari**（片中标「示例产品」）。它的世界是阳光大厅里一台 80 倍大的唱机：黑胶是地面，实木唱片箱里立着 2.6 米的封套，
代表曲库；四个听歌角代表「同听」的四座城市；唱臂是一座建筑，唱针走过的声槽亮起一线青绿。

片子有中文、英文两种语言。换一个 inputs 文件，片中的字、玻璃屏里的 App 界面和落版一起换。同一个工程还能出 15 秒预告和
6 秒短版。

在 [Flowith 社区观看](https://flowith.io/community/product-launch-film-your-service-as-a-world?utm_source=github&utm_medium=readme&utm_campaign=product-launch-film&utm_content=intro-zh)，
或在画布上做你自己的版本。完整成片：[中文](https://github.com/flowith-ai/product-launch-film/releases/download/v1/product-launch-film-zh.mp4) ·
[英文](https://github.com/flowith-ai/product-launch-film/releases/download/v1/product-launch-film-en.mp4)（MP4，1080p60，各 34 MB）。

- **在 Flowith 上做同款**：不用安装。模板在 Flowith 画布上由云端 Agent 来跑，画布上有音乐和配音模型，可以给你的片子做配乐。
- **自己本地跑**：照下面的步骤，在你自己的电脑上出片。

## 怎么做的

```
examples/tonnari/blender/hall.py ──► Blender Cycles ──┬─► 3D 底片：JPEG 帧，30 fps ──────────────┐
                                                      └─► 每帧的相机和玻璃屏位置（JSON）────────┤
examples/tonnari/ui/（用 HTML 重建的 App）──► headless Chrome ──► 界面序列帧 ──────────────────┤
                                                                                                ▼
                     kit/film.html：three.js 用同一台相机把玻璃屏放回底片的空间里；
                     字是 DOM；inputs.<语言>.json 写着片子里的全部内容
                                                                                                │ headless Chrome
                                                                                                │ 逐帧渲染，60 fps
examples/tonnari/audio/cues.json ──► tools/mix2.mjs（配乐 + 22 处音效，−14 LUFS）──► ffmpeg ◄──┘ ──► film.mp4
```

- **世界（`examples/tonnari/blender/`）**：`hall.py` 从零搭出整个示例世界：大厅、24 米的黑胶、实木唱片箱和封套、
  用扫描级 CC0 家具布置的听歌角，以及 14 个镜头的机位。每个镜头渲成 JPEG 帧序列，前后多留几帧，以后按配乐挪剪辑点不用重渲；
  同时逐帧导出相机和每块玻璃屏的位置。玻璃屏在 Blender 里是看不见的发光面，所以它们照在世界里的光和反射是真的。
  `tonearm80.py` 是 80 倍大的唱臂，按真唱臂的几何（有效长度、偏置角）建模。
- **界面（`examples/tonnari/ui/`）**：六个 App 界面（此刻电台、正在播放、空间音频、同听、曲库、网页播放器），都是按时间
  驱动的 HTML（`set(t)`）。界面上所有的字都在 `content.json`（中文）和 `content.en.json`（英文）里。
  `tools/build-ui.mjs` 用 headless Chrome 把每个镜头要的界面录成序列帧。
- **片子（`kit/`）**：`film.html` 就是片子本身，一个网页。`js/stage3d.js` 画底片（30 fps 底片帧间混合成 60 fps）
  和 three.js 玻璃屏：透射、清漆、倒角高光，景深按 Blender 相机算，再加颗粒、暗角和转场。`js/film2.js` 是导演：
  哪个镜头在画面里、字块（数字会计数）、示例产品角标、落版。
- **渲染（`tools/`）**：`render.mjs` 在 headless Chrome 里打开页面，一帧一帧要画面（`window.__seek(t)`），交给 ffmpeg 编码；
  `render-safe.mjs` 分段渲染、带看门狗，最后不重编码拼起来；`film.mjs` 一条命令做完混音、渲染、合成。
  `mix2.mjs` 按 cue 表摆配乐和音效；`beats.py` 找出一条音乐的小节线和段落，让剪辑点落在拍子上；
  `stills.mjs` 和 `contrast.py` 按实际画面量每一行字的对比度。

另外带了两种舞台可以起步：three.js 的暗场摄影棚（`kit/styles/dark-studio.html`），Blender 的雨夜街道巨幕
（`examples/tonnari/blender/billboard.py`）。

## 快速开始

需要：Node 22+、ffmpeg、Chrome（没有就用 `npm run chrome`）。Python 3 + numpy 只在跑 `contrast.py` 和 `beats.py`
时需要；Blender 5.3 只在自己渲 3D 底片时需要。在 Apple 芯片的 macOS 上测过。

```bash
git clone https://github.com/flowith-ai/product-launch-film.git && cd product-launch-film
npm install
npm run chrome                    # 下载 Chrome for Testing 到 .chrome/（装了 Chrome 可以跳过，或设 CHROME_PATH）
npm run plates                    # 从 Release 下载 3D 底片 S01–S14（约 270 MB）和字体、封面（约 100 MB）
npm run ui                        # 生成玻璃屏里的 App 界面，中英文两套（每套约 40 秒）
npm run stills -- --lang zh --times 3.3,9.9,21    # 出几张静帧 → out/stills-zh/
npm run film -- --lang zh         # 中文版 → out/film-zh.mp4（30.8 秒，1080p60，带声音）
npm run film -- --lang en         # 英文版 → out/film-en.mp4
```

- 加 `--cut teaser`（14.8 秒）或 `--cut bumper`（6 秒）出短版；加 `--scale 0.5` 出 960×540 草稿。
- 在 Apple 芯片的 Mac 上，整片 5–7 分钟，6 秒短版不到 1 分钟。
- 想在浏览器里看某一秒：在仓库目录跑 `python3 -m http.server 8000`，打开
  `http://localhost:8000/kit/film.html?inputs=../inputs.zh.json&t=12.3`。
- `stills` 加 `--measure` 会同时导出每行字的位置和去掉字的底图，再跑 `npm run contrast -- out/stills-zh`，
  就能看到每行字对实际底图的对比度。

### 中文和英文

`inputs.zh.json` 和 `inputs.en.json` 是同一支片：镜头、剪辑、配乐完全一样，只有这些不同：

| 字段 | 中文 | 英文 |
|---|---|---|
| `titles` | 中文字块 | 按广告口吻重写的短句，不是逐字翻译；出入时间和中文一样 |
| `product.sampleBadge` | 示例产品 | Sample product |
| `endcard.tagline` | 听见此刻。 | Hear the moment. |
| `ui.content` | 不写（用 `content.json`） | `content.en.json` |
| `shots[].panels[].seq` | `media/ui-zh/…` | `media/ui-en/…` |

加一种语言：复制 `examples/tonnari/ui/content.json` 把所有值换成新语言（键不变），复制一份 inputs 改上表各项，
然后 `npm run ui -- --inputs inputs.<语言>.json`，再出片。渲进 3D 底片里的字（封套上的歌名）不随语言变，
示例片把它当成多语种唱片店的一部分。

## 渲染 3D 底片

Release 里已经有底片，只有想改世界或机位时才需要自己渲。macOS 上的 `blender` 是
`/Applications/Blender.app/Contents/MacOS/Blender`。

```bash
npm run assets      # 从 Poly Haven 和 ambientCG 下载 CC0 模型、贴图、天空（约 270 MB）→ examples/tonnari/blender/assets/
blender -b --factory-startup -P examples/tonnari/blender/hall.py -- --shot S03 --still 30 --samples 36 --out out/plate-test
blender -b --factory-startup -P examples/tonnari/blender/hall.py -- --shot S03 --samples 36 \
  --out kit/media/world/S03 --export kit/media/world/S03.json        # 整个镜头，连同相机和玻璃屏数据
```

Release 里的底片每帧 36 采样，开 Cycles 降噪，在 Apple 芯片（Metal）上约 18 秒一帧，一共 1,008 帧。
`--resume` 保留已经渲好的帧；`--showpanels` 把玻璃屏画出来看构图。

**在云端 GPU 上渲。** 镜头之间互不依赖，可以分给几台机器。在装了 NVIDIA 显卡的 Linux 服务器上装好 Blender 5.3，
克隆本仓库，跑 `npm run assets`，然后用 OptiX 渲：

```bash
for s in S01 S02 S03 S04; do      # 这台机器分到的镜头
  blender -b --factory-startup -P examples/tonnari/blender/hall.py -- --shot $s --device OPTIX --samples 36 \
    --out kit/media/world/$s --export kit/media/world/$s.json
done
```

渲完把 `kit/media/world/Sxx/` 和 `Sxx.json` 拷回来。`--device` 还可以是 `CUDA`、`HIP`、`ONEAPI`、`METAL`、`CPU`。

## 换成你的服务

1. **世界**：想一个能代表这个服务的实体世界，再加一个尺度上的变化，让它读起来像建筑，比如地图服务做成城市沙盘，
   笔记服务做成图书馆。每个功能在世界里占一个地方。照 `hall.py` 的写法搭：扫描级 CC0 模型和贴图；主角物件按真实比例
   做到产品级；一个低角度的硬太阳从窗户进来，每个镜头都有亮面、暗面和投影。
2. **界面**：照 `examples/tonnari/ui/` 用 HTML 重建产品的界面，用 `set(t)` 按时间驱动。每个字都要来自产品自己的 App
   或官网，写进 content 文件。
3. **镜头表**：在 `hall.py` 的 `@shot` 里写每个镜头的时长、机位和玻璃屏。玻璃屏按「站在世界里的某处」来放，再让它落在
   画面的某个位置。给字块留一个安静的角（左上或左下）。
4. **底片**：每个镜头前后各留几帧余量（`HEAD` / `TAIL`），以后挪剪辑点不用重渲。
5. **inputs**：在 `shots` 里登记底片（`from` = `HEAD` + 1，`count` 是总帧数），写 `titles`。底片偏暗或偏平时加
   `"grade": [lift, gamma]`，只提暗部，白不动。
6. **配乐**：做一段 45–60 秒的配乐，用 `python3 tools/beats.py 配乐.mp3` 找出小节线和段落，按小节线剪成片长，
   再把镜头的入出点挪到拍子上（底片有余量，不用重渲）。两种语言共用一条配乐和同一套剪点。

示例片对字（两种位置、两层字号、按实际画面量对比度、一条强调短横）、节奏和光的规则写在
[docs/GUIDE.zh-CN.md](docs/GUIDE.zh-CN.md)。

## 交给 Agent 用

`skills/product-launch-film/SKILL.md` 教 Claude Code 或 Codex 用这个工程给你的产品出片。安装：

```bash
npx skills add flowith-ai/product-launch-film --skill product-launch-film
```

## 目录

```
inputs.zh.json, inputs.en.json   一支片的全部内容，中文和英文
kit/                film.html（片子本身）、js/（stage3d.js、film2.js、engine.js）、css/、fonts/、vendor/three/、
                    media/world/（相机 JSON；底片用 npm run plates 下载）、media/music/、media/sfx/、styles/
examples/tonnari/   示例产品：blender/（世界）、ui/（App）、site/（官网）、brand/、covers/、
                    audio/cues.json（混音：配乐和 22 处音效）
tools/              出片、渲染、分段渲染、静帧、界面、混音、找拍子、对比度、下载脚本
skills/             Agent 技能
docs/               指南、README 用图
```

## 许可

本仓库的代码和原创素材用 [MIT 许可](LICENSE) 发布：脚本、示例产品 Tonnari（名字、Logo、App 界面、官网、代码生成的封面）
和 Blender 世界。第三方素材保留各自的许可，逐个文件列在 [LICENSES.md](LICENSES.md)：字体是 SIL Open Font License
（Inter、Instrument Serif、思源黑体 Noto Sans SC、思源宋体 Noto Serif SC），three.js 是 MIT，Poly Haven 和 ambientCG
的模型、贴图、天空和封面照片是 CC0，Freesound 的音效是 CC0。配乐是用 Flowith 画布上的音乐模型生成的，见 [NOTICE](NOTICE)。

Tonnari 是虚构的产品，`tonnari.example` 是保留给示例用的域名。片中没有真实品牌、Logo 或真人。

用 Claude Code 在 [Flowith](https://flowith.io/?utm_source=github&utm_medium=readme&utm_campaign=product-launch-film&utm_content=footer-zh) 上制作。
