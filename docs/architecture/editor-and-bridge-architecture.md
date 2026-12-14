# MKNote Next — 双内核编辑器与 WebView2 桥接架构（EGM Phase 3）

* **治理阶段**：EGM Mode B — **现行正式双内核与桥接架构（已同步 `M0 + M1 + M2 + M2.5 + v1.0.1` 全量实装）**
* **基线提交**：`main @ db58fed` + `M0`–`M2.5` + `v1.0.1` 收口
* **核心源码锚点**：`src/MKNote.App/Views/MainWindow.xaml.cs`、`src/MKNote.EditorWeb/src/main.ts`、`src/MKNote.EditorWeb/src/rich/{richEditor,richVimEngine,richLineNumbers}.ts`、`src/MKNote.EditorWeb/src/markdown/{markdownEditor,mdExtendedSyntax,mdVisualLineNumbers,emojiCatalog}.ts`、`src/MKNote.EditorWeb/src/graph/graphView.ts`、`src/MKNote.EditorWeb/src/bridge/hostBridge.ts`、`src/MKNote.EditorWeb/src/utils/{wordCount,htmlSanitizer,vimHelpers}.ts`（`src/` 共 **13** 个 TS 模块 + 4 个测试基座文件）

---

## 1. 离线双内核架构总览

`MKNote.EditorWeb` 在单一离线 WebView2 页面中按当前笔记的 `doc_format`（`rich_html` 或 `markdown`）动态切换激活编辑内核，同时复用统一的主题变量、字体链、三语字典、离线加密附件协议、固定视觉行号与知识图谱叠加层。

```mermaid
flowchart TB
    Host["WinUI 3 MainWindow<br/>(CoreWebView2 PostWebMessageAsJson)"]
    Entry["main.ts<br/>消息路由 / 主题 / 字体 / 打印态协调"]
    RichCore["TipTap 2 富文本内核<br/>src/rich/richEditor.ts"]
    RichVim["src/rich/richVimEngine.ts<br/>5 模式状态机 + Ex 命令"]
    RichLn["src/rich/richLineNumbers.ts<br/>逐视觉折行固定编号"]
    MdCore["CodeMirror 6 Markdown 内核<br/>src/markdown/markdownEditor.ts"]
    MdVim["@replit/codemirror-vim<br/>自定义 Ex 命令 + 剪贴板安全挂载"]
    MdLn["src/markdown/mdVisualLineNumbers.ts<br/>ViewPlugin + view.requestMeasure"]
    MdExt["mdExtendedSyntax.ts + emojiCatalog.ts<br/>脚注 / 标题ID / 定义列表 / 150+ 离线 Emoji"]
    Graph["src/graph/graphView.ts<br/>离线知识图谱"]

    Host <--> Entry
    Entry --> RichCore
    Entry --> MdCore
    Entry --> Graph
    RichCore --- RichVim
    RichCore --- RichLn
    MdCore --- MdVim
    MdCore --- MdLn
    MdCore --- MdExt
```

---

## 2. 双向 WebView2 JSON-RPC 桥接契约（源码实证：18 下行 + 15 上行）

消息信封统一格式：`{ "type": "request" | "event", "method": "<string>", "payload": <object> }`。

### 2.1 Host → Editor（`MainWindow.xaml.cs` → `main.ts`，共 18 项）

| 方法名（`method`） | 触发时机与职责 |
| :--- | :--- |
| `editor.clear` | 锁屏/清空态先刷出末次防抖编辑，再彻底清空双内核编辑器 DOM、阅读/属性/打印头 DOM 与 Vim 寄存器缓存 |
| `editor.setLocale` | 注入三语前端字典（`Strings.GetEditorLocaleDictionary`，含扩展工具栏 5 项三语键） |
| `editor.setSystemFonts` | 下发本机已安装字体列表供工具栏字体选择 |
| `editor.setBackgroundImage` | 同步全局/单篇加密背景图（经 `vault.mknote.local`） |
| `editor.setMarkdownShortcuts` | 下发用户自定义 Markdown 快捷命令映射 |
| `editor.loadDocument` | 切换加载笔记（含 `noteId`、`format`、`content`、视图模式、字体、背景色；切换前自动 `flushPendingEmit` 杜绝跨笔记覆写） |
| `editor.setVimConfig` | 开关 Vim 模式与状态栏配置 |
| `editor.setLineNumbers` | 切换全局固定视觉行号显示开关（`showLineNumbers`） |
| `editor.vimStatus` | 回传宿主执行 Vim Ex 命令后的状态提示文本 |
| `editor.setBackground` | 切换明暗主题与护眼底色预设 |
| `editor.setViewMode` | 切换 Markdown 三视图（`live` 实时预览 / `split` 分屏 / `reading` 阅读） |
| `editor.setPrintMode` | 进入/退出 PDF 导出打印态（自动隐藏行号与编辑控件，就绪后回发 `editor.printReady`） |
| `editor.execCommand` | 前端保留的命令执行入口（支持格式化/查找等指令） |
| `editor.insertMedia` | 将已落盘加密附件的 `https://vault.mknote.local/attachments/{sha256}` 经 `sanitizeUrl` 校验后插入当前光标 |
| `editor.scrollToHeading` | 响应右侧大纲点击，下发 `{ line }` 调用 `mdCtrl.scrollToLine(line)` 滚动定位 |
| `editor.updateKnownTitles` | 同步全库笔记标题列表供 `[[双链]]` 自动补全使用 |
| `editor.focus` | **已落地（`M0` / [ADR-002](../adr/ADR-002-ime-tsf-focus-and-uipi-hardening.md)）**：安全聚焦当前激活编辑内核（遵循非 `reading` 态、非查找/命令行、非 `isComposing` 守卫） |
| `graph.loadData` | 下发全库节点与双链边数据渲染离线知识图谱 |

### 2.2 Editor → Host（`EditorWeb` → `MainWindow.xaml.cs`，共 15 项）

| 方法名（`method`） | 职责与宿主处理链路 |
| :--- | :--- |
| `editor.ready` | 前端初始化完成；宿主按序推送三语、字体、背景、行号、快捷键并加载当前笔记 |
| `editor.printReady` | 打印排版与行号隐藏完成，解除 `_printReadyTcs` 触发 `PrintToPdfAsync` |
| `editor.fontSettingsChanged` | 持久化编辑器字体族与字号（`11–36px`） |
| `editor.lineNumberSettingsChanged` | 持久化全局固定视觉行号开关 `{ showLineNumbers }`（已清理历史 `relativeLineNumbers` 残留，见 [ADR-005](../adr/ADR-005-schema-backward-compat-and-line-number-policy.md)） |
| `vim.hostAction` | 驱动宿主多标签操作（`:bn`/`:bp`/`:bd`/`:tabnew`/`:wq`/`ZZ`/`:wqa`/`:qa` 保存前均同步 `flushPendingEmit`）与预过滤 Vim 帮助窗口（`:h`） |
| `vim.modeChanged` | 同步更新宿主底部状态栏 `VIM [MODE]` 徽标 |
| `doc.contentChanged` | 由 `DeferredNoteEmitter` 静态绑定发起编辑时的 `noteId`（240ms 防抖）：先写加密 `.mkr` 崩溃日志，再经单笔记异步锁提交 SQLCipher；支持切笔记前离焦 `noteId` 安全落盘 |
| `doc.statsChanged` | 实时更新底部中日英字数/段落/行数/选区统计浮窗 |
| `doc.forceSaveRequested` | 响应 `Ctrl+S` / `:w`（先同步 `flushPendingEmit`）立即落库并写入 `revisions.db` 手动快照（`manual_save`） |
| `doc.openWikiLink` | 点击 `[[标题]]` 打开既有笔记或按标题新建笔记 |
| `doc.pickImageRequested` | 唤起本地图片文件选择器入密池 |
| `doc.captureScreenRequested` | 唤起原生区域截屏服务并自动插入密池图片 |
| `doc.savePastedAsset` | 接收剪贴板 `paste` 事件粘贴的 Base64 媒体数据，宿主强校验 **25 MB 体积上限与光栅图片 MIME 白名单**后入加密 `media_blobs` 并回发 `editor.insertMedia` |
| `graph.openNote` | 知识图谱点击节点关闭图谱并跳转目标笔记 |
| `graph.close` | 关闭知识图谱叠加层返回编辑区 |

---

## 3. 核心子系统关键设计约束

### 3.1 固定视觉行号子系统（`REQ-EDIT-04`）
* **设计铁律**：全系统（富文本编辑态、Markdown 实时预览/分屏编辑态、Markdown 纯阅读态）统一按页面**实际视觉折行**输出静态递增编号 `1, 2, 3...`，**严禁**因光标移动而发生相对行号跳变；打印/导出 PDF 时自动隐藏。
* **CodeMirror 6 读写分离约束（`mdVisualLineNumbers.ts`）**：
  * 绝不在 `gutter.lineMarker` 或 `ViewUpdate` 同步更新周期内读取 DOM 布局尺寸（否则触发 CodeMirror `Reading the editor layout isn't allowed during an update` 异常）。
  * 统一通过 `ViewPlugin` + `view.requestMeasure({ read, write })` 异步批处理：在 `read` 阶段读取每段视觉折行矩形坐标，在 `write` 阶段批量更新独立视觉行号槽位；阅读模式由 `#md-reading-gutter` 提供对等编号。

### 3.2 双内核 Vim 引擎约束（`REQ-VIM-01..03`）
* **Markdown 内核**：基于 `@replit/codemirror-vim@6.4.0`（内部注册表耦合风险见 `RISK-009`），覆盖系统剪贴板 `+` 寄存器时必须通过 `Vim.getRegisterController().registers['+']` 在 `try/catch` 中安全接管（严禁重复调用 `Vim.defineRegister('+', ...)` 引发初始化白屏）；禁止在 `focusin` 阶段自动调用 `navigator.clipboard.readText()`，仅在用户显式粘贴操作时读取剪贴板。
* **富文本内核（`src/rich/richVimEngine.ts`）**：自研 5 模式状态机（`normal`/`insert`/`visual`/`visual-line`/`replace`，`Ctrl+V` 回退为 `visual`），与 Markdown 内核保持一致的键位习惯、全角冒号 `：` 识别、`:行号` 视觉行直达及宿主多标签 Ex 命令联动。

### 3.3 Markdown 扩展语法、HTML 安全与静态分析对齐（`REQ-EDIT-03`）
* 前端 `src/markdown/mdExtendedSyntax.ts` 与 `emojiCatalog.ts`（150+ 离线短代码）负责编辑态实时渲染、阅读态 `marked` 扩展渲染与双向脚注锚点滚动（HTML 净化与严格 CSP 见 `GAR-01` / [ADR-007](../adr/ADR-007-security-hardening-xss-e2ee-webdav.md)）。
* 后端 `src/MKNote.Core/Markdown/MarkdownAnalyzer.cs` 在解析大纲标题时同步剥离 `{#custom-id}` 尾缀，确保 WinUI 3 右侧大纲与编辑器内渲染标题严格一致。

### 3.4 离线构建与资源命名规范（`vite.config.ts`）
* 构建产物输出至 `src/MKNote.App/Assets/EditorWeb`（`base: './'`，`sourcemap: false`）。
* 通过 `rollupOptions.output.sanitizeFileName` 将文件名中的 `.esm` 替换为 `_esm`，规避 Windows App SDK 资源打包器触发 `PRI249` 限定符冲突警告。
* 手动分块（`manualChunks`）拆分 `tiptap`、`codemirror`、`mermaid`、`katex` 四大块（离线大包体积风险见 `RISK-008`，长文档帧耗时待测见 `UNV-04`）。

---

## 4. 已落地演进与下版跟踪（关联 `Accepted` ADR）
* **测试覆盖建设（[ADR-001](../adr/ADR-001-editorweb-zero-dep-testing.md) · 已落地）**：基于 Node 24 原生 `node:test` + `esbuild` 与 `tsconfig.test.json` 落地 **14 项** 零依赖离线回归测试，覆盖 HTML 净化/CSS 白名单、Vim Ex/剪贴板寄存器、`DeferredNoteEmitter` 防跨笔记覆写、扩展语法、Emoji 与字数统计。
* **IME/TSF 焦点同步（[ADR-002](../adr/ADR-002-ime-tsf-focus-and-uipi-hardening.md) · 已落地）**：已落地 `editor.focus` 下行指令、双内核安全聚焦守卫与宿主事件驱动 100ms 防抖协调器。
* **渲染 XSS 净化与 CSP（[ADR-007](../adr/ADR-007-security-hardening-xss-e2ee-webdav.md) · 已落地）**：已落地 `htmlSanitizer.ts`（32 项 CSS 排版白名单）、单次随机 nonce KaTeX/Mermaid 回调回填、纯 `textContent` 属性面板与 `index.html` 严格离线 CSP。
