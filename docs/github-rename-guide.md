# zyfun → zytv 更名：GitHub 侧操作教程

代码内的更名已完成（见 `refactor: rename zyfun → zytv` 提交）。本文档说明 GitHub 网页端 / 命令行还需要做什么。

## 一、仓库更名（推荐）

在 GitHub 网页端把 fork 仓库从 `zytv`（或其他名）正式改名为 `zytv`，使代码内的 `Hiram-Wong/zyfun` 链接策略与仓库实际地址解耦：

> 注：本仓库代码中保留的 `Hiram-Wong/zyfun` 链接均指向**上游原仓库**，改名自己的仓库不影响它们。

1. 打开你的仓库 `https://github.com/tjsoftchip/zytv`
2. **Settings** → **General** → **Repository name** → 输入新名 → **Rename**
3. GitHub 会对旧地址做 301 重定向（`git remote` 不改也能拉取），但建议本地同步更新：

```bash
git remote set-url origin git@github.com:tjsoftchip/zytv.git
git remote -v   # 确认
```

> ⚠️ 改名后如有人引用旧地址，重定向在"再次新建同名仓库"时会失效。

## 二、默认分支改为 main（可选但推荐）

当前开发线在 `feat/server-tv-mode`，建议把它变成 main 作为主线：

```bash
# 本地：把 main 指到当前开发线并推送
git checkout -B main feat/server-tv-mode
git push -u origin main

# 网页端：Settings → Branches → 默认分支切为 main
# 然后删除旧分支：
git push origin --delete feat/server-tv-mode
git branch -d feat/server-tv-mode
```

之后同步上游照旧，与分支名无关：

```bash
git fetch upstream
git merge upstream/main   # 或 rebase
```

> `upstream` 仍指 `Hiram-Wong/zyfun.git`，保持不变。直连失败时按惯例加代理：
> `git -c http.proxy=http://127.0.0.1:10808 -c https.proxy=http://127.0.0.1:10808 fetch upstream`

## 三、GitHub Actions 工作流检查

`nightly-build.yml` 里有门槛判断，在你的仓库不会触发 nightly：

```yaml
should_run: ${{ github.repository == 'Hiram-Wong/zyfun' }}
```

- **不需要 nightly**：保持现状即可（代价最小）。
- **想要 nightly**：把上面两处（约第 16、30 行）的 `'Hiram-Wong/zyfun'` 改成 `'tjsoftchip/zytv'`。

`release.yml` 与 `build-server-packages.yml` 无仓库门槛，push tag（如 `v3.5.0`）即可触发。

## 四、electron-updater 更新通道

`electron-builder.yml` 中 `publish.repo: zytv` —— 自动更新要求 `github.com/tjsoftchip/zytv` 真实存在且 Releases 里有对应产物。改名/建仓完成后，打一次 tag 发个 Release 验证：

```bash
git tag v3.5.0 && git push origin v3.5.0
# Actions 跑完后到 Releases 检查 latest.yml / latest-linux.yml 是否生成
```

## 五、仓库展示项（网页端手工改）

- **About** 描述、topics（去掉 zyfun 相关 tag，加 zytv）
- **Social preview** 图片（若含旧 logo/名称）
- README 徽章如引用 `shields.io` 且带仓库名的，确认指向新地址
- Releases 页面历史如需保留上游版本说明，可保留不动

## 六、对上游的致谢（建议）

fork 换了自己的捐赠码后，建议在 README 或 About 保留对上游的致谢链接（AGPL 不强制，社区礼仪）：README 已保留"本项目的前身与代码基础"条目，无需额外改动。

## 七、检查清单

- [ ] 仓库已改名为 zytv，本地 origin URL 已更新
- [ ] 默认分支已切为 main，旧分支已删
- [ ] nightly 门槛已确认（保留或改 repository 判断）
- [ ] 打 tag 触发一次 Release，验证 updater 通道
- [ ] About/topics/Social preview 已更新
