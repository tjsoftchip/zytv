#!/usr/bin/env bash
# zytv Server systemd 服务安装助手（M0-3，docs/media-host-dev-plan.md §M0-3）
#
# 用法：
#   sudo ./build/server/install-server-service.sh            # 安装单元 + daemon-reload（不自动启动）
#   sudo ./build/server/install-server-service.sh --enable   # 安装并 enable --now（开机自启 + 立即启动）
#   ZYTV_INSTALL_DIR=/自定义路径 sudo ./build/server/install-server-service.sh --enable
#
# 卸载：systemctl disable --now zytv-server && rm /etc/systemd/system/zytv-server.service
set -euo pipefail

INSTALL_DIR="${ZYTV_INSTALL_DIR:-/opt/zytv}"
UNIT_SRC="${INSTALL_DIR}/resources/server/zytv-server.service"
UNIT_DST="/etc/systemd/system/zytv-server.service"

if [ ! -f "${UNIT_SRC}" ]; then
  echo "错误：未找到 ${UNIT_SRC}" >&2
  echo "请先安装 zytv deb（默认 /opt/zytv），或用 ZYTV_INSTALL_DIR 指定实际安装目录。" >&2
  exit 1
fi

if [ "$(id -u)" -ne 0 ]; then
  echo "错误：需要 root 权限（sudo）。" >&2
  exit 1
fi

install -m 0644 "${UNIT_SRC}" "${UNIT_DST}"
systemctl daemon-reload

if [[ "${1:-}" == "--enable" ]]; then
  systemctl enable --now zytv-server.service
  echo "✔ zytv-server 已启用并启动（数据目录 /var/lib/zytv，端口 9978）"
else
  echo "✔ systemd 单元已安装（${UNIT_DST}）"
  echo "  启用开机自启并立即启动：systemctl enable --now zytv-server"
  echo "  状态查看：systemctl status zytv-server"
fi
