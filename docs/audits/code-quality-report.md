# MKNote Next — EGM Phase 10 独立 15 维代码质量审计报告

* **治理阶段**：EGM Mode B — **Phase 10（独立代码质量审计）**
* **审计日期**：2026-12-14
* **基线范围**：`main @ db58fed` + 工作区 `M0 + M1 + M2` 全量落地代码（39/39 自动化测试通过，本阶段**严格零源码修改**）
* **独立审查编组（3 名全新隔离上下文只读 Goldfish 子代理）**：
  * **审计员 A（`egm-design` / 安全与并发代码审计员）**：维度 1–5（安全与密码学、并发与线程安全、错误处理与系统韧性、架构与模块化、资源管理与内存卫生）
  * **审计员 B（`egm-codebase-details` / 正确性与覆盖审计员）**：维度 6–10（正确性与边界条件、IPC 与二进制协议兼容性、精确文件/符号级测试覆盖、依赖与开源许可卫生、构建与类型安全）
  * **审计员 C（`egm-zoom-out` / 可维护性与体验审计员）**：维度 11–15（可维护性与技术债、性能与可扩展性、国际化与 UX/无障碍、代码文档与注释质量、打包便携与运维就绪度）

---

## 1. 执行摘要与 15 维总评看板

经过 3 名独立只读子代理对 7 个 C# 工程、`MKNote.EditorWeb` 前端 13 个 TS 模块、测试套件及 Inno Setup 打包脚本的全量代码实证审计，去重后共汇总 **36 项独立发现（`CQR-01` ~ `CQR-36`）**：

* **Critical（P0 阻断级）**：**1 项**（`CQR-01`：编辑器 240ms 防抖定时器切笔记未取消且动态读取 `this.noteId`，快速切笔记可致跨笔记静默覆写）
* **High（P1 高危级）**：**14 项**（`CQR-02` ~ `CQR-15`，集中于锁屏边界、三向同步与 WebDAV `If-Match` 弱 ETag/基线时序、并发锁、崩溃恢复 `.mkr`、搜索内存峰值、HTML 净化白名单、便携模式注册表隔离、i18n 与超大类解耦）
* **Medium（P2 中危级）**：**14 项**（`CQR-16` ~ `CQR-29`）
* **Low（P3 低危/优化级）**：**7 项**（`CQR-30` ~ `CQR-36`）

> [!WARNING]
> **Phase 11 发布门禁前瞻提示**：鉴于 Phase 10 独立审查新发现 **1 项 Critical（数据覆写风险）** 及多项涉及锁屏绕过、三向同步与便携注册表隔离的 **High** 缺陷，若直接以当前源码进入 Phase 11，发布检查清单必须按诚实门禁输出 **`NO-GO`**。建议在进入正式打包发布前，经用户显式批准执行一次定向 **`Hotfix / M2.5`** 收敛 `P0/P1` 项，再进入 Phase 11 发布签收（或先按 EGM 流程推进至 Phase 11–13 建档并在下一轮统一修复）。

| 维度 | 审查领域 | 负责审计员 | 评级 | 关联发现 ID |
| :---: | :--- | :---: | :---: | :--- |
| **1** | 安全与密码学（Security & Cryptography） | 审计员 A | `Needs Attention` | `CQR-02`, `CQR-03`, `CQR-11`, `CQR-16`, `CQR-17`, `CQR-30` |
| **2** | 并发与线程安全（Concurrency & Thread Safety） | 审计员 A | `Needs Attention` | `CQR-06`, `CQR-07`, `CQR-08`, `CQR-16`, `CQR-22` |
| **3** | 错误处理与系统韧性（Error Handling & Resilience） | 审计员 A | `Needs Attention` | **`CQR-01`**, `CQR-05`, `CQR-09`, `CQR-10`, `CQR-18`, `CQR-19` |
| **4** | 架构与模块化（Architecture & Modularity） | 审计员 A | `Pass with Remarks` | `CQR-15`, `CQR-35` |
| **5** | 资源管理与内存卫生（Resource & Memory Hygiene） | 审计员 A | `Pass with Remarks` | `CQR-12`, `CQR-16`, `CQR-17`, `CQR-20`, `CQR-36` |
| **6** | 正确性与边界条件（Correctness & Edge Cases） | 审计员 B | `Needs Attention` | `CQR-02`, `CQR-04`, `CQR-05`, `CQR-11`, `CQR-21`, `CQR-22`, `CQR-23`, `CQR-31` |
| **7** | IPC 与二进制协议兼容性（IPC & Binary Protocol） | 审计员 B | `Pass with Remarks` | `CQR-01`, `CQR-02`, `CQR-32` |
| **8** | 自动化测试覆盖（Exact File/Symbol Coverage） | 审计员 B | `Pass with Remarks` | `CQR-24` |
| **9** | 依赖与开源许可卫生（Dependency & License Hygiene） | 审计员 B | `Pass with Remarks` | `CQR-25`, `CQR-33` |
| **10** | 构建、静态分析与类型安全（Build & Type Safety） | 审计员 B | `Pass with Remarks` | `CQR-26`, `CQR-34` |
| **11** | 可维护性、可读性与技术债（Maintainability & Debt） | 审计员 C | `Needs Attention` | `CQR-15`, `CQR-18`, `CQR-27`, `CQR-35` |
| **12** | 性能与可扩展性（Performance & Scalability） | 审计员 C | `Needs Attention` | `CQR-12`, `CQR-16`, `CQR-27` |
| **13** | 国际化与 UX / 无障碍（i18n, UX & Accessibility） | 审计员 C | `Needs Attention` | `CQR-14`, `CQR-28`, `CQR-36` |
| **14** | 代码文档与注释质量（Docs & Comments） | 审计员 C | `Pass with Remarks` | `CQR-29` |
| **15** | 打包、便携性与运维就绪度（Packaging & Ops） | 审计员 C | `Pass with Remarks` | `CQR-13`, `CQR-29`, `CQR-36` |

---

## 2. 已核验工程优势（Verified Strengths across M0–M2）

1. **核心加密与抗降级契约扎实**：`MKP2` 最小 84B + PBKDF2-SHA512 310,000 次 + `WriteKeyFileAtomic`（`.bak` + `WriteThrough` + `Flush(true)` + 回读逐字节比对）；`MKS2` 强制 `kdf.json >= 210,000`；`expectE2ee == true` 硬拒绝 `MKSP`；WebDAV 禁自动重定向且拦截 `https → http` 降级与跨主机/非默认跨端口 `Authorization` 泄露；私网 TOFU 采用 `FixedTimeEquals` 校验 SHA-256 指纹。
2. **架构分层与零外链红线零违背**：6 个生产工程 + 1 个测试工程严格保持单向无环 DAG；`MKNote.Core` 与 `MKNote.Sync` 均保持零外部 NuGet 依赖；`Directory.Build.props` 全局 `TreatWarningsAsErrors=true` + `Nullable=enable` 无一处关闭；`EditorWeb` 全部 13 个 TS 模块与 `theme.css` 零外部 CDN 外链且部署严格离线 CSP；`SchemaSql.cs` 严守纯增量向后兼容与冻结 `notes.title_pinyin`。
3. **M0–M2 新增高内聚模块与测试基座质量优良**：`BoundedSearchCache.cs`（125 行）、`GlobalHotKeyService.cs`（159 行，独立 `uIdSubclass=4202` + `WM_NCDESTROY` + `try/catch` + 失败回滚）、`htmlSanitizer.ts`（148 行）、`vimHelpers.ts`（139 行）以及 `scripts/run-tests.mjs`（零新增依赖、`os.tmpdir()` 隔离清理）边界清晰；流式媒体差集同步消除大附件同步 OOM；`installer/MKNoteNext.iss` 保持 `PrivilegesRequired=lowest` + `runasoriginaluser` 与精确 `AppMutex`。

---

## 3. 全量去重问题台账（`CQR-01` ~ `CQR-36`）

### 3.1 Critical（P0 — 1 项）

| ID | 维度 | 精确源码位置 | 缺陷实证 | 修复建议 |
| :---: | :---: | :--- | :--- | :--- |
| **`CQR-01`** | 3, 5, 7 | [markdownEditor.ts:1002-1107, 1623-1632](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/markdown/markdownEditor.ts#L1623-L1632)<br>[richEditor.ts:299-315, 752-761](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/rich/richEditor.ts#L752-L761)<br>[MainWindow.xaml.cs:802-812, 836-843, 2293-2300](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L802-L812) | **跨笔记静默覆写与强制保存丢尾字**：双内核 `scheduleEmit`（240ms 防抖）在回调中**动态读取 `this.noteId`**，且 `load()` 切笔记时未取消挂起定时器。用户在编辑笔记 A 后 240ms 内切至笔记 B，定时器触发上报 `{ noteId: noteB, content: contentA }`，宿主校验通过后直接用 A 覆写数据库中的 B 并丢失 A 末次修改；同理 `doc.forceSaveRequested`（`Ctrl+S`/`:w`）与 `saveAndCloseTab`（`:wq`/`ZZ`）未先同步 flush 防抖缓冲，可能导致落盘/建快照漏掉最后 240ms 输入。 | 1. `scheduleEmit` 闭包捕获发起编辑时的 `const emitNoteId = this.noteId`；<br>2. 新增 `flushPendingEmit()` 与 `clear()`，在 `load()` 切笔记、`editor.clear`、`:w`/`:wq`/`Ctrl+S` 前立即 flush 原 `emitNoteId` 并清除定时器；<br>3. 宿主收到非当前焦点 `noteId` 的延迟保存时按 `noteId` 安全落盘或拒绝交叉覆写。 |

### 3.2 High（P1 — 14 项）

| ID | 维度 | 精确源码位置 | 缺陷实证 | 修复建议 |
| :---: | :---: | :--- | :--- | :--- |
| **`CQR-02`** | 1, 6, 7 | [MainWindow.xaml.cs:2720-2737](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L2720-L2737)<br>[main.ts:255-284](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/main.ts#L255-L284) | **锁屏异步 Fail-Open 窗口与 `editor.clear` 仅隐藏不清空 DOM**：`ShowAppLockOverlay()` 为 `async void`，在 `await WindowsHelloHelper.IsAvailableAsync()` 之后才置 `AppLockOverlay.Visibility = Visibility.Visible`（等待期 `IsAppLocked == false`，异常时永远不显遮罩）；同时前端 `case 'editor.clear'` 仅调用 `showSurface('empty')` 隐藏容器，未清空 TipTap/CM6 状态、`#md-reading-inner`、`#md-properties-body`、`#print-doc-*` 与 Vim 寄存器缓存。 | `ShowAppLockOverlay()` 首行同步置 `AppLockOverlay.Visibility = Visibility.Visible`（Hello 检测置于其后并 `try/catch`）；为双内核实现 `clear()`（置空文档且 `suppressEmit=true`、清空阅读/属性/打印 DOM 与寄存器）并在 `editor.clear` 调用。 |
| **`CQR-03`** | 1 | [MainWindow.xaml.cs:2523-2585](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L2523-L2585) | **`ShellRoot_KeyDown` 缺 `IsAppLocked` 守卫**：锁屏遮罩显示期间，按键 `Ctrl+Shift+A` 可触发截屏并写入当前笔记附件，`Ctrl+J`/`Ctrl+P`/`Ctrl+Tab` 可切换笔记触发重新解密加载至 WebView2，`Ctrl+W`/`Ctrl+K` 可关标签或聚焦搜索框。 | 在 `ShellRoot_KeyDown` 首行增加 `if (IsAppLocked) return;`；并在 `OnWebResourceRequested` 访问 `vault.mknote.local` 时增加 `if (IsAppLocked)` 返回 `403`。 |
| **`CQR-04`** | 6 | [EncryptedSyncService.cs:550-598, 718-723, 797-809](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Sync/EncryptedSyncService.cs#L718-L723) | **三向同步快速路径绕过基线 + `RemoteMaster` 漏更新 + 冲突副本元数据错配**：第 718–723 行 `toPushDirect` 仍以墙钟 `entry.UpdatedAt <= lastSync` 判定直接覆写远端，绕过 `EvaluateThreeWaySync`（慢时钟设备新修改可被静默覆盖）；`ModeRemoteMaster` 拉取覆盖后未更新 `baselines[noteId]`；`ConflictTakeLocal` 将远端正文存为冲突副本时错用本地 `DocFormat`/`Tags`/`CategoryId`。 | `toPushDirect` 改为核验 `entry.ContentSha256 == baselines[noteId]`；`ModeRemoteMaster` 拉取成功后同步更新 `baselines` 并标记 `baselinesDirty = true`；冲突副本严格从被保留副本来源取元数据。 |
| **`CQR-05`** | 3, 6 | [EncryptedSyncService.cs:920-943, 1003](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Sync/EncryptedSyncService.cs#L920-L943)<br>[SyncTransports.cs:522-532, 555-584](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Sync/SyncTransports.cs#L522-L584) | **WebDAV 弱 ETag 致 `If-Match` 必败 + 基线先于 `412` 提交 + 首写缺 `If-None-Match: *`**：`ExtractNormalizedETag` 保留弱 ETag（`W/"..."`）并发给 `If-Match`，RFC 9110 强比较下合规服务器必返 `412`；`UpsertSyncBaselinesAsync` 在远端 `WriteFileConditionalAsync` 之前提交，遇 `412` 中止导致本地基线漂移；首次创建 `meta/*.mke` 与 `meta/kdf.json` 无 `If-None-Match: *` 并发保护。 | 弱 ETag（`W/` 前缀）不发送强 `If-Match` 并记录诊断；将 `UpsertSyncBaselinesAsync` 移至所有远端条件写成功之后；对观测到 `404` 的 `meta/*`（含 `kdf.json`）首写附带 `If-None-Match: *`。 |
| **`CQR-06`** | 2 | [EncryptedSyncService.cs:1009-1037](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Sync/EncryptedSyncService.cs#L1009-L1037) | **`RunBoundedAsync` 取消时提前 `Dispose` `SemaphoreSlim`**：用户取消同步使 `sem.WaitAsync(ct)` 抛异常离开 `using` 块后，已派发 `Task.Run` 工作项在 `finally { sem.Release(); }` 触发未观察 `ObjectDisposedException`。 | 改用 .NET 内置 `Parallel.ForEachAsync(..., new ParallelOptions { MaxDegreeOfParallelism = maxConcurrency, CancellationToken = ct }, ...)` 或在 `finally` 等待已启动任务收敛后再释放 `sem`。 |
| **`CQR-07`** | 2 | [SqliteVaultRepository.cs:864-899, 932-1138, 1716-1775](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Storage/SqliteVaultRepository.cs#L864-L899) | **`_noteLocks` 单笔记锁覆盖不完整**：仅 `SaveNoteContentCoreAsync` 加锁；`UpdateNoteMetadataAsync`、`SetNoteEncryptionAsync`、`RemoveNoteEncryptionAsync`、批量软/永删及 `UpsertSyncedNoteAsync` 前半段未持锁，并发时后落地的保存可能将已加密/已删笔记明文写回缓存与 FTS。 | 将同一笔记的内容、元数据、加解密、删除与同步写入统一纳入 `_noteLocks[noteId]` 临界区（批量操作按排序 `noteId` 顺序获取锁防死锁）。 |
| **`CQR-08`** | 2 | [MainWindow.xaml.cs:83, 366-376, 1898-1925](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L366-L376)<br>[SyncWindow.xaml.cs:233-320](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/SyncWindow.xaml.cs#L233-L320) | **手动同步、自动同步与自动备份缺乏进程级共享互斥**：`_syncRunning` 仅限 `MainWindow` 自动同步，`SyncWindow` 手动同步不持锁，三路可并发并无锁读写 `_settings.Sync`（含 TLS 回调线程）。 | 引入进程级 `SyncCoordinator`（`SemaphoreSlim(1,1)` + 原子状态标志）串行调度全部同步并暴露 `IsSyncRunning` 给自动备份；传入传输层的 `SyncSettings` 做浅拷贝隔离。 |
| **`CQR-09`** | 3 | [SqliteVaultRepository.cs:1566-1579, 1615](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Storage/SqliteVaultRepository.cs#L1566-L1579) | **`.mkr` 崩溃恢复非唯一 `.tmp` 竞态与毫秒/Tick 精度回滚**：`SaveCrashRecoveryEntryAsync` 写固定 `{noteId}.mkr.tmp` 且无锁，快速连续保存易抛文件共享 `IOException`；`rec.SavedAtUtc > note.UpdatedAt` 将 100ns 精度与 SQLite 毫秒截断值直接比较，同毫秒崩溃会用旧草稿回滚新正文。 | `.tmp` 文件名附加 `Guid.NewGuid().ToString("N")` 并在 `finally` 清理；第 1615 行改为 `rec.SavedAtUtc.ToUnixTimeMilliseconds() > note.UpdatedAt.ToUnixTimeMilliseconds()`。 |
| **`CQR-10`** | 3 | [App.xaml.cs:58-99](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/App.xaml.cs#L58-L99) | **`App.OnLaunched` 启动异常引发单实例死锁**：当 `EnsureMainDbIsNotPlaintext()` 或截断 `vault.key`（`<84B`）导致 `Vault.InitializeAsync()` 抛异常时，`async void OnLaunched` 未捕获，全局 `UnhandledException` 设 `e.Handled = true` 吞掉异常，进程无窗口常驻且不释放 `_instanceGuard` Mutex，用户无法再次启动。 | 在 `OnLaunched` 包裹 `try/catch`，弹窗向用户展示明确故障原因与恢复路径，关闭后释放 `_instanceGuard` 并干净退出。 |
| **`CQR-11`** | 1, 6 | [htmlSanitizer.ts:12, 55-88](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/utils/htmlSanitizer.ts#L55-L88)<br>[markdownEditor.ts:185, 1453-1462](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/markdown/markdownEditor.ts#L1453-L1462)<br>[richEditor.ts:500](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/rich/richEditor.ts#L500) | **HTML 净化与渲染链路多层绕过/破坏缺口**：① 正则层可被 `<img/onerror=...>` 与无引号 `style=` 绕过；② `sanitizeInlineStyle` 黑名单未剥离 CSS 注释/转义（`u/*x*/rl` / `u\72 l`）且放行 `position:fixed` UI 遮挡；③ 含 `&` URL 被二次转义为 `&amp;amp;`，且 `URL_ATTRIBUTES` 缺 `srcset`/`background`/`data`/`ping`；④ `InlineImageWidget` 与 `richEditor.insertMedia` 未过 `sanitizeUrl`；⑤ KaTeX/Mermaid 回填用 `html.replace(token, rendered)` 易被 `$&`/`$$` 损坏或字面量 `@@MATHBLOCK_0@@` 劫持。 | 将 `htmlSanitizer.ts` 升级为严格标签/属性/排版 CSS 白名单；补齐 `srcset`/`background`/`data`/`ping` 并消除 `&` 二次转义；统一 `InlineImageWidget` 与 `insertMedia` 走 `sanitizeUrl`+`escapeHtml`；占位符用单次随机 nonce + 函数回调 `.replace(token, () => rendered)`。 |
| **`CQR-12`** | 5, 12 | [SqliteVaultRepository.cs:398-455, 839, 1323-1399, 2263-2281](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Storage/SqliteVaultRepository.cs#L398-L455)<br>[MainWindow.xaml.cs:1764-1768](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L1764-L1768) | **搜索零防抖 + 全表 `content_blob` 预读削弱 LRU + `notes_fts` 100% 纯写浪费**：`SearchBox_TextChanged` 每次按键立即并发查库且无取消令牌；`QueryNotesAsync`/`FullTextSearchAsync` 均先将全库未删笔记密文 BLOB 一次性加载进 `List`（引发 LOH 峰值与 LRU 抖动）；`notes_fts` 每次自动保存均 DELETE+INSERT 却 0 处查询使用。 | 搜索框加 180–250ms 防抖 + `CancellationTokenSource`；搜索首阶段仅查元数据与缓存命中项，未命中按 64 篇分批读取 `content_blob`；对长度 ≥ 3 非纯标点查询接入 `notes_fts` 预筛（或暂停无效 FTS 写入）。 |
| **`CQR-13`** | 15 | [MainWindow.xaml.cs:2045, 2183-2191](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L2183-L2191)<br>[AutoStartService.cs:27-44](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Services/AutoStartService.cs#L27-L44) | **便携模式读写宿主机注册表**：`IsPortableMode == true` 时偏好设置仍开放开机自启开关，保存时无条件调用 `AutoStartService.SetEnabled`——开启会污染宿主机 `HKCU\...\Run` 写入移动盘符，关闭更会**误删宿主机已安装标准版的自启项**。 | `IsPortableMode == true` 时隐藏/禁用开机自启控件，并在加载与保存逻辑中完全跳过 `AutoStartService`。 |
| **`CQR-14`** | 13 | [SyncWindow.xaml:6-125](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/SyncWindow.xaml#L6-L125)<br>[VimShortcutsWindow.xaml.cs:20-163](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/VimShortcutsWindow.xaml.cs#L20-L163)<br>[MarkdownGuideWindow.xaml.cs:20-114](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MarkdownGuideWindow.xaml.cs#L20-L114)<br>[GlobalHotKeyService.cs:58-60, 102](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Services/GlobalHotKeyService.cs#L58-L60)<br>[MainWindow.xaml.cs:2630-2706, 3276](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L2630-L2706) | **次级窗口与大量主窗/热键文案硬编码**：全部 5 个次级窗口（同步/Vim 速查/MD 速查/便签/截屏）与便携解锁窗几乎 100% 硬编码中文；主窗口右键菜单、`GlobalHotKeyService` 报错、M0–M1 新增备份提示及锁屏设置弹窗存在大量硬编码中文与硬编码英文混写。 | 系统清查并统一收口至 `Strings.cs`（补齐 `zh-CN`/`en-US`/`ja-JP` 三语键），为次级窗口实现 `ApplyLocalization()`。 |
| **`CQR-15`** | 4, 11 | [MainWindow.xaml.cs:1-3875](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L1-L3875)<br>[richVimEngine.ts:1-2539](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/rich/richVimEngine.ts#L1-L2539)<br>[SqliteVaultRepository.cs:1-2378](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Storage/SqliteVaultRepository.cs#L1-L2378)<br>[markdownEditor.ts:1-1633](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/markdown/markdownEditor.ts#L1-L1633) | **核心类严重膨胀（God Class）**：`MainWindow.xaml.cs` 达 3,875 行（仅偏好设置弹窗构造就 290 行），混杂 12 类职责；仓储与前端双内核均超 1,600–2,500 行，直接诱发共享状态缺失与高并发修改风险。 | 在后续迭代按子域渐进拆分为独立协调器/子模块（如 `SyncCoordinator`、`WebViewBridgeHost`、`VaultBackupManager`、`mdReadingRenderer.ts`、`richVimEx.ts`）。 |

### 3.3 Medium（P2 — 14 项）

| ID | 维度 | 精确源码位置 | 缺陷实证 | 修复建议 |
| :---: | :---: | :--- | :--- | :--- |
| **`CQR-16`** | 1, 2, 5, 12 | [MainWindow.xaml.cs:711-739](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L711-L739)<br>[SqliteVaultRepository.cs:1524-1547](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Storage/SqliteVaultRepository.cs#L1524-L1547) | **`OnWebResourceRequested` 同步阻塞死锁风险 + 流泄漏 + 虚拟域过宽**：在 UI 线程调用 `.GetAwaiter().GetResult()` 等待无 `ConfigureAwait(false)` 的 SQLite 异步读取（遇锁将冻结/死锁 UI）；异常路径未释放 `InMemoryRandomAccessStream`；未强检 `https` 且放行 `*.mknote.local` 通配后缀。 | 使用 `args.GetDeferral()` 转为纯异步回调；异常时 `mem.Dispose()`；收紧为精确 `https` + `appassets.mknote.local`/`vault.mknote.local` 双主机白名单；仓储内部 `await` 补齐 `.ConfigureAwait(false)`。 |
| **`CQR-17`** | 1, 5 | [SyncWindow.xaml.cs:38-44, 147-163, 207-212, 236-256](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/SyncWindow.xaml.cs#L207-L212) | **TOFU 测试连接错写旧端点指纹 + 关闭后 UI 回调竞态**：修改 `EndpointBox` 未保存直接“测试连接”会将新地址指纹覆盖写入旧 `_settings.Sync.WebDavPinnedCertSha256`（取消关闭后破坏旧地址自动同步）；窗口关闭后 `finally { SetBusy(false); }` 仍访问已关闭控件。 | 仅当 `cfg.EndpointUrl == _settings.Sync.EndpointUrl` 时直接落盘，否则暂存窗体字段待保存时写入；引入 `_isClosed` 标志位保护 `catch`/`finally`。 |
| **`CQR-18`** | 3, 11 | [SystemTrayService.cs:154-171](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Services/SystemTrayService.cs#L154-L171) | **`SystemTrayService.SubclassProc` 缺 `try/catch` 与 `WM_NCDESTROY` 反注册**：与 `GlobalHotKeyService` 防御不对齐，托管异常穿透 `comctl32.dll` 原生栈帧将致进程硬崩溃。 | 参照 `GlobalHotKeyService.cs:105-136` 补齐 `try/catch` 与 `WM_NCDESTROY` 幂等反注册。 |
| **`CQR-19`** | 3 | [SyncTransports.cs:329-333, 361-366](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Sync/SyncTransports.cs#L329-L366)<br>[MainWindow.xaml.cs:2952-2956](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L2952-L2956) | **安全阻断异常被盲目重试 3 次 + UI `async void` 漏 `try/catch`**：`IsSafeRedirect` 与 TLS/TOFU 校验失败抛出的异常被 `SendWithRetryAsync` 退避重试 3 次（重复发凭据并延迟 3.5s）；`CreateBackup_Click` 缺少 `try/catch`。 | 为不可重试安全阻断异常定义独立类型（或 `when` 排除重试）；为 `CreateBackup_Click` 等入口补齐 `try/catch` 与状态栏提示。 |
| **`CQR-20`** | 5 | [VaultKeyManager.cs:51, 61, 190](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Security/VaultKeyManager.cs#L51-L61)<br>[SqliteVaultRepository.cs:26, 733, 738, 1572, 1603](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Storage/SqliteVaultRepository.cs#L26)<br>[MainWindow.xaml.cs:79](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L79) | **密钥字符串高频复制、缺失 `IDisposable` 与部分明文缓冲未清零**：每次打开主库都构造新的 `SqlCipherPasswordHex` 字符串；`VaultKeyManager` 未实现 `IDisposable` 退出清零 `_masterKey`；`_noteLocks` 无限增长、`_autoBackupLock` 未释放；`EncryptString`/正文加密/`.mkr` 部分临时明文 `byte[]` 未 `ZeroMemory`。 | 缓存单份连接串；为 `VaultKeyManager` 与 `SqliteVaultRepository` 实现 `IDisposable`；敏感临时明文 `byte[]` 统一在 `finally` 中 `ZeroMemory`；窗口关闭等待备份协程退出后释放 `_autoBackupLock`。 |
| **`CQR-21`** | 6 | [MarkdownShortcutCatalog.cs:151-180, 200-212](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Core/Models/MarkdownShortcutCatalog.cs#L151-L180)<br>[GlobalHotKeyService.cs:53-103](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Services/GlobalHotKeyService.cs#L53-L103) | **全局热键校验边界缺口**：允许裸 `Shift+字母/数字/空格`（劫持系统大写输入）；未拦截 `Alt+Tab`/`Ctrl+Shift+Esc`/`Win+L`；`ApplySettings` 未预检三槽重复热键；偏好设置窗尚未暴露全局热键编辑 UI。 | 要求全局热键至少含 `Ctrl`/`Alt`/`Win`（或搭配 `F1-F12`）；补齐系统高危键黑名单；增加三槽去重校验并规划设置 UI。 |
| **`CQR-22`** | 2, 6 | [MainWindow.xaml.cs:344-372](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L344-L372)<br>[SqliteVaultRepository.cs:2050-2068](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Storage/SqliteVaultRepository.cs#L2050-L2068) | **自动备份轮询在 UI 线程同步扫盘 + 同秒重入覆写**：`RunAutoBackupLoopAsync` 每 15 分钟在 UI 线程调用 `GetLatestAutoBackupUtc` 执行 `Directory.GetFiles`（慢速 U 盘/网络盘易卡顿 UI）；归档名仅精确到 UTC 秒。 | 将 `GetLatestAutoBackupUtc` 移入 `Task.Run` 后台执行；遇同秒文件名冲突时附加序号或微延避免覆写。 |
| **`CQR-23`** | 6 | [MainWindow.xaml.cs:184-227, 312-317](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L184-L227) | **全局搜索热键与 `RestoreEditorFocusIfSafeAsync` 存在 100ms 竞态**：托盘恢复并触发全局搜索热键时，若 `Activated` 晚到或焦点尚未落入内部 `TextBox`，100ms 后防抖回调可能把焦点抢回 `EditorWebView`。 | `BringToFront(bool restoreEditorFocus = true)` 增加参数并在搜索热键路径传 `false` 且取消挂起 `_focusRestoreCts`。 |
| **`CQR-24`** | 8 | [CoreAndStorageTests.cs:942-1025](file:///c:/XMWJJ/mknote6.14.4.17/tests/MKNote.Tests/CoreAndStorageTests.cs#L942-L1025)<br>[editorCore.test.ts:18-59](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/tests/editorCore.test.ts#L18-L59) | **高危新增与核心路径缺少自动化故障测试**：缺 WebDAV `412`/弱 ETag `HttpMessageHandler` Mock 测试、端到端三向冲突与 KDF `<210_000` 降级拒绝测试、`EnsureMainDbIsNotPlaintext` 测试、`BoundedSearchCache` 字符数预算淘汰测试、`VimShortcutCatalog` `vim_set_rnu` 过滤测试、`DOMParser` 净化路径测试；`MKNote.App`（18 文件）及前端 7 个 DOM 控制器为 0 自动化测试（详见证 §4 精确矩阵）。 | 在后端补充 5–6 项关键故障路径 `[Fact]`；前端补充绕过向量单测与轻量 DOM 测试用例。 |
| **`CQR-25`** | 9 | [run-tests.mjs:11](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/scripts/run-tests.mjs#L11)<br>[package.json:44-47](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/package.json#L44-L47) | **前端测试基座存在隐式幽灵依赖**：`run-tests.mjs` 直接导入 `esbuild`、`tests/` 与 `vite.config.ts` 依赖 `@types/node`，均借用 npm hoisting 传递依赖而未声明在 `devDependencies` 中。 | 下轮获批依赖维护时将与锁文件同版本的 `esbuild` 与 `@types/node` 显式写入 `devDependencies`（并在 `run-tests.mjs` 增加 `ERR_MODULE_NOT_FOUND` 友好诊断）。 |
| **`CQR-26`** | 10 | [tsconfig.json:2-11](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/tsconfig.json#L2-L11)<br>[hostBridge.ts:8, 45](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/bridge/hostBridge.ts#L8) | **TS 严检项未与 README 对齐且存在 `any` 逃逸**：`tsconfig.json` / `tsconfig.test.json` 未启用 `noUnusedLocals` / `noUnusedParameters`、未包含 `vite.config.ts`；`hostBridge.ts`、`richEditor.ts`、`markdownEditor.ts`、`editorCore.test.ts` 存在多处 `any`。 | 启用 `noUnusedLocals` 与 `noUnusedParameters`，收紧 `hostBridge.ts` 载荷类型为 `Record<string, unknown> | undefined` 并清除可消除 `any`。 |
| **`CQR-27`** | 11, 12 | [mdVisualLineNumbers.ts:120-193, 279-315](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/markdown/mdVisualLineNumbers.ts#L279-L315)<br>[markdownEditor.ts:12, 538](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/markdown/markdownEditor.ts#L12)<br>[MainWindow.xaml.cs:1245](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L1245)<br>[richLineNumbers.ts:42-108](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/rich/richLineNumbers.ts#L42-L108) | **前端渲染性能热点与跨文件代码重复**：`mdVisualLineNumbers.ts` `requestMeasure` 未传 `key` 合并单帧请求且全量清空重建 gutter；`mermaid` 静态顶层导入拖慢冷启动（已隔离 `TASK-OPT-03`）；`LoadNoteIntoEditorAsync` 每次切笔记无过滤查全库仅取标题；`richLineNumbers` 与 `mdVisualLineNumbers` 重复 ~65 行视觉行聚类；3 处重复定义不完整 `escapeHtml`；`MainWindow.xaml` 重复笔记本菜单模板。 | 传入 `key: this` 合并 CM6 测量并复用 DOM 节点；新增轻量 `GetAllNoteTitlesAsync()`；抽离 `utils/visualRowMeasure.ts` 并全前端统一复用 `htmlSanitizer.ts` 的 `escapeHtml`。 |
| **`CQR-28`** | 13 | [Strings.cs:24-37](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Core/Localization/Strings.cs#L24-L37)<br>[MainWindow.xaml:1-710](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml)<br>[index.html:2, 144-148](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/index.html#L144-L148) | **编辑器 5 项已翻译键漏发 + 无障碍属性薄弱**：`GetEditorLocaleDictionary()` 遗漏 `ed_footnote`、`ed_deflist`、`ed_headingid`、`ed_emoji`、`ed_linebreak` 导致非中文界面显示中文；`<html lang>` 未随语言切换、`richEditor.ts:157` 占位符硬编码中文；桌面 14+ 个纯图标按钮缺 `AutomationProperties.Name`、多标签页不可键盘聚焦、前端缺 `aria-label`/`aria-live`。 | 立即在 `GetEditorLocaleDictionary()` 补齐 5 个键并同步 `document.documentElement.lang`；为纯图标按钮补齐无障碍名称与键盘可操作性。 |
| **`CQR-29`** | 14, 15 | [App.xaml.cs:171, 192-202](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/App.xaml.cs#L171-L202)<br>[MainWindow.xaml.cs:656-661, 2958-2968](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L656-L661)<br>[richEditor.ts:58](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/rich/richEditor.ts#L58)<br>[MKNote.App/README.md:28](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/README.md#L28)<br>[MKNote.Core/README.md:22](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Core/README.md#L22) | **日志未脱敏无轮转 + 缺 WebView2 运行时缺失引导 + 多处注释/README 事实漂移**：`LogCrash`/`LogSyncError` 直接落盘原始异常且 `sync.log` 无限增长；未捕获 `WebView2RuntimeNotFoundException` 给出离线安装指引；`richEditor.ts:58`、`richVimEngine.ts:75`、`App.xaml.cs:171`、`SyncWindow.xaml:63` 及两份子目录 `README.md` 仍残留旧版/M1 前表述。 | 为日志增加路径/凭据脱敏与 2MB/7 天轮转；捕获 `WebView2RuntimeNotFoundException` 弹窗引导；在 Phase 12/下轮迭代同步修正过期注释与子目录 `README.md`。 |

### 3.4 Low（P3 — 7 项）

| ID | 维度 | 精确源码位置 | 缺陷实证 | 修复建议 |
| :---: | :---: | :--- | :--- | :--- |
| **`CQR-30`** | 1 | [VaultKeyManager.cs:90-155, 230-265](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Security/VaultKeyManager.cs#L90-L155) | **FAT32/exFAT 掉电后 `.bak` 缺失自动保护**：若移动 U 盘覆盖重命名瞬间掉电致 `vault.key` 消失而 `vault.key.bak` 与 `vault.db` 尚存，`LoadOrCreate` 见 `!File.Exists(keyFile)` 会生成全新随机 VMK 导致原库不可解。 | 若 `!File.Exists(keyFile)` 但 `vault.key.bak` 或 `vault.db` 已存在，拒绝生成新密钥并优先从 `.bak` 校验恢复或显式报错。 |
| **`CQR-31`** | 6 | [vimHelpers.ts:70-89, 104-138](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/utils/vimHelpers.ts#L70-L89) | **Vim `+`/`*` 寄存器 `linewise` 状态分离 + 缺 `.`/`$-N` 地址**：`"+yy` 后 `"*p` 丢失整行标记；Markdown 跳行未对齐 `.` / `.±N` / `$±N` 语法。 | 共享 `+`/`*` 寄存器行级状态并在 `resolveVimTargetVisualLine` 补全 `.`/`$-N` 解析。 |
| **`CQR-32`** | 7 | [EncryptedSyncService.cs:1060, 1128](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Sync/EncryptedSyncService.cs#L1060)<br>[SqliteVaultRepository.cs:1086-1138](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Storage/SqliteVaultRepository.cs#L1086-L1138)<br>[editor-and-bridge-architecture.md:39, 64](file:///c:/XMWJJ/mknote6.14.4.17/docs/architecture/editor-and-bridge-architecture.md#L39) | **协议与存储微优化**：`HKDF.DeriveKey` 传 `sessionMasterKey.ToArray()` 产生未清零堆拷贝（.NET 10 支持 `ReadOnlySpan<byte>`）；`PermanentlyDeleteNotesBatchAsync` 未清理孤儿 `sync_baselines`；架构文档 §2 仍写“17 下行 / 计划新增 `editor.focus`”（实为 18 下行已落地）。 | 改用 `ReadOnlySpan<byte>` 重载零堆拷贝；永删事务内同步删除对应 `sync_baselines`；更新架构文档 §2 计数。 |
| **`CQR-33`** | 9 | [THIRD-PARTY-NOTICES.txt](../../THIRD-PARTY-NOTICES.txt)<br>[MKNoteNext.iss:52-54](file:///c:/XMWJJ/mknote6.14.4.17/installer/MKNoteNext.iss#L52-L54) | **开源第三方声明文件（已于 Phase 11 & `v1.0.1` 闭环）**：全部 9 个直接 NuGet 包的 `.nuspec` 许可（4 MIT / 3 Apache-2.0 / 2 Microsoft WinAppSDK/WinSDK License，0 Copyleft）与 298 个 npm 包许可已核验并落盘至根目录 `THIRD-PARTY-NOTICES.txt`，且已由 `MKNoteNext.iss` 自动打包。 | 已闭环。 |
| **`CQR-34`** | 10 | [run-tests.mjs:52-63](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/scripts/run-tests.mjs#L52-L63)<br>[vite.config.ts:17-19](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/vite.config.ts#L17-L19) | **前端测试日志静音与 PRI 限定符扩展**：`esbuild` `logLevel: 'silent'` 隐藏打包告警且未输出 `spawnSync` 的 `run.error`；`sanitizeFileName` 仅替换 `.esm` 未覆 `.scale-`/`.lang-`/`.theme-`。 | 改为 `logLevel: 'warning'` 并打印 `run.error`；扩展 PRI 保留限定符正则。 |
| **`CQR-35`** | 4, 11 | [SqliteVaultRepository.cs:1562, 1858-1873](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Storage/SqliteVaultRepository.cs#L1858-L1873)<br>[MKNote.App.csproj:21](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/MKNote.App.csproj#L21)<br>[markdownEditor.ts:1444-1445](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/src/markdown/markdownEditor.ts#L1444-L1445) | **死代码、冗余参数与 Callout 标签缺陷**：`ExportAllMediaBlobsAsync` 零引用、`ResolveAttachmentAbsolutePath` 恒空、`Strings.cs` 残留 `set_vim_rel`、`relativeLineNumbers` 恒 `false`、`CommunityToolkit.Mvvm` 零引用；`markdownEditor.ts:1444-1445` Callout 替换开标签 `<blockquote>` 未闭合对应 `</blockquote>`。 | 清理死方法与废弃键（移除 NuGet 包前须审批）；修正 Callout 正则配对闭合标签。 |
| **`CQR-36`** | 5, 13, 15 | [MainWindow.xaml.cs:363-397, 2204-2247](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.App/Views/MainWindow.xaml.cs#L2204-L2247)<br>[SqliteVaultRepository.cs:2125-2158](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.Storage/SqliteVaultRepository.cs#L2125-L2158) | **运维与交互体验微缺口**：前端双内核缺 `dispose()` 清理 `ResizeObserver`；偏好设置便携重封装成功提示立刻被末尾 `dlg_save` 覆盖；`.mkbackup` 不含 `revisions.db` 缺界面说明；更改自动备份配置后未即时重置调度器且后台协程直读可变 `_settings`。 | 补齐前端 `dispose()`；保留重封装专用状态提示；注明备份归档范围；保存后传递不可变配置快照并重置调度器。 |

---

## 4. 精确文件/符号级自动化测试覆盖矩阵（维度 8 实证）

> 严格遵守 EGM 实证纪律：**不虚构任何覆盖率百分比**。以下基于当前 39 项实测通过用例（[CoreAndStorageTests.cs](file:///c:/XMWJJ/mknote6.14.4.17/tests/MKNote.Tests/CoreAndStorageTests.cs) 27 项 `[Fact]` + [editorCore.test.ts](file:///c:/XMWJJ/mknote6.14.4.17/src/MKNote.EditorWeb/tests/editorCore.test.ts) 12 项 `it()`）逐工程、逐文件、逐符号实证盘点。

### 4.1 后端 6 个生产工程（36 个 `.cs` 文件）

| 工程 | 源码文件 | 已覆盖符号 | 未覆盖关键符号 / 故障路径 |
| :--- | :--- | :--- | :--- |
| **`MKNote.Core`** | `Markdown/MarkdownAnalyzer.cs` | `Analyze`, `RewriteWikiLinks`, `ComputeWordCountStatsFromPlain`（及间接文本/摘要辅助） | `UpsertFrontmatterBackground`, `CountWords` |
| | `Models/MarkdownShortcutCatalog.cs` | `ShortcutGuard.IsReservedAppShortcut`, `ValidateCustomShortcut`, `TryParseGlobalHotKey` | `GetDefaults`, `MergeWithSaved` |
| | `Models/VimShortcutCatalog.cs` | *(无直接覆盖)* | `GetDefaults`, `MergeWithSaved`（含 M0 `vim_set_rnu` 过滤） |
| | `Models/DocumentFormat.cs` | `BackgroundPreset.All`, `IsLightBackground` | `ResolveHex`, `GetDisplayName`, `GetHex`, `AppSkinPreset.All` |
| | `Localization/Strings.cs` | `Strings.T`（仅测 `nav_all`） | `GetEditorLocaleDictionary` 及全量三语键核对 |
| | `Templates/BuiltinTemplates.cs` | `GetAll`, `ExpandVariables`（仅测日期变量） | `{{time}}`, `{{datetime}}`, `{{weekday}}` |
| **`MKNote.Security`** | `NoteCryptoService.cs` | `EncryptNote`, `DecryptNote`, `HashAppLockPassword`, `VerifyAppLockPassword` | 截断/损坏 `MKN2`（`<48B`）、畸形 Base64 校验异常 |
| | `VaultKeyManager.cs` | `RequiresPortablePassphrase`, `LoadOrCreate`（`MKVP`/`MKP2`/`<84B`）, `RewrapAsPortablePassphrase`, `RewrapAsLegacyPortable`, `EncryptString`/`DecryptString`, `SqlCipherPasswordHex` | 损坏 `MKB1` 块、`WriteKeyFileAtomic` `.bak` 异常回滚 |
| **`MKNote.Storage`** | `SchemaSql.cs` | `MainSchema`, `RevisionsSchema`（含 `sync_baselines`） | 老版本无 `sync_baselines` 升级迁移实测 |
| | `BoundedSearchCache.cs` | `Count`, `TotalChars`, `TryGet`, `Set`, `Clear`（条数淘汰与超大单篇拒绝） | `Remove`、**字符数预算触发淘汰循环** |
| | `SqliteVaultRepository.cs` | 35+ 核心 CRUD/搜索/附件/崩溃恢复/备份/流式媒体/同步/基线方法 | `InitializeAsync(passphrase)`, `SetPortablePassphraseAsync`, `RenameNoteWithLinkUpdateAsync`, `SetNoteEncryptionAsync`/`RemoveNoteEncryptionAsync`, `BuildGraphAsync`, `LoadSettingsAsync`/`SaveSettingsAsync`, **`EnsureMainDbIsNotPlaintext` 拒绝路径** |
| **`MKNote.Sync`** | `EncryptedSyncService.cs` | `SynchronizeAsync`, `SynchronizeWithProgressAsync`, `EvaluateThreeWaySync`, `WrapPayload`/`UnwrapPayload`（`MKS2`/`MKSE`/`MKSP`） | `CreateTransport`, `NormalizeSyncMode`, **KDF `<210_000` 降级拒绝**, **端到端三向冲突副本集成测试** |
| | `SyncTransports.cs` | `FolderSyncTransport`（同步间接覆盖）；`WebDavSyncTransport`: `IsPrivateLanHost`, `IsSafeRedirect`, `EvaluateTofuCertificatePin`, `ExtractNormalizedETag`（强 ETag） | `WebDavSyncTransport` 运行时 HTTP 方法、**`WriteFileConditionalAsync` 412 冲突与弱 ETag `W/"..."`**、`SendWithRetryAsync` |
| | `SyncGuideProvider.cs` | *(0 测试)* | `GetGuide`（4 提供商 × 三语） |
| **`MKNote.Migration`** | `MknotePackageReader.cs` | `ParseFile`/`ParseBytes`（间接）, `DecodeHtmlPayload`, `DecodeTextSmart` | 损坏/非 SFDS 文件、GB18030 解码 |
| | `VaultMigrationService.cs` | MD/HTML/`.mknote` 导入与单篇/分类/批量导出 | **`ImportLegacyDbAsync`**（0 覆盖）、含加密笔记导出分支 |
| **`MKNote.App`** | 全部 18 个 `.cs` 文件（含 `GlobalHotKeyService.cs`、`MainWindow.xaml.cs` 等） | **0 项自动化测试**（`MKNote.Tests.csproj` 未引用 `MKNote.App`） | 全部桌面宿主、Win32 子类化、锁屏与 WebView2 钩子 |

### 4.2 前端 `MKNote.EditorWeb`（`src/` 13 个 TS 模块）

| 状态 | 源码模块 | 已覆盖符号 | 未覆盖关键符号 / 路径 |
| :---: | :--- | :--- | :--- |
| 已测 (6) | `src/utils/htmlSanitizer.ts` | `escapeHtml`, `sanitizeUrl`, `sanitizeInlineStyle`, `sanitizeHtmlString`, `sanitizeHtmlForRender`（仅 Node 正则分支） | **`DOMParser` AST 分支（L106–L147）**、`<img/onerror=...>`、无引号 `style=`、CSS 转义 |
| | `src/utils/vimHelpers.ts` | `parseVimSetLineNumberOption`, `resolveVimTargetVisualLine`, `installClipboardRegisters` | `+`/`*` 交叉 `linewise` 状态、`null` controller |
| | `src/markdown/mdExtendedSyntax.ts` | 全部 7 项预处理/后处理函数 | 多行缩进脚注、`~~~` 围栏代码块 |
| | `src/markdown/emojiCatalog.ts` | `EMOJI_COMPLETION_LIST`, `lookupEmoji` | 未知/混写短代码 |
| | `src/utils/wordCount.ts` | `computeWordCountStats`（基础中日英统计） | 选区字数、Frontmatter 剥离、空串 |
| | `src/bridge/hostBridge.ts` | `hostBridge.postEvent`（Node 守卫冒烟） | `hostBridge.onMessage` 订阅/退订与异常兜底 |
| 零测 (7) | `src/main.ts`, `src/rich/{richEditor,richVimEngine,richLineNumbers}.ts`, `src/markdown/{markdownEditor,mdVisualLineNumbers}.ts`, `src/graph/graphView.ts` | **0 项自动化测试**（重度依赖 Browser DOM / WebView2 / TipTap / CM6） | 全量 18 项消息路由、2,539 行富文本 Vim 状态机、双内核视觉行号与阅读渲染管线 |

---

## 5. Phase 10 门禁核验与下一步决策建议

* **只读与合规核验**：
  * Phase 10 全程 **0 行业务源码改动**，**0 次 `git commit` / `git push`**，`package-lock.json` **0 变动**；
  * 本报告及全部受控文档第三方竞品品牌词扫描：**0 命中**。
* **进入下一阶段的两种可选路径（请用户决策）**：
  1. **选项 A（推荐质量优先）**：在进入 Phase 11 正式发布检查前，先批准一次短平快的 **`M2.5 / P0-P1 安全与数据完整性热修复`**（优先收敛 `CQR-01` 跨笔记覆写、`CQR-02/03` 锁屏闭环、`CQR-04/05/06/07/08` 同步与并发、`CQR-09/10` `.mkr` 与启动异常、`CQR-11` HTML 净化白名单、`CQR-13` 便携注册表隔离），补齐对应回归测试并通过全量绿灯后再进入 Phase 11，争取拿到干净的 **`GO`**（仅剩真机手工项 `MAN-01..06`）。
  2. **选项 B（严格按 EGM 线性建档）**：直接批准进入 **Phase 11（发布准备与交付）**，按诚实门禁如实记录 **`NO-GO`** 结论与阻断项，继续完成 Phase 12（架构漂移检查）与 Phase 13（下一版本迭代规划），并将 `CQR-01..36` 完整排入下一迭代修复清单。

---

## 6. `M2.5` 定向安全与数据完整性热修复核验附录（2026-12-14）

> 经用户显式审批（选择 **选项 A**），已完成针对 Phase 10 全部阻断级（P0）与核心安全/数据完整性高危项（P1）的定向 `M2.5` 热修复，并通过全量零警告编译与 **46/46** 自动化测试回归验证（32 项后端 xUnit + 14 项前端 Node 24 测试）。

### 6.1 已闭环项（`Resolved — M2.5 Verified`）

| 发现 ID | 级别 | 闭环实现摘要 | 回归验证依据 |
| :---: | :---: | :--- | :--- |
| **`CQR-01`** | **Critical** | `vimHelpers.ts` 新增 `DeferredNoteEmitter` 静态捕获发起编辑时的 `noteId`；双内核 `load()`/`:w`/`:wq`/`ZZ`/`Ctrl+S`/`clear()` 前同步 flush；`MainWindow.xaml.cs` `doc.contentChanged` 支持按原 `noteId` 安全落盘 | `editorCore.test.ts` 新增 `DeferredNoteEmitter` 跨笔记防覆写用例（14/14） |
| **`CQR-02`** | **High** | `ShowAppLockOverlay()` 首行同步置 `Visibility.Visible`（Fail-Closed）并 `try/catch` Hello 校验；双内核新增 `clear()` 清空 TipTap/CM6/`#md-reading-inner`/`#md-properties-body`/打印头/查找框/Vim 寄存器 | `MKNote.App` 零警告编译 + `EditorWeb` 打包与型检通过 |
| **`CQR-03`** | **High** | `ShellRoot_KeyDown` 首行新增 `if (IsAppLocked) return;`；`OnWebResourceRequested` 对锁屏态 `vault.mknote.local` 返回 `403 Locked` | `MKNote.App` 零警告编译通过 |
| **`CQR-04`** | **High** | `EncryptedSyncService` 去除 `toPushDirect` 墙钟比较改以 `baselines` 摘要比对；`ModeRemoteMaster` 同步更新 `sync_baselines`；`ConflictTakeLocal` 冲突副本严格按被保留方取元数据 | `CoreAndStorageTests.cs` 新增 `BidirectionalSync_SlowClockRemote_...` 用例（32/32） |
| **`CQR-05`** | **High** | `WebDavSyncTransport` 新增 `IsWeakETag` 禁发弱 ETag 至 `If-Match`、404 哨兵支持首次条件写 `If-None-Match: *`；`EncryptedSyncService` 延后本地 `UpsertSyncBaselinesAsync` 至远端条件写全部成功后提交，`meta/kdf.json` 改用条件首写并 412 重读 | `CoreAndStorageTests.cs` 新增 `WebDavConditionalWrite_Handles412_WeakETag_IfNoneMatch_...` 用例（32/32） |
| **`CQR-06`** | **High** | `EncryptedSyncService.RunBoundedAsync` 改用 `Parallel.ForEachAsync` 消除取消时 `SemaphoreSlim` 提前 `Dispose` | 32/32 xUnit 测试通过 |
| **`CQR-07`** | **High** | `SqliteVaultRepository` 新增字典序 `AcquireOrderedNoteLocksAsync`，将 `UpdateNoteMetadataAsync`、`SetNoteEncryptionAsync`、`RemoveNoteEncryptionAsync`、批量软/永删及完整 `UpsertSyncedNoteAsync` 全部纳入 `_noteLocks` | 32/32 xUnit 测试通过 |
| **`CQR-08`** | **High** | `App.SyncLock` / `App.IsSyncRunning` 进程级共享同步互斥协调 `MainWindow` 自动同步、`SyncWindow` 手动同步与自动备份，并以浅拷贝 `SyncSettings` 隔离后台线程 | `MKNote.App` 零警告编译通过 |
| **`CQR-09`** | **High** | `.mkr` 临时文件改为 `{noteId}.{Guid:N}.mkr.tmp` + `finally` 清理 + `ZeroMemory`；恢复时间戳统一按 `ToUnixTimeMilliseconds()` 比较 | `CoreAndStorageTests.cs` 新增同毫秒精度防回滚用例（32/32） |
| **`CQR-10`** | **High** | `App.OnLaunched` 包裹 `try/catch` 展示启动故障指引窗口，关闭后释放 `_instanceGuard` 并干净退出 | `MKNote.App` 零警告编译通过 |
| **`CQR-11`** | **High** | `htmlSanitizer.ts` 升级为 `SAFE_CSS_PROPERTIES` 白名单（解码注释/反斜杠转义、阻断 `position:fixed`）、兼容 `[\s/]+` 与无引号 `style=`、补齐 `srcset`/`background`/`data`/`ping`、消除 `&amp;` 二次转义；统一 `InlineImageWidget`/`insertMedia` 走 `sanitizeUrl`；KaTeX/Mermaid 改用每渲染随机 nonce + 回调替换 | `editorCore.test.ts` 新增 HTML5 斜杠事件/CSS 绕过/实体不二次转义用例（14/14） |
| **`CQR-12` (主路径)** | **High** | `SearchBox_TextChanged` 增加 200ms 防抖与 `CancellationTokenSource`；`QueryNotesAsync`/`FullTextSearchAsync` 改为首阶段仅查元数据，LRU 命中零 BLOB IO，未命中 64 篇分批读取并限制并行度 `<= 4`（注：`notes_fts` 预筛或停写留待下版评估） | 32/32 xUnit 测试通过 + `MKNote.App` 编译通过 |
| **`CQR-13`** | **High** | `IsPortableMode == true` 时偏好设置隐藏开机自启控件且跳过 `AutoStartService` 全部注册表读写 | `MKNote.App` 零警告编译通过 |
| **`CQR-16`** | **Medium** | `OnWebResourceRequested` 改为 `args.GetDeferral()` 纯异步读取 + 异常释放流 + 精确 `https` 双域白名单；`ReadAttachmentBytesAsync` 补齐 `ConfigureAwait(false)` | `MKNote.App` 零警告编译通过 |
| **`CQR-17`** | **Medium** | `SyncWindow` 测试连接修改未保存端点时暂存 TOFU 指纹不污染旧配置，新增 `_isClosed` 守卫 | `MKNote.App` 零警告编译通过 |
| **`CQR-18`** | **Medium** | `SystemTrayService.SubclassProc` 补齐 `try/catch` 与 `WM_NCDESTROY` 幂等反注册 | `MKNote.App` 零警告编译通过 |
| **`CQR-19`** | **Medium** | `SendWithRetryAsync` 排除不安全重定向与 TLS/TOFU 异常盲目重试；`CreateBackup_Click` 补齐 `try/catch` | `CoreAndStorageTests.cs` 验证重定向单次阻断（32/32） |
| **`CQR-22` (UI 阻塞)** | **Medium** | `TryRunAutoBackupOnceAsync` 将 `GetLatestAutoBackupUtc` 移入 `Task.Run` 后台执行 | `MKNote.App` 零警告编译通过 |
| **`CQR-23`** | **Medium** | `BringToFront(bool restoreEditorFocus = true)` 与搜索热键取消挂起 `_focusRestoreCts` | `MKNote.App` 零警告编译通过 |
| **`CQR-28` (漏发键)** | **Medium** | `Strings.GetEditorLocaleDictionary()` 补齐 5 项扩展 Markdown 工具栏三语键 | `CoreAndStorageTests.cs` 三语校验用例（32/32） |
| **`CQR-30`** | **Low** | `VaultKeyManager.LoadOrCreate` 缺 `vault.key` 时优先校验恢复 `vault.key.bak`，若 `vault.db` 存在且无 `.bak` 则拒绝生成新密钥 | `CoreAndStorageTests.cs` 掉电恢复与拒绝覆写用例（32/32） |
| **`CQR-31`/`CQR-32`/`CQR-35` (部分)/`CQR-36` (部分)** | **Low** | Vim `+`/`*` 共享 `linewise` + `.`/`$-N` 跳行；`HKDF.DeriveKey` 零堆拷贝 `Span` 重载；永删同步清理孤儿 `sync_baselines`；修复 Callout `</blockquote>` 匹配、过期注释、`SqlCipherPasswordHex` 缓存、`EncryptString`/`contentBytes` 清零及便携重封装状态提示保留与自动备份调度器即时重置 | 46/46 全量测试通过 |

### 6.2 延期至 Phase 13 / 下一迭代项（非阻断质量与架构演进）

* **`CQR-14`**（High — 体验/i18n）：5 个次级窗口与主窗口零散硬编码文案全面收口三语（不影响数据完整性与安全，纳入 Phase 13 迭代计划）。
* **`CQR-15`**（High — 架构重构）：`MainWindow.xaml.cs`（3,875 行）等 4 个大文件模块化拆解（纳入 Phase 13 架构 RFC）。
* **`CQR-20` (部分)**、`CQR-21`、`CQR-24` (剩余)、`CQR-25`、`CQR-26`、`CQR-27`、`CQR-28` (无障碍)、`CQR-29`、`CQR-34`、`CQR-35` (剩余死代码)、`CQR-36` (剩余微优化)（注：`CQR-33` 已于 Phase 11 & `v1.0.1` 完整闭环）。
