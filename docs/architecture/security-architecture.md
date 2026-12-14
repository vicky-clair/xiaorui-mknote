# MKNote Next — 安全与加密架构文档（EGM Phase 3）

* **治理阶段**：EGM Mode B — **现行正式安全架构（已同步 `M0 + M1 + M2 + M2.5 + v1.0.1` 全量加固实装）**
* **基线提交**：`main @ db58fed` + `M0`–`M2.5` + `v1.0.1` 收口
* **核心源码锚点**：`src/MKNote.Security/VaultKeyManager.cs`、`src/MKNote.Security/NoteCryptoService.cs`、`src/MKNote.Sync/EncryptedSyncService.cs`、`src/MKNote.Sync/SyncTransports.cs`、`src/MKNote.App/Views/MainWindow.xaml.cs`、`src/MKNote.App/Services/WindowsHelloHelper.cs`

---

## 1. 安全目标与信任边界

| 信任边界 | 保护资产 | 核心防线 | 实证依据 |
| :--- | :--- | :--- | :--- |
| **TB-1：本地磁盘静态存储** | 笔记正文、标题、分类、标签、全文索引、附件、历史快照、防崩溃日志 | SQLCipher AES-256 整库加密 + `MKB1`（AES-256-GCM）单对象/附件加密 + 磁盘零明文测试断言 | `CoreAndStorageTests` 零明文断言 |
| **TB-2：主密钥持久化 (`vault.key`)** | 256 位知识库主密钥（VMK） | 三态密钥信封（`MKVK` / `MKVP` / `MKP2` 最小 84B），`WriteKeyFileAtomic`（`.bak` + `WriteThrough` + `Flush(true)` + 回读验签）与掉电 `.bak` 自愈，`IDisposable` 清零 `_masterKey` | `VaultKeyManager.cs` |
| **TB-3：渲染引擎与离线网络** | 编辑器防 Stored XSS、防外链追踪、防权限滥用 | 严格离线 CSP + `htmlSanitizer.ts` 排版 CSS 白名单 + 精确双域 `https://appassets.mknote.local` & `https://vault.mknote.local`（其余 `403`）+ `args.GetDeferral()` + `nosniff`/`sandbox` + `IsUserInitiated` + 25MB/MIME 粘贴校验 | `MainWindow.xaml.cs`、`index.html`、`htmlSanitizer.ts` |
| **TB-4：多端远端同步通道** | 传输中及远端云盘/WebDAV 上的全部笔记、附件与清单 | 客户端本地 `MKS2` 加密 + `expectE2ee` 硬拒 `MKSP` + `kdf >= 210,000` + `IsSafeRedirect` 防降级/跨源免重试 + 私网自签 TOFU SHA-256 指纹固定 + 强 ETag `If-Match`/`If-None-Match: *` | `EncryptedSyncService.cs`、`SyncTransports.cs` |
| **TB-5：桌面会话与单篇隐私** | 离席防窥、高敏感单篇隔离 | 应用锁 Fail-Closed 同步遮罩（PBKDF2-SHA512 310k + `FixedTimeEquals` + Windows Hello）+ 锁屏清双内核 DOM/寄存器与内存检索缓存 + 锁屏拦截托盘/热键/`ShellRoot_KeyDown`/`vault.mknote.local` + 单篇 `MKN2`（可选清旧快照） | `NoteCryptoService.cs`、`MainWindow.xaml.cs`、`main.ts` |

---

## 2. 加密原语与二进制信封协议规范

> **不可破坏红线（`REQ-NFR-02`）**：下表全部魔数（Magic Bytes）、密钥派生迭代次数与字节布局属于永久向后兼容契约，任何后续版本**严禁**修改既有格式的解析兼容性。

### 2.1 主密钥信封格式（`vault.key`，`VaultKeyManager.cs`）

| 模式枚举 | 4 字节魔数 | 二进制布局 | 密钥保护机制 | 威胁模型边界（诚实披露） |
| :--- | :---: | :--- | :--- | :--- |
| `Dpapi`（默认本机） | `MKVK` | `[4B "MKVK"][DPAPI ProtectedData Blob]` | Windows DPAPI `CurrentUser` + 应用熵值 `MKNoteNext.LocalVault.DPAPI.v1::9f4e2a7c` | 绑定当前 Windows 用户凭据；脱离该系统/用户账户无法解封 |
| `PortableEnvelope`（便携免口令） | `MKVP` | `[4B "MKVP"][MKB1(VMK)]` | 使用固定派生密钥经 `MKB1` 块封装（支持 U 盘跨机即插即用免输口令） | **仅防磁盘明文扫描与普通直读，不能抵御同时持有程序二进制与 `vault.key` 的离线逆向提取**（`RISK-005`）；高隐私用户应原地升级至 `MKP2` |
| `PortablePassphrase`（便携强口令） | `MKP2` | `[4B "MKP2"][16B Salt][MKB1(VMK)]`（有效最小长度 84B） | 用户主口令经 `PBKDF2-SHA512`（**310,000 次迭代**）派生 256 位包装密钥经 `MKB1` 封装 VMK | 抗离线暴力破解与跨机失窃；支持与 `MKVP` **原地无损重封装**（32 字节 VMK 不变，无需重加密 `vault.db`） |

### 2.2 内部数据库与对象加密格式

| 对象类别 | 魔数 / 机制 | 精确二进制布局与加密细节 |
| :--- | :---: | :--- |
| **SQLCipher 整库密钥** | `x'<64-hex-chars>'` | `VaultKeyManager.SqlCipherPasswordHex` 直接向 SQLCipher 注入 256 位原始密钥（`vault.db` 与 `revisions.db` 共用主密钥保护） |
| **主密钥对称加密块（正文/附件/崩溃日志/信封内层）** | `MKB1` | `[4B "MKB1"][12B Nonce][16B Tag][Cipher]`（AAD = `"MKB1"`），经主密钥 VMK（或派生包装密钥）执行 AES-256-GCM 认证加密 |
| **单篇笔记二次加密** | `MKN2` | `[4B "MKN2"][16B Salt][12B Nonce][16B Tag][Cipher]`（AAD = `"MKN2"`）；独立口令经 `PBKDF2-SHA512`（**310,000 次迭代**）派生密钥；注：单篇标题与内嵌图片附件仍仅由 VMK 保护，单篇加密笔记默认不参与多端同步（`EncryptedSyncService.cs:341`） |
| **应用锁口令校验** | `NoteCryptoService` | `PBKDF2-SHA512`（**310,000 次迭代**）哈希存储，使用 `CryptographicOperations.FixedTimeEquals` 常量时间比对防计时侧信道 |

### 2.3 端到端加密同步信封格式（`EncryptedSyncService.cs`）

| 版本 / 模式 | 4 字节魔数 | 密钥派生与加密机制 | 状态与安全说明 |
| :--- | :---: | :--- | :--- |
| **E2EE v2（当前写入默认）** | `MKS2` | 整个同步会话仅执行 **1 次 `PBKDF2-SHA512`（210,000 次迭代）** 派生会话主密钥，再以 `HKDF-SHA256`（Info: `"MKNoteSync-E2EE-v2"`）按对象派生独立加密密钥 + AES-256-GCM | 现行写入标准（兼顾高抗暴力强度与批量同步吞吐） |
| **E2EE v1（历史兼容只读）** | `MKSE` | 每文件独立 `PBKDF2-SHA512` + AES-256-GCM | 永久保留解密兼容路径，平滑读取老同步目录 |
| **非 E2EE 明文同步封装** | `MKSP` | 仅在用户显式关闭 `EnableE2EE` 时使用的明文载荷封装 | **已加固（`ADR-007`）**：`UnwrapPayload` 强制校验 `expectE2ee`，`expectE2ee == true` 时遇 `MKSP` 立即抛 `CryptographicException` 硬拒绝降级 |
| **远端同步元数据对象** | `meta/manifest.mke`<br/>`meta/categories.mke`<br/>`meta/tombstones.mke`<br/>`meta/kdf.json` | 前三者经当前同步模式封装并以条件写（`If-Match` / `If-None-Match: *`）回写；`meta/kdf.json` 迭代下限强制校验 `>= 210,000`（上限 `1,000,000`） | 现行标准（单篇独立加密笔记不同步） |

---

## 3. WebView2 离线沙箱与权限控制架构

```mermaid
flowchart LR
    Editor["WebView2 离线前端<br/>https://appassets.mknote.local"] -->|"1. 静态资源"| VirtualAssets["SetVirtualHostNameToFolderMapping<br/>Assets/EditorWeb (只读)"]
    Editor -->|"2. 图片/附件 URL"| VirtualVault["https://vault.mknote.local/attachments/{sha256}"]
    VirtualVault -->|"OnWebResourceRequested"| DecryptStream["主密钥内存解密 media_blobs<br/>返回 InMemoryRandomAccessStream"]
    Editor -->|"3. 非精确双域 https 外部请求"| Block403["OnWebResourceRequested<br/>强制返回 403 Offline Blocked (锁屏拒 vault 403)"]
    Editor -->|"4. 浏览器权限申请"| PermGate["PermissionRequested<br/>仅 https://appassets.mknote.local ClipboardRead -> Allow<br/>其余全部 -> Deny"]
```

* **精确双域 HTTPS 零外链硬拦截（`MainWindow.xaml.cs` `OnWebResourceRequested`）**：仅放行 `https://appassets.mknote.local` 与 `https://vault.mknote.local`，其余全部 `http://` / `https://` 请求返回 `403 Offline Blocked`；锁屏态下连同 `vault.mknote.local` 一并返回 `403 Locked`。
* **附件异步内存直出（零临时明文文件）**：采用 `args.GetDeferral()` 异步从 `media_blobs` 解密至 `InMemoryRandomAccessStream` 返回（消除 UI 同步阻塞死锁与异常流泄漏），强制附带 `X-Content-Type-Options: nosniff` 与 `Content-Security-Policy: sandbox` 响应头，绝不在 `%TEMP%` 释放明文文件。
* **权限最小化与防脚本外跳**：`PermissionRequested` 同时校验 `https` 与 `appassets.mknote.local` 才静默放行 `ClipboardRead`；`NewWindowRequested` 强制校验 `args.IsUserInitiated`；`doc.savePastedAsset` 强制校验 25 MB 体积上限与光栅图片 MIME 白名单；`index.html` 部署严格离线 CSP 并经 `htmlSanitizer.ts`（32 项 `SAFE_CSS_PROPERTIES` 白名单）纵深净化。

---

## 4. 网络传输安全（WebDAV 同步，`SyncTransports.cs`）

* 默认强制启用标准操作系统 TLS 证书链校验。
* 用户主动开启「允许自签证书」时，`WebDavSyncTransport.IsPrivateLanHost` 限定于私网/回环/链路本地主机（**公网域名绝不跳过 TLS 校验**），并实施 **TOFU SHA-256 证书指纹固定**（首次连接记录指纹、后续常量时间比对变化即阻断；`SyncWindow` 测试未保存端点时暂存指纹绝不污染旧端点）。
* 禁用自动重定向（`AllowAutoRedirect = false`），`IsSafeRedirect` 拦截 `https → http` 降级与跨主机/非默认跨端口凭据透传，且对安全阻断异常（不安全重定向、TLS/TOFU 校验失败）标记免重试，绝不盲目退避重发。

---

## 5. 已闭环安全加固与剩余跟踪项

1. **已全部闭环（`M0`–`M2.5` / `v1.0.1`）**：`ADR-007` 全部红线加固、`MKP2` 独立边界与 `.bak` 掉电自愈单测（32 xUnit + 14 EditorWeb = 46 项全绿）、`installer/MKNoteNext.iss` `runasoriginaluser` 与自动打包 `THIRD-PARTY-NOTICES.txt`、`UNV-01` 许可核验（9 NuGet + 298 npm，0 Copyleft）。
2. **后续演进跟踪（见 Phase 13）**：HTML 元素层从黑名单升级为严格标签白名单（`NVR-ENH-05` / `DRF-G5`）、日志路径/凭据脱敏与轮转（`NVR-ENH-04`）、真机桌面双安装模式 Medium IL 与物理 U 盘断电实测（`UNV-03`）。
