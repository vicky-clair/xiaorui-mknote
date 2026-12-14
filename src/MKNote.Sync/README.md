# MKNote.Sync — 端到端加密（E2EE）同步引擎

* **目标框架**：`net10.0`
* **依赖**：`MKNote.Core`、`MKNote.Security`
* **上级地图**：[docs/SITEMAP.md](../../docs/SITEMAP.md)

## 职责边界
在客户端完成零知识端到端加密后，通过可插拔 `ISyncTransport` 将分类、笔记、加密媒体块、增量清单与删除墓碑同步至远端存储。

## 文件清单
| 文件 | 核心职责 |
| :--- | :--- |
| `EncryptedSyncService.cs` | E2EE 三向同步编排引擎：`MKS2`（1 次 PBKDF2-SHA512 `>= 210,000` 次 + `Span` 零拷贝 HKDF-SHA256，兼容旧 `MKSE`，`expectE2ee == true` 硬拒 `MKSP`）、`EvaluateThreeWaySync` 抗时钟偏差冲突副本（元数据跟随来源）、流式按需媒体差集上传、`Parallel.ForEachAsync` 4 路并发、4 种同步策略及先条件写远端再落盘本地基线 |
| `SyncTransports.cs` | `ISyncTransport` 抽象、`FolderSyncTransport`（本地/SMB 目录）及 `WebDavSyncTransport`（多级 `MKCOL`、`IsSafeRedirect` 防降级/跨源免重试、私网自签 TOFU SHA-256 指纹固定、强 ETag `If-Match` / 404 `If-None-Match: *` 条件写与弱 ETag `W/"..."` 自动跳过） |
| `SyncGuideProvider.cs` | 面向用户的 WebDAV / SMB / 本地同步配置指引文案 |

## 安全契约
* 远端存储仅见密文包（`.mke`），不包含任何明文标题、正文或附件；错误同步口令必须触发解密失败并中止同步。
* `AllowSelfSignedLanCert` 默认关闭，且即使开启也仅允许私网局域网主机（RFC 1918 / loopback / `.local`），公网主机始终强制校验合法 TLS 证书。

## 测试覆盖
* `CoreAndStorageTests.cs` 已覆盖端到端加密往返、目标目录零明文、错误口令与 `MKSP` 降级硬拒绝、4 种同步策略与墓碑、三向同步慢时钟与 `RemoteMaster` 基线、`IsPrivateLanHost`、`IsSafeRedirect` 免重试、TOFU 证书指纹固定及 WebDAV `412`/弱 ETag/`If-None-Match: *` 条件写测试。
