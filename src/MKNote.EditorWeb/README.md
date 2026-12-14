# MKNote.EditorWeb — 离线双内核编辑器与知识图谱前端

* **技术栈**：`TypeScript 5.9.3` + `Vite 6.4.6` + `TipTap 2`（ProseMirror）+ `CodeMirror 6` + `@replit/codemirror-vim` + `marked` + `KaTeX` + `Mermaid` + Node 24 零依赖 `node:test`
* **构建产物**：`npm run build` 直接输出至 `../MKNote.App/Assets/EditorWeb`（由 `.gitignore` 忽略，不提交 Git）
* **上级地图**：[docs/SITEMAP.md](../../docs/SITEMAP.md)

## 职责边界
运行在 `MKNote.App` 的离线 WebView2 沙箱内（`https://appassets.mknote.local/index.html`），完全离线，通过 `hostBridge.ts` 与 WinUI 3 宿主进行 JSON 消息通信。

## 文件清单
| 文件 | 核心职责 |
| :--- | :--- |
| `index.html` | 富文本/Markdown 工具栏、扩展工具栏、查找替换栏、YAML 属性栏、打印标题头、主编辑画布、图谱画布与 Vim 状态条 |
| `src/main.ts` | 前端总入口：宿主消息分发（加载文档、本地化、字体、背景图、行号、Vim 配置、PDF 打印模式切换）、受保护快捷键监听 |
| `src/bridge/hostBridge.ts` | WebView2 `window.chrome.webview` JSON 双向消息通道封装 |
| `src/rich/richEditor.ts` | TipTap 2 富文本编辑器控制器：局部/全局字体字号、待办 HTML 自动规范化、图片光标条、查找替换、行处理工具、粘贴图片加密入库 |
| `src/rich/richLineNumbers.ts` | 富文本独立视觉行号槽（按渲染视觉行固定编号 `1, 2, 3...`，点击仅切高亮不改数字，不污染 HTML，打印隐藏） |
| `src/rich/richVimEngine.ts` | 富文本完整 Vim 引擎（5 种模式、数字次数、文本对象、寄存器/剪贴板、标记与跳转历史、宏、点重复、搜索替换、`:行号`/范围 Ex 命令、全角冒号 `：` 与 IME 组合态守卫） |
| `src/markdown/markdownEditor.ts` | CodeMirror 6 Markdown 控制器：行内预览/分屏/阅读三视图、双链/斜杠/Emoji 三合一自动补全、CodeMirror Vim 扩展与宿主 Ex 命令桥接、滚动同步、KaTeX/Mermaid 渲染 |
| `src/markdown/mdVisualLineNumbers.ts` | Markdown 固定视觉行号插件（基于 CodeMirror 6 `view.requestMeasure` 读写分离，规避 `UpdateState` 异常；支持 `:行号` 精确视觉跳行） |
| `src/markdown/mdExtendedSyntax.ts` | Markdown 扩展语法预处理与后处理：围栏代码块掩码保护、脚注（双向跳转）、自定义标题 ID（`{#id}`）、定义列表（`<dl>`）、代码块复制头与离线 Emoji 替换 |
| `src/markdown/emojiCatalog.ts` | 150+ 常用离线 Emoji 短代码词典与补全数据源 |
| `src/graph/graphView.ts` | 基于 Canvas 的力导向双链/标签知识图谱视图 |
| `src/utils/htmlSanitizer.ts` | 离线 HTML 安全净化器（标签白名单 `SAFE_HTML_TAGS` + 32 项 `SAFE_CSS_PROPERTIES` 白名单、URL 协议与 `srcset` 校验、抗 HTML5 斜杠事件与 CSS 转义） |
| `src/utils/visualRowMeasure.ts` | 共享视觉行聚类纯函数（`clusterVisualRowBoxes`）与 DOM 视觉折行测量器（`measureDomVisualRows`），供富文本与 Markdown 阅读态行号复用 |
| `src/utils/vimHelpers.ts` | 无 DOM 纯逻辑 Vim 辅助（固定视觉行号 `:set nu/rnu`、Ex 跳转、安全覆写 `+`/`*` 寄存器与 `DeferredNoteEmitter` 防跨笔记覆写） |
| `src/utils/wordCount.ts` | 中日英混合字数/词数/段落/行数统计（与后端 `MarkdownAnalyzer` 口径一致） |
| `src/styles/theme.css` | 浅/深色主题变量、5 套纸张纹理、行号槽、扩展语法卡片、Vim 状态条与 `@media print` PDF 排版样式 |
| `scripts/run-tests.mjs` & `tests/editorCore.test.ts` | 零新增依赖的 Node 24 `node:test` + `esbuild` 回归测试基座（含 `tsconfig.test.json` 与 `tests/types/node-test.d.ts`，16 项用例） |

## 构建与校验命令
```powershell
cd src\MKNote.EditorWeb
npm run typecheck
npm test
npm run build
```

## 工程约束备注
* `package.json` 已提供 `dev`、`build`、`typecheck`、`test` 脚本，14 项前端回归测试于 `os.tmpdir()` 隔离运行并单次退出。
* `vite.config.ts` 中 `sanitizeFileName` 规避 Windows App SDK PRI249 资源名冲突（禁止随意移除）。
