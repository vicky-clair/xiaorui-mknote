using System.IO.Compression;
using System.Text;
using MKNote.Core.Interfaces;
using MKNote.Core.Localization;
using MKNote.Core.Markdown;
using MKNote.Core.Models;
using MKNote.Core.Templates;
using MKNote.Security;
using MKNote.Storage;
using MKNote.Sync;
using Xunit;

namespace MKNote.Tests;

/// <summary>
/// 核心领域模型、本地加密存储、全文符号检索、端到端加密同步及多格式导入导出的综合单元测试。
/// 所有测试均完全自包含，不依赖外部样本文件或网络服务。
/// </summary>
public sealed class CoreAndStorageTests : IDisposable
{
    private readonly string _tempVault = Path.Combine(Path.GetTempPath(), "mknote_test_" + Guid.NewGuid().ToString("N"));
    private readonly string _tempVaultB = Path.Combine(Path.GetTempPath(), "mknote_testB_" + Guid.NewGuid().ToString("N"));
    private readonly string _tempSyncDir = Path.Combine(Path.GetTempPath(), "mknote_sync_" + Guid.NewGuid().ToString("N"));

    /// <summary>测试结束后清理临时知识库与同步目录。</summary>
    public void Dispose()
    {
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        foreach (var d in new[] { _tempVault, _tempVaultB, _tempSyncDir })
        {
            if (Directory.Exists(d))
            {
                try { Directory.Delete(d, recursive: true); } catch { }
            }
        }
    }

    [Fact]
    public void Crypto_Aes256Gcm_RoundTrip_And_WrongPasswordFails()
    {
        var secret = "这是一篇高度机密的本地笔记\n支持 UTF-8 与 Markdown [[双链]]";
        var (cipher, meta) = NoteCryptoService.EncryptNote(secret, "MyStrongP@ss123");

        Assert.Contains("AES-256-GCM", meta);
        Assert.Equal(secret, NoteCryptoService.DecryptNote(cipher, "MyStrongP@ss123"));
        Assert.ThrowsAny<System.Security.Cryptography.CryptographicException>(() =>
            NoteCryptoService.DecryptNote(cipher, "WrongPassword"));

        var (hash, salt) = NoteCryptoService.HashAppLockPassword("123456");
        Assert.True(NoteCryptoService.VerifyAppLockPassword("123456", hash, salt));
        Assert.False(NoteCryptoService.VerifyAppLockPassword("000000", hash, salt));
    }

    [Fact]
    public void MarkdownAnalyzer_ExtractsFrontmatter_WikiLinks_Tags_Headings_And_RewritesLinks()
    {
        var md = """
            ---
            tags:
              - 架构/核心
            bg_color: "#EDF7EE"
            ---
            # 一级标题
            参见 [[目标笔记#小节|别名]] 与 ![[附图.png]]，还有 #效率/笔记
            ```
            [[代码块内不应解析]]
            ```
            ## 二级标题
            """;

        var res = MarkdownAnalyzer.Analyze("n1", md);
        Assert.Equal(2, res.Headings.Count);
        Assert.Equal(2, res.Links.Count);
        Assert.Equal("目标笔记", res.Links[0].TargetTitle);
        Assert.Equal("小节", res.Links[0].TargetHeading);
        Assert.Equal("别名", res.Links[0].Alias);
        Assert.Equal("embed", res.Links[1].LinkType);
        Assert.Contains("架构/核心", res.Tags);
        Assert.Contains("效率/笔记", res.Tags);

        var rewritten = MarkdownAnalyzer.RewriteWikiLinks(md, "目标笔记", "新名称");
        Assert.Contains("[[新名称#小节|别名]]", rewritten);
    }

    [Fact]
    public void WordStyleWordCount_MatchesStandardFormula_ForChineseEnglishJapanese()
    {
        var text = "你好世界 Hello World\n日本語テスト 2026";
        var stats = MarkdownAnalyzer.ComputeWordCountStatsFromPlain(text);
        // CJK 字符：你好世界(4) + 日本語テスト(6) = 10；西文/数字词：Hello(1) + World(1) + 2026(1) = 3
        Assert.Equal(10, stats.CjkChars);
        Assert.Equal(3, stats.LatinWords);
        Assert.Equal(13, stats.WordStyleTotal);
        Assert.Equal(2, stats.Paragraphs);
        Assert.Equal(2, stats.Lines);
        Assert.True(stats.CharsWithSpaces > stats.CharsNoSpaces);
    }

    [Fact]
    public void ShortcutGuard_StrictlyBlocksFixedAppHotkeys()
    {
        Assert.True(ShortcutGuard.IsReservedAppShortcut("Ctrl+C"));
        Assert.True(ShortcutGuard.IsReservedAppShortcut("ctrl+v"));
        Assert.True(ShortcutGuard.IsReservedAppShortcut("<C-s>"));
        Assert.True(ShortcutGuard.IsReservedAppShortcut("Ctrl+Shift+A"));
        Assert.True(ShortcutGuard.IsReservedAppShortcut("Ctrl+K"));
        Assert.True(ShortcutGuard.IsReservedAppShortcut("Ctrl+E"));
        Assert.True(ShortcutGuard.IsReservedAppShortcut("Esc"));
        Assert.NotNull(ShortcutGuard.ValidateCustomShortcut("Ctrl+S", "markdown"));
        Assert.NotNull(ShortcutGuard.ValidateCustomShortcut("b", "markdown")); // 缺少修饰键
        Assert.Null(ShortcutGuard.ValidateCustomShortcut("Ctrl+Alt+B", "markdown"));
        Assert.Null(ShortcutGuard.ValidateCustomShortcut("jj", "vim"));
    }

    [Fact]
    public void Localization_SupportsChineseEnglishJapanese()
    {
        Assert.Equal("全部笔记", Strings.T("nav_all", "zh-CN"));
        Assert.Equal("All Notes", Strings.T("nav_all", "en-US"));
        Assert.Equal("すべてのノート", Strings.T("nav_all", "ja-JP"));
    }

    [Fact]
    public void BackgroundPreset_WcagContrast_And_DistinctDarkAndLightPalettes()
    {
        Assert.True(BackgroundPreset.IsLightBackground("#FFFFFF"));
        Assert.True(BackgroundPreset.IsLightBackground("#E8F5EA"));
        Assert.False(BackgroundPreset.IsLightBackground("#121418"));
        Assert.False(BackgroundPreset.IsLightBackground("#132A22"));

        // 验证 8 套浅色与 8 套深色预设色值互不重复且明暗度正确适配文字对比度
        Assert.Equal(8, BackgroundPreset.All.Count);
        Assert.Equal(8, BackgroundPreset.All.Select(p => p.LightHex).Distinct(StringComparer.OrdinalIgnoreCase).Count());
        Assert.Equal(8, BackgroundPreset.All.Select(p => p.DarkHex).Distinct(StringComparer.OrdinalIgnoreCase).Count());
        foreach (var preset in BackgroundPreset.All)
        {
            Assert.True(BackgroundPreset.IsLightBackground(preset.LightHex));
            Assert.False(BackgroundPreset.IsLightBackground(preset.DarkHex));
            Assert.False(string.IsNullOrWhiteSpace(preset.DarkName));
        }
    }

    [Fact]
    public void BuiltinTemplates_ContainAllTemplates_AndExpandDate()
    {
        var all = BuiltinTemplates.GetAll();
        Assert.True(all.Count >= 10);
        var expanded = BuiltinTemplates.ExpandVariables("会议记录 [%date%] {{date}}", new DateTimeOffset(2026, 11, 24, 10, 0, 0, TimeSpan.FromHours(8)));
        Assert.Equal("会议记录 [2026-11-24] 2026-11-24", expanded);
    }

    [Fact]
    public async Task SqliteVault_CategoryDelete_DefaultAndCustom_CopyMove_ExactSymbolSearch_CrashRecovery()
    {
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();

        // 1. 删除全部默认文件夹，并验证重新初始化后不会重新生成
        var defaultCats = await repo.GetCategoriesAsync();
        Assert.True(defaultCats.Count >= 3);
        foreach (var dc in defaultCats)
            await repo.DeleteCategoryAsync(dc.Id);
        Assert.Empty(await repo.GetCategoriesAsync());

        var repo2 = new SqliteVaultRepository(_tempVault);
        await repo2.InitializeAsync();
        Assert.Empty(await repo2.GetCategoriesAsync());

        // 2. 创建自定义文件夹、复制与移动笔记、为富文本设置标签
        var catA = await repo2.CreateCategoryAsync("文件夹A");
        var catB = await repo2.CreateCategoryAsync("文件夹B");
        var longPrefix = new string('甲', 300); // 超过 140 字符摘要长度，验证深正文搜索
        var richNote = await repo2.CreateNoteAsync(
            "符号测试笔记",
            DocumentFormat.RichHtml,
            catA.Id,
            $"<p>{longPrefix}</p><p>包含特殊符号 C# -> [[双链]] $100 == :: 结尾标记</p>");

        await repo2.UpdateNoteTagsAsync(richNote.Id, ["重要", "开发/CSharp"]);
        var loadedRich = await repo2.GetNoteByIdAsync(richNote.Id);
        Assert.Contains("重要", loadedRich!.Tags);
        Assert.Contains("开发/CSharp", loadedRich.Tags);

        var copied = await repo2.CopyNoteToCategoryAsync(richNote.Id, catB.Id);
        Assert.Equal(catB.Id, copied.CategoryId);
        Assert.NotEqual(richNote.Id, copied.Id);
        Assert.Equal(await repo2.ReadNoteContentAsync(richNote), await repo2.ReadNoteContentAsync(copied));

        await repo2.MoveNoteToCategoryAsync(richNote.Id, catB.Id);
        Assert.Equal(catB.Id, (await repo2.GetNoteByIdAsync(richNote.Id))!.CategoryId);

        await repo2.DeleteCategoryAsync(catA.Id);
        Assert.DoesNotContain(await repo2.GetCategoriesAsync(), c => c.Id == catA.Id);

        // 3. 精准符号与全库深正文检索
        foreach (var symbolQuery in new[] { "C#", "->", "[[双链]]", "$100", "==", "::", "结尾标记" })
        {
            var res = await repo2.QueryNotesAsync(new NoteQueryFilter(SearchQuery: symbolQuery));
            Assert.Contains(res, n => n.Id == richNote.Id);
            var ftsHits = await repo2.FullTextSearchAsync(symbolQuery);
            Assert.Contains(ftsHits, h => h.NoteId == richNote.Id);
        }

        // 4. 防崩溃加密恢复日志：密文落盘、异常重启后自动恢复正文
        await repo2.SaveCrashRecoveryEntryAsync(richNote.Id, richNote.Title, richNote.DocFormat, "<p>崩溃前最后1秒输入的内容CRASH_SAFE</p>");
        var recFile = Path.Combine(_tempVault, "recovery", $"{richNote.Id}.mkr");
        Assert.True(File.Exists(recFile));
        Assert.DoesNotContain("CRASH_SAFE", Encoding.Latin1.GetString(await File.ReadAllBytesAsync(recFile)));

        var recovered = await repo2.RecoverPendingDirtyNotesAsync();
        Assert.Single(recovered);
        Assert.Contains("CRASH_SAFE", await repo2.ReadNoteContentAsync((await repo2.GetNoteByIdAsync(richNote.Id))!));
        Assert.False(File.Exists(recFile));

        // 5. 全局文档背景图不受普通笔记附件垃圾回收影响
        byte[] bgImg = [0x89, 0x50, 0x4E, 0x47, 1, 2, 3, 4];
        var bgSha = await repo2.SaveGlobalMediaBlobAsync("wall.png", "image/png", bgImg);
        await repo2.PermanentlyDeleteNoteAsync(copied.Id);
        var fetchedBg = await repo2.ReadAttachmentBytesAsync(bgSha);
        Assert.NotNull(fetchedBg);
        Assert.Equal(bgImg, fetchedBg.Value.Data);

        // 6. 事务级批量软删除、批量恢复与批量永久删除验证
        var batchIds = new List<string>();
        for (int i = 0; i < 6; i++)
        {
            var n = await repo2.CreateNoteAsync($"批量测试_{i}", DocumentFormat.Markdown, catB.Id, $"正文_{i}");
            batchIds.Add(n.Id);
        }

        Assert.Equal(6, await repo2.SoftDeleteNotesBatchAsync(batchIds));
        Assert.Equal(6, (await repo2.QueryNotesAsync(new NoteQueryFilter(OnlyTrash: true))).Count);

        // 反选模拟：先批量恢复前 2 篇，再批量永久删除后 4 篇
        Assert.Equal(2, await repo2.RestoreNotesBatchAsync(batchIds.Take(2)));
        Assert.Equal(4, await repo2.PermanentlyDeleteNotesBatchAsync(batchIds.Skip(2)));
        Assert.Empty(await repo2.QueryNotesAsync(new NoteQueryFilter(OnlyTrash: true)));
        Assert.NotNull(await repo2.GetNoteByIdAsync(batchIds[0]));
        Assert.Null(await repo2.GetNoteByIdAsync(batchIds[5]));
        // 全局背景图依然完好无损
        Assert.NotNull(await repo2.ReadAttachmentBytesAsync(bgSha));
    }

    [Fact]
    public async Task EndToEndEncryptedSync_RoundTrip_ZeroPlaintextOnTarget_And_WrongPassphraseRejected()
    {
        var repoA = new SqliteVaultRepository(_tempVault);
        await repoA.InitializeAsync();
        var noteA = await repoA.CreateNoteAsync("群晖同步测试", DocumentFormat.Markdown, null, "机密NAS内容_SYNC_SECRET_01");
        byte[] imgBytes = [0x89, 0x50, 0x4E, 0x47, 9, 8, 7, 6];
        var attA = await repoA.SaveAttachmentAsync(noteA.Id, "pic.png", "image/png", imgBytes, isInline: true);

        var syncCfg = new SyncSettings
        {
            Provider = "LocalFolder",
            EndpointUrl = _tempSyncDir,
            EnableE2EE = true
        };
        var syncSvc = new EncryptedSyncService();

        // 设备 A 推送加密笔记与加密附件
        var reportA = await syncSvc.SynchronizeAsync(repoA, syncCfg, "", "StrongE2eeMasterPass!");
        Assert.True(reportA.UploadedNotes >= 1);
        Assert.True(reportA.UploadedBlobs >= 1);

        // 检查同步目标上的原始密文：严禁出现任何明文
        var noteSyncFile = Path.Combine(_tempSyncDir, "notes", $"{noteA.Id}.mke");
        Assert.True(File.Exists(noteSyncFile));
        var rawSyncedText = Encoding.Latin1.GetString(await File.ReadAllBytesAsync(noteSyncFile));
        Assert.DoesNotContain("SYNC_SECRET_01", rawSyncedText);

        // 错误口令必须解密失败
        var repoB = new SqliteVaultRepository(_tempVaultB);
        await repoB.InitializeAsync();
        await Assert.ThrowsAnyAsync<System.Security.Cryptography.CryptographicException>(() =>
            syncSvc.SynchronizeAsync(repoB, syncCfg, "", "WrongPassphrase"));

        // 正确口令完整拉取笔记正文与加密图片
        var reportB = await syncSvc.SynchronizeAsync(repoB, syncCfg, "", "StrongE2eeMasterPass!");
        Assert.True(reportB.DownloadedNotes >= 1);
        Assert.True(reportB.DownloadedBlobs >= 1);

        var syncedNoteOnB = await repoB.GetNoteByIdAsync(noteA.Id);
        Assert.NotNull(syncedNoteOnB);
        Assert.Equal("机密NAS内容_SYNC_SECRET_01", await repoB.ReadNoteContentAsync(syncedNoteOnB!));
        var syncedBlobOnB = await repoB.ReadAttachmentBytesAsync(attA.Sha256);
        Assert.NotNull(syncedBlobOnB);
        Assert.Equal(imgBytes, syncedBlobOnB.Value.Data);

        // 验证增量索引清单：同步拉齐设备 B 初始欢迎笔记后，零改动二次同步应跳过全部未变更笔记且无重复上传/下载
        Assert.True(File.Exists(Path.Combine(_tempSyncDir, "meta", "kdf.json")));
        Assert.True(File.Exists(Path.Combine(_tempSyncDir, "meta", "manifest.mke")));

        syncCfg.LastSyncTimeUtc = reportA.CompletedAtUtc;
        var reportASyncB = await syncSvc.SynchronizeWithProgressAsync(repoA, syncCfg, "", "StrongE2eeMasterPass!");
        syncCfg.LastSyncTimeUtc = reportASyncB.CompletedAtUtc;

        var progressEvents = new List<SyncProgressInfo>();
        var syncProgress = new Progress<SyncProgressInfo>(p => progressEvents.Add(p));
        var reportA2 = await syncSvc.SynchronizeWithProgressAsync(repoA, syncCfg, "", "StrongE2eeMasterPass!", syncProgress);
        Assert.Equal(0, reportA2.UploadedNotes);
        Assert.Equal(0, reportA2.DownloadedNotes);
        Assert.True(reportA2.SkippedUnchangedNotes >= 4);

        // 仅修改 1 篇笔记后再次同步：仅上传该 1 篇变更笔记，其余笔记全部跳过
        await Task.Delay(25);
        await repoA.SaveNoteContentAsync(noteA, "机密NAS内容_SYNC_SECRET_02");
        var reportA3 = await syncSvc.SynchronizeWithProgressAsync(repoA, syncCfg, "", "StrongE2eeMasterPass!");
        Assert.Equal(1, reportA3.UploadedNotes);
        Assert.Equal(0, reportA3.DownloadedNotes);
        Assert.True(reportA3.SkippedUnchangedNotes >= 3);

        // 向下兼容校验：旧版 MKSE v1 密文仍可被正确解密
        var legacyPlain = "LEGACY_V1_E2EE_PAYLOAD"u8.ToArray();
        var legacyBlob = EncryptedSyncService.WrapPayload(legacyPlain, enableE2ee: true, passphrase: "LegacyPass123!");
        Assert.Equal("MKSE", Encoding.ASCII.GetString(legacyBlob, 0, 4));
        var legacyDecoded = EncryptedSyncService.UnwrapPayload(legacyBlob, expectE2ee: true, passphrase: "LegacyPass123!");
        Assert.Equal(legacyPlain, legacyDecoded);
    }

    [Fact]
    public async Task EncryptedVault_StoresNotesAndImagesStrictlyEncrypted_ZeroPlaintextOnDisk()
    {
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();
        var cats = await repo.GetCategoriesAsync();

        var uniqueSecretMarker = "TOP_SECRET_MARKER_987654321_XYZ";
        var note = await repo.CreateNoteAsync(
            "机密截图文档",
            DocumentFormat.Markdown,
            cats[0].Id,
            $"正文包含敏感词 {uniqueSecretMarker}");

        byte[] fakePng = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0xDE, 0xAD, 0xBE, 0xEF, 0x42, 0x99];
        var att = await repo.SaveAttachmentAsync(note.Id, "screenshot_001.png", "image/png", fakePng, isInline: true);

        Assert.False(Directory.Exists(Path.Combine(_tempVault, "notes")));
        Assert.False(Directory.Exists(Path.Combine(_tempVault, "attachments")));
        Assert.False(File.Exists(Path.Combine(_tempVault, "config.json")));

        var loaded = await repo.ReadAttachmentBytesAsync(att.Sha256);
        Assert.NotNull(loaded);
        Assert.Equal(fakePng, loaded.Value.Data);

        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        var rawDbBytes = await File.ReadAllBytesAsync(Path.Combine(_tempVault, "vault.db"));
        Assert.False(rawDbBytes.AsSpan(0, 16).SequenceEqual("SQLite format 3\0"u8));

        var rawLatin = Encoding.Latin1.GetString(rawDbBytes);
        Assert.DoesNotContain(uniqueSecretMarker, rawLatin);
        Assert.DoesNotContain("screenshot_001.png", rawLatin);
    }

    [Fact]
    public async Task MknoteArchive_Import_RestoresMetadataHtmlAndEmbeddedImage()
    {
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();
        var migrator = new MKNote.Migration.VaultMigrationService(repo);

        // 构造一个自包含的合法 .mknote (SFDS + MKEN + ZLIB) 归档测试样本
        byte[] png1x1 = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=");
        var mknotePath = Path.Combine(_tempVault, "synthetic_sample.mknote");
        BuildSyntheticMknoteFile(mknotePath, "归档测试文档", "项目归档", "标签A", png1x1);

        var summary = await migrator.ImportMknoteFileAsync(mknotePath);
        Assert.Equal(1, summary.NotesImported);
        Assert.Equal(1, summary.AttachmentsImported);
        Assert.Equal(0, summary.SkippedCount);

        var cats = await repo.GetCategoriesAsync();
        var targetCat = cats.FirstOrDefault(c => c.Name == "项目归档");
        Assert.NotNull(targetCat);

        var notes = await repo.QueryNotesAsync(new NoteQueryFilter(CategoryId: targetCat!.Id));
        var imported = Assert.Single(notes);
        Assert.Equal("归档测试文档", imported.Title);
        Assert.Contains("标签A", imported.Tags);

        var html = await repo.ReadNoteContentAsync(imported);
        Assert.Contains("本地归档正文内容", html);
        var atts = await repo.GetAttachmentsAsync(imported.Id);
        var att = Assert.Single(atts);
        Assert.Contains($"https://vault.mknote.local/attachments/{att.Sha256}", html);

        var media = await repo.ReadAttachmentBytesAsync(att.Sha256);
        Assert.NotNull(media);
        Assert.StartsWith("image/", media.Value.MimeType, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(png1x1, media.Value.Data);
    }

    [Fact]
    public async Task HtmlFolder_And_MarkdownFolder_ImportExport_WorkEndToEnd()
    {
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();
        var migrator = new MKNote.Migration.VaultMigrationService(repo);

        byte[] png1x1 = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=");

        // 验证 HTML 文件夹导入（含相对路径图片）
        var htmlDir = Path.Combine(_tempVault, "html_export_sample");
        var filesSubDir = Path.Combine(htmlDir, "note_assets");
        Directory.CreateDirectory(filesSubDir);
        await File.WriteAllBytesAsync(Path.Combine(filesSubDir, "pic.png"), png1x1);
        await File.WriteAllTextAsync(Path.Combine(htmlDir, "note1.html"),
            "<html><head><title>HTML批量导入测试</title></head><body><p>完整正文内容</p><div><input type=\"checkbox\" checked=\"checked\" />今天早上2元</div><div><input type=\"checkbox\" />中午15元</div><img src=\"note_assets/pic.png\" /></body></html>");

        var htmlRes = await migrator.ImportHtmlFolderAsync(htmlDir);
        Assert.Equal(1, htmlRes.NotesImported);
        Assert.Equal(1, htmlRes.AttachmentsImported);
        var htmlNote = await repo.GetNoteByTitleAsync("HTML批量导入测试");
        var htmlBody = await repo.ReadNoteContentAsync(htmlNote!);
        Assert.Contains("完整正文内容", htmlBody);
        Assert.Contains("data-type=\"taskList\"", htmlBody);
        Assert.Contains("data-checked=\"true\"", htmlBody);
        Assert.Contains("data-checked=\"false\"", htmlBody);
        Assert.Contains("今天早上2元", htmlBody);
        Assert.Contains("中午15元", htmlBody);
        Assert.Contains("https://vault.mknote.local/attachments/", htmlBody);

        // 验证 Markdown 文件夹导出与重新导入（新增一篇独有 MD 笔记，导入到已有默认欢迎笔记的库 B 时仅导入独有篇并跳过重复欢迎笔记）
        await repo.CreateNoteAsync("跨库迁移独有文档", DocumentFormat.Markdown, null, "# 跨库迁移\n这是独有 Markdown 正文内容");
        var mdExportDir = Path.Combine(_tempVault, "md_export");
        var exportedCount = await migrator.ExportToMarkdownFolderAsync(mdExportDir);
        Assert.True(exportedCount >= 1);

        var repoImport = new SqliteVaultRepository(_tempVaultB);
        await repoImport.InitializeAsync();
        var migratorImport = new MKNote.Migration.VaultMigrationService(repoImport);
        var mdImportRes = await migratorImport.ImportMarkdownFolderAsync(mdExportDir);
        Assert.Equal(1, mdImportRes.NotesImported);
        Assert.True(mdImportRes.DuplicateCount >= 1);
    }

    [Fact]
    public async Task SingleNote_Category_And_Batch_Export_RespectFormatAndSubcategories()
    {
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();
        var migrator = new MKNote.Migration.VaultMigrationService(repo);

        var parentCat = await repo.CreateCategoryAsync("研发文档");
        var childCat = await repo.CreateCategoryAsync("架构子目录", parentCat.Id);
        var otherCat = await repo.CreateCategoryAsync("生活随笔");

        byte[] png1x1 = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=");

        var mdNote = await repo.CreateNoteAsync("接口规范", DocumentFormat.Markdown, parentCat.Id, "");
        var mdImg = await repo.SaveAttachmentAsync(mdNote.Id, "arch.png", "image/png", png1x1, isInline: true);
        await repo.SaveNoteContentAsync(mdNote, $"# 接口规范\n\n![架构图](https://vault.mknote.local/attachments/{mdImg.Sha256})");

        var richNote = await repo.CreateNoteAsync("设计评审", DocumentFormat.RichHtml, childCat.Id, "");
        var richImg = await repo.SaveAttachmentAsync(richNote.Id, "review.png", "image/png", png1x1, isInline: true);
        await repo.SaveNoteContentAsync(richNote, $"<p>评审结论</p><p><img src=\"https://vault.mknote.local/attachments/{richImg.Sha256}\" /></p>");

        // 同名笔记防覆盖校验
        var dupMd = await repo.CreateNoteAsync("接口规范", DocumentFormat.Markdown, parentCat.Id, "# 第二份接口规范");
        // 其他分类笔记（不应出现在「研发文档」单独导出中）
        var otherNote = await repo.CreateNoteAsync("周末计划", DocumentFormat.Markdown, otherCat.Id, "# 周末计划");

        // 1. 单篇 Markdown 导出：仅生成 .md + 同级 assets/
        var singleMdOut = Path.Combine(_tempVault, "single_export", "接口规范.md");
        var mdSum = await migrator.ExportSingleNoteAsync(mdNote, singleMdOut);
        Assert.Equal(1, mdSum.MarkdownCount);
        Assert.Equal(0, mdSum.HtmlCount);
        Assert.Equal(1, mdSum.ExportedAssets);
        Assert.True(File.Exists(singleMdOut));
        var mdText = await File.ReadAllTextAsync(singleMdOut);
        Assert.Contains("](assets/", mdText);
        Assert.DoesNotContain("vault.mknote.local", mdText);
        Assert.True(Directory.GetFiles(Path.Combine(Path.GetDirectoryName(singleMdOut)!, "assets")).Length == 1);

        // 2. 单篇富文本导出：仅生成独立单文件 .html（内嵌 Data URI 图片）
        var singleHtmlOut = Path.Combine(_tempVault, "single_export", "设计评审.html");
        var htmlSum = await migrator.ExportSingleNoteAsync(richNote, singleHtmlOut);
        Assert.Equal(0, htmlSum.MarkdownCount);
        Assert.Equal(1, htmlSum.HtmlCount);
        Assert.Equal(1, htmlSum.ExportedAssets);
        Assert.True(File.Exists(singleHtmlOut));
        var htmlText = await File.ReadAllTextAsync(singleHtmlOut);
        Assert.Contains("<!DOCTYPE html>", htmlText);
        Assert.Contains("data:image/png;base64,", htmlText);
        Assert.DoesNotContain("vault.mknote.local", htmlText);

        // 3. 分类单独导出（包含子分类）：保留多级目录树，自动区分 .md / .html，且不导出其他分类
        var catExportRoot = Path.Combine(_tempVault, "cat_export_all");
        var catSum = await migrator.ExportCategoryAsync(parentCat.Id, catExportRoot, includeSubcategories: true);
        Assert.Equal(3, catSum.ExportedNotes);
        Assert.Equal(2, catSum.MarkdownCount);
        Assert.Equal(1, catSum.HtmlCount);
        Assert.True(File.Exists(Path.Combine(catExportRoot, "研发文档", "接口规范.md")));
        Assert.True(File.Exists(Path.Combine(catExportRoot, "研发文档", "接口规范 (2).md")));
        Assert.True(File.Exists(Path.Combine(catExportRoot, "研发文档", "架构子目录", "设计评审.html")));
        Assert.False(Directory.Exists(Path.Combine(catExportRoot, "生活随笔")));

        // 4. 分类单独导出（仅当前层级，不含子分类）
        var catExportShallow = Path.Combine(_tempVault, "cat_export_shallow");
        var shallowSum = await migrator.ExportCategoryAsync(parentCat.Id, catExportShallow, includeSubcategories: false);
        Assert.Equal(2, shallowSum.ExportedNotes);
        Assert.Equal(2, shallowSum.MarkdownCount);
        Assert.Equal(0, shallowSum.HtmlCount);
        Assert.False(Directory.Exists(Path.Combine(catExportShallow, "研发文档", "架构子目录")));

        // 5. 多选批量导出
        var batchDir = Path.Combine(_tempVault, "batch_export");
        var batchSum = await migrator.ExportNotesBatchAsync([mdNote.Id, richNote.Id, otherNote.Id], batchDir);
        Assert.Equal(3, batchSum.ExportedNotes);
        Assert.Equal(2, batchSum.MarkdownCount);
        Assert.Equal(1, batchSum.HtmlCount);
        Assert.True(File.Exists(Path.Combine(batchDir, "接口规范.md")));
        Assert.True(File.Exists(Path.Combine(batchDir, "设计评审.html")));
        Assert.True(File.Exists(Path.Combine(batchDir, "周末计划.md")));
    }

    [Fact]
    public void MknoteEncodingDetector_HandlesBomlessUtf16LeLongChinesePrefix_PureChinese_AndUtf8()
    {
        // 1. 精准复现：前 128 字节全为中文（无任何 ASCII/HTML 标签），后续才出现英文与 <br><br> 的无 BOM UTF-16LE 文档
        var longChinesePrefix = new string('故', 80) + "这里对故障评估系统手机端APP使用做了FAQ<br><br>请在菜单中查看常见问题说明。";
        var utf16LeBytes = Encoding.Unicode.GetBytes(longChinesePrefix);
        Assert.Equal(longChinesePrefix, MKNote.Migration.MknotePackageReader.DecodeHtmlPayload(utf16LeBytes));
        Assert.Equal(longChinesePrefix, MKNote.Migration.MknotePackageReader.DecodeTextSmart(utf16LeBytes));

        // 2. 全文纯中文、无任何 ASCII 字符和 HTML 标签的无 BOM UTF-16LE 文档
        var pureChinese = "关于故障评估系统手机端日常巡检与运维使用说明的完整汇总记录";
        var pureChineseLe = Encoding.Unicode.GetBytes(pureChinese);
        Assert.Equal(pureChinese, MKNote.Migration.MknotePackageReader.DecodeHtmlPayload(pureChineseLe));

        // 3. 标准无 BOM UTF-8 中文 HTML 正常解码
        var utf8Html = "<p>这是标准 UTF-8 中文文档，含符号 C# &amp; FAQ</p>";
        var utf8Bytes = Encoding.UTF8.GetBytes(utf8Html);
        Assert.Equal(utf8Html, MKNote.Migration.MknotePackageReader.DecodeHtmlPayload(utf8Bytes));
        Assert.Equal(utf8Html, MKNote.Migration.MknotePackageReader.DecodeTextSmart(utf8Bytes));
    }

    [Fact]
    public async Task SyncStrategies_TombstoneDeletion_LocalMaster_MergeKeepBoth_And_RemoteMaster()
    {
        var repoA = new SqliteVaultRepository(_tempVault);
        await repoA.InitializeAsync();
        var repoB = new SqliteVaultRepository(_tempVaultB);
        await repoB.InitializeAsync();

        var noteKeep = await repoA.CreateNoteAsync("保留文档", DocumentFormat.Markdown, null, "初始正文_A");
        var noteToDelete = await repoA.CreateNoteAsync("待删文档", DocumentFormat.Markdown, null, "即将被彻底删除");

        var cfg = new SyncSettings
        {
            Provider = "LocalFolder",
            EndpointUrl = _tempSyncDir,
            EnableE2EE = true,
            SyncMode = EncryptedSyncService.ModeBidirectional
        };
        var svc = new EncryptedSyncService();
        const string pass = "SyncStrategyTestPass#2026";

        // 1. 双向首次同步：设备 A -> 远端 -> 设备 B
        await svc.SynchronizeWithProgressAsync(repoA, cfg, "", pass);
        await svc.SynchronizeWithProgressAsync(repoB, cfg, "", pass);
        Assert.NotNull(await repoB.GetNoteByIdAsync(noteToDelete.Id));

        // 2. Bidirectional 墓碑删除测试：设备 A 彻底删除 noteToDelete 后再同步，绝不复活且清理远端 + 联动删除设备 B
        await Task.Delay(25);
        await repoA.PermanentlyDeleteNoteAsync(noteToDelete.Id);
        var repDelA = await svc.SynchronizeWithProgressAsync(repoA, cfg, "", pass);
        Assert.True(repDelA.DeletedRemoteNotes >= 1);
        Assert.Null(await repoA.GetNoteByIdAsync(noteToDelete.Id));
        Assert.False(File.Exists(Path.Combine(_tempSyncDir, "notes", $"{noteToDelete.Id}.mke")));

        var repDelB = await svc.SynchronizeWithProgressAsync(repoB, cfg, "", pass);
        Assert.True(repDelB.DeletedLocalNotes >= 1);
        Assert.Null(await repoB.GetNoteByIdAsync(noteToDelete.Id));

        // 3. MergeKeepBoth（保留两者只增不删）：设备 A 删掉 noteKeep，但用 MergeKeepBoth 同步时远端不会被删，反而保留拉回
        var noteMerge = await repoA.CreateNoteAsync("保守归档", DocumentFormat.Markdown, null, "永不删远端");
        await svc.SynchronizeWithProgressAsync(repoA, cfg, "", pass);
        await Task.Delay(25);
        await repoA.PermanentlyDeleteNoteAsync(noteMerge.Id);

        cfg.SyncMode = EncryptedSyncService.ModeMergeKeepBoth;
        var repMerge = await svc.SynchronizeWithProgressAsync(repoA, cfg, "", pass);
        Assert.Equal(0, repMerge.DeletedRemoteNotes);
        Assert.NotNull(await repoA.GetNoteByIdAsync(noteMerge.Id));
        Assert.True(File.Exists(Path.Combine(_tempSyncDir, "notes", $"{noteMerge.Id}.mke")));

        // 4. LocalMaster（以本地为主单向镜像）：设备 A 删掉 noteMerge 后执行 LocalMaster，直接清理远端残留且绝不拉回
        await Task.Delay(25);
        await repoA.PermanentlyDeleteNoteAsync(noteMerge.Id);
        cfg.SyncMode = EncryptedSyncService.ModeLocalMaster;
        var repLocalMaster = await svc.SynchronizeWithProgressAsync(repoA, cfg, "", pass);
        Assert.True(repLocalMaster.DeletedRemoteNotes >= 1);
        Assert.Equal(0, repLocalMaster.DownloadedNotes);
        Assert.Null(await repoA.GetNoteByIdAsync(noteMerge.Id));
        Assert.False(File.Exists(Path.Combine(_tempSyncDir, "notes", $"{noteMerge.Id}.mke")));

        // 5. RemoteMaster（以远端为主恢复覆盖本地）：设备 B 本地篡改 noteKeep 正文，执行 RemoteMaster 后被远端版本覆盖恢复
        await Task.Delay(25);
        var bNote = await repoB.GetNoteByIdAsync(noteKeep.Id);
        Assert.NotNull(bNote);
        await repoB.SaveNoteContentAsync(bNote!, "设备B误改后的本地内容");

        cfg.SyncMode = EncryptedSyncService.ModeRemoteMaster;
        var repRemoteMaster = await svc.SynchronizeWithProgressAsync(repoB, cfg, "", pass);
        Assert.Equal(0, repRemoteMaster.UploadedNotes);
        Assert.True(repRemoteMaster.DownloadedNotes >= 1);
        var restoredB = await repoB.GetNoteByIdAsync(noteKeep.Id);
        Assert.Equal("初始正文_A", await repoB.ReadNoteContentAsync(restoredB!));
    }

    [Fact]
    public async Task Import_StrictDuplicateDetection_SkipsIdenticalAndImportsModified()
    {
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();
        var migrator = new MKNote.Migration.VaultMigrationService(repo);
        byte[] png1x1 = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=");

        // 1. .mknote 单文件归档判重（含内嵌图片）
        var mknotePath = Path.Combine(_tempVault, "dup_sample.mknote");
        BuildSyntheticMknoteFile(mknotePath, "归档判重文档", "判重分类", "标签1", png1x1);

        var firstMk = await migrator.ImportMknoteFileAsync(mknotePath);
        Assert.Equal(1, firstMk.NotesImported);
        Assert.Equal(0, firstMk.DuplicateCount);

        // 再次导入完全相同的 .mknote -> 必须跳过且不新建分类/笔记
        var secondMk = await migrator.ImportMknoteFileAsync(mknotePath);
        Assert.Equal(0, secondMk.NotesImported);
        Assert.Equal(0, secondMk.CategoriesImported);
        Assert.Equal(1, secondMk.DuplicateCount);
        Assert.Contains("归档判重文档", secondMk.DuplicateTitles!);

        // 同标题但不同图片内容 -> 不得误判为重复，正常导入
        byte[] pngDifferent = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4, 5];
        var mknoteChangedImg = Path.Combine(_tempVault, "dup_sample_v2.mknote");
        BuildSyntheticMknoteFile(mknoteChangedImg, "归档判重文档", "判重分类", "标签1", pngDifferent);
        var thirdMk = await migrator.ImportMknoteFileAsync(mknoteChangedImg);
        Assert.Equal(1, thirdMk.NotesImported);
        Assert.Equal(0, thirdMk.DuplicateCount);

        // 2. Markdown 文件夹判重（完全相同跳过且不产生空分类；改动 1 字则正常导入）
        var mdDir = Path.Combine(_tempVault, "md_dup_test");
        Directory.CreateDirectory(mdDir);
        await File.WriteAllTextAsync(Path.Combine(mdDir, "说明.md"), "# 标题\r\n完全一致的正文内容");

        var md1 = await migrator.ImportMarkdownFolderAsync(mdDir);
        Assert.Equal(1, md1.NotesImported);
        Assert.Equal(0, md1.DuplicateCount);

        // 换用 Unix \n 换行符但内容完全一致 -> 同样识别为重复并跳过，且不建空分类
        await File.WriteAllTextAsync(Path.Combine(mdDir, "说明.md"), "# 标题\n完全一致的正文内容");
        var md2 = await migrator.ImportMarkdownFolderAsync(mdDir);
        Assert.Equal(0, md2.NotesImported);
        Assert.Equal(0, md2.CategoriesImported);
        Assert.Equal(1, md2.DuplicateCount);
        Assert.Contains("说明", md2.DuplicateTitles!);

        // 改动 1 个字 -> 正常导入
        await File.WriteAllTextAsync(Path.Combine(mdDir, "说明.md"), "# 标题\n完全一致的正文内容2");
        var md3 = await migrator.ImportMarkdownFolderAsync(mdDir);
        Assert.Equal(1, md3.NotesImported);
        Assert.Equal(0, md3.DuplicateCount);

        // 3. HTML 文件夹判重（含本地图片与待办复选框）
        var htmlDir = Path.Combine(_tempVault, "html_dup_test");
        Directory.CreateDirectory(htmlDir);
        await File.WriteAllBytesAsync(Path.Combine(htmlDir, "a.png"), png1x1);
        await File.WriteAllTextAsync(Path.Combine(htmlDir, "todo.html"),
            "<html><head><title>HTML判重</title></head><body><div><input type=\"checkbox\" checked />事项1</div><img src=\"a.png\" /></body></html>");

        var h1 = await migrator.ImportHtmlFolderAsync(htmlDir);
        Assert.Equal(1, h1.NotesImported);
        Assert.Equal(0, h1.DuplicateCount);

        var h2 = await migrator.ImportHtmlFolderAsync(htmlDir);
        Assert.Equal(0, h2.NotesImported);
        Assert.Equal(0, h2.CategoriesImported);
        Assert.Equal(1, h2.DuplicateCount);
        Assert.Contains("HTML判重", h2.DuplicateTitles!);
    }

    [Fact]
    public void WebDav_IsPrivateLanHost_AllowsOnlyPrivateLan_And_BlocksPublicHosts()
    {
        // 合法局域网地址应放行
        Assert.True(WebDavSyncTransport.IsPrivateLanHost("localhost"));
        Assert.True(WebDavSyncTransport.IsPrivateLanHost("127.0.0.1"));
        Assert.True(WebDavSyncTransport.IsPrivateLanHost("192.168.1.100"));
        Assert.True(WebDavSyncTransport.IsPrivateLanHost("10.0.0.5"));
        Assert.True(WebDavSyncTransport.IsPrivateLanHost("172.16.8.9"));
        Assert.True(WebDavSyncTransport.IsPrivateLanHost("172.31.255.1"));
        Assert.True(WebDavSyncTransport.IsPrivateLanHost("nas.local"));
        Assert.True(WebDavSyncTransport.IsPrivateLanHost("synology-nas"));

        // 公网域名与公网 IP 必须严格拒绝跳过 TLS 校验
        Assert.False(WebDavSyncTransport.IsPrivateLanHost("dav.example.com"));
        Assert.False(WebDavSyncTransport.IsPrivateLanHost("8.8.8.8"));
        Assert.False(WebDavSyncTransport.IsPrivateLanHost("172.32.0.1"));
        Assert.False(WebDavSyncTransport.IsPrivateLanHost("192.169.1.1"));
        Assert.False(WebDavSyncTransport.IsPrivateLanHost(""));
    }

    [Fact]
    public void VaultKeyManager_PortablePassphrase_Mkp2_Lifecycle_And_CorruptEnvelopeGuard()
    {
        // 1. 验证便携模式既有 MKVP vault.key 读写向下兼容，不破坏老数据
        var portableDir = Path.Combine(_tempVault, "portable_compat");
        var km1 = VaultKeyManager.LoadOrCreate(portableDir, isPortableMode: true);
        Assert.Equal(VaultKeyProtectionMode.PortableEnvelope, km1.ProtectionMode);
        Assert.False(VaultKeyManager.RequiresPortablePassphrase(portableDir));

        var cipher = km1.EncryptString("既有便携库数据兼容测试");
        var km2 = VaultKeyManager.LoadOrCreate(portableDir, isPortableMode: true);
        Assert.Equal(km1.SqlCipherPasswordHex, km2.SqlCipherPasswordHex);
        Assert.Equal("既有便携库数据兼容测试", km2.DecryptString(cipher));

        // 2. 无损原地升级 MKVP -> MKP2（强口令 PBKDF2-SHA512 保护），主密钥与既有密文完全一致
        km2.RewrapAsPortablePassphrase(portableDir, "PortableStrongPass#2026");
        Assert.Equal(VaultKeyProtectionMode.PortablePassphrase, km2.ProtectionMode);
        Assert.True(VaultKeyManager.RequiresPortablePassphrase(portableDir));

        // 未提供口令必须抛出 PortableVaultPassphraseRequiredException，错误口令必须拒绝
        Assert.Throws<PortableVaultPassphraseRequiredException>(() =>
            VaultKeyManager.LoadOrCreate(portableDir, isPortableMode: true, portablePassphrase: null));
        Assert.ThrowsAny<System.Security.Cryptography.CryptographicException>(() =>
            VaultKeyManager.LoadOrCreate(portableDir, isPortableMode: true, portablePassphrase: "WrongPass"));

        // 正确口令无损解锁，主密钥完全一致，既有密文可正常解密
        var km3 = VaultKeyManager.LoadOrCreate(portableDir, isPortableMode: true, portablePassphrase: "PortableStrongPass#2026");
        Assert.Equal(km1.SqlCipherPasswordHex, km3.SqlCipherPasswordHex);
        Assert.Equal("既有便携库数据兼容测试", km3.DecryptString(cipher));

        // 3. 可无损退回 MKVP 免口令便携信封，仍不丢失任何数据
        km3.RewrapAsLegacyPortable(portableDir);
        Assert.False(VaultKeyManager.RequiresPortablePassphrase(portableDir));
        var km4 = VaultKeyManager.LoadOrCreate(portableDir, isPortableMode: true);
        Assert.Equal(km1.SqlCipherPasswordHex, km4.SqlCipherPasswordHex);
        Assert.Equal("既有便携库数据兼容测试", km4.DecryptString(cipher));

        // 4. 直接初始化 MKP2 便携强口令库
        var directDir = Path.Combine(_tempVault, "portable_direct_mkp2");
        var kmDirect = VaultKeyManager.LoadOrCreate(directDir, isPortableMode: true, portablePassphrase: "DirectPass#2026");
        Assert.Equal(VaultKeyProtectionMode.PortablePassphrase, kmDirect.ProtectionMode);
        Assert.True(VaultKeyManager.RequiresPortablePassphrase(directDir));
        var kmDirectReload = VaultKeyManager.LoadOrCreate(directDir, isPortableMode: true, portablePassphrase: "DirectPass#2026");
        Assert.Equal(kmDirect.SqlCipherPasswordHex, kmDirectReload.SqlCipherPasswordHex);

        // 5. 截断/损坏的 MKP2 文件（< 84B）：RequiresPortablePassphrase 返回 false，LoadOrCreate 明确报错且绝不静默覆写原文件
        var corruptDir = Path.Combine(_tempVault, "portable_corrupt_mkp2");
        Directory.CreateDirectory(corruptDir);
        var corruptKeyFile = Path.Combine(corruptDir, "vault.key");
        var truncatedBytes = Encoding.ASCII.GetBytes("MKP2_TRUNCATED_20B!!");
        File.WriteAllBytes(corruptKeyFile, truncatedBytes);

        Assert.False(VaultKeyManager.RequiresPortablePassphrase(corruptDir));
        Assert.ThrowsAny<System.Security.Cryptography.CryptographicException>(() =>
            VaultKeyManager.LoadOrCreate(corruptDir, isPortableMode: true, portablePassphrase: "AnyPass"));
        Assert.Equal(truncatedBytes, File.ReadAllBytes(corruptKeyFile));
    }

    [Fact]
    public void Sync_E2ee_Rejects_MkspDowngrade_And_WebDav_Blocks_UnsafeRedirects()
    {
        // E2EE 开启态下必须硬拒绝远端 MKSP 明文降级封包
        var plainBytes = Encoding.UTF8.GetBytes("{\"forged\":\"tombstone\"}");
        var mkspBlob = EncryptedSyncService.WrapPayload(plainBytes, enableE2ee: false, passphrase: null);

        Assert.Throws<System.Security.Cryptography.CryptographicException>(() =>
            EncryptedSyncService.UnwrapPayload(mkspBlob, expectE2ee: true, passphrase: "SyncStrongPassword!"));

        // 仅显式关闭 E2EE 时允许解析 MKSP
        var unwrapped = EncryptedSyncService.UnwrapPayload(mkspBlob, expectE2ee: false, passphrase: null);
        Assert.Equal(plainBytes, unwrapped);

        // WebDAV 重定向安全校验：允许同源路径修正与同主机 http->https 升级
        Assert.True(WebDavSyncTransport.IsSafeRedirect(
            new Uri("https://dav.example.com/notes"),
            new Uri("https://dav.example.com/notes/")));
        Assert.True(WebDavSyncTransport.IsSafeRedirect(
            new Uri("http://dav.example.com/notes"),
            new Uri("https://dav.example.com/notes/")));

        // 严禁 HTTPS -> HTTP 协议降级、跨主机与跨端口重定向
        Assert.False(WebDavSyncTransport.IsSafeRedirect(
            new Uri("https://dav.example.com/notes"),
            new Uri("http://dav.example.com/notes")));
        Assert.False(WebDavSyncTransport.IsSafeRedirect(
            new Uri("https://dav.example.com/notes"),
            new Uri("https://evil.example.net/notes")));
        Assert.False(WebDavSyncTransport.IsSafeRedirect(
            new Uri("https://dav.example.com:8443/notes"),
            new Uri("https://dav.example.com:9443/notes")));
    }

    [Fact]
    public async Task CrashRecovery_IgnoresStaleMkr_And_Initialize_NeverDeletesUserSubdirectories()
    {
        // 1. 预先在 VaultRootPath 下放置用户自定义 notes/ 目录，验证 InitializeAsync 绝不静默删除
        var safeDir = Path.Combine(_tempVault, "safe_startup_vault");
        var userNotesDir = Path.Combine(safeDir, "notes");
        Directory.CreateDirectory(userNotesDir);
        var sentinelFile = Path.Combine(userNotesDir, "keep_me.txt");
        await File.WriteAllTextAsync(sentinelFile, "user-owned-file");

        var repo = new SqliteVaultRepository(safeDir);
        await repo.InitializeAsync();
        Assert.True(File.Exists(sentinelFile));
        Assert.Equal("user-owned-file", await File.ReadAllTextAsync(sentinelFile));

        // 2. 验证过期的 .mkr 日志不会静默回滚库内更新后的正文
        var cats = await repo.GetCategoriesAsync();
        var note = await repo.CreateNoteAsync("崩溃防回滚测试", DocumentFormat.Markdown, cats[0].Id, "初始正文");
        await repo.SaveCrashRecoveryEntryAsync(note.Id, note.Title, note.DocFormat, "旧的崩溃草稿");

        // 稍作等待确保新提交时间戳严格大于 .mkr SavedAt，且手动保留一份旧 .mkr 模拟清理失败残留
        var mkrPath = Path.Combine(safeDir, "recovery", $"{note.Id}.mkr");
        var staleMkrBytes = await File.ReadAllBytesAsync(mkrPath);
        await Task.Delay(50);
        await repo.SaveNoteContentAsync(note, "用户最新提交正文");
        await File.WriteAllBytesAsync(mkrPath, staleMkrBytes);

        var recovered = await repo.RecoverPendingDirtyNotesAsync();
        Assert.Empty(recovered);
        Assert.Equal("用户最新提交正文", await repo.ReadNoteContentAsync(note));
        Assert.False(File.Exists(mkrPath));

        // 3. 验证 ClearSearchCache 可安全清空缓存不抛异常
        repo.ClearSearchCache();
    }

    [Fact]
    public void ShortcutGuard_TryParseGlobalHotKey_AllowsDefaults_And_BlocksDangerousCombos()
    {
        // 三个默认全局热键必须可合法解析（不与 IsReservedAppShortcut 冲突）
        Assert.True(ShortcutGuard.TryParseGlobalHotKey("Ctrl+Alt+M", out var m1, out var vk1, out var err1));
        Assert.Equal(0x0002u | 0x0001u, m1);
        Assert.Equal((uint)'M', vk1);
        Assert.Null(err1);

        Assert.True(ShortcutGuard.TryParseGlobalHotKey("Ctrl+Alt+N", out _, out var vk2, out _));
        Assert.Equal((uint)'N', vk2);
        Assert.True(ShortcutGuard.TryParseGlobalHotKey("Ctrl+Alt+F", out _, out var vk3, out _));
        Assert.Equal((uint)'F', vk3);
        Assert.True(ShortcutGuard.TryParseGlobalHotKey("Win+Shift+F9", out var m4, out var vk4, out _));
        Assert.Equal(0x0008u | 0x0004u, m4);
        Assert.Equal(0x78u, vk4); // VK_F9

        // 危险系统键与缺少修饰键的组合必须拦截
        Assert.False(ShortcutGuard.TryParseGlobalHotKey("Alt+F4", out _, out _, out _));
        Assert.False(ShortcutGuard.TryParseGlobalHotKey("Ctrl+Alt+Delete", out _, out _, out _));
        Assert.False(ShortcutGuard.TryParseGlobalHotKey("M", out _, out _, out _));
        Assert.False(ShortcutGuard.TryParseGlobalHotKey("", out _, out _, out _));
    }

    [Fact]
    public void WebDav_TofuCertificatePinning_DetectsFirstPin_Match_And_MitmMismatch()
    {
        var fp1 = "AA11BB22CC33DD44EE55FF6600112233445566778899AABBCCDDEEFF00112233";
        var fp2 = "FF99EE88DD77CC66BB55AA4433221100FF99EE88DD77CC66BB55AA4433221100";

        // 首次连接无既有指纹 -> NewlyPinned
        Assert.Equal(WebDavSyncTransport.TofuPinDecision.NewlyPinned, WebDavSyncTransport.EvaluateTofuCertificatePin("", fp1));
        // 指纹匹配（忽略大小写与冒号分隔） -> Matched
        Assert.Equal(WebDavSyncTransport.TofuPinDecision.Matched, WebDavSyncTransport.EvaluateTofuCertificatePin(fp1, fp1.ToLowerInvariant()));
        // 证书指纹变化 -> 阻断 MITM
        Assert.Equal(WebDavSyncTransport.TofuPinDecision.MismatchBlocked, WebDavSyncTransport.EvaluateTofuCertificatePin(fp1, fp2));
        Assert.Equal(WebDavSyncTransport.TofuPinDecision.MismatchBlocked, WebDavSyncTransport.EvaluateTofuCertificatePin(fp1, ""));
    }

    [Fact]
    public async Task AutoBackup_WriteVerifyPrune_PreservesManualAndUnrelatedFiles()
    {
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();

        var backupDir = Path.Combine(_tempVault, "custom_auto_backups");
        Directory.CreateDirectory(backupDir);

        // 预置手动备份、用户无关文件以及两份更早的自动备份
        var manualPath = await repo.CreateLocalBackupAsync(backupDir);
        var unrelated = Path.Combine(backupDir, "user_important.txt");
        await File.WriteAllTextAsync(unrelated, "do-not-delete");
        var oldAuto1 = Path.Combine(backupDir, "MKNoteAutoBackup_20240101_000001Z.mkbackup");
        var oldAuto2 = Path.Combine(backupDir, "MKNoteAutoBackup_20240102_000002Z.mkbackup");
        await File.WriteAllTextAsync(oldAuto1, "old1");
        await File.WriteAllTextAsync(oldAuto2, "old2");

        // 执行自动备份并设置最大保留 2 份 -> 应仅删最旧的 oldAuto1，保留最新自动备份与 oldAuto2
        var newest = await repo.CreateAutoBackupAsync(backupDir, maxBackupCount: 2);
        Assert.True(File.Exists(newest));
        Assert.False(File.Exists(oldAuto1));
        Assert.True(File.Exists(oldAuto2));

        // 手动备份与用户无关文件必须完好无损
        Assert.True(File.Exists(manualPath));
        Assert.True(File.Exists(unrelated));

        // 验证 GetLatestAutoBackupUtc 可准确解析最新自动备份 UTC 时间戳
        var latestUtc = repo.GetLatestAutoBackupUtc(backupDir);
        Assert.NotNull(latestUtc);
        Assert.True(latestUtc!.Value > new DateTimeOffset(2025, 1, 1, 0, 0, 0, TimeSpan.Zero));
    }

    [Fact]
    public async Task Storage_StreamingMediaBlobs_AtomicSyncedUpsert_And_DeleteRevisions()
    {
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();
        var cats = await repo.GetCategoriesAsync();
        var note = await repo.CreateNoteAsync("M1流式与快照测试", DocumentFormat.Markdown, cats[0].Id, "初版正文");

        // 1. 保存附件并验证按哈希列举 + 单项流式解密读取
        var imgBytes = new byte[] { 137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4 };
        var att = await repo.SaveAttachmentAsync(note.Id, "demo.png", "image/png", imgBytes, isInline: true);
        var hashes = await repo.ListMediaBlobHashesAsync();
        Assert.Contains(att.Sha256, hashes);

        var single = await repo.ExportSingleMediaBlobAsync(att.Sha256);
        Assert.NotNull(single);
        Assert.Equal(imgBytes, single!.Value.Data);

        // 2. 验证 UpsertSyncedNoteAsync 精确保留远端时间戳且原子提交
        var remoteTime = new DateTimeOffset(2026, 6, 15, 12, 30, 0, TimeSpan.Zero);
        note.UpdatedAt = remoteTime;
        await repo.UpsertSyncedNoteAsync(note, "远端同步更新正文");
        var reloaded = await repo.GetNoteByIdAsync(note.Id);
        Assert.NotNull(reloaded);
        Assert.Equal(remoteTime.ToUnixTimeMilliseconds(), reloaded!.UpdatedAt.ToUnixTimeMilliseconds());
        Assert.Equal("远端同步更新正文", await repo.ReadNoteContentAsync(reloaded));

        // 3. 验证 DeleteNoteRevisionsAsync 可彻底清空单篇笔记历史快照（启用单篇加密时用）
        var revsBefore = await repo.GetRevisionsAsync(note.Id);
        Assert.NotEmpty(revsBefore);
        await repo.DeleteNoteRevisionsAsync(note.Id);
        var revsAfter = await repo.GetRevisionsAsync(note.Id);
        Assert.Empty(revsAfter);
    }

    [Fact]
    public void BoundedSearchCache_EnforcesEntryAndCharBudgets_WithLruEviction()
    {
        var cache = new BoundedSearchCache(maxEntries: 2, maxTotalChars: 2048);
        cache.Set("n1", "sha1", "alpha");
        cache.Set("n2", "sha2", "beta");
        Assert.Equal(2, cache.Count);

        // 命中 n1 提升至 MRU，再写入 n3 时应淘汰最久未用的 n2
        Assert.True(cache.TryGet("n1", "sha1", out var hit1));
        Assert.Equal("alpha", hit1);
        cache.Set("n3", "sha3", "gamma");
        Assert.Equal(2, cache.Count);
        Assert.True(cache.TryGet("n1", "sha1", out _));
        Assert.False(cache.TryGet("n2", "sha2", out _));
        Assert.True(cache.TryGet("n3", "sha3", out _));

        // 单篇超大文档（> maxTotalChars / 2）不进入常驻缓存，避免一次清空热点
        cache.Set("giant", "shag", new string('X', 1500));
        Assert.False(cache.TryGet("giant", "shag", out _));
        Assert.Equal(2, cache.Count);

        // SHA 不匹配自动失效；Clear 归零
        Assert.False(cache.TryGet("n1", "sha_changed", out _));
        cache.Clear();
        Assert.Equal(0, cache.Count);
        Assert.Equal(0, cache.TotalChars);
    }

    [Fact]
    public void ThreeWaySync_DetectsClockSkew_FirstSyncConflict_And_EqualTimestampConflict()
    {
        var t1 = new DateTimeOffset(2026, 6, 1, 10, 0, 0, TimeSpan.Zero);
        var t2 = new DateTimeOffset(2026, 6, 1, 11, 0, 0, TimeSpan.Zero);

        // 内容一致
        Assert.Equal(
            EncryptedSyncService.ThreeWayResolution.Identical,
            EncryptedSyncService.EvaluateThreeWaySync("base", "same", "same", t1, t2));

        // 仅本地改动（即使远端时钟偏快，三向基线依然准确判为上传本地）
        Assert.Equal(
            EncryptedSyncService.ThreeWayResolution.TakeLocal,
            EncryptedSyncService.EvaluateThreeWaySync("base", "local_new", "base", t1, t2));

        // 仅远端改动（即使本地时钟偏快，依然准确判为拉取远端）
        Assert.Equal(
            EncryptedSyncService.ThreeWayResolution.TakeRemote,
            EncryptedSyncService.EvaluateThreeWaySync("base", "base", "remote_new", t2, t1));

        // 双端相对基线均有修改 -> 必须保留冲突副本
        Assert.Equal(
            EncryptedSyncService.ThreeWayResolution.ConflictTakeRemote,
            EncryptedSyncService.EvaluateThreeWaySync("base", "local_new", "remote_new", t1, t2));

        // 首次跨端同步（baseSha == null）且时间戳相等但内容不同 -> 必须判冲突并保留副本，绝不静默丢改
        Assert.Equal(
            EncryptedSyncService.ThreeWayResolution.ConflictTakeLocal,
            EncryptedSyncService.EvaluateThreeWaySync(null, "local_a", "remote_b", t1, t1));
    }

    [Fact]
    public async Task SyncBaselines_PersistAcrossVaultReload_And_WebDavETagExtraction()
    {
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();

        await repo.UpsertSyncBaselinesAsync(new Dictionary<string, string>
        {
            ["note-1"] = "sha256_aaa",
            ["note-2"] = "sha256_bbb"
        });

        // 重新加载仓储验证 sync_baselines 持久化无损
        var repo2 = new SqliteVaultRepository(_tempVault);
        await repo2.InitializeAsync();
        var loaded = await repo2.GetSyncBaselinesAsync();
        Assert.Equal("sha256_aaa", loaded["note-1"]);
        Assert.Equal("sha256_bbb", loaded["note-2"]);

        // 验证 WebDAV ETag 提取（强/弱 ETag）
        using var resp = new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.OK);
        resp.Headers.TryAddWithoutValidation("ETag", "\"etag-v1-abc\"");
        Assert.Equal("\"etag-v1-abc\"", WebDavSyncTransport.ExtractNormalizedETag(resp));
        Assert.False(WebDavSyncTransport.IsWeakETag("\"etag-v1-abc\""));
        Assert.True(WebDavSyncTransport.IsWeakETag("W/\"weak-etag-1\""));
    }

    [Fact]
    public async Task WebDavConditionalWrite_Handles412_WeakETag_IfNoneMatch_And_NoRetryOnUnsafeRedirect()
    {
        var requests = new List<(System.Net.Http.HttpMethod Method, string Uri, string? IfMatch, string? IfNoneMatch)>();
        var handler = new DelegateHttpMessageHandler(req =>
        {
            var ifMatch = req.Headers.TryGetValues("If-Match", out var im) ? im.FirstOrDefault() : null;
            var ifNone = req.Headers.TryGetValues("If-None-Match", out var inm) ? inm.FirstOrDefault() : null;
            requests.Add((req.Method, req.RequestUri!.ToString(), ifMatch, ifNone));

            var path = req.RequestUri!.AbsolutePath;
            if (path.EndsWith("/meta/new.mke", StringComparison.Ordinal))
            {
                if (req.Method == System.Net.Http.HttpMethod.Get)
                    return new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.NotFound);
                var ok = new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.Created);
                ok.Headers.TryAddWithoutValidation("ETag", "\"strong-1\"");
                return ok;
            }
            if (path.EndsWith("/meta/weak.mke", StringComparison.Ordinal))
            {
                if (req.Method == System.Net.Http.HttpMethod.Get)
                {
                    var r = new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.OK)
                    {
                        Content = new System.Net.Http.ByteArrayContent("ok"u8.ToArray())
                    };
                    r.Headers.TryAddWithoutValidation("ETag", "W/\"weak-v1\"");
                    return r;
                }
                return new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.OK);
            }
            if (path.EndsWith("/meta/conflict.mke", StringComparison.Ordinal))
            {
                if (req.Method == System.Net.Http.HttpMethod.Get)
                {
                    var r = new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.OK)
                    {
                        Content = new System.Net.Http.ByteArrayContent("old"u8.ToArray())
                    };
                    r.Headers.TryAddWithoutValidation("ETag", "\"etag-stale\"");
                    return r;
                }
                return new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.PreconditionFailed);
            }
            if (path.EndsWith("/meta/evil-redirect", StringComparison.Ordinal))
            {
                var redir = new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.Found);
                redir.Headers.Location = new Uri("http://evil.external.test/steal");
                return redir;
            }
            return new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.OK);
        });

        using var transport = new WebDavSyncTransport(
            "https://nas.local:5006",
            "/MKNote",
            "user",
            "pass",
            allowSelfSignedLanCert: false,
            customHandler: handler);

        // 1. 观测 404 后首次条件写必须携带 If-None-Match: *（CQR-05）
        Assert.Null(await transport.ReadFileAsync("meta/new.mke"));
        await transport.WriteFileConditionalAsync("meta/new.mke", [1, 2, 3]);
        Assert.Contains(requests, r => r.Method == System.Net.Http.HttpMethod.Put && r.Uri.EndsWith("/meta/new.mke") && r.IfNoneMatch == "*" && r.IfMatch is null);

        // 2. 弱 ETag（W/"..."）严禁发往强比较 If-Match（CQR-05）
        Assert.NotNull(await transport.ReadFileAsync("meta/weak.mke"));
        await transport.WriteFileConditionalAsync("meta/weak.mke", [4, 5]);
        Assert.Contains(requests, r => r.Method == System.Net.Http.HttpMethod.Put && r.Uri.EndsWith("/meta/weak.mke") && r.IfMatch is null);

        // 3. 强 ETag 携带 If-Match 且遇到 HTTP 412 时抛出 IOException 中止覆写（CQR-05）
        Assert.NotNull(await transport.ReadFileAsync("meta/conflict.mke"));
        await Assert.ThrowsAsync<IOException>(() => transport.WriteFileConditionalAsync("meta/conflict.mke", [6, 7]));
        Assert.Contains(requests, r => r.Method == System.Net.Http.HttpMethod.Put && r.Uri.EndsWith("/meta/conflict.mke") && r.IfMatch == "\"etag-stale\"");

        // 4. 不安全重定向必须一次即阻断，严禁盲目重试 3 次（CQR-19）
        int before = requests.Count;
        await Assert.ThrowsAsync<System.Net.Http.HttpRequestException>(() => transport.ReadFileAsync("meta/evil-redirect"));
        Assert.Equal(1, requests.Count - before);
    }

    [Fact]
    public void VaultKeyManager_RecoversFromBak_And_RefusesNewKeyWhenVaultDbExists()
    {
        var dir = Path.Combine(_tempVault, "powerloss_test");
        var km1 = VaultKeyManager.LoadOrCreate(dir, isPortableMode: true);
        var keyPath = Path.Combine(dir, "vault.key");
        var bakPath = keyPath + ".bak";
        var dbPath = Path.Combine(dir, "vault.db");
        File.WriteAllBytes(dbPath, [0x01, 0x02, 0x03, 0x04]);

        // 模拟 FAT32 掉电场景：原子替换中途已写好 vault.key.bak，但主 vault.key 丢失
        File.Copy(keyPath, bakPath, overwrite: true);
        Assert.True(File.Exists(bakPath));
        File.Delete(keyPath);

        // 应自动从 .bak 无损恢复原 VMK（CQR-30）
        var kmRecovered = VaultKeyManager.LoadOrCreate(dir, isPortableMode: true);
        Assert.Equal(km1.SqlCipherPasswordHex, kmRecovered.SqlCipherPasswordHex);
        Assert.True(File.Exists(keyPath));

        // 若 vault.key 与 vault.key.bak 同时缺失但 vault.db 已存在，必须拒绝生成新随机密钥以保护旧库
        File.Delete(keyPath);
        File.Delete(bakPath);
        Assert.Throws<InvalidOperationException>(() => VaultKeyManager.LoadOrCreate(dir, isPortableMode: true));
    }

    [Fact]
    public async Task SqliteVaultRepository_RejectsPlaintextDb_And_SameMsRecoveryDoesNotRollback()
    {
        // 1. 存在未加密明文 SQLite 头时 InitializeAsync 必须报错拒绝而非静默删库（CQR-24）
        var plainDir = Path.Combine(_tempVault, "plaintext_guard");
        Directory.CreateDirectory(plainDir);
        File.WriteAllBytes(Path.Combine(plainDir, "vault.db"), Encoding.ASCII.GetBytes("SQLite format 3\0" + new string('A', 64)));
        var plainRepo = new SqliteVaultRepository(plainDir);
        await Assert.ThrowsAsync<InvalidOperationException>(() => plainRepo.InitializeAsync());

        // 2. 崩溃恢复毫秒精度对齐：与库内 UpdatedAt 同毫秒的旧 .mkr 绝不可回滚新正文（CQR-09）
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();
        var note = await repo.CreateNoteAsync("精度测试", DocumentFormat.Markdown, null, "最新已提交正文");

        var recoveryDir = Path.Combine(_tempVault, "recovery");
        Directory.CreateDirectory(recoveryDir);
        // 构造同毫秒但多了 5000 ticks（0.5ms）的旧草稿，旧代码直接比较 DateTimeOffset 会误回滚
        var sameMsHigherTicks = DateTimeOffset.FromUnixTimeMilliseconds(note.UpdatedAt.ToUnixTimeMilliseconds()).AddTicks(5000);
        var staleRec = new CrashRecoveryRecord(note.Id, note.Title, note.DocFormat, "过期同毫秒旧草稿", sameMsHigherTicks);
        var km = VaultKeyManager.LoadOrCreate(_tempVault, isPortableMode: false);
        var enc = km.EncryptBlob(System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(staleRec));
        await File.WriteAllBytesAsync(Path.Combine(recoveryDir, $"{note.Id}.mkr"), enc);

        var recovered = await repo.RecoverPendingDirtyNotesAsync();
        Assert.Empty(recovered);
        var afterContent = await repo.ReadNoteContentAsync(note);
        Assert.Equal("最新已提交正文", afterContent);
    }

    [Fact]
    public async Task BidirectionalSync_SlowClockRemote_DoesNotBypassThreeWay_And_RemoteMasterUpdatesBaselines()
    {
        var vaultA = Path.Combine(_tempVault, "sync_a");
        var vaultB = Path.Combine(_tempVault, "sync_b");
        var remoteDir = Path.Combine(_tempVault, "sync_remote");
        Directory.CreateDirectory(remoteDir);

        var repoA = new SqliteVaultRepository(vaultA);
        var repoB = new SqliteVaultRepository(vaultB);
        await repoA.InitializeAsync();
        await repoB.InitializeAsync();

        var svc = new EncryptedSyncService();
        var cfgA = new SyncSettings { Provider = "LocalFolder", EndpointUrl = remoteDir, EnableE2EE = true, SyncMode = EncryptedSyncService.ModeBidirectional };
        var cfgB = new SyncSettings { Provider = "LocalFolder", EndpointUrl = remoteDir, EnableE2EE = true, SyncMode = EncryptedSyncService.ModeRemoteMaster };

        // A 创建并上传初始版本
        var noteA = await repoA.CreateNoteAsync("跨端基线测试", DocumentFormat.Markdown, null, "v1-initial");
        await svc.SynchronizeAsync(repoA, cfgA, "", "StrongSyncPass#2026");

        // B 以 RemoteMaster 拉取，验证 ModeRemoteMaster 正确更新 sync_baselines（CQR-04）
        await svc.SynchronizeAsync(repoB, cfgB, "", "StrongSyncPass#2026");
        var baselinesB = await repoB.GetSyncBaselinesAsync();
        Assert.True(baselinesB.ContainsKey(noteA.Id));

        // 模拟 A、B 各自独立修改（即使 B 时钟偏慢，由于远端摘要与 A 基线不一致，A 绝不走 toPushDirect 静默覆写远端）
        var noteB = (await repoB.GetNoteByIdAsync(noteA.Id))!;
        await repoB.SaveNoteContentAsync(noteB, "v2-from-B-slow-clock");
        cfgB.SyncMode = EncryptedSyncService.ModeBidirectional;
        await svc.SynchronizeAsync(repoB, cfgB, "", "StrongSyncPass#2026");

        await repoA.SaveNoteContentAsync(noteA, "v2-from-A-fast-clock");
        cfgA.LastSyncTimeUtc = DateTimeOffset.UtcNow.AddHours(2); // 模拟 A 的 lastSync 墙钟快于 B
        var reportA = await svc.SynchronizeAsync(repoA, cfgA, "", "StrongSyncPass#2026");
        Assert.True(reportA.ConflictCopiesCreated >= 1);
    }

    [Fact]
    public void EditorLocaleDictionary_IncludesExtendedMarkdownToolbarKeys()
    {
        foreach (var lang in new[] { "zh-CN", "en-US", "ja-JP" })
        {
            var dict = Strings.GetEditorLocaleDictionary(lang);
            foreach (var key in new[] { "ed_footnote", "ed_deflist", "ed_headingid", "ed_emoji", "ed_linebreak" })
            {
                Assert.True(dict.ContainsKey(key), $"Missing key {key} for {lang}");
                Assert.NotEqual(key, dict[key]);
            }
        }
    }

    [Fact]
    public void Strings_AllThreeLanguages_HaveIdenticalKeySets()
    {
        var zh = new HashSet<string>(Strings.GetKeys("zh-CN"), StringComparer.Ordinal);
        var en = new HashSet<string>(Strings.GetKeys("en-US"), StringComparer.Ordinal);
        var ja = new HashSet<string>(Strings.GetKeys("ja-JP"), StringComparer.Ordinal);

        Assert.NotEmpty(zh);
        Assert.True(zh.SetEquals(en), "en-US keys mismatch: missing=" + string.Join(",", zh.Except(en)) + " extra=" + string.Join(",", en.Except(zh)));
        Assert.True(zh.SetEquals(ja), "ja-JP keys mismatch: missing=" + string.Join(",", zh.Except(ja)) + " extra=" + string.Join(",", ja.Except(zh)));
    }

    [Fact]
    public async Task ImportMarkdownFiles_SingleAndMultiSelect_WithLocalImagesAndStrictDedup()
    {
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();
        var mig = new MKNote.Migration.VaultMigrationService(repo);
        var cats = await repo.GetCategoriesAsync();

        var srcDir = Path.Combine(_tempVault, "md_files_src");
        var imgDir = Path.Combine(srcDir, "assets");
        Directory.CreateDirectory(imgDir);

        var pngBytes = new byte[] { 137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82 };
        await File.WriteAllBytesAsync(Path.Combine(imgDir, "pic.png"), pngBytes);

        var md1 = Path.Combine(srcDir, "first.md");
        var md2 = Path.Combine(srcDir, "second.markdown");
        var txtIgnored = Path.Combine(srcDir, "ignored.txt");
        await File.WriteAllTextAsync(md1, "# First Note\n\n![cover](assets/pic.png)\n\nHello multi-file import.", Encoding.UTF8);
        await File.WriteAllTextAsync(md2, "# Second Note\n\nSecond markdown content.", Encoding.UTF8);
        await File.WriteAllTextAsync(txtIgnored, "Not a markdown file", Encoding.UTF8);

        // 1. 一次多选导入两个 .md/.markdown 文件（忽略非 md 文件），校验内嵌本地图片被加密入库并重写 URL
        var summary1 = await mig.ImportMarkdownFilesAsync([md1, md2, txtIgnored], cats[0].Id);
        Assert.Equal(2, summary1.NotesImported);
        Assert.Equal(0, summary1.DuplicateCount);
        Assert.Equal(1, summary1.AttachmentsImported);

        var notes = await repo.QueryNotesAsync(new NoteQueryFilter());
        var importedFirst = notes.First(n => n.Title == "first");
        var contentFirst = await repo.ReadNoteContentAsync(importedFirst);
        Assert.Contains("https://vault.mknote.local/attachments/", contentFirst);
        Assert.DoesNotContain("assets/pic.png", contentFirst);

        // 2. 再次单选导入 first.md 应严格判定重复并跳过
        var summary2 = await mig.ImportMarkdownFilesAsync([md1], cats[0].Id);
        Assert.Equal(0, summary2.NotesImported);
        Assert.Equal(1, summary2.DuplicateCount);
        Assert.Contains("first", summary2.DuplicateTitles ?? []);
    }

    [Fact]
    public async Task ImportLegacyDbAsync_ImportsNotesAndSkipsDuplicates()
    {
        var repo = new SqliteVaultRepository(_tempVault);
        await repo.InitializeAsync();
        var mig = new MKNote.Migration.VaultMigrationService(repo);

        var legacyDbPath = Path.Combine(_tempVault, "legacy_plain.db");
        await using (var conn = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={legacyDbPath}"))
        {
            await conn.OpenAsync();
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = """
                CREATE TABLE Categories (id INTEGER PRIMARY KEY, ParentID INTEGER, Name TEXT, IsDeleted INTEGER DEFAULT 0);
                CREATE TABLE Notes (id INTEGER PRIMARY KEY, CategoryID INTEGER, Name TEXT, Tags TEXT, ContentSummary TEXT, IsEncrypted INTEGER DEFAULT 0, IsDeleted INTEGER DEFAULT 0);
                INSERT INTO Categories (id, ParentID, Name, IsDeleted) VALUES (1, 0, '历史分类', 0);
                INSERT INTO Notes (id, CategoryID, Name, Tags, ContentSummary, IsEncrypted, IsDeleted) VALUES (1, 1, '旧库笔记A', '标签1,标签2', '旧版笔记摘要内容 A', 0, 0);
                INSERT INTO Notes (id, CategoryID, Name, Tags, ContentSummary, IsEncrypted, IsDeleted) VALUES (2, 1, '旧库笔记B', '', '旧版笔记摘要内容 B', 0, 0);
                """;
            await cmd.ExecuteNonQueryAsync();
        }
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();

        var sum1 = await mig.ImportLegacyDbAsync(legacyDbPath);
        Assert.Equal(2, sum1.NotesImported);
        Assert.Equal(0, sum1.DuplicateCount);

        // 再次导入同一旧库：严格 SHA-256 判重应全部跳过
        var sum2 = await mig.ImportLegacyDbAsync(legacyDbPath);
        Assert.Equal(0, sum2.NotesImported);
        Assert.Equal(2, sum2.DuplicateCount);
    }

    [Fact]
    public void ShortcutGuard_GlobalHotKey_RejectsBareShiftAndHighRiskSystemCombos()
    {
        // 合法组合键通过
        Assert.True(ShortcutGuard.TryParseGlobalHotKey("Ctrl+Alt+M", out var mods, out var vk, out _));
        Assert.Equal(0x0003u, mods); // MOD_ALT (1) | MOD_CONTROL (2)
        Assert.Equal((uint)'M', vk);

        // 纯 Shift+字母 / Shift+数字 / Shift+Space 会吞掉正常打字，必须拒绝
        Assert.False(ShortcutGuard.TryParseGlobalHotKey("Shift+A", out _, out _, out _));
        Assert.False(ShortcutGuard.TryParseGlobalHotKey("Shift+1", out _, out _, out _));
        Assert.False(ShortcutGuard.TryParseGlobalHotKey("Shift+Space", out _, out _, out _));
        // Shift+F10 属于功能键，允许注册
        Assert.True(ShortcutGuard.TryParseGlobalHotKey("Shift+F10", out _, out _, out _));

        // 系统高危热键必须拒绝
        Assert.False(ShortcutGuard.TryParseGlobalHotKey("Alt+Tab", out _, out _, out _));
        Assert.False(ShortcutGuard.TryParseGlobalHotKey("Alt+Shift+Tab", out _, out _, out _));
        Assert.False(ShortcutGuard.TryParseGlobalHotKey("Ctrl+Shift+Esc", out _, out _, out _));
        Assert.False(ShortcutGuard.TryParseGlobalHotKey("Win+L", out _, out _, out _));
    }

    [Fact]
    public void BoundedSearchCache_EvictsByCharBudgetWhenEntriesBelowCap()
    {
        // 条目上限 100 但总字符预算仅 1024（单条阈值 512）
        var cache = new BoundedSearchCache(maxEntries: 100, maxTotalChars: 1024);
        cache.Set("a", "s1", new string('A', 400));
        cache.Set("b", "s2", new string('B', 400));
        cache.Set("c", "s3", new string('C', 400));

        // 写入第 3 条后总字符超 1024，最旧的 a 必须被淘汰且 TotalChars <= 1024
        Assert.False(cache.TryGet("a", "s1", out _));
        Assert.True(cache.TryGet("b", "s2", out _));
        Assert.True(cache.TryGet("c", "s3", out _));
        Assert.True(cache.TotalChars <= 1024);
    }

    [Fact]
    public void VimShortcutCatalog_MergeWithSaved_FiltersDeprecatedRnu()
    {
        var saved = new List<VimKeyMapping>
        {
            new() { Id = "vim_set_rnu", Category = "标签与行号", Description = "old", Mode = "command", DefaultKeys = ":set rnu", CustomKeys = ":rnu", Editable = true },
            new() { Id = "user_custom_1", Category = "自定义映射", Description = "跳行首", Mode = "normal", DefaultKeys = "^", CustomKeys = "H", ActionTarget = "^", Editable = true }
        };

        var merged = VimShortcutCatalog.MergeWithSaved(saved);
        Assert.DoesNotContain(merged, m => m.Id == "vim_set_rnu");
        Assert.Contains(merged, m => m.Id == "user_custom_1" && m.CustomKeys == "H");
    }

    private sealed class DelegateHttpMessageHandler(Func<System.Net.Http.HttpRequestMessage, System.Net.Http.HttpResponseMessage> responder)
        : System.Net.Http.HttpMessageHandler
    {
        protected override Task<System.Net.Http.HttpResponseMessage> SendAsync(
            System.Net.Http.HttpRequestMessage request,
            CancellationToken cancellationToken) =>
            Task.FromResult(responder(request));
    }

    /// <summary>生成用于单元测试的标准 .mknote 容器二进制文件（.SFDS + MKEN + ZLIB）。</summary>
    private static void BuildSyntheticMknoteFile(string outputPath, string title, string category, string tag, byte[] imageBytes)
    {
        const string resGuid = "11111111-2222-3333-4444-555555555555";
        var ini = $"""
            [note]
            name={title}
            category={category}
            tags={tag}

            [attach1]
            id={resGuid}
            name=sample.png
            rid={resGuid}
            file=att1.db
            """;
        var html = $"<p>本地归档正文内容</p><p><img src=\"https://example.invalid/{resGuid}\" /></p>";

        static byte[] WrapMken(byte[] raw)
        {
            using var ms = new MemoryStream();
            ms.Write("MKEN"u8);
            ms.Write(new byte[0x7d - 4]);
            using (var zs = new ZLibStream(ms, CompressionLevel.Optimal, leaveOpen: true))
                zs.Write(raw, 0, raw.Length);
            return ms.ToArray();
        }

        var entries = new (string Name, byte[] Payload)[]
        {
            ("note.ini", Encoding.UTF8.GetBytes(ini)),
            ("note", WrapMken(Encoding.Unicode.GetBytes(html))),
            ("att1.db", WrapMken(imageBytes))
        };

        using var fs = File.Create(outputPath);
        using var bw = new BinaryWriter(fs, Encoding.UTF8, leaveOpen: true);

        // .SFDS 头部占位（总长 0x40 字节，偏移 0x22 处回填目录表偏移）
        bw.Write(".SFDS"u8);
        bw.Write(new byte[0x40 - 5]);

        var ranges = new List<(string Name, int Start, int End)>();
        foreach (var entry in entries)
        {
            var start = (int)fs.Position;
            bw.Write(entry.Payload);
            var end = (int)fs.Position;
            ranges.Add((entry.Name, start, end));
        }

        // 目录区（Directory）
        var dirOffset = (int)fs.Position;
        static void WriteTaggedInt32(BinaryWriter w, int v) { w.Write((byte)0x04); w.Write(v); }
        foreach (var (name, start, end) in ranges)
        {
            bw.Write("SFDS"u8);
            var nameBytes = Encoding.UTF8.GetBytes(name);
            bw.Write((byte)0x06);
            bw.Write((byte)nameBytes.Length);
            bw.Write(nameBytes);
            WriteTaggedInt32(bw, end - start); // size
            WriteTaggedInt32(bw, 0);           // unk1
            WriteTaggedInt32(bw, start);       // startOff
            WriteTaggedInt32(bw, end);         // endOff
            WriteTaggedInt32(bw, 0);           // unk2
            WriteTaggedInt32(bw, 0);           // unk3
            bw.Write(new byte[16]);            // 16B MD5
            WriteTaggedInt32(bw, 0);           // tail1
            WriteTaggedInt32(bw, 0);           // tail2
        }

        // 回填偏移 0x22 处的目录表偏移
        fs.Seek(0x22, SeekOrigin.Begin);
        bw.Write(dirOffset);
    }
}
