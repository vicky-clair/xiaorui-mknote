# MKNote Next — 质量保障测试报告（EGM Phase 9）

* **治理阶段**：EGM Mode B — **Phase 9（质量保障 QA）**
* **执行时间**：2026-12-14（工作区 `main @ db58fed` + `M0 + M1 + M2 + M2.5 + v1.0.1`）
* **执行环境**：Windows x64、`.NET SDK 10.0.302`、`Node v24.22.1`、`npm 11.19.1`、`iscc.exe` 已安装于 `C:\Users\xasr2\scoop\shims\iscc.exe`
* **数据隔离声明**：全部自动化测试均在 `Path.GetTempPath()` 与 `os.tmpdir()` 隔离临时目录运行并在结束时清理，**零接触真实用户知识库**。

---

## 1. 四态验证结果汇总（诚实记录，零虚构覆盖率）

| 测试套件 / 检查项 | 执行命令 | 状态 | 实测结果 | 根因分类 |
| :--- | :--- | :---: | :--- | :---: |
| **L1：后端 xUnit 全量测试** | `dotnet test tests/MKNote.Tests/MKNote.Tests.csproj -c Release --no-restore` | **`Passed`** | **32/32 通过**（0 失败，0 跳过；涵盖 Core/Security/Storage/Sync/Migration 全量正向与故障路径） | — |
| **L2a：前端 TypeScript 严检（含 `tests/`）** | `npm --prefix src/MKNote.EditorWeb run typecheck` | **`Passed`** | **0 错误**（`tsc -p tsconfig.test.json --noEmit` 完整覆盖 `src/` 与 `tests/`） | — |
| **L2b：前端自动化回归测试（零依赖）** | `CI=true npm --prefix src/MKNote.EditorWeb test` | **`Passed`** | **14/14 通过**（3 suites，194ms，隔离于 `os.tmpdir()`） | — |
| **L3a：前端离线 Vite 打包** | `npm --prefix src/MKNote.EditorWeb run build` | **`Passed`** | **1,759 模块打包成功**（14.60s，保留 `PRI249` `_esm` 净化） | — |
| **L3b：WinUI 3 桌面端全量 Release x64 编译** | `dotnet build src/MKNote.App/MKNote.App.csproj -c Release -p:Platform=x64 --no-restore` | **`Passed`** | **0 警告，0 错误**（全 6 个 C# 工程） | — |
| **L3c：`MKNote.Core` 纯离线编译** | `dotnet build src/MKNote.Core/MKNote.Core.csproj -c Release --no-restore` | **`Passed`** | **0 警告，0 错误**（零外部 NuGet 依赖） | — |
| **L4a：9 个直接 NuGet 包本地 `.nuspec` 许可审计** | 本地读取 `%USERPROFILE%\.nuget\packages\*\*\*.nuspec` | **`Passed`** | **9/9 全部实地核验通过**（4 MIT、3 Apache-2.0、2 Microsoft WinAppSDK/WinSDK License，0 GPL/AGPL/LGPL） | — |
| **L4b：前端 298 包许可与 `package-lock.json` 保护** | `package-lock.json` + 本地 `khroma/LICENSE` + `git diff` | **`Passed`** | **298/298 零传染许可**，`package-lock.json` **0 行变更** | — |
| **L4c：第三方竞品词合规扫描** | 全仓新增/改动源码与治理文档正则扫描 | **`Passed`** | **0 命中** | — |
| **L5：真机桌面交互验收（`MAN-01` ~ `MAN-08`）** | Windows 交互式桌面手工验证 + `iscc` 安装实测 | **`Not Run`** | 需于交互式 Windows 桌面完成手工验证 | Environment（需交互桌面） |

---

## 2. 自动化测试精确覆盖边界（按模块实证，不虚构百分比）

| 模块 | 自动化测试数量 | 已覆盖关键能力 | 未自动化覆盖部分（诚实披露） |
| :--- | :---: | :--- | :--- |
| `MKNote.Core` | 9 xUnit | Markdown 分析、双链、字数、三语、编辑器扩展栏 5 键、模板、WCAG 对比度、`ShortcutGuard` 保留键与 `TryParseGlobalHotKey` | 无明显纯逻辑空白 |
| `MKNote.Security` | 3 xUnit | `NoteCryptoService` AES-256-GCM 往返与错密码；`VaultKeyManager` `MKVP`↔`MKP2` 升降级、直建、错口令、`<84B` 损坏拒开、`.bak` 掉电恢复与存在 `vault.db` 时拒生新密钥 | 真实 U 盘热拔插断电物理测试 |
| `MKNote.Storage` | 7 xUnit | SQLCipher 零明文、明文库防误删拒绝、分类/笔记事务、符号检索、防崩溃与同毫秒/过期 `.mkr` 防回滚、`BoundedSearchCache` LRU、自动备份先写验包后删、流式单媒体/原子同步回写/删快照、`sync_baselines` | `notes_fts` 写入性能压测 |
| `MKNote.Sync` | 8 xUnit | `MKS2` E2EE 往返/远端零明文/错口令、4 策略与墓碑、`MKSP` 降级硬拒、WebDAV 重定向拦截与免重试、`IsPrivateLanHost`、TOFU 证书指纹固定、三向 `EvaluateThreeWaySync`、慢时钟端到端同步与 `RemoteMaster` 基线、WebDAV `412`/弱 ETag/`If-None-Match: *` | 真实 WebDAV HTTPS 服务端 live 联调 |
| `MKNote.Migration` | 5 xUnit | `.mknote` SFDS 恢复、HTML/MD 导入导出、单篇/分类/批量导出、无 BOM UTF-16LE/GBK/UTF-8 编码检测、SHA-256 严格判重 | `ImportLegacyDbAsync`（`.db` 旧库路径无独立单测，见 `KI-04`） |
| `MKNote.EditorWeb` | 14 `node:test` | `htmlSanitizer` CSS 白名单与 XSS、`vimHelpers` `:set nu/rnu` / Ex 视觉行跳转 / `+`/`*` 寄存器 / `DeferredNoteEmitter` 防跨笔记覆写、`mdExtendedSyntax`、`emojiCatalog`、`wordCount`、`hostBridge` 守卫 | CodeMirror 6 / TipTap 2 真实浏览器像素折行与 `DOMParser` AST 分支（归入 `MAN-05`） |
| `MKNote.App` | 0 自动化（编译 0 警告） | 通过编译期强类型检查与全方案零警告门禁 | WinUI 3 XAML 窗体交互、Win32 子类化实时消息与 WebView2 真实运行时（归入 `MAN-01..08`） |

---

## 3. 本轮 QA 核验发现与 `UNV-*` 销项进展

* **`UNV-01`（9 个直接 NuGet 包与 298 npm 包许可核验）**：已 **`Verified (Passed)`**（4 MIT + 3 Apache-2.0 + 2 Microsoft WinAppSDK/WinSDK License；0 Copyleft），已落盘 [THIRD-PARTY-NOTICES.txt](../../THIRD-PARTY-NOTICES.txt)。
* **`UNV-02`（全量 `dotnet test` 与 `MKNote.App` 编译）**：已 **`Verified (Passed)`**（**32/32 xUnit + 14/14 EditorWeb = 46/46** + 0 警告编译）。
* **`UNV-03` / `UNV-04` / `UNV-05`**：`UNV-03`/`UNV-04` 保持 **`Not Run`** 待真机桌面交互签收；`UNV-05` 随本轮授权构建打包核验。
