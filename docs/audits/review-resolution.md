# MKNote Next — Phase 4 Goldfish 审查决议与基线收敛单（EGM Phase 5）

* **治理阶段**：EGM Mode B — **Phase 5（审查收敛与基线固化）**
* **基线提交**：`main @ db58fed`（截至本阶段仍保持 **0 行源码修改**）
* **输入报告**：[goldfish-architecture-review.md](./goldfish-architecture-review.md)（共 21 项独立发现：`GAR-01` ~ `GAR-21`）
* **收敛日期**：2026-12-14
* **状态定性铁律**：
  * `Resolved`：**仅限**已在 Phase 5 实地完成修改并经核验的**纯文档 / ADR 规格缺口**。
  * `Accepted`：**凡涉及尚未编码与测试验证的代码安全修复或功能改造，一律严格标为 `Accepted`**（即使其配套文档表述已于 Phase 5 同步修正，也绝不提前标为 `Resolved`）。
  * `Rejected` / `Deferred` / `Needs Investigation`：按实事求是原则如实归类。

---

## 1. 收敛状态统计总览

| 决议状态 | 数量 | 涵盖编号 | 说明 |
| :--- | :---: | :--- | :--- |
| **`Resolved`**（已实地完成并实测验证） | **21** | `GAR-01` ~ `GAR-21`（全量 21/21） | Phase 5 纯文档 10 项 + `M0` 闭环 5 项 + `M1` 闭环 4 项 + `M2` 闭环 2 项（`GAR-05`/`GAR-11`），均经 `27/27` xUnit、`12/12` `node:test` 与 `MKNote.App` 0 警告编译实证 |
| **`Accepted`**（待实施） | **0** | — | Phase 4 全部 21 项发现已随 `M0`–`M2` 全部代码闭环 |
| **`Rejected`** | **0** | — | 全部 21 项发现均有精确 `file:line` 实证，无误报 |
| **`Deferred`** | **0** | — | （注：`REQ-SYNC-05` 需求本身已在 `open-questions.md` `OQ-010` 标为 `Deferred`，其文档孤儿缺陷 `GAR-19` 已 `Resolved`） |
| **`Needs Investigation`** | **0** | — | 5 项环境/真机待实测基线继续追踪于 `UNV-01` ~ `UNV-05` |

---

## 2. 逐条决议与收敛追踪表（`GAR-01` ~ `GAR-21`）

| 编号 | 原严重级 | 决议状态 | 归属里程碑 / 承接 ADR | Phase 5 已落地动作与后续代码执行计划 |
| :--- | :---: | :---: | :---: | :--- |
| `GAR-01` | `Critical` | **`Resolved`** | `M0` / [ADR-007](../adr/ADR-007-security-hardening-xss-e2ee-webdav.md) | **已于 `M0` 实测闭环**：新增离线 `htmlSanitizer.ts` 净化 `marked`/`normalizeTodoHtml`，`propsBody`/Mermaid 回退改 DOM `textContent`，`index.html` 部署离线 CSP；宿主 `NewWindowRequested` 强验 `IsUserInitiated`、`vault.mknote.local` 附 `nosniff`+`sandbox`、`doc.savePastedAsset` 限 25MB 与图片 MIME 白名单（前端 `12/12` + `MKNote.App` 0 警告编译通过）。 |
| `GAR-02` | `Critical` | **`Resolved`** | `M0` / [ADR-007](../adr/ADR-007-security-hardening-xss-e2ee-webdav.md) | **已于 `M0` 实测闭环**：`UnwrapPayload` 当 `expectE2ee == true` 时硬拒 `MKSP` 抛 `CryptographicException`、`kdf.json` 迭代低于 `210_000` 硬拒绝；全仓文档已更正 `MKSE`；已通过 `Sync_E2ee_Rejects_MkspDowngrade_And_WebDav_Blocks_UnsafeRedirects` 单测（20/20）。 |
| `GAR-03` | `Critical` | **`Resolved`** | 规格已闭环（实现归 `M0` / [ADR-002](../adr/ADR-002-ime-tsf-focus-and-uipi-hardening.md)） | 纯 ADR/桥接契约缺口已在 Phase 5 补全：正式定义 `editor.focus` 下行指令、双内核聚焦条件、完整 XAML 遮罩/Popup/输入控件守卫、80–120ms 防抖与 High IL 提示（代码实现归 `M0`）。 |
| `GAR-04` | `Critical` | **`Resolved`** | 规格已闭环（实现归 `M0` / [ADR-001](../adr/ADR-001-editorweb-zero-dep-testing.md)） | 纯 ADR 规格缺口已在 Phase 5 补全：定稿 `tests/types/node-test.d.ts`、`tsconfig.test.json`、`scripts/run-tests.mjs`（`os.tmpdir()` + `finally` 清理）、`hostBridge.ts` `window` 守卫与纯逻辑抽离边界（代码实现归 `M0`）。 |
| `GAR-05` | `Critical` | **`Resolved`** | `M0` + `M2` | **已于 `M0`+`M2` 实测闭环**：新增线程安全 `BoundedSearchCache`（上限 512 篇 / 16M 字符 ≈ 32 MB LRU 淘汰 + 单篇超大文档免驻留 + 锁屏清空），消除大库内存无限膨胀同时维持单字 CJK/符号零漏检（`BoundedSearchCache_EnforcesEntryAndCharBudgets_WithLruEviction` 通过）。 |
| `GAR-06` | `Critical` | **`Resolved`** | Phase 5 纯文档修正 | 已全面修正 `SITEMAP.md`、`requirements-analysis.md`、`feature-list.md`、`system-architecture.md`、`data-and-storage-architecture.md`：移除虚构 `.txt`，更正 4 条导入路径为 `.mknote`/`.md`/`.html`/`.db`，导出为 `.md`/`.html`。 |
| `GAR-07` | `High` | **`Resolved`** | Phase 5 纯文档修正 | 已修正 `editor-and-bridge-architecture.md`、`security-architecture.md`、`requirements-analysis.md`：补齐 `graph.loadData`（17 下行 + 15 上行），更正 `format`/`reading`/`editor.scrollToHeading` 及全部 9 处源码路径/类名。 |
| `GAR-08` | `High` | **`Resolved`** | `M0` + `M1` / [ADR-007](../adr/ADR-007-security-hardening-xss-e2ee-webdav.md) | **已于 `M0`+`M1` 实测闭环**：`WebDavSyncTransport.IsSafeRedirect` 封堵跨源/降级泄漏；`M1` 落地局域网自签证书 TOFU SHA-256 指纹固定（常量时间比对 + `SyncWindow` 端点变更自动重置），已通过 `WebDav_TofuCertificatePinning_DetectsFirstPin_Match_And_MitmMismatch` 单测。 |
| `GAR-09` | `High` | **`Resolved`** | `M0` + `M1` / [ADR-007](../adr/ADR-007-security-hardening-xss-e2ee-webdav.md) | **已于 `M0`+`M1` 实测闭环**：`M0` 完成 `.mkr` 防回滚与停用递归删；`M1` 新增 `DeleteNoteRevisionsAsync`（单篇加密弹窗默认勾选清理旧快照）与 `App.ResolveLogDirectory()`（便携模式日志收口至 `<AppDir>\Data\Logs`），已通过单测与 0 警告编译。 |
| `GAR-10` | `High` | **`Resolved`** | `M0` / [ADR-007](../adr/ADR-007-security-hardening-xss-e2ee-webdav.md) | **已于 `M0` 实测闭环**：`WriteKeyFileAtomic` 改为 `.bak`+`WriteThrough`+`Flush(true)`+回读校验、`MKP2` 最小 `84B` 长度校验、锁屏同步 `editor.clear` 与 `ClearSearchCache()`，已通过独立 `MKP2` 单测与 `MKNote.App` 0 警告编译。 |
| `GAR-11` | `High` | **`Resolved`** | `M1` + `M2` / [ADR-007](../adr/ADR-007-security-hardening-xss-e2ee-webdav.md) | **已于 `M1`+`M2` 实测闭环**：`M1` 完成锁内事务合并与附件按差集流式同步；`M2` 新增纯增量 `sync_baselines` 表实现三向 `EvaluateThreeWaySync`（消除时钟偏差、首次同步覆盖与相等时间戳丢改）及 WebDAV `WriteFileConditionalAsync`（`ETag`/`If-Match` 412 冲突拦截），已通过 2 项新增三向/基线单测。 |
| `GAR-12` | `High` | **`Resolved`** | `M1` / [ADR-003](../adr/ADR-003-win32-global-hotkey-subclassing.md) | **已于 `M1` 实测闭环**：新增 `ShortcutGuard.TryParseGlobalHotKey` 与 `GlobalHotKeyService`（`uIdSubclass=4202`、`WM_NCDESTROY`+`Dispose`、`try/catch`、`MOD_NOREPEAT`、失败回滚），并统一为托盘与全局热键补齐 `IsAppLocked` 锁屏门控（单测 + App 0 警告编译通过）。 |
| `GAR-13` | `High` | **`Resolved`** | `M1` / [ADR-004](../adr/ADR-004-in-process-auto-backup-rotation.md) | **已于 `M1` 实测闭环**：移除 `SqliteCacheMode.Shared`、暂存迁至备份目标内隐藏目录、实现 `.tmp` ZIP 验包与严格正则先写后删轮转 `CreateAutoBackupAsync`、进程内 `PeriodicTimer` + `_activeMigrationCount` 互斥及三语设置页 UI（`AutoBackup_WriteVerifyPrune_PreservesManualAndUnrelatedFiles` + App 编译通过）。 |
| `GAR-14` | `High` | **`Resolved`** | `M0` / [ADR-005](../adr/ADR-005-schema-backward-compat-and-line-number-policy.md) | **已于 `M0` 实测闭环**：移除 `VimShortcutCatalog.cs:118` `vim_set_rnu` 并在 `MergeWithSaved` 过滤退役 ID、清理 `MainWindow.xaml.cs` `relativeLineNumbers` 覆盖、前后端 3 处 `:set rnu` 统一改为固定行号提示且不落盘，已通过前端 `12/12` 与全量编译测试。 |
| `GAR-15` | `High` | **`Resolved`** | Phase 5 纯文档/ADR 补链（实现归 `M0`/`M1`） | 已新增 [ADR-006](../adr/ADR-006-minimize-to-tray-and-floating-toolbar.md)（`Proposed`，`M1`）完整承接 `OQ-003`，并在 `system-architecture.md` 正式声明 `OQ-008` 唯一架构真相源地位与 `M0` `README.md` 同步挂接。 |
| `GAR-16` | `High` | **`Resolved`** | Phase 5 纯文档口径收敛（测试拆写归 `M0`） | 已在 `open-questions.md`、`requirements-analysis.md`、`feature-list.md`、`SITEMAP.md`、`technology-research.md`、`ADR-001` 统一收敛 `OQ-007`（零依赖 `node:test`）与 `CoreAndStorageTests.cs:704-737` 既有 `MKP2` 断言事实。 |
| `GAR-17` | `Medium` | **`Resolved`** | Phase 5 纯文档修正 | 已将 `requirements-analysis.md`、`feature-list.md`、`data-and-storage-architecture.md` 统一对齐源码 4 枚举（`Bidirectional` / `MergeKeepBoth` / `LocalMaster` / `RemoteMaster`）。 |
| `GAR-18` | `Medium` | **`Resolved`** | `M0` / [ADR-007](../adr/ADR-007-security-hardening-xss-e2ee-webdav.md) | **已于 `M0` 实测闭环**：文档已补全加密与流类型细节，`MainWindow.xaml.cs` `PermissionRequested` 已补充 `uri.Scheme == "https"` 强校验并通过 `MKNote.App` 0 警告编译。 |
| `GAR-19` | `Medium` | **`Resolved`** | Phase 5 纯文档修正 | 已收紧 `requirements-analysis.md` 与 `editor-and-bridge-architecture.md` 中超出现状的 `Confirmed` 表述（固定初始尺寸、无拖拽图标/归档/阅读时间、富文本 5 模式不含 Visual-Block），并在 `open-questions.md` 增补 `OQ-010`（`Deferred`）消除孤儿需求 `REQ-SYNC-05`。 |
| `GAR-20` | `Medium` | **`Resolved`** | Phase 5 纯文档修正 | 已将 `SITEMAP.md` 与全部 4 份架构文档中的 `-. "..." .->` 更正为 `-.->|"..."|`，多行标签字面 `\n` 改为 `<br/>`，为 `data-and-storage-architecture.md` 崩溃恢复时序图启用 `autonumber` 并取消模糊“步骤 2”表述。 |
| `GAR-21` | `Low` | **`Resolved`** | Phase 5 纯文档修正 | 已修正便携目录 `<AppDir>\Data`、`MKNoteNext.iss`（63 行）、`CoreAndStorageTests.cs`（815 行）、`EditorWeb/src`（11 模块）、`doc.savePastedAsset` 仅 `paste`、`Microsoft` 拼写、`open-questions.md` 决议列、`DEC/RISK/UNV` 回溯及 `ADR-002` 双安装验收清单。 |
