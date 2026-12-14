# ADR-007：离线渲染 XSS/CSP、E2EE 防降级、WebDAV 重定向与零数据丢失安全加固

* **状态**：`Accepted`（第一批与第二批安全加固已分别于 `M0`、`M1` 与 `M2` 全部实施并通过 32/32 xUnit + 14/14 前端 `node:test` 验证）
* **日期**：2026-12-14
* **关联发现 / 需求**：`GAR-01`、`GAR-02`、`GAR-08`、`GAR-09`、`GAR-10`、`GAR-11`、`GAR-18`、`REQ-SEC-01..07`、`REQ-NFR-01,02`
* **计划归属里程碑**：`M0`（核心红线阻断项） / `M1`（同步结构性演进与网络指纹固定）

## 背景
Phase 4 独立 Goldfish 对抗审查直接对照基线源码，发现 5 组须按优先级分阶段修复的真实安全与数据安全缺陷，其中涉及离线沙箱外泄链、E2EE 明文降级、WebDAV 凭据重定向泄漏、启动误删/崩溃回滚以及锁屏内存明文滞留。

## 决策（Accepted）

### 第一批：纳入 `M0` 优先修复的红线安全与数据防损项
1. **E2EE 防明文降级与 KDF 下界收紧（`GAR-02`）**：
   * `EncryptedSyncService.UnwrapPayload(blob, bool expectE2ee, ...)`：当 `expectE2ee == true` 时遇到 `MKSP` 魔数**立即抛出 `CryptographicException` 硬拒绝**，阻断远端或中间人伪造明文墓碑/笔记攻击；
   * 将 `meta/kdf.json` 迭代下限从 `100_000` 收紧至 `210_000`（仍兼容合法高迭代值）。
2. **离线 WebView2 渲染净化、CSP 与外跳/媒体响应加固（`GAR-01`、`GAR-18`）**：
   * `MainWindow.xaml.cs`：
     * `NewWindowRequested`（L452）强制校验 `args.IsUserInitiated`，阻断非用户主动点击的脚本 `window.open()` 绕过 `403` 沙箱外泄数据；
     * `PermissionRequested`（L437）同时校验 `uri.Scheme == "https" && uri.Host.Equals("appassets.mknote.local")`；
     * `vault.mknote.local` 响应（L477）强制附加 `X-Content-Type-Options: nosniff` 与 `Content-Security-Policy: sandbox`；
     * `doc.savePastedAsset`（L633）增加最大解码体积上限（如 25MB）与 MIME 白名单（阻断 `text/html`、`image/svg+xml` 脚本化注入）；
   * `MKNote.EditorWeb`：
     * 复用当前传递依赖链中已锁定的 `dompurify`（Apache-2.0 分支）或严格白名单 DOM 净化器净化 `marked.parse()` 产出与 `richEditor.ts:326` `normalizeTodoHtml`（改用 `DOMParser` 解析净化后回写）；
     * `markdownEditor.ts` 中 Frontmatter `propsBody`（L1363）、`wikilink` `data-target`（L1449）与 Mermaid 错误回退块（L1483）改为严格转义或 `textContent`/DOM API；
     * `index.html` 部署离线 CSP（限制 `default-src 'self'`、`img-src 'self' https://vault.mknote.local data:`，禁止外链连接与内联脚本事件）。
3. **WebDAV 重定向凭据防泄漏（`GAR-08`）**：
   * `SyncTransports.cs:205-227`：手动跟随重定向时严禁 `https → http` 协议降级，且对跨主机/跨端口重定向强制剥离 `Authorization` 头（或直接拒绝跨源重定向）。
4. **密钥掉电安全、锁屏清内存与防误删/防回滚（`GAR-09`、`GAR-10`）**：
   * `VaultKeyManager.WriteKeyFileAtomic`：先留存 `vault.key.bak`，以 `FileOptions.WriteThrough` + `Flush(true)` 写临时文件并回读验签后再原子替换；`RequiresPortablePassphrase` 与 `LoadOrCreate` 校验 `MKP2` 最小有效长度（84B），清晰区分「需要口令」与「信封损坏」；
   * `ShowAppLockOverlay`：锁屏时同步向编辑器发送 `editor.clear` 并清空 `SqliteVaultRepository._searchContentCache`；
   * `RecoverPendingDirtyNotesAsync`：增加 `rec.SavedAt > note.UpdatedAt` 时间戳守卫，防止残留旧 `.mkr` 静默回滚更新后的正文；
   * `MigrateOutAnyPlaintextDevFiles()`（`SqliteVaultRepository.cs:233-265`）：废除启动无条件递归删除，改为零删除或仅记录告警不静默抹除用户目录。

### 第二批：纳入 `M1` / 后续同步专项演进项（结构性改动，避免 `M0` 范围失控）
5. **同步并发安全与附件流式化（`GAR-11`）**：将 `UpsertSyncedNoteAsync` 的 `updated_at` 回写收入 `_noteLocks` 同一事务内；拆分 `ExportAllMediaBlobsAsync()` 为哈希列举 + 按差集逐个流式读取消除全量 OOM；评估三向 `last_synced_sha256` 基线与 WebDAV `ETag`/`If-Match` 条件写。
6. **单篇加密历史隔离、便携日志收口与局域网 TOFU 证书固定（`GAR-08`、`GAR-09`）**：启用单篇加密时提示清理该笔记旧快照；便携模式日志收口至 `<AppDir>\Data\Logs`；局域网自签证书升级为 TOFU SHA-256 指纹固定。

## 备选方案
* **将全部安全修复延后至 `M1`**：使 `Critical` 级别的 E2EE `MKSP` 降级与 XSS 外泄链继续滞留于主干，违背本产品“本地高隐私加密”核心定位，否决。
* **将同步全量三向重写与 FTS5 重构也强塞入 `M0`**：导致 `M0` 改动面过大、违背小步受控验证原则，故拆分为 `M0`（精准红线止血）与 `M1`/后续（结构性演进）。

## 影响与约束
* 严守 `REQ-NFR-02`：全部加固均不改变既有 `vault.db` 表结构，不破坏合法 `MKVK`/`MKVP`/`MKP2`/`MKB1`/`MKN2`/`MKS2`/`MKSE` 资产读取，**零用户数据丢失**。
