# MKNote Next v1.0.0 — 发布就绪检查清单（EGM Phase 11）

* **治理阶段**：EGM Mode B — **Phase 11（发布准备与交付）**
* **评估版本**：`MKNote Next v1.0.0`（Windows 10/11 x64，基线 `main @ db58fed` + 已验收工作区 `M0 + M1 + M2 + M2.5`）
* **检查日期**：2026-12-14
* **最终发布建议**：**`CONDITIONAL GO`（有条件放行 — 具备本地构建候选包与桌面实机冒烟条件；在完成真机桌面手工项 `MAN-01`~`MAN-06`、`iscc` 升级安装实测 `UNV-05` 及用户授权 Git 提交/打标前，不建议直接对外公开发布）**

---

## 1. 13 项发布就绪强制核查表（13-Item Release Checklist）

| 序号 | 检查项 | 状态 | 实证依据与说明 |
| :---: | :--- | :---: | :--- |
| **1** | 全部获批里程碑实施签收 | **`Passed`** | `M0`（9 项）、`M1`（6 项）、`M2`（2 项）及 Phase 10 热修复 `M2.5`（1 Critical + 12 核心 P1 + 9 项 P2/P3）全部完成并经用户验收；`TASK-OPT-01..04` 严格隔离未混入。 |
| **2** | 后端自动化测试套件 | **`Passed`** | `dotnet test tests/MKNote.Tests/MKNote.Tests.csproj -c Release --no-restore`：**32/32 通过**（0 失败，0 跳过，覆盖加密信封、SQLCipher 零明文、三向同步、WebDAV `412`/弱 ETag/重定向拦截、`.mkr` 精度与掉电 `.bak` 自愈）。 |
| **3** | 前端静态型检与自动化测试 | **`Passed`** | `npm --prefix src/MKNote.EditorWeb run typecheck`：**0 错误**（覆盖 `src/` + `tests/`）；`CI=true npm --prefix src/MKNote.EditorWeb test`：**14/14 通过**（0 失败，194ms）。 |
| **4** | 全方案零警告 Release 编译与离线打包 | **`Passed`** | `npm --prefix src/MKNote.EditorWeb run build`（1,759 模块离线输出至 `src/MKNote.App/Assets/EditorWeb`）与 `dotnet build src/MKNote.App/MKNote.App.csproj -c Release -p:Platform=x64 --no-restore`（全局 `TreatWarningsAsErrors=true`）：**0 警告、0 错误**。 |
| **5** | 零阻断级（P0/安全 P1）代码质量缺陷 | **`Passed`** | Phase 10 独立 15 维审计发现的 1 项 Critical（`CQR-01`）及 12 项安全/并发/数据完整性 High（`CQR-02`~`CQR-13`）已在 `M2.5` 全部闭环并附回归测试；剩余 `CQR-14`（次级窗 i18n）与 `CQR-15`（大类解耦）为非阻断演进项，已排入 Phase 13。 |
| **6** | 数据零丢失与永久向后兼容核验 | **`Passed`** | `vault.db` 纯增量演进（新增 `sync_baselines`，永久保留 `notes.title_pinyin`）；8 种加密信封（`MKVK`/`MKVP`/`MKP2`/`MKB1`/`MKN2`/`MKS2`/`MKSE`/`MKSP`）完整兼容；`vault.key` 具备 `.bak` + `WriteThrough` + 掉电自愈；拒绝静默覆盖已有 `vault.db` 或明文库。 |
| **7** | 离线沙箱与安全纵深核验 | **`Passed`** | WebView2 严格离线 CSP + 精确双域 `https://appassets.mknote.local` & `https://vault.mknote.local` + 锁屏 `403` 与 Fail-Closed DOM 清理 + `htmlSanitizer.ts` 排版 CSS 白名单；便携模式完全屏蔽宿主机注册表自启读写。 |
| **8** | 依赖锁文件与开源许可合规 | **`Passed`** | `package-lock.json` **0 改动**；9/9 直接 NuGet 包（4 MIT / 3 Apache-2.0 / 2 Microsoft SDK）与 298/298 npm 包（含 `khroma@2.1.0` MIT 实查）全部核验通过，**0 Copyleft 传染许可**；已生成根目录 [THIRD-PARTY-NOTICES.txt](../../THIRD-PARTY-NOTICES.txt)。 |
| **9** | 第三方竞品品牌词零污染核验 | **`Passed`** | 全受控 `src/`、`tests/`、`docs/`、`README.md`、`AGENTS.md`、`PROJECT-STATUS.md` 自动化正则扫描 **0 命中**。 |
| **10** | 安装包脚本与便携规范核验 | **`Passed (Static)`** | [MKNoteNext.iss](../../installer/MKNoteNext.iss) 保持 `PrivilegesRequired=lowest` + `dialog`、`AppMutex` 与 `SingleInstanceGuard` 精确对齐、`runasoriginaluser` 防 UIPI 隔离 IME；`iscc.exe` 已确认就绪于本机 PATH。（注：若需将根目录 `THIRD-PARTY-NOTICES.txt` 打入安装目录，在构建 `dist/publish-x64` 后复制入发布目录即可，详见部署指南。） |
| **11** | 自包含发布与 Inno Setup 实机打包验证 (`UNV-05`) | **`Not Run`** | 本阶段遵循门禁未擅自执行 `dotnet publish` 与 `iscc installer/MKNoteNext.iss`；须在获批打包命令后于本机执行并核验 `MKNoteNext_Setup_v1.0.0_x64.exe` 升级安装与旧库无损保留。 |
| **12** | 真机桌面交互手工验收 (`MAN-01`~`MAN-06` / `UNV-03`) | **`Not Run`** | 须开发者在真实 Windows 10/11 桌面隔离副本库上实测：中文 IME/TSF 焦点恢复、高分屏三栏拖放、全局热键 `Ctrl+Alt+M/N/F`、最小化托盘+锁屏清 DOM、便携 `MKP2` 解锁与 WebDAV/NAS 端到端同步。 |
| **13** | Git 提交、版本标签与发布说明齐备 | **`Pending User Auth`** | [release-notes.md](./release-notes.md) 与 [deployment-guide.md](./deployment-guide.md) 已就绪；严格遵守 `AGENTS.md §5`，尚未执行 `git commit`、`git tag v1.0.0` 或 `git push`。 |

---

## 2. 发布门禁判定理由（Honest `CONDITIONAL GO` Rationale）

* **为何不是 `NO-GO`**：
  * 全部核心安全、密码学、并发、跨笔记覆写、锁屏绕过、三向同步与便携注册表隔离缺陷（`CQR-01`~`CQR-13`）均已闭环；
  * **46/46** 自动化测试全绿，`MKNote.App` x64 Release 0 警告 0 错误，许可与品牌合规 100% 通过。
* **为何不直接签发无条件 `GO`**：
  * `MAN-01`~`MAN-06`（WinUI 3 + WebView2 真实桌面中文输入法、热键、锁屏、双模式安装包升级）与 `UNV-05`（`dotnet publish` + `iscc` 实机出包冒烟）尚未在交互式桌面执行；
  * 工作区改动尚未经用户授权执行 `git commit` / `git tag`。
* **转正为 `GO` 的最小闭环动作（开发者本机 10–15 分钟）**：
  1. 按 [deployment-guide.md](./deployment-guide.md) §2 执行自包含发布与 `iscc installer/MKNoteNext.iss` 出包；
  2. 在隔离测试目录执行 `MAN-01`~`MAN-06` 冒烟签收；
  3. 用户显式授权后执行 `git commit`、`git tag v1.0.0` 与发布分发。
