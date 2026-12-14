# MKNote Next — 数据存储、迁移与同步架构文档（EGM Phase 3）

* **治理阶段**：EGM Mode B — **现行正式存储与同步架构（已同步 `M0 + M1 + M2 + M2.5 + v1.0.1` 全量实装）**
* **基线提交**：`main @ db58fed` + `M0`–`M2.5` + `v1.0.1` 收口
* **核心源码锚点**：`src/MKNote.Storage/SchemaSql.cs`、`src/MKNote.Storage/BoundedSearchCache.cs`、`src/MKNote.Storage/SqliteVaultRepository.cs`、`src/MKNote.Migration/VaultMigrationService.cs`、`src/MKNote.Sync/EncryptedSyncService.cs`、`src/MKNote.Sync/SyncTransports.cs`

---

## 1. 本地加密数据库架构（SQLCipher AES-256）

系统在知识库根目录下维护两套独立的 SQLCipher WAL 模式加密库：
1. **`vault.db`（主知识库）**：包含 **11 张关系表**（含纯增量三向同步基线表 `sync_baselines`）+ 1 张 FTS5 trigram 全文虚表 + 6 条辅助索引（`PRAGMA journal_mode = WAL; synchronous = NORMAL; foreign_keys = ON;`，已移除 `SqliteCacheMode.Shared`）。
2. **`revisions.db`（历史快照库）**：独立存放 `note_revisions` 表，避免高频历史版本膨胀拖慢主库查询与主库体积。

### 1.1 `vault.db` 实体关系图（ER Diagram）

```mermaid
erDiagram
    categories ||--o{ categories : "parent_id (自引用树)"
    categories ||--o{ notes : "category_id"
    notes ||--o{ note_tags : "note_id"
    tags ||--o{ note_tags : "tag_id"
    notes ||--o{ attachments : "note_id"
    media_blobs ||--o{ attachments : "sha256 (内容寻址去重)"
    media_blobs ||--o{ global_assets : "sha256 (全局背景引用保护)"
    notes ||--o{ note_links : "source_note_id"
    notes ||--o{ note_links : "target_note_id (反向链接)"

    categories {
        TEXT id PK
        TEXT parent_id FK
        TEXT name
        TEXT icon
        TEXT color
        INTEGER sort_order
        INTEGER is_deleted
        INTEGER created_at
        INTEGER updated_at
    }
    notes {
        TEXT id PK
        TEXT category_id FK
        TEXT title
        TEXT title_pinyin "兼容冻结列(小写标题)"
        TEXT doc_format "rich_html | markdown"
        BLOB content_blob "MKB1 加密正文"
        TEXT content_sha256 "严格判重摘要"
        INTEGER is_encrypted
        INTEGER is_pinned
        INTEGER is_starred
        INTEGER is_deleted
        INTEGER updated_at
    }
    media_blobs {
        TEXT sha256 PK
        TEXT mime_type
        INTEGER file_size
        BLOB cipher_blob "MKB1 加密二进制"
        INTEGER created_at
    }
    attachments {
        TEXT id PK
        TEXT note_id FK
        TEXT file_name
        TEXT sha256
        INTEGER is_inline
    }
    note_links {
        TEXT id PK
        TEXT source_note_id FK
        TEXT target_note_id FK
        TEXT target_title
        TEXT target_heading
        TEXT link_type
    }
    tags {
        TEXT id PK
        TEXT name UK
        TEXT color
    }
    note_tags {
        TEXT note_id PK
        TEXT tag_id PK
    }
    global_assets {
        TEXT key PK
        TEXT sha256
        TEXT file_name
        TEXT mime_type
    }
```

### 1.2 辅助表与检索索引（`SchemaSql.cs`）
* **`settings (key PK, value)`**：持久化 `AppSettings` 序列化 JSON 配置项。
* **`sync_tombstones (entity_type, entity_id PK, deleted_at)`**：仅记录彻底删除的实体 ID 与时间戳（不含正文或标题），用于 E2EE 多端同步防复活；**墓碑保留窗口为 90 天**（`EncryptedSyncService.cs`），超过 90 天未同步的离线旧设备重新接入时，其本地旧笔记可能因远端墓碑过期被重新上传，需在同步提示中告知用户。
* **`sync_baselines (note_id PK, content_sha256, synced_at)`**（`M2` 纯增量新增）：持久化各笔记上次同步成功的内容摘要，为 `EvaluateThreeWaySync` 提供确定性三向基线（永删笔记时同步清理孤儿基线）。
* **检索机制现状（`M2` + `M2.5` 实装）**：`notes_fts`（FTS5 `trigram`）在写入/删除时同步维护但检索路径未查询它（去留策略归入 `v1.2.0` `NVR-RFC-02`）；`QueryNotesAsync` 与 `FullTextSearchAsync` 已升级为**首阶段仅查元数据 + 有界 LRU 缓存 `BoundedSearchCache`（512 条 / 16M 字符，拒绝单篇超半预算挤出热点）+ 未命中 64 篇分批读 `content_blob`（并行度上限 4）**，前端搜索框配合 200ms 防抖与取消令牌，兼顾单字 CJK/纯符号零漏检与大库内存上限保护，锁屏时自动清空缓存。
* **历史快照库 `revisions.db` (`note_revisions`)**：按 `(note_id, created_at DESC)` 索引存储，其 `content_blob` 经 **Brotli 压缩后再以 `MKB1` 加密**（`SqliteVaultRepository.cs:1900-1914`）；实际 `reason` 取值为 `created`、`auto_save`、`manual_save`、`wikilink_rename`、`decrypted`、`crash_recovery`、`sync_pull`、`restored`、`mknote_import`、`html_import`。

### 1.3 零数据丢失与 Schema 向后兼容红线（`REQ-NFR-02`）
1. **禁止破坏性表结构变更**：严禁对已存在表执行 `DROP COLUMN` 或重命名列（例如 `notes.title_pinyin` 必须永久保留以兼容既有 `vault.db`，详见 [ADR-005](../adr/ADR-005-schema-backward-compat-and-line-number-policy.md)）。
2. **媒体引用计数安全 GC**：清理孤立 `media_blobs` 前必须同时校验 `attachments.sha256` 与 `global_assets.sha256`，防止误删全局背景图或其他笔记共享的去重图片。

---

## 2. 防崩溃写入链路与备份策略

### 2.1 正文保存与防崩溃预写日志（`.mkr`）

```mermaid
sequenceDiagram
    autonumber
    participant Ed as EditorWeb (前端)
    participant Host as MainWindow (宿主)
    participant Vault as SqliteVaultRepository
    participant Disk as 加密磁盘存储

    Ed->>Host: doc.contentChanged { noteId, content } (240ms 防抖)
    alt 非单篇独立加密笔记
        Host->>Vault: SaveCrashRecoveryEntryAsync()
        Vault->>Disk: 写入 MKB1 加密预写日志 (.mkr)
    end
    Host->>Vault: SaveNoteContentAsync(单笔记串行异步锁)
    Vault->>Disk: 事务更新 notes + notes_fts + note_links
    Vault->>Disk: 删除对应 .mkr 日志
    Vault-->>Host: 落盘成功
    Host-->>Host: 更新状态栏与右侧大纲/反向链接面板
```

* **现行重启恢复与防误删守卫（`M0` + `M2.5` 已落地）**：应用重启时 `EnsureMainDbIsNotPlaintext()` 遇到明文 SQLite 头明确报错拒绝绝不静默删目录；`SaveCrashRecoveryEntryAsync` 使用唯一 GUID `.mkr.tmp` 并 `ZeroMemory`；`RecoverPendingDirtyNotesAsync()` 统一按 `ToUnixTimeMilliseconds()` 严格比对 `rec.SavedAtUtc > note.UpdatedAt` 防旧草稿回滚，并生成 `crash_recovery` 版本快照。单笔记写/元/加解密/批删/恢复/同步均受有序 `_noteLocks` 互斥锁保护。

### 2.2 本地备份与进程内定时轮转（`M1` 已落地，[ADR-004](../adr/ADR-004-in-process-auto-backup-rotation.md)）
* **手动加密备份**：`CreateLocalBackupAsync(string? targetDir)` 在备份目标目录内隐藏子目录 `.mknote_bak_<guid>` 暂存 SQLite Online Backup 快照（零 `%TEMP%` 泄漏），打包校验 `.tmp` ZIP 内 `vault.db` 与 `vault.key` 非空后原子重命名为 `MKNoteEncryptedBackup_yyyyMMdd_HHmmss.mkbackup`（不含 `revisions.db`）。
* **定时自动加密备份**：宿主 `PeriodicTimer`（启动 2 分钟后首次检查、每 15 分钟在后台 `Task.Run` 校验间隔，受 `App.IsSyncRunning` / `_activeMigrationCount` / `_autoBackupLock` 三重门控）调用 `CreateAutoBackupAsync(targetDir, maxBackupCount)` 生成 `MKNoteAutoBackup_yyyyMMdd_HHmmssZ.mkbackup`，严格先写验包再按正则轮转删除超额自动备份，绝不触碰手动备份与用户自定义文件。

---

## 3. 迁移导入、SHA-256 严格判重与开放导出（`MKNote.Migration`）

* **四条真实导入路径统一判重管线（`VaultMigrationService.cs:71,547,665,785`）**：
  1. 历史 `.mknote`（SFDS 逆向解析 + UTF-8 / 无 BOM UTF-16LE / GBK 多编码智能识别，`ImportMknoteFileAsync`）
  2. Markdown 目录批量导入（`.md`，`ImportMarkdownFolderAsync`）
  3. HTML 目录批量导入（`.html` / `.htm`，`ImportHtmlFolderAsync`）
  4. 本地旧版 SQLite `.db` 笔记库迁移导入（`ImportLegacyDbAsync`）
* **严格判重逻辑（`REQ-MIG-03`）**：入库前对规范化内容计算 SHA-256，与当前知识库既有笔记执行严格比对；确认完全一致时直接拦截跳过，向调用方汇总重复数量与跳过明细并在 UI 明确提示，杜绝静默重复导入。
* **开放导出（防锁定，`VaultMigrationService.cs:146-375`）**：支持单篇、单分类（保持树形子目录）、整库导出为标准 Markdown（`.md` + 同级 `assets/`）或独立 HTML（`.html`，单篇内嵌 Data URI 图片）。

---

## 4. 端到端加密同步数据流（`MKNote.Sync`）

```mermaid
flowchart LR
    LocalDb["本地 vault.db<br/>(笔记 + 附件 + sync_tombstones)"] -->|"1. 会话级 PBKDF2-SHA512 (210k)<br/>+ 按对象 HKDF-SHA256"| E2EE["MKS2 本地加密层<br/>(兼容读取 MKSE; 关 E2EE 时 MKSP)"]
    E2EE <-->|"2. 读写元清单<br/>meta/manifest.mke & categories & tombstones & kdf.json"| Transport["ISyncTransport<br/>WebDavSyncTransport / FolderSyncTransport"]
    Transport <-->|"3. 传输密文块与 90 天墓碑"| Remote["远端 WebDAV / 本地同步目录"]
```

* **三向增量同步与并发防覆写（`M1` + `M2` + `M2.5` 已落地）**：借助 `sync_baselines` + `meta/manifest.mke` 执行 `EvaluateThreeWaySync`（消除跨设备时钟偏差与首次同步静默覆写，保留来源元数据一致的冲突副本）；媒体池采用 `ListMediaBlobHashesAsync` + `ExportSingleMediaBlobAsync` 按需流式差集上传消除 OOM；`UpsertSyncedNoteAsync` 全程在 `_noteLocks` 与单事务内原子落盘；WebDAV 对 `meta/*.mke` 与 `meta/kdf.json` 使用强 ETag `If-Match` / 404 `If-None-Match: *` 条件写（跳过弱 ETag `W/"..."`），且本地基线仅在全部远端条件写成功后提交；并发编排采用 `Parallel.ForEachAsync` 与进程级 `App.SyncLock`。
* **四种同步策略（源码枚举 `EncryptedSyncService.cs`）**：
  1. `Bidirectional`：双向三向增量同步，应用 90 天墓碑真删，双向并发冲突保留冲突副本；
  2. `MergeKeepBoth`：双向保留两者（只增不删，忽略墓碑）；
  3. `LocalMaster`：以本地为主单向镜像覆盖远端并清理远端多余项；
  4. `RemoteMaster`：以远端为主恢复覆盖本地、应用远端墓碑并同步更新 `sync_baselines`。
* **已知架构边界（诚实披露）**：本地/SMB 目录传输（`FolderSyncTransport`）不支持分布式文件锁；`sync_tombstones` 保留窗口为 90 天；多端并发建议优先使用 WebDAV。
