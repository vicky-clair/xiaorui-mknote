# ADR-005：冻结 `notes.title_pinyin` 兼容列并全链路清理相对行号残留

* **状态**：`Accepted`（已于 `M0` 完成 `title_pinyin` 永久兼容红线确认与前后端 `:set rnu` 全链路清理签收）
* **日期**：2026-12-14
* **关联需求 / 决策 / 风险**：`REQ-STOR-07`、`REQ-VIM-04`、`REQ-NFR-02`、`GAP-04`、`GAP-05`、`OQ-004`、`OQ-005`、`RISK-012`
* **计划归属里程碑**：`M0`（相对行号全链路清理） / 长期架构红线（`title_pinyin` 冻结）

## 背景
1. `notes.title_pinyin`（`Entities.cs:22`、`SchemaSql.cs:30`）仅存储 `Title.ToLowerInvariant()`，需永久冻结防止误删破库。
2. 用户已明确要求行号保持静态递增 `1, 2, 3...` 不随光标跳变，但源码仍存在 5 处相对行号残留：
   * `src/MKNote.Core/Models/VimShortcutCatalog.cs:118`（总计 75 项）仍含 `vim_set_rnu` 条目（另 `MergeWithSaved` L145 会回灌旧列表 ID）；
   * `src/MKNote.App/Views/MainWindow.xaml.cs:536-539` 仍读取 `relativeLineNumbers` 并写入设置/状态栏；
   * `src/MKNote.EditorWeb/src/markdown/markdownEditor.ts:750-759` 仍注册 `Vim.defineOption('relativenumber', ['rnu'])` 并输出「已开启相对行号」；
   * `src/MKNote.EditorWeb/src/rich/richVimEngine.ts:524-535` 仍解析 `:set rnu/nornu/rnu!` 并提示「已开启相对行号」；
   * `src/MKNote.EditorWeb/src/main.ts:121-133` 仍在 `applyLineNumberSettings` 向上报载荷写入 `relativeLineNumbers`。

## 决策（Accepted）
1. **Schema 永久兼容红线**：
   * 正式将 `notes.title_pinyin` 冻结为向后兼容小写归一化列，严禁在任何迁移中执行 `DROP COLUMN` 或重命名；保持 `MKNote.Core` 零外部依赖，真拼音检索留作独立 RFC。
2. **全链路清理相对行号残留（`M0`）**：
   * **Core 侧**：移除 `VimShortcutCatalog.cs:118` 的 `vim_set_rnu` 默认条目，并在 `MergeWithSaved` 中显式忽略已退役内置 ID `"vim_set_rnu"` 防止历史配置回弹；
   * **App 侧**：清理 `MainWindow.xaml.cs:531-541` 对 `relativeLineNumbers` 载荷的写入与状态栏冗余提示，同时**保留** `AppSettings.VimRelativeLineNumbers` 属性本身（默认恒为 `false`）保证历史 `settings` JSON 反序列化零报错；
   * **EditorWeb 侧**：将 `markdownEditor.ts:750-759` 与 `richVimEngine.ts:524-535` 对 `:set rnu/nornu` 的处理统一改为非破坏性提示「当前版本使用固定视觉行号 1, 2, 3...，不支持相对行号」且不触发设置落盘，更新提示文案为 `支持 :set nu / nonu`；`main.ts:121-133` 固定保持 `relativeLineNumbers: false` 且不再上报可变相对行号。

## 备选方案
* **删除 `title_pinyin` 列与 `VimRelativeLineNumbers` 属性**：破坏历史库或配置反序列化，违背 `REQ-NFR-02`，否决。
* **仅清理 C# 侧而保留前端 `:set rnu`**：前端继续弹出“已开启相对行号”假反馈，体验割裂，否决。

## 影响与约束
* 零数据迁移、零配置重置，彻底消除指南、前端提示与渲染行为之间的三方漂移。
