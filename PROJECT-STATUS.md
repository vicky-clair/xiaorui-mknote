# MKNote Next — 项目治理状态总览（PROJECT-STATUS）

* **治理体系**：EGM Mode B（全 13 阶段正式工程治理）
* **当前阶段**：**EGM Mode B 全 13 阶段已全部交付完成（Phase 13 `Done (Awaiting Final Gate)`）** — 等待用户终审并授权后续动作（如 `v1.0.0` 真机冒烟/出包/`git commit` 或启动 `v1.0.1`）
* **源码基线**：`main @ db58fed`（工作区含 `M0 + M1 + M2 + M2.5` 完整验证代码，尚未执行 `git commit` / `git push`）
* **最后更新**：2026-12-14

---

## 1. EGM 13 阶段进度看板

| 阶段 | 名称 | 状态 | 核心交付物 |
| :---: | :--- | :---: | :--- |
| **Phase 0** | 知识地图与契约建图 | `Done (Approved)` | [docs/SITEMAP.md](./docs/SITEMAP.md) + 9 个子目录 `README.md` |
| **Phase 1** | 需求分析与边界收敛 | `Done (Approved)` | [requirements-analysis.md](./docs/requirements/requirements-analysis.md)、[feature-list.md](./docs/requirements/feature-list.md)、[open-questions.md](./docs/requirements/open-questions.md) |
| **Phase 2** | 技术调研与风险评估 | `Done (Approved)` | [technology-research.md](./docs/research/technology-research.md)、[technology-comparison.md](./docs/research/technology-comparison.md)、[technical-risks.md](./docs/research/technical-risks.md) |
| **Phase 3** | 正式技术架构与 ADR | `Done (Approved)` | `docs/architecture/*.md`（4 份）+ `docs/adr/ADR-001..007`（全部 `Accepted`） |
| **Phase 4** | 独立 Goldfish 架构审查 | `Done (Approved)` | [goldfish-architecture-review.md](./docs/audits/goldfish-architecture-review.md)（4 独立只读子代理，21 项发现） |
| **Phase 5** | 审查收敛与基线固化 | `Done (Approved)` | [review-resolution.md](./docs/audits/review-resolution.md)、本文件 `PROJECT-STATUS.md`、全量 Phase 0–3 文档与 ADR 收敛 |
| **Phase 6** | 路线图与任务拆解 | `Done (Approved)` | [milestones.md](./docs/development/milestones.md)、[development-roadmap.md](./docs/development/development-roadmap.md)、[task-breakdown.md](./docs/development/task-breakdown.md) |
| **Phase 7** | 工程规范与协作手册 | `Done (Approved)` | [AGENTS.md](./AGENTS.md)（完整 20 节项目定制工程总纲） |
| **Phase 8 (`M0`)** | 受控里程碑 `M0` 实施 | `Done (Approved)` | `TASK-M0-01..09` 已签收（`ADR-001/002/005` 已转 `Accepted`） |
| **Phase 8 (`M1`)** | 受控里程碑 `M1` 实施 | `Done (Approved)` | `TASK-M1-01..06` 已签收（`ADR-003/004/006/007` 已转 `Accepted`） |
| **Phase 8 (`M2`)** | 受控里程碑 `M2` 实施 | `Done (Approved)` | `TASK-M2-01..02` 已签收（Phase 4 全量 `21/21` 发现闭环） |
| **Phase 9** | 质量保障（QA） | `Done (Approved)` | [test-plan.md](./docs/qa/test-plan.md)、[test-report.md](./docs/qa/test-report.md)、[known-issues.md](./docs/qa/known-issues.md)（39/39 自动化测试全绿 + 9/9 NuGet 许可实地核验） |
| **Phase 10** | 独立 15 维代码质量审计 | `Done (Approved)` | [code-quality-report.md](./docs/audits/code-quality-report.md)（3 名独立只读子代理，15 维度 36 项去重发现 + 精确文件/符号覆盖矩阵） |
| **Phase 10 (`M2.5`)** | P0/P1 安全与数据完整性热修复 | `Done (Approved)` | 闭环 `CQR-01`（Critical）及 12 项核心 P1 + 9 项 P2/P3；**46/46** 自动化测试全绿（32 xUnit + 14 EditorWeb）+ `MKNote.App` x64 Release 0 警告 0 错误 |
| **Phase 11** | 发布准备与交付 | `Done (Approved)` | [release-checklist.md](./docs/release/release-checklist.md)（13 项检查 · `CONDITIONAL GO`）、[release-notes.md](./docs/release/release-notes.md)、[deployment-guide.md](./docs/release/deployment-guide.md)、[THIRD-PARTY-NOTICES.txt](./THIRD-PARTY-NOTICES.txt) |
| **Phase 12** | 架构与文档漂移审计 | `Done (Approved)` | [architecture-drift-report.md](./docs/audits/architecture-drift-report.md)（2 名独立只读子代理：0 代码级未授权漂移、1 项 ID 冲突、31 项文档滞后、8 项实现缺口、6 项待真机验证） |
| **Phase 13** | 下一版本需求与迭代规划 | `Done (Awaiting Gate)` | [next-version-requirements.md](./docs/requirements/next-version-requirements.md)（5 Bug Fixes / 5 Enhancements / 4 RFCs）、[next-version-plan.md](./docs/development/next-version-plan.md)（`v1.0.1` → `v1.1.0` → `v1.2.0` 演进路线） |

---

## 2. 架构决策记录（ADR）状态台账

> 全部 7 份 ADR 均已于 Phase 8（`M0`–`M2`）及 `M2.5` 实施验收并转为 `Accepted`。

| ADR | 主题 | 状态 | 目标里程碑 |
| :--- | :--- | :---: | :---: |
| [ADR-001](./docs/adr/ADR-001-editorweb-zero-dep-testing.md) | `EditorWeb` 零依赖 Node 24 `node:test` 基座 + `MKP2` 独立边界测试 | `Accepted` | `M0` |
| [ADR-002](./docs/adr/ADR-002-ime-tsf-focus-and-uipi-hardening.md) | WinUI 3 ↔ WebView2 IME/TSF 焦点协调（新增 `editor.focus`）+ 安装包 `runasoriginaluser` | `Accepted` | `M0` |
| [ADR-003](./docs/adr/ADR-003-win32-global-hotkey-subclassing.md) | `Comctl32` `SetWindowSubclass` (`uIdSubclass=4202`) Win32 全局热键与锁屏门控 | `Accepted` | `M1` |
| [ADR-004](./docs/adr/ADR-004-in-process-auto-backup-rotation.md) | 进程内 `PeriodicTimer` 自动备份、先写验包后删轮转与设置 UI | `Accepted` | `M1` |
| [ADR-005](./docs/adr/ADR-005-schema-backward-compat-and-line-number-policy.md) | 冻结 `notes.title_pinyin` 兼容列 + 全链路清理前后端相对行号残留 | `Accepted` | `M0` |
| [ADR-006](./docs/adr/ADR-006-minimize-to-tray-and-floating-toolbar.md) | `MinimizeToTray` 最小化托盘协同状态机 + `ShowFloatingToolbar` 兼容冻结 | `Accepted` | `M1` |
| [ADR-007](./docs/adr/ADR-007-security-hardening-xss-e2ee-webdav.md) | 离线渲染 XSS/CSP、E2EE `MKSP` 防降级、WebDAV 重定向、掉电安全与零数据丢失加固 | `Accepted` | `M0` / `M1` / `M2` |

---

## 3. Phase 4 审查收敛与待执行代码修复摘要

* **已闭环项（`Resolved`：21/21 全量闭环）**：Phase 5 纯文档 10 项 + `M0` 闭环 5 项 + `M1` 闭环 4 项 + `M2` 闭环 2 项（`GAR-05`、`GAR-11`）。
* **剩余待执行项（`Accepted`：0 项）**：全部已获批任务（`M0`–`M2` 共 17 项）实施与自动化测试通过；未获批/延期项继续隔离于 `TASK-OPT-01..04`。

---

## 4. 环境阻塞与待实测基线（诚实台账）

| 编号 | 事项 | 当前状态 | 说明 |
| :--- | :--- | :---: | :--- |
| `UNV-01` | 9 个直接 NuGet 包与 298 个 npm 包许可证核验 | `Verified (Passed)` | 已实地核验全部 9 个 NuGet `.nuspec`（4 MIT、3 Apache-2.0、2 Microsoft WinAppSDK/WinSDK License）与 298 个 npm 包（含 `khroma@2.1.0` MIT，0 Copyleft），并生成 [THIRD-PARTY-NOTICES.txt](./THIRD-PARTY-NOTICES.txt) |
| `UNV-02` | 全量自动化测试与 `MKNote.App` 零警告编译 | `Verified (Passed)` | 已实测通过：`32/32` xUnit + `14/14` EditorWeb（共 **46/46**）、`MKNote.App` x64 Release 0 警告 0 错误 |
| `UNV-03` | 真机桌面中文 IME/TSF 与双安装模式 Medium IL 验证 | `Unverified` | 纳入 Phase 9 交互式桌面手工验收清单 |
| `UNV-04` | 万字/十万字长文档视觉行号帧耗时基准 | `Unverified` | 后续性能采集项 |
| `UNV-05` | Inno Setup 6（`ISCC.exe`）打包与升级安装验证 | `Partially Verified` | 已实测完成自包含发布与 `iscc installer/MKNoteNext.iss` 出包（`dist/MKNoteNext_Setup_v1.0.0_x64.exe`，内置 `THIRD-PARTY-NOTICES.txt`）；升级覆盖实机交互留待桌面验证 |

---

## 5. 不可逾越工程红线

1. **零数据丢失与永久向后兼容**：严禁删除/重命名既有 `vault.db` 列（含 `notes.title_pinyin`），严禁破坏 `MKVK`/`MKVP`/`MKP2`/`MKB1`/`MKN2`/`MKS2`/`MKSE` 解析兼容，严禁重置用户配置。
2. **零第三方竞品名称**：仓库内全部受控源码与文档严禁出现第三方竞品笔记/云盘/编辑器品牌词。
3. **受控里程碑边界与 Git 主权**：未获用户显式审批绝不跨入下一里程碑，绝不私自执行 `git commit`、`git push` 或打包发布。
