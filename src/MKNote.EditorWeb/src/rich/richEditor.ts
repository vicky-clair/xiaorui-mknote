import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import TextAlign from '@tiptap/extension-text-align';
import { hostBridge } from '../bridge/hostBridge';
import { computeWordCountStats } from '../utils/wordCount';
import { escapeHtml, sanitizeHtmlForRender, sanitizeUrl } from '../utils/htmlSanitizer';
import { DeferredNoteEmitter } from '../utils/vimHelpers';
import type { VimStatusCallbacks } from '../markdown/markdownEditor';
import { RichLineNumberGutter } from './richLineNumbers';
import { RichVimEngine } from './richVimEngine';

/**
 * 扩展 TipTap TextStyle，支持富文本选区的行内字体（fontFamily）与字号（fontSize）设置。
 */
const ExtendedTextStyle = TextStyle.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      fontFamily: {
        default: null,
        parseHTML: (element: HTMLElement) => element.style.fontFamily || null,
        renderHTML: (attributes: Record<string, any>) =>
          attributes.fontFamily ? { style: `font-family: ${attributes.fontFamily}` } : {}
      },
      fontSize: {
        default: null,
        parseHTML: (element: HTMLElement) => element.style.fontSize || null,
        renderHTML: (attributes: Record<string, any>) =>
          attributes.fontSize ? { style: `font-size: ${attributes.fontSize}` } : {}
      }
    };
  }
});

export interface EditorFontChangeCallback {
  (fontFamily?: string, fontSize?: number): void;
}

export interface LineNumberChangeCallback {
  (showLineNumbers: boolean, relativeLineNumbers: boolean): void;
}

/**
 * 富文本编辑器控制器（基于 TipTap 2 / ProseMirror）：
 * 支持系统字体与字号局部/全局设置、待办复选框自动规范化与交互、图片左右光标辅助条、
 * 固定文档视觉行号槽、表格编辑、查找替换、行级文本处理、以及完整 Vim 引擎。
 */
export class RichTextEditorController {
  private editor: Editor | null = null;
  private noteId = '';
  private showLineNumbers = false;
  private readonly contentEmitter = new DeferredNoteEmitter((payload) => {
    hostBridge.postEvent('doc.contentChanged', payload);
  }, 240);
  private statsTimer: number | null = null;
  private suppressEmit = false;

  private readonly containerEl = document.getElementById('rich-container')!;
  private readonly wrapEl = document.getElementById('rich-editor-wrap')!;
  private readonly gutterEl = document.getElementById('rich-line-gutter')!;
  private readonly hostEl = document.getElementById('rich-editor')!;
  private readonly toolbarEl = document.getElementById('rich-toolbar')!;
  private readonly moreMenuEl = document.getElementById('rich-more-menu')!;
  private readonly moreToggleBtn = document.getElementById('btn-rich-more')!;
  private readonly findBarEl = document.getElementById('rich-find-bar')!;
  private readonly findInput = document.getElementById('rich-find-input') as HTMLInputElement;
  private readonly replaceInput = document.getElementById('rich-replace-input') as HTMLInputElement;
  private readonly findStatus = document.getElementById('rich-find-status')!;
  private readonly cmdInput = document.getElementById('vim-cmdline-input') as HTMLInputElement;
  private readonly lineGutter: RichLineNumberGutter;
  private readonly vimEngine: RichVimEngine;
  private imgActionBar: HTMLDivElement | null = null;
  private activeImgPos: number | null = null;

  private defaultFontPrimary = 'Microsoft YaHei UI';
  private defaultFontSize = 15;

  constructor(
    vimCallbacks: VimStatusCallbacks,
    private readonly onDefaultFontChanged?: EditorFontChangeCallback,
    private readonly onLineNumberChanged?: LineNumberChangeCallback
  ) {
    this.lineGutter = new RichLineNumberGutter(this.containerEl, this.wrapEl, this.gutterEl, this.hostEl);
    this.vimEngine = new RichVimEngine(
      () => this.editor,
      this.hostEl,
      this.containerEl,
      this.cmdInput,
      vimCallbacks,
      {
        getShowLineNumbers: () => this.showLineNumbers,
        getRelativeLineNumbers: () => false,
        setLineNumbers: (show, _relative, notifyHost) => {
          this.setLineNumbers(show, false);
          if (notifyHost) this.onLineNumberChanged?.(show, false);
        }
      },
      () => this.flushPendingEmit()
    );
    this.wireToolbar();
    this.wireFindReplaceBar();
    this.wirePasteHandler();
    this.createImageActionBar();
  }

  /** 同步记录当前编辑器默认字体与字号，供工具栏下拉框在无行内覆盖时展示。 */
  setDefaultFontState(primaryFont: string, fontSize: number): void {
    if (primaryFont) this.defaultFontPrimary = primaryFont;
    if (fontSize > 0) this.defaultFontSize = fontSize;
    if (this.editor) this.lineGutter.scheduleRender(this.editor);
  }

  /** 设置富文本编辑器的文档行号显示（始终为固定连续行号 1, 2, 3...，永不随光标变化）。 */
  setLineNumbers(showLineNumbers: boolean, _relativeLineNumbers = false): void {
    this.showLineNumbers = showLineNumbers;
    this.lineGutter.setConfig(this.showLineNumbers, false, this.editor);
  }

  setVimConfig(
    enabled: boolean,
    jkEscape: boolean,
    _relativeLineNumbers: boolean,
    customMappings?: { id?: string; mode: string; lhs: string; rhs: string }[]
  ): void {
    this.vimEngine.setConfig(enabled, jkEscape, customMappings);
    this.setLineNumbers(this.showLineNumbers, false);
  }

  private ensureEditor(): Editor {
    if (this.editor) return this.editor;
    this.editor = new Editor({
      element: this.hostEl,
      extensions: [
        StarterKit,
        Underline,
        ExtendedTextStyle,
        Color,
        Highlight.configure({ multicolor: true }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        TaskList,
        TaskItem.configure({ nested: true }),
        Image.configure({ inline: true, allowBase64: true }),
        Link.configure({ openOnClick: false }),
        TextAlign.configure({ types: ['heading', 'paragraph'] }),
        Placeholder.configure({ placeholder: '开始输入笔记内容...' })
      ],
      content: '',
      onUpdate: ({ editor }) => {
        if (this.suppressEmit) return;
        this.hideImageActionBar();
        const plain = editor.getText({ blockSeparator: '\n' });
        this.scheduleEmit(editor.getHTML(), plain);
        this.scheduleStatsEmit(editor);
        this.lineGutter.scheduleRender(editor);
      },
      onSelectionUpdate: ({ editor }) => {
        this.checkSelectedImage(editor);
        this.syncToolbarActiveStates(editor);
        this.scheduleStatsEmit(editor);
        this.lineGutter.updateActiveHighlight(editor);
      }
    });
    return this.editor;
  }

  private scheduleStatsEmit(editor: Editor): void {
    if (this.statsTimer !== null) window.clearTimeout(this.statsTimer);
    this.statsTimer = window.setTimeout(() => {
      const fullText = editor.getText({ blockSeparator: '\n' });
      const { from, to } = editor.state.selection;
      const selText = to > from ? editor.state.doc.textBetween(from, to, '\n') : '';
      const stats = computeWordCountStats(fullText, selText);
      hostBridge.postEvent('doc.statsChanged', { noteId: this.noteId, ...stats });
    }, 120);
  }

  private syncToolbarActiveStates(editor: Editor): void {
    const toggle = (cmd: string, active: boolean) => {
      this.toolbarEl.querySelector(`button[data-cmd="${cmd}"]`)?.classList.toggle('active', active);
    };
    toggle('bold', editor.isActive('bold'));
    toggle('italic', editor.isActive('italic'));
    toggle('underline', editor.isActive('underline'));
    toggle('strike', editor.isActive('strike'));
    toggle('bulletList', editor.isActive('bulletList'));
    toggle('orderedList', editor.isActive('orderedList'));
    toggle('taskList', editor.isActive('taskList'));
    toggle('blockquote', editor.isActive('blockquote'));
    toggle('codeBlock', editor.isActive('codeBlock'));

    const headingSel = document.getElementById('rich-heading') as HTMLSelectElement | null;
    if (headingSel) {
      if (editor.isActive('heading', { level: 1 })) headingSel.value = '1';
      else if (editor.isActive('heading', { level: 2 })) headingSel.value = '2';
      else if (editor.isActive('heading', { level: 3 })) headingSel.value = '3';
      else headingSel.value = 'p';
    }

    const tsAttrs = editor.getAttributes('textStyle') || {};
    const fontSel = document.getElementById('rich-font-family') as HTMLSelectElement | null;
    if (fontSel) {
      const activePrimary = tsAttrs.fontFamily
        ? String(tsAttrs.fontFamily).split(',')[0].trim().replace(/^["']|["']$/g, '')
        : this.defaultFontPrimary;
      if (Array.from(fontSel.options).some((o) => o.value === activePrimary)) {
        fontSel.value = activePrimary;
      }
    }

    const sizeSel = document.getElementById('rich-font-size') as HTMLSelectElement | null;
    if (sizeSel) {
      const parsedSize = tsAttrs.fontSize ? parseInt(String(tsAttrs.fontSize), 10) : this.defaultFontSize;
      const targetVal = String(Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : this.defaultFontSize);
      if (Array.from(sizeSel.options).some((o) => o.value === targetVal)) {
        sizeSel.value = targetVal;
      }
    }
  }

  private createImageActionBar(): void {
    const bar = document.createElement('div');
    bar.className = 'rich-img-actions hidden';
    bar.innerHTML = `
      <button type="button" data-img-act="left" data-i18n="ed_img_left">← 光标置左</button>
      <button type="button" data-img-act="right" data-i18n="ed_img_right">光标置右 →</button>
      <button type="button" class="danger" data-img-act="delete" data-i18n="ed_img_delete">🗑 删除图片</button>
    `;
    bar.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn || !this.editor || this.activeImgPos === null) return;
      const act = btn.getAttribute('data-img-act');
      const pos = this.activeImgPos;
      if (act === 'left') {
        this.editor.chain().focus().setTextSelection(pos).run();
        this.hideImageActionBar();
      } else if (act === 'right') {
        this.editor.chain().focus().setTextSelection(Math.min(pos + 1, this.editor.state.doc.content.size)).run();
        this.hideImageActionBar();
      } else if (act === 'delete') {
        this.editor.chain().focus().deleteRange({ from: pos, to: pos + 1 }).run();
        this.hideImageActionBar();
      }
    });
    document.body.appendChild(bar);
    this.imgActionBar = bar;

    this.hostEl.addEventListener('click', (e) => {
      const img = (e.target as HTMLElement).closest('img');
      if (!img || !this.editor) {
        this.hideImageActionBar();
        return;
      }
      const pos = this.editor.view.posAtDOM(img, 0);
      if (pos >= 0) {
        this.activeImgPos = pos;
        this.showImageActionBarNear(img);
      }
    });
  }

  private checkSelectedImage(editor: Editor): void {
    const sel: any = editor.state.selection;
    if (sel?.node?.type?.name === 'image') {
      this.activeImgPos = sel.from;
      const dom = editor.view.nodeDOM(sel.from) as HTMLElement | null;
      if (dom) this.showImageActionBarNear(dom);
      return;
    }
    this.hideImageActionBar();
  }

  private showImageActionBarNear(el: HTMLElement): void {
    if (!this.imgActionBar) return;
    const rect = el.getBoundingClientRect();
    this.imgActionBar.style.left = `${Math.max(12, rect.left)}px`;
    this.imgActionBar.style.top = `${Math.max(48, rect.top - 36)}px`;
    this.imgActionBar.classList.remove('hidden');
  }

  private hideImageActionBar(): void {
    this.activeImgPos = null;
    this.imgActionBar?.classList.add('hidden');
  }

  load(noteId: string, html: string, readOnly: boolean): void {
    // 切换笔记前同步刷出旧笔记防抖正文并取消挂起统计定时器，杜绝跨笔记覆写（CQR-01）
    this.flushPendingEmit();
    if (this.statsTimer !== null) {
      window.clearTimeout(this.statsTimer);
      this.statsTimer = null;
    }
    this.noteId = noteId;
    this.hideImageActionBar();
    this.findBarEl.classList.add('hidden');

    const ed = this.ensureEditor();
    this.suppressEmit = true;
    ed.setEditable(!readOnly);
    ed.commands.setContent(this.normalizeTodoHtml(html || ''), false);
    if (ed.state.doc.content.size > 1) {
      ed.commands.setTextSelection(1);
    }
    this.suppressEmit = false;
    this.vimEngine.onDocumentLoaded();
    this.setLineNumbers(this.showLineNumbers, false);
    this.scheduleStatsEmit(ed);
  }

  /**
   * 规范化外部导入或粘贴的 HTML 待办复选框，将其统一转换为 TipTap 2 可交互渲染的
   * <ul data-type="taskList"><li data-type="taskItem" data-checked="true|false"> 结构，
   * 兼容原生 <input type="checkbox">、role="checkbox" 以及 <br> 分隔的多行待办。
   */
  private normalizeTodoHtml(rawHtml: string): string {
    if (!rawHtml) return '';
    // 先净化外部导入/粘贴的原始 HTML，并经惰性 DOMParser 解析防止触发 <img onerror=...> 等内联事件
    const safeHtml = sanitizeHtmlForRender(rawHtml);
    if (!/checkbox|data-checked|aria-checked|-checked\s*:/i.test(safeHtml)) return safeHtml;

    const parsedDoc = new DOMParser().parseFromString(safeHtml, 'text/html');
    const root = parsedDoc.body;

    const isCheckedControl = (el: Element): boolean => {
      if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'checkbox') {
        if (el.checked) return true;
        const attr = el.getAttribute('checked');
        if (attr !== null && !/^(false|0)$/i.test(attr.trim())) return true;
      }
      const aria = el.getAttribute('aria-checked');
      if (aria && /^true$/i.test(aria.trim())) return true;
      const dataChecked = el.getAttribute('data-checked');
      if (dataChecked && /^true$/i.test(dataChecked.trim())) return true;
      return false;
    };

    const findLeadingCheckbox = (container: Element): { control: Element; removeNode: Element; checked: boolean } | null => {
      for (const child of Array.from(container.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
          if ((child.nodeValue || '').trim().length > 0) return null;
          continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE) continue;
        const el = child as Element;
        if (el.matches('input[type="checkbox"], [role="checkbox"]')) {
          return { control: el, removeNode: el, checked: isCheckedControl(el) };
        }
        if (el.tagName === 'LABEL' || el.tagName === 'SPAN') {
          const nested = el.querySelector('input[type="checkbox"], [role="checkbox"]');
          if (nested && (el.textContent || '').trim() === '') {
            return { control: nested, removeNode: el, checked: isCheckedControl(nested) };
          }
          if (nested) {
            return { control: nested, removeNode: nested, checked: isCheckedControl(nested) };
          }
        }
        return null;
      }
      return null;
    };

    // 1. 处理标准 <ul>/<ol> 中带复选框或 checked 属性/样式的 <li>
    root.querySelectorAll('li').forEach((li) => {
      if (li.getAttribute('data-type') === 'taskItem') {
        li.parentElement?.setAttribute('data-type', 'taskList');
        return;
      }
      const lead = findLeadingCheckbox(li);
      const styleAttr = li.getAttribute('style') || '';
      const styleCheckedMatch = /-checked\s*:\s*(true|false)/i.exec(styleAttr);
      const attrChecked = li.getAttribute('data-checked') ?? li.getAttribute('aria-checked');
      if (!lead && !styleCheckedMatch && attrChecked === null) return;

      let checked = false;
      if (lead) {
        checked = lead.checked;
        lead.removeNode.remove();
      } else if (styleCheckedMatch) {
        checked = styleCheckedMatch[1].toLowerCase() === 'true';
      } else if (attrChecked !== null) {
        checked = /^true$/i.test(attrChecked.trim());
      }

      li.setAttribute('data-type', 'taskItem');
      li.setAttribute('data-checked', checked ? 'true' : 'false');
      if (!li.querySelector(':scope > p')) {
        const p = document.createElement('p');
        while (li.firstChild) p.appendChild(li.firstChild);
        li.appendChild(p);
      }
      if (li.parentElement && (li.parentElement.tagName === 'UL' || li.parentElement.tagName === 'OL')) {
        li.parentElement.setAttribute('data-type', 'taskList');
      }
    });

    // 2. 处理 <div> / <p> 中的块级待办（含内部用 <br> 分行的连续待办）
    const convertContainerBlocks = (parent: Element): void => {
      const children = Array.from(parent.children);
      let activeTaskList: HTMLUListElement | null = null;

      for (const child of children) {
        if (child.getAttribute('data-type') === 'taskList') {
          activeTaskList = child as HTMLUListElement;
          continue;
        }
        if (child.tagName === 'DIV' || child.tagName === 'P') {
          const directCheckboxes = child.querySelectorAll('input[type="checkbox"], [role="checkbox"]');
          if (directCheckboxes.length > 0 && child.querySelector('br')) {
            // 将 <br> 分隔的待办拆分为独立片段逐行转换
            const lines: Node[][] = [[]];
            for (const n of Array.from(child.childNodes)) {
              if (n.nodeType === Node.ELEMENT_NODE && (n as Element).tagName === 'BR') {
                lines.push([]);
              } else {
                lines[lines.length - 1].push(n);
              }
            }
            const frag = document.createDocumentFragment();
            let lineList: HTMLUListElement | null = null;
            for (const lineNodes of lines) {
              const tmp = document.createElement('div');
              lineNodes.forEach((n) => tmp.appendChild(n));
              const lead = findLeadingCheckbox(tmp);
              if (lead) {
                lead.removeNode.remove();
                if (!lineList) {
                  lineList = document.createElement('ul');
                  lineList.setAttribute('data-type', 'taskList');
                  frag.appendChild(lineList);
                }
                const li = document.createElement('li');
                li.setAttribute('data-type', 'taskItem');
                li.setAttribute('data-checked', lead.checked ? 'true' : 'false');
                const p = document.createElement('p');
                while (tmp.firstChild) p.appendChild(tmp.firstChild);
                li.appendChild(p);
                lineList.appendChild(li);
              } else if (tmp.innerHTML.trim().length > 0) {
                lineList = null;
                const p = document.createElement('p');
                while (tmp.firstChild) p.appendChild(tmp.firstChild);
                frag.appendChild(p);
              }
            }
            child.replaceWith(frag);
            activeTaskList = null;
            continue;
          }

          const lead = findLeadingCheckbox(child);
          if (lead) {
            lead.removeNode.remove();
            if (!activeTaskList) {
              activeTaskList = document.createElement('ul');
              activeTaskList.setAttribute('data-type', 'taskList');
              parent.insertBefore(activeTaskList, child);
            }
            const li = document.createElement('li');
            li.setAttribute('data-type', 'taskItem');
            li.setAttribute('data-checked', lead.checked ? 'true' : 'false');
            const p = document.createElement('p');
            while (child.firstChild) p.appendChild(child.firstChild);
            li.appendChild(p);
            activeTaskList.appendChild(li);
            child.remove();
            continue;
          }

          activeTaskList = null;
          convertContainerBlocks(child);
        } else {
          activeTaskList = null;
        }
      }
    };
    convertContainerBlocks(root);

    // 3. 兜底：保留剩余行内复选框为可视 ☑ / ☐ 图标，防止被编辑器丢弃
    root.querySelectorAll('input[type="checkbox"]').forEach((inp) => {
      if (inp.closest('li[data-type="taskItem"] > label')) return;
      const checked = isCheckedControl(inp);
      inp.replaceWith(document.createTextNode(checked ? '☑ ' : '☐ '));
    });

    return root.innerHTML;
  }

  insertMedia(url: string, fileName: string, isImage: boolean): void {
    const ed = this.ensureEditor();
    const safeUrl = sanitizeUrl(url, isImage);
    if (!safeUrl) return;
    if (isImage) {
      ed.chain().focus().setImage({ src: safeUrl, alt: fileName }).insertContent(' ').run();
    } else {
      ed.chain().focus().insertContent(`<a href="${escapeHtml(safeUrl)}" target="_blank">📎 ${escapeHtml(fileName)}</a> `).run();
    }
  }

  execCommand(cmd: string, args?: any): void {
    const ed = this.ensureEditor();
    switch (cmd) {
      case 'undo': ed.chain().focus().undo().run(); break;
      case 'redo': ed.chain().focus().redo().run(); break;
      case 'bold': ed.chain().focus().toggleBold().run(); break;
      case 'italic': ed.chain().focus().toggleItalic().run(); break;
      case 'underline': ed.chain().focus().toggleUnderline().run(); break;
      case 'strike': ed.chain().focus().toggleStrike().run(); break;
      case 'bulletList': ed.chain().focus().toggleBulletList().run(); break;
      case 'orderedList': ed.chain().focus().toggleOrderedList().run(); break;
      case 'taskList': ed.chain().focus().toggleTaskList().run(); break;
      case 'blockquote': ed.chain().focus().toggleBlockquote().run(); break;
      case 'codeBlock': ed.chain().focus().toggleCodeBlock().run(); break;
      case 'table': ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); break;
      case 'addRow': ed.chain().focus().addRowAfter().run(); break;
      case 'addCol': ed.chain().focus().addColumnAfter().run(); break;
      case 'delTable': ed.chain().focus().deleteTable().run(); break;
      case 'alignLeft': ed.chain().focus().setTextAlign('left').run(); break;
      case 'alignCenter': ed.chain().focus().setTextAlign('center').run(); break;
      case 'alignRight': ed.chain().focus().setTextAlign('right').run(); break;
      case 'toggleFindBar':
        this.findBarEl.classList.toggle('hidden');
        if (!this.findBarEl.classList.contains('hidden')) {
          this.findInput.focus();
          this.findInput.select();
        }
        break;
      case 'insertDate': {
        const now = new Date();
        const s = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        ed.chain().focus().insertContent(s).run();
        break;
      }
      // 高效行级文本处理工具（排序 / 去重 / 去行尾空格 / 大小写转换）
      case 'sortLines': {
        const lines = ed.getText({ blockSeparator: '\n' }).split('\n').sort((a, b) => a.localeCompare(b, 'zh-CN'));
        ed.commands.setContent(lines.map((l) => `<p>${escapeHtml(l)}</p>`).join(''), true);
        break;
      }
      case 'dedupLines': {
        const seen = new Set<string>();
        const lines = ed.getText({ blockSeparator: '\n' }).split('\n').filter((l) => {
          const k = l.trim();
          if (!k) return true;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        ed.commands.setContent(lines.map((l) => `<p>${escapeHtml(l)}</p>`).join(''), true);
        break;
      }
      case 'trimWhitespace': {
        const lines = ed.getText({ blockSeparator: '\n' }).split('\n').map((l) => l.replace(/[ \t]+$/g, ''));
        ed.commands.setContent(lines.map((l) => `<p>${escapeHtml(l)}</p>`).join(''), true);
        break;
      }
      case 'toggleCase': {
        const { from, to } = ed.state.selection;
        if (to > from) {
          const selected = ed.state.doc.textBetween(from, to, '\n');
          const transformed = selected === selected.toUpperCase() ? selected.toLowerCase() : selected.toUpperCase();
          ed.chain().focus().insertContentAt({ from, to }, transformed).run();
        }
        break;
      }
      case 'highlight':
        if (!args?.color) ed.chain().focus().unsetHighlight().run();
        else ed.chain().focus().setHighlight({ color: args.color }).run();
        break;
    }
  }

  private wireToolbar(): void {
    const handleClick = (e: Event) => {
      const target = (e.target as HTMLElement).closest('button');
      if (!target) return;
      if (target.id === 'btn-rich-more') {
        const isHidden = this.moreMenuEl.classList.toggle('hidden');
        this.moreToggleBtn.classList.toggle('active', !isHidden);
        return;
      }
      const cmd = target.getAttribute('data-cmd');
      if (cmd) {
        this.execCommand(cmd);
        return;
      }
      const hl = target.getAttribute('data-hl');
      if (hl !== null) {
        this.execCommand('highlight', { color: hl });
      }
    };

    this.toolbarEl.addEventListener('click', handleClick);
    this.moreMenuEl.addEventListener('click', handleClick);

    const headingSelect = document.getElementById('rich-heading') as HTMLSelectElement;
    headingSelect?.addEventListener('change', () => {
      const ed = this.ensureEditor();
      if (headingSelect.value === 'p') ed.chain().focus().setParagraph().run();
      else ed.chain().focus().toggleHeading({ level: Number(headingSelect.value) as 1 | 2 | 3 }).run();
    });

    const textColor = document.getElementById('rich-text-color') as HTMLInputElement;
    textColor?.addEventListener('input', () => {
      this.ensureEditor().chain().focus().setColor(textColor.value).run();
    });

    const richFontSel = document.getElementById('rich-font-family') as HTMLSelectElement | null;
    richFontSel?.addEventListener('change', () => {
      const picked = richFontSel.value;
      if (!picked) return;
      const ed = this.ensureEditor();
      if (!ed.state.selection.empty) {
        const safeChain = `"${picked}", "Microsoft YaHei UI", "Segoe UI", "Yu Gothic UI", sans-serif`;
        ed.chain().focus().setMark('textStyle', { fontFamily: safeChain }).run();
      } else {
        this.defaultFontPrimary = picked;
        this.onDefaultFontChanged?.(picked, undefined);
      }
    });

    const richSizeSel = document.getElementById('rich-font-size') as HTMLSelectElement | null;
    richSizeSel?.addEventListener('change', () => {
      const size = parseInt(richSizeSel.value, 10);
      if (!Number.isFinite(size) || size < 10) return;
      const ed = this.ensureEditor();
      if (!ed.state.selection.empty) {
        ed.chain().focus().setMark('textStyle', { fontSize: `${size}px` }).run();
      } else {
        this.defaultFontSize = size;
        this.onDefaultFontChanged?.(undefined, size);
      }
    });
  }

  private wireFindReplaceBar(): void {
    document.getElementById('btn-rich-find-close')?.addEventListener('click', () => {
      this.findBarEl.classList.add('hidden');
      this.editor?.commands.focus();
    });

    this.findInput?.addEventListener('keydown', (e) => {
      if (e.isComposing || e.key === 'Process' || e.keyCode === 229) return;
      if (e.key === 'Enter' && this.findInput.value) {
        e.preventDefault();
        const ok = (window as any).find?.(this.findInput.value, false, false, true);
        this.findStatus.textContent = ok ? '✓' : '0';
      } else if (e.key === 'Escape') {
        this.findBarEl.classList.add('hidden');
        this.editor?.commands.focus();
      }
    });

    document.getElementById('btn-rich-replace-all')?.addEventListener('click', () => {
      if (!this.editor) return;
      const needle = this.findInput.value;
      if (!needle) return;
      const replacement = this.replaceInput.value;
      const html = this.editor.getHTML();
      // Replace strictly inside text nodes (not inside HTML tags!)
      const container = document.createElement('div');
      container.innerHTML = html;
      let count = 0;
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      let node: Text | null;
      while ((node = walker.nextNode() as Text | null)) {
        if (node.nodeValue && node.nodeValue.includes(needle)) {
          const parts = node.nodeValue.split(needle);
          count += parts.length - 1;
          node.nodeValue = parts.join(replacement);
        }
      }
      if (count > 0) {
        this.editor.commands.setContent(container.innerHTML, true);
      }
      this.findStatus.textContent = `${count}`;
    });
  }

  private wirePasteHandler(): void {
    this.hostEl.addEventListener('paste', (e) => {
      const cd = e.clipboardData;
      if (!cd) return;

      // 1. Pasted images go strictly into encrypted SQLCipher DB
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

      // 2. 粘贴含复选框的富文本 HTML 时，自动转换为可交互待办清单
      const html = cd.getData('text/html');
      const plain = cd.getData('text/plain');
      if (html && /checkbox|data-checked|aria-checked|-checked\s*:/i.test(html) && this.editor) {
        e.preventDefault();
        this.editor.chain().focus().insertContent(this.normalizeTodoHtml(html)).run();
        return;
      }

      // 3. Windows 纯文本粘贴：保留完整换行
      if (!html && plain && this.editor) {
        e.preventDefault();
        const normalized = plain.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        if (normalized.includes('\n')) {
          const paras = normalized.split('\n').map((l) => `<p>${escapeHtml(l) || '<br>'}</p>`).join('');
          this.editor.chain().focus().insertContent(paras).run();
        } else {
          this.editor.chain().focus().insertContent(escapeHtml(normalized)).run();
        }
      }
    });
  }

  /** 立即同步派发尚未落盘的防抖编辑（用于切笔记、`:w`/`:wq`/`ZZ`、`Ctrl+S` 与锁屏前）。 */
  flushPendingEmit(): void {
    this.contentEmitter.flush();
  }

  /**
   * 锁屏/清空态彻底清理富文本编辑器文档、查找框输入与 Vim 寄存器敏感缓存（CQR-02）。
   */
  clear(): void {
    this.flushPendingEmit();
    if (this.statsTimer !== null) {
      window.clearTimeout(this.statsTimer);
      this.statsTimer = null;
    }
    this.noteId = '';
    this.hideImageActionBar();
    this.findBarEl.classList.add('hidden');
    this.findInput.value = '';
    this.replaceInput.value = '';
    this.findStatus.textContent = '';
    this.vimEngine.clearSensitiveState();
    if (this.editor) {
      this.suppressEmit = true;
      this.editor.commands.setContent('', false);
      this.suppressEmit = false;
    }
    this.gutterEl.innerHTML = '';
  }

  /**
   * 响应宿主 `editor.focus` 指令安全聚焦富文本编辑器（ADR-002）：
   * 若查找替换栏、Vim 命令行或内部输入控件当前活跃，绝不抢占其焦点。
   */
  focus(): void {
    if (!this.editor) return;
    if (!this.findBarEl.classList.contains('hidden')) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.id === 'vim-cmdline-input' || active.tagName === 'INPUT' || active.tagName === 'SELECT')) {
      return;
    }
    if (this.editor.view.composing) return;
    this.editor.commands.focus();
  }

  private scheduleEmit(html: string, plainText: string): void {
    this.contentEmitter.schedule(this.noteId, html, plainText);
  }
}
