# ADR-006：`MinimizeToTray` 托盘最小化状态机与 `ShowFloatingToolbar` 兼容冻结

* **状态**：`Accepted`（已于 `M1` 实施 `AppWindow.Changed` 最小化状态机、`BringToFront` `Restore()`、设置页开关与 `ShowFloatingToolbar` 兼容冻结签收）
* **日期**：2026-12-14
* **关联需求 / 决策 / 风险**：`REQ-APP-08`、`REQ-SEC-04`、`GAP-03`、`OQ-003`
* **计划归属里程碑**：`M1`

## 背景
`src/MKNote.Core/Models/Entities.cs:205-206` 声明了 `MinimizeToTray`（默认 `true`）与 `ShowFloatingToolbar`，但全库 0 处消费（当前仅 `CloseToTray` 与 `LockOnMinimize` 在 `MainWindow.xaml.cs` 生效）。经 Phase 1 `OQ-003` 决议采用方案 B：在 `M1` 补齐 `MinimizeToTray`，对 `ShowFloatingToolbar` 冻结保留反序列化兼容。

## 决策（Accepted）
1. **`MinimizeToTray` 最小化拦截与恢复协同**：
   * 在 `MainWindow.xaml.cs` 监听 `AppWindow.Changed` 中的 `OverlappedPresenterState.Minimized` 状态切换（避免额外消息钩子复杂度）；
   * 当 `MinimizeToTray == true` 时：先检查 `LockOnMinimize`（若开启则触发 `ShowAppLockOverlay()`），随后调用 `HideToTray()` 隐藏主窗体至系统托盘；
   * 当 `MinimizeToTray == false` 且 `LockOnMinimize == true` 时：保留窗口在任务栏最小化态，但照常触发 `ShowAppLockOverlay()`，确保锁屏安全语义不因关闭托盘最小化而退化；
   * 在 `BringToFront()` 中显式检查 `OverlappedPresenter.State == OverlappedPresenterState.Minimized` 并先调用 `presenter.Restore()`，再 `AppWindow.Show()` 与激活置顶，防止从托盘恢复后窗口仍停留在最小化态。
2. **设置页 UI 显性暴露**：
   * 在 `OpenPreferences_Click` 同步增加「最小化时隐藏到系统托盘」开关并绑定 `_settings.MinimizeToTray`，使存量用户可自由开关，避免默认开启后找不到恢复路径。
3. **`ShowFloatingToolbar` 兼容冻结**：
   * 保留 `AppSettings.ShowFloatingToolbar` 属性确保既有 `settings` JSON 反序列化零报错，在代码注释中明确标明「历史预留兼容字段（编辑器选区工具条已内置）」，不新增冗余 UI 开关。

## 备选方案
* **在 `WndProc` 拦截 `WM_SYSCOMMAND / SC_MINIMIZE`**：虽可避免短暂最小化动画，但引入额外跨层窗口消息拦截逻辑，与 `AppWindow.Changed` 相比维护面更大；如实测存在明显闪烁再行评估替换。
* **同时为 `ShowFloatingToolbar` 新增前后端开关**：增加协议与 UI 复杂度而用户收益极低，不采纳。

## 影响与约束
* 与 `LockOnMinimize`、`CloseToTray` 及 `ADR-003` `HotKeyShowHide` 形成统一清晰的窗口隐藏/恢复/锁屏状态机；零配置破坏。
