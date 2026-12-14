# ADR-004：采用进程内 `PeriodicTimer` 实现锁态感知自动备份、先写验包后删轮转与设置 UI

* **状态**：`Accepted`（已于 `M1` 实施进程内 `PeriodicTimer` 自动备份、暂存迁离 `%TEMP%`、`.tmp` 验包轮转与三语设置 UI 并通过单测与编译签收）
* **日期**：2026-12-14
* **关联需求 / 决策 / 风险**：`REQ-STOR-06`、`GAP-02`、`OQ-002`、`DEC-04`、`RISK-007`
* **计划归属里程碑**：`M1`

## 背景
`MainWindow.xaml.cs:2620` 已接通手动备份，但 `AppSettings` 的 `EnableAutoBackup`（默认 `true`）、`AutoBackupIntervalHours`、`MaxBackupCount`（`Entities.cs:214-216`）0 处消费。Phase 4 核验暴露现有 `CreateLocalBackupAsync` 硬编码本地时间文件名 `MKNoteEncryptedBackup_*`、暂存于宿主机 `%TEMP%`、仅备份 `vault.db` + `vault.key`（不含 `revisions.db`）、且 `OpenPreferences_Click` 缺少对应 UI 开关。

## 决策（Accepted）
1. **扩展仓储接口与严格命名契约**：
   * 在 `IVaultRepository` 向后兼容新增 `CreateAutoBackupAsync(string? targetDir = null, CancellationToken ct = default)`；
   * 固定自动备份文件名：`MKNoteAutoBackup_{DateTime.UtcNow:yyyyMMdd_HHmmss}Z.mkbackup`（UTC 时间，免疫夏令时/跨时区排序错乱），严格轮转正则：`^MKNoteAutoBackup_\d{8}_\d{6}Z\.mkbackup$`（与手动备份 `MKNoteEncryptedBackup_*` 彻底隔离）；
   * 将备份临时目录从宿主机 `%TEMP%` 迁至**备份目标目录内的隐藏临时子目录**（避免便携 U 盘模式向宿主机泄漏密文与密钥副本）；
   * 明确备份范围：默认归档 `vault.db` 与 `vault.key`，并在设置 UI 与文档中诚实标注是否含 `revisions.db`（建议评估将 `revisions.db` 作为可选或一并归档），同时移除连接串中冗余的 `SqliteCacheMode.Shared` 并全程置于后台线程执行。
2. **原子写入 + ZIP 验包 + 先写后删轮转**：
   * 先写入 `.tmp` 归档，打开校验 ZIP 内 `vault.db` 与 `vault.key` 条目完整可读后原子 `File.Move` 落盘；
   * 仅在新备份成功落盘后，按文件名内 UTC 时间戳倒序保留最新 `Math.Max(1, MaxBackupCount)` 份，删除超额旧自动备份；绝不触碰不匹配正则的任何文件。
3. **进程内 `PeriodicTimer` 调度与并发门控**：
   * 启动后延迟 2 分钟首次检查，之后每 15 分钟检查一次；距上次成功自动备份间隔直接解析目标目录最新合规文件的 UTC 时间戳（零配置 Schema 变更、重启幂等）；
   * 并发门控：`EnableAutoBackup == true`、库已完成初始化解封（**允许锁屏挂机态继续自动备份，防止长期离席饿死**）、`!_syncRunning`、且导入迁移并发计数 `_activeMigrationCount == 0`（在全部 4 个导入入口以 `try/finally` 维护）；独立异步信号量防重入。
4. **同步补齐设置页 UI**：在 `OpenPreferences_Click` 增补「启用定时自动备份」开关、间隔小时数、最大保留份数与自定义目录选择器，避免存量用户无法控制默认开启的自动备份。

## 备选方案
* **Windows Task Scheduler 外部任务**：污染宿主机、破坏便携模式且无法感知活跃写锁，否决。
* **放弃定时备份**：放弃高价值离线兜底能力，否决。

## 影响与约束
* 100% 保持磁盘与备份产物加密零明文，且向后兼容既有手动备份文件与设置反序列化。
