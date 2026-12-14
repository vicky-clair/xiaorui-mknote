# ADR-001：采用 Node 24 原生 `node:test` 作为 `MKNote.EditorWeb` 零依赖自动化测试基座

* **状态**：`Accepted`（已于 `M0` 实施并通过 `14/14` 前端 `node:test`、`tsconfig.test.json` 严检与独立 `MKP2` xUnit 单测签收）
* **日期**：2026-12-14
* **关联需求 / 决策 / 风险**：`REQ-QA-02`、`REQ-QA-03`、`GAP-06`、`OQ-007`、`DEC-01`、`RISK-003`、`RISK-009`
* **计划归属里程碑**：`M0`

## 背景
`src/MKNote.EditorWeb/src/` 承载 11 个 TypeScript 模块，目前自动化测试数为 0，且 `tsconfig.json` 的 `"include": ["src"]` 未覆盖测试目录、`package.json` 未安装 `@types/node`、`src/bridge/hostBridge.ts:28,55` 在模块顶层直接访问 `window`。同时，受离线/代理环境约束，引入新 npm 依赖会造成锁文件震荡与离线验证阻断。

## 决策（Accepted）
1. **零依赖运行器编排（`scripts/run-tests.mjs`）**：
   * 利用 Node 24（`>= 24.x`）原生测试运行器 `node --test` 与 Vite 现有依赖链内置的 `esbuild`，**不新增任何 npm 依赖、不改动 `package-lock.json`**；
   * `scripts/run-tests.mjs` 调用 `esbuild`（`platform: 'node'`, `format: 'esm'`, `bundle: true`）将 `tests/**/*.test.ts` 编译输出至 `os.tmpdir()` 下的唯一临时目录，以单次非交互方式执行 `node --test` 并透传退出码，在 `finally` 中清理临时目录；
   * 在 `package.json` 固定注册 `"typecheck": "tsc -p tsconfig.test.json --noEmit"` 与 `"test": "node scripts/run-tests.mjs"`。
2. **TypeScript 测试严检（无 `@types/node` 依赖方案）**：
   * 新增 `tsconfig.test.json`（`extends: "./tsconfig.json"`，设置 `noEmit: true`，`include: ["src", "tests"]`）；
   * 新增轻量本地类型声明 `tests/types/node-test.d.ts`（声明 `node:test` 与 `node:assert/strict` 常用签名），确保 `npm run typecheck` 零新增依赖且零 `TS2307` 报错。
3. **前置 DOM/环境解耦边界**：
   * 为 `src/bridge/hostBridge.ts:28,55` 增补 `typeof window !== 'undefined'` 安全守卫，防止非浏览器环境导入崩溃；
   * 首批测试直接覆盖纯逻辑模块 `src/markdown/mdExtendedSyntax.ts`、`src/markdown/emojiCatalog.ts`、`src/utils/wordCount.ts`；
   * 将 Vim Ex 命令/行号地址解析、Markdown Vim `+` 剪贴板寄存器安全接管（接收注入的 `registerController`，覆盖 `RISK-009`）与视觉行矩形聚类逻辑抽离至无 DOM 依赖的纯 TS 辅助模块后再接入 `node --test`。
4. **配套后端 `MKP2` 独立测试（`REQ-QA-02`）**：
   * 将 `tests/MKNote.Tests/CoreAndStorageTests.cs:704-737` 附着在 WebDAV 测试尾部的 `MKP2` 断言拆分为独立 `[Fact]`，并补齐直建 `MKP2` 与损坏/截断（`< 84B`）`vault.key` 拒绝不覆写边界用例。

## 备选方案
* **备选 1：`Vitest` + `jsdom`**（原 `OQ-007` 方案 A，已于 Phase 2 `DEC-01` 获批调整）：需联网安装并改动 `package-lock.json`，且无真实布局像素测量能力；保留为后续如确需复杂 DOM 事件单测时的增量选项。
* **备选 2：Playwright / WebView2 E2E**：仅作为发布前真机冒烟补充。

## 影响与约束
* **正向**：0 新增外部依赖、0 生产包体积增量、100% 离线/沙箱可秒级执行。
* **局限**：真实浏览器像素排版（中文视觉折行与点击定位）仍配合 Phase 9 手工清单验证。
