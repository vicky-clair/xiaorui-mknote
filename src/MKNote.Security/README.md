# MKNote.Security — 加密原语与密钥信封管理

* **目标框架**：`net10.0`
* **依赖**：`MKNote.Core`、`System.Security.Cryptography.ProtectedData`
* **上级地图**：[docs/SITEMAP.md](../../docs/SITEMAP.md)

## 职责边界
集中管理静态加密密钥生命周期与单篇/附件/口令加密原语，确保除本模块外无分散的加密算法实现。

## 文件清单
| 文件 | 核心职责 |
| :--- | :--- |
| `VaultKeyManager.cs` | 管理 `vault.key` 主密钥（32 字节）的生成、加载、解封、原位重封装与模式识别（实现 `IDisposable` 退出清零 `_masterKey`）；支持 `MKVK`（DPAPI）、`MKVP`（便携免口令）、`MKP2`（最小 84B + PBKDF2-SHA512 310k + `MKB1`），具备 `.bak` + `WriteThrough` + `Flush(true)` 回读验签原子写入与掉电自愈保护 |
| `NoteCryptoService.cs` | `AES-256-GCM` 单篇笔记与二进制块加密/解密、PBKDF2-SHA512 密钥派生、应用锁口令哈希与常量时间比对（`CryptographicOperations.FixedTimeEquals`）、敏感缓冲区 `CryptographicOperations.ZeroMemory` 清零 |

## 不可破坏的数据契约
* 严禁擅自修改 `MKVK` / `MKVP` / `MKP2` 信封魔数、盐值长度或 `310,000` 迭代参数，否则会导致既有用户 `vault.key` 与加密笔记无法解密。
* `MKVP`（免口令便携模式）仅提供基础防明文直读，不构成防离线逆向边界；需高安全便携场景必须引导用户启用 `MKP2` 强口令保护。

## 测试覆盖
* `CoreAndStorageTests.cs` 已独立覆盖 `NoteCryptoService` AES-256-GCM 往返/错密码/应用锁口令，以及 `VaultKeyManager` 的 `MKP2` 直建/升降级/错口令/`<84B` 截断拒开、`.bak` 掉电自愈与存在 `vault.db` 时拒生新密钥保护。
