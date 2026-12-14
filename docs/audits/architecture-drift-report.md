# MKNote Next — EGM Phase 12 架构与文档漂移审计报告

* **治理阶段**：EGM Mode B — **Phase 12（架构与文档漂移审计）**
* **审计日期**：2026-12-14
* **审计基线**：`main @ db58fed` + 工作区 `M0 + M1 + M2 + M2.5` + Phase 11 交付（本阶段**严格零源码修改、零反向篡改历史文档**）
* **独立审查编组（2 名全新隔离上下文只读 Goldfish 子代理）**：
  * **审计员 A（`egm-codebase-details` / 代码 vs 架构与 ADR 漂移审计员）**：逐项核验实际代码（`src/`、`tests/`、`installer/`）与 4 份架构文档及 `ADR-001`~`ADR-007`；
  * **审计员 B（`egm-structural` / 文档、SITEMAP、README 与追溯闭环漂移审计员）**：逐项核验 `docs/SITEMAP.md`、根目录与 9 份子目录 `README.md`、`AGENTS.md`、QA/审查文档、全库 ID 追溯链及全部 10 幅 Mermaid 图语法。

---

## 1. 实盘代码锚点与五分法总览

经双审计员逐行核验，当前工作区真实工程基线为：
* **自动化测试**：**46 项**（后端 `CoreAndStorageTests.cs` **32** 项 `[Fact]` / 1,305 行 + 前端 `editorCore.test.ts` **14** 项 `it()` / 222 行）；
* **依赖与许可**：直接 NuGet **9 个**（**4 MIT + 3 Apache-2.0 + 2 Microsoft SDK License**，`Core` 与 `Sync` 均 0 外部 NuGet）；前端直接依赖 **30 生产 + 2 开发**（全依赖树 298 包均已核验，0 Copyleft）；
* **模块与协议**：`vault.db` 共 **11 张关系表**（含纯增量 `sync_baselines`，冻结 `notes.title_pinyin`）+ 1 FTS5 + 6 索引；`MKNote.EditorWeb/src/` 共 **13 个 TS 模块** + 4 个测试基座文件；WebView2 IPC 实为 **18 下行（含 `editor.focus`）+ 15 上行**；`VimShortcutCatalog.cs` 共 **74 项**（已剔除 `vim_set_rnu`）；
* **Mermaid 语法巡检**：全仓 `docs/` 共 10 幅图，**10/10 语法合规**（零不支持图种、零 `-. "..." .->`、零字面 `\n`）。

| EGM Phase 12 漂移分类 | 计数 | 核心判定 |
| :--- | :---: | :--- |
| **`Approved Change`** | **14 项** | `M0`–`M2.5` + Phase 11 全部获批演进与架构红线 100% 对齐；`TASK-OPT-01..04` 严格隔离。 |
| **`Unapproved Drift`** | **0 项代码 / 1 项文档 ID 冲突** | **零代码级未授权漂移**；发现 1 项跨文档 ID 语义冲突（`MAN-01`~`MAN-06` 在 `test-plan.md` 与 `deployment-guide.md` 含义不一致）。 |
| **`Documentation Drift`** | **31 项** | Phase 0（`SITEMAP`/9 份子目录 `README`）、Phase 3/5（4 份架构文档/`ADR-001..007`）与 Phase 9（`test-plan`/`test-report`/`known-issues`）滞后于 `M2.5` 实装（测试数 `27/12`→`32/14`、表数 `10`→`11`、TS 模块 `11`→`13`、IPC `17`→`18`、2 处许可算数 `5+3+2`→`4+3+2`）。 |
| **`Implementation Gap`** | **8 项（含 2 项新发微缺口）** | 新发现 2 项精准局部缺口（`DRF-G1` Markdown Vim `ZZ`/`:qa` 漏 `flushPendingEmit()`；`DRF-G2` 便携模式启动 `MainWindow_Loaded` 仍读 `AutoStartService.IsEnabled()`）及 6 项轻量/已登记缺口（`DRF-G3`~`DRF-G8`）。 |
| **`Unverified`** | **6 项** | `UNV-03`（真机 IME/双安装 Medium IL）、`UNV-04`（长文档行号帧耗时）、`UNV-05`（`iscc` 实机出包升级）、`MKNote.App` 运行时 UI、浏览器 `DOMParser` AST 路径与真机 WebDAV/物理 U 盘断电测试。 |

---

## 2. `Approved Change`（14 项 — 获批且合乎红线的实装演进）

| ID | 领域 | 源码实证锚点 | 对齐基线 |
| :---: | :--- | :--- | :--- |
| `DRF-A01` | 分层 DAG 与编译红线 | `Directory.Build.props:3-6`、`MKNote.Core.csproj:1-6`、`MKNote.Sync.csproj:1-10` | 单向无环 DAG，`TreatWarningsAsErrors=true`，`Core`/`Sync` 零外部 NuGet，直接 NuGet 共 9 个 |
| `DRF-A02` | 主密钥信封与 `.bak` 掉电自愈 | `VaultKeyManager.cs:38-49,69-85,96-114,278-346`、`NoteCryptoService.cs:24-151` | `MKVK`/`MKVP`/`MKP2`（最小 84B + 310k PBKDF2-SHA512 + `WriteThrough`/`Flush(true)` + `.bak` 自愈）与 `MKN2` 完整兼容 |
| `DRF-A03` | E2EE 抗降级与 KDF 下限 | `EncryptedSyncService.cs:55-59,1004-1007,1033-1036,1123-1128` | `expectE2ee == true` 硬拒 `MKSP`，`kdf.json >= 210_000`，保留 `MKSE` 兼容读取 |
| `DRF-A04` | WebDAV 重定向、TOFU 与条件写 | `SyncTransports.cs:138-140,177-214,251-305,341-347,537-638`、`EncryptedSyncService.cs:940-962` | 禁自动重定向、`IsSafeRedirect` 免重试、私网 TOFU `FixedTimeEquals`、强 ETag `If-Match` / 404 `If-None-Match: *`、跳过弱 ETag `W/"..."`、条件写全成功后再落盘 `sync_baselines` |
| `DRF-A05` | WebView2 沙箱与锁屏纵深 | `index.html:6`、`MainWindow.xaml.cs:96-100,687-774,944-960,2623,2820-2852` | 离线 CSP、精确双域 `https` 白名单、`args.GetDeferral()`、锁屏 `403` 与 Fail-Closed、`ShellRoot_KeyDown` 锁屏拦截、`IsUserInitiated`、25MB/MIME 粘贴校验 |
| `DRF-A06` | HTML 净化白名单与安全回填 | `htmlSanitizer.ts:18-26,62-135,140-229`、`markdownEditor.ts:1409-1476` | 32 项 `SAFE_CSS_PROPERTIES` 白名单、抗 CSS 注释/转义/`position:fixed`/斜杠事件/`srcset`、单次随机 nonce 回调替换 KaTeX/Mermaid |
| `DRF-A07` | 纯增量 Schema 与 `title_pinyin` 冻结 | `SchemaSql.cs:30,121-125`、`SqliteVaultRepository.cs:1283-1287,1753-1755` | 纯增量新增 `sync_baselines`，永久保留 `notes.title_pinyin`，媒体 GC 双检 `attachments` + `global_assets` |
| `DRF-A08` | 有界 LRU 与元数据优先分批搜索 | `BoundedSearchCache.cs:8-125`、`SqliteVaultRepository.cs:397-480,1487-1599`、`MainWindow.xaml.cs:1818-1833` | 512 条/16M 字符 LRU、搜索框 200ms 防抖 + 取消令牌、首阶段元数据查 + 64 篇分批读 BLOB |
| `DRF-A09` | `.mkr` 崩溃恢复与明文库防误删 | `SqliteVaultRepository.cs:242-252,1765-1860` | `EnsureMainDbIsNotPlaintext` 替代删目录、GUID `.mkr.tmp` + `ZeroMemory`、毫秒精度比对防回滚 |
| `DRF-A10` | 进程内 `PeriodicTimer` 自动备份 | `SqliteVaultRepository.cs:2272-2401`、`MainWindow.xaml.cs:342-406,2140-2172` | 隐藏暂存目录（零 `%TEMP%`）、先写 `.tmp` 验 ZIP 再严格正则轮转、后台扫盘与设置 UI |
| `DRF-A11` | 固定视觉行号与 `DeferredNoteEmitter` | `VimShortcutCatalog.cs:27-146`、`vimHelpers.ts:34-67,162-211`、`MainWindow.xaml.cs:816-869` | 全链路零相对行号、`DeferredNoteEmitter` 静态捕获 `noteId` 杜绝跨笔记覆写 |
| `DRF-A12` | Win32 双隔离子类化与托盘状态机 | `SystemTrayService.cs:36,154-187`、`GlobalHotKeyService.cs:13-158`、`MainWindow.xaml.cs:140-176,300-335` | `4201`/`4202` 独立子类化 ID + `WM_NCDESTROY` + `try/catch`、`MinimizeToTray` 与 `LockOnMinimize` 协同 |
| `DRF-A13` | `App.SyncLock` 与流式媒体同步 | `App.xaml.cs:25-28`、`MainWindow.xaml.cs:1965-2014`、`SyncWindow.xaml.cs:285-359`、`EncryptedSyncService.cs:311-344` | 进程级共享同步互斥、流式按需差集附件同步、单篇加密可选清旧快照 |
| `DRF-A14` | 便携日志收口与安装包 UIPI 防护 | `App.xaml.cs:239-255`、`installer/MKNoteNext.iss:20-21,30,63`、`THIRD-PARTY-NOTICES.txt:1-84` | 便携日志收口 `<AppDir>\Data\Logs`、`runasoriginaluser` 防 UIPI、零新增 `package-lock.json` 依赖、`TASK-OPT-01..04` 严格隔离 |

---

## 3. `Unapproved Drift`（0 项代码偏离 / 1 项跨文档 ID 冲突）

* **代码层未授权漂移：`0` 项**（全部 7 条红线零违背）。
* **治理文档 ID 冲突（`DRF-U01`）**：
  * **位置**：[docs/qa/test-plan.md:45-50](file:///c:/XMWJJ/mknote6.14.4.17/docs/qa/test-plan.md#L45-L50) vs [docs/release/deployment-guide.md:93-98](file:///c:/XMWJJ/mknote6.14.4.17/docs/release/deployment-guide.md#L93-L98)
  * **实证**：`test-plan.md` 将 `MAN-01..06` 定义为 IME 焦点 / 双安装 UIPI / 全局热键与锁屏 / 最小化托盘与自动备份 / 固定行号与 PDF / 单篇加密快照与便携日志；而 `deployment-guide.md` 在未更新 `test-plan.md` 的前提下重写了 `MAN-02..06` 的编号含义（引入了跨笔记防覆写与便携 `MKP2`）。
  * **处置建议**：恢复 `MAN-01..06` 与 `test-plan.md` 严格一致，并将新增的两项桌面冒烟拆分为 `MAN-07`（跨笔记快速切换防覆写）与 `MAN-08`（便携 `MKP2` 与注册表零污染）在两文同步对齐。

---

## 4. `Documentation Drift`（31 项 — 受控文档滞后清单）

### 4.1 权威架构文档与 ADR 漂移（`DRF-D01` ~ `DRF-D14`）

| ID | 优先级 | 滞后文档与精确行号 | 实际源码锚点 | 漂移事实摘要 |
| :---: | :---: | :--- | :--- | :--- |
| `DRF-D01` | **High** | [security-architecture.md:16,48-49,74,80](file:///c:/XMWJJ/mknote6.14.4.17/docs/architecture/security-architecture.md#L48-L49) | `EncryptedSyncService.cs:1004-1126`、`SyncTransports.cs:188-347` | 仍称 `MKSP` 未拦截、`kdf.json` 下限 100k、WebDAV 重定向未阻断、TOFU 待评估（实已全落地）。 |
| `DRF-D02` | **High** | [security-architecture.md:15,60,64-66,80](file:///c:/XMWJJ/mknote6.14.4.17/docs/architecture/security-architecture.md#L60-L66) | `MainWindow.xaml.cs:687-774,944-960`、`index.html:6`、`htmlSanitizer.ts:1-229` | 仍把 CSP/HTML 净化/`IsUserInitiated`/`nosniff` 标为待加固，且写通配 `*.mknote.local`（实为精确双域 `https` + `Deferral` + 锁屏 `403`）。 |
| `DRF-D03` | **High** | [data-and-storage-architecture.md:12,17-95](file:///c:/XMWJJ/mknote6.14.4.17/docs/architecture/data-and-storage-architecture.md#L12) | `SchemaSql.cs:13-125` | 仍写 `vault.db` 含 **10 张关系表**且 ER 图漏 `sync_baselines`（实为 **11 张关系表**）。 |
| `DRF-D04` | **High** | [data-and-storage-architecture.md:96](file:///c:/XMWJJ/mknote6.14.4.17/docs/architecture/data-and-storage-architecture.md#L96) | `BoundedSearchCache.cs:8-125`、`SqliteVaultRepository.cs:397-480,1487-1599` | 仍称搜索一次性加载全库 `content_blob` 进无界缓存（实已改为有界 LRU + 64 篇分批读）。 |
| `DRF-D05` | **High** | [data-and-storage-architecture.md:129,132-133,158-164](file:///c:/XMWJJ/mknote6.14.4.17/docs/architecture/data-and-storage-architecture.md#L129-L133) | `SqliteVaultRepository.cs:242-252,1784-1838,1939-2401` | 仍称 `.mkr` 缺防回滚、`MigrateOutAnyPlaintextDevFiles` 会删目录、备份暂存 `%TEMP%`、`ExportAllMediaBlobsAsync` 易 OOM（实已全部替换修复）。 |
| `DRF-D06` | **High** | [editor-and-bridge-architecture.md:5,39,43,64,73,82,111-114](file:///c:/XMWJJ/mknote6.14.4.17/docs/architecture/editor-and-bridge-architecture.md#L39-L64) | `main.ts:129-131,282-428`、`MainWindow.xaml.cs:223,785-968` | 仍写 **11 TS 模块 / 17 下行 IPC** 且将 `editor.focus` 标“计划新增 `M0`”（实为 **13 TS 模块 / 18 下行 + 15 上行**，`editor.focus`/`editor.clear` 清 DOM/`doc.contentChanged` 离焦落盘均已落地）。 |
| `DRF-D07` | **Medium** | [system-architecture.md:3,5,26-81,106,124-134](file:///c:/XMWJJ/mknote6.14.4.17/docs/architecture/system-architecture.md#L106) | `App.xaml.cs:25,239-255`、`GlobalHotKeyService.cs:11` | 仍标 Phase 3、`ADR-001..007` 标 `Proposed`、缺 `GlobalHotKeyService`/`App.SyncLock`、便携日志仍写 `%LOCALAPPDATA%`。 |
| `DRF-D08` | **Medium** | [security-architecture.md:17,81-83](file:///c:/XMWJJ/mknote6.14.4.17/docs/architecture/security-architecture.md#L81-L83) | `MainWindow.xaml.cs:2820-2852`、`MKNoteNext.iss:63`、`THIRD-PARTY-NOTICES.txt` | 仍称锁屏清 DOM、`MKP2` 独立单测、`runasoriginaluser`、`UNV-01` 许可核验均待补齐（实已完成）。 |
| `DRF-D09` | **Medium** | [ADR-001](file:///c:/XMWJJ/mknote6.14.4.17/docs/adr/ADR-001-editorweb-zero-dep-testing.md#L3)、[ADR-004](file:///c:/XMWJJ/mknote6.14.4.17/docs/adr/ADR-004-in-process-auto-backup-rotation.md#L13-L22)、[ADR-007](file:///c:/XMWJJ/mknote6.14.4.17/docs/adr/ADR-007-security-hardening-xss-e2ee-webdav.md#L3-L44) | `IVaultRepository.cs:120-122`、`CoreAndStorageTests.cs`、`editorCore.test.ts` | `ADR-001` 测试数滞后（`12`→`14`）；`ADR-004` 方法签名漏 `maxBackupCount` 与 `GetLatestAutoBackupUtc`；`ADR-007` 测试数滞后（`27+12`→`32+14`）且 L44 需明确纯增量 `sync_baselines`。 |
| `DRF-D10` | **Low** | `docs/adr/ADR-001..007` 各文件二级标题与 4 份架构文档约 12 处旧行号锚点 | 各目标源码 | 7 份 ADR 状态已为 `Accepted` 但正文仍留 `## 决策（Proposed）`；部分源码行号因 `M0`–`M2.5` 增补偏移。 |

### 4.2 `SITEMAP`、根/子目录 `README`、`AGENTS.md` 与 QA/审查文档漂移（`DRF-D11` ~ `DRF-D31`）

| ID | 优先级 | 滞后文档与精确行号 | 漂移事实摘要 |
| :---: | :---: | :--- | :--- |
| `DRF-D11` | **High** | [docs/SITEMAP.md:1-142](file:///c:/XMWJJ/mknote6.14.4.17/docs/SITEMAP.md) | 整体停留在 Phase 0：漏记 `BoundedSearchCache.cs`、`GlobalHotKeyService.cs`、`htmlSanitizer.ts`、`vimHelpers.ts`、前端 4 个测试基座文件、`AGENTS.md`、`PROJECT-STATUS.md`、`THIRD-PARTY-NOTICES.txt` 及 23 份治理文档；测试数仍写 `17`，`GAP-01/02/03/05/06/07` 仍标未实施。 |
| `DRF-D12` | **High** | [README.md:18,49,53,109-120,155-200](file:///c:/XMWJJ/mknote6.14.4.17/README.md#L155-L200) | 后端测试数滞留 `27`（实 32）且漏提 14 项前端测试；仍写通配 `*.mknote.local`；漏记全局热键、最小化托盘、自动备份、TOFU/三向同步与便携零注册表；发布步骤漏复制 `THIRD-PARTY-NOTICES.txt`；目录树漏 `docs/{qa,release,...}`。 |
| `DRF-D13` | **High** | [src/MKNote.Migration/README.md:8,14](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Migration/README.md#L8-L14) & [technology-comparison.md:78](file:///c:/XMWJJ/mknote6.14.4.17/docs/research/technology-comparison.md#L78) | **`GAR-06` 漏修残余**：仍虚构支持 `.txt` 导入/导出，且 `Migration/README.md` 漏记真实第 4 条导入路径 `.db`（`ImportLegacyDbAsync`）。 |
| `DRF-D14` | **High** | [docs/qa/test-report.md:20](file:///c:/XMWJJ/mknote6.14.4.17/docs/qa/test-report.md#L20) & [code-quality-report.md:106](file:///c:/XMWJJ/mknote6.14.4.17/docs/audits/code-quality-report.md#L106) | **许可算数错误（`5+3+2=10 ≠ 9`）**：应统一修正为 **4 MIT + 3 Apache-2.0 + 2 Microsoft SDK License = 9**（与 `THIRD-PARTY-NOTICES.txt` 一致）。 |
| `DRF-D15` | **Medium** | 其余 8 份子目录 `README.md`（`Core:16,22`、`Security:22`、`Storage:10-15`、`Sync:13-14`、`App:13,21,24-28`、`EditorWeb:3,10-35`、`Tests:9,22-23`、`installer:14,19`） | 均停滞在 Phase 0 盘点状态：漏新增文件与 M0–M2.5 能力；`Core` 写 Vim 69 条（实 74）；`EditorWeb` 写 TS 5.8/Vite 6.2 且“0 测试”（实 5.9.3/6.4.6 + 14 测试）；`Tests` 写 17 项（实 32 项）；`installer` 仍称缺 `runasoriginaluser` 且漏 `-p:PublishSingleFile=false`。 |
| `DRF-D16` | **Medium** | [AGENTS.md:14-23,81,93,140,148-153,173](file:///c:/XMWJJ/mknote6.14.4.17/AGENTS.md#L14-L23) | 权威索引漏 Phase 9–11 文档与 `THIRD-PARTY-NOTICES.txt`；`MainWindow.xaml.cs` 实为 3,997 行；发布命令漏复制 `THIRD-PARTY-NOTICES.txt`；`UNV-01` 与离线 `--no-restore` 说明已更新。 |
| `DRF-D17` | **Medium** | [review-resolution.md:4,18,22,30-33,43-45](file:///c:/XMWJJ/mknote6.14.4.17/docs/audits/review-resolution.md#L4-L45)、[test-plan.md](file:///c:/XMWJJ/mknote6.14.4.17/docs/qa/test-plan.md)、[test-report.md](file:///c:/XMWJJ/mknote6.14.4.17/docs/qa/test-report.md)、[known-issues.md:13,17](file:///c:/XMWJJ/mknote6.14.4.17/docs/qa/known-issues.md#L13-L17) | 测试计数停留在 M2 基线 `27+12=39`（实为 `32+14=46`）；`review-resolution.md:4` 仍写 `0 行源码修改`；`known-issues.md` 未给 `release-notes.md` 已披露的 `CQR-14`/`CQR-28`（无障碍）建立 `KI-*` 编号。 |
| `DRF-D18` | **Low** | [PROJECT-STATUS.md:5,17,35](file:///c:/XMWJJ/mknote6.14.4.17/PROJECT-STATUS.md#L5-L35)、[code-quality-report.md:199](file:///c:/XMWJJ/mknote6.14.4.17/docs/audits/code-quality-report.md#L199)、[technology-research.md:55](file:///c:/XMWJJ/mknote6.14.4.17/docs/research/technology-research.md#L55)、[technical-risks.md:46,70](file:///c:/XMWJJ/mknote6.14.4.17/docs/research/technical-risks.md#L46-L70)、[open-questions.md:87,99](file:///c:/XMWJJ/mknote6.14.4.17/docs/requirements/open-questions.md#L87-L99)、[requirements-analysis.md:88](file:///c:/XMWJJ/mknote6.14.4.17/docs/requirements/requirements-analysis.md#L88)、[feature-list.md:70](file:///c:/XMWJJ/mknote6.14.4.17/docs/requirements/feature-list.md#L70)、[milestones.md:32-51](file:///c:/XMWJJ/mknote6.14.4.17/docs/development/milestones.md#L32-L51) | `PROJECT-STATUS.md:5` 漏列 `M2.5`、`L17/35` 残余 `Proposed` 字样；`code-quality-report.md:199` 仍把已落盘的 `CQR-33` 列于延期列表；`technology-research.md:55` 直接依赖写 31（实 30）；`technical-risks.md:70` 残余错路径 `src/markdownEditor.ts`（`GAR-07` 残余）；`open-questions.md:87,99` 残余 FTS5 误述与旧行号 `:81`；Vim 目录标 75（实 74）；`milestones.md` 签收复选框仍为 `[ ]`；历史快照 `MKNote_Next_Development_Spec.md:61` 含旧边 `MSYNC --> MSTOR`。 |

---

## 5. `Implementation Gap`（8 项 — 源码/脚本相对规格的真实缺口）

| ID | 优先级 | 依据文档 / ADR | 源码 / 脚本位置 | 缺口实证与归宿 |
| :---: | :---: | :--- | :--- | :--- |
| **`DRF-G1`** | **High (新发)** | `CQR-01` / `vimHelpers.ts:158-160` | [markdownEditor.ts:670-673,785-788](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/markdown/markdownEditor.ts#L670-L673) | **Markdown Vim `ZZ`（`mkSaveAndCloseTab`）与 `:qa` 漏调用 `this.flushPendingEmit()`**：与 `:w`/`:wq`/`:x`/`:wqa` 及富文本 `ZZ` 不一致，240ms 内按 `ZZ` 关闭标签可能漏保存末字。**纳入 Phase 13 P0/P1 首个 Bug Fix**。 |
| **`DRF-G2`** | **High (新发)** | `CQR-13` / `system-architecture.md:20` | [MainWindow.xaml.cs:431](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L431) | **便携模式启动 `MainWindow_Loaded` 仍读取宿主机 `AutoStartService.IsEnabled()`**：虽偏好设置保存已屏蔽写入，但启动时仍将宿主机自启状态读入便携 `_settings.AutoStartWithWindows` 并可能随后续设置保存落入便携库。**纳入 Phase 13 P1 Bug Fix**。 |
| **`DRF-G3`** | **Medium** | `CQR-33` / `deployment-guide.md:44` | [installer/MKNoteNext.iss:52-53](file:///c:/XMWJJ/mknote6.14.4.17/installer/MKNoteNext.iss#L52-L53) | 安装脚本仅打包 `..\dist\publish-x64\*`，未直接添加 `Source: "..\THIRD-PARTY-NOTICES.txt"; DestDir: "{app}"`，依赖人工 `Copy-Item` 易漏打许可声明。**纳入 Phase 13 发布脚本加固**。 |
| **`DRF-G4`** | **Medium** | `ADR-001:22` | `mdVisualLineNumbers.ts:66-93`、`richLineNumbers.ts:79-108` | 视觉行矩形聚类纯函数尚未抽离共享模块（`utils/visualRowMeasure.ts`）并补齐 `node:test` 单测。**纳入 Phase 13 架构清理**。 |
| **`DRF-G5`** | **Medium** | `ADR-007:24` | [htmlSanitizer.ts:6-10,189-193](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/utils/htmlSanitizer.ts#L6-L10) | 行内 CSS 与 URL 已白名单化，但 HTML 元素层仍为 20 项 `BLOCKED_TAGS` 黑名单（未收紧为严格 Markdown/富文本标签白名单）。**纳入 Phase 13 安全增强**。 |
| **`DRF-G6`** | **Low** | `CQR-07` | [SqliteVaultRepository.cs:717-750,1189-1213](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Storage/SqliteVaultRepository.cs#L717-L750) | 3 处辅助单笔记写路径（`MoveNoteToCategoryAsync`、`UpdateNoteTagsAsync`、`RestoreNotesBatchAsync` 首段）尚未纳入 `_noteLocks`。**纳入 Phase 13 并发收口**。 |
| **`DRF-G7`** | **Low** | `CQR-32` / `code-quality-report.md:193` | [editor-and-bridge-architecture.md:39,64](file:///c:/XMWJJ/mknote6.14.4.17/docs/architecture/editor-and-bridge-architecture.md#L39) | `CQR-32` 已标 `Resolved`，但其文档子项（IPC 计数 17→18）尚未落地；另 `ADR-002/004/005` 有 3 处轻微界面/词条遗留（设置页重复展示 UIPI 提示、`.mkbackup` 不含 `revisions.db` 提示、废弃键 `set_vim_rel`）。 |
| **`DRF-G8`** | **Deferred** | Phase 10 延期台账 | `code-quality-report.md:195-199` | Phase 10 已正式批准延期的非阻断项：`CQR-14`（次级窗三语）、`CQR-15`（4 大类拆分）、`CQR-21`（热键设置 UI 与裸 `Shift` 拦截）、`CQR-24`（`ImportLegacyDbAsync`/`MKNote.App` 单测）、`CQR-25/26/28/29/35`。 |

---

## 6. `Unverified`（6 项 — 需真机桌面/外设实测项）

1. **`UNV-03` / `KI-01`**：交互式桌面中文 IME/TSF 焦点恢复、双安装模式 Medium IL、全局热键与锁屏清 DOM 手工验收（`Not Run`）。
2. **`UNV-04` / `KI-05`**：万字/十万字长文档下真实 WebView2 固定视觉行号帧耗时基准（`Not Run`）。
3. **`UNV-05`**：`dotnet publish` + `iscc installer/MKNoteNext.iss` 实机出包与旧版覆盖升级无损保留验证（`Not Run`）。
4. **`MKNote.App` 18 文件桌面 UI 运行时**：当前经 Release x64 零警告编译验证，0 自动化测试覆盖。
5. **浏览器 `DOMParser` AST 净化分支**：`htmlSanitizer.ts:181-228` 在 Node 24 下跳过，仅静态审查。
6. **真机 WebDAV TLS/TOFU/412 与物理 U 盘断电**：当前通过 Mock `HttpMessageHandler` 与文件逻辑删除覆盖，未连真实 NAS/WebDAV 与物理 U 盘热拔插测试。

---

## 7. Phase 12 门禁核验与进入 Phase 13 建议

* **零代码破坏与合规核验**：Phase 12 全程 **0 行业务源码修改**、**0 次 `git commit`/`git push`**、全文档第三方竞品品牌词 **0 命中**、10/10 Mermaid 图语法合法。
* **Phase 13 输入清单已完全明晰**：
  * **高优先 Bug Fixes**：`DRF-G1`（Markdown Vim `ZZ`/`:qa` `flushPendingEmit`）、`DRF-G2`（便携模式 `MainWindow_Loaded` 跳过 `AutoStartService.IsEnabled`）、`DRF-G3`（`.iss` 直接打包 `THIRD-PARTY-NOTICES.txt`）、`DRF-U01`（统一 `MAN-01..08`）及 31 项 `Documentation Drift` 一次性同步收口；
  * **功能增强（Enhancements）**：`CQR-14`（全次级窗三语）、`CQR-21`（全局热键设置 UI）、`CQR-28`（无障碍）、`CQR-29`（日志脱敏轮转 + WebView2 运行时缺失引导）、`DRF-G4/G5/G6`；
  * **架构演进 RFC**：`CQR-15`（`MainWindow.xaml.cs` 等 4 大类渐进拆分）、`TASK-OPT-01..04`（同步历史面板、Mermaid 动态懒加载、拼音检索评估、Vitest 评估）与 `notes_fts` 预筛/停写决策。
