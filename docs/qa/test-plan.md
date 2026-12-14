# MKNote Next — 质量保障测试计划（EGM Phase 9）

* **治理阶段**：EGM Mode B — **Phase 9（质量保障 QA）**
* **测试基线**：`main @ db58fed` + `M0 + M1 + M2 + M2.5 + v1.0.1` 全量收敛代码（共 **46 项** 自动化测试）
* **编制日期**：2026-12-14
* **核心测试守则**：
  1. **非破坏性隔离优先**：所有自动化与手工测试必须在 `Path.GetTempPath()` / `os.tmpdir()` 隔离临时目录或隔离副本上执行，**严禁接触用户真实生产知识库**。
  2. **故障路径必测**：覆盖错误口令、截断损坏信封（`< 84B`）、E2EE 模式注入 `MKSP` 明文、跨源/降级重定向、局域网 MITM 证书指纹突变、过期 `.mkr` 日志、恶意 XSS 载荷、LRU 预算淘汰、三向并发冲突与重复导入判重。
  3. **诚实四态记录**：所有用例严格按 `Passed / Failed / Blocked / Not Run` 汇报，绝不虚构覆盖率百分比。

---

## 1. 测试分层与覆盖矩阵

| 测试层级 | 执行引擎 / 工具 | 覆盖范围 | 隔离策略 | 自动化程度 |
| :--- | :--- | :--- | :--- | :---: |
| **L1：后端核心与安全/存储/同步/迁移单测** | `dotnet test`（xUnit 2.9.3，`net10.0`） | `Core` / `Security` / `Storage` / `Sync` / `Migration` 共 **32 项 `[Fact]`** | 每用例独立 `Path.GetTempPath()` 目录并在 `Dispose` 清理 | 全自动 |
| **L2：前端类型严检与纯逻辑回归测试** | `tsc -p tsconfig.test.json --noEmit` + Node 24 `node --test` + `esbuild` | `EditorWeb` HTML 净化/CSS 白名单/XSS、Vim 固定行号/`:set rnu`、`+`/`*` 剪贴板寄存器、Ex 跳转、`DeferredNoteEmitter` 防跨笔记覆写、扩展语法、150+ 离线 Emoji、字数与 `hostBridge` 守卫共 **14 项用例** | `os.tmpdir()` 唯一目录编译并在 `finally` 清理 | 全自动（`CI=true`） |
| **L3：全端构建与零警告门禁** | `vite build` + `dotnet build -c Release -p:Platform=x64 --no-restore` | 全 6 个 C# 工程（含 WinUI 3 `MKNote.App`、`TreatWarningsAsErrors=true`）+ `EditorWeb` 1,759 模块离线打包 | 产物仅写工作区 `bin/`/`obj/`/`Assets/EditorWeb` | 全自动 |
| **L4：依赖许可与合规静态审计** | 本地 `.nuspec` 审计 + `package-lock.json` 扫描 + 正则竞品词扫描 | 9 个直接 NuGet 包、298 个前端直接/传递包、全仓源码/文档竞品词与 `package-lock.json` 零改动校验 | 纯只读扫描 | 全自动 |
| **L5：真机交互桌面手工验收** | Windows 10/11 交互桌面 + `iscc.exe` | 中文 IME/TSF 切窗焦点（`UNV-03`）、双安装模式 Medium IL、全局热键 `Ctrl+Alt+M/N/F`、托盘最小化与锁屏联动、长文行号帧耗时（`UNV-04`）、安装包覆盖升级（`UNV-05`） | 隔离测试库副本（切勿用真实个人库） | 手工实机 |

---

## 2. 自动化测试场景清册（共 46 项）

### 2.1 后端 xUnit 自动化场景（32 项，`tests/MKNote.Tests/CoreAndStorageTests.cs`）
* **加密与主密钥安全（4 项）**：单篇 AES-256-GCM 往返与错密码拒绝；整库 SQLCipher 磁盘零明文扫描；`MKVP` ↔ `MKP2` 升降级/直建/错口令/`< 84B` 截断损坏保护；`vault.key.bak` 掉电自愈与存在 `vault.db` 时拒生新密钥保护。
* **存储、检索、崩溃恢复与自动备份（6 项）**：分类删改/笔记复制移动/精确符号检索/崩溃恢复；过期 `.mkr` 防回滚与启动绝不删用户目录；明文 SQLite 拒绝与同毫秒 `.mkr` 精度防回滚；`BoundedSearchCache` 双重预算 LRU 淘汰；`AutoBackup` 先写验包后删保留手动与无关文件；流式单媒体读取/原子同步回写/单篇历史快照删除。
* **E2EE 同步与 WebDAV 安全（8 项）**：端到端加密同步往返与远端零明文/错口令拒绝；4 种同步策略与墓碑删除；`MKSP` 明文降级硬拒绝与 WebDAV 跨源/降级重定向拦截；`IsPrivateLanHost` 私网/公网边界；TOFU SHA-256 证书指纹固定与 MITM 变更阻断；三向 `EvaluateThreeWaySync`（时钟偏差/首次冲突/相等时间戳）与 `sync_baselines` 持久化 + `ETag` 强弱判断；WebDAV 条件写 `412` / 弱 ETag 跳过 / 404 `If-None-Match: *` / 安全重定向单次阻断不重试；端到端慢时钟双向同步不绕过三向基线与 `RemoteMaster` 更新基线。
* **迁移、判重、多编码与导出（5 项）**：`.mknote` 归档恢复；HTML/MD 文件夹端到端导入导出；单篇/单分类/批量精准导出；无 BOM UTF-16LE / 纯中文 / UTF-8 编码检测；SHA-256 严格判重拦截。
* **核心领域与本地化（9 项）**：`MarkdownAnalyzer` 解析与双链重写；中日英字数统计；中/英/日三语词条；编辑器扩展栏 5 项三语词条校验；内置模板与 `{{date}}` 展开；WCAG 底色对比度；`ShortcutGuard` 保留键拦截；`ShortcutGuard.TryParseGlobalHotKey` 默认热键解析与危险键阻断。

### 2.2 前端 Node 24 自动化场景（14 项，`src/MKNote.EditorWeb/tests/editorCore.test.ts`）
* **安全净化与 XSS（5 项）**：`<script>`/`<iframe>`/`<svg>`/`on*` 剥离；`javascript:`/`vbscript:`/`data:text/html`/`//` 协议拦截与安全 URL 放行；危险内联 `style` 过滤；`escapeHtml` 与属性注入防护；HTML5 斜杠事件/无引号 `style`/CSS 注释转义/`position:fixed`/`srcset` 阻断与 URL `&amp;` 不二次转义。
* **双内核 Vim、固定视觉行号与防覆写（5 项）**：`:set nu/nonu/nu!` 切换与持久化；`:set rnu/nornu/rnu!` 固定行号提示且绝不持久化；Ex `:N`/`$`/`$-N`/`.`/`.+N`/`+N`/`-N` 视觉行号解析与钳制；`+`/`*` 剪贴板寄存器安全覆写与共享 `linewise` 状态；`DeferredNoteEmitter` 静态捕获 `noteId` 与切笔记前 `flush` 杜绝跨笔记覆写。
* **Markdown 扩展语法、离线 Emoji 与运行守卫（4 项）**：围栏代码块掩码与还原；脚注/标题 ID/定义列表/代码块复制头 HTML 后处理；150+ 离线 Emoji 短代码查询；中日英混合字数统计与 Node 24 `hostBridge` 环境守卫。

---

## 3. 真机交互手工验收清单（`L5`，由开发者于隔离副本执行）

| 用例 ID | 验收场景 | 预期结果 | 关联追踪 |
| :--- | :--- | :--- | :---: |
| `MAN-01` | **中文 IME/TSF 焦点恢复**：依次执行托盘唤醒、区域截屏返回、关闭设置弹窗、切换多标签、点击顶部搜索框与标题框 | 返回编辑区可直接弹出中文输入法候选框；点击搜索框/标题框/单篇解锁密码框时绝不被 `editor.focus` 误抢焦点 | `UNV-03` / `ADR-002` |
| `MAN-02` | **双安装模式 UIPI 核验**：分别用「为所有用户安装（提权）+ 立即运行」与「仅当前用户安装 + 立即运行」启动 | 任务管理器/进程完整性检查确认 `MKNote.App.exe` 均以 Medium IL 标准权限启动，中文输入法正常 | `UNV-03` / `UNV-05` |
| `MAN-03` | **全局热键与锁屏门控**：按 `Ctrl+Alt+M`（显隐）、`Ctrl+Alt+N`（新建）、`Ctrl+Alt+F`（搜索），再在**锁屏态**重复按下与点击托盘新建/截屏 | 非锁屏态均正常响应且长按不连发；锁屏态下仅唤醒显示锁屏界面，严禁绕过锁屏新建、搜索或截屏 | `ADR-003` |
| `MAN-04` | **最小化到托盘与自动备份**：在偏好设置开关 `MinimizeToTray` 与自动备份参数，分别在开启/关闭下点击最小化 | 开启时隐藏至托盘且从托盘恢复后窗口正常还原（不卡最小化态）；自动备份在目标目录生成合规 `Z.mkbackup` 且不向宿主机 `%TEMP%` 留痕 | `ADR-004` / `ADR-006` |
| `MAN-05` | **固定视觉行号与 PDF 导出**：在富文本、Markdown 实时预览、Markdown 阅读态点击不同行，并导出 PDF | 三态均恒定显示 `1, 2, 3...` 静态视觉行号不跳变，导出 PDF 自动隐藏行号且完整保留公式与图表 | `REQ-EDIT-04` / `UNV-04` |
| `MAN-06` | **单篇加密快照清理与便携日志**：对含历史版本的笔记开启单篇加密（勾选清理旧快照）；便携模式下触发日志写入 | `revisions.db` 中该笔记旧明文快照被清空；便携模式日志仅写入 `<AppDir>\Data\Logs` | `TASK-M1-05` |
| `MAN-07` | **跨笔记快速切换防覆写**：在笔记 A 末尾连续输入后 200ms 内立刻切换至笔记 B 或按 `:wq` / `ZZ` | 笔记 A 末字完整落盘，笔记 B 内容零串号覆写 | `CQR-01` / `DRF-G1` |
| `MAN-08` | **便携模式 `MKP2` 与注册表零污染**：在独立目录建 `portable.flag` 启动，升级 `MKP2` 强口令并重启检验 | 偏好设置隐藏开机自启项、宿主机 `HKCU\...\Run` 零读写变更、`MKP2` 正确/错误口令行为符合预期 | `CQR-13` / `DRF-G2` |
