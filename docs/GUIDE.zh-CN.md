# 指南：示例片是怎么搭起来的，遵守哪些规则

[English](GUIDE.md)

一支 30 秒左右的 App / 线上服务发布片。做法是给这个服务搭一个能代表它的 3D 世界，产品自己的界面用代码重建，装在立在世界里的玻璃屏上。

- 片子有 14 个镜头，每隔几秒一块字：一句主句加一行小字，关键数字会计数。最后落在 Logo 和网址上，末尾 2 秒是模板名。
- 同一个工程还能出 15 秒预告和 6 秒 bumper。
- **中文、英文两种语言**：换一个 inputs 文件，片中的字、玻璃屏里的 App 界面、落版和角标一起换。

示例产品是虚构的音乐流媒体 **Tonnari**（`examples/tonnari/`，片中标「示例产品 / Sample product」）。它的世界是阳光中庭里一台 80 倍大的唱机：
- 黑胶是地面；
- 实木唱片箱里立着 2.6 米的封套，代表曲库；
- 四个听歌角代表「同听」的四座城市；
- 唱臂是一座建筑，唱针走过的声槽亮起一线青绿。

中英文成片在 GitHub Release 里。

## 三种舞台

| 舞台 | 做法 | 文件 |
|---|---|---|
| **世界**（默认，示例成片） | Blender Cycles 渲世界底片，同时逐帧导出相机和玻璃屏的位置；three.js 按这份数据把玻璃屏和界面放回同一个空间；字是 DOM | `examples/tonnari/blender/hall.py` + `tonearm80.py`，`kit/film.html` |
| 暗场材质 | 全部 three.js 实时：黑色摄影棚，一道柔光扫过钛框厚玻璃设备，界面最后才亮起 | `kit/styles/dark-studio.html` |
| 城市巨幕 | Blender：雨夜街道，湿沥青，楼上一块巨幕播着界面，相机和屏幕也逐帧导出 | `examples/tonnari/blender/billboard.py` |

## 目录

| 路径 | 是什么 |
|---|---|
| `inputs.zh.json`、`inputs.en.json` | 一支片的全部内容，中文版和英文版各一份。两份的镜头、剪辑和配乐完全一样，只有字和界面不同（见「语言」） |
| `kit/film.html` | 片子本身（网页）。`?inputs=../inputs.zh.json` 选 inputs（默认英文）；`__ready` / `__seek(t)` / `__duration` 给渲染器用；`&cut=teaser` 或 `&cut=bumper` 出剪版；`&scale=0.5` 出草稿；`&t=12.3` 在浏览器里直接看某一秒 |
| `kit/js/stage3d.js` | 3D 舞台：底片按 30 fps 帧间混合成 60 fps；玻璃屏用 MeshPhysicalMaterial（透射、清漆、倒角高光），景深按 Blender 相机算；统一后期（颗粒、暗角、可选辉光）和转场（虚焦、推进、闪白）；每个镜头可以单独提暗部（`grade`） |
| `kit/js/film2.js`、`kit/css/film2.css` | 导演：哪个镜头在画面里；字块（`titles`），数字可以计数；示例产品角标；落版。`theme: "day"` 是浅色主题 |
| `kit/media/world/` | 示例世界的逐帧相机 JSON（`S01.json`–`S14.json`）。底片（`S01`–`S14/####.jpg`，1920×1080，30 fps）约 270 MB，用 `npm run plates` 从 Release 下载，或用 `hall.py` 自己渲 |
| `kit/media/ui-zh/`、`kit/media/ui-en/` | 每块玻璃屏的界面序列帧，中文和英文各一套，用 `npm run ui` 生成 |
| `kit/media/music/`、`kit/media/sfx/` | 配乐（Flowith 画布音乐模型生成；`bgm.mp3` 是按片子剪好的 30.8 秒，`bgm-source.mp3` 是原曲）和 CC0 音效 |
| `examples/tonnari/blender/hall.py` | 世界：大厅、唱机、唱片、实木唱片箱、听歌角、14 个镜头的机位。可调太阳、曝光、采样、渲染设备（`--device`）；`--showpanels` 把玻璃屏的位置画出来看构图 |
| `examples/tonnari/blender/tonearm80.py` | 产品级唱臂：真尺寸 ×80，按切线几何算有效长度和偏置角 |
| `examples/tonnari/blender/assets/` | CC0 模型、贴图、天空（Poly Haven、ambientCG），用 `npm run assets` 下载，每个模型目录带 `meta.json`（作者、原站链接） |
| `examples/tonnari/ui/` | App 界面：此刻电台、正在播放、空间音频、同听房间、曲库、网页播放器。都是按时间驱动的 HTML（`panel.html?screen=radio&t=1.2`）。界面上所有的字在 `content.json`（中文）和 `content.en.json`（英文）里，`&content=` 选用哪份 |
| `examples/tonnari/site/`、`brand/`、`covers/` | 示例官网、Logo，以及 64 张封面（代码生成，没有人像） |
| `examples/tonnari/audio/cues.json` | 示例片的混音 cue 表：配乐、22 处音效的时间和音量 |
| `tools/film.mjs` | 一条命令出片：混音 →（剪版切混音）→ 逐帧渲染 → 合成 |
| `tools/render.mjs`、`tools/render-safe.mjs` | 逐帧渲染器（headless Chrome + ffmpeg）；分段加看门狗的包装 |
| `tools/build-ui.mjs`、`tools/uiseq.mjs` | 按 inputs 里的玻璃屏渲界面序列帧 |
| `tools/stills.mjs` | 一次加载页面出多张静帧，用来自审和做封面；`--measure` 同时导出每行字的位置和一张只隐藏字母的底图 |
| `tools/contrast.py` | 用 `--measure` 的结果算每行字对实际底图的对比度（见「字」） |
| `tools/mix2.mjs`、`tools/beats.py` | 混音（音乐、音效按 cue 表摆好，响度做到 −14 LUFS、真峰 ≤ −1）；看一条音乐的重音和段落，把剪辑点挪到重音上 |
| `tools/fetch-plates.sh`、`tools/fetch-assets.sh` | 下载 Release 里的底片和素材包；下载 Blender 世界要的 CC0 资源 |

## 字

每个镜头最多一块字，规则全片统一。

**位置只有两种。**
- 常规字块左对齐，在同一套网格上：
  - 左上：`"pos": "ul"`，左 128 px、顶 132 px；
  - 左下：`"pos": "ll"`，左 128 px、底 128 px。
  - 哪个角安静、对比度够，就放哪个（见下面的对比度）。示例片的下三分之一大多是黑胶，所以常规位在左上，只有 S08、S13 在左下。
- 居中（`"pos": "center"`，`y` 指定高度）只给开场字标和落版。
- 字不压玻璃屏。

**层级：只有两层。**
- 主句 80 px（Inter / 思源黑体，字重 600）。
- 小字 32 px（520），主副比固定 2.5 : 1。居中块同比放大（104 / 42 px）。
- 不加眉题和小标签。片中任何字都不小于 30 px（1080p），包括右上角的示例产品角标。

**颜色。**
- 亮场用近黑墨色：主句 `#0E0F12`，小字 `#2F3238`。
- 强调色只出现在一处：每块主句上方左对齐的一条短横，40 × 4 px，离字顶约 16 px，全片统一。开场和落版不加；某块不要短横，写 `"bar": false`。
- 字压在深色上时（示例片 S13 的黑胶）用 `"tone": "light"`，换成白字。
- 底图撑不住对比度时，加 `"scrim": 0.45` 这样的极淡局部底（0–1 是强度，`true` = 1）。它是径向渐变，不是色块。

**对比度按实际画面测。** 目标：主句 ≥ 3 : 1，小字和其他字 ≥ 4.5 : 1。

```bash
npm run stills -- --lang en --times 3.3,4.9,8.6,13.3,21 --outdir out/measure --measure
npm run contrast -- out/measure     # 每行字：最不利值、中位数、目标；最后一行是不达标的行数
```

深色字按框内第 10 百分位的背景算，浅色字按第 90 百分位算，也就是框里最不利的那一成像素。

**字块写法**（`inputs.titles`，每块一个对象）：

```json
{ "id": "S06", "in": 9.1, "out": 10.45, "pos": "ul", "main": "48 songs. 3 hr 12 min.", "sub": "Rainy night, driving home · Ready" }
{ "id": "S05", "in": 7.55, "out": 8.95, "pos": "ul", "count": { "from": 10, "to": 120, "suffix": " million songs", "dur": 0.9 }, "sub": "Every song, ready for your moment." }
{ "id": "S13", "in": 20.2, "out": 21.55, "pos": "ll", "tone": "light", "scrim": true, "main": "Turning for you." }
{ "id": "S02", "in": 2.05, "out": 3.9, "pos": "center", "y": 118, "logo": "wordmark", "sub": "One library, every moment." }
```

- 字块至少每 5 秒出现一次（示例片最长间隔 4.35 秒）。
- 每块停留 1.35–1.85 秒：英文主句 4 个词以内、小字 6 个词以内，中文小字 14 个字以内。

## 语言

`inputs.zh.json` 是中文，`inputs.en.json` 是英文。两份只有这些不同：

| 字段 | 中文 | 英文 |
|---|---|---|
| `lang` | `"zh"` | `"en"` |
| `titles` | 中文字块 | 英文字块：按广告口吻重写的短句，不是逐字翻译；出入时间和中文一样 |
| `product.sampleBadge` | 示例产品 | Sample product |
| `endcard.tagline` | 听见此刻。 | Hear the moment. |
| `endcard.templateName` | 产品发布宣传片 · Flowith 社区模板 | Product Launch Film · Flowith Community Template |
| `ui.content` | 不写（`content.json`） | `content.en.json` |
| `shots[].panels[].seq` | `media/ui-zh/…` | `media/ui-en/…` |

**加一种语言。**
1. 复制 `examples/tonnari/ui/content.json`，把所有字换成新语言。键不变，不用改代码。歌名不翻译：曲库是多语种的，界面主推的曲目可以换成那种语言的歌。
2. 复制一份 inputs（`inputs.<lang>.json`）：
   - 改上表各项；
   - `ui.content` 指向新的 content 文件；
   - `panels[].seq` 换一个目录。
3. 跑 `npm run ui -- --inputs inputs.<lang>.json` 生成界面序列帧。
4. 出静帧量对比度，再出片。

底片里渲死的字（示例片唱片封套上的中英文歌名）不随语言变。示例片把它当成多语种唱片店的一部分。

## 换成你的服务

1. **世界**：想一个能代表这个服务的实体世界，再加一个尺度上的变化，让它读起来像建筑。比如地图服务做成城市沙盘，笔记服务做成图书馆。每个功能在世界里占一个地方。照 `hall.py` 的写法搭：
   - 扫描级 CC0 模型和贴图；
   - 主角物件按真实尺寸做到产品级；
   - 一个低角度的硬太阳从窗户进来，画面要有亮面、暗面和投影；
   - 主体镜头里不要出现简单几何体。
2. **界面**：照 `examples/tonnari/ui/` 用 HTML 重建产品的界面，`set(t)` 按时间驱动。每个字都要来自产品自己的 App 或官网，写进 `content.json`；强调色只给焦点。
3. **镜头表**：在 `hall.py` 的 `@shot` 里写每个镜头的时长、机位和玻璃屏。玻璃屏的位置按「站在世界里的某处」来定，再用 `aim()` 让它落在画面的某个位置。界面镜头里相机可以跟着世界一起转（`ride()`）。规划机位时，给字块留一个安静的角（左上或左下）。
4. **底片**：每个镜头前后各留几帧余量（`HEAD` / `TAIL`），以后按配乐挪剪辑点就不用重渲：

   ```bash
   blender -b --factory-startup -P examples/tonnari/blender/hall.py -- --shot S03 --res 1920x1080 --samples 36 \
     --out kit/media/world/S03 --export kit/media/world/S03.json
   ```
5. **inputs**：
   - `shots` 登记底片和入出点。`from` = `HEAD` + 1，`count` 是总帧数。
   - `titles` 按「字」一节写。
   - 底片偏暗或偏平时，在镜头上加 `"grade": [lift, gamma]`（例如 `[0.0, 0.72]`），在显示空间里提暗部，白不动。示例片每个镜头都调到平均亮度 170–185、最暗一成 90 上下。
6. **配乐**：用音乐模型生成一段 45–60 秒的配乐（Flowith 画布上就有）。
   - 把「一分钟的完整乐段」写进描述。只给时长参数时，模型常常只出十几秒。
   - 其余只写情绪和段落：明亮、逐步推进、后段最饱满、最后收在一个长音上。不写速度、调性、乐器名、风格流派或品牌名。
   - 被版权过滤拦下时，换个说法再试。
   - 用 `tools/beats.py` 找出小节线和段落，再按小节线剪成片长：大段落在一个功能镜头上，镲或重音落在高潮镜头上，最后的和弦落在网址上。
   - 镜头的入出点挪到拍子上（底片有余量，不用重渲）。两种语言共用一条配乐和同一套剪点。

## 出片

```bash
npm run film -- --lang zh                 # 正片 30.8 秒 → out/film-zh.mp4
npm run film -- --lang zh --cut teaser    # 14.8 秒预告
npm run film -- --lang zh --cut bumper    # 6 秒短版
```

- `film.mjs` 先按 cue 表混音；剪版的声音从正片混音里按同样的段切出来（段落都在小节线上），拼好后再做一遍响度；
  然后分段渲染画面、合成。
- 剪版的时长看 `window.__duration`。
- 社交版：正片用 x264 `-crf 18 -maxrate 10M -bufsize 20M` 重压，AAC 192k。
- 封面：高潮那一帧（示例片 21.1 s）。

## 自查

- **字**：`contrast.py` 最后一行是「0 below target」；每块字都不压玻璃屏，不出安全边距。
- **节奏**：14 个镜头约 26 秒，平均每个镜头 ≤ 3 秒；字块至少每 5 秒一次。
- **光**：每个世界镜头都有亮面、暗面和深色点缀（亮场最暗一成的亮度在 90 上下）。
- **界面**：屏上每个字都在官网或 App 里有；每块屏的封面、标题、播放键在 1080p 下都看得清。
- **落版**：网址至少停 2 秒，最后 2 秒是模板名。
- **成片**：逐帧看有没有突变、闪烁、抖动；量响度（−14 LUFS，真峰 ≤ −1 dBTP）；再看一张 16 格联系表。
