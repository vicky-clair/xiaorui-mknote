# ADR-003：采用 `Comctl32` `SetWindowSubclass`（`uIdSubclass=4202`）集成 Win32 全局热键与锁屏门控

* **状态**：`Accepted`（已于 `M1` 实施 `GlobalHotKeyService` `uIdSubclass=4202` + `ShortcutGuard.TryParseGlobalHotKey` + 托盘/热键锁屏门控并通过单测与编译签收）
* **日期**：2026-12-14
* **关联需求 / 决策 / 风险**：`REQ-APP-07`、`GAP-01`、`OQ-001`、`DEC-03`、`RISK-006`
* **计划归属里程碑**：`M1`

## 背景
`Entities.cs:222-224` 声明了 `HotKeyShowHide`（`Ctrl+Alt+M`）、`HotKeyNewNote`（`Ctrl+Alt+N`）、`HotKeySearch`（`Ctrl+Alt+F`），`Win32Helper.cs:29,33` 声明了 `RegisterHotKey`/`UnregisterHotKey`，但尚未挂载消息处理。Phase 4 核验发现三项关键约束：
1. `ShortcutGuard.ReservedCanonicalShortcuts`（`MarkdownShortcutCatalog.cs:26-28`）本身包含 `CTRL+ALT+M/N/F`，直接复用 `IsReservedAppShortcut` 会拒绝全部 3 个默认热键；
2. `SystemTrayService.cs:36,136` 已在同一 `HWND` 上占用 `SubclassId = 4201`；
3. 当前应用锁屏态（`AppLockOverlay` 可见）尚未对外部快捷入口（托盘新建/截屏及未来全局热键）设统一门控。

## 决策（Accepted）
1. **专用全局热键解析器**：在 `ShortcutGuard` 新增 `TryParseGlobalHotKey(string? raw, out uint modifiers, out uint virtualKey, out string? error)`（不复用 `IsReservedAppShortcut`），要求至少 1 个修饰键（`Ctrl/Alt/Shift/Win`，`Win32Helper` 补齐 `MOD_WIN = 0x0008` 与 `MOD_NOREPEAT = 0x4000`）+ 合法主键，仅阻断危险系统组合（如 `Alt+F4`）。
2. **独立 `GlobalHotKeyService` 子类化契约**：
   * 采用 `Comctl32.dll` `SetWindowSubclass` / `DefSubclassProc` / `RemoveWindowSubclass`，固定使用不冲突的 **`uIdSubclass = 4202`**（与 `SystemTrayService` 的 `4201` 隔离），固定热键 ID `1/2/3`，注册强制附加 `MOD_NOREPEAT` 防止长按连发；
   * 长期持有托管回调委托字段防 GC 回收；子类回调体内**强制外包 `try/catch`**（严禁托管异常穿透原生 `Comctl32` 栈帧），并通过 `DispatcherQueue.TryEnqueue` 切回 UI 线程执行业务动作；
   * 在 **`WM_NCDESTROY (0x0082)`** 与窗口 `Closed`/`Dispose` 双路径幂等执行 `UnregisterHotKey` + `RemoveWindowSubclass`；
   * 热键重绑失败时自动回滚恢复旧热键并向用户给出明确提示。
3. **统一锁屏门控与前置唤醒语义**：
   * `HotKeyNewNote`、`HotKeySearch`（并同步收口现有托盘新建笔记/截屏入口）：先 `BringToFront()`（含最小化还原），若 `AppLockOverlay.Visibility == Visibility.Visible` 则立即停止，严禁绕过锁屏创建笔记、搜索或截屏；
   * `HotKeyShowHide`：若窗口隐藏、最小化或非前台窗口（`GetForegroundWindow() != hwnd`）则 `BringToFront()`，否则 `HideToTray()`。

## 备选方案
* **`SetWindowLongPtr(GWLP_WNDPROC)`**：在 WinUI 3 子类化链中易触发卸载崩溃，不推荐。
* **低级键盘钩子 `WH_KEYBOARD_LL`**：截获全系统按键、易触发杀软误报且违背隐私定位，明确排除。

## 影响与约束
* 仅涉及 `MKNote.Core`（纯解析方法，零外部依赖）与 `MKNote.App`，不破坏现有 `AppSettings` JSON 结构。
