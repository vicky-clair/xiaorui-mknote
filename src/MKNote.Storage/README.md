# MKNote.Storage — SQLCipher 加密仓储与全文检索

* **目标框架**：`net10.0`
* **依赖**：`MKNote.Core`、`MKNote.Security`、`Microsoft.Data.Sqlite.Core`、`SQLitePCLRaw.bundle_e_sqlcipher`
* **上级地图**：[docs/SITEMAP.md](../../docs/SITEMAP.md)

## 职责边界
实现 `IVaultRepository`，负责全部数据的加密持久化、全文检索、媒体去重存储、崩溃恢复、删除墓碑、版本快照与本地备份。

## 文件清单
| 文件 | 核心职责 |
| :--- | :--- |
| `SchemaSql.cs` | `vault.db` 11 张关系表（含纯增量 `sync_baselines` 三向同步基线表与 `sync_tombstones`）+ `notes_fts` FTS5 trigram 与 `revisions.db`（`note_revisions`）的 DDL 定义 |
| `BoundedSearchCache.cs` | 线程安全有界 LRU 检索明文缓存（上限 512 条 / 16M 字符，拒绝超半预算单篇挤出热点），供检索复用与锁屏清空 |
| `SqliteVaultRepository.cs` | 完整仓储实现：SQLCipher 初始化与明文库防误删拒绝、全路径有序 `_noteLocks` 单笔记写锁、首阶段元数据查 + 有界 LRU 64 篇分批精确符号检索、流式加密媒体池与附件 GC、GUID `.mkr.tmp` 毫秒精度防回滚崩溃日志、同步基线/墓碑原子落盘、历史快照读写与删除、手动与定时自动加密备份（隐藏暂存 + 先写验包后删轮转） |

## 数据与并发契约
* 磁盘零明文：笔记正文、附件、截图、全局背景图与设置均不以明文文件形式落盘。
* 保留既有列名（如 `notes.title_pinyin`）与向后兼容的列迁移逻辑，不得对老版本 `vault.db` 做破坏性表结构重建。
* 删除笔记时先软删除进入回收站；彻底删除时写入 `sync_tombstones` 防止双向同步复活。

## 测试覆盖
* `CoreAndStorageTests.cs` 已覆盖分类增删改、笔记复制/移动、符号全文检索、明文库防误删拒绝、同毫秒与过期 `.mkr` 防回滚、`BoundedSearchCache` LRU、自动备份先写验包后删、流式单媒体与 `sync_baselines` 持久化及磁盘零明文验证。
