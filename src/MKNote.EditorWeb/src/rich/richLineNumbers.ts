import type { Editor } from '@tiptap/core';

/**
 * 富文本文档逻辑行信息：用于行号槽渲染以及 Vim `:N` / `NG` / `Ngg` / `:3,5d` 等行级命令的统一基准。
 */
export interface RichLineInfo {
  /** 从 1 开始的行号 */
  lineNo: number;
  /** 该行内容在 ProseMirror 文档中的起始位置（块内首字符偏移） */
  from: number;
  /** 该行内容在 ProseMirror 文档中的结束位置 */
  to: number;
  /** 所属块节点的起始位置（用于删除整块） */
  nodePos: number;
  /** 所属块节点的结束位置 */
  nodeEnd: number;
  /** 该行纯文本内容 */
  text: string;
  /** 所属块节点类型名称 */
  nodeType: string;
  /** 是否属于代码块内的某一行 */
  isCodeLine: boolean;
}

/**
 * 收集当前富文本文档中的所有逻辑行，确保左侧行号槽与 Vim 跳行/范围命令完全一致。
 */
export function collectRichLines(editor: Editor): RichLineInfo[] {
  const lines: RichLineInfo[] = [];
  let lineNo = 1;

  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock) {
      const contentStart = pos + 1;
      const nodeEnd = pos + node.nodeSize;
      if (node.type.name === 'codeBlock') {
        const raw = node.textContent;
        const parts = raw.split('\n');
        let offset = 0;
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i];
          lines.push({
            lineNo: lineNo++,
            from: contentStart + offset,
            to: contentStart + offset + part.length,
            nodePos: pos,
            nodeEnd,
            text: part,
            nodeType: node.type.name,
            isCodeLine: true
          });
          offset += part.length + 1;
        }
      } else {
        lines.push({
          lineNo: lineNo++,
          from: contentStart,
          to: contentStart + node.content.size,
          nodePos: pos,
          nodeEnd,
          text: node.textContent,
          nodeType: node.type.name,
          isCodeLine: false
        });
      }
      return false;
    }

    if (node.type.name === 'horizontalRule') {
      lines.push({
        lineNo: lineNo++,
        from: pos,
        to: pos + node.nodeSize,
        nodePos: pos,
        nodeEnd: pos + node.nodeSize,
        text: '---',
        nodeType: node.type.name,
        isCodeLine: false
      });
      return false;
    }

    return true;
  });

  return lines;
}

/**
 * 获取当前光标所在逻辑行的 0-based 索引。
 */
export function getCurrentRichLineIndex(editor: Editor, lines: RichLineInfo[]): number {
  if (lines.length === 0) return 0;
  const head = editor.state.selection.head;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (head >= l.from && head <= l.to) return i;
    if (head >= l.nodePos && head < l.nodeEnd && !l.isCodeLine) return i;
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    if (head >= lines[i].from) return i;
  }
  return 0;
}

/**
 * 富文本编辑器独立行号槽（支持绝对行号与 Vim 相对行号，不污染保存的 HTML 文档内容）。
 */
export class RichLineNumberGutter {
  private showAbsolute = false;
  private showRelative = false;
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private lastEditor: Editor | null = null;

  constructor(
    private readonly containerEl: HTMLElement,
    private readonly wrapEl: HTMLElement,
    private readonly gutterEl: HTMLElement,
    private readonly editorHostEl: HTMLElement
  ) {
    this.gutterEl.addEventListener('mousedown', (e) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>('.rich-gutter-num');
      if (!target || !this.lastEditor) return;
      e.preventDefault();
      const targetLine = parseInt(target.dataset.line || '1', 10);
      const lines = collectRichLines(this.lastEditor);
      const info = lines[Math.max(0, Math.min(targetLine - 1, lines.length - 1))];
      if (info) {
        this.lastEditor.chain().focus().setTextSelection(info.from).run();
      }
    });

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.lastEditor && this.isVisible()) {
          this.scheduleRender(this.lastEditor);
        }
      });
      this.resizeObserver.observe(this.editorHostEl);
    }
  }

  isVisible(): boolean {
    return this.showAbsolute || this.showRelative;
  }

  setConfig(showAbsolute: boolean, showRelative: boolean, editor: Editor | null): void {
    this.showAbsolute = showAbsolute;
    this.showRelative = showRelative;
    this.lastEditor = editor;

    const visible = this.isVisible();
    this.containerEl.classList.toggle('has-line-numbers', visible);
    this.gutterEl.classList.toggle('hidden', !visible);

    if (visible && editor) {
      this.scheduleRender(editor);
    } else {
      this.gutterEl.innerHTML = '';
    }
  }

  scheduleRender(editor: Editor): void {
    this.lastEditor = editor;
    if (!this.isVisible()) return;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.renderNow(editor);
    });
  }

  private renderNow(editor: Editor): void {
    if (!this.isVisible() || this.containerEl.classList.contains('hidden')) return;
    const view = editor.view;
    if (!view || !view.dom) return;

    const lines = collectRichLines(editor);
    if (lines.length === 0) {
      this.gutterEl.innerHTML = '';
      return;
    }

    const curIdx = getCurrentRichLineIndex(editor, lines);
    const curLineNo = lines[curIdx]?.lineNo ?? 1;
    const wrapRect = this.wrapEl.getBoundingClientRect();
    const docSize = editor.state.doc.content.size;

    const frag = document.createDocumentFragment();
    for (let i = 0; i < lines.length; i++) {
      const info = lines[i];
      let top = 0;
      let lineHeight = 22;

      try {
        if (info.nodeType === 'horizontalRule') {
          const dom = view.nodeDOM(info.nodePos) as HTMLElement | null;
          if (dom) {
            const r = dom.getBoundingClientRect();
            top = r.top - wrapRect.top;
            lineHeight = Math.max(18, r.height);
          }
        } else {
          const safePos = Math.max(0, Math.min(info.from, docSize));
          const coords = view.coordsAtPos(safePos);
          top = coords.top - wrapRect.top;
          lineHeight = Math.max(18, coords.bottom - coords.top);
        }
      } catch {
        continue;
      }

      const item = document.createElement('div');
      item.className = 'rich-gutter-num';
      const isCurrent = i === curIdx;
      if (isCurrent) item.classList.add('active');
      item.dataset.line = String(info.lineNo);
      item.style.top = `${Math.round(top)}px`;
      item.style.height = `${Math.round(lineHeight)}px`;
      item.style.lineHeight = `${Math.round(lineHeight)}px`;

      if (this.showRelative && !isCurrent) {
        item.textContent = String(Math.abs(info.lineNo - curLineNo));
      } else {
        item.textContent = String(info.lineNo);
      }

      frag.appendChild(item);
    }

    this.gutterEl.style.height = `${Math.max(this.editorHostEl.scrollHeight, this.wrapEl.scrollHeight)}px`;
    this.gutterEl.innerHTML = '';
    this.gutterEl.appendChild(frag);
  }

  destroy(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
  }
}
