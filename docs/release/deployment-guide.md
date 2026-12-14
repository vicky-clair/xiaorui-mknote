# MKNote Next v1.0.0 — 构建、打包、部署与回滚指南（EGM Phase 11）

* **适用版本**：`MKNote Next v1.0.0`（Windows 10 / 11 x64）
* **更新日期**：2026-12-14

---

## 1. 构建与运行前提（Prerequisites）

### 开发与构建环境
* **操作系统**：Windows 10 19041+ / Windows 11 x64
* **.NET SDK**：`.NET 10 SDK`（含 Windows App SDK 1.8 NuGet 缓存）
* **Node.js**：`Node 24+` 与 `npm`
* **安装包编译器**：`Inno Setup 6`（`iscc.exe` 已配置于 `PATH`）

### 终端用户运行环境
* Windows 10（19041+）或 Windows 11 x64（程序自包含 .NET 10 与 Windows App SDK 1.8，无需用户额外安装 .NET Runtime）
* Microsoft Edge WebView2 Evergreen Runtime（Windows 11 默认内置；精简版 Windows 10 若缺失需从微软官方安装 Evergreen Runtime）

---

## 2. 一键构建与出包标准流程（Build & Packaging Runbook）

所有命令均在仓库根目录（`c:\XMWJJ\mknote6.14.4.17`）下的 PowerShell 中执行：

### 步骤 1：前端型检、测试与离线构建
```powershell
$env:CI = 'true'
npm --prefix src/MKNote.EditorWeb run typecheck
npm --prefix src/MKNote.EditorWeb test
npm --prefix src/MKNote.EditorWeb run build
```
> 预期结果：型检 `0` 错误、测试 `14/14` 通过、离线产物输出至 `src/MKNote.App/Assets/EditorWeb`（含 PRI249 安全文件名转换）。

### 步骤 2：后端全量测试
```powershell
dotnet test tests/MKNote.Tests/MKNote.Tests.csproj -c Release --no-restore
```
> 预期结果：`32/32` 通过（联网直连环境可省略 `--no-restore`）。

### 步骤 3：Windows x64 自包含发布
```powershell
dotnet publish src/MKNote.App/MKNote.App.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=false -o dist/publish-x64
Copy-Item THIRD-PARTY-NOTICES.txt -Destination dist/publish-x64/THIRD-PARTY-NOTICES.txt -Force
```
> **重要**：保持 `-p:PublishSingleFile=false`，避免 WinUI 3 / SQLCipher 原生 DLL 解包异常；同步将根目录 `THIRD-PARTY-NOTICES.txt` 复制到 `dist/publish-x64/` 以便随安装包与便携包一并分发。

### 步骤 4：生成标准版安装包（Inno Setup 6）
```powershell
iscc installer/MKNoteNext.iss
```
> 预期输出：`dist/MKNoteNext_Setup_v1.0.0_x64.exe`（默认按当前用户低权限 `PrivilegesRequired=lowest` 安装，`[Run]` 含 `runasoriginaluser` 防止提权触发 UIPI 隔离中文输入法）。

### 步骤 5：制作便携版压缩包（可选）
1. 复制整个 `dist/publish-x64/` 目录为 `MKNoteNext_Portable_v1.0.0_x64/`；
2. 在该目录根下创建空文件 `portable.flag`（或空目录 `Data`）；
3. 打包为 `.zip` 分发。便携版启动后全部数据（`vault.db`、`vault.key`、`revisions.db`、`backups/`、`Logs/`、`.webview2_cache/`）均收口至 `<AppDir>\Data`，不读写宿主机开机自启注册表。

---

## 3. 安装、升级与数据目录说明

| 部署形态 | 识别方式 | 加密知识库目录 | 宿主机注册表影响 |
| :--- | :--- | :--- | :--- |
| **标准安装版** | 默认（程序目录无 `portable.flag` 且无 `Data`） | `%LOCALAPPDATA%\MKNoteNext\Vault` | 卸载项 + 可选 `HKCU\...\Run\MKNoteNext` 自启 |
| **便携版（U 盘/移动盘）** | `<AppDir>\portable.flag` 或 `<AppDir>\Data` 存在 | `<AppDir>\Data` | **零写入**（偏好设置已隐藏并禁用自启开关） |

### 无损升级流程
1. 建议升级前在旧版内执行一次「菜单 → 创建本地加密备份（`.mkbackup`）」；
2. 直接运行 `MKNoteNext_Setup_v1.0.0_x64.exe` 覆盖安装（安装器通过 `AppMutex` 自动提示关闭正在运行的旧实例）；
3. 首次启动新版时自动增量创建 `sync_baselines` 表，原 `vault.db`、`vault.key`、`revisions.db` 与全部设置零改动无损保留。

---

## 4. 灾难恢复与回滚预案（Backup & Rollback）

### 场景 A：升级异常需回滚至旧版
1. 关闭新版 MKNote Next，不要删除数据目录；
2. 重新安装旧版安装包（`sync_baselines` 为独立增量表，旧版查询忽略该表，不会影响既有 `notes`/`categories`/`attachments` 读写）；
3. 若需完整回退到升级前精确状态，将升级前备份的 `.mkbackup`（标准 ZIP 归档，内含 `vault.db` 与 `vault.key`）解压覆盖回知识库目录即可。

### 场景 B：便携 U 盘掉电导致 `vault.key` 异常
* `VaultKeyManager` 写入 `vault.key` 时采用 `.bak` + `WriteThrough` + `Flush(true)` 回读验签机制；
* 若掉电瞬间导致 `vault.key` 丢失而 `vault.key.bak` 仍在，新版启动时会自动校验 `.bak` 并无损自愈恢复原主密钥；
* 若 `vault.key` 与 `.bak` 均意外丢失但 `vault.db` 尚存，应用会明确报错并**拒绝生成新随机密钥**以保护现有数据库不被破坏；此时仅需从 `.mkbackup` 提取对应的 `vault.key` 放回数据目录即可恢复全部笔记。

---

## 5. 发布前真机冒烟验收清单（`MAN-01` ~ `MAN-08`，与 `test-plan.md` 严格一致）

在对外分发安装包前，请在独立测试账号或隔离目录完成以下 8 项桌面交互核验：

1. **`MAN-01`（中文 IME / TSF 焦点恢复）**：依次执行托盘唤醒、区域截屏返回、关闭设置弹窗、切换多标签、点击顶部搜索框与标题框，确认返回编辑区中文输入法正常且不误抢搜索框/标题框/密码框焦点。
2. **`MAN-02`（双安装模式 UIPI 核验）**：分别以「为所有用户安装（提权）+ 立即运行」与「仅当前用户安装 + 立即运行」启动，确认 `MKNote.App.exe` 均以 Medium IL 标准权限启动且第三方中文输入法正常。
3. **`MAN-03`（全局热键与锁屏门控）**：验证 `Ctrl+Alt+M/N/F` 热键响应，并在锁屏态重复按下上述热键、主窗快捷键（`Ctrl+Shift+A`/`Ctrl+J`/`Ctrl+Tab`）与托盘新建/截屏，确认全部拦截且编辑器 DOM 立即清空无残影。
4. **`MAN-04`（最小化到托盘与自动备份）**：在偏好设置开关 `MinimizeToTray` 与自动备份参数，确认最小化隐藏至托盘、还原不卡最小化态，且自动备份生成合规 `Z.mkbackup` 零 `%TEMP%` 留痕。
5. **`MAN-05`（固定视觉行号与 PDF 导出）**：在富文本、Markdown 实时预览与阅读态点击不同行，确认三态均恒定显示 `1, 2, 3...` 不跳变，导出 PDF 自动隐藏行号且完整保留公式与图表。
6. **`MAN-06`（单篇加密快照清理与便携日志）**：对含历史版本笔记开启单篇加密并勾选清理旧快照，确认 `revisions.db` 旧明文快照已清空；确认便携日志仅落盘于 `<AppDir>\Data\Logs`。
7. **`MAN-07`（跨笔记快速切换防覆写）**：在笔记 A 末尾连续输入后 200ms 内立刻切换至笔记 B 或按 `:wq` / `ZZ`，确认笔记 A 末字完整保存且笔记 B 内容零串号污染。
8. **`MAN-08`（便携模式 `MKP2` 与注册表零污染）**：在独立目录创建 `portable.flag` 启动，确认设置页无开机自启开关、启动与保存均不读写宿主机 `HKCU\...\Run`，升级 `MKP2` 强口令后重启校验正确/错误口令行为。
