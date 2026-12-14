# MKNote Next — 下一版本需求清单（EGM Phase 13）

* **治理阶段**：EGM Mode B — **Phase 13（下一版本需求与迭代规划）**
* **来源依据**：Phase 9 [known-issues.md](../qa/known-issues.md)、Phase 10 [code-quality-report.md](../audits/code-quality-report.md)、Phase 11 [release-checklist.md](../release/release-checklist.md)、Phase 12 [architecture-drift-report.md](../audits/architecture-drift-report.md) 及早期隔离区 `TASK-OPT-01..04`
* **更新日期**：2026-12-14
* **状态说明**：本清单全部条目当前状态均为 **`Proposed (Awaiting Next-Cycle Approval)`**，严格区分为 **Bug Fixes（补丁修复）**、**Enhancements（体验与质量增强）** 与 **RFCs（架构演进提案）** 三大类别，绝不混编或私自实施。

---

## 1. Bug Fixes & Release Hygiene（`v1.0.1` 优先补丁集）

> 目标：在 `v1.0.0` 实机发布后第一时间收敛 Phase 12 新发现的 2 项精准微缺口、安装包许可声明自动收录及 31 项文档基线滞后，**严守零破坏性变更与零数据丢失红线**。

| 需求 ID | 关联追溯 | 优先级 | 需求描述与验收标准 |
| :--- | :--- | :---: | :--- |
| **`NVR-BUG-01`** | `DRF-G1` / `CQR-01` | **P0** | **补齐 Markdown Vim `ZZ` 与 `:qa` 的防抖刷盘**：在 `markdownEditor.ts` 的 `mkSaveAndCloseTab`（`ZZ`）与 `:qa` 回调前调用 `this.flushPendingEmit()`，与 `:w`/`:wq`/`:x`/`:wqa` 及富文本 `ZZ` 行为 100% 对齐，杜绝 240ms 内按 `ZZ` 丢失尾字。 |
| **`NVR-BUG-02`** | `DRF-G2` / `CQR-13` | **P1** | **便携模式启动彻底隔离宿主机自启注册表**：在 `MainWindow.xaml.cs` `MainWindow_Loaded` 启动加载阶段，当 `App.Vault.IsPortableMode == true` 时跳过 `AutoStartService.IsEnabled()`，防止宿主机注册表状态污染便携 `vault.db`。 |
| **`NVR-BUG-03`** | `DRF-G3` / `CQR-33` | **P1** | **安装包自动收录开源声明**：在 `installer/MKNoteNext.iss` `[Files]` 显式增加 `Source: "..\THIRD-PARTY-NOTICES.txt"; DestDir: "{app}"`，并同步 `README.md`、`AGENTS.md`、`installer/README.md` 打包指引，杜绝人工漏拷贝。 |
| **`NVR-BUG-04`** | `DRF-G6` / `CQR-20` | **P2** | **收口剩余单笔记锁与敏感内存清理**：将 `MoveNoteToCategoryAsync`、`UpdateNoteTagsAsync`、`RestoreNotesBatchAsync` 首段纳入 `_noteLocks`；为 `VaultKeyManager` 与 `SqliteVaultRepository` 实现 `IDisposable`（退出清零 `_masterKey`、清理 `_noteLocks` 与 `_autoBackupLock`）。 |
| **`NVR-BUG-05`** | `DRF-U01` / `DRF-D01`~`D18` / `DRF-G7` | **P1** | **全库文档基线一次性对齐**：统一 `test-plan.md` 与 `deployment-guide.md` 的 `MAN-01..08` 编号；将 4 份架构文档、7 份 ADR、`docs/SITEMAP.md`、根与 9 份子目录 `README.md`、`AGENTS.md` 同步至 46 项测试 / 11 张表 / 13 个 TS 模块 / 18 下行 IPC 实盘事实；修正 `test-report.md` 与 `code-quality-report.md` 的许可算数 `4+3+2=9`；清理 `Migration/README.md` 与 `technology-comparison.md` 残留 `.txt` 误述及 `Strings.cs` 废弃 `set_vim_rel`。 |

---

## 2. Enhancements（`v1.1.0` 体验、国际化、运维与测试覆盖增强）

> 目标：系统解决 Phase 10 审计指出的多语言完整度、无障碍、运维日志、全局热键配置 UI 与剩余自动化测试覆盖短板。

| 需求 ID | 关联追溯 | 优先级 | 需求描述与验收标准 |
| :--- | :--- | :---: | :--- |
| **`NVR-ENH-01`** | `CQR-14` / `REQ-NFR-06` | **P1** | **全窗口三语本地化收口（zh-CN / en-US / ja-JP）**：为 `SyncWindow`、`VimShortcutsWindow`、`MarkdownGuideWindow`、`StickyNoteWindow`、`ScreenCaptureWindow`、便携解锁窗、主窗右键菜单及 `GlobalHotKeyService` 报错文案全部接入 `Strings.T(...)`，消除中英混写与非中文界面中文残留。 |
| **`NVR-ENH-02`** | `CQR-21` / `ADR-003` | **P1** | **全局热键设置 UI 与组合键安全收紧**：在偏好设置弹窗开放 `HotKeyShowHide`/`HotKeyNewNote`/`HotKeySearch` 可视化编辑；`ShortcutGuard.TryParseGlobalHotKey` 禁止裸 `Shift+字母/数字/空格` 并拦截 `Alt+Tab`/`Ctrl+Shift+Esc`/`Win+L`；`GlobalHotKeyService.ApplySettings` 增加三槽重复热键预检。 |
| **`NVR-ENH-03`** | `CQR-28` | **P2** | **无障碍（a11y）与键盘可操作性增强**：为主窗 14+ 个纯图标按钮补齐随语言切换的 `AutomationProperties.Name`；多标签页升级为可键盘聚焦切换交互控件；前端补齐纯图标 `aria-label`、状态条 `aria-live="polite"`、同步 `<html lang>` 与多语言富文本占位符。 |
| **`NVR-ENH-04`** | `CQR-29` / `KI-06` | **P2** | **运维日志脱敏轮转与 WebView2 运行时缺失引导**：`LogCrash` 与 `LogSyncError` 掩码 `%USERPROFILE%` 与 URL 认证段并实施 2 MB / 7 天自动轮转；`InitWebViewAsync` 显式捕获 `WebView2RuntimeNotFoundException` 弹出中文/三语离线安装指引；设置页增加 `.mkbackup` 归档范围说明（不含 `revisions.db`）与可选清理 `.webview2_cache`。 |
| **`NVR-ENH-05`** | `DRF-G4` / `DRF-G5` / `CQR-24` / `CQR-26` / `CQR-27` / `CQR-34` / `CQR-35` | **P2** | **前后端代码质量、类型严检与测试覆盖增量**：① 抽离共享 `utils/visualRowMeasure.ts` 并补 `node:test`；② `mdVisualLineNumbers.ts` `requestMeasure` 传入 `key: this` 合并单帧测量并复用 gutter DOM；③ `htmlSanitizer.ts` 升级 HTML 标签层严格白名单；④ 新增 `GetAllNoteTitlesAsync()` 消除切笔记全表查询；⑤ `CoreAndStorageTests.cs` 补齐 `ImportLegacyDbAsync`、`BoundedSearchCache` 字符预算淘汰、`VimShortcutCatalog` `vim_set_rnu` 过滤及 KDF `<210_000` 降级拒绝用例；⑥ `tsconfig.json` 开启 `noUnusedLocals`/`noUnusedParameters`，收紧 `hostBridge.ts` `any`，`run-tests.mjs` 改为 `logLevel: 'warning'` 并打印 `run.error`，`vite.config.ts` 扩展 PRI 限定符防线；⑦ 清理 `ExportAllMediaBlobsAsync` 等死代码并审批移除零引用 `CommunityToolkit.Mvvm`。 |

---

## 3. Architecture RFCs & Optional Backlog（`v1.2.0+` — 须先立项 ADR/RFC 审批）

> 目标：针对涉及大范围结构重构、存储索引策略或新增依赖的议题，强制先走轻量 RFC / 基准测试后再决策，避免过度设计与回归风险。

| RFC 编号 | 关联追溯 | 提案主题 | 决策前置条件与评估重点 |
| :--- | :--- | :--- | :--- |
| **`NVR-RFC-01`** | `CQR-15` | **4 大核心类渐进模块化拆解** | 将 `MainWindow.xaml.cs`（3,997 行）、`SqliteVaultRepository.cs`（2,611 行）、`richVimEngine.ts`（2,561 行）、`markdownEditor.ts`（1,680 行）分阶段按子域拆分为独立协调器/局部类（如 `WebViewBridgeHost`、`TabWorkspaceController`、`VaultBackupManager`、`mdReadingRenderer.ts`、`richVimEx.ts`），单 PR 仅拆一个子域且全程 46+ 测试不降级。 |
| **`NVR-RFC-02`** | `CQR-12` / `KI-05` / `UNV-04` | **`notes_fts` 索引策略与超长文档行号基准** | 实测万字/十万字大库与长文档基准（`UNV-04`）：评估对长度 `>= 3` 非纯标点检索接入 `notes_fts` 预筛候选集（短词/符号回退精确扫描）vs 保留表结构停写 `UpdateFtsIndexAsync` 降低自动保存写放大；并决定是否对 10w 字长文档引入虚拟化行号槽。 |
| **`NVR-RFC-03`** | `TASK-OPT-03` / `CQR-27` | **`Mermaid` 动态按需懒加载** | 将 `markdownEditor.ts:12` 顶层静态 `import mermaid` 改为命中 `mermaidBlocks.length > 0` 时动态 `await import('mermaid')`，实测对 WebView2 冷启动耗时与内存占用的收益，并验证离线 `appassets.mknote.local` 动态 chunk 路由零 403/PRI249 告警。 |
| **`NVR-RFC-04`** | `TASK-OPT-01` / `TASK-OPT-02` / `TASK-OPT-04` / `CQR-25` | **可选增强与依赖治理评估** | 评估以下 4 项是否立项：① 显式声明前端开发依赖 `esbuild` 与 `@types/node` 消除幽灵依赖（`CQR-25`）；② 引入轻量 DOM 测试能力覆盖 `htmlSanitizer` `DOMParser` AST 路径与 `RichVimEngine`（`TASK-OPT-04`）；③ 同步历史审计面板（`TASK-OPT-01`）；④ 离线中文拼音首字母检索词典（`TASK-OPT-02`，需评估包体积与维护成本）。 |
