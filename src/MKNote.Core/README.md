# MKNote.Core — 领域模型与基础契约

* **目标框架**：`net10.0`（零外部 NuGet 依赖，为全解决方案最底层）
* **上级地图**：[docs/SITEMAP.md](../../docs/SITEMAP.md)

## 职责边界
定义跨层共享的领域模型、仓储抽象接口、三语本地化词典、Markdown 静态分析器、内置模板、主题背景预设及快捷键保护守卫。严禁引入 UI（WinUI）、数据库（SQLite）或网络传输依赖。

## 文件清单
| 文件 | 核心职责 |
| :--- | :--- |
| `Interfaces/IVaultRepository.cs` | 本地加密知识库仓储统一异步接口（分类、笔记、标签双链、媒体池、崩溃恢复、同步、版本、设置、备份）与 `NoteQueryFilter` |
| `Models/Entities.cs` | 实体模型（`CategoryItem`、`NoteItem`、`TagItem`、`AttachmentItem`、`NoteLinkItem`、`NoteRevisionItem`、`NoteTemplateItem`、`GraphData`、`WordCountStats`、`CrashRecoveryRecord`、`SyncSettings`、`AppSettings`） |
| `Models/DocumentFormat.cs` | `DocumentFormat`（`RichHtml`/`Markdown`）、`MarkdownViewMode`、`BackgroundStyle`、`BackgroundPreset`（WCAG 对比度预设） |
| `Models/MarkdownShortcutCatalog.cs` | `ShortcutGuard`（受保护全局热键校验）与 `MarkdownShortcutCatalog`（31 条 Markdown 基本/扩展/双链语法及默认快捷键） |
| `Models/VimShortcutCatalog.cs` | `VimKeyMapping` 与 `VimShortcutCatalog`（74 条 Vim 快捷键与 Ex 命令目录，已过滤历史 `vim_set_rnu` 防止旧配置回弹） |
| `Markdown/MarkdownAnalyzer.cs` | YAML Frontmatter、标题大纲（含剥离 `{#custom-id}`）、`[[双链]]`、`#标签` 解析、重命名双链重写与中日英混合字数统计 |
| `Localization/Strings.cs` | `zh-CN` / `en-US` / `ja-JP` 三语界面与编辑器文案词典 |
| `Templates/BuiltinTemplates.cs` | 内置笔记模板与日期占位符展开 |

## 已知边界与当前实现状态
* `AppSettings` 中的 `HotKeyShowHide`/`HotKeyNewNote`/`HotKeySearch`、`EnableAutoBackup`/`AutoBackupIntervalHours`/`MaxBackupCount`、`MinimizeToTray` 均已于 `M1` 在 `MKNote.App` 接入消费；仅 `ShowFloatingToolbar` 按 `ADR-006` 保持兼容冻结。
* `NoteItem.TitlePinyin` 与 `AppSettings.VimRelativeLineNumbers` 为兼容性保留字段（禁止删改列名或破坏旧配置反序列化）。
* **测试覆盖**：`tests/MKNote.Tests/CoreAndStorageTests.cs` 已覆盖 `MarkdownAnalyzer`、字数统计、`ShortcutGuard`（含 `TryParseGlobalHotKey`）、`Strings`（含扩展工具栏 5 键）、`BackgroundPreset`、`BuiltinTemplates`。
