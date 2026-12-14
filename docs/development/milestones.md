# MKNote Next — 里程碑定义与门禁契约（EGM Phase 6）

* **治理阶段**：EGM Mode B — **Phase 6（开发路线图与任务拆解）**
* **基线提交**：`main @ db58fed`
* **关联基线**：[PROJECT-STATUS.md](../../PROJECT-STATUS.md)、[review-resolution.md](../audits/review-resolution.md)、[development-roadmap.md](./development-roadmap.md)、[task-breakdown.md](./task-breakdown.md)
* **编制日期**：2026-12-14

---

## 1. 里程碑边界铁律

1. **硬门禁暂停（Hard Stop at Every Milestone）**：Phase 8 仅执行当前获批的单一里程碑（先 `M0`），完成后立即暂停并产出完整验证证据；**未经用户显式批准，严禁越界启动 `M1` 或 `M2`**。
2. **零数据丢失不可妥协**：每个里程碑退出前必须核验未删改既有 `vault.db` 列、未破坏 `MKVK`/`MKVP`/`MKP2`/`MKB1`/`MKN2`/`MKS2`/`MKSE` 兼容解析、未重置用户配置。
3. **未获批/延期项物理隔离**：全部未获批或 `Deferred` 候选特性隔离登记在 `TASK-OPT-*`（见 [task-breakdown.md](./task-breakdown.md) §4），绝不混入 `M0`–`M2` 实施包。

---

## 2. 里程碑全景表（`M0` ~ `M2`）

| 里程碑 | 主题定位 | 涵盖 ADR / 核心议题 | 任务数 | 关键退出门禁（Exit Gate） |
| :---: | :--- | :--- | :---: | :--- |
| **`M0`** | **红线安全止血、IME/行号收敛、零依赖测试基座与 `README.md` 同步** | `ADR-001`, `ADR-002`, `ADR-005`, `ADR-007` (首批), `OQ-005..008` | 9 项 (`TASK-M0-01..09`) | 1. 0 个 `Critical` 安全漏洞残留（`GAR-01`/`02` 闭环）；<br/>2. `EditorWeb` `npm run typecheck && npm test && npm run build` 全部 `Passed`；<br/>3. `MKNote.Core` 离线零警告编译通过；含 NuGet 工程于本机 `dotnet test` 全绿（沙箱内诚实标 `Blocked`）；<br/>4. `README.md` 同步完成且全仓 0 竞品词；<br/>5. `git diff --stat` 确认未污染 `package-lock.json` 与锁文件。 |
| **`M1`** | **未接入桌面功能闭环与同步/隐私结构加固** | `ADR-003`, `ADR-004`, `ADR-006`, `ADR-007` (二批), `OQ-001..003` | 6 项 (`TASK-M1-01..06`) | 1. 全局热键（`uIdSubclass=4202`）、托盘最小化（`MinimizeToTray`）与定时自动备份（先写验包后删）全链路接通并配设置 UI；<br/>2. 托盘与全局热键均受 `AppLockOverlay` 锁屏门控；<br/>3. `UpsertSyncedNoteAsync` 锁内原子化与附件按差集流式同步通过测试；<br/>4. 局域网自签证书 TOFU 指纹固定与便携日志收口验证通过。 |
| **`M2`** | **大规模知识库检索有界化与强一致分布式同步演进** | `GAR-05`, `GAR-11` (高阶项) | 2 项 (`TASK-M2-01..02`) | 1. 检索缓存有界 LRU 或 FTS5 主查方案完成压测验证（消除无上限内存增长）；<br/>2. 三向 `last_synced_sha256` 冲突基线与 WebDAV `ETag`/`If-Match` 条件写通过并发冲突单测；<br/>3. 100% 兼容旧库与旧远端清单平滑升级。 |

---

## 3. 各里程碑准入与退出检查清单

### 3.1 `M0` 准入与退出标准
* **Entry Gate**：Phase 6（路线图/任务拆解）与 Phase 7（`AGENTS.md`）获用户批准，且用户显式指令“启动 `M0`”。
* **Exit Gate**：
  * [x] `GAR-01`, `GAR-02`, `GAR-08`(重定向), `GAR-09`(防回滚/停用递归删), `GAR-10`, `GAR-14`, `GAR-18` 代码与对应单元测试落地；
  * [x] `MKNote.EditorWeb` 零依赖测试套件（`node --test` + `esbuild`）与 `tsconfig.test.json` 严检全部通过，且 `package-lock.json` **0 变更**；
  * [x] `MKNote.App` + `MKNote.EditorWeb` 新增 `editor.focus` 协议与 `MKNoteNext.iss:63` `runasoriginaluser` 就位（真机 IME/Medium IL 列入 Phase 9 手工签收）；
  * [x] `MKNote.Tests` 拆出独立 `MKP2` `[Fact]` 并补齐 `<84B` 截断与直建用例；
  * [x] 根目录 `README.md` 与 `docs/MKNote_Next_Development_Spec.md` 顶部指引完成同步；
  * [x] `review-resolution.md` 与 `PROJECT-STATUS.md` 仅对**实测通过项**更新状态，沙箱受限项如实标记 `Blocked (Environment Issue)`；**停止并等待用户批准后再决定是否进入 `M1`**。

### 3.2 `M1` 准入与退出标准
* **Entry Gate**：`M0` 经用户验收通过（含开发者本机全量 `dotnet test` + `dotnet build -c Release` 签收），且用户显式批准启动 `M1`。
* **Exit Gate**：
  * [x] `ADR-003`、`ADR-004`、`ADR-006` 及 `ADR-007` 第二批全部任务完成并补齐对应单测；
  * [x] 设置页 UI 新增自动备份与最小化到托盘配置项，中英日三语键值完整无缺失；
  * [x] 全部 `GAR-08`, `GAR-09`, `GAR-11`(锁/流式), `GAR-12`, `GAR-13` 通过验证；**停止并等待用户批准后再决定是否进入 `M2`**。

### 3.3 `M2` 准入与退出标准
* **Entry Gate**：`M1` 验收通过且用户显式批准启动 `M2`。
* **Exit Gate**：
  * [x] 检索内存有界化方案与三向/ETag 同步方案完成隔离测试库压测与并发测试，零老库破坏；
  * [x] 进入 Phase 9–12 完整质量保障、独立代码质量审计、发布就绪检查与架构漂移审计。
