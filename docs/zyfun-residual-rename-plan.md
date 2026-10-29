# zyfun 残留点清单：全面替换准备文档

主体更名已在 `refactor: rename zyfun → zytv` 完成。本文档盘点**有意保留**的 zyfun 残留点，说明每处的保留原因与"后续彻底替换"时的操作步骤。替换前请逐项确认风险。

## 一、必须永久保留（不可替换）

| 位置 | 内容 | 原因 |
|---|---|---|
| `src/main/index.ts`（migrateLegacyUserData） | 旧 userData 目录名 `zyfun` | 迁移逻辑本身就要引用旧目录名，删了用户数据会"丢失" |
| `src/main/utils/systemInfo.ts` | `ZYFUN_HEADLESS` / `ZYFUN_TV_MODE` 兼容读取 | 已部署的 Docker/systemd 环境仍在用旧变量名，删除会使旧部署静默失效 |
| `CHANGELOG.md` | 历史记录 | 历史事实，不可篡改 |
| 上游 URL（`Hiram-Wong/zyfun`，共 9 个文件） | homepage、插件商店、更新检查、Issue 链接、nightly 门槛等 | 上游仓库真实地址，指向别人的仓库，替换会 404。清单见下 |

上游 URL 文件清单：

- `.github/ISSUE_TEMPLATE/bug-report.zh-CN.yml` / `feature-report.zh-CN.yml`（旧 Issue 列表链接）
- `.github/workflows/nightly-build.yml`（`github.repository == 'Hiram-Wong/zyfun'` 门槛 ×2）
- `README.md`（"前身与代码基础"致谢 ×2）
- `package.json`（homepage）
- `packages/crypto/example/src/components/github-link.tsx`
- `src/main/services/FastifyService/routes/v1/aigc/utils/prompts.ts`（AIGC 开源地址介绍）
- `src/renderer/src/pages/setting/components/base/components/DialogUpdate.vue`（检查更新跳转）
- `src/shared/config/appInfo.ts`（PLUGIN_STORE_URL）

> 注：这些链接同时含路径内的 `zyfun` 与文档正文里的"zyfun"字样。若上游哪天也改名，可全局把 `Hiram-Wong/zyfun` 换成新地址。

## 二、后续可替换（当前为兼容/文档性残留）

### 1. 环境变量兼容层 —— 建议观察期后移除

`src/main/utils/systemInfo.ts` 中 `|| process.env.ZYFUN_*` 两个分支。

**移除条件**：确认所有 Server/Docker/systemd 部署（含你自己的 NAS、用户部署）都已改用 `ZYTV_*` 且已发布至少一个大版本。
**操作**：删除两处 `|| process.env.ZYFUN_* === 'true'`，并更新第 79/84/101 行注释中"兼容旧名"字样。
**同步检查**：`CLAUDE.md` 第 23 行与 `AGENTS.md`（同一文档）仍写 `ZYFUN_HEADLESS=true`，替换时应同步改为 `ZYTV_HEADLESS=true`。

### 2. userData 迁移代码 —— 建议大版本后移除

`src/main/index.ts` `migrateLegacyUserData()` 整个函数及调用点、`cpSync`/`dirname`/`join` 导入。

**移除条件**：旧版（≤3.4.x zyfun 版）用户基本已升级并完成一次迁移。
**操作**：删除函数与调用即可，`join`/`dirname` 若无其他使用一并清理导入。
**注意**：`docs/zyfun-compatible-filtered.json`、`docs/zyfun-tvbox-compatible.json` 两个数据文件名为旧称，若替换文件名需同步修改引用它们的文档（`grep -rn 'zyfun-compatible\|zyfun-tvbox' docs src`）。

### 3. 文档正文残留 —— 可随时替换

- `docs/github-rename-guide.md`：文内"zyfun → zytv"字样是教程本身内容，**永久保留**；About/topics 段落同理。
- 各 `docs/*.md`、README 内叙述性"基于 zyfun 深度定制"等句子：属事实陈述，建议保留以说明项目渊源；如想去掉，全局搜 `zyfun` 后逐句人工判断，不要无脑 sed（会误伤 URL）。

## 三、替换操作建议顺序

1. `grep -rn 'ZYFUN' --include='*.ts' --include='*.md' src docs` → 处理第二类第 1 项 + CLAUDE/AGENTS.md
2. 删除 `migrateLegacyUserData()`（第二类第 2 项）
3. 上游 URL 集中在 `Hiram-Wong/zyfun` 字符串，用 `grep -rln 'Hiram-Wong/zyfun'` 定位，仅在上游改名/失效时才动
4. 每步替换后跑 `pnpm build:check`（lint + test），涉及主进程需另跑 `pnpm typecheck`

## 四、快速自检命令

```bash
# 全部残留（排除历史与第三方产物）
git grep -n 'zyfun\|ZYFUN\|Zyfun' -- . ':!CHANGELOG.md' ':!*polywasm*'

# 未替换文件数（应只包含第一节列出的文件 + 本文档）
git grep -l 'zyfun\|ZYFUN\|Zyfun' -- . ':!CHANGELOG.md' ':!*polywasm*' | wc -l
```
