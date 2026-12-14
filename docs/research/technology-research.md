# MKNote Next — 技术调研与依赖许可证审计（EGM Phase 2）

* **治理阶段**：EGM Mode B — **Phase 2（技术调研与风险评估）**
* **基线提交**：`main @ db58fed`
* **输入基线**：[requirements-analysis.md](../requirements/requirements-analysis.md)、[open-questions.md](../requirements/open-questions.md)（已按推荐默认值获批）、[docs/SITEMAP.md](../SITEMAP.md)
* **编制日期**：2026-12-14
* **诚实性声明**：本报告所有版本号、依赖项与前端许可证均直接提取自当前仓库 `.csproj`、`package.json`、`package-lock.json` 与本地 `node_modules`；凡在当前沙箱环境无法本地核验的条目（如 NuGet `.nupkg` 许可证元数据、真机实测性能基准与中文 IME 桌面交互）均显式标注 **`Unverified`**。

---

## 1. 现状技术栈与实测工具链基线

### 1.1 工具链版本（当前工作区实测）
* **.NET SDK**：`10.0.302`（公共属性 `LangVersion=14`、`Nullable=enable`、`ImplicitUsings=enable`、`TreatWarningsAsErrors=true`）
* **Node.js / npm**：`Node v24.22.1` / `npm 11.19.1`（注：Node 24 原生内置 `node:test` 测试运行器与 TypeScript 类型剥离支持）
* **安装包工具链**：Inno Setup 6（`installer/MKNoteNext.iss`，当前沙箱是否安装 `ISCC.exe`：`Unverified`）

### 1.2 核心技术分层概览

| 层级 | 技术选型 | 锁定版本 / 目标框架 | 承担职责 |
| :--- | :--- | :--- | :--- |
| 桌面宿主层 | WinUI 3 + Windows App SDK + `CommunityToolkit.Mvvm` | `net10.0-windows10.0.19041.0` / WinAppSDK `1.8.260921001` | 主窗体、多标签栏、托盘、Windows Hello、截屏、WebView2 离线宿主与 PDF 导出 |
| 富文本编辑内核 | TipTap 2（ProseMirror 内核） | `@tiptap/* 2.27.3` | 所见即所得富文本编辑、表格、任务列表、图片与自定义 `richVimEngine` / `richLineNumbers` |
| Markdown 内核 | CodeMirror 6 + `@replit/codemirror-vim` + `marked` | `@codemirror/view 6.43.15` / `vim 6.4.0` / `marked 15.0.12` | 三视图切换、Vim 模态编辑、`requestMeasure` 视觉行号与扩展语法渲染 |
| 科学排版与图表 | KaTeX + Mermaid | `katex 0.16.47` / `mermaid 11.17.2` | 100% 离线数学公式与流程图/时序图渲染 |
| 前端打包层 | Vite + TypeScript | `vite 6.4.6` / `typescript 5.9.3` | 离线拆包输出至 `src/MKNote.App/Assets/EditorWeb`（含 `PRI249` 安全文件名净化） |
| 加密与存储层 | .NET Cryptography + SQLCipher + FTS5 | `Microsoft.Data.Sqlite.Core 10.0.15` / `SQLitePCLRaw.bundle_e_sqlcipher 2.1.11` | AES-256 整库加密、AES-256-GCM 单篇/附件、PBKDF2-SHA512、DPAPI、全文检索 |
| 测试层 | xUnit（后端）；前端测试框架待定（`OQ-007`） | `xunit 2.9.3` / `Microsoft.NET.Test.Sdk 17.13.0` | 核心加密、存储、同步与迁移回归断言 |

---

## 2. 第三方依赖与开源许可证审计

### 2.1 C# / NuGet 直接依赖清单

> **环境限制说明**：当前 Windows 沙箱环境中 `C:\Users\xasr2\.nuget\packages` 不可访问，且出站代理证书触发 Windows SChannel `NU1301 (PartialChain)`，因此无法离线读取本地 `.nupkg` 内嵌的 `LICENSE` / `.nuspec` 字段。下表所有 NuGet 包的本地元数据核验状态均诚实标注为 **`Unverified`**，需在可访问 NuGet 缓存的开发机复核。

| 工程 | 包名 | 声明版本 | 本地许可证核验状态 | 备注 |
| :--- | :--- | :---: | :---: | :--- |
| `MKNote.Core` | *(无任何外部 NuGet 依赖)* | — | **Verified (零依赖)** | 保持纯 BCL `net10.0`，无外部许可传染风险 |
| `MKNote.Sync` | *(无任何外部 NuGet 依赖)* | — | **Verified (零依赖)** | 仅依赖 BCL `HttpClient` 与内部 `Core`/`Security` |
| `MKNote.Security` | `System.Security.Cryptography.ProtectedData` | `10.0.15` | `Unverified` | Microsoft 官方包，预期 MIT，待本机 `.nupkg` 核验 |
| `MKNote.Storage` / `Migration` | `Microsoft.Data.Sqlite.Core` | `10.0.15` | `Unverified` | Microsoft 官方包，预期 MIT，待本机 `.nupkg` 核验 |
| `MKNote.Storage` / `Migration` | `SQLitePCLRaw.bundle_e_sqlcipher` | `2.1.11` | `Unverified` | 含 Apache-2.0 包装层与 SQLCipher BSD-3-Clause/OpenSSL 组件，**建议在发布前于本机核验完整归属声明** |
| `MKNote.App` | `Microsoft.WindowsAppSDK` | `1.8.260921001` | `Unverified` | Microsoft 专有可再分发许可（Microsoft Software License），需核验打包再分发条款 |
| `MKNote.App` | `Microsoft.Windows.SDK.BuildTools` | `10.0.26100.4654` | `Unverified` | 仅构建期工具依赖，不随运行态分发 |
| `MKNote.App` | `CommunityToolkit.Mvvm` | `8.4.2` | `Unverified` | .NET Foundation 官方包，预期 MIT，待本机核验 |
| `MKNote.Tests` | `Microsoft.NET.Test.Sdk` | `17.13.0` | `Unverified` | 仅测试期依赖，不打包分发 |
| `MKNote.Tests` | `xunit` / `xunit.runner.visualstudio` | `2.9.3` / `3.0.2` | `Unverified` | 仅测试期依赖，预期 Apache-2.0，不打包分发 |

### 2.2 前端 `MKNote.EditorWeb` 依赖与全量传递许可证审计（本地已实证）

已通过脚本对 `src/MKNote.EditorWeb/package-lock.json` 全部 **298 个**直接及传递包执行自动扫描，并实地检查特殊包：

* **全部 30 个生产直接依赖**（`@codemirror/*`、`@lezer/highlight`、`@replit/codemirror-vim`、`@tiptap/*`、`katex`、`marked`、`mermaid`）：**100% 为 `MIT`**。
* **2 个开发直接依赖**：`typescript@5.9.3`（`Apache-2.0`）、`vite@6.4.6`（`MIT`）。
* **全量传递依赖（298 包）许可证分布**：
  * `MIT`：250 | `ISC`：34 | `BSD-3-Clause`：7 | `Apache-2.0`：2 | `BSD-2-Clause`：1 | `Unlicense`：1
  * **3 项需专项关注并已实地核验的传递依赖**：
    1. `dompurify@3.5.0`（由 `mermaid` 传递引入）：双许可 `(MPL-2.0 OR Apache-2.0)` → 可选择 **`Apache-2.0`** 路径，无强 Copyleft 传染风险。
    2. `argparse@3.0.4`（传递依赖）：`PSF-2.0` → 宽松许可，允许商业与闭源/开源静态分发，保留版权声明即可。
    3. `khroma@2.1.0`（由 `mermaid` 传递引入）：其 `package.json` 遗漏 `"license"` 字段导致 `package-lock.json` 无许可标识；已实地查阅本地 `src/MKNote.EditorWeb/node_modules/khroma/LICENSE` 首部，**确认实为 `The MIT License (MIT)`**。
* **结论**：前端全量 298 个依赖中 **0 个 GPL / AGPL / LGPL 传染性许可**，整体可安全随桌面安装包离线分发（建议在发布包附带第三方许可归属汇总文件 `THIRD-PARTY-NOTICES.txt`）。

---

## 3. 面向 `M0` / `M1` 关键需求的技术专题调研

### 3.1 WinUI 3 ↔ WebView2 中文输入法（IME/TSF）焦点同步与安装包 UIPI（`OQ-006`）
* **现象与根因机理**：
  * WinUI 3 使用独立 `HWND` 托管 XAML 视觉树，而 `WebView2` 内部创建跨进程子窗口（`Chrome_WidgetWin_1` / `Chrome_RenderWidgetHostHWND`）。当窗口从托盘唤醒（`BringToFront()`）、区域截屏返回（`CaptureScreen_Click`）、`ContentDialog` 关闭或切换标签加载文档时，若 XAML 焦点、Win32 前台窗口（`SetForegroundWindow`）与 WebView2 内部 `contenteditable` / CodeMirror DOM 焦点三者不同步，Windows 文本服务框架（TSF）可能仍停留在非输入宿主或失去激活上下文，表现为中文输入法候选框不弹出或仅输出英文。
  * 此外，`installer/MKNoteNext.iss:63` 当前 `[Run]` 未设置 `runasoriginaluser`。当用户在安装向导中选择管理员提权安装（`PrivilegesRequiredOverridesAllowed=dialog`）并在末页勾选「立即运行」时，`MKNote.App.exe` 会以高完整性级别（High IL）启动，受 Windows UIPI（用户界面特权隔离）影响，标准权限（Medium IL）运行的第三方中文输入法进程无法向其投递部分窗口消息。
* **技术可行方案**：
  * 安装包侧：在 `MKNoteNext.iss:63` 增加 `runasoriginaluser` 标志（Inno Setup 官方标准机制，降权回原交互登录用户令牌启动应用）。
  * 应用宿主侧：在 `MainWindow.xaml.cs` 收敛统一的异步焦点恢复入口（在 `Window.Activated`、弹窗关闭回调、截屏返回、托盘唤醒与切笔记加载完成后，仅在当前编辑区可见且未锁库时按序执行 `EditorWebView.Focus(FocusState.Programmatic)` 并通过既有桥接消息请求前端聚焦当前激活内核），同时规避抢占侧边栏搜索框/重命名输入框焦点。
* **验证现状**：桌面端真实输入法切换与 UIPI 表现依赖交互式 Windows 桌面复测，当前标注为 **`Unverified`**。

### 3.2 前端 `EditorWeb` 自动化测试选型（`OQ-007`）
* **核心待测模块特征**：
  * `mdExtendedSyntax.ts`、`emojiCatalog.ts`：纯函数/正则/Markdown 解析转换，无 DOM 强依赖，最易进行高覆盖边界断言。
  * `richVimEngine.ts`：包含状态机逻辑（模式切换、数字次数解析、Ex 命令解析 `:N` / `:%s/...` / `:bn`）与部分 TipTap EditorView 交互；拆出纯函数解析器后可直接单元测试。
  * `mdVisualLineNumbers.ts`、`richLineNumbers.ts`：依赖 DOM `getClientRects()` / `getBoundingClientRect()` 或 CodeMirror `EditorView`；在无真实排版引擎的 jsdom 环境下无法真实测量像素折行，但可测试行号递增、跳过规则、空文档与防御性边界逻辑。
* **关键配置盲区发现**：
  * `src/MKNote.EditorWeb/tsconfig.json:11` 当前为 `"include": ["src"]`。若后续新增 `tests/**/*.ts` 而不纳入类型检查（或独立 `tsconfig.test.json`），测试文件将静默绕过 `tsc --noEmit` 检查。
* **选型候选**（详见 [technology-comparison.md](./technology-comparison.md) `DEC-01`；注：经 Phase 2 比选与用户确认，`OQ-007` 前端测试基座已收敛为方案 1 零依赖 `node:test`）：
  * 方案 1：Node 24 原生 `node:test` + `esbuild`（零新增 npm 依赖，离线立即可用）。
  * 方案 2：`Vitest` + `jsdom`（仅 `devDependencies`，需联网安装）。

### 3.3 Win32 系统级全局热键集成（`OQ-001`）
* **技术机制**：WinUI 3 的 `Microsoft.UI.Xaml.Window` 未直接暴露 `WndProc` 覆写事件。要响应 `RegisterHotKey` 投递的 `WM_HOTKEY (0x0312)`，必须基于主窗体 `HWND` 挂载 Win32 消息处理钩子。
* **核心陷阱**：
  * 直接调用 `SetWindowLongPtr(GWLP_WNDPROC)` 在 WinUI 3 / Windows App SDK 环境中容易与框架自身或其他子系统子类化链冲突，且卸钩顺序不当易引发进程崩溃。
  * Windows 官方推荐的 `Comctl32.dll` `SetWindowSubclass` / `DefSubclassProc` / `RemoveWindowSubclass` 以 `(hWnd, pfnSubclass, uIdSubclass)` 三元组安全管理子类链，支持无序卸载，稳定性显著更高。
* **配套要求**：热键注册前复用 `MKNote.Core` 的 `ShortcutGuard` 拦截危险系统保留组合，注册失败时向用户反馈热键被占用，并在窗口销毁（`Closed`）时可靠调用 `UnregisterHotKey` 与 `RemoveWindowSubclass`。

### 3.4 后台定时自动备份与保留份数轮转（`OQ-002`）
* **技术机制**：复用已验证的 `SqliteVaultRepository.CreateLocalBackupAsync(customDir)`（内部通过 SQLite Online Backup API 生成一致性快照并连同密钥信封归档），在 `MKNote.App` 层引入轻量化异步调度器（`PeriodicTimer`）。
* **核心边界条件**：
  * 仅在知识库处于**已解锁且非正在同步/迁移**状态时触发；距上次成功备份间隔 `< AutoBackupIntervalHours` 时跳过。
  * 轮转清理仅针对本应用命名规范生成的自动备份文件（严格正则匹配前缀与时间戳），**绝不误删用户自定义目录中的其他无关文件**，且始终在「新备份校验写入成功之后」再清理超额旧备份（先写后删，防零备份窗口）。

### 3.5 `MKP2` 便携强口令信封测试与零数据丢失验证（`REQ-QA-02` / `REQ-NFR-02`）
* `src/MKNote.Security/VaultKeyManager.cs` 已实现 `MKVK`（DPAPI）、`MKVP`（便携免口令）、`MKP2`（PBKDF2-SHA512 310,000 次迭代 + AES-256-GCM）以及原位重封装。
* 测试设计应严格在 `Path.GetTempPath()` 隔离临时目录执行，完整覆盖：
  1. 新建 `MKP2` 信封 → 正确口令解封与主密钥字节完全一致；
  2. 错误口令解封 → 抛出预期认证异常且不篡改原 `vault.key`；
  3. `MKVP` → `MKP2` 升级与 `MKP2` → `MKVP` 降级原位重封装 → 32 字节主密钥恒定不变（确保既有 SQLCipher `vault.db` 零重加密无损可读）；
  4. 损坏/截断 `vault.key` → 明确报错拒绝，不静默生成新密钥覆盖旧信封。

---

## 4. `Unverified` 事项清册（需在后续阶段或具备条件的本机实测核验）

| 编号 | 待核验项 | 当前状态 | 原因与核验时机 |
| :--- | :--- | :---: | :--- |
| `UNV-01` | 全部 9 个直接 NuGet 包的本地 `.nupkg` 许可证与归属文件 | `Unverified` | 当前沙箱无本地 NuGet 缓存且代理 TLS `PartialChain` 阻断 `dotnet restore`；需在开发者本机执行 `dotnet list package` 与 `.nupkg` 抽检 |
| `UNV-02` | `tests/MKNote.Tests` 全量 17 项 xUnit 测试运行结果 | `Unverified`（当前沙箱 `Blocked`） | 同上（NuGet 还原被沙箱代理阻断）；需在开发者本机执行 `dotnet test` 实测 |
| `UNV-03` | WinUI 3 + WebView2 在真实中文 IME 下的焦点切换与 `runasoriginaluser` 效果 | `Unverified` | 需在交互式 Windows 桌面安装并切换多款中文输入法实测（Phase 9 QA 手工测试清单） |
| `UNV-04` | 万字/十万字长文档下固定视觉行号测量帧耗时（ms） | `Unverified` | 尚未采集 Chrome DevTools / Performance 实测基准数据 |
| `UNV-05` | Inno Setup 6（`ISCC.exe`）打包产物静默升级安装兼容性 | `Unverified` | 需在具备 `ISCC.exe` 与 `dotnet publish` 的目标构建机验证（Phase 11 发布检查） |
