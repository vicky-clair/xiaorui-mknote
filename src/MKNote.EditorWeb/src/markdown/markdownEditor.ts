import { EditorState, RangeSetBuilder, Compartment } from '@codemirror/state';
import { EditorView, Decoration, DecorationSet, ViewPlugin, ViewUpdate, WidgetType, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, undo, redo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { foldCode, unfoldCode, toggleFold, foldAll, unfoldAll } from '@codemirror/language';
import { autocompletion, CompletionContext } from '@codemirror/autocomplete';
import { searchKeymap } from '@codemirror/search';
import { vim, Vim, getCM, CodeMirror } from '@replit/codemirror-vim';
import { marked } from 'marked';
import katex from 'katex';
import mermaid from 'mermaid';
import { hostBridge } from '../bridge/hostBridge';
import { computeWordCountStats } from '../utils/wordCount';
import { escapeHtml, sanitizeHtmlForRender, sanitizeUrl } from '../utils/htmlSanitizer';
import { DeferredNoteEmitter, installClipboardRegisters, parseVimSetLineNumberOption, resolveVimTargetVisualLine } from '../utils/vimHelpers';
import { collectMdVisualLines, createMdVisualLineNumbersExtension, jumpToMdVisualLine, measureDomVisualRows } from './mdVisualLineNumbers';
import { EMOJI_COMPLETION_LIST, lookupEmoji } from './emojiCatalog';
import {
  maskFencedCodeBlocks,
  unmaskFencedCodeBlocks,
  extractFootnotes,
  preprocessHeadingIds,
  preprocessDefinitionLists,
  preprocessInlineExtensions,
  postprocessExtendedHtml
} from './mdExtendedSyntax';

export type MdViewMode = 'live' | 'split' | 'reading';

export interface VimCustomMapping {
  id?: string;
  mode: string;
  lhs: string;
  rhs: string;
}

export interface MarkdownCustomShortcut {
  id: string;
  action: string;
  shortcut: string;
}

export interface VimConfig {
  enabled: boolean;
  jkEscape: boolean;
  relativeLineNumbers: boolean;
  customMappings?: VimCustomMapping[];
}

export interface VimStatusCallbacks {
  onModeChanged: (mode: string) => void;
  onKeyBufferChanged: (keys: string) => void;
  onStatusFeedback: (msg: string) => void;
}

export interface MdLineNumberChangeCallback {
  (showLineNumbers: boolean, relativeLineNumbers: boolean): void;
}

const RESERVED_SHORTCUTS = new Set([
  'CTRL+C', 'CTRL+V', 'CTRL+X', 'CTRL+Z', 'CTRL+Y', 'CTRL+A', 'CTRL+S', 'CTRL+F',
  'CTRL+K', 'CTRL+E', 'CTRL+J', 'CTRL+P', 'CTRL+R', 'CTRL+SHIFT+A', 'CTRL+SHIFT+V',
  'ALT+F4', 'ESC'
]);

function normalizeShortcutEvent(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('CTRL');
  if (e.altKey) parts.push('ALT');
  if (e.shiftKey) parts.push('SHIFT');
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key.toUpperCase();
  if (!['CONTROL', 'SHIFT', 'ALT', 'META'].includes(k)) parts.push(k);
  return parts.join('+');
}

function normalizeShortcutString(raw: string): string {
  const parts = (raw || '').split('+').map((p) => p.trim().toUpperCase()).filter(Boolean);
  const hasCtrl = parts.includes('CTRL') || parts.includes('CONTROL') || parts.includes('MOD');
  const hasAlt = parts.includes('ALT');
  const hasShift = parts.includes('SHIFT');
  const main = parts.filter((p) => !['CTRL', 'CONTROL', 'MOD', 'ALT', 'SHIFT'].includes(p)).pop() || '';
  const out: string[] = [];
  if (hasCtrl) out.push('CTRL');
  if (hasAlt) out.push('ALT');
  if (hasShift) out.push('SHIFT');
  if (main) out.push(main);
  return out.join('+');
}

class CheckboxWidget extends WidgetType {
  constructor(private readonly checked: boolean, private readonly pos: number) {
    super();
  }
  toDOM(view: EditorView): HTMLElement {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = this.checked;
    cb.style.cursor = 'pointer';
    cb.style.marginRight = '6px';
    cb.addEventListener('change', () => {
      const replacement = cb.checked ? '[x]' : '[ ]';
      view.dispatch({ changes: { from: this.pos, to: this.pos + 3, insert: replacement } });
    });
    return cb;
  }
}

class WikiLinkWidget extends WidgetType {
  constructor(private readonly target: string, private readonly display: string) {
    super();
  }
  toDOM(): HTMLElement {
    const a = document.createElement('span');
    a.className = 'cm-md-wikilink';
    a.textContent = this.display;
    a.title = `点击跳转笔记：${this.target}`;
    a.addEventListener('mousedown', (e) => {
      e.preventDefault();
      hostBridge.postEvent('doc.openWikiLink', {
        targetTitle: this.target,
        openInNewTab: e.ctrlKey || e.metaKey
      });
    });
    return a;
  }
}

class InlineMathWidget extends WidgetType {
  constructor(private readonly expr: string) {
    super();
  }
  toDOM(): HTMLElement {
    const span = document.createElement('span');
    try {
      span.innerHTML = katex.renderToString(this.expr, { displayMode: false, throwOnError: false });
    } catch {
      span.textContent = `$${this.expr}$`;
    }
    return span;
  }
}

class EmojiWidget extends WidgetType {
  constructor(private readonly emoji: string, private readonly code: string) {
    super();
  }
  eq(other: EmojiWidget): boolean {
    return this.emoji === other.emoji && this.code === other.code;
  }
  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-md-emoji';
    span.textContent = this.emoji;
    span.title = `:${this.code}:`;
    return span;
  }
}

class InlineImageWidget extends WidgetType {
  constructor(
    private readonly alt: string,
    private readonly url: string,
    private readonly fromPos: number,
    private readonly toPos: number,
    private readonly isPreviewBelow: boolean
  ) {
    super();
  }

  eq(other: InlineImageWidget): boolean {
    return this.url === other.url && this.fromPos === other.fromPos && this.toPos === other.toPos && this.isPreviewBelow === other.isPreviewBelow;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('span');
    wrap.className = 'cm-img-inline-wrap';
    wrap.contentEditable = 'false';
    if (this.isPreviewBelow) {
      wrap.style.display = 'block';
      wrap.style.marginTop = '6px';
    }

    const img = document.createElement('img');
    const safeImgSrc = sanitizeUrl(this.url, true);
    if (safeImgSrc) {
      img.src = safeImgSrc;
    }
    img.alt = this.alt;
    img.title = '点击图片左半边将光标置于左侧，右半边置于右侧（Backspace 可直接删除）';

    img.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = img.getBoundingClientRect();
      const targetPos = (e.clientX - rect.left) < rect.width / 2 ? this.fromPos : this.toPos;
      const safePos = Math.max(0, Math.min(targetPos, view.state.doc.length));
      view.dispatch({ selection: { anchor: safePos } });
      view.focus();
    });

    const overlay = document.createElement('span');
    overlay.className = 'cm-img-overlay-btns';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = '✎ 光标';
    editBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const safePos = Math.max(0, Math.min(this.toPos, view.state.doc.length));
      view.dispatch({ selection: { anchor: safePos } });
      view.focus();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'del';
    delBtn.textContent = '🗑 删除';
    delBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const safeFrom = Math.max(0, Math.min(this.fromPos, view.state.doc.length));
      const safeTo = Math.max(safeFrom, Math.min(this.toPos, view.state.doc.length));
      view.dispatch({
        changes: { from: safeFrom, to: safeTo, insert: '' },
        selection: { anchor: safeFrom }
      });
      view.focus();
    });

    overlay.appendChild(editBtn);
    overlay.appendChild(delBtn);
    wrap.appendChild(img);
    wrap.appendChild(overlay);
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function createLivePreviewPlugin() {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = this.build(update.view);
        }
      }
      build(view: EditorView): DecorationSet {
        const builder = new RangeSetBuilder<Decoration>();
        const cursorLine = view.state.doc.lineAt(view.state.selection.main.head).number;
        const decos: { from: number; to: number; deco: Decoration }[] = [];

        for (const { from, to } of view.visibleRanges) {
          // 粗略追踪围栏代码块状态，避免在代码块内部误渲染 Markdown 装饰
          let inFence = false;
          const firstVisibleLine = view.state.doc.lineAt(from).number;
          for (let ln = 1; ln < firstVisibleLine; ln++) {
            if (/^\s*(?:`{3,}|~{3,})/.test(view.state.doc.line(ln).text)) inFence = !inFence;
          }

          let pos = from;
          while (pos <= to) {
            const line = view.state.doc.lineAt(pos);
            const text = line.text;
            const isActiveLine = line.number === cursorLine;

            if (/^\s*(?:`{3,}|~{3,})/.test(text)) {
              inFence = !inFence;
              pos = line.to + 1;
              continue;
            }
            if (inFence) {
              pos = line.to + 1;
              continue;
            }

            // Headings H1-H6 + 自定义标题 ID {#custom-id}
            const hm = /^(#{1,6})\s+/.exec(text);
            if (hm) {
              const lvl = hm[1].length;
              decos.push({ from: line.from, to: line.from, deco: Decoration.line({ class: `cm-md-h${lvl}` }) });
              if (!isActiveLine) {
                decos.push({ from: line.from, to: line.from + hm[0].length, deco: Decoration.replace({}) });
              }
              const hidMatch = /\s+(\{#[A-Za-z0-9_\-\u4e00-\u9fff]+\})\s*$/.exec(text);
              if (hidMatch) {
                const hs = line.from + hidMatch.index + hidMatch[0].indexOf('{');
                const he = hs + hidMatch[1].length;
                decos.push({ from: hs, to: he, deco: Decoration.mark({ class: 'cm-md-heading-id' }) });
              }
            }

            // Callout & Blockquote line styling
            if (/^>\s*\[!\w+\]/.test(text)) {
              decos.push({ from: line.from, to: line.from, deco: Decoration.line({ class: 'cm-md-callout-line' }) });
            } else if (/^>\s?/.test(text)) {
              decos.push({ from: line.from, to: line.from, deco: Decoration.line({ class: 'cm-md-blockquote' }) });
            }

            // Definition list line (: definition)
            if (/^:\s+.+/.test(text)) {
              decos.push({ from: line.from, to: line.from, deco: Decoration.line({ class: 'cm-md-deflist' }) });
            }

            // Horizontal rule (--- / *** / ___)
            if (/^(?:---|\*\*\*|___)[ \t]*$/.test(text) && !isActiveLine) {
              decos.push({ from: line.from, to: line.from, deco: Decoration.line({ class: 'cm-md-hr' }) });
            }

            // Footnote definition [^1]: ...
            if (/^\[\^[^\]]+\]:/.test(text)) {
              decos.push({ from: line.from, to: line.from, deco: Decoration.line({ class: 'cm-md-footnote-def' }) });
            }

            // Task checkboxes
            const tm = /^(\s*[-*]\s+)(\[[ xX]\])/.exec(text);
            if (tm && !isActiveLine) {
              const boxStart = line.from + tm[1].length;
              const checked = tm[2].toLowerCase() === '[x]';
              decos.push({
                from: boxStart,
                to: boxStart + 3,
                deco: Decoration.replace({ widget: new CheckboxWidget(checked, boxStart) })
              });
            }

            // Inline images
            const imgRe = /!\[([^\]]*)\]\(([^)\s]+)\)/g;
            let im: RegExpExecArray | null;
            while ((im = imgRe.exec(text)) !== null) {
              const s = line.from + im.index;
              const e = s + im[0].length;
              if (!isActiveLine) {
                decos.push({ from: s, to: e, deco: Decoration.replace({ widget: new InlineImageWidget(im[1], im[2], s, e, false) }) });
              } else {
                decos.push({ from: e, to: e, deco: Decoration.widget({ widget: new InlineImageWidget(im[1], im[2], s, e, true), side: 1 }) });
              }
            }

            // Inline KaTeX math
            if (!isActiveLine) {
              const mathRe = /(?<![\\$])\$([^\n$]+?)\$(?!\$)/g;
              let mm: RegExpExecArray | null;
              while ((mm = mathRe.exec(text)) !== null) {
                const s = line.from + mm.index;
                const e = s + mm[0].length;
                decos.push({ from: s, to: e, deco: Decoration.replace({ widget: new InlineMathWidget(mm[1].trim()) }) });
              }
            }

            // Wikilinks
            const wikiRe = /\[\[([^\]\|#]+)(?:#([^\]\|]+))?(?:\|([^\]]+))?\]\]/g;
            let wm: RegExpExecArray | null;
            while ((wm = wikiRe.exec(text)) !== null) {
              const s = line.from + wm.index;
              const e = s + wm[0].length;
              if (!isActiveLine) {
                decos.push({ from: s, to: e, deco: Decoration.replace({ widget: new WikiLinkWidget(wm[1].trim(), (wm[3] || wm[1]).trim()) }) });
              } else {
                decos.push({ from: s, to: e, deco: Decoration.mark({ class: 'cm-md-wikilink' }) });
              }
            }

            // Markdown Links [text](url) & Bare URLs
            const mdLinkRe = /(?<!!)\[([^\]]+)\]\((https?:\/\/[^)\s]+|#[^)\s]+)\)/g;
            let lm: RegExpExecArray | null;
            while ((lm = mdLinkRe.exec(text)) !== null) {
              const s = line.from + lm.index;
              const e = s + lm[0].length;
              decos.push({ from: s, to: e, deco: Decoration.mark({ class: 'cm-md-link' }) });
            }
            const autoUrlRe = /(?<![(\["'=])(https?:\/\/[^\s<>)\]]+)/g;
            let um: RegExpExecArray | null;
            while ((um = autoUrlRe.exec(text)) !== null) {
              const s = line.from + um.index;
              const e = s + um[0].length;
              decos.push({ from: s, to: e, deco: Decoration.mark({ class: 'cm-md-link' }) });
            }

            // Footnote inline refs [^1]
            const fnRe = /(?<!\\)\[\^([^\]]+)\](?!:)/g;
            let fnm: RegExpExecArray | null;
            while ((fnm = fnRe.exec(text)) !== null) {
              const s = line.from + fnm.index;
              const e = s + fnm[0].length;
              decos.push({ from: s, to: e, deco: Decoration.mark({ class: 'cm-md-footnote' }) });
            }

            // Highlight ==text==
            const hlRe = /(?<!\\)==([^=\n]+)==/g;
            let hlm: RegExpExecArray | null;
            while ((hlm = hlRe.exec(text)) !== null) {
              const s = line.from + hlm.index;
              const e = s + hlm[0].length;
              decos.push({ from: s, to: e, deco: Decoration.mark({ class: 'cm-md-highlight' }) });
              if (!isActiveLine) {
                decos.push({ from: s, to: s + 2, deco: Decoration.replace({}) });
                decos.push({ from: e - 2, to: e, deco: Decoration.replace({}) });
              }
            }

            // Strikethrough ~~text~~
            const strikeRe = /(?<!\\)~~([^~\n]+)~~/g;
            let sm: RegExpExecArray | null;
            while ((sm = strikeRe.exec(text)) !== null) {
              const s = line.from + sm.index;
              const e = s + sm[0].length;
              decos.push({ from: s, to: e, deco: Decoration.mark({ class: 'cm-md-strike' }) });
              if (!isActiveLine) {
                decos.push({ from: s, to: s + 2, deco: Decoration.replace({}) });
                decos.push({ from: e - 2, to: e, deco: Decoration.replace({}) });
              }
            }

            // Bold **text**
            const boldRe = /(?<!\\)\*\*([^*\n]+)\*\*/g;
            let bm: RegExpExecArray | null;
            while ((bm = boldRe.exec(text)) !== null) {
              const s = line.from + bm.index;
              const e = s + bm[0].length;
              decos.push({ from: s, to: e, deco: Decoration.mark({ class: 'cm-md-bold' }) });
              if (!isActiveLine) {
                decos.push({ from: s, to: s + 2, deco: Decoration.replace({}) });
                decos.push({ from: e - 2, to: e, deco: Decoration.replace({}) });
              }
            }

            // Italic *text* (避免误匹配 **粗体** 或转义 \*)
            const italicRe = /(?<![\\*])\*([^*\n]+)\*(?!\*)/g;
            let itm: RegExpExecArray | null;
            while ((itm = italicRe.exec(text)) !== null) {
              const s = line.from + itm.index;
              const e = s + itm[0].length;
              decos.push({ from: s, to: e, deco: Decoration.mark({ class: 'cm-md-italic' }) });
              if (!isActiveLine) {
                decos.push({ from: s, to: s + 1, deco: Decoration.replace({}) });
                decos.push({ from: e - 1, to: e, deco: Decoration.replace({}) });
              }
            }

            // Inline code
            const codeRe = /(?<!\\)`([^`\n]+)`/g;
            let cm: RegExpExecArray | null;
            while ((cm = codeRe.exec(text)) !== null) {
              const s = line.from + cm.index;
              const e = s + cm[0].length;
              decos.push({ from: s, to: e, deco: Decoration.mark({ class: 'cm-md-code' }) });
            }

            // Emoji shortcodes :smile: -> 😄
            if (!isActiveLine) {
              const emojiRe = /:([a-zA-Z0-9_+-]{1,32}):/g;
              let em: RegExpExecArray | null;
              while ((em = emojiRe.exec(text)) !== null) {
                const emoji = lookupEmoji(em[1]);
                if (!emoji) continue;
                const s = line.from + em.index;
                const e = s + em[0].length;
                decos.push({ from: s, to: e, deco: Decoration.replace({ widget: new EmojiWidget(emoji, em[1]) }) });
              }
            }

            // Tags #tag/subtag
            const tagRe = /(?:^|\s)(#[\p{L}\p{N}_][\p{L}\p{N}_/\-]*)/gu;
            let tgm: RegExpExecArray | null;
            while ((tgm = tagRe.exec(text)) !== null) {
              const offset = tgm[0].indexOf('#');
              const s = line.from + tgm.index + offset;
              const e = s + tgm[1].length;
              decos.push({ from: s, to: e, deco: Decoration.mark({ class: 'cm-md-tag' }) });
            }

            pos = line.to + 1;
          }
        }

        decos.sort((a, b) => a.from - b.from || a.to - b.to);
        for (const d of decos) {
          try { builder.add(d.from, d.to, d.deco); } catch { }
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations }
  );
}

/**
 * 双向链接 Markdown 编辑器控制器（基于 CodeMirror 6）：
 * 支持行内实时预览、左右分屏预览、沉浸阅读模式、全局 Vim 引擎、
 * KaTeX 数学公式、Mermaid 流程图、[[双链]] 自动补全及自定义快捷键。
 */
export class MarkdownEditorController {
  private view: EditorView | null = null;
  private liveCompartment = new Compartment();
  private readOnlyCompartment = new Compartment();
  private vimCompartment = new Compartment();
  private gutterCompartment = new Compartment();

  private noteId = '';
  private mode: MdViewMode = 'live';
  private showLineNumbers = false;
  private vimConfig: VimConfig = { enabled: false, jkEscape: true, relativeLineNumbers: false, customMappings: [] };
  private appliedCustomMaps: { lhs: string; mode: string }[] = [];
  private mdShortcutMap = new Map<string, string>();
  private knownTitles: string[] = [];
  private keyBuffer = '';
  private clipboardCache = '';
  private vimExtensionsRegistered = false;
  private readonly contentEmitter = new DeferredNoteEmitter((payload) => {
    hostBridge.postEvent('doc.contentChanged', payload);
  }, 240);
  private splitRenderTimer: number | null = null;
  private statsTimer: number | null = null;
  private suppressEmit = false;

  private readonly mdContainer = document.getElementById('md-container')!;
  private readonly cmHost = document.getElementById('md-cm-host')!;
  private readonly readingScrollEl = document.getElementById('md-reading-view')!;
  private readonly readingWrapEl = document.getElementById('md-reading-wrap')!;
  private readonly readingGutterEl = document.getElementById('md-reading-gutter')!;
  private readonly readingInnerEl = document.getElementById('md-reading-inner')!;
  private readingGutterRaf: number | null = null;
  private readingResizeObserver: ResizeObserver | null = null;
  private readonly toolbarEl = document.getElementById('md-toolbar')!;
  private readonly moreMenuEl = document.getElementById('md-more-menu')!;
  private readonly moreToggleBtn = document.getElementById('btn-md-more')!;
  private readonly propsPanel = document.getElementById('md-properties')!;
  private readonly propsBody = document.getElementById('md-properties-body')!;

  constructor(
    private readonly vimCallbacks: VimStatusCallbacks,
    private readonly onLineNumberChanged?: MdLineNumberChangeCallback
  ) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default' });
    this.registerVimExCommands();
    this.loadDefaultMdShortcuts();
    this.wireToolbar();
    this.wireReadingInteractions();
    this.wireScrollSync();
    this.wireMarkdownShortcuts();
    if (typeof ResizeObserver !== 'undefined') {
      this.readingResizeObserver = new ResizeObserver(() => {
        if (this.showLineNumbers && this.mode === 'reading') {
          this.scheduleReadingGutterRender();
        }
      });
      this.readingResizeObserver.observe(this.readingInnerEl);
    }
  }

  private loadDefaultMdShortcuts(): void {
    this.setMarkdownShortcuts([
      { id: 'md_h1', action: 'h1', shortcut: 'Ctrl+1' },
      { id: 'md_h2', action: 'h2', shortcut: 'Ctrl+2' },
      { id: 'md_h3', action: 'h3', shortcut: 'Ctrl+3' },
      { id: 'md_bold', action: 'bold', shortcut: 'Ctrl+B' },
      { id: 'md_italic', action: 'italic', shortcut: 'Ctrl+I' },
      { id: 'md_strike', action: 'strike', shortcut: 'Ctrl+Shift+X' },
      { id: 'md_highlight', action: 'highlight', shortcut: 'Ctrl+Shift+H' },
      { id: 'md_code', action: 'code', shortcut: 'Ctrl+`' },
      { id: 'md_codeblock', action: 'codeblock', shortcut: 'Ctrl+Shift+C' },
      { id: 'md_quote', action: 'quote', shortcut: 'Ctrl+Shift+Q' },
      { id: 'md_bullet', action: 'bullet', shortcut: 'Ctrl+Shift+U' },
      { id: 'md_ordered', action: 'ordered', shortcut: 'Ctrl+Shift+O' },
      { id: 'md_todo', action: 'todo', shortcut: 'Ctrl+L' },
      { id: 'md_wikilink', action: 'wikilink', shortcut: 'Ctrl+Shift+L' },
      { id: 'md_link', action: 'link', shortcut: 'Ctrl+Alt+K' },
      { id: 'md_table', action: 'table', shortcut: 'Ctrl+Alt+T' },
      { id: 'md_callout', action: 'callout', shortcut: 'Ctrl+Alt+C' },
      { id: 'md_mermaid', action: 'mermaid', shortcut: 'Ctrl+Alt+G' },
      { id: 'md_hr', action: 'hr', shortcut: 'Ctrl+Alt+H' },
      { id: 'md_footnote', action: 'footnote', shortcut: 'Ctrl+Alt+U' },
      { id: 'md_deflist', action: 'deflist', shortcut: 'Ctrl+Alt+D' },
      { id: 'md_headingid', action: 'headingid', shortcut: 'Ctrl+Alt+I' },
      { id: 'md_emoji', action: 'emoji', shortcut: 'Ctrl+Alt+J' },
      { id: 'md_linebreak', action: 'linebreak', shortcut: 'Ctrl+Alt+B' }
    ]);
  }

  setMarkdownShortcuts(items: MarkdownCustomShortcut[]): void {
    this.mdShortcutMap.clear();
    for (const item of items || []) {
      if (!item.action || !item.shortcut) continue;
      const norm = normalizeShortcutString(item.shortcut);
      if (!norm || RESERVED_SHORTCUTS.has(norm)) continue;
      this.mdShortcutMap.set(norm, item.action);
    }
  }

  private wireMarkdownShortcuts(): void {
    this.cmHost.addEventListener('keydown', (e) => {
      if (!this.view) return;
      if (e.isComposing || e.key === 'Process' || e.keyCode === 229) return;

      // 在 Vim 普通/可视模式下，即使中文标点开启，按全角冒号 `：` 也直接打开 Ex 命令行（方便输入 :行号 跳转）
      if (this.vimConfig.enabled && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '：') {
        const cm = getCM(this.view);
        if (cm && !cm.state.vim?.insertMode) {
          e.preventDefault();
          e.stopPropagation();
          Vim.handleKey(cm, ':', 'user');
          return;
        }
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey) return;
      const combo = normalizeShortcutEvent(e);
      if (RESERVED_SHORTCUTS.has(combo)) return; // Never shadow fixed app hotkeys
      const action = this.mdShortcutMap.get(combo);
      if (action) {
        e.preventDefault();
        e.stopPropagation();
        this.execMdAction(action);
      }
    }, true);
  }

  private registerVimExCommands(): void {
    if (this.vimExtensionsRegistered) return;
    this.vimExtensionsRegistered = true;

    // 1. 补全 Vim Cheat Sheet 缺失的高频动作与移动命令：G/gg 视觉行精准跳转、g_, gp/gP, ZZ/ZQ, gt/gT, 折叠 za/zo/zc/zr/zm
    // 覆写 G / gg 使 NG / Ngg 严格按左侧固定视觉行号 1, 2, 3... 跳转，与 :N 保持完全一致
    Vim.defineMotion('mkGotoVisualLine', (cm, _head, motionArgs) => {
      if (!this.view) {
        const fallbackLine = motionArgs.repeatIsExplicit
          ? Math.max(0, Math.min(cm.lastLine(), (motionArgs.repeat || 1) - 1))
          : (motionArgs.forward ? cm.lastLine() : 0);
        return new CodeMirror.Pos(fallbackLine, 0);
      }
      const snap = collectMdVisualLines(this.view);
      if (snap.all.length === 0) return new CodeMirror.Pos(0, 0);
      const targetNo = motionArgs.repeatIsExplicit
        ? Math.max(1, Math.min(snap.all.length, motionArgs.repeat || 1))
        : (motionArgs.forward ? snap.all.length : 1);
      const target = snap.all[targetNo - 1];
      const safePos = Math.max(0, Math.min(target.from, this.view.state.doc.length));
      this.vimCallbacks.onStatusFeedback(`已跳转至第 ${target.visualNo} / ${snap.all.length} 行`);
      if (!target.hasDomRect) {
        // 视口外目标：先由本次 motion 滚入视口，下一测量帧自动精调到目标视觉行首字符
        const viewRef = this.view;
        viewRef.requestMeasure({
          read: (v) => {
            const refreshed = collectMdVisualLines(v);
            if (refreshed.all.length === 0) return null;
            const idx = Math.max(0, Math.min(targetNo - 1, refreshed.all.length - 1));
            return Math.max(0, Math.min(refreshed.all[idx].from, v.state.doc.length));
          },
          write: (refinedPos, v) => {
            if (refinedPos !== null && v.state.selection.main.head !== refinedPos) {
              v.dispatch({
                selection: { anchor: refinedPos },
                effects: EditorView.scrollIntoView(refinedPos, { y: 'center' })
              });
            }
          }
        });
      }
      return cm.posFromIndex(safePos);
    });
    Vim.mapCommand('G', 'motion', 'mkGotoVisualLine', { forward: true, explicitRepeat: true, linewise: true, toJumplist: true }, { context: 'normal' });
    Vim.mapCommand('G', 'motion', 'mkGotoVisualLine', { forward: true, explicitRepeat: true, linewise: true, toJumplist: true }, { context: 'visual' });
    Vim.mapCommand('gg', 'motion', 'mkGotoVisualLine', { forward: false, explicitRepeat: true, linewise: true, toJumplist: true }, { context: 'normal' });
    Vim.mapCommand('gg', 'motion', 'mkGotoVisualLine', { forward: false, explicitRepeat: true, linewise: true, toJumplist: true }, { context: 'visual' });

    Vim.defineMotion('mkLastNonBlank', (cm, head) => {
      const lineText = cm.getLine(head.line) || '';
      const trimmed = lineText.replace(/\s+$/, '');
      const ch = Math.max(0, trimmed.length - 1);
      return new CodeMirror.Pos(head.line, ch);
    });
    Vim.mapCommand('g_', 'motion', 'mkLastNonBlank', { inclusive: true }, { context: 'normal' });
    Vim.mapCommand('g_', 'motion', 'mkLastNonBlank', { inclusive: true }, { context: 'visual' });

    Vim.defineAction('mkPasteMoveAfter', (cm, actionArgs) => {
      const regName = actionArgs.registerName || '"';
      const reg = Vim.getRegisterController().getRegister(regName);
      const raw = reg?.toString() || '';
      if (!raw) return;
      const repeat = Math.max(1, actionArgs.repeat || 1);
      const text = raw.repeat(repeat);
      const cur = cm.getCursor();
      const after = !!actionArgs.after;
      if (reg.linewise) {
        const lineText = cm.getLine(cur.line) || '';
        const insertPos = after ? new CodeMirror.Pos(cur.line, lineText.length) : new CodeMirror.Pos(cur.line, 0);
        const payload = after ? `\n${text.replace(/\n$/, '')}` : `${text.replace(/\n$/, '')}\n`;
        cm.replaceRange(payload, insertPos, insertPos);
        const insertedLines = text.replace(/\n$/, '').split('\n').length;
        const targetLine = Math.min(cm.lastLine(), (after ? cur.line + 1 : cur.line) + insertedLines);
        cm.setCursor(new CodeMirror.Pos(targetLine, 0));
      } else {
        const lineLen = (cm.getLine(cur.line) || '').length;
        const ch = after ? Math.min(cur.ch + 1, lineLen) : cur.ch;
        const pos = new CodeMirror.Pos(cur.line, ch);
        cm.replaceRange(text, pos, pos);
        const endIdx = cm.indexFromPos(pos) + text.length;
        cm.setCursor(cm.posFromIndex(endIdx));
      }
    });
    Vim.mapCommand('gp', 'action', 'mkPasteMoveAfter', { after: true, isEdit: true }, { context: 'normal' });
    Vim.mapCommand('gP', 'action', 'mkPasteMoveAfter', { after: false, isEdit: true }, { context: 'normal' });

    Vim.defineAction('mkSaveAndCloseTab', () => {
      this.flushPendingEmit();
      hostBridge.postEvent('vim.hostAction', { action: 'saveAndCloseTab' });
      this.vimCallbacks.onStatusFeedback('ZZ 已保存并关闭当前标签');
    });
    Vim.defineAction('mkCloseTab', () => {
      hostBridge.postEvent('vim.hostAction', { action: 'closeTab' });
      this.vimCallbacks.onStatusFeedback('ZQ 关闭当前标签');
    });
    Vim.mapCommand('ZZ', 'action', 'mkSaveAndCloseTab', {}, { context: 'normal' });
    Vim.mapCommand('ZQ', 'action', 'mkCloseTab', {}, { context: 'normal' });

    Vim.defineAction('mkNextOrGotoTab', (_cm, actionArgs) => {
      if (actionArgs.repeatIsExplicit && actionArgs.repeat > 0) {
        hostBridge.postEvent('vim.hostAction', { action: 'gotoTab', index: actionArgs.repeat });
      } else {
        hostBridge.postEvent('vim.hostAction', { action: 'nextTab' });
      }
    });
    Vim.defineAction('mkPrevTab', () => {
      hostBridge.postEvent('vim.hostAction', { action: 'prevTab' });
    });
    Vim.mapCommand('gt', 'action', 'mkNextOrGotoTab', {}, { context: 'normal' });
    Vim.mapCommand('gT', 'action', 'mkPrevTab', {}, { context: 'normal' });

    // 代码/标题折叠命令：za / zo / zc / zr / zm
    Vim.defineAction('mkToggleFold', () => { if (this.view) toggleFold(this.view); });
    Vim.defineAction('mkOpenFold', () => { if (this.view) unfoldCode(this.view); });
    Vim.defineAction('mkCloseFold', () => { if (this.view) foldCode(this.view); });
    Vim.defineAction('mkOpenAllFolds', () => { if (this.view) unfoldAll(this.view); });
    Vim.defineAction('mkCloseAllFolds', () => { if (this.view) foldAll(this.view); });
    Vim.mapCommand('za', 'action', 'mkToggleFold', {}, { context: 'normal' });
    Vim.mapCommand('zA', 'action', 'mkToggleFold', {}, { context: 'normal' });
    Vim.mapCommand('zo', 'action', 'mkOpenFold', {}, { context: 'normal' });
    Vim.mapCommand('zO', 'action', 'mkOpenAllFolds', {}, { context: 'normal' });
    Vim.mapCommand('zc', 'action', 'mkCloseFold', {}, { context: 'normal' });
    Vim.mapCommand('zC', 'action', 'mkCloseAllFolds', {}, { context: 'normal' });
    Vim.mapCommand('zr', 'action', 'mkOpenAllFolds', {}, { context: 'normal' });
    Vim.mapCommand('zR', 'action', 'mkOpenAllFolds', {}, { context: 'normal' });
    Vim.mapCommand('zm', 'action', 'mkCloseAllFolds', {}, { context: 'normal' });
    Vim.mapCommand('zM', 'action', 'mkCloseAllFolds', {}, { context: 'normal' });

    // 2. 系统剪贴板寄存器 "+ 与 "* 桥接（'+' 在 codemirror-vim 中已内置，需通过 registerController 安全覆写，切勿调用 defineRegister('+') 以免抛错中断初始化）
    try {
      installClipboardRegisters(
        Vim.getRegisterController() as any,
        () => this.clipboardCache,
        (val) => { this.clipboardCache = val; },
        (val) => { navigator.clipboard?.writeText(val).catch(() => {}); }
      );
    } catch { }

    // 3. 行号选项 :set nu / nonu（固定视觉行号 1, 2, 3...，:set rnu 仅提示不支持且不落盘）
    try {
      Vim.defineOption('number', false, 'boolean', ['nu'], (val) => {
        if (typeof val === 'boolean') {
          this.setLineNumbers(val, false);
          this.onLineNumberChanged?.(val, false);
          this.vimCallbacks.onStatusFeedback(val ? ':set number 已开启固定视觉行号' : ':set nonumber 已关闭文档行号');
        }
        return this.showLineNumbers;
      });
    } catch { }
    try {
      Vim.defineOption('relativenumber', false, 'boolean', ['rnu'], (val) => {
        if (typeof val === 'boolean') {
          const parsed = parseVimSetLineNumberOption(val ? 'rnu' : 'nornu', this.showLineNumbers);
          this.vimCallbacks.onStatusFeedback(parsed.feedback);
        }
        return false;
      });
    } catch { }

    // 4. 完备 Ex 命令（行号视觉跳转、保存、退出、标签页、分屏、帮助、清除高亮、跳转历史）
    try {
      Vim.defineEx('move', 'm', (cm, params) => {
        if (!this.view) return;
        const curPos = cm?.getCursor?.();
        const snap = collectMdVisualLines(this.view);
        const targetVisual = resolveVimTargetVisualLine(
          params.input || '',
          snap.curVisualNo,
          snap.all.length,
          params.line
        );
        const res = jumpToMdVisualLine(this.view, targetVisual);
        try {
          const jl = (cm?.state?.vim as any)?.jumpList;
          if (curPos && jl?.add) {
            jl.add(cm, curPos, cm.getCursor());
          }
        } catch { }
        this.vimCallbacks.onStatusFeedback(`已跳转至第 ${res.lineNo} / ${res.total} 行`);
      });
    } catch { }
    Vim.defineEx('write', 'w', () => {
      this.flushPendingEmit();
      hostBridge.postEvent('doc.forceSaveRequested');
      this.vimCallbacks.onStatusFeedback(':w 已写入并创建本地版本快照');
    });
    Vim.defineEx('wq', 'wq', () => {
      this.flushPendingEmit();
      hostBridge.postEvent('vim.hostAction', { action: 'saveAndCloseTab' });
      this.vimCallbacks.onStatusFeedback(':wq 已保存并关闭当前标签');
    });
    Vim.defineEx('xit', 'x', () => {
      this.flushPendingEmit();
      hostBridge.postEvent('vim.hostAction', { action: 'saveAndCloseTab' });
      this.vimCallbacks.onStatusFeedback(':x 已保存并关闭当前标签');
    });
    Vim.defineEx('quit', 'q', () => {
      hostBridge.postEvent('vim.hostAction', { action: 'closeTab' });
      this.vimCallbacks.onStatusFeedback(':q 关闭当前标签页');
    });
    Vim.defineEx('close', 'clo', () => {
      hostBridge.postEvent('vim.hostAction', { action: 'closeTab' });
      this.vimCallbacks.onStatusFeedback(':close 关闭当前标签页');
    });
    Vim.defineEx('wqall', 'wqa', () => {
      this.flushPendingEmit();
      hostBridge.postEvent('vim.hostAction', { action: 'saveAndCloseAllTabs' });
      this.vimCallbacks.onStatusFeedback(':wqa 已保存并关闭全部标签页');
    });
    Vim.defineEx('qall', 'qa', () => {
      this.flushPendingEmit();
      hostBridge.postEvent('vim.hostAction', { action: 'saveAndCloseAllTabs' });
      this.vimCallbacks.onStatusFeedback(':qa 已关闭全部标签页');
    });
    Vim.defineEx('saveas', 'sav', () => {
      hostBridge.postEvent('vim.hostAction', { action: 'exportNote' });
      this.vimCallbacks.onStatusFeedback(':saveas 打开导出/另存为窗口');
    });
    Vim.defineEx('help', 'h', (_cm, params) => {
      hostBridge.postEvent('vim.hostAction', { action: 'openVimHelp', query: (params.argString || '').trim() });
      this.vimCallbacks.onStatusFeedback(':help 已打开 Vim 快捷键指南');
    });
    Vim.defineEx('tabnew', 'tabnew', (_cm, params) => {
      hostBridge.postEvent('vim.hostAction', { action: 'newTab', title: (params.argString || '').trim() });
      this.vimCallbacks.onStatusFeedback(':tabnew 新建笔记标签');
    });
    Vim.defineEx('edit', 'e', (_cm, params) => {
      hostBridge.postEvent('vim.hostAction', { action: 'newTab', title: (params.argString || '').trim() });
    });
    Vim.defineEx('tabnext', 'tabn', () => hostBridge.postEvent('vim.hostAction', { action: 'nextTab' }));
    Vim.defineEx('tabprevious', 'tabp', () => hostBridge.postEvent('vim.hostAction', { action: 'prevTab' }));
    Vim.defineEx('tabclose', 'tabc', () => hostBridge.postEvent('vim.hostAction', { action: 'closeTab' }));
    Vim.defineEx('tabonly', 'tabo', () => {
      hostBridge.postEvent('vim.hostAction', { action: 'closeOtherTabs' });
      this.vimCallbacks.onStatusFeedback(':tabonly 已关闭其他标签页');
    });
    Vim.defineEx('tabmove', 'tabm', (_cm, params) => {
      const idx = parseInt((params.argString || '0').trim(), 10);
      hostBridge.postEvent('vim.hostAction', { action: 'moveTab', index: Number.isFinite(idx) ? idx : 0 });
    });
    Vim.defineEx('bnext', 'bn', () => hostBridge.postEvent('vim.hostAction', { action: 'nextTab' }));
    Vim.defineEx('bprevious', 'bp', () => hostBridge.postEvent('vim.hostAction', { action: 'prevTab' }));
    Vim.defineEx('bdelete', 'bd', () => hostBridge.postEvent('vim.hostAction', { action: 'closeTab' }));
    Vim.defineEx('buffer', 'b', (_cm, params) => {
      const arg = (params.argString || '').trim();
      if (/^\d+$/.test(arg)) hostBridge.postEvent('vim.hostAction', { action: 'gotoTab', index: parseInt(arg, 10) });
      else if (arg) hostBridge.postEvent('vim.hostAction', { action: 'gotoTabByTitle', title: arg });
    });
    Vim.defineEx('ls', 'ls', () => hostBridge.postEvent('vim.hostAction', { action: 'listTabs' }));
    Vim.defineEx('buffers', 'buffers', () => hostBridge.postEvent('vim.hostAction', { action: 'listTabs' }));
    Vim.defineEx('split', 'sp', () => {
      this.setViewMode(this.mode === 'split' ? 'live' : 'split');
      this.vimCallbacks.onStatusFeedback(this.mode === 'split' ? ':split 已切换至左右分屏预览' : ':split 已返回行内实时预览');
    });
    Vim.defineEx('vsplit', 'vs', () => {
      this.setViewMode(this.mode === 'split' ? 'live' : 'split');
      this.vimCallbacks.onStatusFeedback(this.mode === 'split' ? ':vsplit 已切换至左右分屏预览' : ':vsplit 已返回行内实时预览');
    });
    Vim.defineEx('jumps', 'ju', () => {
      this.vimCallbacks.onStatusFeedback('跳转历史：按 Ctrl+O 返回较早位置 / Ctrl+I 前往较晚位置');
    });
    Vim.defineEx('nohlsearch', 'noh', (cm) => {
      const searchState = cm?.state?.vim?.searchState_;
      if (searchState) {
        const overlay = searchState.getOverlay();
        if (overlay) cm.removeOverlay(overlay);
        searchState.setOverlay(null);
      }
      this.vimCallbacks.onStatusFeedback(':noh 已清除搜索高亮');
    });
  }

  setKnownNoteTitles(titles: string[]): void {
    this.knownTitles = titles;
  }

  /** 设置 Markdown 编辑器的文档行号显示（始终为固定连续视觉行号 1, 2, 3...，永不随光标移动变化）。 */
  setLineNumbers(showLineNumbers: boolean, _relativeLineNumbers = false): void {
    this.showLineNumbers = showLineNumbers;
    this.vimConfig = { ...this.vimConfig, relativeLineNumbers: false };
    if (this.view) {
      this.view.dispatch({
        effects: this.gutterCompartment.reconfigure(this.buildGutterExtension())
      });
    }
    this.updateReadingGutterVisibility();
  }

  private updateReadingGutterVisibility(): void {
    const showInReading = this.showLineNumbers && this.mode === 'reading';
    this.readingScrollEl.classList.toggle('has-line-numbers', showInReading);
    this.readingGutterEl.classList.toggle('hidden', !showInReading);
    if (showInReading) {
      this.scheduleReadingGutterRender();
    } else {
      this.readingGutterEl.innerHTML = '';
    }
  }

  private scheduleReadingGutterRender(): void {
    if (!this.showLineNumbers || this.mode !== 'reading') return;
    if (this.readingGutterRaf !== null) cancelAnimationFrame(this.readingGutterRaf);
    this.readingGutterRaf = requestAnimationFrame(() => {
      this.readingGutterRaf = null;
      this.renderReadingGutterNow();
    });
  }

  private renderReadingGutterNow(): void {
    if (!this.showLineNumbers || this.mode !== 'reading' || this.readingScrollEl.classList.contains('hidden')) return;
    const rows = measureDomVisualRows(this.readingInnerEl);
    const wrapRect = this.readingWrapEl.getBoundingClientRect();
    const frag = document.createDocumentFragment();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const top = r.top - wrapRect.top;
      const h = Math.max(18, r.bottom - r.top);
      const item = document.createElement('div');
      item.className = 'rich-gutter-num';
      item.style.top = `${Math.round(top)}px`;
      item.style.height = `${Math.round(h)}px`;
      item.style.lineHeight = `${Math.round(h)}px`;
      item.textContent = String(i + 1);
      frag.appendChild(item);
    }
    this.readingGutterEl.style.height = `${Math.max(this.readingInnerEl.scrollHeight, this.readingWrapEl.scrollHeight)}px`;
    this.readingGutterEl.innerHTML = '';
    this.readingGutterEl.appendChild(frag);
  }

  setVimConfig(cfg: VimConfig): void {
    this.vimConfig = { ...cfg };
    this.applyCustomVimKeymaps(cfg);

    if (this.view) {
      this.view.dispatch({
        effects: [
          this.vimCompartment.reconfigure(cfg.enabled ? vim({ status: true }) : []),
          this.gutterCompartment.reconfigure(this.buildGutterExtension())
        ]
      });
      this.attachVimModeListener();
      if (cfg.enabled) this.view.focus();
    }
    if (cfg.enabled) {
      this.keyBuffer = '';
      this.vimCallbacks.onModeChanged('normal');
      this.vimCallbacks.onKeyBufferChanged('');
      const customCount = cfg.customMappings?.length ?? 0;
      this.vimCallbacks.onStatusFeedback(
        customCount > 0
          ? `Vim 模式已激活（含 ${customCount} 条自定义映射）· 支持 :行号跳转 / :w / :q / :set nu / :%s / 宏 / 标记`
          : 'Vim 模式已激活 · 支持 :行号跳转 / :w / :q / :set nu / :%s / Visual / 宏 / 标记 / 折叠'
      );
    }
  }

  private applyCustomVimKeymaps(cfg: VimConfig): void {
    for (const prev of this.appliedCustomMaps) {
      try { Vim.unmap(prev.lhs, prev.mode); } catch { }
    }
    this.appliedCustomMaps = [];
    try { Vim.unmap('jk', 'insert'); } catch { }
    try { Vim.unmap('j', 'normal'); } catch { }
    try { Vim.unmap('k', 'normal'); } catch { }

    if (!cfg.enabled) return;

    const customList = cfg.customMappings || [];
    const customNormalLhs = new Set(customList.filter((m) => m.mode === 'normal').map((m) => m.lhs));

    // Smooth visual-line j/k navigation for wrapped Chinese/English paragraphs
    if (!customNormalLhs.has('j')) {
      Vim.map('j', 'gj', 'normal');
      this.appliedCustomMaps.push({ lhs: 'j', mode: 'normal' });
    }
    if (!customNormalLhs.has('k')) {
      Vim.map('k', 'gk', 'normal');
      this.appliedCustomMaps.push({ lhs: 'k', mode: 'normal' });
    }

    const hasCustomEsc = customList.some((m) => m.id === 'vim_esc_jk' || (m.mode === 'insert' && m.rhs === '<Esc>'));
    if (cfg.jkEscape && !hasCustomEsc) {
      Vim.map('jk', '<Esc>', 'insert');
      this.appliedCustomMaps.push({ lhs: 'jk', mode: 'insert' });
    }

    for (const m of customList) {
      if (!m.lhs || !m.rhs || !m.mode) continue;
      if (m.mode !== 'normal' && m.mode !== 'insert' && m.mode !== 'visual') continue;
      if (RESERVED_SHORTCUTS.has(normalizeShortcutString(m.lhs))) continue;
      try {
        Vim.map(m.lhs, m.rhs, m.mode);
        this.appliedCustomMaps.push({ lhs: m.lhs, mode: m.mode });
      } catch { }
    }
  }

  private buildGutterExtension() {
    if (this.showLineNumbers) {
      return createMdVisualLineNumbersExtension();
    }
    return [];
  }

  private readonly vimModeHandler = (ev: { mode: string; subMode?: string }) => {
    const label = ev?.subMode ? `${ev.mode} ${ev.subMode}` : (ev?.mode || 'normal');
    this.keyBuffer = '';
    this.vimCallbacks.onModeChanged(label);
    this.vimCallbacks.onKeyBufferChanged('');
  };

  private readonly vimKeypressHandler = (key: string) => {
    if (!key) return;
    if (key === '<Esc>') this.keyBuffer = '';
    else this.keyBuffer = (this.keyBuffer + key).slice(-12);
    this.vimCallbacks.onKeyBufferChanged(this.keyBuffer);
  };

  private readonly vimCommandDoneHandler = () => {
    this.keyBuffer = '';
    this.vimCallbacks.onKeyBufferChanged('');
  };

  private attachVimModeListener(): void {
    if (!this.view || !this.vimConfig.enabled) return;
    const cm = getCM(this.view);
    if (!cm) return;
    cm.off('vim-mode-change', this.vimModeHandler);
    cm.on('vim-mode-change', this.vimModeHandler);
    cm.off('vim-keypress', this.vimKeypressHandler);
    cm.on('vim-keypress', this.vimKeypressHandler);
    cm.off('vim-command-done', this.vimCommandDoneHandler);
    cm.on('vim-command-done', this.vimCommandDoneHandler);
  }

  load(noteId: string, content: string, readOnly: boolean, mode: MdViewMode = 'live'): void {
    // 切换笔记前先同步刷出旧笔记未发送的防抖正文并取消挂起渲染/统计定时器，杜绝跨笔记覆写（CQR-01）
    this.flushPendingEmit();
    this.cancelAuxTimers();
    this.noteId = noteId;
    this.mode = (mode === 'split' || mode === 'reading') ? mode : 'live';

    const wikiCompletion = (ctx: CompletionContext) => {
      const m = ctx.matchBefore(/\[\[[^\]\n]*/);
      if (!m) return null;
      const q = m.text.slice(2).toLowerCase();
      return {
        from: m.from + 2,
        options: this.knownTitles
          .filter((t) => !q || t.toLowerCase().includes(q))
          .slice(0, 25)
          .map((t) => ({ label: t, apply: `${t}]]`, type: 'text' }))
      };
    };

    const slashCompletion = (ctx: CompletionContext) => {
      const m = ctx.matchBefore(/\/[a-zA-Z\u4e00-\u9fa5]*/);
      if (!m || (m.from > 0 && !/\s/.test(ctx.state.sliceDoc(m.from - 1, m.from)))) return null;
      return {
        from: m.from,
        options: [
          { label: '/h1 一级标题', apply: '# ' },
          { label: '/h2 二级标题', apply: '## ' },
          { label: '/h3 三级标题', apply: '### ' },
          { label: '/code 代码块', apply: '```\n\n```' },
          { label: '/todo 待办复选框', apply: '- [ ] ' },
          { label: '/callout 折叠提示块', apply: '> [!tip] 提示\n> ' },
          { label: '/highlight 荧光高亮', apply: '==高亮文本==' },
          { label: '/link 双向链接', apply: '[[]]' },
          { label: '/table 表格', apply: '| 列1 | 列2 |\n| :--- | :--- |\n|  |  |' },
          { label: '/footnote 脚注 [^1]', apply: '[^1]\n\n[^1]: 脚注说明' },
          { label: '/deflist 定义列表', apply: '术语\n: 术语定义说明' },
          { label: '/headingid 自定义标题 ID', apply: '### 标题文本 {#custom-id}' },
          { label: '/emoji Emoji 表情', apply: ':smile:' },
          { label: '/br 强制换行 <br>', apply: '<br>\n' },
          { label: '/hr 分隔线', apply: '\n---\n' },
          { label: '/math 数学公式', apply: '$$\nE = mc^2\n$$' },
          { label: '/mermaid 流程图', apply: '```mermaid\nflowchart LR\n  A[节点A] --> B[节点B]\n```' },
          { label: '/date 插入今天日期', apply: new Date().toISOString().slice(0, 10) }
        ]
      };
    };

    const emojiCompletion = (ctx: CompletionContext) => {
      const m = ctx.matchBefore(/:[a-zA-Z0-9_+-]{1,24}/);
      if (!m) return null;
      if (m.from > 0 && /[a-zA-Z0-9_:/]/.test(ctx.state.sliceDoc(m.from - 1, m.from))) return null;
      const q = m.text.slice(1).toLowerCase();
      const hits = EMOJI_COMPLETION_LIST.filter((item) => item.shortcode.includes(q)).slice(0, 20);
      if (hits.length === 0) return null;
      return {
        from: m.from,
        options: hits.map((item) => ({
          label: `${item.emoji} :${item.shortcode}:`,
          apply: `:${item.shortcode}:`,
          type: 'text'
        }))
      };
    };

    this.applyCustomVimKeymaps(this.vimConfig);

    const state = EditorState.create({
      doc: content || '',
      extensions: [
        this.vimCompartment.of(this.vimConfig.enabled ? vim({ status: true }) : []),
        this.gutterCompartment.of(this.buildGutterExtension()),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        autocompletion({ override: [wikiCompletion, slashCompletion, emojiCompletion] }),
        EditorView.lineWrapping,
        this.liveCompartment.of(this.mode === 'live' ? createLivePreviewPlugin() : []),
        this.readOnlyCompartment.of(EditorState.readOnly.of(readOnly)),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !this.suppressEmit) {
            const docStr = u.state.doc.toString();
            this.renderPropertiesPanel(docStr);
            this.scheduleEmit(docStr);
            this.scheduleStatsEmit(u.state);
            if (this.mode === 'split') {
              this.scheduleSplitRender(docStr);
            }
          } else if (u.selectionSet) {
            this.scheduleStatsEmit(u.state);
          }
        })
      ]
    });

    if (this.view) {
      this.suppressEmit = true;
      this.view.setState(state);
      this.suppressEmit = false;
    } else {
      this.view = new EditorView({ state, parent: this.cmHost });
      this.wirePasteHandler();
    }

    this.attachVimModeListener();
    this.renderPropertiesPanel(content || '');
    this.setViewMode(this.mode);
    this.scheduleStatsEmit(state);
  }

  private scheduleStatsEmit(state: EditorState): void {
    if (this.statsTimer !== null) window.clearTimeout(this.statsTimer);
    this.statsTimer = window.setTimeout(() => {
      const fullText = state.doc.toString();
      const sel = state.selection.main;
      const selText = sel.to > sel.from ? state.sliceDoc(sel.from, sel.to) : '';
      const stats = computeWordCountStats(fullText, selText);
      hostBridge.postEvent('doc.statsChanged', { noteId: this.noteId, ...stats });
    }, 120);
  }

  setViewMode(mode: MdViewMode): void {
    const safeMode: MdViewMode = (mode === 'split' || mode === 'reading') ? mode : 'live';
    this.mode = safeMode;
    this.toolbarEl.querySelectorAll('.pill').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-md-mode') === safeMode);
    });

    this.mdContainer.classList.toggle('split-layout', safeMode === 'split');

    if (safeMode === 'reading') {
      this.cmHost.classList.add('hidden');
      this.readingScrollEl.classList.remove('hidden');
      this.readingScrollEl.scrollTop = 0;
      void this.renderReadingView(this.getValue());
    } else if (safeMode === 'split') {
      this.cmHost.classList.remove('hidden');
      this.readingScrollEl.classList.remove('hidden');
      this.view?.dispatch({ effects: this.liveCompartment.reconfigure([]) });
      void this.renderReadingView(this.getValue());
    } else {
      this.readingScrollEl.classList.add('hidden');
      this.cmHost.classList.remove('hidden');
      this.view?.dispatch({
        effects: this.liveCompartment.reconfigure(createLivePreviewPlugin())
      });
    }
    this.updateReadingGutterVisibility();
  }

  getValue(): string {
    return this.view ? this.view.state.doc.toString() : '';
  }

  insertText(snippet: string): void {
    if (!this.view) return;
    if (this.mode === 'reading') this.setViewMode('live');
    const sel = this.view.state.selection.main;
    this.view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: snippet },
      selection: { anchor: sel.from + snippet.length }
    });
    this.view.focus();
  }

  wrapSelection(prefix: string, suffix: string, placeholder: string): void {
    if (!this.view) return;
    if (this.mode === 'reading') this.setViewMode('live');
    const sel = this.view.state.selection.main;
    const selected = this.view.state.sliceDoc(sel.from, sel.to);
    if (selected.length > 0) {
      if (selected.startsWith(prefix) && selected.endsWith(suffix) && selected.length >= prefix.length + suffix.length) {
        const unwrapped = selected.slice(prefix.length, selected.length - suffix.length);
        this.view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: unwrapped },
          selection: { anchor: sel.from, head: sel.from + unwrapped.length }
        });
      } else {
        const wrapped = `${prefix}${selected}${suffix}`;
        this.view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: wrapped },
          selection: { anchor: sel.from + prefix.length, head: sel.from + prefix.length + selected.length }
        });
      }
    } else {
      const inserted = `${prefix}${placeholder}${suffix}`;
      this.view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: inserted },
        selection: { anchor: sel.from + prefix.length, head: sel.from + prefix.length + placeholder.length }
      });
    }
    this.view.focus();
  }

  setHeadingLevel(level: 1 | 2 | 3): void {
    if (!this.view) return;
    if (this.mode === 'reading') this.setViewMode('live');
    const line = this.view.state.doc.lineAt(this.view.state.selection.main.head);
    const targetPrefix = '#'.repeat(level) + ' ';
    const existing = /^(#{1,6})\s+/.exec(line.text);
    if (existing) {
      if (existing[0] === targetPrefix) {
        this.view.dispatch({ changes: { from: line.from, to: line.from + existing[0].length, insert: '' } });
      } else {
        this.view.dispatch({ changes: { from: line.from, to: line.from + existing[0].length, insert: targetPrefix } });
      }
    } else {
      this.view.dispatch({ changes: { from: line.from, to: line.from, insert: targetPrefix } });
    }
    this.view.focus();
  }

  prependLinePrefix(prefix: string): void {
    if (!this.view) return;
    if (this.mode === 'reading') this.setViewMode('live');
    const line = this.view.state.doc.lineAt(this.view.state.selection.main.head);
    if (line.text.startsWith(prefix)) {
      this.view.dispatch({ changes: { from: line.from, to: line.from + prefix.length, insert: '' } });
    } else {
      this.view.dispatch({ changes: { from: line.from, to: line.from, insert: prefix } });
    }
    this.view.focus();
  }

  execMdAction(action: string): void {
    if (!this.view) return;
    switch (action) {
      case 'h1': this.setHeadingLevel(1); break;
      case 'h2': this.setHeadingLevel(2); break;
      case 'h3': this.setHeadingLevel(3); break;
      case 'bold': this.wrapSelection('**', '**', '粗体'); break;
      case 'italic': this.wrapSelection('*', '*', '斜体'); break;
      case 'strike': this.wrapSelection('~~', '~~', '删除线'); break;
      case 'highlight': this.wrapSelection('==', '==', '高亮'); break;
      case 'code': this.wrapSelection('`', '`', 'code'); break;
      case 'codeblock': this.wrapSelection('\n```text\n', '\n```\n', '// code'); break;
      case 'quote': this.prependLinePrefix('> '); break;
      case 'bullet': this.prependLinePrefix('- '); break;
      case 'ordered': this.prependLinePrefix('1. '); break;
      case 'todo': this.prependLinePrefix('- [ ] '); break;
      case 'wikilink': this.wrapSelection('[[', ']]', '笔记标题'); break;
      case 'link': this.wrapSelection('[', '](https://)', '链接标题'); break;
      case 'table': this.insertText('\n| 列1 | 列2 |\n| :--- | :--- |\n|  |  |\n'); break;
      case 'callout': this.insertText('\n> [!tip] 提示\n> 内容\n'); break;
      case 'math': this.insertText('\n$$\nE = mc^2\n$$\n'); break;
      case 'mermaid': this.insertText('\n```mermaid\nflowchart LR\n  A[开始] --> B[结束]\n```\n'); break;
      case 'hr': this.insertText('\n---\n'); break;
      case 'footnote': this.insertFootnoteSmart(); break;
      case 'deflist': this.insertText('\n术语名称\n: 定义说明\n'); break;
      case 'headingid': this.insertHeadingIdSmart(); break;
      case 'emoji': this.insertText(':smile:'); break;
      case 'linebreak': this.insertText('<br>\n'); break;
      case 'timestamp': {
        const now = new Date();
        const s = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        this.insertText(s);
        break;
      }
      case 'sortLines': this.transformLines((lines) => [...lines].sort((a, b) => a.localeCompare(b, 'zh-CN'))); break;
      case 'dedupLines': this.transformLines((lines) => {
        const seen = new Set<string>();
        return lines.filter((l) => {
          const k = l.trim();
          if (!k) return true;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      }); break;
      case 'trimWhitespace': this.transformLines((lines) => lines.map((l) => l.replace(/[ \t]+$/g, ''))); break;
    }
  }

  private transformLines(fn: (lines: string[]) => string[]): void {
    if (!this.view) return;
    if (this.mode === 'reading') this.setViewMode('live');
    const sel = this.view.state.selection.main;
    const hasSel = sel.to > sel.from;
    const from = hasSel ? this.view.state.doc.lineAt(sel.from).from : 0;
    const to = hasSel ? this.view.state.doc.lineAt(sel.to).to : this.view.state.doc.length;
    const text = this.view.state.sliceDoc(from, to);
    const out = fn(text.split('\n')).join('\n');
    this.view.dispatch({ changes: { from, to, insert: out } });
    this.view.focus();
  }

  execMdCommand(cmd: string): void {
    if (!this.view) return;
    if (cmd === 'undo') { undo(this.view); this.view.focus(); }
    else if (cmd === 'redo') { redo(this.view); this.view.focus(); }
  }

  insertMedia(url: string, fileName: string, isImage: boolean): void {
    this.insertText(isImage ? `![${fileName}](${url})\n` : `[📎 ${fileName}](${url})\n`);
  }

  scrollToLine(lineNumber: number): void {
    if (!this.view) return;
    const clamped = Math.max(1, Math.min(lineNumber, this.view.state.doc.lines));
    const line = this.view.state.doc.line(clamped);
    this.view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'center' })
    });
    this.view.focus();
  }

  private scheduleSplitRender(md: string): void {
    if (this.splitRenderTimer !== null) window.clearTimeout(this.splitRenderTimer);
    this.splitRenderTimer = window.setTimeout(() => {
      void this.renderReadingView(md);
    }, 140);
  }

  private wireScrollSync(): void {
    this.cmHost.addEventListener('scroll', () => {
      if (this.mode !== 'split') return;
      const scroller = this.cmHost.querySelector('.cm-scroller') as HTMLElement | null;
      if (!scroller) return;
      const maxSrc = scroller.scrollHeight - scroller.clientHeight;
      if (maxSrc <= 0) return;
      const ratio = scroller.scrollTop / maxSrc;
      const maxDst = this.readingScrollEl.scrollHeight - this.readingScrollEl.clientHeight;
      this.readingScrollEl.scrollTop = ratio * Math.max(0, maxDst);
    }, true);
  }

  private renderPropertiesPanel(md: string): void {
    const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
    if (!m) {
      this.propsPanel.classList.add('hidden');
      return;
    }
    this.propsPanel.classList.remove('hidden');
    const lines = m[1].split('\n').filter((l) => l.includes(':'));
    // 使用纯 DOM textContent 构造属性面板，杜绝 Frontmatter 触发 HTML/XSS 注入
    const frag = document.createDocumentFragment();
    for (const l of lines) {
      const idx = l.indexOf(':');
      const k = l.slice(0, idx).trim();
      const v = l.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      const row = document.createElement('span');
      row.className = 'prop-row';
      const keyEl = document.createElement('span');
      keyEl.className = 'prop-key';
      keyEl.textContent = `${k}:`;
      const valEl = document.createElement('span');
      valEl.className = 'prop-val';
      valEl.textContent = v || '—';
      row.append(keyEl, valEl);
      frag.appendChild(row);
    }
    this.propsBody.replaceChildren(frag);
  }

  private insertFootnoteSmart(): void {
    if (!this.view) return;
    if (this.mode === 'reading') this.setViewMode('live');
    const full = this.view.state.doc.toString();
    let nextNum = 1;
    while (full.includes(`[^${nextNum}]`)) nextNum++;
    const sel = this.view.state.selection.main;
    const docLen = this.view.state.doc.length;
    const suffix = `\n\n[^${nextNum}]: 脚注说明`;
    const refTag = `[^${nextNum}]`;
    this.view.dispatch({
      changes: [
        { from: sel.from, to: sel.to, insert: refTag },
        { from: docLen, to: docLen, insert: suffix }
      ],
      selection: { anchor: sel.from + refTag.length }
    });
    this.view.focus();
  }

  private insertHeadingIdSmart(): void {
    if (!this.view) return;
    if (this.mode === 'reading') this.setViewMode('live');
    const line = this.view.state.doc.lineAt(this.view.state.selection.main.head);
    if (/^#{1,6}\s+/.test(line.text)) {
      if (/\{#[^}]+\}\s*$/.test(line.text)) {
        this.view.focus();
        return;
      }
      const add = ' {#custom-id}';
      this.view.dispatch({
        changes: { from: line.to, to: line.to, insert: add },
        selection: { anchor: line.to + 3, head: line.to + add.length - 1 }
      });
    } else {
      this.insertText('### 标题文本 {#custom-id}');
    }
    this.view.focus();
  }

  private async renderReadingView(md: string): Promise<void> {
    let body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
    // 使用本次渲染唯一 nonce 作为占位符前缀，防止正文预埋字面量劫持回填（CQR-11）
    const nonce = Math.random().toString(36).slice(2, 10);

    // 1. 提取 Mermaid 块（先于代码块掩码，保留独立渲染）
    const mermaidBlocks: string[] = [];
    body = body.replace(/```mermaid\r?\n([\s\S]*?)```/g, (_, code) => {
      const idx = mermaidBlocks.length;
      mermaidBlocks.push(code.trim());
      return `@@MK_MERMAID_${nonce}_${idx}@@`;
    });

    // 2. 暂存普通围栏代码块，防止内部语法被扩展预处理误改
    const { masked, blocks: fencedBlocks } = maskFencedCodeBlocks(body);
    body = masked;

    // 3. 块级数学公式与行内数学公式（统一占位，待 HTML 净化后再安全回填以完整保留 KaTeX 输出）
    const mathBlocks: string[] = [];
    body = body.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => {
      const idx = mathBlocks.length;
      try { mathBlocks.push(katex.renderToString(expr.trim(), { displayMode: true, throwOnError: false })); }
      catch { mathBlocks.push(`<pre>${escapeHtml(expr)}</pre>`); }
      return `@@MK_MATHBLOCK_${nonce}_${idx}@@`;
    });

    const mathInlines: string[] = [];
    body = body.replace(/(?<![\\$])\$([^\n$]+?)\$(?!\$)/g, (_, expr) => {
      const idx = mathInlines.length;
      try { mathInlines.push(katex.renderToString(expr.trim(), { displayMode: false, throwOnError: false })); }
      catch { mathInlines.push(escapeHtml(expr)); }
      return `@@MK_MATHINLINE_${nonce}_${idx}@@`;
    });

    // 4. 扩展语法预处理：脚注定义、自定义标题 ID、定义列表、Emoji 短代码与脚注引用
    const { body: withoutFnDefs, definitions: footnoteDefs } = extractFootnotes(body);
    body = preprocessHeadingIds(withoutFnDefs);
    body = preprocessDefinitionLists(body);

    body = body.replace(/\[\[([^\]\|#]+)(?:#([^\]\|]+))?(?:\|([^\]]+))?\]\]/g, (_, target, _head, alias) => {
      const label = (alias || target).trim();
      return `<a class="wikilink" data-target="${escapeHtml(target.trim())}">${escapeHtml(label)}</a>`;
    });

    body = body.replace(/(?<!\\)==([^=\n]+)==/g, '<mark>$1</mark>');

    const inlineExt = preprocessInlineExtensions(body, footnoteDefs);
    body = unmaskFencedCodeBlocks(inlineExt.text, fencedBlocks);

    // 5. CommonMark + GFM 渲染（支持表格、删除线、任务列表、自动链接、转义字符、换行）
    let html = await marked.parse(body, { gfm: true, breaks: true });

    html = html.replace(/<blockquote>\s*<p>\[!(note|tip|info|warning|danger|quote)\]\s*([^\n<]*)([\s\S]*?)<\/blockquote>/gi,
      (_, type, title, rest) => `<div class="callout callout-${type.toLowerCase()}"><div class="callout-title">${escapeHtml(title || type.toUpperCase())}</div><p>${rest}</div>`);

    // 6. 后处理：挂载自定义标题 ID、代码块复制头、文末脚注区
    html = postprocessExtendedHtml(html, footnoteDefs, inlineExt.orderedFootnoteIds);

    // 7. 渲染前严格白名单/黑名单 HTML 净化（阻断外部导入 Markdown 中的原始 HTML XSS 载荷）
    html = sanitizeHtmlForRender(html);

    mathBlocks.forEach((rendered, i) => {
      html = html.replace(`@@MK_MATHBLOCK_${nonce}_${i}@@`, () => rendered);
    });
    mathInlines.forEach((rendered, i) => {
      html = html.replace(`@@MK_MATHINLINE_${nonce}_${i}@@`, () => rendered);
    });

    mermaidBlocks.forEach((_, i) => {
      html = html.replace(`@@MK_MERMAID_${nonce}_${i}@@`, () => `<div class="mermaid-block" data-mermaid-idx="${i}"></div>`);
    });

    this.readingInnerEl.innerHTML = html;

    for (let i = 0; i < mermaidBlocks.length; i++) {
      const holder = this.readingInnerEl.querySelector(`[data-mermaid-idx="${i}"]`);
      if (!holder) continue;
      try {
        const { svg } = await mermaid.render(`mmd_${Date.now()}_${i}`, mermaidBlocks[i]);
        holder.innerHTML = svg;
      } catch {
        const pre = document.createElement('pre');
        pre.textContent = mermaidBlocks[i];
        holder.replaceChildren(pre);
      }
    }
    this.updateReadingGutterVisibility();
  }

  private wireToolbar(): void {
    const handleClick = (e: Event) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      if (btn.id === 'btn-md-more') {
        const isHidden = this.moreMenuEl.classList.toggle('hidden');
        this.moreToggleBtn.classList.toggle('active', !isHidden);
        return;
      }
      const mode = btn.getAttribute('data-md-mode') as MdViewMode | null;
      if (mode) {
        this.setViewMode(mode);
        return;
      }
      const cmd = btn.getAttribute('data-md-cmd');
      if (cmd) {
        this.execMdCommand(cmd);
        return;
      }
      const action = btn.getAttribute('data-md-action');
      if (action) {
        this.execMdAction(action);
      }
    };

    this.toolbarEl.addEventListener('click', handleClick);
    this.moreMenuEl.addEventListener('click', handleClick);

    const togglePropsBtn = document.getElementById('btn-toggle-props');
    togglePropsBtn?.addEventListener('click', () => {
      const hidden = this.propsBody.classList.toggle('hidden');
      togglePropsBtn.textContent = hidden ? '▼' : '▲';
    });
  }

  private wireReadingInteractions(): void {
    this.readingInnerEl.addEventListener('click', (e) => {
      const targetEl = e.target as HTMLElement;

      // 1. 代码块一键复制按钮
      const copyBtn = targetEl.closest<HTMLButtonElement>('.md-code-copy-btn');
      if (copyBtn) {
        e.preventDefault();
        const codeEl = copyBtn.closest('.md-code-wrap')?.querySelector('pre code');
        const txt = codeEl?.textContent || '';
        if (txt) {
          navigator.clipboard?.writeText(txt).then(() => {
            copyBtn.textContent = '✓ 已复制';
            window.setTimeout(() => { copyBtn.textContent = '复制'; }, 1400);
          }).catch(() => {});
        }
        return;
      }

      // 2. 双向链接跳转
      const wikiLink = targetEl.closest('a.wikilink');
      if (wikiLink) {
        e.preventDefault();
        const target = wikiLink.getAttribute('data-target');
        if (target) {
          hostBridge.postEvent('doc.openWikiLink', {
            targetTitle: target,
            openInNewTab: e.ctrlKey || e.metaKey
          });
        }
        return;
      }

      // 3. 脚注与自定义标题 ID 页内锚点平滑跳转
      const anchor = targetEl.closest<HTMLAnchorElement>('a[href^="#"]');
      if (anchor) {
        e.preventDefault();
        const jumpId = anchor.getAttribute('data-fn-jump') || decodeURIComponent((anchor.getAttribute('href') || '').slice(1));
        if (jumpId) {
          const dest = this.readingInnerEl.querySelector<HTMLElement>(`[id="${CSS.escape(jumpId)}"]`);
          if (dest) {
            dest.scrollIntoView({ behavior: 'smooth', block: 'center' });
            dest.classList.add('md-anchor-flash');
            window.setTimeout(() => dest.classList.remove('md-anchor-flash'), 1200);
          }
        }
      }
    });
  }

  /**
   * Smart Windows Clipboard paste handler for Markdown:
   * - Images -> encrypted directly into SQLCipher DB
   * - Text -> preserves exact Markdown or plain text cleanly (normalizing CRLF -> LF)
   */
  private wirePasteHandler(): void {
    this.cmHost.addEventListener('paste', (e) => {
      const cd = e.clipboardData;
      if (!cd) return;

      for (const item of cd.items) {
        if (item.type.startsWith('image/')) {
          e.preventDefault();
          const file = item.getAsFile();
          if (!file) continue;
          const reader = new FileReader();
          reader.onload = () => {
            const base64 = String(reader.result).split(',')[1] || '';
            hostBridge.postEvent('doc.savePastedAsset', {
              noteId: this.noteId,
              fileName: `paste_${Date.now()}.png`,
              mimeType: file.type,
              base64Data: base64
            });
          };
          reader.readAsDataURL(file);
          return;
        }
      }

      const plain = cd.getData('text/plain');
      if (plain && this.view) {
        e.preventDefault();
        const normalized = plain.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        const sel = this.view.state.selection.main;
        this.view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: normalized },
          selection: { anchor: sel.from + normalized.length }
        });
      }
    }, true);
  }

  /**
   * 响应宿主 `editor.focus` 指令安全聚焦 Markdown 编辑器（ADR-002）：
   * 仅在非阅读视图、编辑器存在、非中文 IME 组字态且焦点不在内部查找/命令行输入框时聚焦，避免抢焦或打断输入法。
   */
  focus(): void {
    if (this.mode === 'reading' || !this.view) return;
    if (this.view.composing) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'SELECT' || active.classList.contains('cm-textfield'))) {
      return;
    }
    this.view.focus();
  }

  /** 立即同步派发尚未落盘的防抖编辑（用于切笔记、`:w`/`:wq`、`Ctrl+S` 与锁屏前）。 */
  flushPendingEmit(): void {
    this.contentEmitter.flush();
  }

  /**
   * 锁屏/清空态彻底清理 Markdown 编辑器状态、阅读 DOM、属性面板与内存剪贴板缓存（CQR-02）。
   */
  clear(): void {
    this.flushPendingEmit();
    this.cancelAuxTimers();
    this.noteId = '';
    this.clipboardCache = '';
    this.keyBuffer = '';
    if (this.view) {
      this.suppressEmit = true;
      this.view.setState(EditorState.create({ doc: '' }));
      this.suppressEmit = false;
    }
    this.readingInnerEl.innerHTML = '';
    this.readingGutterEl.innerHTML = '';
    this.propsBody.innerHTML = '';
    this.propsPanel.classList.add('hidden');
  }

  private cancelAuxTimers(): void {
    if (this.splitRenderTimer !== null) {
      window.clearTimeout(this.splitRenderTimer);
      this.splitRenderTimer = null;
    }
    if (this.statsTimer !== null) {
      window.clearTimeout(this.statsTimer);
      this.statsTimer = null;
    }
    if (this.readingGutterRaf !== null) {
      cancelAnimationFrame(this.readingGutterRaf);
      this.readingGutterRaf = null;
    }
  }

  private scheduleEmit(markdownText: string): void {
    this.contentEmitter.schedule(this.noteId, markdownText, markdownText);
  }
}
