# MKNote Next — 技术风险登记册（EGM Phase 2）

* **治理阶段**：EGM Mode B — **Phase 2（技术调研与风险评估）**
* **基线提交**：`main @ db58fed`
* **关联文档**：[technology-research.md](./technology-research.md)、[technology-comparison.md](./technology-comparison.md)、[requirements-analysis.md](../requirements/requirements-analysis.md)
* **风险分级标准**：
  * `Critical`：可能导致用户数据丢失、密文泄漏或核心不可用。
  * `High`：导致高频核心体验故障、测试/发布阻断或重要安全边界退化。
  * `Medium`：特定场景稳定性/维护性/合规风险，存在明确缓解路径。
  * `Low`：代码整洁度、体积或长期演进摩擦。

---

## 1. 风险总览矩阵

| 风险 ID | 风险标题 | 严重级 | 发生概率 | 影响模块 | 核验状态 | 规划治理阶段 |
| :--- | :--- | :---: | :---: | :--- | :---: | :---: |
| `RISK-001` | 沙箱环境 NuGet TLS `PartialChain` 阻断全量 `dotnet build/test` | `High` | 高（当前沙箱已发生） | 除 `Core` 外全部 C# 工程 | `Verified` | 环境约束（本机复验） |
| `RISK-002` | WinUI 3 ↔ WebView2 中文 IME/TSF 焦点失活与安装包 UIPI 隔离 | `High` | 中 | `App` / `Installer` | `Unverified`（根因待真机闭环） | `M0`（Phase 8） |
| `RISK-003` | `MKNote.EditorWeb` 零自动化测试且 `tsconfig` 仅含 `src/` | `High` | 高 | `EditorWeb` | `Verified` | `M0`（Phase 8） |
| `RISK-004` | `VaultKeyManager` `MKP2` 重封装异常分支缺乏独立单元测试 | `High` | 低（但影响极高） | `Security` / `Tests` | `Verified` | `M0`（Phase 8） |
| `RISK-005` | 便携免口令模式 `MKVP` 威胁模型误解（混淆而非真加密） | `Medium` | 中 | `Security` / 文档 | `Verified` | 文档显性披露 + 引导升级 `MKP2` |
| `RISK-006` | `M1` 接入全局热键时的 Win32 子类化重入与卸载崩溃风险 | `Medium` | 中 | `App` (`Win32Helper`) | `Unverified`（尚未编码） | `M1`（采用 `SetWindowSubclass`） |
| `RISK-007` | `M1` 定时自动备份与活跃 SQLCipher 写入/同步/锁库并发冲突 | `Medium` | 中 | `App` / `Storage` | `Unverified`（尚未编码） | `M1`（锁态门控 + 先写后删） |
| `RISK-008` | 离线前端包体积偏大（`Mermaid` + `KaTeX` + 双内核，`chunkSizeWarningLimit: 3000`） | `Medium` | 高（已存在） | `EditorWeb` / `App` | `Verified` | 后续优化（动态按需拆块） |
| `RISK-009` | `@replit/codemirror-vim` 内部注册表耦合（`getRegisterController().registers['+']`） | `Medium` | 低（升级大版本时触发） | `EditorWeb` (`markdownEditor.ts`) | `Verified` | 锁定锁文件版本 + `M0` 回归保护 |
| `RISK-010` | 第三方依赖许可合规卫生（NuGet 本地 `Unverified`、`dompurify` 双许可、`khroma` 缺字段） | `Medium` | 低 | 全仓发布包 | 部分 `Unverified` | 发布前本机核验 + 附带归属声明 |
| `RISK-011` | 极少数旧版 Windows 10 缺失或过旧 WebView2 Evergreen Runtime | `Low` | 低 | `App` / `Installer` | `Unverified` | 启动检测提示 + 发布文档说明 |
| `RISK-012` | `notes.title_pinyin` 语义漂移被后续维护者误删导致旧库升级异常 | `Low` | 低 | `Core` / `Storage` | `Verified` | `ADR` 与代码注释永久明示兼容红线 |

---

## 2. 逐项风险剖析与缓解方案

### `RISK-001`：沙箱环境 NuGet TLS `PartialChain` 阻断全量 `dotnet build/test`
* **实证**：当前 Windows 沙箱代理（`127.0.0.1:61826`）证书未被 Windows SChannel 信任，且 `C:\Users\xasr2\.nuget\packages` 不可访问，导致含 NuGet 依赖的 6 个 C# 工程 `dotnet restore` 报 `NU1301 (PartialChain)`；仅零依赖的 `MKNote.Core` 与 `MKNote.EditorWeb` 可离线完整编译。
* **缓解策略**：
  1. 严格遵守安全边界，**绝不**绕过代理或篡改宿主机证书库。
  2. 在沙箱中始终如实将 NuGet 依赖的构建与测试标记为 `Blocked (Environment Issue)`；在开发者本机（具备完整 NuGet 缓存/直连网络）执行全量 `dotnet test`、`dotnet build -c Release` 与 `dotnet publish` 闭环签收。

### `RISK-002`：WinUI 3 ↔ WebView2 中文 IME/TSF 焦点失活与安装包 UIPI 隔离
* **实证**：用户反馈偶发系统输入法无法打字；核查 `src/MKNote.App/Views/MainWindow.xaml.cs:108`（`BringToFront`）、`2452`（`CaptureScreen_Click`）存在多处切窗/弹窗后未统一同步 WebView2 焦点的路径，且 `installer/MKNoteNext.iss:63` 缺少 `runasoriginaluser`。
* **缓解策略**：按 `DEC-02` 方案 A 在 `M0` 落地统一事件驱动焦点协调器并补齐 `runasoriginaluser`，同时在 Phase 9 制定覆盖 5 种切窗场景的真机中文输入法手工验证用例。

### `RISK-003`：`MKNote.EditorWeb` 零自动化测试且 `tsconfig` 仅覆盖 `src/`
* **实证**：历史两次线上回归（`Register already defined +` 白屏、`Reading the editor layout isn't allowed during an update` 行号异常）均出自前端 TypeScript 模块；当前 12 个 TS 模块共 7,922 行代码 **0 自动化测试**，且 `src/MKNote.EditorWeb/tsconfig.json:11` 仅包含 `["src"]`。
* **缓解策略**：按 `DEC-01` 方案 A 在 `M0` 基于 Node 24 原生 `node:test` 建立零依赖离线自动化回归套件，并同步提供覆盖测试文件的 TypeScript 严检配置，杜绝测试代码静默绕过类型检查。

### `RISK-004`：`VaultKeyManager` `MKP2` 重封装路径缺乏独立单元测试
* **实证**：`tests/MKNote.Tests/CoreAndStorageTests.cs` 现有 17 项 `[Fact]` 仅间接覆盖默认密钥封装，未显式测试 `MKVP` ↔ `MKP2` 原位重封装、错误口令拒绝与截断损坏信封保护。
* **缓解策略**：在 `M0` 于 `tests/MKNote.Tests` 补齐隔离临时目录 `MKP2` 专项单测，断言重封装前后 32 字节主密钥恒等且损坏文件绝不被静默覆写。

### `RISK-005`：便携免口令模式 `MKVP` 威胁模型边界
* **实证**：`MKVP` 旨在满足「U 盘即插即用免输口令」的便捷场景，其密钥信封采用固定派生材料，仅防普通文本直读，**不能抵御**拿到可执行文件与 `vault.key` 的离线逆向提取。
* **缓解策略**：代码已提供 PBKDF2-SHA512（310,000 次）+ AES-256-GCM 的 `MKP2` 便携强口令模式；须在 `README.md`、设置页说明及架构安全文档中明确区分 `MKVP`（便捷防窥）与 `MKP2`（高强度抗离线破解）的威胁模型边界，引导高隐私便携用户启用 `MKP2`。

### `RISK-006`：`M1` 接入全局热键时的 Win32 子类化稳定性风险
* **实证**：`Win32Helper.cs:29,33` 已声明 `RegisterHotKey`/`UnregisterHotKey`，但尚未挂载 `WM_HOTKEY` 回调。
* **缓解策略**：按 `DEC-03` 方案 A 严格采用 `Comctl32.dll` `SetWindowSubclass` / `DefSubclassProc` / `RemoveWindowSubclass`，固定托管委托引用防 GC 回收崩溃（`GCHandle` 或窗体实例字段长期持有），并在 `Closed` 事件中成对反注册。

### `RISK-007`：`M1` 定时自动备份并发写入与误删防护
* **实证**：`Entities.cs:214-216` 定义了自动备份间隔与最大保留份数，但尚未实现后台调度。
* **缓解策略**：按 `DEC-04` 方案 A 采用 `PeriodicTimer`，触发前校验「库已解锁 + 非同步/迁移中 + 距上次备份达标」；复用 `CreateLocalBackupAsync` 在线快照；轮转清理严格限定匹配应用自动备份命名正则的文件，并坚持「新备份落盘校验成功后再删最旧份」。

### `RISK-008`：离线前端包体积偏大
* **实证**：`src/MKNote.EditorWeb/vite.config.ts:13` 将 `chunkSizeWarningLimit` 设为 `3000` KB，主因是 `mermaid`（全量图表引擎）与 `katex` 离线随包打包。
* **缓解策略**：短期维持 100% 离线打包红线（`REQ-NFR-03` 优先于包体极小化）；后续迭代可评估对 `mermaid` 按需动态 `import()` 懒加载（仅当文档包含 `mermaid` 代码块时才加载解析器），降低无图表笔记的冷启动解析时间（当前耗时基线：`Unverified`）。

### `RISK-009`：`@replit/codemirror-vim` 内部注册表 API 耦合
* **实证**：`src/MKNote.EditorWeb/src/markdown/markdownEditor.ts` 为避免重复注册 `+` 寄存器抛错，采用 `Vim.getRegisterController().registers['+']` 覆写并外包 `try/catch`。
* **缓解策略**：严格遵循 `package-lock.json` 锁定版本（`6.4.0`），不执行无审查的大版本自动升级；并在 `M0` 前端测试中对系统剪贴板寄存器初始化路径加回归保护。

### `RISK-010`：第三方依赖许可合规卫生
* **实证**：前端 298 个包已本地核验 0 Copyleft 传染许可（`dompurify@3.5.0` 选 `Apache-2.0` 分支，`khroma@2.1.0` 本地 `LICENSE` 确认为 `MIT`）；后端 9 个 NuGet 包本地 `.nupkg` 许可核验为 `Unverified`（特别是 `SQLitePCLRaw.bundle_e_sqlcipher` 与 `Microsoft.WindowsAppSDK` 的再分发声明）。
* **缓解策略**：在 Phase 11 发布检查清单中将「本机核验 NuGet 许可与生成 `THIRD-PARTY-NOTICES.txt`」列为强制发布前检查项。

### `RISK-011`：旧版 Windows 10 缺失 WebView2 Evergreen Runtime
* **实证**：Windows 11 默认内置 WebView2，但部分早期 Windows 10 19041 精简环境可能未安装或版本偏低。
* **缓解策略**：在 `README.md` 与部署指南中明确标注前置依赖（Microsoft Edge WebView2 Runtime Evergreen），并在应用初始化捕获 `CoreWebView2` 缺失异常时给出清晰的三语引导提示。

### `RISK-012`：`notes.title_pinyin` 语义漂移导致误删破库风险
* **实证**：`SchemaSql.cs:30` 与 `Entities.cs:22` 的 `title_pinyin` 列实际存储小写标题。
* **缓解策略**：在 Phase 3 架构文档与 `ADR` 中正式记录「`title_pinyin` 为永久向后兼容列，禁止 `DROP COLUMN` 或重命名」，守住 `REQ-NFR-02` 零数据丢失红线。
