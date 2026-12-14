# MKNote.Migration — 多格式导入导出与历史归档迁移

* **目标框架**：`net10.0`
* **依赖**：`MKNote.Core`、`MKNote.Storage`、`Microsoft.Data.Sqlite.Core`、`SQLitePCLRaw.bundle_e_sqlcipher`
* **上级地图**：[docs/SITEMAP.md](../../docs/SITEMAP.md)

## 职责边界
负责历史 `.mknote`（SFDS 归档格式）、单个或多个 `.md`/`.markdown` 文件、`.md` 目录、`.html` 目录及本地旧版 SQLite `.db` 数据库的无损导入、编码智能识别、跨格式 SHA-256 严格判重，以及单篇/分类树/批量/整库导出（`.md` / `.html`）。

## 文件清单
| 文件 | 核心职责 |
| :--- | :--- |
| `MknotePackageReader.cs` | 逆向解析历史 `.mknote` / SFDS 容器（提取元数据、正文、内嵌图片/附件）及共享的智能多编码识别器（UTF-8 / UTF-16LE 无 BOM 奇偶 NUL 判定与 CJK 可读性评分 / GB18030） |
| `VaultMigrationService.cs` | 5 条导入入口（`.mknote` 归档、多选 `.md`/`.markdown` 文件 `ImportMarkdownFilesAsync`、Markdown 目录、HTML 目录、本地 `.db` 旧库）的 SHA-256 内容+附件严格判重、延迟分类创建、媒体入库重写，以及单篇（`.md`+`assets/` 或自包含 Data URI `.html`）、分类树、批量与整库导出 |

## 数据契约
* 所有导入路径均须先计算重写后正文与媒体指纹进行严格重复判定，内容完全一致时跳过导入并在 `ImportSummary` 中汇报重复条目，绝不产生重复脏数据或空分类。
* 导入内嵌图片必须写入加密媒体池（`vault.mknote.local/attachments/{sha256}`），禁止残留本地绝对路径或明文图片文件。

## 测试覆盖
* `CoreAndStorageTests.cs` 已覆盖 `.mknote` 归档恢复、HTML/MD 目录导入导出、单篇/分类/批量导出、无 BOM UTF-16LE 中文编码识别及严格重复检测。
