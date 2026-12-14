# MKNote Next — 已知问题与诚实限制清单（EGM Phase 9）

* **治理阶段**：EGM Mode B — **Phase 9（质量保障 QA）**
* **更新日期**：2026-12-14
* **原则**：所有尚未关闭的工程限制、待真机验收项与结构性边界均在此如实披露，供 Phase 10 审计、Phase 11 发布决策（`GO/NO-GO`）与 Phase 13 迭代规划透明决策。

---

| 问题 ID | 严重级 | 分类 | 现状描述与影响 | 缓解措施 / 计划处置 |
| :--- | :---: | :---: | :--- | :--- |
| `KI-01` | `Medium` | 待真机验收 (`UNV-03`) | WinUI 3 ↔ WebView2 中文 IME/TSF 焦点协调、安装包 `runasoriginaluser` 双模式 Medium IL、全局热键 `Ctrl+Alt+M/N/F` 与托盘最小化虽已完成编码与 0 警告编译，但尚未在交互式 Windows 桌面完成手工实测。 | 发布前按 [test-plan.md](./test-plan.md) `MAN-01` ~ `MAN-08` 于隔离测试库完成实机签收。 |
| `KI-02` | `Medium` | 设计边界 | 便携免口令模式（`MKVP`）仅防磁盘明文扫描与直接读取，不抗拿到可执行文件与 `vault.key` 的离线逆向；同时单篇加密笔记的标题与内嵌附件仍仅由整库主密钥 VMK 保护，且单篇加密笔记默认不参与多端同步。 | 已在 `README.md` 与 `security-architecture.md` 显性披露；引导高隐私便携用户在偏好设置中原位升级至 `MKP2`（PBKDF2-SHA512 310,000 次）。 |
| `KI-03` | `Medium` | 传输协议边界 | WebDAV 已具备强 `ETag`/`If-Match` 与首次创建 `If-None-Match: *` 条件写并发保护（自动跳过弱 ETag `W/"..."`），但本地/SMB 目录传输（`FolderSyncTransport`）不具备分布式文件锁；另 `sync_tombstones` 保留窗口为 90 天，超 90 天离线旧设备接入可能重新上传旧笔记。 | 已在 `data-and-storage-architecture.md` 诚实披露；建议多端跨机并发同步优先选用 WebDAV 并周期性同步。 |
| `KI-04` | `Low` | 测试覆盖缺口 | `VaultMigrationService.ImportLegacyDbAsync`（本地 `.db` 旧库导入）与 `MKNote.App` WinUI 3 UI 层当前缺乏自动化单元测试覆盖。 | 列入 `v1.1.0`（`NVR-ENH-05`）测试增量规划。 |
| `KI-05` | `Low` | 冗余写入 / 性能 (`UNV-04`) | `notes_fts` 虚表当前仍随保存事务维护但检索已使用有界 LRU 元数据优先分批匹配（保障单字 CJK/纯符号零漏检）；另万字/十万字长文档下前端固定视觉行号帧耗时尚未采集真机性能基准；离线 `mermaid` 主块约 757 KB。 | `BoundedSearchCache` + 64 篇分批读已控制内存峰值；`Mermaid` 动态懒加载（`NVR-RFC-03`）与 `notes_fts` 策略（`NVR-RFC-02`）纳入 `v1.2.0` RFC 评估。 |
| `KI-06` | `Low` | 缓存与兼容边界 | WebView2 内核运行目录 `.webview2_cache` 属 Chromium 自身缓存机制（不受 SQLCipher 加密）；旧版精简 Windows 10 需预装 Microsoft Edge WebView2 Evergreen Runtime。 | 已在 `README.md` 与部署指南明确运行前提；`WebView2RuntimeNotFoundException` 引导纳入 `v1.1.0`（`NVR-ENH-04`）。 |
| `KI-07` | `Low` | 沙箱网络限制 | 在启用代理 TLS 拦截的受限沙箱环境下，`dotnet restore` 联网还原会被 Windows SChannel `PartialChain` 阻断；但使用本机已缓存包 `--no-restore` 可完整编译与运行全部 32 项后端测试（+ 14 项前端测试）。 | 非产品代码缺陷；CI/开发机直连网络下无此限制。 |
| `KI-08` | `Low` | i18n 与无障碍 (`CQR-14`/`28`) | 5 个次级窗口（同步/Vim 速查/MD 速查/便签/截屏）与便携解锁窗仍以简体中文为主，且部分纯图标按钮缺 `AutomationProperties.Name` / `aria-label`。 | 已纳入 `v1.1.0`（`NVR-ENH-01` / `NVR-ENH-03`）全量收口计划。 |
