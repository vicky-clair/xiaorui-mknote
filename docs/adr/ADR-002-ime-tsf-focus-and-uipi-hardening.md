# ADR-002：WinUI 3 ↔ WebView2 中文输入法（IME/TSF）焦点协调（新增 `editor.focus`）与安装包 `runasoriginaluser`

* **状态**：`Accepted`（已于 `M0` 完成 `editor.focus` 协议、宿主协调器与 `runasoriginaluser` 实施签收；真机 IME 手工复测归入 Phase 9 `UNV-03`）
* **日期**：2026-12-14
* **关联需求 / 决策 / 风险**：`REQ-APP-09`、`REQ-APP-10`、`OQ-006`、`DEC-02`、`RISK-002`、`UNV-03`
* **计划归属里程碑**：`M0`

## 背景
用户反馈偶发中文输入法失活。经源码排查存在两大诱因：
1. WinUI 3 与 WebView2 分属跨进程 `HWND`，在托盘唤起（`MainWindow.xaml.cs:108`）、截屏返回（`2452`）、弹窗关闭、`Window.Activated` 及切文档加载后焦点易脱节；同时前端 `main.ts:281-418` 目前缺失 `editor.focus` 下行指令，双内核控制器未暴露 `focus()` 方法。
2. `installer/MKNoteNext.iss:63` `[Run]` 缺少 `runasoriginaluser`，提权安装后立即启动会因 UIPI 阻断标准权限第三方输入法。

## 决策（Accepted）
1. **安装包侧**：在 `installer/MKNoteNext.iss:63` `[Run]` 段追加 `runasoriginaluser` 标志；同时在运行时检测进程是否处于管理员高权限（High IL）并若处于提权态则在状态栏/设置页给出清晰的 UIPI 输入法风险提示（防已有高权限托盘旧实例被单实例唤醒后用户无感知）。
2. **正式新增 WebView2 桥接指令 `editor.focus`**：
   * 协议格式：`{ type: "request", method: "editor.focus", payload: { reason?: string } }`（同步写入 [editor-and-bridge-architecture.md](../architecture/editor-and-bridge-architecture.md) §2.1）；
   * `MarkdownEditorController.focus()`：仅当 `this.mode !== 'reading'`、`this.view != null`、非 IME 组字中（`!this.view.composing`）且 `document.activeElement` 非查找栏/弹窗输入框时调用 `this.view.focus()`；
   * `RichTextEditorController.focus()`：仅当 `this.editor != null`、`findBarEl` 与 `vim-cmdline-input` 未激活且非 IME 组字态时调用 `this.editor.commands.focus()`。
3. **宿主统一焦点协调器 `RestoreEditorFocusIfSafeAsync(string reason)`**：
   * 在 `BringToFront`、截屏返回、模态弹窗关闭、`LoadNoteIntoEditorAsync` 完成及 `Window.Activated` 路径触发，使用 `CancellationTokenSource` 实施 **80–120ms 防抖**；
   * **完整前置守卫**（全部满足方可执行）：
     * `_editorReady && AppLockOverlay.Visibility != Visibility.Visible && EmptyStateGate.Visibility != Visibility.Visible && TrashBlockedGate.Visibility != Visibility.Visible && NoteLockGate.Visibility != Visibility.Visible && !_isGraphOpen && EditorWebView.Visibility == Visibility.Visible`；
     * `VisualTreeHelper.GetOpenPopupsForXamlRoot(ShellRoot.XamlRoot).Count == 0`（排除已打开的 `ContentDialog`/`Flyout`/`MenuFlyout`）；
     * `FocusManager.GetFocusedElement(ShellRoot.XamlRoot)` 非 `TextBox`/`PasswordBox`/`AutoSuggestBox`/`NumberBox`（防止 `Window.Activated` 时抢占用户刚点击的搜索框或标题框）；
   * 按序执行 `EditorWebView.Focus(FocusState.Programmatic)`，并派发 `SendToEditor("editor.focus", new { reason })`。

## 备选方案
* **前端定时器轮询 `focus()`**：无法修复跨进程 TSF 脱焦且持续抢占原生搜索框，否决。
* **重建 `CoreWebView2`**：破坏撤销栈与光标并导致卡顿，否决。

## 影响与约束
* **双安装模式真机验收清单（Phase 9，`UNV-03`）**：
  1. `iscc` 编译 `MKNoteNext.iss` 零警告；
  2. 「为所有用户安装（提权）+ 立即运行」与「仅当前用户安装 + 立即运行」两种模式下，确认启动后的 `MKNote.App.exe` 均运行于标准权限（Medium IL）且中文输入法正常；
  3. 实测托盘唤起、区域截屏返回、`ContentDialog` 关闭、切换标签与点击搜索框 5 项场景，既不失活也不误抢焦点。
