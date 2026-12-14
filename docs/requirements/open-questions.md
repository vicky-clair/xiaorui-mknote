# MKNote Next — 待决问题与决策清单（EGM Phase 1）

* **治理阶段**：EGM Mode B — **Phase 1（需求分析与边界收敛）**
* **基线提交**：`main @ db58fed`
* **关联文档**：[requirements-analysis.md](./requirements-analysis.md)、[feature-list.md](./feature-list.md)、[docs/SITEMAP.md](../SITEMAP.md)
* **决议状态**：`OQ-001` ~ `OQ-009` 已经用户在 Phase 1 / Phase 2 门禁确认收敛（其中 `OQ-007` 经 Phase 2 `DEC-01` 比选并获用户批准，由原方案 A 修订收敛为方案 B 零依赖 `node:test`）；`OQ-010` 于 Phase 5 补齐以承接 `REQ-SYNC-05` 并标记 `Deferred`。

---

## 决策总览表

| 问题 ID | 关联需求 / 差距 | 核心议题 | 最终决议方案 | 决议状态 | 归属阶段 / ADR |
| :--- | :--- | :--- | :--- | :---: | :---: |
| `OQ-001` | `REQ-APP-07` / `GAP-01` | 全局系统热键（`Ctrl+Alt+M/N/F`）是否真实接入？ | 方案 A：接入 Win32 `SetWindowSubclass` 全局热键 | `Approved` | `M1` / `ADR-003` |
| `OQ-002` | `REQ-STOR-06` / `GAP-02` | 定时自动备份与保留份数轮转是否补齐实现？ | 方案 A：接入进程内 `PeriodicTimer` 与先写后删轮转 | `Approved` | `M1` / `ADR-004` |
| `OQ-003` | `REQ-APP-08` / `GAP-03` | 未消费的 `MinimizeToTray` / `ShowFloatingToolbar` 如何处置？ | 方案 B：`M1` 接入 `MinimizeToTray`，冻结 `ShowFloatingToolbar` 兼容 | `Approved` | `M1` / `ADR-006` |
| `OQ-004` | `REQ-STOR-07` / `GAP-04` | `notes.title_pinyin` 是否引入真实拼音检索与排序？ | 方案 A：永久冻结为向后兼容小写列，拼音留待后续 RFC | `Approved` | `Deferred` / `ADR-005` |
| `OQ-005` | `REQ-VIM-04` / `GAP-05` | 是否清理相对行号遗留文案（`:set rnu`）与桥接/前端残留？ | 方案 A：`M0` 彻底清理前后端相对行号残留 | `Approved` | `M0` / `ADR-005` |
| `OQ-006` | `REQ-APP-09,10` | 是否将 IME/TSF 焦点加固与安装包 `runasoriginaluser` 纳入 `M0`？ | 方案 A：纳入 `M0` 优先修复（新增 `editor.focus` 协议 + 双安装核验） | `Approved` | `M0` / `ADR-002` |
| `OQ-007` | `REQ-QA-02,03` / `GAP-06` | `MKP2` 独立测试与前端 `EditorWeb` 回归测试如何落地？ | **方案 B（经 Phase 2 `DEC-01` 获批收敛）**：拆独立 `MKP2` `[Fact]` + 零依赖 Node 24 `node:test` + `esbuild` | `Approved (Revised)` | `M0` / `ADR-001` |
| `OQ-008` | `REQ-QA-04` / `GAP-07` | `README.md` 与规格书何时同步？ | 方案 A：`M0` 同步 `README.md`，确立 `docs/architecture/` 为唯一架构真相源 | `Approved` | `M0` / `system-architecture.md` |
| `OQ-009` | `REQ-NFR-07` | EGM Phase 0~7 治理文档如何纳入 Git 版本控制？ | 方案 A：保持未提交直至用户显式批准后再统一提交 | `Approved` | 由用户决定 |
| `OQ-010` | `REQ-SYNC-05` | 是否在当前周期实现最近 N 次同步摘要历史可视化面板？ | 方案 B：当前周期暂缓，作为后续版本增强项留存 | `Deferred` | 后续迭代 |

---

## 逐项详细分析

### `OQ-001`：全局系统热键（`Ctrl+Alt+M/N/F`）接入还是清理？
* **关联**：`REQ-APP-07`、`GAP-01`
* **代码实证**：
  * `src/MKNote.Core/Models/Entities.cs:222-224` 声明了 `HotKeyShowHide`、`HotKeyNewNote`、`HotKeySearch`。
  * `src/MKNote.App/Services/Win32Helper.cs:29,33` 声明了 `RegisterHotKey` / `UnregisterHotKey` P/Invoke，但全库 **0 处调用**。
* **候选方案**：
  * **方案 A（推荐）**：保留配置项并在 `M1` 接入 Win32 `WM_HOTKEY` 窗口消息钩子（配合 `ShortcutGuard` 冲突检测与注册失败提示），使全局唤起/新建/搜索真正可用。
    * *优点*：兑现已存在的数据模型与桌面效率体验；无配置破坏。
    * *代价*：需处理 WinUI 3 `WndProc` 子类化与程序退出/设置变更时的热键注销。
  * **方案 B**：删除 `Win32Helper.cs` 中未使用的 P/Invoke 声明，并在 `Entities.cs` 将三个字段标注 `[Obsolete]`（保留 JSON 反序列化兼容性）。
    * *优点*：零额外复杂度，消除死代码。
    * *代价*：放弃系统级全局快捷键能力。
* **延期影响**：若推迟，用户修改配置（若暴露）或审阅源码时会继续发现声明与行为不一致。

---

### `OQ-002`：定时自动备份与保留份数轮转是否补齐？
* **关联**：`REQ-STOR-06`、`GAP-02`
* **代码实证**：
  * 手动备份已接入：`src/MKNote.App/Views/MainWindow.xaml.cs:2620` 调用 `App.Vault.CreateLocalBackupAsync(_settings.CustomBackupDir)`。
  * `src/MKNote.Core/Models/Entities.cs:214-216` 定义了 `EnableAutoBackup`、`AutoBackupIntervalHours`、`MaxBackupCount`，全库 **0 处消费**。
* **候选方案**：
  * **方案 A（推荐）**：在 `M1` 补齐轻量定时备份调度器（仅在库已解锁且距上次备份超过设定小时数时异步执行，并按时间戳保留最新 `MaxBackupCount` 份，失败仅提示状态栏不中断写作）。
    * *优点*：与本地优先加密知识库的高可靠诉求高度匹配，复用现有 `CreateLocalBackupAsync`。
    * *代价*：需谨慎处理锁库态跳过与磁盘空间不足异常处理。
  * **方案 B**：保持仅手动备份，文档明确说明暂无定时备份，并将 `Entities.cs` 对应字段标注预留/弃用。
    * *优点*：最简实现。
    * *代价*：用户忘记手动备份时缺乏周期性离线兜底。
* **延期影响**：当前已有防崩溃 `.mkr` 日志与手动备份，延期至 `M1` 不阻塞 `M0` 稳定性治理。

---

### `OQ-003`：未接入的 `MinimizeToTray` 与 `ShowFloatingToolbar` 如何处理？
* **关联**：`REQ-APP-08`、`GAP-03`
* **代码实证**：
  * `src/MKNote.Core/Models/Entities.cs:205-206` 声明了 `MinimizeToTray` 与 `ShowFloatingToolbar`，全库 **0 处消费**（当前仅 `CloseToTray` 与 `LockOnMinimize` 在 `MainWindow.xaml.cs` 生效）。
* **候选方案**：
  * **方案 A**：同时补齐 `MinimizeToTray`（最小化时隐藏到托盘）与 `ShowFloatingToolbar`（控制编辑器选区浮动工具条开关）。
    * *优点*：配置模型 100% 闭环。
    * *代价*：涉及前端编辑器消息协议扩展与更多 UI 回归面。
  * **方案 B（推荐）**：在 `M1` 补齐轻量且常用的 `MinimizeToTray`；对于 `ShowFloatingToolbar`，若当前编辑器选区工具条已默认内置且无需开关，则保留字段反序列化兼容并在注释中标明预留，避免无谓增加设置项噪音。
    * *优点*：投入产出比高，保持设置界面清爽。
    * *代价*：`ShowFloatingToolbar` 短期保持预留态。
* **延期影响**：低风险，不阻塞核心功能与数据安全。

---

### `OQ-004`：`notes.title_pinyin` 列是否引入真实中文拼音转换？
* **关联**：`REQ-STOR-07`、`GAP-04`
* **代码实证**：
  * `src/MKNote.Core/Models/Entities.cs:22` 与 `src/MKNote.Storage/SchemaSql.cs:30` 存在 `title_pinyin` 列，目前仅写入 `Title.ToLowerInvariant()`，未参与拼音首字母检索或中文按拼音排序。
* **候选方案**：
  * **方案 A（推荐）**：**保持现状为向后兼容列**（绝不删除或重命名，确保老库 100% 平滑升级），在代码注释与架构文档中诚实说明其为小写归一化兼容列；若未来确有拼音首字母搜索需求，作为独立 RFC 评估零依赖/许可合规的拼音词典方案。
    * *优点*：不引入额外第三方 NuGet 依赖（维护 `MKNote.Core` 零外部依赖纯洁性），零迁移风险。
    * *代价*：暂不支持按拼音首字母（如输入 `bj` 搜「笔记」）检索。
  * **方案 B**：引入轻量中文拼音映射库（或在 `MKNote.Storage` 内置 MIT/Apache-2.0 拼音表），后台回填 `title_pinyin` 并在检索/排序中使用。
    * *优点*：中文检索与排序体验进一步提升。
    * *代价*：需审核开源许可证、处理多音字与历史数据一次性回填迁移。
* **延期影响**：现有 FTS5 trigram 中文检索已稳定可用，延期无阻塞风险。

---

### `OQ-005`：清理相对行号遗留文案与桥接代码？
* **关联**：`REQ-VIM-04`、`GAP-05`
* **代码实证**：
  * 用户已明确要求行号「不需要任何变化」，固定为 `1, 2, 3...` 视觉行号（`b03d63a` 已移除 UI 开关并禁用相对行号渲染）。
  * 遗留点 1：`src/MKNote.Core/Models/VimShortcutCatalog.cs:118`（总计 75 项）仍展示 `vim_set_rnu`（`:set rnu / :set nornu`）。
  * 遗留点 2：`src/MKNote.App/Views/MainWindow.xaml.cs:536-537` 仍解析 `editor.lineNumberSettingsChanged` 中的 `relativeLineNumbers` 并写入 `_settings.VimRelativeLineNumbers`。
  * 遗留点 3：`src/MKNote.EditorWeb/src/markdown/markdownEditor.ts:750-759`、`src/rich/richVimEngine.ts:524-535` 与 `src/main.ts:121-133` 仍活跃响应 `:set rnu` 并提示「已开启相对行号」。
* **候选方案**：
  * **方案 A（推荐）**：在 `M0` 清理 `VimShortcutCatalog.cs:81` 的相对行号条目，并在 `MainWindow.xaml.cs:536-537` 移除对该字段的运行时覆盖（同时保留 `AppSettings.VimRelativeLineNumbers` 属性本身为 `false` 默认值，保障旧配置反序列化零报错）。
    * *优点*：文档、指南、代码与用户期望 100% 一致，改动极小。
    * *代价*：几乎为零。
  * **方案 B**：保持现状不处理。
    * *优点*：零代码改动。
    * *代价*：用户在 Vim 指南中看到 `:set rnu` 尝试执行却无效果，造成困惑。
* **延期影响**：虽不造成崩溃，但属于显而易见的指南与实现漂移，建议在 `M0` 顺手清理。

---

### `OQ-006`：是否将 IME/TSF 焦点加固与安装包 `runasoriginaluser` 纳入 `M0`？
* **关联**：`REQ-APP-09`、`REQ-APP-10`
* **代码实证**：
  * `src/MKNote.App/Views/MainWindow.xaml.cs:108`（`BringToFront()`）、`2452`（`CaptureScreen_Click`）及若干 `ContentDialog` / `Window.Activated` 切换路径未统一执行 Win32/WebView2 焦点同步，是 WinUI 3 + WebView2 场景下系统中文输入法间歇性失活的高频诱因。
  * `installer/MKNoteNext.iss:63` 的 `[Run]` 条目当前为 `Flags: nowait postinstall skipifsilent`，缺少 `runasoriginaluser`，当用户提权安装后勾选「立即运行」时可能触发 UIPI 隔离导致输入法异常。
* **候选方案**：
  * **方案 A（推荐）**：纳入 `M0` 一并修复——收敛 `MainWindow` 焦点恢复辅助方法并在 `MKNoteNext.iss:63` 追加 `runasoriginaluser`。
    * *优点*：直接回应用户实测的输入法痛点，改动边界清晰且可回滚。
    * *代价*：需在真实 Windows 桌面环境下手工复测中文输入法切换（切窗、截屏、弹窗、首次安装启动）。
  * **方案 B**：仅先修改 `MKNoteNext.iss:63`，`MainWindow` 焦点加固推迟至 `M1`。
    * *优点*：进一步缩小 `M0` 变更面。
    * *代价*：托盘唤起/弹窗关闭后的 IME 偶发失活暂时保留。
* **延期影响**：直接影响中文日常写作流畅度，建议优先在 `M0` 解决。

---

### `OQ-007`：`MKP2` 独立测试拆分与前端 `EditorWeb` 回归测试方案选型
* **关联**：`REQ-QA-02`、`REQ-QA-03`、`GAP-06`、`DEC-01`、`ADR-001`
* **代码实证**：
  * `tests/MKNote.Tests/CoreAndStorageTests.cs:704-737` 已有 `MKP2` 升降级与错口令断言（附着在 WebDAV 测试尾部），需拆分为独立 `[Fact]` 并补齐损坏/截断 `vault.key` 与直建 `MKP2` 边界用例。
  * `src/MKNote.EditorWeb/package.json` 当前无任何前端测试 runner，11 个 `src/` 下 TS 模块缺少自动化回归保护。
* **最终收敛决议（Phase 2 `DEC-01` 获批）**：
  * 因当前离线/代理约束下引入新 npm 依赖会造成锁文件震荡，经 Phase 2 `DEC-01` 多选比选并获用户确认，**修订采用原方案 B（零依赖 Node 24 原生 `node:test` + Vite 现有依赖链 `esbuild`）**落地 `M0` 前端测试基座（详见 [ADR-001](../adr/ADR-001-editorweb-zero-dep-testing.md)），同时完成 `MKP2` 独立 `[Fact]` 拆分与边界测试补齐；`Vitest + jsdom` 保留为后续需要复杂 DOM 事件单测时的增量选项。

---

### `OQ-008`：根目录 `README.md` 与规格书的同步策略？
* **关联**：`REQ-QA-04`、`GAP-07`
* **代码实证**：
  * `README.md` 与 `docs/MKNote_Next_Development_Spec.md` 尚未涵盖最新已落地的固定视觉行号、完整双内核 Vim、Markdown 扩展语法（脚注/标题 ID/定义列表/离线 Emoji）及 `PermissionRequested` 策略。
* **候选方案**：
  * **方案 A（推荐）**：保持 `docs/MKNote_Next_Development_Spec.md` 作为历史规格快照或在顶部标注指向新架构文档，并在 Phase 8（`M0`）同步更新根目录 `README.md`（完整用法、打包命令、注意事项，且保持零第三方竞品名称），由 Phase 3 新建的 `docs/architecture/` 作为长期唯一工程架构真相源。
    * *优点*：避免多份巨型规格书反复漂移，用户面向的 `README.md` 保持最新准确。
    * *代价*：需明确 `docs/SITEMAP.md` 与 `docs/architecture/` 的索引指引。
  * **方案 B**：同时全量重写 `README.md` 与 `docs/MKNote_Next_Development_Spec.md`。
    * *优点*：历史规格书也同步最新。
    * *代价*：与 Phase 3 `docs/architecture/` 存在内容重叠，后续维护成本翻倍。
* **延期影响**：仅影响文档时效性，不影响软件运行。

---

### `OQ-009`：EGM 治理文档的 Git 提交节奏与分支策略？
* **关联**：`REQ-NFR-07`
* **背景**：Phase 0（10 份知识地图与目录契约）与 Phase 1（3 份需求文档）均已落地在工作区，当前尚未执行任何 `git commit` 或 `git push`。
* **候选方案**：
  * **方案 A（推荐）**：继续保持仅写文档、不触碰源码、不私自提交；待您认为合适的节点（例如 Phase 1 确认后，或 Phase 7 全部前置治理文档定稿后）经您显式指令再统一提交至 `main`（并排除根目录本地参考资料与缓存目录）。
    * *优点*：提交历史干净，用户对每一次 Git 提交拥有 100% 控制权。
    * *代价*：本地工作区在提交前会存在未跟踪的 `docs/` 与各子目录 `README.md`。
  * **方案 B**：单独新建 `docs/egm-governance` 分支承载全部治理文档，待 `M0` 验证完成后再合并回 `main`。
    * *优点*：`main` 分支保持极简。
    * *代价*：需要额外切换分支操作。
* **延期影响**：无技术风险，完全取决于您的仓库管理习惯。

---

### `OQ-010`：是否在当前周期实现最近 N 次同步摘要历史可视化面板？
* **关联**：`REQ-SYNC-05`
* **背景**：自动同步失败已具备状态栏显性提示（`REQ-SYNC-04`），`REQ-SYNC-05` 提出额外记录最近 N 次同步摘要并在同步设置页提供历史列表。
* **候选方案**：
  * **方案 A**：在 `M1` 随同步优化同步实现历史摘要表与设置页展示。
  * **方案 B（决议：`Deferred`）**：当前周期聚焦 `M0` 安全/焦点/测试加固与 `M1` 核心缺口闭环，同步历史面板作为后续迭代增强项（Phase 13 迭代规划输入）。
* **延期影响**：已有状态栏即时失败提示与本地日志，延期不阻塞日常同步排障。
