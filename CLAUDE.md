# AI Assistant Guide

Guidance for AI coding assistants in this repository. See also `CLAUDE.md` (legacy duplicate) — this file is the source of truth.

## Stack & Architecture

Electron 41 desktop app (movie discovery/player) built with `electron-vite` + Vue 3 + TypeScript. Three-process layout under `src/`:

- `src/main/` — Electron main process. Entry `index.ts`; IPC in `ipc.ts`. All filesystem access goes through the `application` singleton.
- `src/preload/` — preload script; renderer↔main bridge via `contextBridge` only.
- `src/renderer/` — Vue 3 renderer (`src/renderer/src/`). Pages in `pages/`, Pinia stores in `store/`, auto-imported TDesign components.
- `src/shared/` — types/config shared across processes.

Main-process services of note: `FastifyService/` (embedded HTTP server with `routes/v1/...` versioned API), `DbService/` (libsql + drizzle, migrations in `DbService/migrations/migrate-X_Y_Z.ts`), `LoggerService`, `ProxyManager`, `BinaryService` (manages ffmpeg/ffprobe/uv binaries).

Workspace packages (`pnpm-workspace.yaml`, excludes `packages/vlc`): `@zy/crypto` at `packages/crypto/`.

## Commands

Requires Node ≥24.11.1 <24.16.0, pnpm 11.8.0 (see `package.json` `engines` + `packageManager`). Run `pnpm install` first.

- `pnpm dev` — dev with `dotenv` env loaded.
- `pnpm lint` — eslint `--max-warnings 0` (zero tolerance).
- `pnpm stylelint` / `pnpm stylelint:fix` — stylesheets (less/sass/vue/html).
- `pnpm test` — `vitest run --silent` across 4 projects: `main`, `renderer` (jsdom), `shared`, `scripts`. Per-project: `pnpm test:main`, etc.
- `pnpm typecheck` — runs `tsgo` (native TS preview) for node, `vue-tsc` for web, and `@zy/crypto` typecheck. NOT part of `pnpm lint`.
- `pnpm build:check` — **required before commits** = `pnpm lint && pnpm test`.
- `pnpm build:<platform>` — `electron-builder` builds; prefix `dotenv` loads `.env`.

## Non-Obvious Gotchas

- **Vite is rolldown-vite** — `vite` resolves to `npm:rolldown-vite@7.3.0` (workspace override). Don't assume stock Vite behavior.
- **Typechecking uses `tsgo`** (`@typescript/native-preview`), not `tsc`. The `typecheck` script is separate from `lint` — run both.
- **Three tsconfigs**: `tsconfig.node.json` (main), `tsconfig.web.json` (renderer), root `tsconfig.json` is a project-references shell with `experimentalDecorators`.
- **Patch before upgrade** — `patches/` customizes `@libsql/client`, `@tdesign-vue-next/chat`, `artplayer`, `electron-updater`, `electron-devtools-installer`, `atomically`, `file-stream-rotator`. `pnpm-workspace.yaml` `patchedDependencies` lists them.
- **Path access** — main process: `import { application } from '@application'` then `application.getPath('namespace.key', filename?)`. Never `app.getPath()` / `os.homedir()` / ad-hoc path joins. Utilities: `getSystemPath`, `getUserPath` from `@main/utils/path`.
- **Logging** — `import { loggerService } from '@logger'`; `loggerService.withContext('moduleName')`. Renderer must call `loggerService.initWindowSource('windowName')` first. Never `console.log` in main.
- **Aliases** (see `electron.vite.config.ts`): `@main`, `@shared`, `@db`, `@server`, `@logger`, `@pkg`, renderer `@`/`@renderer`/`@shared`.
- **Multiple main entry points** — `film_cms_adapter_t3_drpy_worker` and `film_cms_adapter_t3_catopen_worker` are separate Rollup inputs (worker bundles).
- **`@ncurc.yaml` reject list** — many pinned deps (electron, libsql, vitest, undici, typescript) are excluded from `ncu -u` upgrades. Respect the pins.
- **Conventional Commits enforced** — `commitlint` + husky `commit-msg`/`pre-commit`/`prepare-commit-msg` hooks. `lint-staged` runs prettier+eslint on staged files.
- **Sign commits** — use `git commit --signoff`. Keep history linear: `git pull --rebase`, never plain `git pull` on shared branches.

## Conventions

- Vue components: `PascalCase.tsx` (JSX). Services/hooks/utils: `camelCase.ts`.
- Tests: `*.test.ts` / `*.spec.ts` alongside source or in `__tests__/`.
- Type definitions centralized in `src/renderer/src/types/` and `src/shared/`.
- UI library: TDesign (`tdesign-vue-next` + `@tdesign-vue-next/chat`), auto-imported — don't manually import TDesign components.

## Security

- Never expose Node.js APIs directly to renderer; use `contextBridge` in preload.
- Validate all IPC inputs in main process handlers.
- URL sanitization via `strict-url-sanitise`.
