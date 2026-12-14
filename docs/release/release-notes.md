# MKNote Next v1.0.0 — 发布说明（Release Notes）

* **版本号**：`v1.0.0`（Windows 10/11 x64）
* **发布状态**：Release Candidate（待本机桌面冒烟 `MAN-01`~`MAN-06` 与用户授权打包签收）
* **日期**：2026-12-14
* **技术栈**：`.NET 10` · `WinUI 3 / Windows App SDK 1.8` · `SQLCipher AES-256` · `WebView2 离线双内核（TipTap 2 + CodeMirror 6 + KaTeX + Mermaid）`

---

## 1. 核心安全与加密加固（Security Hardening）

* **全库与单篇纵深加密**：SQLCipher 整库加密 + AES-256-GCM 正文/附件独立加密 + 便携模式可选强口令信封 `MKP2`（PBKDF2-SHA512 310,000 次 + `MKB1` 最小 84 字节校验 + `WriteThrough`/`Flush(true)` 回读验签原子写盘与 `.bak` 掉电自愈）。
* **端到端同步安全防降级**：启用 E2EE 时硬拒绝 `MKSP` 明文包；强制远端 `kdf.json` 迭代次数 `>= 210,000`；WebDAV 禁用自动重定向并拦截 `https → http` 降级与跨主机/非默认端口 `Authorization` 凭据透传；局域网自签证书实施私网白名单 + 首次连接 TOFU SHA-256 指纹固定（常量时间比对）。
* **离线 WebView2 纵深沙箱**：
  * 严格离线 CSP（零外部 CDN/字体/脚本），宿主仅放行精确双虚拟域 `https://appassets.mknote.local` 与 `https://vault.mknote.local`；
  * 外链打开强制校验 `IsUserInitiated`，附件响应附带 `X-Content-Type-Options: nosniff` + `Content-Security-Policy: sandbox`，粘贴媒体校验 25 MB 上限与光栅图片 MIME 白名单；
  * 离线 HTML 净化器升级为严格安全排版 CSS 属性白名单，阻断 `<script>`/`<iframe>`/`<svg>`、`on*` 斜杠分隔事件、无引号 `style=`、CSS 注释/转义、`position:fixed` 遮挡及 `srcset`/`javascript:` 协议注入；KaTeX/Mermaid 回填使用单次随机 nonce 回调替换。
* **锁屏与单篇加密纵深收口**：锁屏遮罩同步 Fail-Closed 生效，立即清空双内核编辑器 DOM、打印头与 Vim 寄存器、清除内存明文检索缓存，并同步拦截托盘入口、全局热键、主窗快捷键与 `vault.mknote.local` 附件请求；单篇加密支持可选一键清理历史明文版本快照。
* **便携模式零宿主机污染**：便携模式下自动隐藏开机自启项并完全跳过宿主机 `HKCU\...\Run` 注册表读写，日志、WebView2 缓存与自动备份暂存目录全部收口至 `<AppDir>\Data`。

---

## 2. 新功能与工程增强（Features & Improvements）

* **Win32 全局热键与托盘协同**：基于 `Comctl32` `SetWindowSubclass`（独立 `uIdSubclass=4202` + `WM_NCDESTROY` 幂等反注册）接入全局唤起/新建/搜索热键（含锁屏门禁与失败自动回滚）；补齐 `MinimizeToTray` 最小化至托盘与 `LockOnMinimize` 联动。
* **进程内定时自动加密备份**：新增后台 `PeriodicTimer` 自动备份调度器与偏好设置配置项，备份暂存于目标目录隐藏子目录（零 `%TEMP%` 泄漏），先写 `.tmp` 并核验 ZIP 内 `vault.db`/`vault.key` 完整性再按严格命名正则轮转清理旧备份。
* **确定性三向同步与 WebDAV 条件写**：引入纯增量 `sync_baselines` 表实现确定性三向冲突检测（抗跨设备时钟偏差、首次同步冲突与相等时间戳冲突，保留冲突副本且严格匹配来源元数据）；WebDAV 接入强 ETag `If-Match` 与首次创建 `If-None-Match: *` 并发保护（自动跳过弱 ETag `W/"..."` 避免 RFC 9110 误报 412）；媒体池改为流式按需差集同步消除大附件库 OOM。
* **有界检索缓存与大库内存优化**：新增 `BoundedSearchCache`（上限 512 篇 / 16M 字符，拒绝单篇超大文档挤出热点）；搜索框增加 200ms 防抖与取消令牌，仓储检索改为首阶段仅查元数据 + 未命中 64 篇分批读取 BLOB。
* **中文 IME/TSF 焦点保护与固定视觉行号**：新增 `editor.focus` 防抖焦点协调并配合安装包 `runasoriginaluser` 防止提权导致 UIPI 隔离中文输入法；富文本与 Markdown 全链路统一固定递增视觉行号（`1, 2, 3...`），清理历史相对行号残留；补全 Markdown 扩展工具栏 5 项三语词条。

---

## 3. 关键缺陷修复（Bug Fixes）

* 修复双内核 240ms 防抖保存定时器在快速切换笔记时可能跨笔记覆写正文的问题，并在切笔记、`:w`/`:wq`/`ZZ`、`Ctrl+S` 与锁屏前同步 flush 末次编辑（`CQR-01`）。
* 修复崩溃恢复 `.mkr` 并发写共享 `.tmp` 冲突及 100ns Tick 与 SQLite 毫秒截断精度导致的同毫秒误回滚问题（`CQR-09`）。
* 修复 `OnWebResourceRequested` 在 UI 线程同步阻塞读取附件的潜在死锁风险，改为 `args.GetDeferral()` 纯异步回调（`CQR-16`）。
* 修复 `App.OnLaunched` 启动加密库异常时进程无窗口常驻霸占单实例互斥锁的问题（`CQR-10`）。
* 修复同步并发取消时 `SemaphoreSlim` 提前释放异常，并引入进程级 `App.SyncLock` 统一串行化手动同步、自动同步与自动备份（`CQR-06`、`CQR-08`）。

---

## 4. 向后兼容与零数据丢失声明（Upgrade & Compatibility）

* **完全向后兼容**：现有用户可直接升级覆盖安装，无需迁移或重建知识库。
* `vault.db` 仅增量新增 `sync_baselines` 表，既有表与列（含冻结的 `notes.title_pinyin`）全部原样保留。
* 既有 `MKVK`、`MKVP`、`MKP2`、`MKB1`、`MKN2`、`MKS2`、`MKSE` 加密数据与 `.mknote` 旧格式导入包全部保持兼容。

---

## 5. 已知问题与诚实限制（Known Issues & Limitations）

1. **便携免口令模式（`MKVP`）安全边界（`KI-02`）**：`MKVP` 仅防磁盘明文扫描与直接读取，无法抵抗同时获取可执行程序与 `vault.key` 的离线逆向；高敏感便携场景请在偏好设置中启用 **`MKP2` 强口令保护**（原地无损重封装，不重置数据）。
2. **单篇加密笔记边界（`KI-02`）**：单篇加密笔记的标题与内嵌附件由整库主密钥 VMK 保护，正文由独立口令保护且默认不参与多端同步。
3. **本地/SMB 同步目录并发边界（`KI-03`）**：WebDAV 已支持 `ETag`/`If-Match` 与 `If-None-Match: *` 条件写并发保护，本地/SMB 文件夹传输不含分布式文件锁；多设备高频并发同步建议优先选用 WebDAV。
4. **次级窗口多语言与无障碍（`CQR-14` / `CQR-28`）**：主窗口与编辑器工具栏已覆盖中/英/日三语，但 5 个次级窗口（同步设置、Vim/Markdown 速查、便签、截屏）仍以简体中文为主，全面三语收口与无障碍名称补全已纳入下一版本（Phase 13）迭代计划。
5. **运行前提与缓存边界（`KI-06`）**：需 Windows 10/11 x64 且预装 Microsoft Edge WebView2 Evergreen Runtime；`.webview2_cache` 为 WebView2 自身运行缓存目录（非 SQLCipher 加密内容，笔记正文与附件始终加密存储于 `vault.db`）。
6. **待真机实测项（`KI-01` / `UNV-03` / `UNV-05`）**：中文 IME/TSF 真机交互、全局热键实机冲突与 Inno Setup 升级安装冒烟需于开发者桌面完成签收。
