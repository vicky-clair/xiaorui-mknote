# MKNote Next — 可执行任务拆解清册（EGM Phase 6）

* **治理阶段**：EGM Mode B — **Phase 6（开发路线图与任务拆解）**
* **基线提交**：`main @ db58fed`
* **关联文档**：[milestones.md](./milestones.md)、[development-roadmap.md](./development-roadmap.md)、[review-resolution.md](../audits/review-resolution.md)
* **约束遵循**：每项任务分配全局唯一 `TASK-ID`、严格限定影响 **1–3 个模块**、具备明确前置依赖与客观验收标准；未获批/延期候选项全部物理隔离于第 4 节 `TASK-OPT-*`。

---

## 1. 里程碑 `M0` 任务清单（9 项：`TASK-M0-01` ~ `TASK-M0-09`）

### `TASK-M0-01`：E2EE 硬拒 `MKSP` 明文降级、收紧 KDF 下界与 WebDAV 重定向防凭据泄漏
* **涉及模块（2 个）**：`MKNote.Sync`、`MKNote.Tests`
* **追踪编号**：`GAR-02`、`GAR-08`、`ADR-007`、`REQ-SEC-07`、`REQ-SYNC-01`
* **前置依赖**：无
* **核心改动**：
  1. `EncryptedSyncService.cs:1003-1011`：`UnwrapPayload` 在 `expectE2ee == true` 时遇到 `MKSP` 魔数强制抛出 `CryptographicException`；将 `meta/kdf.json` 迭代下限从 `100_000` 收紧至 `210_000`。
  2. `SyncTransports.cs:205-227`：WebDAV 手动重定向禁止 `https → http` 降级，对跨主机/跨端口重定向禁止透传 `Authorization: Basic`（直接拒绝跨源重定向或剥离凭据头）。
  3. `CoreAndStorageTests.cs`：新增单元测试验证 E2EE 模式下注入 `MKSP` 明文清单/墓碑被拒绝、KDF 低于 210k 被拒绝以及跨源/降级重定向不泄密。
* **验收标准**：新增测试覆盖全部攻击分支；合法 `MKS2`/`MKSE` 老同步目录 100% 兼容可读；0 警告。

### `TASK-M0-02`：`VaultKeyManager` 掉电安全写入、84B 长度校验与 `MKP2` 独立 `[Fact]` 测试
* **涉及模块（2 个）**：`MKNote.Security`、`MKNote.Tests`
* **追踪编号**：`GAR-10`、`GAR-16`、`REQ-QA-02`、`ADR-001`、`ADR-007`
* **前置依赖**：无
* **核心改动**：
  1. `VaultKeyManager.cs:64-123,219-224`：`WriteKeyFileAtomic` 改为先备份 `vault.key.bak` → 以 `FileOptions.WriteThrough` + `Flush(true)` 写临时文件 → 回读验签确认无损 → 原子 `File.Move` 替换 → 清理 `.bak`；`RequiresPortablePassphrase` 与 `LoadOrCreate` 校验 `MKP2` 最小有效长度 `84B`，清晰区分“需口令”与“信封损坏”。
  2. `CoreAndStorageTests.cs:704-737`：将附着在 WebDAV 测试尾部的 `MKP2` 断言拆出为独立 `[Fact]`，并补齐直建 `MKP2`、错误口令拒开、以及 `<84B` 截断/损坏 `vault.key` 报错且绝不静默覆写原文件的边界测试。
* **验收标准**：`MKVP` ↔ `MKP2` 重封装前后 32 字节 VMK 恒等；损坏信封抛异常且原文件未被篡改。

### `TASK-M0-03`：崩溃恢复 `.mkr` 防旧日志回滚与废除启动无条件递归删目录
* **涉及模块（2 个）**：`MKNote.Storage`、`MKNote.Tests`
* **追踪编号**：`GAR-09`、`ADR-007`、`REQ-STOR-04`、`REQ-NFR-02`
* **前置依赖**：无
* **核心改动**：
  1. `SqliteVaultRepository.cs:1585-1625`：`RecoverPendingDirtyNotesAsync` 恢复前严格比对 `rec.SavedAt > note.UpdatedAt`；若 `.mkr` 旧于库内既有正文，仅安全清理过期 `.mkr` 而不静默回滚覆盖新版本。
  2. `SqliteVaultRepository.cs:233-265`：废除 `MigrateOutAnyPlaintextDevFiles()` 的无条件递归删除未加密目录/文件行为（改为零删除，仅检测记录提示），严守零数据丢失红线。
  3. `CoreAndStorageTests.cs`：新增过期 `.mkr` 不覆盖新正文测试与非加密残留目录不被误删测试。
* **验收标准**：新旧 `.mkr` 正反用例均通过；`VaultRootPath` 中任意用户额外目录启动后完好无损。

### `TASK-M0-04`：离线前端渲染 XSS/HTML 净化、严格 CSP 与 `hostBridge` 环境守卫
* **涉及模块（1 个）**：`MKNote.EditorWeb`
* **追踪编号**：`GAR-01`、`GAR-04`、`ADR-001`、`ADR-007`、`REQ-SEC-05`
* **前置依赖**：无
* **核心改动**：
  1. 封装轻量离线 HTML 净化模块（复用现有锁文件内 `dompurify` Apache-2.0 或严格白名单 DOM 净化器），在 `src/markdown/markdownEditor.ts`（`marked.parse()` 产出）与 `src/rich/richEditor.ts:326`（`normalizeTodoHtml` 改用 `DOMParser` 解析净化后回写）执行净化；将 `propsBody`（L1363）、`wikilink` `data-target`（L1449）与 Mermaid 错误回退（L1483）改为严格转义或 `textContent`/DOM API。
  2. `src/MKNote.EditorWeb/index.html`：添加离线严格 CSP（`default-src 'self'`、`img-src 'self' https://vault.mknote.local data:`、禁止外链连接与内联脚本执行，确保 KaTeX/Mermaid/Vite 打包产物正常工作）。
  3. `src/bridge/hostBridge.ts:28,55`：增加 `typeof window !== 'undefined'` 守卫，保证 Node 测试环境可安全导入。
* **验收标准**：含 `<img src=x onerror=alert(1)>`、`<script>` 与恶意 `data-target` 的 Markdown/HTML 样本渲染时零脚本执行；KaTeX/Mermaid/表格/扩展语法离线渲染正常；`vite build` 0 错误。

### `TASK-M0-05`：宿主 WebView2 沙箱响应头、上传白名单与锁屏清 DOM/缓存加固
* **涉及模块（2 个）**：`MKNote.App`、`MKNote.Storage`
* **追踪编号**：`GAR-01`、`GAR-05`、`GAR-10`、`GAR-18`、`ADR-007`
* **前置依赖**：`TASK-M0-03`、`TASK-M0-06`（避免并发修改 `MainWindow.xaml.cs`）
* **核心改动**：
  1. `MainWindow.xaml.cs:435-489,633-645`：
     * `NewWindowRequested` 强制校验 `args.IsUserInitiated`，阻断非用户点击脚本外跳；
     * `PermissionRequested` 校验 `uri.Scheme == "https" && uri.Host.Equals("appassets.mknote.local")`；
     * `vault.mknote.local` 响应追加 `X-Content-Type-Options: nosniff` 与 `Content-Security-Policy: sandbox`；
     * `doc.savePastedAsset` 增加单文件体积上限（25MB）与 MIME 白名单（拦截 `text/html`、`image/svg+xml`）。
  2. `SqliteVaultRepository.cs` + `MainWindow.xaml.cs:2398-2411`：新增 `ClearSearchCache()` 并在 `ShowAppLockOverlay()` 时同步调用 `SendToEditor("editor.clear", ...)` 与 `App.Vault.ClearSearchCache()`；解锁后按需重新加载当前笔记。
* **验收标准**：锁屏后编辑器 DOM 与内存明文检索缓存均为空；伪造 `text/html` 附件与非用户点击外跳均被拦截。

### `TASK-M0-06`：全链路清理相对行号残留（Core + App + EditorWeb）
* **涉及模块（3 个）**：`MKNote.Core`、`MKNote.App`、`MKNote.EditorWeb`
* **追踪编号**：`GAR-14`、`REQ-VIM-04`、`GAP-05`、`OQ-005`、`ADR-005`
* **前置依赖**：`TASK-M0-04`
* **核心改动**：
  1. `src/MKNote.Core/Models/VimShortcutCatalog.cs:118,145`：移除默认条目 `vim_set_rnu`，并在 `MergeWithSaved` 中过滤已退役 ID `"vim_set_rnu"`。
  2. `src/MKNote.App/Views/MainWindow.xaml.cs:531-541`：停止读取与覆盖 `relativeLineNumbers` 载荷及状态栏冗余文案（保留 `AppSettings.VimRelativeLineNumbers` 属性默认 `false` 兼容旧 JSON）。
  3. `src/MKNote.EditorWeb/src/markdown/markdownEditor.ts:750-759`、`src/rich/richVimEngine.ts:524-535`、`src/main.ts:121-133`：将 `:set rnu/nornu` 统一改为明确提示固定视觉行号策略且不触发设置落盘；停止上报可变 `relativeLineNumbers`。
* **验收标准**：执行 `:set rnu` 不再输出“已开启相对行号”；Vim 帮助窗不再列出 `:set rnu`；固定 `1, 2, 3...` 视觉行号零回归。

### `TASK-M0-07`：IME/TSF 统一焦点协调（新增 `editor.focus`）与安装包 `runasoriginaluser`
* **涉及模块（3 个）**：`MKNote.App`、`MKNote.EditorWeb`、`installer`
* **追踪编号**：`GAR-03`、`GAR-21`、`REQ-APP-09`、`REQ-APP-10`、`OQ-006`、`ADR-002`
* **前置依赖**：`TASK-M0-05`
* **核心改动**：
  1. `MKNote.EditorWeb`（`main.ts`、`src/markdown/markdownEditor.ts`、`src/rich/richEditor.ts`）：新增 `editor.focus` 下行处理及双内核条件 `focus()` 方法（遵循非 `reading` 态、非查找/命令行、非 `isComposing` 守卫）。
  2. `MainWindow.xaml.cs`：实现单一 `RestoreEditorFocusIfSafeAsync(string reason)`（80–120ms 防抖 `CancellationTokenSource` + 完整遮罩/`VisualTreeHelper.GetOpenPopupsForXamlRoot`/原生输入框守卫），挂载于 `BringToFront`、截屏返回、弹窗关闭、`Window.Activated` 与切笔记完成路径；检测 High IL 提权运行态并在状态栏提示 UIPI 风险。
  3. `installer/MKNoteNext.iss:63`：`[Run]` 追加 `runasoriginaluser`。
* **验收标准**：`EditorWeb` 编译零错误；原生搜索框/单篇解锁框/弹窗不被抢焦；真机双安装模式 Medium IL 与中文 IME 复测归入 Phase 9 签收单（`UNV-03`）。

### `TASK-M0-08`：搭建 `MKNote.EditorWeb` 零依赖 Node 24 `node:test` 回归测试基座
* **涉及模块（1 个）**：`MKNote.EditorWeb`
* **追踪编号**：`GAR-04`、`REQ-QA-03`、`OQ-007`、`DEC-01`、`RISK-003`、`RISK-009`、`ADR-001`
* **前置依赖**：`TASK-M0-04`、`TASK-M0-06`
* **核心改动**：
  1. 新增 `tsconfig.test.json`、`tests/types/node-test.d.ts` 与 `scripts/run-tests.mjs`（调用 Vite 既有 `esbuild` 输出至 `os.tmpdir()` 并执行单次 `node --test`，`finally` 清理）；在 `package.json` 新增 `"typecheck"` 与 `"test"` 脚本，**严禁改动 `package-lock.json`**。
  2. 抽离无 DOM 纯逻辑辅助模块（Vim Ex 地址/命令解析、Markdown `+` 剪贴板寄存器安全接管 `RISK-009`、视觉行聚类算法、HTML 净化纯函数）。
  3. 编写 `tests/*.test.ts` 覆盖：`mdExtendedSyntax.ts`、`emojiCatalog.ts`、`wordCount.ts`、HTML XSS 净化边界、Vim Ex `:N`/`:set rnu` 提示与 `+` 寄存器安全接管。
* **验收标准**：`npm run typecheck && npm test && npm run build` 在当前离线沙箱 100% `Passed`；`git diff package-lock.json` 为空。

### `TASK-M0-09`：同步根目录 `README.md` 与历史开发规格书顶部指引
* **涉及模块（1 个）**：根文档与 `docs/`
* **追踪编号**：`REQ-QA-04`、`OQ-008`、`GAP-07`
* **前置依赖**：`TASK-M0-01` ~ `TASK-M0-08`
* **核心改动**：
  1. 更新根目录 `README.md`：准确涵盖多标签栏、PDF 导出、固定视觉行号、双内核 Vim、Markdown 扩展语法（脚注/标题 ID/定义列表/150+ 离线 Emoji）、`MKVP` vs `MKP2` 威胁模型边界、WebView2 前置依赖（`RISK-011`）、正确导入/导出格式（`.mknote`/`.md`/`.html`/`.db`）与打包命令。
  2. 在 `docs/MKNote_Next_Development_Spec.md` 顶部补充历史快照说明与指向 `docs/architecture/` 唯一权威架构源的链接。
* **验收标准**：与实际代码 100% 一致；第三方竞品词扫描 0 命中。

---

## 2. 里程碑 `M1` 任务清单（6 项：`TASK-M1-01` ~ `TASK-M1-06`；须待 `M0` 签收后启动）

| 任务 ID | 任务名称 | 涉及模块（≤3） | 追踪编号 | 核心交付与验收 |
| :--- | :--- | :--- | :--- | :--- |
| `TASK-M1-01` | 全局系统热键（`uIdSubclass=4202`）与托盘/热键统一锁屏门控 | `Core`, `App`, `Tests` | `GAR-12`, `REQ-APP-07`, `ADR-003` | `ShortcutGuard.TryParseGlobalHotKey` + `GlobalHotKeyService`（`WM_NCDESTROY`/`try/catch`/`MOD_NOREPEAT`/失败回滚）+ 封堵锁屏态托盘/热键新建与截屏旁路 |
| `TASK-M1-02` | `MinimizeToTray` 托盘最小化状态机与 `ShowFloatingToolbar` 兼容冻结 | `Core`, `App` | `OQ-003`, `REQ-APP-08`, `ADR-006` | `AppWindow.Changed` 联动 `LockOnMinimize` + `BringToFront` `Restore()` + 设置页开关 + 注释冻结 `ShowFloatingToolbar` |
| `TASK-M1-03` | 进程内 `PeriodicTimer` 定时自动备份、先写验包后删轮转与设置 UI | `Core`, `Storage`, `App` | `GAR-13`, `REQ-STOR-06`, `ADR-004` | `CreateAutoBackupAsync`（`MKNoteAutoBackup_yyyyMMdd_HHmmssZ.mkbackup`、暂存迁离 `%TEMP%`、`.tmp` ZIP 验包、移除 `SqliteCacheMode.Shared`）+ 导入计数互斥 + 设置页 UI |
| `TASK-M1-04` | 同步锁内事务合并与附件按差集流式同步消除 OOM | `Storage`, `Sync`, `Tests` | `GAR-11`, `ADR-007` | `UpsertSyncedNoteAsync` 合并 `updated_at` 至 `_noteLocks` 事务内；拆 `ExportAllMediaBlobsAsync` 为哈希列举 + 逐项流式读取 |
| `TASK-M1-05` | 单篇加密历史快照清理提示与便携模式日志收口 | `Storage`, `App` | `GAR-09`, `ADR-007` | 启用单篇加密时提示清理该笔记历史快照与残留 `.mkr`；便携模式将崩溃/同步日志收口至 `<AppDir>\Data\Logs` |
| `TASK-M1-06` | 局域网 WebDAV 自签证书 TOFU SHA-256 指纹固定 | `Core`, `Sync`, `App` | `GAR-08`, `ADR-007` | 首次私网自签连接保存证书 SHA-256 指纹，指纹变更时阻断同步并向用户发出 MITM 告警 |

---

## 3. 里程碑 `M2` 任务清单（2 项：`TASK-M2-01` ~ `TASK-M2-02`；须待 `M1` 签收后启动）

| 任务 ID | 任务名称 | 涉及模块（≤3） | 追踪编号 | 核心交付与验收 |
| :--- | :--- | :--- | :--- | :--- |
| `TASK-M2-01` | 检索缓存有界化（LRU 上限或真 FTS5 主查+符号回退） | `Storage`, `Tests` | `GAR-05` | 消除 `_searchContentCache` 无上限内存增长，保持单字 CJK 与纯符号零漏检并通过大数据量测试 |
| `TASK-M2-02` | E2EE 三向 `last_synced_sha256` 基线与 WebDAV `ETag`/`If-Match` 条件写 | `Storage`, `Sync`, `Tests` | `GAR-11` | 消除首次同步/相等时间戳静默覆盖及双端并发覆写 `meta/*.mke` 清单风险 |

---

## 4. 隔离区：未获批 / 延期可选任务（`TASK-OPT-*`，严禁混入 `M0`–`M2`）

| 可选 ID | 候选项 | 来源 | 当前状态 | 准入条件 |
| :--- | :--- | :--- | :---: | :--- |
| `TASK-OPT-01` | 最近 N 次同步摘要历史可视化面板 | `REQ-SYNC-05` / `OQ-010` | `Deferred` | 须在 Phase 13 或新需求评审中获用户显式批准 |
| `TASK-OPT-02` | `notes.title_pinyin` 真实中文拼音首字母/全拼检索与排序 | `REQ-STOR-07` / `OQ-004` | `Deferred` | 须先提交独立零依赖/许可合规拼音词典 RFC 并获批 |
| `TASK-OPT-03` | `Mermaid` 前端块按需动态 `import()` 懒加载减重 | `RISK-008` / `UNV-04` | `Unapproved` | 待 `UNV-04` 实测冷启动/渲染性能数据后再评估收益 |
| `TASK-OPT-04` | 在 `EditorWeb` 叠加 `Vitest + jsdom` DOM 交互测试层 | `DEC-01` 备选 | `Unapproved` | 仅在 `node:test` 无法覆盖关键 DOM 事件且本机联网允许更新锁文件时申请 |
