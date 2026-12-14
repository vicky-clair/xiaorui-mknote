# installer — Windows 安装包构建配置

* **工具**：`Inno Setup 6`（`iscc.exe`）
* **上级地图**：[docs/SITEMAP.md](../../docs/SITEMAP.md)

## 文件清单
| 文件 | 核心职责 |
| :--- | :--- |
| `MKNoteNext.iss` | 打包 `..\dist\publish-x64\*`（自包含 `.NET 10` + `Windows App SDK 1.8` + 离线 `Assets/EditorWeb`）与 `..\THIRD-PARTY-NOTICES.txt` 为 `..\dist\MKNoteNext_Setup_v1.0.0_x64.exe`；配置 `AppMutex` 单实例检测、中/英/日安装界面、桌面图标、开机自启（`--autostart`）与 `runasoriginaluser` 降权启动 |

## 标准发布与打包命令（仓库根目录执行）
```powershell
npm --prefix src/MKNote.EditorWeb run build
dotnet publish src/MKNote.App/MKNote.App.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=false -o dist/publish-x64
Copy-Item THIRD-PARTY-NOTICES.txt -Destination dist/publish-x64/THIRD-PARTY-NOTICES.txt -Force
iscc installer/MKNoteNext.iss
```

## 工程安全约束
* `[Setup]` 启用 `PrivilegesRequired=lowest` 与 `PrivilegesRequiredOverridesAllowed=dialog`，`[Run]` 段已附带 `runasoriginaluser`（`ADR-002`），防止管理员提权安装结束后触发 UIPI 隔离第三方中文输入法。
* `dist/` 下所有发布文件与 `.exe` 安装包均由 `.gitignore` 忽略，严禁提交至 Git 仓库。
