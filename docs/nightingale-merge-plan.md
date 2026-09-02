# Nightingale 功能合并方案 B —— 开发计划与验收计划

> 目标：把 Nightingale（Rust + Python 的卡拉 OK 应用）的 KTV 能力合并进 zytv（Electron + Vue 影音管家）。
> 方案 B：**Python 分析管线原样保留**，Rust 核心逻辑用 TypeScript 重写进 main 进程，前端用 Vue 实现。
> 参考上游：`/home/lws/code/nightingale`（v1.1.0，GPL-3.0，以下称"上游"）。

## 1. 合并范围

### 1.1 纳入本次合并

| 能力 | 上游实现 | 本次做法 |
|---|---|---|
| 人声分离（UVR Karaoke / Demucs） | Python `stems.py` | **原样保留** |
| 歌词转写（Whisper / Parakeet） | Python `transcribe.py` | **原样保留** |
| 强制对齐（WhisperX / CTC / Qwen，含 CJK 逐字对齐） | Python `align.py` / `ctc_align.py` / `qwen_align.py` / `cjk.py` | **原样保留** |
| 调性检测、幻觉过滤、GPU 管理 | Python `key_detect.py` 等 | **原样保留** |
| 分析服务进程与 NDJSON 协议 | Rust `analyzer.rs`（spawn `server.py`） | **TS 重写**：`AnalyzerClient.ts` |
| 分析队列与持久化 | Rust `analyzer.rs` `AnalysisQueue`（SQLite） | **TS 重写**：落 DbService（libsql + drizzle） |
| 文件夹扫描器 | Rust `scanner.rs` + `source/folder.rs` | **TS 重写**：`SongScanner.ts` |
| LRC / 增强 LRC 解析 | Rust `lrc.rs` | **TS 重写**：`lrc.ts`（纯逻辑，逐行移植） |
| 歌词构建与 LRCLIB | Rust `lyrics.rs` | **TS 重写**：`LyricsService.ts` |
| 变调变速（rubberband）+ 时间戳缩放 | Rust `playback.rs` | **TS 重写**：`ShiftService.ts`（ffmpeg 滤镜已有） |
| 本地/远程媒体播放流 | Rust `media_server.rs`（tiny_http） | **不移植**：zytv 已有 `file/stream` 路由（本地 Range 流 + URL 代理 + SMB），更完备 |
| 环境自举（ffmpeg/uv/python/依赖） | Rust `vendor.rs` | **不移植**：zytv 已有 BinaryService + PythonService |
| 前端播放器/歌词高亮/评分 | React 19 + three.js | **Vue 重写** |

### 1.2 明确不纳入（本次）

- Plex / Jellyfin / Navidrome 远程源（zytv 定位是影视聚合，音乐源只有本地文件夹；如需远程源后续单独立项）
- three.js shader 背景、Pixabay 视频背景（依赖重、与 zytv 极简风格冲突，作为阶段 5 可选评估项）
- 游戏手柄、应用内更新、配置文件迁移等上游自有 QoL（zytv 已有自己的体系）

## 2. 总体架构

### 2.1 目录布局（zytv 内新增/修改）

```
src/
  python/ktv/                                  # 新增：Python 分析管线（复制上游 app-core/analyzer/）
    pyproject.toml                             # 新增：依赖定义（见 2.3）
    analyze.py server.py pipeline.py stems.py transcribe.py align.py
    ctc_align.py qwen_align.py key_detect.py audio.py hallucination.py
    language.py whisper_compat.py parakeet.py gpu.py cjk.py
  main/services/KtvService/                    # 新增：KTV 分析服务（TS）
    AnalyzerClient.ts                          # server.py 子进程管理 + NDJSON/TCP 协议客户端
    AnalysisQueue.ts                           # 分析队列（DbService 持久化）
    SongScanner.ts                             # 文件夹扫描 + 元数据提取
    LyricsService.ts                           # LRC 解析、transcript 构建、LRCLIB
    ShiftService.ts                            # 变调变速 + 时间戳缩放
    index.ts                                   # 服务装配与生命周期
  main/services/DbService/migrations/          # 修改：新增 ktv 迁移
    migrate-3_x_y.ts
  main/services/FastifyService/routes/v1/ktv/  # 新增：API 路由（TypeBox schema）
  shared/types/ktv.ts                          # 新增：跨进程类型
  renderer/src/pages/ktv/                      # 新增：KTV 播放页（桌面）
  renderer/src/pages-tv/Ktv.vue                # 新增：TV 模式 KTV 页（阶段 5）
  shared/locales/lang/{en-US,zh-CN,zh-TW}/     # 修改：三语翻译同步
```

### 2.2 调用链路

```
渲染层 (Vue) ──HTTP──▶ Fastify v1/ktv/* ──▶ KtvService (main 进程)
                                              ├─ SongScanner ──▶ fs 扫描 + ffprobe
                                              ├─ AnalysisQueue ──▶ DbService (libsql)
                                              ├─ AnalyzerClient ──▶ uv run server.py (子进程)
                                              │                     └─▶ NDJSON over TCP (握手/token)
                                              └─ ShiftService ──▶ FFmpegService (rubberband)
播放：渲染层 ──▶ GET /v1/file/stream?path=<stems 绝对路径>（Range 流）
```

关键点：与上游一致，渲染层永远不接触 Python 进程与本地缓存路径之外的文件；`file/stream` 已内置绝对路径校验（防目录穿越）与 Range 支持，直接复用。

### 2.3 Python 依赖（pyproject.toml，提取自上游 `vendor.rs`）

上游用 `uv pip install` 安装以下包（CPU 默认；CUDA 另走 torch 官方 index 重装）：

```
demucs>=4.0.0
whisperx>=3.3.0
soundfile
huggingface_hub>=0.27.0
transformers>=5.13.0
audio-separator>=0.25        # UVR karaoke 模型；CUDA 用 audio-separator[gpu]
onnx-asr>=0.5.0              # Parakeet ONNX 引擎
onnxruntime>=1.17
fugashi[unidic-lite]>=1.3    # 日语分词（CJK 对齐）
pykakasi>=2.3                # 日文读音
jieba>=0.42                  # 中文分词
pypinyin>=0.50               # 中文读音
ToJyutping>=3.0              # 粤语
hangul-romanize>=0.1.0       # 韩语
nagisa>=0.2.11, soynlp>=0.0.493   # Qwen 对齐器 ja/ko 分词
```

Python 版本：上游 vendor.rs 检测 GPU 后下载对应 Python（3.10/3.11 区间），torch 按 CPU/CUDA 分流。zytv 侧用现有 PythonService（uv）承载，新增 `torch index` 与 `python 版本` 参数支持（PythonService 目前只有 registry 镜像参数，需要小改）。

### 2.4 数据模型（DbService 迁移）

```ts
// ktv_songs —— 每首本地音乐
{
  id: string;            // blake3(hash) hex(16) —— 与上游一致，缓存可复用
  path: string;          // 绝对路径（唯一）
  title?: string; artist?: string; album?: string;
  duration?: number;     // ffprobe
  size: number; mtime: number;
  analyzed: 0 | 1;       // 是否完成分析
  key?: string; tempo?: number;   // 调性/速度（分析产物）
  error?: string;        // 最近一次失败原因
  createdAt: number; updatedAt: number;
}
```

队列不建独立表：`ktv_songs.analyzed + error` 足够表达状态，运行中的队列由 `AnalysisQueue` 内存 + 启动时恢复（扫描未完成项）实现，与上游 AnalysisQueue 语义一致。

### 2.5 进程管理（AnalyzerClient）

上游 `server.py` 协议（原样保留，TS 侧实现客户端）：

```
握手：子进程 stdout 首行 {"event":"ready","port":N,"token":"...","device":"..."}
连接：TCP 127.0.0.1:port → {"type":"hello","token":...} → {"type":"hello_ack"}
请求：{"type":"analyze","hash":...,"audio_path":...,"cache_path":...,"model":...,"separator":...,"engine":...}
事件：{"type":"progress","pct":N,"msg":...} / {"type":"done","hash":...}
错误：{"type":"error","kind":"oom"|"generic","msg":...}
退出：{"type":"quit"}
```

TS 侧职责：spawn（`uv run --active python server.py`，cwd=`src/python/ktv/`）→ 解析握手 → 重连/心跳 → 串行或受限并发派发分析 → 进度/完成/错误事件广播（走 Fastify SSE 或轮询）→ 退出清理（`shutdown_server` 等价）。

## 3. 阶段拆分与任务清单

### 阶段 0：依赖与管线验证（先行验证，约 1-2 天）

> 目的：用最小成本验证"依赖能否装上、管线能否跑通"，所有后续阶段建立在此之上。**本阶段不通过则暂停，先解决环境问题。**

- [ ] 0.1 复制上游 `app-core/analyzer/*.py`（16 个文件）到 `src/python/ktv/`
- [ ] 0.2 编写 `src/python/ktv/pyproject.toml`（2.3 依赖 + torch CPU 索引）
- [ ] 0.3 扩展 `PythonService`：支持指定 Python 版本与 torch index（新增可选参数，向后兼容）
- [ ] 0.4 依赖安装冒烟：`pipCheck` / `pipInstall` 全绿
- [ ] 0.5 管线冒烟：`analyze.py <mp3> <outdir> --separator karaoke --model small` 跑通一首歌
  - 产出 `{hash}_vocals_{key}_{tempo}.mp3` / `{hash}_instrumental_{key}_{tempo}.mp3` / `{hash}_transcript.json`
- [ ] 0.6 server.py 协议冒烟：手动起服务，验证握手→analyze→progress→done 全链路

### 阶段 1：纯逻辑 TS 移植（约 2-3 天）

- [ ] 1.1 共享类型 `shared/types/ktv.ts`（Song / Transcript / KtvAnalysis / QueueStatus 等，对应上游 `library_model.rs` / `song.rs` 的 ts-rs 导出形状）
- [ ] 1.2 `lrc.ts`：逐行移植上游 `lrc.rs`（标准 LRC + 增强 LRC、`[offset:]`、空行 break、逐词时间戳、尾段 4s 兜底）
- [ ] 1.3 `LyricsService.ts`：transcript 构建（`build_lrc_transcript` / `apply_timed_lyrics`）、LRCLIB 候选搜索（`lrclib_candidates`）
- [ ] 1.4 vitest 单测：LRC 各格式（标准/增强/mm:ss.xxx/mm:ss:xx/offset/break）、transcript 形状
- [ ] 1.5 `pnpm lint` + `pnpm typecheck` + `pnpm test:main` 全绿

### 阶段 2：KTV 后端（约 3-5 天）

- [ ] 2.1 DbService 迁移：`ktv_songs` 表 + drizzle schema + 查询封装（分页/筛选/upsert）
- [ ] 2.2 `AnalyzerClient.ts`：子进程生命周期 + 握手 + NDJSON 协议 + 进度事件 + 错误分类（oom/generic）+ 优雅退出
- [ ] 2.3 `AnalysisQueue.ts`：入队/取消/失败重试/启动恢复，与 2.1 打通
- [ ] 2.4 `SongScanner.ts`：递归扫描（音频/视频扩展名同上游 README 列表）、ffprobe 取元数据（复用 BinaryService ffprobe）、blake3 文件哈希（npm `blake3`，与上游一致保证缓存复用）
- [ ] 2.5 Fastify `v1/ktv/*` 路由 + TypeBox schema：
  - `POST /v1/ktv/scan {dir, force}`、`GET /v1/ktv/songs`（分页/筛选）、`POST /v1/ktv/analyze {hashes|all}`、`GET /v1/ktv/analysis`（队列+进度）、`POST /v1/ktv/analysis/cancel`
- [ ] 2.6 IPC + preload 桥（桌面模式也要能触发扫描/分析/状态轮询）
- [ ] 2.7 集成测试：scan → analyze → 轮询 → done，DB 落库正确；取消/失败路径正确；`pnpm build:check` 绿

### 阶段 3：播放链路（约 2-3 天）

- [ ] 3.1 `ShiftService.ts`：stems 变体路径解析（`resolve_canonical_stems_for_key` 等价：原 mix / key+tempo 变体 / 无 stems 降级）
- [ ] 3.2 变调变速：ffmpeg `rubberband` 滤镜（`run_rubberband_filter` 等价），产物命名与上游一致（`{hash}_vocals_{key}_{tempo}.mp3`），带缓存判定
- [ ] 3.3 transcript 时间戳缩放（`scale_transcript_timestamps` 等价：tempo 变体时间轴缩放 + key 不影响时间轴）
- [ ] 3.4 播放 URL 生成：`/v1/file/stream?path=` 封装，桌面 + Server 模式可用
- [ ] 3.5 单测：变体命名/缓存判定/时间戳缩放；`pnpm build:check` 绿

### 阶段 4：Vue KTV 播放器（约 3-5 天）

- [ ] 4.1 `pages/ktv/index.vue`：曲库列表（分页/搜索/分析状态徽标/扫描入口/队列进度）
- [ ] 4.2 KTV 播放器组件：音频播放（`file/stream`）+ 歌词同步高亮（增强 LRC 逐词高亮 + 标准 LRC 逐行高亮）+ 变速变调控制（调 `v1/ktv/shift` 类接口）+ 人声/伴奏切换
- [ ] 4.3 接入 CMS `__ktvplayer__` 动作：`handlerCmsActionSpecial` 增加 `KTVPLAYER` 实现（跳 KTV 页播放指定直链，无分析时走纯 LRC 模式）
- [ ] 4.4 路由/菜单/三语翻译接入；`pnpm build:check` 绿
- [ ] 4.5 手动验收清单（见验收计划 §B4）

### 阶段 5（可选，评估后另立里程碑）

- 麦克风音高评分（上游 `pitchy` 为纯前端库，可平移到 Vue）+ 排行榜/Profile
- LRCLIB 歌词浏览/编辑 UI（上游 lyrics-editor）
- three.js shader / Pixabay 视频背景
- TV 模式 KTV 页（`pages-tv/Ktv.vue`，复用现有焦点/键盘基建）
- CJK 读音标注显示（拼音/注音/粤拼/罗马音，数据在 transcript 里）

## 4. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| torch + whisperx 依赖体积大（约 2-4 GB） | 安装慢、磁盘占用 | 按需安装（进 KTV 功能时才 pipInstall）；默认 CPU 小模型；文档说明 |
| 模型下载慢/被墙 | 首次分析失败 | 复用全局记忆策略：先直连，失败走本地代理重试；模型缓存到用户数据目录可复用 |
| blake3 哈希不一致 | 上游缓存不可复用 | 用 npm `blake3`（wasm/native）保持同算法同参数（digest 16 bytes） |
| Python/uv 环境兼容（Windows/Linux/macOS） | 阶段 0 可能卡住 | 阶段 0 先行验证；参考上游 vendor.rs 的 GPU/Python 版本检测逻辑 |
| `file/stream` 只接受绝对路径 | Server 模式跨设备访问 | 扫描入库时记录绝对路径即可；远程访问场景沿用现有鉴权（Bearer token） |
| 上游 GPL-3.0 | 授权 | 只借鉴思路与复用 Python 脚本（GPL 与 zytv 的 AGPL 兼容）；TS 部分全部原创重写 |
| 分析耗时长（单曲数十秒~分钟级） | 用户体验 | 队列 + 进度回显；支持"仅歌词对齐（跳过分离）"快速路径（上游 `skip_separation`） |

### 4.1 转写引擎选型（已评估，2026-09-02）

对 `whisper tiny / whisper small / SenseVoice-Small` 三引擎在真实音频（原始 + 分离 vocals）上做了转写对比：

| 引擎 | 原始音频转写 | 分离 vocals 转写 | 词级时间戳 | 适配成本 | 结论 |
|---|---|---|---|---|---|
| whisper tiny | 幻觉为主（「無無無」） | 幻觉（「喔…」/点赞水印） | 有 | 零（默认链路） | 质量不可用 |
| **whisper small** | 完整正确歌词 | 部分有效（长句可辨） | 有（faster-whisper words + whisperx 对齐） | 零（改 `--model small`） | ✅ 采用 |
| SenseVoice-Small（funasr） | 完整正确歌词（带 `<\|zh\|>` 富文本标签） | 空（返回无文本） | **无**（整句输出，需额外对齐） | 高（funasr 依赖 + 富文本后处理 + 词对齐） | 弃用 |

**结论：默认转写引擎用 whisper small**（`AnalyzerClient` 默认 `model: 'small'`，已落地）。理由：
1. 与现有 whisperx 管线零适配（仅换模型名），自带逐词时间戳，直接支撑 KTV 逐字高亮；
2. 质量相对 tiny 提升显著（实测能转出完整歌词）；
3. SenseVoice 虽在原始音频上质量相当，但**无词级时间戳**（KTV 逐字高亮硬伤）、分离 vocals 上返回空文本，且需引入 funasr 与富文本后处理，适配成本高，暂不采用。

> 注：实测中发现分离 vocals 上的转写质量普遍低于原始音频（三引擎一致），怀疑与 karaoke 分离模型的 stem 输出有关（`(other)`=人声、`(karaoke)`=伴奏，stems.py 已加 fallback 匹配）。待 M2 播放链路验证时结合真实人声曲目再评估。

## 5. 里程碑时间线（估算）

| 里程碑 | 内容 | 预估 |
|---|---|---|
| M0 | 阶段 0 验证通过（依赖+管线跑通） | 1-2 天 |
| M1 | 阶段 1 完成（LRC/歌词 TS 移植 + 测试） | +2-3 天 |
| M2 | 阶段 2 完成（后端服务 + API 端到端） | +3-5 天 |
| M3 | 阶段 3 完成（播放链路） | +2-3 天 |
| M4 | 阶段 4 完成（Vue KTV 播放器） | +3-5 天 |
| M5（可选） | 阶段 5 各子项按需 | 另议 |

总估算：核心链路（M0-M4）约 **2-3.5 周**（单人全栈）。

---

# 6. 验收计划

## 6.0 验收总原则

1. **每阶段验收通过才算完成**，未通过的阶段不进入下一阶段（阶段 0 例外：允许带已知环境问题进入开发，但 M0 必须先行）。
2. 自动化验收统一跑：`pnpm lint`（零容忍）→ `pnpm typecheck`（tsgo + vue-tsc + @zy/crypto）→ `pnpm test`（main/renderer/shared/scripts 四项目）。
3. 手工验收项需在桌面模式 + Server 模式（`pnpm dev:server`）各跑一遍；涉及 TV 的项在 `pnpm dev:tv` 跑。
4. 每次里程碑交付需附：改动文件清单、新增/修改测试清单、已知问题列表。

## 6.1 阶段 0 验收 —— 依赖与管线验证（M0）

自动化：
- [ ] `pnpm lint && pnpm typecheck` 通过（若 0.3 改动了 PythonService，需其现有测试仍绿）
- [ ] `pnpm test:main` 通过（PythonService 相关测试不回归）

手工（一次 mp3 冒烟，建议 30s~2min 内的小样）：
- [ ] `uv` 二进制存在（BinaryService 列表含 uv）
- [ ] `pipInstall` 成功：`uv run python -c "import whisperx, demucs, audio_separator, torch"` 无异常
- [ ] `analyze.py` CLI 跑通：产出 `{hash}_vocals_{key}_{tempo}.mp3`、`{hash}_instrumental_{key}_{tempo}.mp3`、`{hash}_transcript.json`，且 transcript 含 `segments`（带 `start/end/words`）、`key`、`tempo` 字段
- [ ] `server.py` 协议冒烟：握手 `ready` → `hello_ack` → `analyze` → `progress` 递增 → `done`；人为 kill 子进程后 TS 侧能识别并清理
- [ ] 失败路径：指向不存在的音频，返回 `error`（generic）而非挂死

## 6.2 阶段 1 验收 —— 纯逻辑 TS 移植（M1）

自动化（`pnpm test:main` 新增用例）：
- [ ] `parseLrc`：标准 LRC（`[mm:ss.xx]`）逐行解析正确；增强 LRC（`<mm:ss.xx>词`）逐词时间戳正确
- [ ] 时间格式覆盖：`mm:ss`、`mm:ss.xxx`、`mm:ss:xx`（冒号小数）；`[offset:+/-ms]` 全局偏移生效
- [ ] 空行 `[mm:ss.xx]` 作为前一行结束 break；无下一行时尾段 4s 兜底
- [ ] transcript 构建：LRC → transcript segments 形状与上游一致；`apply_timed_lyrics`（跳过分离直配 LRC）路径正确
- [ ] LRCLIB 候选：mock 响应解析（候选列表字段）正确
- [ ] `pnpm lint && pnpm typecheck && pnpm test:main` 全绿

## 6.3 阶段 2 验收 —— KTV 后端（M2）

自动化：
- [ ] DbService 迁移可执行：`ktv_songs` 表建表、upsert、分页查询用例通过
- [ ] `AnalyzerClient`：握手/协议/进度事件/错误分类（oom vs generic）/优雅退出，用 mock 子进程脚本覆盖
- [ ] `AnalysisQueue`：入队、取消、失败重试、进程重启后恢复（启动时恢复未完成项）
- [ ] `SongScanner`：临时目录造样例（含音频/视频/子目录/隐藏文件），扫描结果正确；blake3 哈希与上游算法一致（同文件同 hash）
- [ ] Fastify 路由：TypeBox schema 校验（非法参数 400）、`/v1/ktv/scan`、`/v1/ktv/songs` 分页、`/v1/ktv/analyze`、`/v1/ktv/analysis`、`/v1/ktv/analysis/cancel` 集成测试通过
- [ ] `pnpm build:check`（lint + test）全绿

手工（桌面 + Server 各一遍）：
- [ ] 扫描真实音乐目录 → 列表出现歌曲与元数据（标题/时长）
- [ ] 选中若干首分析 → 队列进度递增 → 完成后状态变为已分析，transcript/stems 落盘
- [ ] 分析中取消 → 任务停止，重启应用后状态一致（无卡死的 in-progress）
- [ ] 重复扫描不产生重复记录（upsert by path）

## 6.4 阶段 3 验收 —— 播放链路（M3）

自动化（`pnpm test:main`）：
- [ ] stems 变体解析：key+tempo 变体存在/不存在/无 stems（原 mix 降级）三种分支正确
- [ ] 变调变速：调用 ffmpeg rubberband 的命令参数正确（key 用 `asetrate+atempo` 或 rubberband 滤镜组合与上游一致）；产物命名 `{hash}_vocals_{key}_{tempo}.mp3` 且带缓存判定（已存在则跳过）
- [ ] transcript 时间戳缩放：tempo=1.2 时时间轴 ×1/1.2 正确；key 变化不影响时间轴
- [ ] 播放 URL：`file/stream?path=` 生成正确，Range 请求 206 正常
- [ ] `pnpm build:check` 全绿

手工：
- [ ] 分析完成歌曲 → 播放人声/伴奏可切换
- [ ] 变调 +2 半音、变速 1.2× 后播放正常，歌词高亮与音频同步（误差 < 0.5s）
- [ ] Server 模式浏览器中同样可播（Bearer token 鉴权下）

## 6.5 阶段 4 验收 —— Vue KTV 播放器（M4）

自动化：
- [ ] 路由/组件挂载测试（renderer 项目 vitest）
- [ ] `__ktvplayer__` 动作分发：mock CMS action → 正确跳转 KTV 页并携带 name/id
- [ ] 三语（en-US/zh-CN/zh-TW）文案齐全，无缺 key
- [ ] `pnpm build:check` 全绿

手工验收清单（桌面 / Server / TV 如适用）：
- [ ] 曲库页：分页、搜索、分析状态徽标、扫描按钮、队列进度显示正常
- [ ] 播放器：音频播放、暂停/seek；歌词逐词高亮（增强 LRC）与逐行高亮（标准 LRC）均正确
- [ ] 变速变调滑杆即时生效，歌词同步
- [ ] 人声/伴奏/原曲切换正确
- [ ] 从影视源的 KTV 动作（`__ktvplayer__`）进入的直链播放可用（纯 LRC 模式，无分析也可播）
- [ ] 弱网/慢加载：stems 未就绪时有明确提示而非白屏
- [ ] 断点：分析失败歌曲显示错误原因，可重新分析

## 6.6 阶段 5 验收（可选里程碑，启动前再细化）

- 麦克风评分：音高曲线、星级与上游行为一致；延迟测试
- LRCLIB 编辑：保存后重新对齐（`save_lyrics_and_realign` 等价）链路可用
- 背景/Shader：GPU 占用可控、TV 分辨率适配
- TV 模式：焦点导航、软键盘搜索可用

## 6.7 发布前总验收（M4 完成后统一执行）

- [ ] `pnpm build:check`、`pnpm typecheck` 全绿；`pnpm build` 完整构建通过
- [ ] 三模式启动验证：`pnpm dev` / `pnpm dev:server` / `pnpm dev:tv` 均正常
- [ ] 打包产物（至少 Linux 桌面）安装运行，KTV 功能可用
- [ ] 回归：影视播放/直播/DLNA/TVBox 网关等既有功能不受影响（抽测核心路径）
- [ ] 文档更新：AGENTS.md 补充 KtvService 说明、运行模式文档、`docs/nightingale-merge-plan.md` 归档为实施记录
- [ ] 提交：Conventional Commits + `--signoff`，按 scopes（`feat(ktv)` / `feat(server)` 等）分阶段提交，每阶段一个 commit 系列

