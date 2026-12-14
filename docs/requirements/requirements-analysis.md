# MKNote Next — 需求分析文档（EGM Phase 1）

* **治理阶段**：EGM Mode B — **Phase 1（需求分析与边界收敛）**
* **基线提交**：`main @ db58fed`
* **参考基线**：[docs/SITEMAP.md](../SITEMAP.md)、[docs/MKNote_Next_Development_Spec.md](../MKNote_Next_Development_Spec.md)
* **编制日期**：2026-12-14
* **状态说明**：
  * `Confirmed`：已在当前代码库实证落地并经用户确认的基线需求。
  * `Proposed`：基于 Phase 0 差距盘点（`GAP-01` ~ `GAP-07`）与真实运行痛点提出的**待审提案**；未经用户显式批准，不得进入编码实施。

---

## 1. 产品定位与范围边界

### 1.1 产品愿景
**MKNote Next** 是一款面向 Windows 10/11（x64）的**本地优先（Local-First）、磁盘零明文、离线可控**的个人与专业知识库桌面应用。系统以单库 SQLCipher AES-256 加密存储为底座，提供富文本（TipTap 2）与 Markdown（CodeMirror 6）双内核无缝写作体验，支持双内核 Vim 键位、端到端加密（E2EE）自托管同步及历史加密归档的无损迁移。

### 1.2 范围边界（In-Scope vs. Out-of-Scope）

| 类别 | 明确纳入（In-Scope） | 明确排除（Out-of-Scope） |
| :--- | :--- | :--- |
| **运行平台** | Windows 10 (19041+) / Windows 11 x64（安装版与 U 盘便携版） | macOS / Linux / iOS / Android 原生客户端（当前主版本不覆盖） |
| **存储与安全** | SQLCipher 整库加密、AES-256-GCM 单篇/附件/崩溃日志加密、DPAPI 与便携强口令密钥信封 | 托管型云端明文数据库、第三方账号强绑定、远端服务器可解密的同步服务 |
| **网络策略** | 编辑器 WebView2 强离线零外链；仅用户主动配置的 WebDAV / 本地目录 E2EE 同步允许网络通信 | 编辑器内远程脚本/外链图床加载、静默遥测/埋点、自动云端索引 |
| **协作模式** | 单用户多设备端到端加密同步（含版本快照与墓碑防复活） | 多人实时协同编辑（CRDT/OT 在线多人协作）、公共网页发布平台 |
| **数据兼容** | 历史 `.mknote`（SFDS 归档）、`.md` / `.html` / 本地 `.db` 导入与 `.md`/`.html` 导出，含 SHA-256 严格判重 | 破坏既有 `vault.db` 字段或破坏 `MKVK`/`MKVP`/`MKP2` 密钥兼容性的非平滑变更 |

---

## 2. 目标用户画像与核心场景

| 用户画像 | 典型特征 | 核心诉求 |
| :--- | :--- | :--- |
| **P1：高隐私知识工作者** | 研发工程师、研究员、法务/财务人员；处理敏感笔记、账号记录、技术资料 | 磁盘零明文落盘；离线完全可用；支持应用锁与单篇二次加密；U 盘便携携带不留痕迹 |
| **P2：双模态长文档作者** | 同时需要 Markdown（技术文档、公式、流程图）与富文本（剪藏、图文排版、中文小说/长稿） | 同一知识库内自由切换双内核；固定视觉行号辅助审校；一键 PDF 导出与多标签并行对照 |
| **P3：高频键盘流 / Vim 用户** | 习惯模态编辑与命令模式跳转，反感频繁伸手碰鼠标 | Markdown 与富文本统一 Vim 键位、`:行号` 直达、Ex 命令多标签联动与内置快捷键速查 |
| **P4：老版本迁移与多端自托管用户** | 持有历史 `.mknote` 加密归档或海量本地文档，使用私有 NAS / WebDAV 同步 | 零丢失迁移历史中文文档；重复文件自动识别拦截；自托管 WebDAV 端到端加密且不泄漏明文 |

---

## 3. 功能需求清单（按领域编目）

> 每个需求分配全局唯一 ID（`REQ-<DOMAIN>-<NN>`），并与 [feature-list.md](./feature-list.md) 及 [open-questions.md](./open-questions.md) 保持双向可追溯。

### 3.1 安全、加密与沙箱（`REQ-SEC`）

| 需求 ID | 需求描述 | 状态 | 备注 / 关联问题 |
| :--- | :--- | :---: | :--- |
| `REQ-SEC-01` | **整库加密存储**：笔记正文、标题、分类、标签、全文索引、应用设置与媒体元数据必须存储于 SQLCipher AES-256 加密数据库 `vault.db`，禁止磁盘出现明文笔记内容。 | `Confirmed` | 已通过 `CoreAndStorageTests` 磁盘零明文断言验证 |
| `REQ-SEC-02` | **分级密钥信封体系**：支持本机 DPAPI（`MKVK`）、便携免口令（`MKVP`）与便携强口令（`MKP2`，PBKDF2-SHA512 310,000 次迭代 + `MKB1` AES-256-GCM）三种模式，并支持 `MKVP` ↔ `MKP2` 原位无损重封装，不得重新加密整个数据库或丢失数据。 | `Confirmed` | 详见 `VaultKeyManager.cs`；`CoreAndStorageTests.cs:704-737` 已有基础覆盖，需拆独立 `[Fact]` 与补齐损坏截断边界（见 `REQ-QA-02`） |
| `REQ-SEC-03` | **单篇笔记与附件独立加密**：支持对单篇敏感笔记使用独立口令执行 `MKN2`（PBKDF2-SHA512 310,000 次 + AES-256-GCM）二次加密（查看前解锁、支持清除锁）；全部图片与附件以内容 SHA-256 去重后经主密钥 `MKB1`（AES-256-GCM）封装入库。 | `Confirmed` | `NoteCryptoService.cs` + `media_blobs` |
| `REQ-SEC-04` | **应用锁与生物识别解锁**：支持独立应用锁口令（PBKDF2-SHA512 310,000 次 + 常量时间比对）、空闲超时锁定、最小化锁定及 Windows Hello 系统级生物识别解锁。 | `Confirmed` | `MainWindow.xaml.cs` + `WindowsHelloHelper.cs` |
| `REQ-SEC-05` | **WebView2 强离线沙箱**：所有静态前端资源仅通过虚拟主机 `https://appassets.mknote.local` 加载，附件通过 `https://vault.mknote.local/attachments/{sha256}` 内存解密流供给；拦截非 `*.mknote.local` 的外部 `http`/`https` 请求并返回 `403 Offline Blocked`。 | `Confirmed` | `MainWindow.xaml.cs:433,458-489` |
| `REQ-SEC-06` | **WebView2 权限最小化控制**：拦截 `CoreWebView2.PermissionRequested`，仅对内部主机 `appassets.mknote.local` 的 `ClipboardRead` 权限静默放行，拒绝其他所有权限弹窗（相机、麦克风、地理位置、外部剪贴板等），杜绝非预期浏览器权限提示。 | `Confirmed` | `MainWindow.xaml.cs:435-445`（`M0` 建议补充 `https` 协议校验） |
| `REQ-SEC-07` | **WebDAV 自签证书私网限定**：允许用户为私有局域网 WebDAV 开启自签 TLS 证书，但必须在代码层硬性限定仅对私网/回环/链路本地主机生效（`IsPrivateLanHost`），禁止对公网域名关闭证书校验。 | `Confirmed` | `SyncTransports.cs`（`M1` 计划增强防跨源重定向泄漏与指纹固定） |

### 3.2 本地存储、检索与数据保护（`REQ-STOR`）

| 需求 ID | 需求描述 | 状态 | 备注 / 关联问题 |
| :--- | :--- | :---: | :--- |
| `REQ-STOR-01` | **无限级树形分类与笔记组织**：支持多级嵌套分类（增删改、重命名、层级调整）、笔记置顶、收藏、批量移动/复制，列表按置顶优先与更新时间降序排列。 | `Confirmed` | `SqliteVaultRepository.cs` |
| `REQ-STOR-02` | **全库精确子串检索与多维筛选**：基于内存解密缓存（`_searchContentCache`）并行执行全量精确子串匹配，保障单字 CJK、短词及纯标点符号零漏检，支持按标签、分类与收藏组合筛选（注：`notes_fts` 当前仅同步维护、未用于查询）。 | `Confirmed` | `SqliteVaultRepository.cs:410-469,1310-1392` |
| `REQ-STOR-03` | **回收站与墓碑事务机制**：删除笔记进入回收站并支持批量恢复与彻底清除；彻底删除写入同步墓碑表（`sync_tombstones`，保留 90 天窗口）防止多端同步复活。 | `Confirmed` | `SchemaSql.cs`、`EncryptedSyncService.cs:61` |
| `REQ-STOR-04` | **版本快照与防崩溃预写日志**：正文保存时经 Brotli+`MKB1` 加密写入 `revisions.db` 并支持回滚；每次 `doc.contentChanged`（240ms 防抖）落库前原子写入加密 `.mkr` 预写日志（单篇独立加密笔记跳过），重启后自动回放写回并生成 `crash_recovery` 快照与状态栏提示。 | `Confirmed` | `SqliteVaultRepository.cs:1558-1625`、`MainWindow.xaml.cs:199-207` |
| `REQ-STOR-05` | **手动加密本地备份**：支持用户一键生成包含 `vault.db` 与密钥信封的本地加密备份快照至默认或自定义目录。 | `Confirmed` | `MainWindow.xaml.cs:2620` |
| `REQ-STOR-06` | **定时自动备份与保留份数轮转**：按 `AppSettings` 已定义的 `EnableAutoBackup`、`AutoBackupIntervalHours`、`MaxBackupCount` 实现后台定时备份与超额旧备份清理（或显式废弃对应冗余字段）。 | `Proposed` | 对应 `GAP-02` / `OQ-002` |
| `REQ-STOR-07` | **中文标题拼音检索与排序策略决策**：明确 `notes.title_pinyin` 列的演进方向——保持为仅兼容旧库的 lowercase 占位列，或引入真实拼音转换支持首字母/全拼检索与排序。 | `Proposed` | 对应 `GAP-04` / `OQ-004`；**硬约束：禁止删除或重命名该列** |

### 3.3 双内核编辑与渲染（`REQ-EDIT`）

| 需求 ID | 需求描述 | 状态 | 备注 / 关联问题 |
| :--- | :--- | :---: | :--- |
| `REQ-EDIT-01` | **富文本编辑器（TipTap 2）**：支持所见即所得排版（标题、列表、任务列表规范化、表格、代码块、高亮、引用、对齐、颜色、局部/全局字体与字号、查找替换、行处理工具、粘贴图片入加密池及图片对齐工具条）。 | `Confirmed` | `src/rich/richEditor.ts` |
| `REQ-EDIT-02` | **Markdown 编辑器（CodeMirror 6）**：支持实时预览（Live Preview）、左右分屏预览与纯阅读模式三态切换；离线渲染 KaTeX 数学公式与 Mermaid 图表；支持斜杠 `/` 命令菜单与浮动工具栏。 | `Confirmed` | `markdownEditor.ts` |
| `REQ-EDIT-03` | **Markdown 完整基础与扩展语法**：支持 GFM 表格、任务列表、删除线、围栏代码块（带语言标签与一键复制）、脚注（`[^id]` 双向跳转）、自定义标题 ID（`{#custom-id}` 及大纲自动剥离）、定义列表（`<dl>`）以及 150+ 离线 Emoji 短代码（`:shortcode:` 自动补全与渲染）。 | `Confirmed` | `mdExtendedSyntax.ts`、`emojiCatalog.ts`、`MarkdownAnalyzer.cs` |
| `REQ-EDIT-04` | **固定视觉行号系统**：富文本与 Markdown（编辑态与阅读态）均支持全局开关控制的固定视觉行号，按页面实际折行从 `1, 2, 3...` 顺序编号；**禁止随光标移动产生相对行号跳变**；导出 PDF 与打印时自动隐藏。 | `Confirmed` | `richLineNumbers.ts`、`mdVisualLineNumbers.ts` |
| `REQ-EDIT-05` | **双向链接、大纲与知识图谱**：支持 `[[笔记标题]]` 双向链接自动补全、反向链接面板、实时标题大纲跳转以及交互式本地知识图谱可视化。 | `Confirmed` | `graphView.ts`、`MarkdownAnalyzer.cs` |
| `REQ-EDIT-06` | **内置笔记模板与字数统计**：内置多套中英日三语结构化笔记模板；实时统计中日英混合字数、字符数、段落数、行数与选区字数。 | `Confirmed` | `BuiltinTemplates.cs`、`MarkdownAnalyzer.cs` |
| `REQ-EDIT-07` | **主题与高对比度护眼背景**：支持浅色/深色/跟随系统主题及多款高对比度阅读底色预设（含文字对比度校验）。 | `Confirmed` | `BackgroundPreset.cs` |
| `REQ-EDIT-08` | **Markdown 语法与快捷键速查指南**：应用内提供完整的 Markdown 基础与扩展语法速查窗口（当前 31 项，含「扩展语法」分类），无需联网即可检索。 | `Confirmed` | `MarkdownShortcutCatalog.cs`、`MarkdownGuideWindow.xaml` |

### 3.4 双内核 Vim 编辑模式（`REQ-VIM`）

| 需求 ID | 需求描述 | 状态 | 备注 / 关联问题 |
| :--- | :--- | :---: | :--- |
| `REQ-VIM-01` | **Markdown 与富文本双内核 Vim 引擎**：Markdown 支持完整模态（含 Visual-Block），富文本自研 5 模式状态机（`normal`/`insert`/`visual`/`visual-line`/`replace`，`Ctrl+V` 回退为 `visual`）；均涵盖移动、数字次数前缀、操作符+动作组合、文本对象、寄存器（含系统剪贴板 `+` 安全挂载）、标记、跳转历史、宏录制与查找替换。 | `Confirmed` | `src/markdown/markdownEditor.ts`、`src/rich/richVimEngine.ts` |
| `REQ-VIM-02` | **Ex 命令行与 `:行号` 精准跳转**：支持英文 `:` 与中文全角 `：` 进入命令行，支持 `:N` / `Ngg` / `NG` 按当前固定视觉行号跳转，支持 `:w`、`:q`、`:wq`、`:set nu/nonu`、`:%s/a/b/g` 等常用 Ex 命令。 | `Confirmed` | `src/rich/richVimEngine.ts`、`src/markdown/markdownEditor.ts` |
| `REQ-VIM-03` | **宿主多标签与帮助联动**：Ex 命令 `:bn` / `:bp` / `:bd` / `:tabnew` / `:h [关键词]` 通过 WebView2 桥接直接驱动 WinUI 3 多标签栏与预过滤的 `VimShortcutsWindow`（75 项快捷键目录）。 | `Confirmed` | `MainWindow.xaml.cs`、`VimShortcutCatalog.cs` |
| `REQ-VIM-04` | **清理相对行号遗留引用**：移除 `VimShortcutCatalog.cs:118` 中已失效的 `vim_set_rnu` 说明、`MainWindow.xaml.cs:536-537` 对 `relativeLineNumbers` 的遗留读取，以及前端 `markdownEditor.ts`/`richVimEngine.ts`/`main.ts` 中 `:set rnu` 的假反馈残留，使代码、UI、帮助手册严格对齐「仅固定行号」策略。 | `Proposed` | 对应 `GAP-05` / `OQ-005` / `ADR-005` |

### 3.5 WinUI 3 桌面宿主与系统集成（`REQ-APP`）

| 需求 ID | 需求描述 | 状态 | 备注 / 关联问题 |
| :--- | :--- | :---: | :--- |
| `REQ-APP-01` | **单实例与三栏布局**：通过命名互斥量保障单实例运行（二次启动唤起主窗体）；初始窗口 `1380×860`，支持三栏宽度自由拖拽调节与折叠，并持久化三栏宽度。 | `Confirmed` | `App.xaml.cs`、`MainWindow.xaml.cs:89` |
| `REQ-APP-02` | **多标签编辑栏**：支持同时打开多篇笔记标签、点击切换、`Ctrl+W` 关闭、`Ctrl+Tab` 轮切、右键关闭当前/其他/全部标签，并与 Vim Ex 命令联动。 | `Confirmed` | `MainWindow.xaml.cs` |
| `REQ-APP-03` | **原生 PDF 导出**：通过 WebView2 `PrintToPdfAsync` 将当前富文本或 Markdown 笔记导出为排版保真的 PDF 文档（自动隐藏行号与编辑辅助控件）。 | `Confirmed` | `MainWindow.xaml.cs` |
| `REQ-APP-04` | **系统托盘、区域截屏与桌面便签**：支持关闭最小化到托盘（`CloseToTray`）、开机自启静默驻留、全屏/框选截图并直接插入加密媒体池、以及独立置顶桌面便签窗口（`StickyNoteWindow`）。 | `Confirmed` | `SystemTrayService.cs`、`ScreenCaptureService.cs`、`StickyNoteWindow.xaml.cs` |
| `REQ-APP-05` | **三语本地化与快捷键冲突守卫**：界面与文档内置简中/英文/日文三语切换；自定义快捷键前经 `ShortcutGuard` 校验，阻断系统保留键冲突。 | `Confirmed` | `Strings.cs`、`ShortcutGuard.cs` |
| `REQ-APP-06` | **Windows x64 独立安装包**：通过 Inno Setup 6 打包自包含 `.NET 10 + WinAppSDK 1.8` 运行时与前端离线资源，支持无管理员权限按用户安装。 | `Confirmed` | `installer/MKNoteNext.iss` |
| `REQ-APP-07` | **系统级全局热键决策与收敛**：决定是否将已声明但未接入的 `HotKeyShowHide`/`HotKeyNewNote`/`HotKeySearch` 与 `Win32Helper.RegisterHotKey` 接入主窗体消息循环，或移除死代码与未使用设置项。 | `Proposed` | 对应 `GAP-01` / `OQ-001` |
| `REQ-APP-08` | **未接入托盘/浮动条设置收敛**：决定是否为 `MinimizeToTray`、`ShowFloatingToolbar` 补齐运行时实现，或从 `AppSettings` 标记弃用并清理无用字段。 | `Proposed` | 对应 `GAP-03` / `OQ-003` |
| `REQ-APP-09` | **WinUI 3 ↔ WebView2 中文输入法（IME/TSF）焦点加固**：在 `BringToFront()`、截屏返回、模态弹窗关闭、`LoadNoteIntoEditorAsync()` 与 `Window.Activated` 路径上规范恢复 Win32/WebView2 焦点，避免间歇性 TSF 输入法失活。 | `Proposed` | 对应 `OQ-006`；源自用户实测反馈 |
| `REQ-APP-10` | **安装包首次启动降权防 UIPI 隔离**：在 `installer/MKNoteNext.iss:63` 的 `[Run]` 条目补充 `runasoriginaluser` 标志，避免提权安装后立即启动应用导致标准权限输入法受 UIPI 隔离。 | `Proposed` | 对应 `OQ-006` |

### 3.6 端到端加密同步（`REQ-SYNC`）

| 需求 ID | 需求描述 | 状态 | 备注 / 关联问题 |
| :--- | :--- | :---: | :--- |
| `REQ-SYNC-01` | **本地 E2EE 加密信封**：所有待同步笔记（单篇二次加密笔记默认不参与同步）与附件在离开本机前以 `MKS2`（1 次 PBKDF2-SHA512 210,000 次 + 按对象 HKDF-SHA256 + AES-256-GCM）加密，兼容读取旧版 `MKSE`（显式关闭 E2EE 时采用 `MKSP`），远端存放密文对象及 `meta/manifest.mke`、`meta/categories.mke`、`meta/tombstones.mke`、`meta/kdf.json`。 | `Confirmed` | `EncryptedSyncService.cs`（`M0` 安全加固将硬拒绝 E2EE 开启态下的 `MKSP` 降级） |
| `REQ-SYNC-02` | **多传输后端支持**：支持标准 WebDAV（HTTP/HTTPS）与本地/同步盘目录（`FolderSyncTransport`）两种零厂商锁定传输通道。 | `Confirmed` | `SyncTransports.cs` |
| `REQ-SYNC-03` | **四种同步策略与冲突保全**：支持 `Bidirectional`（双向增量+墓碑删）、`MergeKeepBoth`（双向保留两者、只增不删）、`LocalMaster`（本地单向镜像远端）、`RemoteMaster`（远端覆盖恢复本地）四种策略；双向并发修改冲突保留副本，并传播 90 天窗口墓碑防止已删笔记复活。 | `Confirmed` | `EncryptedSyncService.cs:42-61` |
| `REQ-SYNC-04` | **同步失败状态显性提示**：后台定时自动同步失败时向状态栏显性汇报异常原因，禁止静默吞掉同步错误。 | `Confirmed` | 已在前序审计修复并合入 `main` |
| `REQ-SYNC-05` | **同步端到端可观测性增强（可选）**：记录最近 N 次同步摘要日志（时间、策略、上传/下载/冲突/失败数）并在同步设置页可视化展示，便于用户排障。 | `Proposed` | 对应 `OQ-010`（`Deferred`，留待后续迭代评估） |

### 3.7 数据迁移、导入与导出（`REQ-MIG`）

| 需求 ID | 需求描述 | 状态 | 备注 / 关联问题 |
| :--- | :--- | :---: | :--- |
| `REQ-MIG-01` | **历史 `.mknote` 归档逆向恢复**：无损解析历史 SFDS 封装格式 `.mknote` 文件及内嵌资源，支持 UTF-8 / UTF-16LE（含无 BOM）/ GBK 等多编码自动识别，还原目录结构与中文正文。 | `Confirmed` | `MknotePackageReader.cs` |
| `REQ-MIG-02` | **多格式文档与旧库批量导入**：支持 `.md` 目录、`.html`/`.htm` 目录及本地 `.db` SQLite 旧笔记库导入至指定分类，自动解析标题、Frontmatter 与内嵌媒体。 | `Confirmed` | `VaultMigrationService.cs:71,547,665,785` |
| `REQ-MIG-03` | **SHA-256 内容严格判重**：全部 4 条导入路径（`.mknote`/`.md`/`.html`/`.db`）在落库前基于规范化内容计算 SHA-256 哈希与库内现有笔记逐一比对；发现完全一致文档时跳过导入并向用户明确提示重复数量/文件名。 | `Confirmed` | `VaultMigrationService.cs` + `CoreAndStorageTests.cs` |
| `REQ-MIG-04` | **多形态开放导出**：支持单篇、单分类及整库导出为标准 Markdown（`.md` + 同级 `assets/`）或独立 HTML（`.html` 内嵌 Data URI 图片），避免用户数据锁定。 | `Confirmed` | `VaultMigrationService.cs:146-375` |

### 3.8 工程质量与文档治理（`REQ-QA`）

| 需求 ID | 需求描述 | 状态 | 备注 / 关联问题 |
| :--- | :--- | :---: | :--- |
| `REQ-QA-01` | **编译零警告红线**：所有 C# 工程继承 `Directory.Build.props` 的 `TreatWarningsAsErrors=true` 与 `Nullable=enable`，TypeScript 保持严格类型检查零错误。 | `Confirmed` | `Directory.Build.props`、`tsconfig.json` |
| `REQ-QA-02` | **完善 `MKP2` 密钥信封独立单元测试**：将 `CoreAndStorageTests.cs:704-737` 附着在 WebDAV 测试尾部的 `MKP2` 断言拆分为独立 `[Fact]`，并补齐直建 `MKP2` 与损坏/截断 `vault.key` 拒绝不覆写边界用例。 | `Proposed` | 对应 `GAP-06` / `OQ-007` |
| `REQ-QA-03` | **建立前端 EditorWeb 零依赖自动化回归测试**：基于 Node 24 原生 `node:test` + 现有 `esbuild`（零新增 npm 依赖，详见 `ADR-001`），覆盖 `mdExtendedSyntax.ts`、`emojiCatalog.ts`、`wordCount.ts` 及抽离后的 Vim Ex/剪贴板寄存器/视觉行聚类纯逻辑，并补齐测试文件 TS 严检。 | `Proposed` | 对应 `GAP-06` / `OQ-007` / `ADR-001` |
| `REQ-QA-04` | **全仓库文档与规格书同步**：将近期已落地的固定视觉行号、双内核 Vim、Markdown 扩展语法、多标签、PDF 导出、`MKP2` 与 `PermissionRequested` 策略同步回写至 `README.md` 与架构/规格文档。 | `Proposed` | 对应 `GAP-07` / `OQ-008` |

---

## 4. 非功能需求（`REQ-NFR`）

| 需求 ID | 维度 | 具体指标与硬性约束 | 状态 |
| :--- | :--- | :--- | :---: |
| `REQ-NFR-01` | **静态安全（磁盘零明文）** | 对 `vault.db`、`revisions.db`、`.mkr` 预写日志、本地备份与远端同步对象执行二进制字节扫描，均不得出现用户笔记标题或正文的 UTF-8/UTF-16 明文片段；主密钥与口令派生缓冲区使用完毕后主动清零（`CryptographicOperations.ZeroMemory`）。 | `Confirmed` |
| `REQ-NFR-02` | **数据零丢失与向后兼容** | 任何升级、重构或缺陷修复**严禁**破坏既有 `vault.db` 表结构兼容性（不得删除/重命名已存在列）、**严禁**破坏 `MKVK`/`MKVP`/`MKP2`/`MKB1`/`MKN2` 及 `MKS2`/`MKSE` 信封解析能力、**严禁**重置用户配置或导致用户数据丢失。 | `Confirmed` |
| `REQ-NFR-03` | **强离线与零外部依赖** | 编辑器前端构建产物 100% 离线打包至 `Assets/EditorWeb`，不依赖任何 CDN 字体、图标、脚本或远端 API；断网环境下除用户主动触发的 WebDAV 同步外全部功能 100% 可用。 | `Confirmed` |
| `REQ-NFR-04` | **编辑与渲染性能** | 常规笔记（≤5 万字）切换加载、输入响应及固定视觉行号重算不得阻塞主线程 UI；CodeMirror 6 视觉行号测量必须通过 `view.requestMeasure` 严格读写分离，禁止在更新周期内同步触发强制布局回流。 | `Confirmed` |
| `REQ-NFR-05` | **构建与静态检查** | `MKNote.Core` 保持零外部 NuGet 依赖；全方案 C# 遵循单向分层无循环依赖、`TreatWarningsAsErrors=true`；前端构建 `tsc --noEmit` + `vite build` 零错误。 | `Confirmed` |
| `REQ-NFR-06` | **多语言与可用性** | 所有面向用户的 UI 文案、错误提示与指南均需通过 `Strings.cs` 提供中/英/日三语覆盖；核心编辑区与侧边栏提供明暗主题对比度保障与键盘可访问性。 | `Confirmed` |
| `REQ-NFR-07` | **可追溯工程治理** | EGM Mode B 文档（需求/调研/架构/ADR/审计/路线图）须与代码现状保持事实一致，禁止在仓库文档中出现未经验证的覆盖率百分比或未落地的「已完成」宣称，禁止引入第三方竞品品牌名称。 | `Confirmed` |

---

## 5. 需求基线统计摘要

| 类别 | `Confirmed`（已确认基线） | `Proposed`（待用户审定提案） | 合计 |
| :--- | :---: | :---: | :---: |
| `REQ-SEC`（安全与沙箱） | 7 | 0 | 7 |
| `REQ-STOR`（存储与检索） | 5 | 2 | 7 |
| `REQ-EDIT`（双内核编辑） | 8 | 0 | 8 |
| `REQ-VIM`（双内核 Vim） | 3 | 1 | 4 |
| `REQ-APP`（桌面宿主与系统） | 6 | 4 | 10 |
| `REQ-SYNC`（E2EE 同步） | 4 | 1 | 5 |
| `REQ-MIG`（迁移与导入导出） | 4 | 0 | 4 |
| `REQ-QA`（质量与文档） | 1 | 3 | 4 |
| `REQ-NFR`（非功能约束） | 7 | 0 | 7 |
| **总计** | **45** | **11** | **56** |

> 所有 11 项 `Proposed` 需求均已在 [open-questions.md](./open-questions.md) 中对应为具体待决事项（`OQ-001` ~ `OQ-010`），其中 `OQ-001` ~ `OQ-009` 已于 Phase 1–2 门禁获批收敛，`OQ-010`（`REQ-SYNC-05`）归类为 `Deferred` 留待后续迭代评估。
