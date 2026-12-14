# AGENTS.md — MKNote Next 代理工程规范与协作总纲（EGM Phase 7）

* **治理阶段**：EGM Mode B — **Phase 7（代理工程规范定稿）**
* **适用仓库**：MKNote Next（Windows 10/11 x64 本地优先加密知识库：`.NET 10 + WinUI 3 / Windows App SDK 1.8 + SQLCipher AES-256 + WebView2 离线双内核`）
* **基线提交**：`main @ db58fed`
* **生效日期**：2026-12-14

---

## 1. 项目身份与文档权威索引（Single Sources of Truth）

任何代理在修改代码或文档前，必须以以下受控文档为唯一工程真相源（不再采信历史规格快照 `docs/MKNote_Next_Development_Spec.md`）：

| 领域 | 权威文档 |
| :--- | :--- |
| 全局状态与门禁进度 | [PROJECT-STATUS.md](./PROJECT-STATUS.md) |
| 仓库拓扑与目录契约 | [docs/SITEMAP.md](./docs/SITEMAP.md) 及各子目录 `README.md` |
| 需求基线与决议日志 | [requirements-analysis.md](./docs/requirements/requirements-analysis.md)、[feature-list.md](./docs/requirements/feature-list.md)、[open-questions.md](./docs/requirements/open-questions.md) |
| 技术选型与风险台账 | [technology-research.md](./docs/research/technology-research.md)、[technology-comparison.md](./docs/research/technology-comparison.md)、[technical-risks.md](./docs/research/technical-risks.md) |
| 正式系统/安全/存储/编辑器架构 | `docs/architecture/{system,security,data-and-storage,editor-and-bridge}-architecture.md` |
| 架构决策记录（ADR） | `docs/adr/ADR-001` ~ `ADR-007` |
| 审查与收敛追踪 | [goldfish-architecture-review.md](./docs/audits/goldfish-architecture-review.md)、[review-resolution.md](./docs/audits/review-resolution.md)、[code-quality-report.md](./docs/audits/code-quality-report.md)、[architecture-drift-report.md](./docs/audits/architecture-drift-report.md) |
| 里程碑与迭代规划 | [milestones.md](./docs/development/milestones.md)、[development-roadmap.md](./docs/development/development-roadmap.md)、[task-breakdown.md](./docs/development/task-breakdown.md)、[next-version-requirements.md](./docs/requirements/next-version-requirements.md)、[next-version-plan.md](./docs/development/next-version-plan.md) |
| 质量保障与发布交付 | [test-plan.md](./docs/qa/test-plan.md)、[test-report.md](./docs/qa/test-report.md)、[known-issues.md](./docs/qa/known-issues.md)、[release-checklist.md](./docs/release/release-checklist.md)、[release-notes.md](./docs/release/release-notes.md)、[deployment-guide.md](./docs/release/deployment-guide.md)、[THIRD-PARTY-NOTICES.txt](./THIRD-PARTY-NOTICES.txt) |

---

## 2. 主编码代理职责与边界（Primary Coding Agent）

主编码代理（协调者 / 实施者）承担端到端工程交付责任，并严格受以下边界约束：

1. **按获批里程碑执行**：仅执行当前用户显式批准的单一里程碑（如 `M0`）内已拆解的 `TASK-*` 任务；每完成一个里程碑必须**立即停止**，输出实测验证证据并等待用户验收，严禁自行越界进入下一里程碑（`M1`/`M2`）或私自实现隔离区 `TASK-OPT-*`。
2. **代码实证优先**：改动任何模块前必须阅读目标源码与对应目录 `README.md`，严禁仅凭记忆或文档宣称假设方法名、协议字段或行号。
3. **小步精准变更**：单任务严格限定在任务拆解规定的 **1–3 个模块**内，禁止顺手执行无关重构或格式化无关文件；交接前必须核对 `git diff --stat`。
4. **中文代码注释规范**：新增公共类、方法、核心算法与安全守卫代码应编写准确简洁的中文 XML / JSDoc / 行内注释，阐明意图与不变式。

---

## 3. 辅助与审查代理角色矩阵（Helper & Goldfish Reviewer Agents）

| 代理角色 | 权限模式 | 适用时机 | 强制约束 |
| :--- | :---: | :--- | :--- |
| **Research Agent (`research`)** | 只读 | 大范围代码调研、跨模块符号追踪、文档交叉检索 | 不修改文件，仅返回精确 `file:line` 实证 |
| **Hostile Design Critic (`egm-design`)** | 隔离只读 | Phase 4 架构审查 / Phase 10 安全与架构深度审查 | 全新隔离上下文，专注威胁模型、并发失效与边界漏洞 |
| **Codebase Fact Verifier (`egm-codebase-details`)** | 隔离只读 | Phase 4 / Phase 10 / Phase 12 代码与文档事实核对 | 逐项核验魔数、表结构、IPC、行号与测试实证 |
| **Implementation Readiness (`egm-implementation-readiness`)** | 隔离只读 | Phase 4 / 重大 ADR 编码前把关 | 拦截隐性前提、未定义协议与冲突保留表 |
| **Structural Auditor (`egm-structural`)** | 隔离只读 | Phase 4 / Phase 12 跨文档追溯与语法校验 | 核验 `REQ/OQ/DEC/RISK/ADR/TASK` 闭环与 Mermaid 语法 |

> 独立审查代理必须始终运行于**全新隔离上下文（Fresh-Context Read-Only）**，禁止由主编码代理自审替代 Phase 4 或 Phase 10 独立审计。

---

## 4. EGM 13 阶段受控治理协议（EGM Lifecycle & Gate Discipline）

1. **门禁不可跳过**：每个阶段（Phase 0–13）交付对应受控文档或代码验证报告后，必须在门禁处暂停等待用户确认。
2. **绝不提前标 `Resolved`**：在 `review-resolution.md` 与 `PROJECT-STATUS.md` 中，仅当代码修复已实际编写并经自动化测试验证通过（或纯文档修正已实地落盘核验）后，才可将对应条目状态从 `Accepted` 更新为 `Resolved`。
3. **ADR 状态纪律**：`docs/adr/ADR-*.md` 在对应里程碑尚未实施签收前保持 `Proposed`；待里程碑验收通过后再按实更迭状态。
4. **隔离未获批项**：所有暂缓或未获批的增强需求一律隔离于 `TASK-OPT-*`，绝不夹带进入 `M0`/`M1`/`M2`。

---

## 5. 不可逾越工程红线（Hard Red Lines）

任何代理在任何情况下**严禁**触犯以下 7 条红线：

1. **零数据丢失与永久向后兼容**：严禁删除或重命名既有 `vault.db` 表或列（包括永久冻结的 `notes.title_pinyin`）；严禁破坏 `MKVK`、`MKVP`、`MKP2`、`MKB1`、`MKN2`、`MKS2`、`MKSE` 既有二进制信封解析兼容；严禁重置用户配置或在启动时静默删除用户目录/文件。
2. **零明文落盘与零外链泄露**：严禁将笔记正文/附件以明文写入磁盘或 `%TEMP%`；严禁在 `MKNote.EditorWeb` 引入任何外部 CDN 字体/脚本/图片或绕过 `OnWebResourceRequested` `403` 拦截。
3. **零第三方竞品品牌名称**：所有受控源码、注释、测试、安装脚本、根目录 `README.md` 与 `docs/` 文档中**严禁**出现第三方竞品笔记/云同步/编辑器产品品牌词。
4. **零绕过安全边界**：严禁试图绕过沙箱代理、篡改宿主机证书库、修改系统注册表凭据或绕过访问控制检查；遇环境阻断应诚实报告 `Blocked`。
5. **零私自 Git 变更与发布**：未经用户显式指令，严禁执行 `git commit`、`git push`、`git tag`、删除分支或对外发布安装包。
6. **零虚构测试结果**：严禁捏造未运行测试的通过结论或覆盖率百分比；未运行的项必须如实报告 `Blocked` 或 `Not Run`。
7. **零接触真实用户数据**：所有自动化与手工测试必须在 `Path.GetTempPath()` / `os.tmpdir()` 隔离临时目录或隔离副本上运行，严禁直接读写用户的真实生产知识库目录。

---

## 6. 架构分层与单向依赖守则（Layered DAG & Module Ownership）

必须严格维护单向无环项目依赖图（`App → Migration/Sync/Storage/Security/Core`；`Migration → Storage/Core`；`Sync → Security/Core`；`Storage → Security/Core`；`Security → Core`；`Tests → Core/Security/Storage/Sync/Migration`）：

* **`MKNote.Core` 零外部 NuGet 红线**：严禁向 `MKNote.Core.csproj` 添加任何外部 NuGet 包，确保其始终可纯离线快速编译与被全层复用。
* **职责归位**：加密原语归 `Security`、SQLCipher 与媒体池归 `Storage`、同步协议归 `Sync`、导入导出判重归 `Migration`、WinUI 3 宿主与 Win32/WebView2 集成归 `App`、离线编辑器渲染与 Vim/视觉行号归 `EditorWeb`。
* **大文件串行编辑**：`MainWindow.xaml.cs`（~4,000 行）属于高冲突热点文件，禁止多个子代理并发修改同一文件。

---

## 7. 安全、加密与离线沙箱铁律（Security, Cryptography & WebView2 Sandbox）

1. **敏感内存清零**：所有口令派生密钥、临时明文缓冲使用完毕后必须在 `finally` 块中调用 `CryptographicOperations.ZeroMemory`；口令校验必须使用 `CryptographicOperations.FixedTimeEquals`。
2. **魔数与抗降级约束**：
   * 主密钥信封：`MKVK`（DPAPI）、`MKVP`（便携免口令，文档须诚实披露其仅防直读不抗离线逆向）、`MKP2`（PBKDF2-SHA512 310,000 次 + `MKB1`，有效最小长度 84B）；
   * 同步信封：`MKS2`（PBKDF2-SHA512 210,000 次 + HKDF-SHA256）、`MKSE`（旧版只读兼容）、`MKSP`（仅限显式关闭 E2EE 时使用，**`expectE2ee == true` 时必须硬拒绝**）。
3. **WebView2 纵深防御**：
   * 前端渲染外部/导入 Markdown 与 HTML 前必须执行严格白名单 HTML 净化，禁止未转义拼装 `.innerHTML`，并启用离线严格 CSP；
   * 宿主 `NewWindowRequested` 必须校验 `args.IsUserInitiated`；`PermissionRequested` 必须同时校验 `https` 与 `appassets.mknote.local`；`OnWebResourceRequested` 仅放行精确双域 `https://appassets.mknote.local` 与 `https://vault.mknote.local`（锁屏态拒 `vault.mknote.local` 返回 `403`），采用 `args.GetDeferral()` 异步返回并附带 `X-Content-Type-Options: nosniff` 与 `Content-Security-Policy: sandbox`；`doc.savePastedAsset` 必须校验体积上限与 MIME 白名单；`ShellRoot_KeyDown` 首行拦截锁屏态快捷键。
4. **WebDAV 传输安全**：重定向严禁 `https → http` 降级，严禁向跨主机/跨端口目标透传 `Authorization: Basic`；自签证书开关永久限定于私网/回环/链路本地主机。
5. **锁屏边界**：触发 `ShowAppLockOverlay()` 时同步清理编辑器 DOM（`editor.clear`）与内存检索缓存，且外部快捷入口（托盘菜单/全局热键）在锁屏态下严禁绕过锁屏执行新建、搜索或截屏。

---

## 8. 数据模型与向后兼容零丢失契约（Schema & Zero-Data-Loss Invariants）

* 所有 `vault.db` 变更仅允许**纯增量向后兼容**（`CREATE TABLE IF NOT EXISTS` 或可空/带默认值的 `ALTER TABLE ADD COLUMN`），严禁 `DROP COLUMN` 或重命名现有列。
* 清理孤立 `media_blobs` 前必须同时校验 `attachments.sha256` 与 `global_assets.sha256` 引用。
* 重封装 `vault.key`（`MKVP` ↔ `MKP2`）必须先留 `.bak`、以 `FileOptions.WriteThrough` + `Flush(true)` 写盘并回读验签后再原子替换，确保 U 盘掉电不损库。
* `.mkr` 崩溃恢复必须核验 `rec.SavedAt > note.UpdatedAt`，绝不用过期日志静默回滚新正文。

---

## 9. C# / .NET 10 / WinUI 3 编码规范（Backend & Desktop Standards）

* 全局继承 `Directory.Build.props`：`LangVersion=14`、`Nullable=enable`、`ImplicitUsings=enable`、`TreatWarningsAsErrors=true`；**任何 C# 改动均不得引入编译器警告或禁用全局警告红线**。
* Win32 窗口子类化必须采用 `Comctl32` `SetWindowSubclass` / `DefSubclassProc` / `RemoveWindowSubclass`（严禁 `SetWindowLongPtr(GWLP_WNDPROC)`），明确分配不冲突的 `uIdSubclass`（`SystemTrayService` 占用 `4201`，`GlobalHotKeyService` 使用 `4202`），固定持有委托防 GC 回收，回调内强制 `try/catch` + `DispatcherQueue.TryEnqueue`，并在 `WM_NCDESTROY` 与 `Closed` 双路径幂等反注册。
* SQLite 备份与耗时 IO 必须在后台线程执行，配合 `CancellationToken` 与异步互斥控制，禁止阻塞 WinUI 3 UI 线程。

---

## 10. TypeScript / Vite / 双内核编辑器编码规范（`MKNote.EditorWeb` Standards）

* **固定视觉行号铁律**：富文本与 Markdown（编辑态与阅读态）统一按视觉折行输出静态递增 `1, 2, 3...` 编号，**严禁引入随光标跳变的相对行号**；导出 PDF 与打印态自动隐藏行号。
* **CodeMirror 6 读写分离**：`mdVisualLineNumbers.ts` 中所有布局测量必须通过 `ViewPlugin` + `view.requestMeasure({ read, write })` 执行，禁止在 `ViewUpdate` 或 `gutter.lineMarker` 同步读取 DOM 几何属性。
* **Vim 剪贴板安全挂载**：严禁重复调用 `Vim.defineRegister('+', ...)`（会抛出 `Register already defined +` 致初始化白屏），须在 `try/catch` 中接管 `Vim.getRegisterController().registers['+']`；严禁在 `focusin` 自动调用 `navigator.clipboard.readText()`。
* **纯逻辑可测性与环境守卫**：浏览器全局对象访问（如 `hostBridge.ts` 中的 `window`）必须具备 `typeof window !== 'undefined'` 守卫；新增解析器、Ex 命令与聚类算法优先拆为无 DOM 纯 TS 模块。
* **PRI249 打包防警告**：保持 `vite.config.ts` 中 `sanitizeFileName`（将 `.esm` 转为 `_esm`）与 `base: './'` 离线配置不被破坏。

---

## 11. WebView2 双向 JSON-RPC 桥接契约规范（IPC Contract Rules）

* 统一消息信封：`{ "type": "request" | "event", "method": "<domain.action>", "payload": <object> }`。
* 任何新增或修改 IPC 方法（如 `M0` 新增 `editor.focus`），必须同步更新：
  1. `src/MKNote.App/Views/MainWindow.xaml.cs`
  2. `src/MKNote.EditorWeb/src/main.ts` 及对应内核控制器
  3. [docs/architecture/editor-and-bridge-architecture.md](./docs/architecture/editor-and-bridge-architecture.md) §2 契约表
* `editor.setViewMode` 枚举严格限定为 `'live' | 'split' | 'reading'`；`editor.loadDocument` 格式键名严格为 `format`（`'rich_html' | 'markdown'`）。

---

## 12. 依赖管理、锁文件保护与开源许可卫生（Dependency & License Hygiene）

* 未经用户显式批准，**严禁**新增 NuGet 包或 npm 依赖，**严禁**在无关任务中改动 `src/MKNote.EditorWeb/package-lock.json` 或执行大版本跨级升级（`isSemVerMajor: true` 必须先评估破坏性与 CVE 影响范围再申请审批）。
* 保持前端零 GPL/AGPL/LGPL 依赖记录；全部 9 个直接 NuGet 包与 298 个 npm 包已核验并生成 [THIRD-PARTY-NOTICES.txt](./THIRD-PARTY-NOTICES.txt)，后续任何依赖增删改均须同步更新该声明文件。

---

## 13. 构建、类型检查与自动化测试命令标准（Build, Typecheck & Test Commands）

| 检查项 | 标准命令（在仓库根目录执行，均非交互单次退出） |
| :--- | :--- |
| 前端类型检查（含测试文件） | `npm --prefix src/MKNote.EditorWeb run typecheck`（执行 `tsc -p tsconfig.test.json --noEmit`） |
| 前端自动化测试 | `CI=true npm --prefix src/MKNote.EditorWeb test`（Node 24 `node --test` + `esbuild`，14 项用例，零 watch 挂起） |
| 前端离线打包 | `npm --prefix src/MKNote.EditorWeb run build`（输出至 `src/MKNote.App/Assets/EditorWeb`） |
| `MKNote.Core` 离线零警告编译 | `dotnet build src/MKNote.Core/MKNote.Core.csproj -c Release --no-restore` |
| 全方案后端测试（含离线缓存 `--no-restore`） | `dotnet test tests/MKNote.Tests/MKNote.Tests.csproj -c Release --no-restore`（32 项 xUnit `[Fact]`） |
| Windows x64 自包含发布 | `dotnet publish src/MKNote.App/MKNote.App.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=false -o dist/publish-x64`（并同步复制 `THIRD-PARTY-NOTICES.txt`） |
| Inno Setup 6 安装包打包 | `iscc installer/MKNoteNext.iss`（已内置自动收录 `THIRD-PARTY-NOTICES.txt`） |

---

## 14. 测试数据隔离与故障路径测试原则（Test Isolation & Failure-Path Discipline）

1. **隔离临时目录**：所有 `.NET` 测试必须在 `Path.Combine(Path.GetTempPath(), ...)` 下创建唯一目录并在 `finally` 清理；前端测试打包产物必须输出至 `os.tmpdir()` 并在 `finally` 清理，严禁污染工作区。
2. **必测故障路径与最坏顺序**：不得只测 Happy Path，必须覆盖错误口令、截断/损坏信封（`< 84B`）、E2EE 模式注入 `MKSP` 明文、过期 `.mkr` 旧于库内正文、恶意 XSS 载荷、跨源/降级重定向以及重复内容 SHA-256 拦截。
3. **测试文件强制入型检**：`tsconfig.test.json` 必须包含 `tests/**/*.ts`，防止测试代码静默绕过 TypeScript 严检。
4. **Node 24 全局陷阱注意**：Node 21+ 已内置 `globalThis.navigator`（`navigator.onLine === undefined`），严禁在跨环境代码中写 `!navigator.onLine` 误判离线态，需显式使用 `navigator.onLine === false`。

---

## 15. 沙箱环境限制与诚实报告规范（Honest Reporting）

每次执行验证命令后，必须按四态标准如实汇报结果，绝不混淆：

* **`Passed`**：命令在本轮实际执行且退出码为 `0`，附精确命令与通过数量。
* **`Failed`**：命令执行失败，附精确报错信息与根因分类（Code Bug / Test Bug / Config Issue）。
* **`Blocked`**：因外部环境限制无法执行（如受限沙箱代理阻断联网 `dotnet restore` 触发 `NU1301: PartialChain`；若本机已有 NuGet 缓存则可用 `--no-restore` 离线运行全量编译测试），必须显式注明 **`Blocked (Environment Issue)`** 及本机复验命令。
* **`Not Run`**：明确尚未执行（如待开发者真机桌面实测的中文 IME 与 `ISCC.exe` 打包项 `UNV-03`/`UNV-05`）。

---

## 16. 本地化（中/英/日三语）与界面无障碍规范（i18n & UX Standards）

* 所有新增面向用户的界面文案、弹窗、状态栏与错误提示必须同步补齐 `src/MKNote.Core/Localization/Strings.cs` 的**简体中文 / English / 日本語**三语键值，严禁在 UI 代码中长期遗留硬编码单语文案。
* 主题与护眼底色扩展须通过 `BackgroundPreset` 对比度验证；焦点协调（`ADR-002`）不得抢占用户主动聚焦的原生输入框（搜索框、标题框、密码解锁框与打开的弹窗）。

---

## 17. 安装包（Inno Setup 6）与便携模式约束（Packaging & Portable Mode Rules）

* `installer/MKNoteNext.iss` 保持按用户低权限默认安装（`PrivilegesRequired=lowest` + `PrivilegesRequiredOverridesAllowed=dialog`），且 `[Run]` 必须保留 `runasoriginaluser`（`ADR-002`）防止提权安装后触发 UIPI 隔离中文输入法。
* 便携模式通过 `<AppDir>\portable.flag` 或 `<AppDir>\Data` 识别，全部数据、自动备份临时目录与脱敏日志必须向 `<AppDir>\Data` 收口，严禁向宿主机注册计划任务或残留明文副本。

---

## 18. 文档同步与漂移防控规则（Documentation Sync & Anti-Drift）

* 代码变更触及模块边界、加密协议、Schema、IPC、快捷键目录或打包命令时，必须在同一里程碑内同步更新对应子目录 `README.md`、架构文档与根目录 `README.md`。
* 任何对 `review-resolution.md` 与 `PROJECT-STATUS.md` 的更新，必须以实际代码与验证输出为依据；严禁在文档中残留过期行号、不存在路径或未实现功能宣称。

---

## 19. Git 工作流、禁止入库清单与提交门禁（Git Sovereignty & Untracked Hygiene）

* **提交前强制核验**：汇报前运行 `git diff --stat` 与 `git status --short`，确认零意外修改锁文件、依赖清单或无关源码。
* **永久禁止纳入 Git 提交的本地未跟踪目录/文件**：
  * 构建与依赖目录：`dist/`、`src/MKNote.App/Assets/EditorWeb/`、`src/MKNote.EditorWeb/node_modules/`、`bin/`、`obj/`
  * 本地样本与索引缓存：`Import_content/`、`.memsearch/`
  * 根目录外部参考资料：`Vim Cheat Sheet.html`、`Vim Cheat Sheet_files/`、`Markdown 语法速查表 _ Markdown 教程.pdf`、`MKNote_Next_开发审计报告.md`
* 所有 `git commit` / `git push` 均须由用户显式授权后执行。

---

## 20. 阶段与里程碑交接模板（Standard Handoff Template）

每完成一个 EGM 阶段或单一里程碑（如 `M0`）时，主编码代理必须按以下统一格式向用户交接并在门禁暂停：

```markdown
### 交接摘要（<Phase X / Milestone Mx>）
- **基线提交**：`main @ <hash>`
- **完成任务清单**：`TASK-...`（逐项列明修改文件与可点击 `file:///` 链接）
- **变更面核验（`git diff --stat`）**：列出改动文件数与增删行数，确认锁文件与红线文件无意外变更
- **验证结果（诚实四态）**：
  - `Passed`：<精确命令 + 通过计数>
  - `Failed`：<无 / 精确错误与根因>
  - `Blocked`：<环境阻塞项 + 开发者本机复验命令>
  - `Not Run`：<真机手工验证项，关联 `UNV-*`>
- **安全与合规核验**：竞品词扫描（0 命中）、磁盘零明文、零数据丢失兼容性确认
- **下一步门禁**：明确指出下一阶段/里程碑范围，等待用户回复确认后再启动
```
