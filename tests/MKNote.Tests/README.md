# MKNote.Tests — 自动化测试套件

* **目标框架**：`net10.0` + `xUnit 2.9.3`
* **被测工程**：`MKNote.Core`、`MKNote.Security`、`MKNote.Storage`、`MKNote.Migration`、`MKNote.Sync`
* **上级地图**：[docs/SITEMAP.md](../../docs/SITEMAP.md)

## 测试契约
* 所有测试均使用隔离临时目录（`Path.GetTempPath()` 下随机 GUID 子目录），并在 `Dispose()` 中释放 SQLite 连接池与清理临时文件，**严禁触碰真实用户知识库或外部网络**。
* 当前共 **32 项 `[Fact]`**（集中于 `CoreAndStorageTests.cs`，另配合 `src/MKNote.EditorWeb/tests/editorCore.test.ts` 的 **14 项**前端测试，合计全端 **46 项**自动化测试），覆盖：
  * AES-256-GCM 加密往返/错密码拒绝、应用锁口令哈希校验、便携 `MKP2` 直建/升降级/`<84B` 截断拒开、`.bak` 掉电自愈与存在 `vault.db` 时拒生新密钥保护
  * Markdown Frontmatter/双链/标签/大纲/重写、中日英字数统计、`ShortcutGuard`（含 `TryParseGlobalHotKey`）、三语本地化（含编辑器扩展栏 5 键）、背景对比度、内置模板
  * SQLCipher 整库磁盘零明文、明文库防误删拒绝、分类删改、笔记复制/移动、符号精确检索、`BoundedSearchCache` LRU、同毫秒/过期 `.mkr` 防回滚、自动备份先写验包后删、流式单媒体与 `sync_baselines` 持久化
  * E2EE 同步往返/零明文/错口令/`MKSP` 降级硬拒、4 种同步策略与墓碑、三向同步慢时钟与 `RemoteMaster` 基线、`IsPrivateLanHost`、`IsSafeRedirect` 免重试、TOFU 证书指纹固定及 WebDAV `412`/弱 ETag/`If-None-Match: *` 条件写
  * `.mknote` 归档迁移、HTML/MD 目录导入导出、单篇/分类/批量导出、无 BOM UTF-16LE 编码识别、SHA-256 严格判重

## 运行命令
```powershell
dotnet test tests\MKNote.Tests\MKNote.Tests.csproj -c Release --no-restore
```

## 当前剩余覆盖缺口（见 `v1.1.0` 规划）
* 尚未覆盖 `VaultMigrationService.ImportLegacyDbAsync`（本地 `.db` 旧库导入）与 `MKNote.App`（WinUI 3 宿主与服务层，归入 `MAN-01`~`MAN-08` 真机验收）。
