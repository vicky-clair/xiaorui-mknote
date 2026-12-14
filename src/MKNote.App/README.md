# MKNote.App — WinUI 3 桌面宿主应用

* **目标框架**：`net10.0-windows10.0.19041.0`（`Windows App SDK 1.8`、`WinUI 3`、`CommunityToolkit.Mvvm`）
* **依赖**：`MKNote.Core`、`MKNote.Security`、`MKNote.Storage`、`MKNote.Migration`、`MKNote.Sync`；运行时加载 `Assets/EditorWeb`（由 `src/MKNote.EditorWeb` 打包产出）
* **上级地图**：[docs/SITEMAP.md](../../docs/SITEMAP.md)

## 职责边界
承载 Windows 桌面窗口、三栏可拖拽布局、多标签栏、WebView2 离线宿主通信桥接、系统托盘、区域截屏、应用锁与 Windows Hello、PDF 导出、同步配置窗、便签窗及快捷键指南窗。

## 目录与核心文件清单
| 路径 | 核心职责 |
| :--- | :--- |
| `App.xaml` / `App.xaml.cs` | 应用入口、单实例互斥唤醒、便携模式 `MKP2` 启动口令解锁、进程级共享 `App.SyncLock`、便携日志目录收口 `ResolveLogDirectory()`、启动故障指引窗与全局 `IVaultRepository` 初始化 |
| `Views/MainWindow.xaml(.cs)` | 主窗体：三栏拖拽、多标签栏（`Ctrl+W`/`Ctrl+Tab`/右键）、WebView2 精确双域异步沙箱与权限托管、消息桥接（保存/离焦刷盘/统计/双链/图谱/行号/`editor.focus`/Vim 宿主 Ex 命令）、PDF 打印导出、偏好设置（便携隐藏自启）、导入导出、定时自动同步与 `PeriodicTimer` 自动备份、全局热键与锁屏门控 |
| `Views/SyncWindow.xaml(.cs)` | E2EE 同步配置（4 种同步策略、测试连接、加密同步进度与取消） |
| `Views/VimShortcutsWindow.xaml(.cs)` | Vim 快捷键指南与自定义映射弹窗（支持 `:h 关键词` 预筛选与固定热键保护） |
| `Views/MarkdownGuideWindow.xaml(.cs)` | Markdown 语法速查与快捷键自定义弹窗（含「扩展语法」分类与冲突校验） |
| `Views/ScreenCaptureWindow.xaml(.cs)` | 全屏蒙层拖拽区域截屏窗口 |
| `Views/StickyNoteWindow.xaml(.cs)` | 独立置顶桌面便签窗口 |
| `Controls/PaneSplitter.cs` | 可拖拽分栏调整器控件 |
| `Services/` | `AutoStartService`（标准版开机自启，便携模式全程屏蔽）、`GlobalHotKeyService`（`Comctl32` 子类化 `uIdSubclass=4202` + `MOD_NOREPEAT` + 锁屏门控）、`ScreenCaptureService`（GDI 屏幕抓取）、`SingleInstanceGuard`（单实例互斥与窗口激活）、`SystemFontService`（系统字体枚举与安全 CSS 字体链）、`SystemTrayService`（托盘子类化 `uIdSubclass=4201` + `WM_NCDESTROY`）、`Win32Helper`（Win32 P/Invoke 封装）、`WindowsHelloHelper`（Windows Hello 解锁） |

## 安全与离线契约
* `OnWebResourceRequested` 仅允许精确双域 `https://appassets.mknote.local` 与 `https://vault.mknote.local`（采用 `args.GetDeferral()` 纯异步返回并附带 `nosniff` + `CSP: sandbox`），拦截全部外部 `http`/`https` 请求返回 `403`；锁屏态下连同 `vault.mknote.local` 返回 `403 Locked`。
* `PermissionRequested` 同时校验 `https` 与 `appassets.mknote.local` 才放行 `ClipboardRead`；`NewWindowRequested` 强制校验 `args.IsUserInitiated`；`ShellRoot_KeyDown` 首行拦截锁屏态快捷键；`ShowAppLockOverlay` 同步 Fail-Closed。

## 当前实现与测试状态
* 全局热键（`GlobalHotKeyService`）、自动备份（`PeriodicTimer`）与 `MinimizeToTray` 均已于 `M1` 接入宿主；仅 `ShowFloatingToolbar` 按 `ADR-006` 兼容冻结。
* 整个 `MKNote.App` 工程已通过 Release x64 零警告编译，运行时交互验证归入 `MAN-01`~`MAN-08`（后续测试增量见 `v1.1.0`）。
