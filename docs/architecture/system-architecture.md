# MKNote Next — 系统总体架构文档（EGM Phase 3）

* **治理阶段**：EGM Mode B — **现行正式技术架构（已同步 `M0 + M1 + M2 + M2.5 + v1.0.1` 全量实装）**
* **权威源声明（`OQ-008` / `REQ-QA-04` / `GAP-07`）**：`docs/architecture/` 目录确立为项目长期唯一工程架构真相源（取代已冻结的历史开发规格书 `docs/MKNote_Next_Development_Spec.md`），并与根目录 `README.md` 同步对齐。
* **基线提交**：`main @ db58fed` + `M0`–`M2.5` + `v1.0.1` 收口
* **关联文档**：[security-architecture.md](./security-architecture.md)、[data-and-storage-architecture.md](./data-and-storage-architecture.md)、[editor-and-bridge-architecture.md](./editor-and-bridge-architecture.md)、[docs/SITEMAP.md](../SITEMAP.md)
* **技术选型基线复核**：维持 WinUI 3 + WebView2 离线双内核基线（`DEC-05`）与 SQLCipher 单库加密基线（`DEC-06`）。
* **编制日期**：2026-12-14

---

## 1. 架构风格与设计原则

**MKNote Next** 采用**单进程本地优先桌面分层架构（Local-First Layered Desktop Architecture）**，由原生 WinUI 3 宿主与嵌入式离线 WebView2 双内核渲染视图协同构成。核心架构遵循五项硬性原则：

1. **单向无环分层（Strict Acyclic DAG）**：高层依赖低层，`MKNote.Core` 保持零外部 NuGet 依赖，严禁反向引用或循环依赖。
2. **静态加密与离线默认（Encrypted-at-Rest & Offline-by-Default）**：磁盘零明文、前端零外链；除用户显式配置的 E2EE 同步外不产生任何网络流量。
3. **向后兼容零数据丢失（Zero-Data-Loss Invariant）**：数据库列结构、密钥信封魔数与 E2EE 同步信封永久向下兼容既有用户库。
4. **原生能力与 Web 排版解耦**：加密、存储、同步、迁移、窗口管理、系统托盘与生物识别全部收口于 .NET 10 原生层；富文本/Markdown/公式/图表/图谱交互收口于离线 TypeScript 前端，通过受限 JSON 消息总线通信。
5. **便携与安装双态统一**：同一套二进制既可经 Inno Setup 6 安装至本机（默认 DPAPI 保护），亦可作为绿色便携目录运行于 U 盘（支持 `MKVP` 与 `MKP2` 便携信封），不污染宿主机计划任务。

---

## 2. 系统分层拓扑（C4 容器与组件视图）

```mermaid
flowchart TB
    subgraph WindowsDesktop["Windows 10/11 x64 本地桌面进程"]
        subgraph NativeHost["原生桌面宿主层 (src/MKNote.App)"]
            UI["WinUI 3 界面<br/>MainWindow / 多标签 / 指南 / 便签 / App.SyncLock"]
            SysSvc["系统集成服务<br/>Tray(4201) / GlobalHotKey(4202) / Win32 / Hello / ScreenCapture / Font"]
            Bridge["WebView2 沙箱与 JSON-RPC 桥接<br/>精确双域 appassets & vault.mknote.local (Deferral)"]
        end

        subgraph WebSandbox["离线 WebView2 渲染沙箱 (src/MKNote.EditorWeb)"]
            Rich["TipTap 2 富文本内核<br/>richEditor / richVimEngine / richLineNumbers"]
            Md["CodeMirror 6 Markdown 内核<br/>Vim / mdVisualLineNumbers / mdExtendedSyntax"]
            Viz["离线可视化与公式<br/>KaTeX / Mermaid / Knowledge Graph"]
        end

        subgraph DomainServices["原生领域服务层 (.NET 10)"]
            Migration["MKNote.Migration<br/>SFDS/MD/HTML/DB 导入导出 & SHA-256 判重"]
            Sync["MKNote.Sync<br/>MKS2/MKSE 端到端加密同步引擎"]
            Storage["MKNote.Storage<br/>SQLCipher / BoundedSearchCache / 崩溃恢复 / 自动备份"]
            Security["MKNote.Security<br/>MKVK/MKVP/MKP2 信封 / AES-256-GCM / PBKDF2"]
            Core["MKNote.Core<br/>实体 / 接口 / 三语 / MD 分析 / 模板 / 目录"]
        end
    end

    subgraph LocalFiles["本地加密文件布局 (Vault Root)"]
        VaultKey["vault.key<br/>(MKVK / MKVP / MKP2)"]
        VaultDb["vault.db<br/>(SQLCipher AES-256)"]
        RevDb["revisions.db<br/>(SQLCipher 历史快照)"]
        CrashWal["recovery/*.mkr<br/>(MKB1 加密预写日志)"]
    end

    subgraph OptionalRemote["可选自托管远端 (仅存密文)"]
        WebDav["用户私有 WebDAV / 本地同步目录<br/>meta/manifest.mke + 加密对象"]
    end

    UI --> Bridge
    UI --> SysSvc
    Bridge <-->|"PostWebMessageAsJson"| Rich
    Bridge <-->|"PostWebMessageAsJson"| Md
    Bridge <-->|"PostWebMessageAsJson"| Viz
    UI --> Migration
    UI --> Sync
    UI --> Storage
    Migration --> Storage
    Migration --> Core
    Sync --> Security
    Sync --> Core
    Storage --> Security
    Storage --> Core
    Security --> Core
    Storage <--> VaultDb
    Storage <--> RevDb
    Storage <--> CrashWal
    Security <--> VaultKey
    Sync -.->|"仅用户触发 E2EE 同步"| WebDav
```

---

## 3. 模块职责与依赖矩阵

| 模块 | 路径 | 直接内部依赖 | 职责边界 |
| :--- | :--- | :--- | :--- |
| **Core** | `src/MKNote.Core` | 无 | 纯领域模型、仓储接口 `IVaultRepository`、中英日三语字典、Markdown 静态分析、内置模板、快捷键守卫与指南目录 |
| **Security** | `src/MKNote.Security` | `Core` | 256 位主密钥生命周期、三态密钥信封、单篇笔记/附件/崩溃日志 AES-256-GCM 加解密、应用锁口令校验 |
| **Storage** | `src/MKNote.Storage` | `Core`, `Security` | SQLCipher 整库持久化、内存解密缓存精确子串检索（`notes_fts` 仅写不读）、去重加密媒体池、墓碑表、历史版本库、崩溃恢复、本地备份 |
| **Sync** | `src/MKNote.Sync` | `Core`, `Security` | 端到端加密同步协议（`MKS2`/`MKSE`，关闭 E2EE 时 `MKSP`）、增量清单、四策略调度、冲突副本保留、WebDAV/本地目录传输 |
| **Migration** | `src/MKNote.Migration` | `Core`, `Storage` | 历史 `.mknote`（SFDS）逆向解析、多编码检测、`.md`/`.html`/本地 `.db` 导入与 `.md`/`.html` 导出及全路径 SHA-256 严格判重 |
| **App** | `src/MKNote.App` | `Core`, `Security`, `Storage`, `Sync`, `Migration` | WinUI 3 宿主界面、单实例互斥、多标签、PDF 导出、WebView2 沙箱、系统托盘/截屏/Windows Hello/桌面便签 |
| **EditorWeb** | `src/MKNote.EditorWeb` | 无 C# 依赖（构建输出至 `App/Assets/EditorWeb`） | 离线双内核编辑器、双内核 Vim、固定视觉行号、扩展语法、离线 Emoji 与知识图谱 |

---

## 4. 部署与运行形态

### 4.1 支持的两种运行形态
1. **标准安装形态（Inno Setup 6，`installer/MKNoteNext.iss`）**：
   * 自包含发布 `.NET 10 + Windows App SDK 1.8`（`win-x64`），免预装 .NET 运行时（仅需系统内置 Evergreen WebView2 Runtime；旧版 Windows 10 缺失风险见 `RISK-011` 与 `UNV-05`）。
   * 支持按当前用户无管理员权限安装（`PrivilegesRequired=lowest`），知识库默认位于 `%LOCALAPPDATA%\MKNoteNext\Vault`，密钥信封默认采用 `MKVK`（DPAPI 当前用户绑定）。
2. **便携运行形态（U 盘 / 移动目录）**：
   * 当程序目录存在 `portable.flag` 或 `<AppDir>\Data` 子目录时启用便携模式，知识库位于 `<AppDir>\Data`，密钥信封支持 `MKVP`（免口令便携）与 `MKP2`（用户主口令强加密便携，支持原地无损切换）。崩溃日志、同步日志（`App.ResolveLogDirectory()`）、WebView2 缓存与自动备份暂存目录全部收口至 `<AppDir>\Data`，且启动加载与设置保存全程跳过宿主机 `HKCU\...\Run` 自启注册表。

### 4.2 明确标注不适用的架构维度（Honest N/A Declarations）

> 遵循 EGM Phase 3 诚实性规范，对本单机本地优先桌面应用不适用的服务端/云原生维度显式声明 **`N/A`**，不虚构无关基础设施：

| 架构维度 | 适用性 | 说明 |
| :--- | :---: | :--- |
| **容器化 / 编排（Docker / Kubernetes）** | `N/A` | 本项目为 Windows 原生 WinUI 3 桌面客户端，不构建或部署容器镜像 |
| **中心化后端 API / 微服务网格 / 消息队列** | `N/A` | 无中心化服务器、无云端数据库、无账号鉴权中心；同步仅作为客户端直连用户自托管 WebDAV 或本地目录 |
| **多租户隔离 / 水平分片 / CDN 分发** | `N/A` | 单机单用户本地加密库；前端资源 100% 离线随安装包内嵌，严禁使用 CDN |
| **服务端 APM / 遥测埋点平台** | `N/A` | 强隐私离线应用，零遥测数据上报；运行时诊断通过本地状态栏显性提示与本地受控错误反馈闭环 |

---

## 5. 可观测性、异常处理与已落地演进（`Accepted`）

* **已落地运行保障机制**：
  * `doc.contentChanged`（240ms 防抖，`DeferredNoteEmitter` 静态捕获 `noteId`）落库前先行写入 `MKB1` 加密 `.mkr` 预写日志（唯一 GUID `.tmp` + `ZeroMemory`），异常退出重启时按毫秒精度校验 `rec.SavedAtUtc > note.UpdatedAt` 防止旧草稿回滚。
  * 后台自动同步与手动同步统一由进程级 `App.SyncLock` 串行协调，异常显性输出至状态栏与 `sync.log`，禁止静默吞异常（`REQ-SYNC-04`）；`App.OnLaunched` 捕获初始化异常展示故障指引窗并干净释放单实例互斥锁。
* **核验基线现状**：`UNV-01`（9 NuGet + 298 npm 许可与 `THIRD-PARTY-NOTICES.txt`）与 `UNV-02`（46/46 全量测试 + 0 警告编译）均已 **`Verified (Passed)`**；`UNV-03`（真机中文 IME/UIPI）与 `UNV-04`（长文档行号帧耗时）归入真机验收项。
* **已获批并落地执行的架构决策记录（`Accepted` ADR 清单）**：
  * [ADR-001](../adr/ADR-001-editorweb-zero-dep-testing.md)（`M0` / `Accepted`）：前端 `EditorWeb` 零依赖离线自动化回归测试基座（14 项 `node:test`）。
  * [ADR-002](../adr/ADR-002-ime-tsf-focus-and-uipi-hardening.md)（`M0` / `Accepted`）：WinUI 3 ↔ WebView2 IME/TSF 焦点协调（新增 `editor.focus`）与安装包 `runasoriginaluser`。
  * [ADR-003](../adr/ADR-003-win32-global-hotkey-subclassing.md)（`M1` / `Accepted`）：基于 `Comctl32` `SetWindowSubclass`（`uIdSubclass=4202`）的 Win32 全局热键与锁屏门控。
  * [ADR-004](../adr/ADR-004-in-process-auto-backup-rotation.md)（`M1` / `Accepted`）：进程内 `PeriodicTimer` 自动备份、先写验包后删轮转与设置 UI。
  * [ADR-005](../adr/ADR-005-schema-backward-compat-and-line-number-policy.md)（`M0` / `Accepted`）：`notes.title_pinyin` 永久兼容冻结与全链路固定视觉行号（零相对行号）。
  * [ADR-006](../adr/ADR-006-minimize-to-tray-and-floating-toolbar.md)（`M1` / `Accepted`）：`MinimizeToTray` 托盘最小化协同状态机与 `ShowFloatingToolbar` 兼容冻结。
  * [ADR-007](../adr/ADR-007-security-hardening-xss-e2ee-webdav.md)（`M0`–`M2.5` / `Accepted`）：安全与零数据丢失全面加固（XSS/CSS 白名单/CSP、精确双域 + 锁屏 `403`、`MKSP` 硬拒、WebDAV 重定向/TOFU/弱 ETag/`If-Match`/`If-None-Match: *`、`.mkr` 毫秒防回滚、`.bak` 掉电自愈与锁屏清 DOM/缓存）。
