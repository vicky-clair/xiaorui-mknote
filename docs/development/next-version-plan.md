# MKNote Next — 下一版本演进路线图与迭代计划（EGM Phase 13）

* **治理阶段**：EGM Mode B — **Phase 13（下一版本需求与迭代规划）**
* **基线版本**：`MKNote Next v1.0.0`（Release Candidate，46/46 自动化测试全绿 + 0 警告编译）
* **更新日期**：2026-12-14
* **执行纪律**：全部下一版本迭代继续遵守 [AGENTS.md](../../AGENTS.md) 20 条规范与 EGM 门禁制度——**单里程碑获批后方可编码、零数据丢失向后兼容、零外部 CDN、零竞品品牌词、零未经授权 Git 提交与发包**。

---

## 1. 迭代总览与依赖拓扑

```mermaid
flowchart LR
    V100["v1.0.0 RC（真机冒烟 MAN-01..06 & 出包 UNV-05）"] --> V101["v1.0.1 补丁版（微缺口修复 + 全文档同步）"]
    V101 --> V110["v1.1.0 体验增强版（全三语 + 热键 UI + a11y + 运维日志）"]
    V110 --> RFC["v1.2.0 前置 RFC 评审（4 大类拆分 + FTS5/长文基准）"]
    RFC --> V120["v1.2.0 架构演进版（分域解耦 + 性能优化 + 可选增强）"]
```

| 目标版本 | 定位 | 核心范围（需求 ID） | 预计改动面 | 风险等级 |
| :---: | :--- | :--- | :---: | :---: |
| **`v1.0.0` 签收** | 正式发布门禁转正 | `MAN-01`~`MAN-06` 真机冒烟 + `UNV-05` `iscc` 出包升级 + 用户授权 `git commit`/`tag` | 0 行源码 | Low |
| **`v1.0.1`** | 缺陷与文档漂移收口 | `NVR-BUG-01` ~ `NVR-BUG-05`（2 项微缺口 + `.iss` 许可收录 + 31 项文档同步 + 锁/释放收口） | ~6 源码/脚本文件 + 受控文档 | Low |
| **`v1.1.0`** | 体验、运维与测试增量 | `NVR-ENH-01` ~ `NVR-ENH-05`（全次级窗三语、热键设置 UI、a11y、日志脱敏轮转、视觉行与安全测试增量） | 中等（集中于 `App`/`EditorWeb`/`Tests`） | Medium |
| **`v1.2.0`** | 架构重构与性能跃升 | `NVR-RFC-01` ~ `NVR-RFC-04`（4 大类渐进拆解、`notes_fts`/长文行号基准、Mermaid 懒加载、依赖治理） | 大（须逐 RFC 审批后小步拆 PR） | Medium-High |

---

## 2. 分阶段实施拆解与退出门禁（Exit Gates）

### 阶段 0：`v1.0.0` 正式发版签收（当前立即可执行的前置闭环）
1. 在开发机按 [deployment-guide.md](../release/deployment-guide.md) §2 执行自包含发布与 `iscc installer/MKNoteNext.iss`（闭环 `UNV-05`）；
2. 在隔离测试知识库执行 `MAN-01`~`MAN-06` 真机冒烟（闭环 `UNV-03`）；
3. 经用户显式授权执行 `git commit`、`git tag v1.0.0` 与发布交付。

### 迭代 1：`v1.0.1` — 补丁修复与文档零漂移里程碑
* **必做任务清单**：
  1. `NVR-BUG-01`：`markdownEditor.ts` `ZZ`/`:qa` 补 `flushPendingEmit()`；
  2. `NVR-BUG-02`：`MainWindow.xaml.cs` `MainWindow_Loaded` 便携模式跳过 `AutoStartService.IsEnabled()`；
  3. `NVR-BUG-03`：`installer/MKNoteNext.iss` 直接声明打包 `..\THIRD-PARTY-NOTICES.txt`；
  4. `NVR-BUG-04`：补全 3 处辅助单笔记锁与 `VaultKeyManager`/`SqliteVaultRepository` `IDisposable`；
  5. `NVR-BUG-05`：批量同步 `docs/architecture/*.md`、`docs/adr/ADR-001..007`、`docs/SITEMAP.md`、根与 9 份子目录 `README.md`、`AGENTS.md`、统一 `MAN-01..08` 与修正许可算数 `4+3+2=9`。
* **退出门禁（Exit Gate）**：
  * 全量 46+ 自动化测试通过、`MKNote.App` x64 Release 0 警告 0 错误；
  * 复跑只读漂移核查确认 `Documentation Drift` 降至 0 项。

### 迭代 2：`v1.1.0` — 多语言、热键 UI、无障碍与运维成熟度里程碑
* **必做任务清单**：
  1. `NVR-ENH-01`：5 个次级窗口 + 便携解锁窗 + 主窗右键菜单 + `GlobalHotKeyService` 全面收口 `Strings.T(...)`（补齐三语单元测试断言，确保 `zh-CN`/`en-US`/`ja-JP` 键集合 100% 等价）；
  2. `NVR-ENH-02`：偏好设置新增 3 项全局热键编辑器 + `ShortcutGuard` 拦截裸 `Shift` 与系统高危键 + 三槽去重校验；
  3. `NVR-ENH-03`：桌面纯图标 `AutomationProperties.Name`、多标签键盘导航、前端 `aria-label`/`aria-live`；
  4. `NVR-ENH-04`：日志脱敏 + 2 MB / 7 天自动轮转 + `WebView2RuntimeNotFoundException` 引导弹窗；
  5. `NVR-ENH-05`：抽离 `utils/visualRowMeasure.ts` + 单测、`mdVisualLineNumbers.ts` `requestMeasure({ key })`、HTML 标签层白名单、`ImportLegacyDbAsync`/KDF 降级/LRU 字符预算单测、`tsconfig` 严检与死代码清理。
* **退出门禁（Exit Gate）**：
  * 后端 xUnit 测试增至 `>= 38` 项、前端 `node:test` 增至 `>= 20` 项，全部绿灯；
  * `zh-CN` / `en-US` / `ja-JP` 切换零硬编码中文残留；
  * 独立只读审计确认零新增安全/并发回归。

### 迭代 3：`v1.2.0` — 架构重构与性能演进里程碑（RFC 驱动）
* **强制先决条件**：逐项提交轻量 RFC 并获用户审批后才可进入编码：
  1. `NVR-RFC-01`：每次只拆解 1 个核心子域（建议顺序：`WebViewBridgeHost` → `PreferencesDialogBuilder` → `VaultBackupManager` → `mdReadingRenderer.ts` → `richVimEx.ts`），严禁一次性大爆炸重写；
  2. `NVR-RFC-02`：先在真机采集 10,000 / 100,000 字长文档与 2,000 篇大库基准（闭环 `UNV-04`），以实测数据决定 `notes_fts` 预筛或停写；
  3. `NVR-RFC-03`：落地 `Mermaid` 动态懒加载并实测冷启动提速；
  4. `NVR-RFC-04`：按用户优先级决定是否纳入 `esbuild`/`@types/node` 显式 devDependencies、DOM 自动化测试能力及同步历史面板/拼音检索。

---

## 3. 跨迭代不可逾越约束（Invariants）

1. **零数据丢失与永久兼容**：任何 `v1.0.1` / `v1.1.0` / `v1.2.0` 变更均严禁删除/重命名既有 `vault.db` 表或列（含 `notes.title_pinyin`），严禁破坏 8 种既有二进制加密信封读取。
2. **依赖变动审批制**：任何新增/移除/升级 NuGet 或 npm 包（含 `NVR-ENH-05` 移除 `CommunityToolkit.Mvvm`、`NVR-RFC-04` 显式声明 `esbuild`/`@types/node`）均须单独请示审批并同步更新 `THIRD-PARTY-NOTICES.txt`。
3. **固定视觉行号不可逆**：富文本与 Markdown 全链路始终保持静态递增视觉行号 `1, 2, 3...`，绝不回退引入相对行号。
4. **品牌与离线纯净度**：所有受控文档与源码继续保持 0 外部 CDN 请求、0 第三方竞品品牌词。
