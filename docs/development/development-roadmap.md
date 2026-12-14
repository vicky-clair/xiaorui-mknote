# MKNote Next — 开发路线图与依赖编排（EGM Phase 6）

* **治理阶段**：EGM Mode B — **Phase 6（开发路线图与任务拆解）**
* **基线提交**：`main @ db58fed`
* **关联文档**：[milestones.md](./milestones.md)、[task-breakdown.md](./task-breakdown.md)
* **编制日期**：2026-12-14

---

## 1. 端到端阶段推进路线图

```mermaid
flowchart LR
    P6["Phase 6<br/>路线图与任务拆解"] --> P7["Phase 7<br/>AGENTS.md 工程规范"]
    P7 --> M0["Phase 8 · M0<br/>红线安全 + IME/行号 + 测试基座 + README"]
    M0 --> G0{"用户门禁验收<br/>(含本机 dotnet test)"}
    G0 -->|"批准"| M1["Phase 8 · M1<br/>热键 + 自动备份 + 托盘 + 同步流式"]
    M1 --> G1{"用户门禁验收"}
    G1 -->|"批准"| M2["Phase 8 · M2<br/>检索有界化 + 三向/ETag 同步"]
    M2 --> P9["Phase 9–12<br/>QA / 代码审计 / 发布 / 漂移检查"]
    P9 --> P13["Phase 13<br/>下一版本迭代规划 (TASK-OPT-*)"]
```

---

## 2. `M0` 内部任务执行顺序与并行分组

> 原则：优先完成无依赖后端安全止血与前端纯逻辑抽离，最后汇总至 `MainWindow.xaml.cs`（避免多任务同时改同一大文件产生合并冲突）和用户文档同步。

```mermaid
flowchart TD
    subgraph Wave1["波次 1：底层安全与数据防损（可并行，互不冲突）"]
        T1["TASK-M0-01<br/>E2EE 拒 MKSP + WebDAV 重定向<br/>(Sync / Tests)"]
        T2["TASK-M0-02<br/>WriteKeyFileAtomic + 84B + MKP2 独立单测<br/>(Security / Tests)"]
        T3["TASK-M0-03<br/>.mkr 防回滚 + 停用递归删目录<br/>(Storage / Tests)"]
        T4["TASK-M0-04<br/>前端 XSS 净化 + CSP + hostBridge 守卫<br/>(EditorWeb)"]
    end

    subgraph Wave2["波次 2：前端测试基座与相对行号/焦点联动"]
        T8["TASK-M0-08<br/>node:test + esbuild + tsconfig.test<br/>(EditorWeb)"]
        T6["TASK-M0-06<br/>前后端全链路清理 :set rnu<br/>(Core / App / EditorWeb)"]
    end

    subgraph Wave3["波次 3：宿主统一收口（串行编辑 MainWindow.xaml.cs）"]
        T5["TASK-M0-05<br/>宿主沙箱 + 锁屏清 DOM/缓存<br/>(App / Storage)"]
        T7["TASK-M0-07<br/>editor.focus + IME 协调器 + runasoriginaluser<br/>(App / EditorWeb / Installer)"]
    end

    subgraph Wave4["波次 4：文档同步与 M0 门禁总验"]
        T9["TASK-M0-09<br/>同步 README.md 与旧规格指引<br/>(README / docs)"]
    end

    T4 --> T8
    T4 --> T6
    T3 --> T5
    T6 --> T5
    T5 --> T7
    T1 --> T9
    T2 --> T9
    T7 --> T9
    T8 --> T9
```

---

## 3. `M1` 与 `M2` 执行波次规划

### 3.1 `M1` 波次编排（须在 `M0` 签收后启动）
1. **波次 1（核心能力解耦）**：
   * `TASK-M1-04`：同步锁内事务合并 + 附件按差集流式读取（`Storage` / `Sync` / `Tests`）
   * `TASK-M1-06`：局域网 WebDAV 自签证书 TOFU 指纹固定（`Core` / `Sync` / `App`）
2. **波次 2（宿主窗口/托盘/热键/备份串行收口）**：
   * `TASK-M1-01`：`ShortcutGuard.TryParseGlobalHotKey` + `GlobalHotKeyService (4202)` + 托盘/热键锁屏门控（`Core` / `App` / `Tests`）
   * `TASK-M1-02`：`MinimizeToTray` 托盘最小化状态机 + `ShowFloatingToolbar` 兼容冻结（`Core` / `App`）
   * `TASK-M1-03`：进程内 `PeriodicTimer` 定时自动备份 + 暂存迁离 `%TEMP%` + 设置页 UI（`Core` / `Storage` / `App`）
   * `TASK-M1-05`：单篇加密历史快照清理提示 + 便携日志收口至 `<AppDir>\Data\Logs`（`Storage` / `App`）

### 3.2 `M2` 波次编排（须在 `M1` 签收后启动）
* `TASK-M2-01`：检索缓存有界化（LRU 或 FTS5 主查 + 短词符号回退）与大数据量基准实测
* `TASK-M2-02`：三向 `last_synced_sha256` 基线与 WebDAV `ETag`/`If-Match` 并发保护

---

## 4. 关键环境与验证路径说明

| 验证层级 | 当前沙箱环境可执行性 | 开发者本机可执行性 | 处理策略 |
| :--- | :---: | :---: | :--- |
| `MKNote.EditorWeb`（`npm run typecheck && npm test && npm run build`） | **可 100% 离线执行** | 可执行 | `M0` 起纳入每次改动必跑自动门禁 |
| `MKNote.Core`（`dotnet build -c Release --no-restore`） | **可 100% 离线执行** | 可执行 | 每次改动必跑（0 警告 0 错误） |
| 含 NuGet 工程编译与 `dotnet test`（`Security`/`Storage`/`Sync`/`Migration`/`App`/`Tests`） | **`Blocked`**（`NU1301 PartialChain`） | **可完整执行** | 沙箱如实报 `Blocked (Environment Issue)`；在 `M0`/`M1` 门禁处交由开发者本机运行 `dotnet test` 签收 |
| 真机桌面中文 IME、双安装模式 Medium IL、`ISCC.exe` 打包 | **`Unverified`（无交互桌面）** | **可完整执行** | 归入 Phase 9 QA 手工测试清单与 Phase 11 发布检查单 |
