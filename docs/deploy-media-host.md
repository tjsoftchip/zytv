# zyfun 影音主机部署手册（M0-5）

> 对应 docs/media-host-dev-plan.md §M0-5。覆盖三种安装形态：
> **① Docker（推荐 NAS/容器基座）② deb + systemd（裸机/小主机）③ NAS 内 Docker**，
> 末尾附目标机型对照初表（S1/S2 spike 结论落点）。
>
> 产物来源：
> - deb/AppImage：`pnpm build:linux:server`（x64/arm64）或 CI（.github/workflows/build-server-packages.yml，手动触发）
> - 镜像：根目录 Dockerfile + docker-compose.yml（multi-arch：`docker buildx build --platform linux/amd64,linux/arm64`）

---

## 0. 安装前须知

- **端口**：服务默认监听 `9978`（`VITE_API_PORT` 为**构建期**变量——构建/镜像必须带 .env 或 `cp .env.example .env`，否则端口随机化，本仓库 Dockerfile 与 CI 已处理，手工构建时注意）。
- **令牌**：设置 `ZYFUN_API_TOKEN`（Docker 环境变量 / systemd `EnvironmentFile`），Web 与 API 都需 `Authorization: Bearer <token>`。
- **数据目录**：统一 `/var/lib/zyfun`（数据库/配置/日志），务必持久化。
- **硬解前提**（S1 结论）：Intel/AMD 走 VAAPI、RK 走 V4L2；目标机需有 `/dev/dri`（组 `video`/`render`）。AV1 需较新核显（VCN4+/RGA 系），否则软解。
- **无头模式**：Server 形态必须设 `ZYFUN_HEADLESS=true`（systemd 单元/Dockerfile 已内置）。

---

## ① Docker 形态

```bash
# 1) 构建镜像（或直接使用已发布的镜像 tag）
docker buildx build --platform linux/amd64,linux/arm64 -t zyfun:server .

# 2) 准备 .env 并起服务（模板见仓库根 docker-compose.yml）
cp .env.example .env
vim .env        # 至少设置 ZYFUN_API_TOKEN
docker compose up -d

# 3) 验证
curl -H "Authorization: Bearer $ZYFUN_API_TOKEN" http://127.0.0.1:9978/
```

**媒体/硬解直通**（按需取消 docker-compose.yml 内注释）：

| 场景 | 直通项 |
| --- | --- |
| 本地影视库（后续 M1） | 把媒体目录 bind 挂载进容器（`-v /path/to/media:/media:ro`） |
| 硬解（VAAPI/V4L2） | `devices: /dev/dri:/dev/dri`（容器用户已加入 video/audio 组；宿主机组号不同用 `group_add`） |
| 音频直出（KTV/接电视） | `devices: /dev/snd:/dev/snd` |
| 遥控设备（后续 M2b） | `devices: /dev/input:/dev/input` + `/run/udev` 只读挂载 |
| 自动发现（后续 DLNA/投屏收端） | `network_mode: host`（同时移除 ports 映射） |

**更新**：`docker compose pull && docker compose up -d`（镜像内数据卷不动，升级无损）。

---

## ② deb + systemd 形态（裸机 / 小主机）

```bash
# 1) 安装（CI 产物或本地 pnpm build:linux:server:x64）
sudo dpkg -i zyfun-linux-<version>-x64.deb      # 默认安装到 /opt/zyfun
#    依赖缺失时：sudo apt-get -f install

# 2) 服务常驻（deb 已自动注册单元，仅需启用；或直接用助手脚本）
sudo ./build/server/install-server-service.sh --enable
#    → 生成 /etc/systemd/system/zyfun-server.service 并 enable --now
# 自定义令牌：echo 'ZYFUN_API_TOKEN=xxx' | sudo tee /etc/zyfun/server.env
# 状态：systemctl status zyfun-server | journalctl -u zyfun-server -f

# 3) TV kiosk（可选：开机直达 TV 全屏）
cp resources/server/zyfun-tv.desktop ~/.config/autostart/
#   桌面会话需开启自动登录；桌面版 zyfun 与 Server 服务可共存（服务无头，互不影响）

# 4) 卸载
sudo dpkg -r zyfun
sudo systemctl disable --now zyfun-server   # 数据保留在 /var/lib/zyfun
```

> 说明：deb 的 `postinst`（build/linux-deb-postinst.sh）只会**注册** systemd 单元、不自动启动——
> 是否开机自启由用户显式执行上一步决定，避免桌面用户被无头服务打扰。

---

## ③ NAS 内 Docker（飞牛 fnOS / 群晖 / 威联通等）

通用步骤（以带 Docker 的 NAS 为例，图形界面路径类似）：

1. 把 `docker-compose.yml` 上传到 NAS（或复制到 Container Manager / 飞牛应用中心的手动 compose）。
2. 按注释填：`ZYFUN_API_TOKEN`、媒体目录 bind 挂载、需要时开 `/dev/dri` 直通。
3. 启动后访问 `http://<NAS-IP>:9978/`；把页面加入电视/手机书签，或后续做手机遥控（M2b-1）。

**硬件注意**：NAS 若带 HDMI（飞牛 x86 主机常见）且想直连电视当播放机，用 `network_mode: host` +
`/dev/snd` 直通；不带 HDMI 的 NAS 只当"服务端 + 局域网播放"，由电视/盒子访问页面，无需音频直通。

---

## 目标机型对照初表（S1/S2 结论落点，待真机实测回填）

| 类别 | 代表机型 | 架构 | 建议安装形态 | 解码通道 | 预期能力（S1 参照） | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| x86 迷你主机 | N100/N5105/N305、AMD 小主机 | amd64 | deb+systemd 或 Docker | VAAPI（`/dev/dri`） | H.264/HEVC 硬解 ✓；AV1 视核显（N100 支持 AV1 解码） | M2a 参数实现后实测回填 |
| x86 NAS | 飞牛/群晖/威联通（Intel 核显） | amd64 | Docker（compose） | VAAPI | 同 x86 迷你主机 | 带 HDMI 机型可直连电视 |
| ARM 单板 | RK3588/3566（ROCK 5 / Orange Pi 5 / 香橙派等） | arm64 | deb+systemd（Armbian/Ubuntu 基座）或 Docker | V4L2（RKMPP/`/dev/dri`） | HEVC 硬解 ✓；AV1 视 RK 版本（RK3588 支持 AV1 解码） | 需较新内核/驱动；S1 待真机补测 |
| ARM 电视盒 | Amlogic S905X3/X4（HK1/X96 等） | arm64 | Docker（Armbian 基座，若可刷） | V4L2（Amlogic 闭源驱动弱） | H.264/HEVC 基本可解 | 驱动碎片化，优先考虑 RK 系或保持 Android 原系统 |
| 纯 x86 台式/旧机 | 任意带核显 Intel/AMD | amd64 | deb+systemd（TV kiosk） | VAAPI | H.264/HEVC ✓ | 本机参照：Ubuntu24.04+AMD Vega20 VAAPI 实测正常（H264/HEVC 硬解硬编，无 AV1） |

> 本机 x86 参照结论（S1）：VAAPI 驱动正常，H.264/HEVC(Main/Main10) VLD 硬解 + 硬编，无 AV1；
> 诊断依赖 `vainfo`（目标机装 `libva2 mesa-va-drivers vainfo`）。
> 上表"预期能力"列需在各目标机型完成 M0-4 初验后回填实测结果。

---

_维护：随 M0-4 真机验证与 M1+ 功能落地持续更新；SPIKE 结论与实施进度以 docs/media-host-dev-plan.md §3.3 与仓库 commit 为准。_
