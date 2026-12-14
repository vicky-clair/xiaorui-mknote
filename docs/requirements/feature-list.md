# MKNote Next — 功能清单与追踪矩阵（EGM Phase 1）

* **治理阶段**：EGM Mode B — **Phase 1（需求分析与边界收敛）**
* **基线提交**：`main @ db58fed`
* **关联文档**：[requirements-analysis.md](./requirements-analysis.md)、[open-questions.md](./open-questions.md)、[docs/SITEMAP.md](../SITEMAP.md)

## 字段定义说明

* **需求状态**：
  * `Confirmed`：已确认的基线能力/约束。
  * `Proposed`：待用户审批的提案（对应 `GAP-01` ~ `GAP-07` 及实测改进项）。
* **代码实证状态**（基于 `main @ db58fed` 直接核验）：
  * `Implemented`：已在源码中真实落地并接通端到端调用链。
  * `Partial`：部分能力已落地，但仍有配置项或分支未接通。
  * `Unimplemented`：仅存在模型/声明或尚无代码实现。
  * `Drift`：主流程已变更，存在少量文档/辅助代码残留不一致。
* **优先级**：`P0`（核心安全/数据完整性/不可回退底线）、`P1`（高价值主力功能与核心体验）、`P2`（增强优化与长期演进）。

---

## 1. 安全、加密与沙箱（`REQ-SEC`）

| 需求 ID | 功能名称 | 所属模块 | 需求状态 | 代码实证 | 优先级 | 验收标准 / 验证方式 |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `REQ-SEC-01` | SQLCipher AES-256 整库加密 | `Storage` / `Security` | `Confirmed` | `Implemented` | `P0` | `CoreAndStorageTests` 断言 `vault.db` 磁盘字节零明文 |
| `REQ-SEC-02` | 三态密钥信封（`MKVK`/`MKVP`/`MKP2`）与原位重封装 | `Security` / `App` | `Confirmed` | `Implemented` | `P0` | 支持本机/便携免口令/便携强口令切换，不重加密整库且数据零丢失 |
| `REQ-SEC-03` | 单篇笔记二次加密与附件 AES-256-GCM 池 | `Security` / `Storage` | `Confirmed` | `Implemented` | `P0` | `NoteCryptoService` 往返与错口令拒绝测试通过；附件按 SHA-256 去重加密 |
| `REQ-SEC-04` | 应用锁（口令/超时/最小化锁）与 Windows Hello | `Security` / `App` | `Confirmed` | `Implemented` | `P0` | 锁定后遮蔽主内容，支持 PBKDF2-SHA512 常量时间校验与系统生物识别解锁 |
| `REQ-SEC-05` | WebView2 虚拟主机映射与外网 `403` 拦截 | `App` | `Confirmed` | `Implemented` | `P0` | `MainWindow.xaml.cs:433,458` 拦截全部非 `*.mknote.local` HTTP/HTTPS 请求 |
| `REQ-SEC-06` | WebView2 `PermissionRequested` 最小权限策略 | `App` | `Confirmed` | `Implemented` | `P0` | `MainWindow.xaml.cs:435` 仅对 `appassets.mknote.local` 静默放行 `ClipboardRead`，其余拒绝 |
| `REQ-SEC-07` | WebDAV 自签 TLS 证书仅限私网局域网 | `Sync` | `Confirmed` | `Implemented` | `P0` | `WebDavSyncTransport.IsPrivateLanHost` 单元测试验证公网域名不可放行 |

---

## 2. 本地存储、检索与数据保护（`REQ-STOR`）

| 需求 ID | 功能名称 | 所属模块 | 需求状态 | 代码实证 | 优先级 | 验收标准 / 验证方式 |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `REQ-STOR-01` | 无限级树形分类与笔记组织（置顶/收藏/归档/批处理） | `Core` / `Storage` / `App` | `Confirmed` | `Implemented` | `P0` | 分类增删改移、笔记移动/复制与排序持久化均通过 `CoreAndStorageTests` |
| `REQ-STOR-02` | 内存解密缓存并行精确子串检索（`notes_fts` 仅写不读） | `Storage` | `Confirmed` | `Implemented` | `P0` | 中英文单字及标点符号精确检索测试通过 |
| `REQ-STOR-03` | 回收站批量恢复/清除与同步墓碑写入 | `Storage` / `Sync` | `Confirmed` | `Implemented` | `P0` | 彻底删除写入 `sync_tombstones`，多端同步后已删笔记不复活 |
| `REQ-STOR-04` | 加密历史快照（`revisions.db`）与 `.mkr` 防崩溃日志 | `Storage` / `Security` | `Confirmed` | `Implemented` | `P0` | `CoreAndStorageTests` 验证崩溃日志写入、加密与重启恢复 |
| `REQ-STOR-05` | 手动本地加密备份 | `Storage` / `App` | `Confirmed` | `Implemented` | `P1` | `MainWindow.xaml.cs:2620` 调用 `CreateLocalBackupAsync` 生成完整加密备份 |
| `REQ-STOR-06` | 定时自动备份与保留份数轮转（`GAP-02`） | `Core` / `Storage` / `App` | `Proposed` | `Partial` | `P1` | 待 `OQ-002` 拍板：接通后台定时器+轮转清理，或移除未消费设置字段 |
| `REQ-STOR-07` | `notes.title_pinyin` 拼音检索/排序演进（`GAP-04`） | `Core` / `Storage` | `Proposed` | `Drift` | `P2` | 待 `OQ-004` 拍板：保留为兼容列或接入真实拼音索引；严禁删改列名 |

---

## 3. 双内核编辑与渲染（`REQ-EDIT`）

| 需求 ID | 功能名称 | 所属模块 | 需求状态 | 代码实证 | 优先级 | 验收标准 / 验证方式 |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `REQ-EDIT-01` | TipTap 2 富文本编辑内核与图片/字体/行工具 | `EditorWeb` / `App` | `Confirmed` | `Implemented` | `P0` | 排版、待办规范化、查找替换、图片加密入库与光标条工作正常 |
| `REQ-EDIT-02` | CodeMirror 6 Markdown 三视图 + KaTeX + Mermaid | `EditorWeb` | `Confirmed` | `Implemented` | `P0` | 实时预览/分屏/阅读切换顺畅，公式与图表纯离线渲染无外链请求 |
| `REQ-EDIT-03` | Markdown 完整基础与扩展语法（脚注/标题ID/定义列表/Emoji/复制头） | `EditorWeb` / `Core` | `Confirmed` | `Implemented` | `P1` | 10 项扩展解析断言通过；大纲正确剥离 `{#custom-id}`；150+ 离线 Emoji 可补全 |
| `REQ-EDIT-04` | 双内核固定视觉行号（`1, 2, 3...` 不跳变，PDF 隐藏） | `EditorWeb` / `App` | `Confirmed` | `Implemented` | `P1` | 富文本与 Markdown 编辑/阅读态均按视觉折行顺序编号，点击不跳号，打印隐藏 |
| `REQ-EDIT-05` | `[[双链]]` 自动补全、反向链接、大纲与知识图谱 | `EditorWeb` / `Core` / `App` | `Confirmed` | `Implemented` | `P1` | `MarkdownAnalyzer` 双链/标题解析测试通过；图谱节点可交互跳转 |
| `REQ-EDIT-06` | 三语内置模板与中日英混合字数统计 | `Core` / `App` | `Confirmed` | `Implemented` | `P1` | `BuiltinTemplates` 与 `MarkdownAnalyzer` 字数统计测试通过 |
| `REQ-EDIT-07` | 明暗主题与高对比度护眼底色预设 | `Core` / `App` / `EditorWeb` | `Confirmed` | `Implemented` | `P2` | `BackgroundPreset` 对比度单元测试通过；前后端主题色同步切换 |
| `REQ-EDIT-08` | 内置 Markdown 语法与快捷键速查指南（31 项） | `Core` / `App` | `Confirmed` | `Implemented` | `P1` | `MarkdownGuideWindow` 完整展示基础、格式、结构、扩展语法与快捷键分类 |

---

## 4. 双内核 Vim 编辑模式（`REQ-VIM`）

| 需求 ID | 功能名称 | 所属模块 | 需求状态 | 代码实证 | 优先级 | 验收标准 / 验证方式 |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `REQ-VIM-01` | Markdown + 富文本双内核完整 Vim 引擎 | `EditorWeb` | `Confirmed` | `Implemented` | `P1` | 支持模态切换、数字次数、文本对象、寄存器（含安全挂载 `+`）、标记、宏与替换 |
| `REQ-VIM-02` | Ex 命令行与 `:行号` / 全角 `：` 精准跳转 | `EditorWeb` | `Confirmed` | `Implemented` | `P1` | `:N`、`Ngg`、`NG` 按视觉行号跳转准确；全角冒号 `：` 自动切换命令行 |
| `REQ-VIM-03` | Ex 命令联动多标签栏与 75 项 Vim 帮助窗 | `EditorWeb` / `App` / `Core` | `Confirmed` | `Implemented` | `P1` | `:bn`/`:bp`/`:bd`/`:tabnew`/`:h 关键词` 正常驱动宿主标签栏与预过滤帮助窗 |
| `REQ-VIM-04` | 清理相对行号遗留文案、桥接字段与前端 `:set rnu`（`GAP-05`） | `Core` / `App` / `EditorWeb` | `Proposed` | `Drift` | `P2` | 对应 `OQ-005`/`ADR-005`：清理 `VimShortcutCatalog.cs:118`、`MainWindow.xaml.cs:536-537` 及前端 3 处残留 |

---

## 5. WinUI 3 桌面宿主与系统集成（`REQ-APP`）

| 需求 ID | 功能名称 | 所属模块 | 需求状态 | 代码实证 | 优先级 | 验收标准 / 验证方式 |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `REQ-APP-01` | 单实例保护、自由拖拽三栏布局与窗口状态持久化 | `App` | `Confirmed` | `Implemented` | `P0` | 二次启动唤起既有窗口；三栏可自由调节并记忆宽度 |
| `REQ-APP-02` | 多标签编辑栏（`Ctrl+W`/`Ctrl+Tab`/右键菜单） | `App` | `Confirmed` | `Implemented` | `P1` | 多篇笔记并行打开、切换与关闭状态同步正确 |
| `REQ-APP-03` | WebView2 原生 PDF 导出 | `App` / `EditorWeb` | `Confirmed` | `Implemented` | `P1` | 输出可读 PDF，隐藏行号与编辑控件，保留公式/表格/图片排版 |
| `REQ-APP-04` | 系统托盘、开机自启、区域截屏与桌面便签 | `App` | `Confirmed` | `Implemented` | `P1` | `CloseToTray`、截屏入密池、`StickyNoteWindow` 置顶便签运行稳定 |
| `REQ-APP-05` | 简中/英/日三语本地化与 `ShortcutGuard` 冲突校验 | `Core` / `App` | `Confirmed` | `Implemented` | `P1` | `Strings` 与 `ShortcutGuard` 单元测试通过 |
| `REQ-APP-06` | Inno Setup 6 Windows x64 独立安装包 | `Installer` | `Confirmed` | `Implemented` | `P1` | 成功打包 `MKNoteNext_Setup_v1.0.0_x64.exe`，支持按用户静默/向导安装 |
| `REQ-APP-07` | 全局系统热键 `RegisterHotKey` 接入或清理（`GAP-01`） | `Core` / `App` | `Proposed` | `Unimplemented` | `P2` | 待 `OQ-001` 拍板：接入 Win32 消息循环并配单元测试，或删除无用声明 |
| `REQ-APP-08` | `MinimizeToTray` / `ShowFloatingToolbar` 补全或清理（`GAP-03`） | `Core` / `App` | `Proposed` | `Unimplemented` | `P2` | 待 `OQ-003` 拍板：补齐运行时逻辑，或标记弃用并清理冗余字段 |
| `REQ-APP-09` | WinUI 3 ↔ WebView2 中文输入法（IME/TSF）焦点加固 | `App` | `Proposed` | `Unimplemented` | `P1` | 待 `OQ-006` 拍板：激活/切回/弹窗关闭/截屏返回后中文输入法不失活 |
| `REQ-APP-10` | 安装包 `[Run]` 增补 `runasoriginaluser` 防 UIPI 隔离 | `Installer` | `Proposed` | `Unimplemented` | `P1` | 待 `OQ-006` 拍板：提权安装后立即启动不阻断标准权限输入法 |

---

## 6. 端到端加密同步（`REQ-SYNC`）

| 需求 ID | 功能名称 | 所属模块 | 需求状态 | 代码实证 | 优先级 | 验收标准 / 验证方式 |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `REQ-SYNC-01` | `MKS2` 端到端加密信封（兼容 `MKSE`）与加密清单 | `Sync` / `Security` | `Confirmed` | `Implemented` | `P0` | `CoreAndStorageTests` 验证加解密往返、错口令拒绝及远端无明文（`M0` 将硬拦截 `MKSP` 降级） |
| `REQ-SYNC-02` | WebDAV 与本地/同步盘目录双传输后端 | `Sync` | `Confirmed` | `Implemented` | `P1` | 支持标准 WebDAV 与文件夹目录同步，无厂商绑定 |
| `REQ-SYNC-03` | 四种同步策略（`Bidirectional`/`MergeKeepBoth`/`LocalMaster`/`RemoteMaster`）与 90 天墓碑 | `Sync` / `Storage` | `Confirmed` | `Implemented` | `P0` | `CoreAndStorageTests` 覆盖四种策略与删除墓碑传播 |
| `REQ-SYNC-04` | 自动同步异常显性状态提示 | `App` / `Sync` | `Confirmed` | `Implemented` | `P1` | 同步失败向状态栏显示明确错误信息，不静默吞异常 |
| `REQ-SYNC-05` | 最近 N 次同步摘要历史可视化 | `Sync` / `App` | `Proposed` | `Unimplemented` | `P2` | 对应 `OQ-010`（`Deferred`，留待后续迭代评估） |

---

## 7. 数据迁移、导入与导出（`REQ-MIG`）

| 需求 ID | 功能名称 | 所属模块 | 需求状态 | 代码实证 | 优先级 | 验收标准 / 验证方式 |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `REQ-MIG-01` | 历史 `.mknote`（SFDS）逆向解析与多编码识别 | `Migration` | `Confirmed` | `Implemented` | `P0` | `CoreAndStorageTests` 覆盖归档恢复与无 BOM UTF-16LE 识别 |
| `REQ-MIG-02` | `.md` / `.html` 目录与本地 `.db` 旧库批量导入 | `Migration` / `App` | `Confirmed` | `Implemented` | `P1` | 目录结构与内嵌图片正确导入至加密库 |
| `REQ-MIG-03` | 全部 4 条导入路径 SHA-256 严格内容判重与重复提示 | `Migration` / `App` | `Confirmed` | `Implemented` | `P0` | `CoreAndStorageTests` 验证重复文件被拦截不重复入库并汇报跳过计数 |
| `REQ-MIG-04` | 单篇 / 单分类 / 整库开放导出（`.md` + `assets/` / 独立 `.html`） | `Migration` / `App` | `Confirmed` | `Implemented` | `P1` | `CoreAndStorageTests` 验证三种范围导出产物完整无损 |

---

## 8. 工程质量、文档与非功能约束（`REQ-QA` & `REQ-NFR`）

| 需求 ID | 功能 / 约束名称 | 所属模块 | 需求状态 | 代码实证 | 优先级 | 验收标准 / 验证方式 |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `REQ-QA-01` | 全仓 C# 零警告（`TreatWarningsAsErrors=true`）与 TS 严检 | 全仓 | `Confirmed` | `Implemented` | `P0` | `dotnet build` 0 警告 0 错误；`tsc --noEmit` 0 错误 |
| `REQ-QA-02` | `VaultKeyManager` `MKP2` 独立 `[Fact]` 拆分与损坏/直建边界测试（`GAP-06`） | `Tests` / `Security` | `Proposed` | `Partial` | `P1` | 对应 `OQ-007`：从 `CoreAndStorageTests.cs:704-737` 独立拆分并补全截断与直建 `MKP2` 用例 |
| `REQ-QA-03` | `EditorWeb` 零依赖 Node 24 `node:test` 回归套件（`GAP-06`） | `EditorWeb` | `Proposed` | `Unimplemented` | `P1` | 对应 `OQ-007`/`ADR-001`：零新增依赖覆盖扩展语法、Emoji、字数与抽离纯逻辑 + `tsconfig.test.json` 严检 |
| `REQ-QA-04` | 同步 `README.md` 与规格书至当前功能基线（`GAP-07`） | `docs/` / 根目录 | `Proposed` | `Drift` | `P1` | 待 `OQ-008` 拍板：消除文档滞后，零第三方品牌词 |
| `REQ-NFR-01` | 静态安全：磁盘与远端零明文 + 敏感内存清零 | `Security` / `Storage` / `Sync` | `Confirmed` | `Implemented` | `P0` | 自动化字节扫描断言 + 代码审查验证 `ZeroMemory` |
| `REQ-NFR-02` | 数据零丢失与向后兼容红线 | 全仓 | `Confirmed` | `Implemented` | `P0` | 不删改既有 DB 列、不破坏密钥与同步信封格式、不重置用户设置 |
| `REQ-NFR-03` | 100% 离线打包与零外部网络资源依赖 | `EditorWeb` / `App` | `Confirmed` | `Implemented` | `P0` | 断网实测全功能可用；外链请求全部返回 `403` |
| `REQ-NFR-04` | 视觉行号异步读写分离与长文响应性能 | `EditorWeb` | `Confirmed` | `Implemented` | `P1` | CodeMirror 6 仅经 `view.requestMeasure` 测量，无同步布局异常 |
| `REQ-NFR-05` | 工程单向无环分层与 `Core` 零外部依赖 | 全仓 | `Confirmed` | `Implemented` | `P0` | `.csproj` 引用呈严格 DAG，`MKNote.Core` 可离线零恢复编译 |
| `REQ-NFR-06` | 中英日三语一致性与对比度/键盘可访问性 | `Core` / `App` / `EditorWeb` | `Confirmed` | `Implemented` | `P1` | 三语键值齐全，底色预设通过对比度测试 |
| `REQ-NFR-07` | EGM 事实治理与零竞品品牌名称约束 | `docs/` / 全仓 | `Confirmed` | `Implemented` | `P0` | 全仓正则检索零竞品品牌词；测试报告如实标注 `Passed/Failed/Blocked/Not Run` |
