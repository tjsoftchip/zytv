#!/bin/sh
# zyfun deb 安装后处理（M0-3；electron-builder `deb.afterInstall`，被打包为 DEBIAN/postinst）
# 桌面版与 Server 版共用同一包结构，本脚本保持通用幂等：
#   1) 确保数据目录 /var/lib/zyfun 存在（Server 常驻/升级共用）
#   2) 包内含 resources/server/zyfun-server.service 时注册为 systemd 单元（仅注册，不自动 enable，
#      是否开机自启由用户用 ./build/server/install-server-service.sh --enable 决定）
#   3) 刷新桌面/图标缓存（尽力而为，工具缺失不阻断安装）
set -e

# 1) 数据目录
if [ ! -d /var/lib/zyfun ]; then
  mkdir -p /var/lib/zyfun
fi

# 2) systemd 单元注册（存在才装；daemon-reload 幂等，失败不阻断）
UNIT_SRC="/opt/zyfun/resources/server/zyfun-server.service"
if [ -f "${UNIT_SRC}" ]; then
  install -m 0644 "${UNIT_SRC}" /etc/systemd/system/zyfun-server.service
  if command -v systemctl >/dev/null 2>&1; then
    systemctl daemon-reload 2>/dev/null || true
  fi
fi

# 3) 桌面缓存刷新（无工具时忽略）
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q 2>/dev/null || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f /usr/share/icons/hicolor 2>/dev/null || true
fi

exit 0
