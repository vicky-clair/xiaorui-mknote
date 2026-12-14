# MKNote Next — 仓库知识地图（SITEMAP）

* **治理模式**：EGM Mode B（全 13 阶段正式治理已完成 — 已同步 `M0 + M1 + M2 + M2.5 + v1.0.1` 全量实装）
* **基线提交**：`main @ db58fed` + 工作区全量验收代码与治理文档
* **更新日期**：2026-12-14
* **目标平台**：Windows 10/11 x64（`.NET 10` + `Windows App SDK 1.8` + `WinUI 3` + `WebView2` + `SQLCipher AES-256`）

---

## 1. 仓库拓扑与单向依赖关系

仓库由 **6 个 C# 工程 + 1 个离线前端工程 + 1 个 xUnit 测试工程 + Inno Setup 6 安装脚本**组成，严格遵循单向分层依赖（零循环依赖）：

```mermaid
flowchart TD
    App["src/MKNote.App<br/>(WinUI 3 宿主 shell + WebView2 桥接)"]
    EditorWeb["src/MKNote.EditorWeb<br/>(离线双内核编辑器 + 图谱)"]
    Migration["src/MKNote.Migration<br/>(旧包/MD/HTML/DB 导入导出与判重)"]
    Sync["src/MKNote.Sync<br/>(E2EE 同步引擎 + WebDAV/本地目录)"]
    Storage["src/MKNote.Storage<br/>(SQLCipher 仓储 + 内存检索 + 崩溃恢复)"]
    Security["src/MKNote.Security<br/>(密钥信封 + AES-256-GCM + PBKDF2)"]
    Core["src/MKNote.Core<br/>(实体/接口/三语/MD分析/模板/快捷键目录)"]
    Tests["tests/MKNote.Tests<br/>(xUnit 核心自动化测试)"]
    Installer["installer/<br/>(Inno Setup 6 安装包脚本)"]

    App --> Migration
    App --> Sync
    App --> Storage
    App --> Security
    App --> Core
    App -.->|"WebView2 离线资源 Assets/EditorWeb"| EditorWeb
    Migration --> Storage
    Migration --> Core
    Sync --> Security
    Sync --> Core
    Storage --> Security
    Storage --> Core
    Security --> Core
    Tests --> Migration
    Tests --> Sync
    Tests --> Storage
    Tests --> Security
    Tests --> Core
    Installer -.->|"打包 dist/publish-x64"| App
```

---

## 2. 模块清点与目录契约索引

> 说明：`MKNote.EditorWeb` 源码行数已剔除 `package-lock.json`（3,790 行），所有数值均基于 `git ls-files` 实际统计。

| 目录 / 模块 | 定位与职责 | 目标框架 / 工具链 | 跟踪文件数 | 代码行数 | 目录契约 |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `src/MKNote.Core` | 领域实体、仓储接口、三语本地化、Markdown 静态分析、内置模板、Vim/MD 快捷键目录与保护守卫 | `net10.0`（零外部 NuGet） | 9 | 1,896 | [README.md](../src/MKNote.Core/README.md) |
| `src/MKNote.Security` | 整库主密钥信封（`MKVK`/`MKVP`/`MKP2`）、单篇/附件 AES-256-GCM、PBKDF2-SHA512、常量时间校验 | `net10.0` + `ProtectedData` | 3 | 384 | [README.md](../src/MKNote.Security/README.md) |
| `src/MKNote.Storage` | SQLCipher 加密库（`vault.db` 11 张表含 `sync_baselines` + `revisions.db`）、`BoundedSearchCache` 有界 LRU 检索、加密媒体池、墓碑、防崩溃日志、手动/自动备份 | `net10.0` + `SQLitePCLRaw` | 4（含 `BoundedSearchCache.cs`） | ~2,740 | [README.md](../src/MKNote.Storage/README.md) |
| `src/MKNote.Sync` | 端到端加密同步（`MKS2`/`MKSE`，关闭 E2EE 时 `MKSP`）、三向冲突、流式媒体差集、4 种同步策略、WebDAV（重定向/TOFU/弱 ETag/`If-Match`/`If-None-Match`）/本地目录传输 | `net10.0`（零外部 NuGet） | 4 | ~1,900 | [README.md](../src/MKNote.Sync/README.md) |
| `src/MKNote.Migration` | 历史 `.mknote`（SFDS 逆向解析）、`.md`/`.html`/本地 `.db` 导入、SHA-256 严格判重、多编码识别与 `.md`/`.html` 导出 | `net10.0` + `SQLitePCLRaw` | 3 | ~1,390 | [README.md](../src/MKNote.Migration/README.md) |
| `src/MKNote.App` | WinUI 3 主窗体、多标签栏、PDF 导出、WebView2 精确双域异步沙箱、托盘（`4201`）、全局热键（`4202`）、`App.SyncLock`、自动备份调度、截屏、Windows Hello、便签、指南窗口 | `net10.0-windows10.0.19041.0` + `WinAppSDK 1.8` | 24（18 C# 文件，含 `GlobalHotKeyService.cs`） | ~6,800 | [README.md](../src/MKNote.App/README.md) |
| `src/MKNote.EditorWeb` | 离线双内核编辑器（TipTap 2 + CodeMirror 6）、`htmlSanitizer.ts` 排版白名单、`vimHelpers.ts`（含 `DeferredNoteEmitter`）、双内核 Vim、固定视觉行号、扩展语法、离线 Emoji、知识图谱 + 零依赖测试基座 | `TypeScript 5.9.3` + `Vite 6.4.6` + Node 24 `node:test` | `src/` 13 TS 模块 + 4 测试基座文件 | ~8,600 | [README.md](../src/MKNote.EditorWeb/README.md) |
| `tests/MKNote.Tests` | 后端核心/加密/存储/同步/迁移的 xUnit 自动化测试（**32 项 `[Fact]`**） | `net10.0` + `xUnit 2.9.3` | 2 | ~1,305 | [README.md](../tests/MKNote.Tests/README.md) |
| `installer/` | Windows x64 独立安装包脚本（Inno Setup 6，含 `runasoriginaluser` 与自动打包 `THIRD-PARTY-NOTICES.txt`） | `Inno Setup 6` | 1 | 64 | [README.md](../installer/README.md) |
| `docs/` & 根文档 | [README.md](../README.md)、[AGENTS.md](../AGENTS.md)、[PROJECT-STATUS.md](../PROJECT-STATUS.md)、[THIRD-PARTY-NOTICES.txt](../THIRD-PARTY-NOTICES.txt) 与 `docs/{requirements,research,architecture,adr,audits,development,qa,release}/` 全套受控治理文档 | Markdown / Text | 30+ | — | — |

### 公共构建约束（[Directory.Build.props](../Directory.Build.props)）
* `LangVersion=14`、`Nullable=enable`、`ImplicitUsings=enable`、`TreatWarningsAsErrors=true`、`Version=1.0.0`。

---

## 3. 核心数据流与安全信任边界

1. **静态加密边界（磁盘零明文）**：
   * 全部笔记正文、索引、设置与去重图片/附件均落盘在 SQLCipher 加密的 `vault.db` 内，附件二进制额外经主密钥 AES-256-GCM 封装存于 `media_blobs`。
   * 历史快照存于加密 `revisions.db`；防崩溃预写日志（`.mkr`）经主密钥 AES-256-GCM 加密。
   * 密钥信封 `vault.key` 支持三种模式：本机 DPAPI（`MKVK`）、便携免口令（`MKVP`，仅防明文直读，不防离线提取二进制逆向）、便携强口令（`MKP2`，PBKDF2-SHA512 310,000 次迭代 + AES-256-GCM，支持原位无损重封装）。
2. **离线 WebView2 沙箱边界**：
   * `MainWindow.xaml.cs` 仅放行精确双虚拟域 `https://appassets.mknote.local` 与 `https://vault.mknote.local/attachments/{sha256}`（`args.GetDeferral()` 异步内存解密流 + `nosniff` + `CSP: sandbox`），其余外部 `http`/`https` 全部返回 `403 Offline Blocked`，锁屏态连同 `vault.mknote.local` 返回 `403 Locked`。
   * `PermissionRequested` 同时校验 `https` 与 `appassets.mknote.local` 才静默放行 `ClipboardRead`；`NewWindowRequested` 强制校验 `args.IsUserInitiated`；前端部署严格离线 CSP 与 `htmlSanitizer.ts` 32 项排版 CSS 白名单。
3. **E2EE 同步边界**：
   * `EncryptedSyncService` 以 `MKS2`（1 次 PBKDF2-SHA512 210,000 次 + 按对象 HKDF-SHA256）在本地完成加密后再经 `WebDavSyncTransport` 或 `FolderSyncTransport` 传输；自签 HTTPS 证书放行严格限定于私网局域网主机（`WebDavSyncTransport.IsPrivateLanHost`，默认关闭）。

---

## 4. 真实实现 vs. 未实现 / 存在漂移盘点（Phase 0 核心核验）

以下每条结论均基于对源码的直接核验，绝不采信文档宣称：

### 4.1 已真实落地的核心能力
* **本地加密存储与全文检索**：SQLCipher 整库 + AES-256-GCM 单篇（`MKN2`）/附件（`MKB1`）加密、内存解密缓存并行精确子串检索（`notes_fts` 当前仅写入维护、未用于查询）、回收站与批量事务删除/恢复、防崩溃预写日志、本地加密备份（`MainWindow.xaml.cs:2620` → `CreateLocalBackupAsync`）。
* **双内核离线编辑器**：TipTap 2 富文本（待办规范化、局部/全局字体、查找替换、图片光标条、行处理工具）与 CodeMirror 6 Markdown（行内预览/分屏/阅读三视图、KaTeX、Mermaid、双链自动补全、扩展语法：脚注/自定义标题 ID/定义列表/150+ 离线 Emoji/代码块复制头）。
* **固定视觉行号**：富文本（`richLineNumbers.ts`）与 Markdown（`mdVisualLineNumbers.ts`，基于 `view.requestMeasure` 读写分离）均已实现逐视觉折行固定 `1, 2, 3...` 编号，导出 PDF 时自动隐藏。
* **双内核 Vim 引擎**：Markdown（`@replit/codemirror-vim` 扩展）与富文本（`richVimEngine.ts`）均支持 `:行号` 跳转、全角冒号 `：`、数字次数、文本对象、寄存器、标记、跳转历史、宏、查找替换与宿主多标签 Ex 命令联动。
* **多标签、PDF 导出与迁移同步**：多标签栏（`Ctrl+W`/`Ctrl+Tab`/右键菜单）、WebView2 原生 `PrintToPdfAsync` 导出、4 条导入路径的 SHA-256 严格判重与多编码识别、4 种 E2EE 同步策略与墓碑防复活。

### 4.2 Phase 0 原始差距台账（`GAP-01` ~ `GAP-07`）当前闭环状态

| 编号 | 位置（`file:line`） | 当前状态 | 闭环说明 |
| :--- | :--- | :---: | :--- |
| `GAP-01` | `Services/GlobalHotKeyService.cs`、`MainWindow.xaml.cs` | **已闭环（`M1` / `ADR-003`）** | 已接入 `Comctl32` `SetWindowSubclass`（`uIdSubclass=4202`）系统全局热键与锁屏门控。 |
| `GAP-02` | `SqliteVaultRepository.cs`、`MainWindow.xaml.cs` | **已闭环（`M1` / `ADR-004`）** | 已接入进程内 `PeriodicTimer` 自动加密备份、隐藏暂存、先写验包后删轮转与设置 UI。 |
| `GAP-03` | `MainWindow.xaml.cs` | **已闭环（`M1` / `ADR-006`）** | `MinimizeToTray` 已接入托盘状态机；`ShowFloatingToolbar` 兼容冻结不删除。 |
| `GAP-04` | `Entities.cs`、`SchemaSql.cs:30` | **永久冻结（`M0` / `ADR-005`）** | `notes.title_pinyin` 永久保留小写标题列以保证零数据丢失兼容。 |
| `GAP-05` | `VimShortcutCatalog.cs`、`vimHelpers.ts`、`MainWindow.xaml.cs` | **已闭环（`M0` / `ADR-005`）** | 已剔除 `vim_set_rnu` 并过滤历史配置回弹，双内核全链路锁定固定视觉行号 `1, 2, 3...`。 |
| `GAP-06` | `tests/MKNote.Tests`、`src/MKNote.EditorWeb/tests` | **已闭环（`M0`–`M2.5` / `ADR-001`）** | 后端扩充至 **32 项 `[Fact]`**（含独立 `MKP2` 与 `.bak` 自愈），前端新增 **14 项 `node:test`**（共 **46 项**）；`MKNote.App` UI 与 `ImportLegacyDbAsync` 纳入 `v1.1.0` 增量。 |
| `GAP-07` | `README.md`、`docs/`、`AGENTS.md` | **已闭环（`M0`–`v1.0.1`）** | 全部架构文档、ADR、`README.md`、子目录契约与 `THIRD-PARTY-NOTICES.txt` 已同步至最新实盘基线。 |

---

## 5. 自动化测试覆盖盘点（事实清点，零虚构百分比）

* **已覆盖自动化测试（共 46 项）**：
  * 后端 `tests/MKNote.Tests/CoreAndStorageTests.cs`：**32 项 `[Fact]`**（覆盖 `Core`、`Security`（含独立 `MKP2` 与 `.bak` 掉电自愈）、`Storage`（含 `BoundedSearchCache`、明文拒绝、同毫秒 `.mkr`、自动备份、流式媒体、`sync_baselines`）、`Sync`（含 `MKSP` 硬拒、重定向拦截免重试、TOFU、三向同步、WebDAV `412`/弱 ETag/`If-None-Match: *`）、`Migration`）。
  * 前端 `src/MKNote.EditorWeb/tests/editorCore.test.ts`：**14 项 `it()`**（覆盖 `htmlSanitizer` 排版 CSS 白名单与绕过拦截、`vimHelpers` 固定行号/Ex 跳转/`+`/`*` 寄存器/`DeferredNoteEmitter` 防跨笔记覆写、`mdExtendedSyntax`、`emojiCatalog`、`wordCount`、`hostBridge` 守卫）。
* **零自动化测试文件（纳入 `v1.1.0`/`v1.2.0` 与 `MAN-01..08`）**：
  * `src/MKNote.App/**/*.cs`（18 个 C# 文件，经 Release x64 0 警告编译验证，运行时交互归入 `MAN-01..08`）
  * `src/MKNote.EditorWeb/src/` 中 7 个强 DOM 控制器模块（`main.ts`、`rich/*`、`markdown/{markdownEditor,mdVisualLineNumbers}.ts`、`graph/graphView.ts`）

---

## 6. 工作区未跟踪/本地目录说明（不纳入 Git 交付）

以下目录/文件位于本地工作区且已被 `.gitignore` 忽略或未跟踪，属于本地构建/样本/参考资料，不纳入源码基线：
* `dist/`（发布输出与 Inno Setup 安装包）、`src/MKNote.App/Assets/EditorWeb/`（Vite 构建产物）、`src/MKNote.EditorWeb/node_modules/`、`bin/`/`obj/`
* `Import_content/`（本地测试样本）、`.memsearch/`（本地索引缓存）
* 根目录外部参考资料（`Vim Cheat Sheet.html`、`Vim Cheat Sheet_files/`、`Markdown 语法速查表 _ Markdown 教程.pdf`、`MKNote_Next_开发审计报告.md`）

---

## 7. EGM 全周期治理状态

* [x] 完成 EGM Mode B 全 13 阶段正式治理与 `M0 + M1 + M2 + M2.5 + v1.0.1` 受控交付（详见 [PROJECT-STATUS.md](../PROJECT-STATUS.md)）。
