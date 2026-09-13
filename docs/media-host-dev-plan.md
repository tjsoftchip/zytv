# zyfun 影音小主机/盒子系统 开发计划

> 配套分析见上一轮调研结论（Kodi/Android TV 对比）。本文是落地执行计划：
> 基于 zyfun 现有"桌面 / Server 无头 / TV"三模式代码库，扩展为可安装到
> **x86 / arm64 小主机、NAS、电视盒子**的家庭影音主机形态。
>
> 交付形态（用户已确认）：**安装包 / Docker 服务**，双架构，不自己出整盘镜像；
> 基座用现成 Linux（Debian/Ubuntu、飞牛等 NAS OS、RK 官方镜像等），装好即形态。

---

## 实施进度（2026-09-07 起，按"先后顺序你定"推进）

> M0 sprint 工程化已完成（代码落盘 + 本地校验），真机/CI 实测项待硬件与环境。

| 计划项 | 状态 | 落点 / 说明 |
| --- | --- | --- |
| S1 硬解 spike（x86 VAAPI 参照） | ✅ | 结论见 §3.3；本机 Ubuntu24.04 + AMD Vega20 VAAPI 实测 H.264/HEVC 硬解硬编 |
| S2 arm64 打包链路 spike | ✅ | 结论见 §3.3；CI 决策 = 原生 arm64 runner，deb 为 server 主产物 |
| M0-1 双架构 CI | ✅ | `.github/workflows/build-server-packages.yml`（手动触发；x64/arm64 各原生 runner） |
| M0-2 Docker multi-arch + compose | ✅ | `Dockerfile`（buildx 双架构 + 构建期固定 .env）；`docker-compose.yml` 直通模板 |
| M0-3 systemd / afterInstall / kiosk | ✅ | `resources/server/zyfun-server.service`、`zyfun-tv.desktop`；`build/server/install-server-service.sh`；`electron-builder.yml` `deb.afterInstall` → `build/linux-deb-postinst.sh` |
| M0-4 硬解真机初验 | ⏳ 待硬件 | S1 已覆盖本机 x86；N100/RK3588 需真机（含 V4L2） |
| M0-5 部署文档 | ✅ | `docs/deploy-media-host.md`（docker / deb+systemd / NAS 三形态 + 机型对照初表） |
| M1 本地影视库 + 刮削 | ✅ 功能收口（源管理/过滤/筛选/续播/字幕/纠错） | 剩真实目录端到端验证（需用户数据目录）；记录见下方各轮 |
| M2a 播放引擎 | ✅ M2a-1/2/3 完成（硬解 + 外置路由 + 健壮性） | 见下方 M2a 各记录 |
| M2b 遥控/投屏/EPG | ✅ M2b-1/2/3/4/5 完成（遥控/投屏/EPG/回看/设置分区） | 见下方 M2b 各记录；回看链路已打通，真机源验证待补 |

**M1 首轮记录（2026-09-07，后端/数据层收口）**
- 勘察修正：film/media 已内置 Kodi 式两级扫描 + **豆瓣 rexxar 刮削 + NFO 本地优先**（非 TMDB，比原设想更适合 CN）；`tbl_media`/crud 齐全；TV/桌面 Library 页已有海报墙雏形（其"源"= film site T5 概念，非持久化媒体源）
- 落地：`src/shared/types/library.ts`(IMediaSource) + tbl_setting `mediaSources` KV（`routes/v1/library/store.ts` CRUD 含 lastScannedAt）；`/v1/library` 路由（源 CRUD + scan + page + detail，scan 支持 sourceId→目录、自动挂载于 api/v1）；film/media 扫描算法抽 `utils/mediaScan.ts`（film 与 library 共用）；解析纯逻辑抽 `utils/parse.ts`，顺带修复 parseFileName"点分年份后质量后缀残留"edge
- 单测：`parse.test.ts`(21 例) + `store.test.ts`(6 例) 全绿；tsgo/eslint 通过
- 下一轮缺口：媒体源管理 UI（TV/桌面设置页）、两套"源"概念统一（film site T5 ↔ mediaSources）、kind/年份/评分筛选 UI、续播点位/字幕（M1-6）、手动纠错（M1-7）

**M1 第二、三轮记录（2026-09-07，源管理 UI + 列表过滤 + M1-6 核验）**
- 第二轮：renderer `api/library.ts`（/v1/library 全部接口）；`pages.library.*` 三语媒体源键；**TV Library.vue** 新增"媒体源"chip 与源管理浮层（列表/新增-目录浏览写库/两步删除/扫描走 `/v1/library/scan`，扫描按钮禁用态联动），film T5 站点与手动目录流程原样保留
- 第三轮：**桌面设置页"媒体库配置"分区**（`pages/setting/components/library/index.vue`，仿 music 分区：setting-table + 弹窗 CRUD + 行内扫描/编辑/删除 + lastScannedAt 展示；componentMap/nav 挂载；nav.library 键三语）；**按源过滤**：`crud/media.page`/外观层/`/film/media/page`/`/v1/library/page` 增加可选 `siteId`（TV Library 选中媒体源后列表只看该源入库条目）；**kind 筛选 chip**（电影/剧集，与 siteId 叠加）
- M1-6 核验结论：① 本地文件播放链路可用（Detail.vue `from=library` → fetchMediaDetail → `/v1/file/stream?path=` 直链，tv 逐集/电影单集）；② **断点续播未实现**——library 分支不查不记播放位置（现有历史仅 CMS 选集级"继续播放"，from=history 才自动续播），本地文件需"时间点续播"能力；③ **旁挂字幕未实现**——播放器层无同名 `.srt/.ass` 发现/解析/注入链路
- 两套"源"（film site T5 ↔ mediaSources）确认**并行保留**：同写 tbl_media、siteId 混用两套命名空间（按源过滤已可用；后续如做"来源分组展示/迁移"再收口，暂无冲突）
- 校验：vue-tsc/tsgo/eslint 全绿；单测 27/27（parse 21 + store 6）

**M1 第四轮记录（断点续播 + 旁挂字幕，M1-6 缺口补全）**
- **断点续播（时间点级）**：复用现有 `/v1/moment/history` watchTime 机制，不新建表。PlaySession（`tv/play.ts`）增加 `local?: boolean`；Detail library 分支设置 `session.local = libraryEntry`；Player 三处放行：① `canPersistHistory` 允许 local，② `getQuery.relateId` 降级为 `'local'`（与站点 key 区分；videoId 已隔离条目），③ 历史预载门控 `siteKeyOf(uuid) || local`。效果：本地文件起播后节流回写 watchTime/duration，重进同集自动 seek 到断点（episodeStartWatchTime 机制）。Detail 层选集记忆复用已有 `tvStore.lastPlayed`（`playPrimary` 读取），时间点 seek 由 Player `loadEpisode` 完成。
- **旁挂字幕（srt/ass）**：起播时按当前集视频路径探测同名 `.srt`→`.ass`（`Range: bytes=0-1` 低成本探测 + per-episode 缓存），命中后通过 `art.subtitle.switch(url, {type})` 注入 artplayer 原生字幕（artplayer v5 内置解析）。内容路由复用现有 `/v1/file/stream`（Range 支持任意本地文件，404 权威返回确认无旁挂文件）。逐集缓存防换集/重进重复探测；ass 渲染依赖目标机本地字体环境（字体缺失降级 fallback）。
- 校验：vue-tsc exit 0（修 `canPersistHistory` string|boolean 泄漏）；eslint exit 0；27/27 单测通过
- 当前缺口：仅剩 M1-7 手动纠错（改名/重刮 UI）与真实目录端到端测试（需用户真实数据目录）

**M1 第五轮记录（手动纠错 M1-7，改名重刮单条）**
- **服务端**：`scrapeMedia` 增加可选 `nameOverride`（覆盖豆瓣检索名，原名解析不准时用）；新增 `POST /v1/library/rescrape { id, name? }`——movie 用自身文件路径、tv 节目行用第一集文件路径（与 mediaScan 口径一致）；强制忽略 nfo 缓存 → 豆瓣检索/详情 → 成功回写顶层行元数据（name/year/poster/score/…，`isScraped=true`）并重写 `.nfo`（下次扫描读 nfo 保持一致）；未命中不改动行数据（防与 nfo 脱钩）
- **TV UI**：媒体库海报右下角新增"纠错"圆钮（`tv-poster__fix`，左上删除钮对称位）→ 唤起软键盘 rename 模式（预填当前片名）→ 确认后调 `/v1/library/rescrape`：成功 toast 回显豆瓣规范名；未命中 warning 提示核对片名；随后刷新列表并回焦点
- 校验：tsgo/vue-tsc/eslint/stylelint 全绿；单测 27/27
- M1 至此功能项全部完成；剩余：真实目录端到端测试（扫描/续播/字幕/纠错需真实数据目录验证）

**M2a-1 记录（Chromium 硬解 VAAPI/V4L2，x86 段）**
- **主进程硬解参数改造**（`src/main/index.ts`）：原先 enableFeatures 无条件注入 `VaapiVideoDecoder`/`VaapiIgnoreDriverChecks`/`UseMultiPlaneFormatForHardwareVideo` → 改为**仅 Linux + 硬件加速开关开启 + `/dev/dri` render 节点存在**时才注入（新增 `detectDriAvailable()` 探测；缺失自动降级软解，规避无驱动环境花屏/崩溃——M2a-1"软解兜底"）；`PlatformHEVCDecoderSupport` 等基础 feature 保持无条件
- **开关与提示**：硬件加速入口两处确认存在——TV base 组 `hardwareAcceleration` toggle、桌面 base"权限"区 radio（`handleHardwareAcceleration` 已有 `effectReboot` 重启提示）；**TV 端 toggle 补上同样提示**（`MessagePlugin.warning(pages.setting.message.effectReboot)`），i18n 三语齐备
- 校验：tsgo/eslint 通过
- 待办：用户本机 Vega20 实测（`chrome://gpu`/日志确认走 VAAPI 硬解）；RK3588/V4L2 待真机补测；M2a-2 外置播放器引擎（mpv，顺带解决 RMVB/DTS 音频轨兼容）

**M2a-2 记录（本地文件外置播放路由，RMVB/DTS 兼容）**
- 勘察：桌面已有完整外置播放器机制——`player.type='custom'` + `external` 命令 → `bridge.callPlayer` → IPC `CALL_PLAYER` → 主进程 shell 引用后 spawn（`"app" "url"`，非 http 校验本地路径存在）；BinaryService 只管理 ffmpeg/ffprobe（无 mpv），本机实测 `/usr/bin/mpv` `/usr/bin/ffplay` 均可用
- 落地（桌面 `pages/library/index.vue` movie 分支）：custom 外置播放器配置存在时，本地文件**直传路径** `callPlayer(external, item.path)` 外播（mpv 软解全格式，RMVB/DTS 由此兜底），否则走原内置窗口；进度续播委托播放器自身（mpv `--watch-later`），与内置链路共用同一文件，不互斥
- 设置引导：桌面 base"播放器"下拉已有 CUSTOM 选项 + 外置命令输入 + 说明弹窗；三语 `pages/md.ts` customPlayerMD **补 mpv/ffplay(Linux) 条目**（引导用户用外置解决 RMVB/DTS）
- 校验：vue-tsc/eslint 全绿；单测 27/27
- 待办：真机点播验证（配置 custom=mpv → 桌面库页播 RMVB/DTS 文件）；TV 模式外置（kiosk 场景保持 chromium，外置留桌面/主机）；M2a-3 播放健壮性
- **外置播放器 headers 注入（用户实测 ffzy 系在线影视 m3u8 裸打开 404 后修复）**：custom=mpv 时桌面播放器只传裸 URL，而 ffzy 系 CDN 校验 Referer/UA（内部播放器经 checkPlayable headers 注入正常）→ mpv 直接 404。修复：bridge.callPlayer 增加 headers 参数，桌面 custom 分支传 `item.headers`（分辨率链结果），主进程 CALL_PLAYER 对 mpv 拼 `--http-header-fields="K: V"`（引用安全，非 mpv 与 Mac open 不受影响；RTP 组播等无 headers 场景行为不变）。mpv 的 --http-header-fields 对所有请求（m3u8 及分片）全局生效，适配 HLS 逐分片鉴权；真机复测待用户验证

**M2a-3 记录（播放健壮性：不白屏 + 字幕开关）**
- **单源播放失败不再静默**（TV Player.vue `video:error`）：此前 `total<=1`（单文件/本地直链）时静默 return → 文件被删/移动、格式不支持时白屏无提示；现改为 OSD 明确提示 4s（`common.playError`：文件缺失或无法解码，提示可尝试外置播放器，三语）；多线路自动切换逻辑不变
- **旁挂字幕开关**：TV 控制条新增 `ctrl-subtitle`（仅 `isLocalFile` 会话显示，translation 图标）：`localSubtitleOn` 默认开；关闭时 artplayer 字幕 `hide` + 后续加载不再探测注入，开启时恢复缓存字幕/重新探测；OSD 反馈 字幕:开/关（三语）
- **音轨切换能力评估（结论：记档 backlog）**：artplayer 类型面无 audioTrack 切换 API、Chromium `<video>.audioTracks` 对本地多音轨支持差 → Chromium 链路音轨切换不可行；多音轨/直通场景统一走 M2a-2 外置播放器（mpv `--aid`）。不做 Chrome 内切换开发
- 校验：vue-tsc/eslint 全绿；单测 27/27
- M2a 三项收口；剩 M2b（手机遥控/CEC/投屏收端/EPG）

**M2b-1 记录（手机遥控首版：WS 通道 + 配对 + 遥控页 + TV 桥接）**
- 服务端 `RemoteControlService`（新）：`ws` 挂 `fastify.server` 于 `/remote/ws`——配对令牌（12 hex，`GET /remote/session` 下发、可轮换断开全部旧连）、角色分离（`role=tv` 单条长连 / `role=remote` 多条）、remote 的 key/text 事件中继给 tv；FastifyService start/stop 接线
- 遥控 Web 页 `GET /remote?t=<令牌>`（v0 SSR 纯 HTML+JS，仿 legacy 无外部资源）：方向/OK/返回/菜单/音量± 触屏键 + 搜索文字输入；WS 断线自动重连；缺令牌给错误页
- TV 端桥接：`tv/keymap.ts` 新增 `dispatchTvKey`（注入当前激活 handler）；新 `tv/remote.ts` role=tv WS 客户端（键事件 → dispatchTvKey、文本 → 逐字合成 keydown 供 TvSoftKeyboard 全局监听捕获；3s 自动重连），`main.ts` TV 分支启动
- TV 设置页"手机遥控"入口：显示遥控地址 + 配对码 + 刷新配对码 chip（**二维码降级**：无 qrcode 依赖，先以地址+配对码可用，扫码体验记 backlog 待引入 qrcode 库）
- **二维码升级（用户实测 web 遥控可用后提出）**：引入 `qrcode` 依赖（root workspace）；TV 设置页四个地址行（观影网址/TVBox 接入/极简门户/手机遥控）行内各附 128px 可扫二维码（`toDataURL` 生成，dataURL 缓存于 ref；webUrl 就绪与配对令牌刷新时联动重新生成），手机扫码直达对应地址/遥控页
- 校验：vue-tsc/tsgo/eslint 全绿；单测 27/27
- 待真机验证：手机同一局域网浏览器开遥控地址按键 → TV 焦点移动/确认/返回/音量；软键盘开启时手机输入文字上屏；M2b-2 CEC/红外与 M2b-3 投屏收端排后

**M2b-2 记录（CEC/红外遥控：Linux 输入子系统 → 统一按键 → TV keymap）**
- 勘察：CEC/红外遥控在 Linux 上由内核输入子系统归一为 evdev（HDMI-CEC 适配器/电视直连、rc-core + ir-keytable、USB IR 接收器都注册为 `/dev/input/eventX` 的 EV_KEY），渲染层 TV keymap 已具备 dispatchTvKey 注入点——**无需 libcec 原生绑定**（避免新增 native 依赖与 arm64 打包风险），直接读 evdev 即可覆盖 CEC 与红外两类遥控
- 服务端 `CecService`（新）：`discoverDevices()` 扫描 `/dev/input/eventX` + sysfs 设备名（`/sys/class/input/eventX/device/name`）过滤遥控设备（含 cec/remote/ir/amlogic/rockchip 等关键词，排除键盘/鼠标/触控板）；`O_NONBLOCK` 打开设备 + 30ms 轮询读 EV_KEY 帧（24 字节 struct input_event 解析，支持跨 poll 拼接部分帧）+ 5s 热插拔重扫；`keymap.ts` 纯逻辑层（evdev keycode → 方向/确认/返回/菜单/音量语义事件，KEY_POWER 映射菜单唤起控制栏）
- 接线：按键经 **RemoteControlService.pushTvKey** 复用手机遥控 WS 通道（role=tv 长连）投递到 TV 渲染层——桌面 Electron TV 与浏览器 TV 页面都收到（remote.ts 原样处理，无需渲染层改动）；IPC `cec:set`（设置页实时开关 + 返回状态）/ `cec:status`（设备/可用性查询）；main() 启动时按 tblSetting `cec` 开关自动 setEnabled
- TV 设置页：base 组新增"CEC 遥控（电视遥控器）"开关（默认关，实时生效）；开启但无设备时提示（三语 `cecUnavailable`）
- 校验：tsgo/vue-tsc/eslint 全绿；单测 9/9（`CecService/__tests__/cec.test.ts`：keycode 映射/EV_KEY 帧解析（含部分帧尾缀/EV_SYN 跳过）/设备名过滤）；全量 194/194
- 待真机验证：电视遥控器（HDMI-CEC，电视端开启 CEC）或 USB IR 接收器按键 → TV 焦点移动/确认/返回/音量；无设备时设置页提示。**权限注意**：读 `/dev/input` 需 root 或 input 组（容器见 docker-compose `group_add: input`）。backlog：libcec 守护（USB-CEC 适配器）、CEC 开关机联动、ir-keytable 红外键码自学习 UI

**M2b-3 记录（DLNA 收端 DMR：手机投屏到 TV）**
- 协议选型：自研最小 UPnP/DLNA MediaRenderer（延续项目无第三方 UPnP 依赖、UDP 技术栈自研的风格）；AirPlay 记 backlog
- 服务端 `DlnaReceiverService`（新）：SSDP 常驻 239.255.255.250:1900（M-SEARCH 应答 + 30s 周期 ssdp:alive 宣告 + byebye 退场），LOCATION → `/dlna-receiver/device.xml`；Fastify 挂设备/AVTransport/RenderingControl 描述 SCPD + SOAP 控制端点（SetAVTransportURI/Play/Pause/Stop/Seek/GetTransportInfo/GetPositionInfo/GetMediaInfo/音量/Mute），传输状态机 + 位置/时长回填（updatePosition）
- 接线：新 IPC `dlna-receiver:set`（设置页实时开关 SSDP）、`dlna:received`（main→renderer：投屏到达 {url,title}）；renderer TV main.ts 收事件 → 跳 `/tv/player?url=&type=parse`（复用 Player 空 uuid 直链兜底会话，resolvePlayUrl 直接透传）
- TV 设置页：base 组新增"DLNA 投屏收端"开关（默认关，实时生效）；tblSetting 默认值 + ConfigManager getter + 三语文案
- 校验：tsgo/vue-tsc/eslint 全绿；单测 27/27
- 待真机验证：手机（哔哩哔哩/夸克/自带视频 App"投屏到电视"）→ 选 zyfun 电视 → TV 自动打开播放；控制条播放/暂停/拖动/音量联动；M2b-2 CEC/红外、M2b-4 EPG 排后

**M2b-4 记录（直播 EPG 节目单首版 + 回看链路）**
- 勘察：EPG **服务端已存在**（`/v1/live/epg?ch=&date=` + `utils/epg.ts` convertToStandard：diyp json/xml 双格式、日期参数、频道匹配）；EPG API 模板内建于 tblSetting（`https://epg.112114.eu.org/?ch={name}&date={date}`）；缺口 = 服务端无缓存 + TV 端无 EPG 展示
- EPG 缓存：convertToStandard 加 30min TTL 缓存（按 源地址+频道+日期 命中，CacheService）；gzip 由 axios 默认自动解压，无需改动
- TV 端 EPG 浮层（Player.vue）：直播频道浮层新增"节目单"入口 → EPG 浮层（当前频道标题 + 日期切换 前一天/后一天 + 节目列表：起止时间/标题，**当前节目高亮**（HH:MM 字符串比较、兼容跨零点节目））；handleTvKey 加 showEpg 态（方向/确认导航、back/menu 关闭）；api/live.ts 新增 fetchLiveEpg；三语文案（epgTitle/epgPrev/epgNext/epgEmpty）+ tv-theme.less 样式
- **回看链路（已打通，2026-09-10）**：源侧机制确认（M3U 解析 PLTV/TVOD 自动检测 + catchup/catchup-source 模板 → `tbl_channel.playback` 列，`routes/v1/live/utils/channel.ts` resolveCatchup 产出 `${mode}-${source}` 格式）；`/v1/live/channel/page` 经 `...item` 展开已透出 playback（schema 含 playback 字段）。renderer 补齐：`tv/play.ts` `PlaySessionChannel.playback` 字段 + `Live.vue` 频道聚合/会话透出 + `tv/m3u.ts` 解析本地 M3U 的 catchup/catchup-source 与 PLTV/TVOD 自动检测；新增 `tv/catchup.ts`（parseCatchupTemplate/expandCatchupTemplate/buildCatchupUrl：`${(b)/(e)yyyyMMddHHmmss}` 占位符展开为节目起止时间戳）；Player EPG 浮层过去时段节目显示"回看"标记（isCatchupProgram，开始时间早于当前即视为已播）→ 确认/点击 playCatchup 复用直播起播（uuid 空直通 resolvePlayUrl）。三语文案 epgCatchup/epgCatchupFail + is-catchup 样式；单测 `tv/__tests__/catchup.test.ts` 13 例
- 校验：tsgo/vue-tsc/eslint 全绿；单测 207/207
- 待真机验证：TV 直播 → 频道浮层"节目单" → 查看当天节目单/切日期/当前节目高亮；**有回看能力的 IPTV 源（PLTV/TVOD 或 catchup-source）真机点"回看"验证播放**；EPG 源未配置或查不到时显示空态文案

**M2b-5 记录（设置页"影音主机"分区整合，2026-09-10）**
- TV 设置页（pages-tv/Setting.vue）分组重构：新增 **grp-host"影音主机"分区**（icon server），集中硬解（hardwareAcceleration）/播放器引擎（player）/CEC 遥控（cec）/DLNA 投屏收端（dlnaReceiver）/EPG 来源（live.epg）；grp-base 仅留 autoLaunch，grp-play 并入 host——单页完成主要开关配置
- **补 text 项编辑**：live.epg / live.m3u 点分键（`live.xxx` → live 对象字段）支持软键盘编辑与回显（onItem text 分支 + onSourceConfirm 写回父对象 + loadValues 读父对象字段）；三语文案 group.host/epgSource
- 校验：vue-tsc/tsgo/eslint 全绿；单测 207/207（含 CEC 9 + catchup 13 新增）

**未竟事项**（需硬件/环境）：CI 首次真跑（GitHub Actions 需仓库权限）、目标机型对照表实测回填、
装机演练（M0 出口验收：干净机/容器白纸安装可用）。

---

## 0. 目标与边界

### 0.1 目标

让用户在一台 Linux 主机/盒子/NAS 上，通过 **deb/AppImage 安装** 或 **docker 部署** 获得
zyfun 影音形态（Server 常驻 + TV 大屏体验），覆盖"Android TV 常用功能"中我们可做的那 90%：

| 功能面 | 现状 | 计划 |
| --- | --- | --- |
| 在线点播聚合（tvbox/catvod/drpy） | ✅ 已有 film cms | M1 起随用随补 |
| 本地影视库 + 刮削海报墙 | 🈳 `tbl_media` 表已建（两级模型，参考 Kodi） | **M1** |
| 直播 + EPG/回看 | ✅ 已有 live/iptv 频道 | **M2b** EPG/回看 |
| 音乐（lx/musicfree/内置源） | ✅ 已有 | 维护 |
| 遥控（手机/CEC/红外） | 🟡 pages-tv focus/keymap 框架已就位 | **M2b** |
| 投屏（收/发端） | 🟡 已有"投出"端 DlnaService | **M2b** 补收端 |
| 遥控/管理 Web 入口 | ✅ Fastify /v1 + 渲染层 | 增强（扫码/WS） |
| KTV 本地点歌 | ✅ 已有 | 维护 |

### 0.2 明确不做（能力边界，防止计划失焦）

- **整盘自定义镜像**（LibreELEC/CoreELEC 式 buildroot）：不自研，基座用现成镜像。
- **DRM 官方流媒体**：腾讯/爱奇艺/优酷/B站 TV 官方版、Netflix/Disney+、Widevine L1 高清 —— 平台侧封闭，无解。
- **杜比视界 / TrueHD/DTS-HD 音频直通**：Chromium 输出 PCM 是架构级限制；重度本地库用户走"外置播放器引擎"（M2a），普通场景 Chromium 硬解覆盖。
- 不承诺 Android TV App 兼容（非 APK 运行时）。

### 0.3 交付形态三件套（M0 落地）

1. **Docker 镜像**（server 无头，现状 Dockerfile 已可用 → multi-arch x64/arm64 + compose 直通模板）；
2. **deb/AppImage 服务包**（`build:linux:server` 已出双架构产物 → systemd 单元 + 安装后处理脚本）；
3. **TV kiosk 模板**（`.config/autostart` 自启已部分实现 → 全屏 + `--mode=tv` 默认参数 + 遥控守护）。

---

## 1. 现状盘点（2026-09 勘察结论，开发前以此为准复核）

### 1.1 可直接复用的底座

| 资产 | 位置/形态 | 说明 |
| --- | --- | --- |
| 三模式运行 | `src/main/utils/systemInfo.ts`：`isHeadless`(ZYFUN_HEADLESS) / TV 模式(`--mode=tv` 或 ZYFUN_TV_MODE=true，全屏+遥控) | 一套代码三形态 |
| Fastify 服务 | `FastifyService/routes/v1/*`（film/live/music/ktv/moment/parse/setting/system/tvbox/aigc/data…）+ TypeBox schemas | 全部能力已有 HTTP 出口 |
| 本地媒体表 | `DbService/schemas/media.ts` `tbl_media`：`kind(movie/tv/episode)` + `parentId/epIndex/path` + `poster/blurb/score/director/actor/content/isScraped`，注释"参考 Kodi"两级模型；`crud/media.ts` 已存在 | **M1 主表已就绪**，缺扫描/刮削/页面 |
| 扫描链路范例 | `KtvService/SongScanner.ts` + `AnalysisQueue` | 目录递归/增量扫描可直接借鉴 |
| DLNA 投出端 | `DlnaService/index.ts`（SSDP 发现 MediaRenderer + AVTransport SOAP cast） | 发送端已有，收端缺 |
| 云存储 | `StorageService/`（ICloudStorage + WebdavStorage） | 网盘/WebDAV 底座 |
| 打包 | `build:linux*`（electron-builder AppImage/deb/rpm，`--x64 --arm64`）；`electron-builder.yml` publish→github | 双架构产物链已通 |
| Docker | `Dockerfile`（node:24-bookworm，ZYFUN_HEADLESS，数据目录 /var/lib/zyfun，EXPOSE 9978，健康检查） | server 容器可构建 |
| Linux 自启 | `AppService`（Linux 写 `~/.config/autostart` desktop） | kiosk/常驻自启基础 |
| 更新 | `AppUpdater` + electron-builder publish | server 包/桌面包共用升级通道 |
| 插件运行时 | `PluginService`（film 插件 + autoLaunch）、musicfree runtime（vm 沙箱） | repository 化的两块积木 |
| 音视频工具 | `BinaryService`（ffmpeg/ffprobe/uv）、`FFmpegService`、`ServerPlayerService`、`PythonService` | 外置引擎/转码/分析可用 |

### 1.2 主要缺口（按阶段归入）

- **M1**：媒体目录扫描/命名解析、TMDB 刮削（CN 网络优化）、SMB/NFS 文件源、本地库 API、海报墙页面、续播；
- **M2a**：TV 模式硬解开关（VAAPI/V4L2）、外置播放器引擎抽象；
- **M2b**：手机遥控（WS+扫码）、CEC/红外、DLNA/AirPlay 收端、EPG/回看；
- **M3**：源/插件 repository 化、alist 网盘、家长锁、语音/屏保/通知、运营与更新灰度。

---

## 2. 阶段计划

估算口径：单全栈人力周数，仅供参考；多人并行时按"前端页 ↔ 服务端 API"拆活压缩。
每阶段结束必须**可演示、可部署、可回滚**，再进入下一阶段。

### M0 —— 交付基座工程化（≈2 周）

**目标**：先把"装到任何一台 x86/arm64 主机/NAS 上"这件事做扎实，功能照旧。

| # | 任务 | 落点模块 | 验收 |
| --- | --- | --- | --- |
| M0-1 | 双架构产物 CI：`build:linux:server` x64+arm64 进 CI（GitHub Actions），产物可下载可安装 | 脚本/CI（`build:linux:server:*` 已存在） | 两台干净机（x64/arm64）装 deb 后 Server 可访问 :9978 |
| M0-2 | Docker multi-arch：`Dockerfile` 现有 → buildx 双架构；补 `docker-compose.yml` 模板（直通 `/dev/dri /dev/snd /dev/input`、`/run/udev`、host 网络可选手册、数据卷） | `Dockerfile` + docs 部署手册 | `docker run`（x64 实测 + arm64 qemu/真机）TV+Web 可用 |
| M0-3 | deb/AppImage 安装后处理：`systemd` 单元 `zyfun-server.service`（常驻/开机自启/崩溃拉起）+ TV kiosk autostart 模板（全屏 `--mode=tv`） | 打包脚本 + `AppService` 自启 | 重启后 Server 自启；TV 模式开机直达大屏 |
| M0-4 | 硬解环境核对：Intel/AMD VAAPI 与 RK3588 V4L2 的 `/dev/dri` 直通与 Chromium 参数初验（spike，见 §3） | TV 播放链路 | 目标机 H.264/HEVC 硬解≥1 例通过 |
| M0-5 | 部署文档：三形态（docker / deb+systemd / NAS 内 docker）安装手册 + 目标机型对照表 | `docs/` | 按文档 10 分钟完成安装 |

**风险**：arm64 原生依赖（`@zy/vlc` 等 native 包）打包失败 → 对策：CI 双架构先行验证，必要时 server 包裁 vlc 相关模块；Electron 在瘦容器缺 X 库 → Dockerfile 已带 libgtk/libnss（保留）。

### M1 —— 本地影视库 + 刮削海报墙（≈4 周）

**目标**：接上 Kodi 最核心的价值——NAS/主机本地与 SMB 目录 → 海报墙 → 播放续播。这是把"zyfun 当影音主机"的第一差异点。**主表 `tbl_media` 与 `crud/media.ts` 已就绪（两级 movie/tv/episode + 刮削字段），本阶段不重建模型，按需小迁移。**

| # | 任务 | 落点模块 | 验收 |
| --- | --- | --- | --- |
| M1-1 | `MediaScannerService`：目录递归 + 增量扫描 + 视频文件识别（ext/黑名单/样本排除）+ 命名解析（片名/年份/分辨率/SxxExx/多文件合辑） | 新 `MediaScannerService/`，借鉴 `KtvService/SongScanner.ts` | 样例目录扫描后 `tbl_media` 出现 movie/tv/episode 且可增量 |
| M1-2 | 文件源管理：本地目录 + SMB/NFS 挂载（方案 spike 后选型：系统挂载 vs 客户端库）、WebDAV 复用 `StorageService`；源配置入设置页 | `setting` + `StorageService` | 设置页可增删源并触发扫描 |
| M1-3 | `ScraperService`：TMDB 搜索/详情/图；CN 网络优化（域名/IP 池/可选代理，参考 metadata.tmdb.cn.optimization 社区做法）；**本地优先**（旁挂 NFO/JSON 命中不请求网络，参考 metadata.yyba 本地优先）；写 `poster/blurb/score/director/actor/content` + `isScraped` | 新 `ScraperService/` + `crud/media.ts` | 电影/剧集刮削字段落库、海报可展示、断网不崩 |
| M1-4 | 库 API：`/v1/library/*`（list/filter/scan/refresh/scrape/detail/progress）TypeBox schema + 观看进度表（或并入 moment/history 语义） | `routes/v1/library/` | curl 全链路可用 |
| M1-5 | 页面：TV `Library.vue`（海报墙/筛选 类型·年份·评分/剧集树/详情/未看完角标）+ 桌面 library 页对齐 | `pages-tv/` + `pages/library` | TV 遥控可达全流程 |
| M1-6 | 播放续播 + 字幕：续播点位（与 moment/history 打通）、旁挂 `.srt/.ass` 字幕加载 | `player/` 组件 + `media.ts` | 退出→再进从断点续播；字幕开关生效 |
| M1-7 | 手动纠错：未识别/刮削错条目 → 改名重刮/手动指定 | `library` API+页 | 兜底路径可用 |

**验收（M1 出口）**：SMB 目录 → 设置页加源 → 一键扫描 → 海报墙（电影+剧集）→ 详情 → 播放 → 退出 → 续播；字幕旁挂生效；增量扫描 <30s/千文件级。
**风险**：TMDB 网络不可达 → M1-3 内置 CN 优化 + 本地优先兜底；SMB 权限/编码差异 → 源配置手册与错误提示；大量文件首扫耗时 → 后台队列 + 进度上报。

### M2 —— 播放硬实力与"盒子体感"（≈5 周，拆 M2a/M2b 可并行）

**目标**：本地库能放好（解码/续播体验），且操作方式回到电视用户熟悉的形态（遥控器/手机/投屏）。

#### M2a 播放引擎（≈2 周）

| # | 任务 | 落点模块 | 验收 |
| --- | --- | --- | --- |
| M2a-1 | Chromium 硬解：TV/桌面 Linux 播放链加 VAAPI（Intel/AMD）/V4L2（RK）flag 与开关设置、软解兜底；`/dev/dri` 缺失自动降级 | `player/` 播放参数 + 设置页 | N100 4K HEVC / RK3588 HEVC 硬解不花屏；软解可切 |
| M2a-2 | 外置播放器引擎抽象：`PlayerEngine` 接口（chromium 默认 / mpv、ffplay 可选），ServerPlayerService 控制面复用，直通/原盘类交给 mpv | 新 `PlayerEngine/` + `ServerPlayerService` | 配置文件可切 mpv 播本地 4K 原盘，进度可回写 |
| M2a-3 | 播放健壮性：失败重试/换源提示、音轨/字幕轨道切换补齐（本地+在线统一轨道模型） | `player/` 组件 | 常见错误可读提示，不白屏 |

#### M2b 遥控 / 投屏 / 直播增强（≈3 周）

| # | 任务 | 落点模块 | 验收 |
| --- | --- | --- | --- |
| M2b-1 | 手机遥控：Fastify 加 WS 事件通道（按键/翻页/输入法文本）+ 首页二维码扫码配对（设备码+令牌）；复用 pages-tv focus/keymap | `FastifyService` + 新 `ControlService` | 手机浏览器扫码后遥控 TV 全流程，延迟<300ms |
| M2b-2 | CEC/红外：libcec 守护（USB-CEC 适配器）与 ir-keytable/ir-ctl 键码表 → 统一 InputEvent → keymap（复用 TV keymap 框架）；CEC 开关机联动可选 | 新 `RemoteService/` | CEC 遥控器方向/OK/返回可用；红外键可自学习 |
| M2b-3 | 投屏收端：DLNA/UPnP MediaRenderer 收端（SSDP 应答 + 播放接管现有 player）+ AirPlay 收端（开源库，注意许可） | `DlnaService` 扩展 | 手机（乐播/系统 DLNA/AirPlay）投本地视频到 zyfun 播放可控 |
| M2b-4 | 直播 EPG/回看：xmltv EPG 节目单解析入库 + 频道节目单展示；时移/回看按源能力提供（如支持则做 DVR 简版录制） | `live/`（iptv/channel）+ 新表 | 频道带 EPG；有回看能力的源可回看 |
| M2b-5 | 全局设置项整理：硬解/播放器引擎/遥控/EPG 来源/投屏开关集中于设置页"影音主机"分区 | `setting` | 单页完成主要开关配置 |

**验收（M2 出口）**：手机扫码遥控 + CEC 遥控均可操作 TV；DLNA/AirPlay 投播成功；HEVC 硬解达标；直播 EPG 展示。
**风险**：Chromium VAAPI 各 GPU 差异大 → M0-4 spike 先行 + 机型对照表 + 软解兜底；CEC 硬件兼容矩阵 → 文档标注支持清单；AirPlay 协议逆向维护成本 → 收端仅做 DLNA 也视为达标，AirPlay 降级为 backlog。

### M3 —— 生态与产品化（≈4 周，可长期迭代）

**目标**：新用户"装好即能用"，源/插件像应用商店一样可管理；补家用细节功能。

| # | 任务 | 落点模块 | 验收 |
| --- | --- | --- | --- |
| M3-1 | 源/插件 repository：film/music/live 的源与插件统一"订阅清单 + 一键安装 + 版本检查/更新"（musicfree 订阅形态推广到全类型；PluginService autoLaunch 复用） | `plugin/` + `music/adapter` + 设置页 | 一条订阅 URL 装齐影视/音乐/直播源，可检测更新 |
| M3-2 | 网盘接入：alist API（列表/播放/缓存策略）；WebDAV 已有 | `StorageService` + `browser`/文件页 | alist 挂载可浏览播放 |
| M3-3 | 家长锁/儿童模式：PIN + 受限源/分类 + 时长上限 | `setting` + TV 首页 | 锁定后需 PIN 解锁，受限内容不可见 |
| M3-4 | 家用细节：屏保（时钟/海报轮播）、通知推送（下载/录制完成）、Web 端管理增强 | `NotificationService` + TV | 屏保自动进入，通知可达 |
| M3-5 | 语音搜索（可选，backlog 亦可）：本地 Whisper 小模型（KTV 已有 Python/uv 基建可复用）或云端 ASR | `SearchService` + mic 权限 | 语音→影视/音乐搜索结果 |
| M3-6 | 运营闭环：崩溃/错误上报开关、自动更新灰度通道、装机使用统计（隐私开关默认关） | `AppUpdater` + 设置 | 版本可灰度推送与回滚 |
| M3-7 | 生态协作文档：与 Kodi/影视仓 共存与数据互导说明（本地库 NFO 双向、Kodi 外链播放） | `docs/` | 重度用户可并行装 Kodi 不冲突 |

**验收（M3 出口）**：全新用户 10 分钟完成"装包/起容器 → 扫码 → 配源（订阅一条 URL）→ 看点播+直播+本地库+投屏"；家长锁/屏保可用。

---

## 3. 依赖、迭代节奏与前置 SPIKE

### 3.1 阶段依赖

```
M0（交付基座） ──► M1（本地库/刮削） ──► M2a（播放引擎） ──► M2b（遥控/投屏/EPG） ──► M3（生态/产品化）
    │
    └─ 并行前提：M0-4 硬解 spike 结果喂给 M2a；M1 与 M2b-1(手机遥控) 无强依赖，可并行
```

- M1 只依赖 M0（能装到目标机）；M1 与 M2b 无强依赖 → M2b-1 手机遥控可提前插入任何迭代；
- M2a 依赖 M0-4 spike（硬解可行性）；M2b-3 投屏收端依赖现有 DlnaService 与 player 控制面；
- M3-1 repository 化依赖 musicfree 订阅与 PluginService（均已存在），可独立提前。

### 3.2 迭代节奏（建议）

- 单迭代 2 周，结束点必须**可演示**（截屏/录屏/真机录像进 commit 说明或 docs 演示页）；
- 每个 M 阶段结束做一次"装机演练"：从目标机/容器白纸安装走验收路径；
- 版本节奏：`minor` 随阶段出口发版（沿用 Conventional Commits + AppUpdater 通道）。

### 3.3 前置 SPIKE 清单（正式开发前必须先验证，结论回填本表）

| # | Spike | 目的 | 结论（待回填） |
| --- | --- | --- | --- |
| S1 | 目标机 Chromium 硬解：N100(VAAPI)/RK3588(V4L2) 播 H.264/HEVC/AV1 | 决定 M2a 参数与兜底 | ✅ 本机 x86 参照（Ubuntu24.04 + AMD Vega20 + Mesa 26.1.3 radeonsi/libva1.20）VAAPI 驱动正常：H.264/HEVC(Main/Main10) **VLD 硬解 + 硬编**、VideoProc 可用；**无 AV1**（需 VCN4+，AV1 走软解）。诊断依赖 vainfo（目标机需装 `libva2 mesa-va-drivers vainfo`）。M2a 参数方向：`VaapiVideoDecoder` feature + ozone wayland + 忽略 GPU blocklist（实现时验证）。RK3588/V4L2 待真机补测 |
| S2 | arm64 打包链路：`build:linux:server:arm64` + `@zy/vlc` 等 native 依赖 | 决定 M0 CI 与裁剪策略 | ✅ native 盘点：`@libsql/client` 已含 **linux-arm64-gnu 预编译**（node_modules 实证）；`7zip-bin-full` 含 arm64 7za；`@zy/vlc`（Rust napi）**不在 dependencies 且 src 零引用** → server 包无阻塞，桌面若启用需另出 arm64 prebuild。electron-builder 26.15.3：deb/rpm 走内部 FPM，Linux 全架构可在 Linux host/Docker 构建。**决策：CI 用原生 arm64 runner（`ubuntu-24.04-arm`）matrix，deb 为 server 主产物，规避 AppImage 交叉不确定性** |
| S3 | TMDB 在本机/目标网络可达性 + 最快镜像/代理通道 | 决定 M1-3 刮削实现 | ✅ 本机实测：`api.themoviedb.org` **直连超时**，走本地代理 `401`（可达，需 API key 属正常）；`image.tmdb.org` 与 `www.themoviedb.org` **直连可达**（404/200）。结论：API 层需支持代理或 CN 镜像通道（如 tmdb 反代域名），海报图可直连——刮削器设计为"API 走可配置代理/镜像 + 图片直连 + 本地 NFO/JSON 优先兜底" |
| S4 | SMB/NFS 接入选型（系统 mount vs node 客户端库）与中文文件名兼容 | 决定 M1-2 | ✅ **系统挂载方案**：`MediaSourceType` 支持 local/smb/nfs/webdav（`@shared/types/library.ts`），smb/nfs 以"系统挂载后按本地目录扫描"落地（设置页 pathHint 已明示）；webdav 走既有 `StorageService`/t5-webdav。不引入 node 客户端库（SMB2/NFS 库增加 native 依赖与 arm64 打包风险）；中文文件名由系统挂载（utf8）与既有文件名解析兜底 |
| S5 | CEC 库（libcec 绑定 vs cec-client 子进程）与红外键码 | 决定 M2b-2 | ✅ **内核输入子系统（evdev）方案**：CEC/红外遥控在 Linux 上由内核归一为 `/dev/input/eventX` 的 EV_KEY，M2b-2 已落地 `CecService`（设备发现 + O_NONBLOCK 轮询 + keycode → TV keymap 语义事件），**无需 libcec 绑定**（避免 native 依赖与 arm64 打包风险）；libcec 守护（USB-CEC 适配器）与红外键码自学习记 backlog |
| S6 | DLNA/AirPlay 收端候选库成熟度与许可（GPL/AGPL 注意） | 决定 M2b-3 | ✅ **DLNA 自研最小 MediaRenderer**：M2b-3 已落地（SSDP 应答 + 设备/AVTransport/RenderingControl 描述 + SOAP 控制端点，无第三方 UPnP 库）；**AirPlay 收端记 backlog**（协议逆向维护成本高，开源库许可多 GPL/AGPL 且需重签名体系，暂不引入） |

---

## 4. 风险与对策总表

| 风险 | 等级 | 对策 |
| --- | --- | --- |
| Electron/Chromium 音频直通、杜比视界不可达（架构级） | 高 | 明确边界；M2a 外置引擎 mpv 兜底；普通流 Chromium 硬解覆盖 |
| 版权聚合源随时失效（film/music/live 逆向接口） | 高 | 已有换源/受限检测（KW_RESTRICTED 等）；M3-1 repository 化 + 多源；社区订阅集中管理 |
| Chromium VAAPI/V4L2 硬解机型差异大 | 中 | S1 spike + 机型对照表 + 软解兜底 + 设置开关 |
| TMDB 国内网络不稳 | 中 | M1-3 CN 优化 + 本地 NFO/JSON 优先，断网可离线用库 |
| arm64 native 依赖打包失败 | 中 | S2 先行；server 包可裁剪（如裁 @zy/vlc）；CI 双架构 |
| 本地库数据量大/首扫慢 | 中 | 后台队列 + 增量扫描 + 进度上报 |
| CEC/红外遥控硬件兼容矩阵 | 低 | 文档化支持清单；手机遥控（M2b-1）作为通用兜底 |
| 新表迁移风险（libsql） | 低 | 沿用 `migrate-X_Y_Z.ts` 迁移机制 + 迁移测试（见 `migrations/__tests__/`） |

---

## 5. 里程碑总览

| 里程碑 | 周期 | 交付要点 | 出口验收一句话 |
| --- | --- | --- | --- |
| **M0** | 2 周 | 双架构 deb/AppImage + Docker multi-arch + systemd/kiosk 模板 + 部署文档 | 干净机/容器装好即用，硬解 spike 有结论 |
| **M1** | 4 周 | MediaScanner + Scraper(TMDB/CN优化/本地优先) + `/v1/library` + 海报墙页面 + 续播字幕 | SMB 目录 → 海报墙 → 播放 → 续播闭环 |
| **M2a** | 2 周 | 硬解开关与降级 + 外置引擎(mpv) + 播放健壮性 | 硬解达标、原盘类可切 mpv |
| **M2b** | 3 周 | 手机遥控(WS+扫码) + CEC/红外 + DLNA/AirPlay 收端 + EPG/回看 | 手机/CEC 可遥控，投屏可播，直播带 EPG |
| **M3** | 4 周 | 订阅 repository + alist + 家长锁 + 屏保通知 + 运营闭环 | 新用户 10 分钟"装好即用" |

> 里程碑后 backlog（不承诺排期）：语音搜索、AirPlay 收端、DVR 录制、Kodi JSON-RPC 深度互操作、整盘镜像（若未来确需盒子固件再评估 buildroot）。

---

## 附录 A：与 Android TV 常用功能覆盖对照（目标态）

| Android TV 常用能力 | 目标覆盖 | 承担阶段 |
| --- | --- | --- |
| 在线点播（自建源生态） | ✅（tvbox/catvod/drpy） | 已有 |
| 官方流媒体 App / DRM 高清 | ❌ 边界外 | — |
| 直播 + 节目单 | ✅ EPG/回看 | M2b |
| 音乐 | ✅（lx/musicfree/内置） | 已有 |
| 本地 NAS 库海报墙 | ✅ | M1 |
| 遥控器（CEC/红外/蓝牙） | ✅ | M2b |
| 手机遥控/扫码 | ✅ | M2b |
| 投屏（收/发） | ✅ | M2b |
| 网盘/WebDAV/alist | ✅ | 已有 + M3 |
| 家长锁/儿童模式 | ✅ | M3 |
| 屏保/时钟/通知 | ✅ | M3 |
| 语音搜索 | 🟡 backlog | M3-5 |
| 应用商店（源/插件订阅） | ✅ | M3 |
| 游戏/儿童 Android App | ❌ 边界外 | — |

---

_本文档随开发推进持续更新：每阶段开工前按 §1.1 复核现状，SPIKE 结论回填 §3.3，风险新增回填 §4。_
