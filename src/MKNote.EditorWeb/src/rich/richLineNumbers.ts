import type { Editor } from '@tiptap/core';

/**
 * 富文本文档视觉行信息：按实际渲染出来的每一行（含自动折行）逐行编号 1, 2, 3...，
 * 并同时作为行号槽渲染与 Vim `:N` / `NG` / `Ngg` / `j` / `k` / `:3,5d` 的统一基准。
 */
export interface RichLineInfo {
  /** 从 1 开始的视觉行号 */
  lineNo: number;
  /** 该视觉行在 ProseMirror 文档中的起始字符偏移 */
  from: number;
  /** 该视觉行在 ProseMirror 文档中的结束字符偏移 */
  to: number;
  /** 所属块节点的起始位置 */
  nodePos: number;
  /** 所属块节点的结束位置 */
  nodeEnd: number;
  /** 该视觉行的纯文本内容 */
  text: string;
  /** 所属块节点类型名称 */
  nodeType: string;
  /** 是否属于代码块内的某一行 */
  isCodeLine: boolean;
  /** 该视觉行是否占据整个块节点（用于 dd 判断删整块还是删折行片段） */
  isFullBlock: boolean;
  /** 该视觉行在视口中的绝对顶部坐标（px） */
  rectTop: number;
  /** 该视觉行在视口中的绝对底部坐标（px） */
  rectBottom: number;
}

interface VisualRowBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * 将 DOM 元素内所有文本/内联盒子的 ClientRects 按纵坐标聚合成逐个视觉行（解决一段话折成多行只标一个行号的问题）。
 */
function measureElementVisualRows(el: HTMLElement): VisualRowBox[] {
  const rawRects: VisualRowBox[] = [];

  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) {
      const val = node.nodeValue || '';
      if (val.length === 0) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const list = range.getClientRects();
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        if (r.height > 1 && r.width >= 0) {
          rawRects.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
        }
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const tag = (node as HTMLElement).tagName;
      if (tag === 'IMG' || tag === 'BR') {
        const r = (node as HTMLElement).getBoundingClientRect();
        if (r.height > 1) {
          rawRects.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
        }
      }
    }
  }

  if (rawRects.length === 0) {
    const r = el.getBoundingClientRect();
    if (r.height > 1) {
      return [{ top: r.top, bottom: r.bottom, left: r.left, right: r.right }];
    }
    return [];
  }

  rawRects.sort((a, b) => a.top - b.top || a.left - b.left);

  const rows: VisualRowBox[] = [];
  for (const r of rawRects) {
    const rMid = (r.top + r.bottom) / 2;
    const rH = r.bottom - r.top;
    let merged = false;
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      const rowMid = (row.top + row.bottom) / 2;
      const rowH = row.bottom - row.top;
      const tol = Math.max(6, Math.min(rH, rowH) * 0.55);
      if (Math.abs(rMid - rowMid) <= tol) {
        row.top = Math.min(row.top, r.top);
        row.bottom = Math.max(row.bottom, r.bottom);
        row.left = Math.min(row.left, r.left);
        row.right = Math.max(row.right, r.right);
        merged = true;
        break;
      }
      if (r.top > row.bottom + 4) break;
    }
    if (!merged) {
      rows.push({ ...r });
    }
  }

  rows.sort((a, b) => a.top - b.top);
  return rows;
}

/**
 * 借助 coordsAtPos / posAtCoords 精确定位某视觉行在 ProseMirror 块内的首个字符偏移。
 */
function findVisualRowStartPos(
  editor: Editor,
  row: VisualRowBox,
  minPos: number,
  maxPos: number
): number {
  const view = editor.view;
  const hit = view.posAtCoords({ left: row.left + 2, top: (row.top + row.bottom) / 2 });
  let pos = hit ? Math.max(minPos, Math.min(hit.pos, maxPos)) : minPos;

  // 向左微调，确保 pos 是该视觉行的真正首字符
  let guard = 0;
  while (pos > minPos && guard < 12) {
    guard++;
    try {
      const prevCoords = view.coordsAtPos(pos - 1);
      const prevMid = (prevCoords.top + prevCoords.bottom) / 2;
      if (prevMid >= row.top - 2 && prevMid <= row.bottom + 2) {
        pos--;
      } else {
        break;
      }
    } catch {
      break;
    }
  }

  // 若 pos 落到了上一行末尾，则向右推 1 步进入当前视觉行
  guard = 0;
  while (pos < maxPos && guard < 6) {
    guard++;
    try {
      const curCoords = view.coordsAtPos(pos);
      const curMid = (curCoords.top + curCoords.bottom) / 2;
      if (curMid < row.top - 2) {
        pos++;
      } else {
        break;
      }
    } catch {
      break;
    }
  }

  return Math.max(minPos, Math.min(pos, maxPos));
}

/**
 * 收集当前富文本文档中的所有视觉行（从头开始每一显示行编号 1, 2, 3...）。
 */
export function collectRichLines(editor: Editor): RichLineInfo[] {
  const lines: RichLineInfo[] = [];
  const view = editor.view;
  const docSize = editor.state.doc.content.size;
  let lineNo = 1;

  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock) {
      const contentStart = pos + 1;
      const contentEnd = pos + 1 + node.content.size;
      const nodeEnd = pos + node.nodeSize;

      // 代码块按换行符逐行切分（保留空代码行）
      if (node.type.name === 'codeBlock') {
        const raw = node.textContent;
        const parts = raw.split('\n');
        let offset = 0;
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i];
          const lFrom = contentStart + offset;
          const lTo = lFrom + part.length;
          let rectTop = 0;
          let rectBottom = 22;
          try {
            const c = view.coordsAtPos(Math.min(lFrom, docSize));
            rectTop = c.top;
            rectBottom = Math.max(c.top + 18, c.bottom);
          } catch { }
          lines.push({
            lineNo: lineNo++,
            from: lFrom,
            to: lTo,
            nodePos: pos,
            nodeEnd,
            text: part,
            nodeType: node.type.name,
            isCodeLine: true,
            isFullBlock: parts.length === 1,
            rectTop,
            rectBottom
          });
          offset += part.length + 1;
        }
        return false;
      }

      // 空段落 / 空标题
      if (contentStart === contentEnd) {
        let rectTop = 0;
        let rectBottom = 22;
        try {
          const c = view.coordsAtPos(Math.min(contentStart, docSize));
          rectTop = c.top;
          rectBottom = Math.max(c.top + 18, c.bottom);
        } catch {
          const dom = view.nodeDOM(pos) as HTMLElement | null;
          if (dom) {
            const r = dom.getBoundingClientRect();
            rectTop = r.top;
            rectBottom = Math.max(r.top + 18, r.bottom);
          }
        }
        lines.push({
          lineNo: lineNo++,
          from: contentStart,
          to: contentEnd,
          nodePos: pos,
          nodeEnd,
          text: '',
          nodeType: node.type.name,
          isCodeLine: false,
          isFullBlock: true,
          rectTop,
          rectBottom
        });
        return false;
      }

      // 普通段落 / 标题 / 列表项 / 引用：按实际渲染视觉行拆分为独立行号
      const dom = view.nodeDOM(pos) as HTMLElement | null;
      const rows = dom ? measureElementVisualRows(dom) : [];

      if (rows.length <= 1) {
        let rectTop = rows[0]?.top ?? 0;
        let rectBottom = rows[0]?.bottom ?? 22;
        if (rows.length === 0) {
          try {
            const c = view.coordsAtPos(Math.min(contentStart, docSize));
            rectTop = c.top;
            rectBottom = Math.max(c.top + 18, c.bottom);
          } catch { }
        }
        lines.push({
          lineNo: lineNo++,
          from: contentStart,
          to: contentEnd,
          nodePos: pos,
          nodeEnd,
          text: node.textContent,
          nodeType: node.type.name,
          isCodeLine: false,
          isFullBlock: true,
          rectTop,
          rectBottom
        });
      } else {
        const starts: number[] = [contentStart];
        for (let r = 1; r < rows.length; r++) {
          starts.push(findVisualRowStartPos(editor, rows[r], starts[r - 1], contentEnd));
        }
        for (let r = 0; r < rows.length; r++) {
          const from = starts[r];
          const to = r < rows.length - 1 ? Math.max(from, starts[r + 1]) : contentEnd;
          lines.push({
            lineNo: lineNo++,
            from,
            to,
            nodePos: pos,
            nodeEnd,
            text: editor.state.doc.textBetween(from, to, ''),
            nodeType: node.type.name,
            isCodeLine: false,
            isFullBlock: false,
            rectTop: rows[r].top,
            rectBottom: Math.max(rows[r].top + 18, rows[r].bottom)
          });
        }
      }
      return false;
    }

    if (node.type.name === 'horizontalRule') {
      let rectTop = 0;
      let rectBottom = 20;
      const dom = view.nodeDOM(pos) as HTMLElement | null;
      if (dom) {
        const r = dom.getBoundingClientRect();
        rectTop = r.top;
        rectBottom = Math.max(r.top + 18, r.bottom);
      }
      lines.push({
        lineNo: lineNo++,
        from: pos,
        to: pos + node.nodeSize,
        nodePos: pos,
        nodeEnd: pos + node.nodeSize,
        text: '---',
        nodeType: node.type.name,
        isCodeLine: false,
        isFullBlock: true,
        rectTop,
        rectBottom
      });
      return false;
    }

    return true;
  });

  return lines;
}

/**
 * 获取当前光标所在视觉行的 0-based 索引（结合坐标与文档偏移，准确区分折行边界）。
 */
export function getCurrentRichLineIndex(editor: Editor, lines: RichLineInfo[]): number {
  if (lines.length === 0) return 0;
  const head = editor.state.selection.head;

  // 优先用光标屏幕纵坐标匹配，准确区分折行首尾共享同一偏移位置的情况
  try {
    const coords = editor.view.coordsAtPos(Math.min(head, editor.state.doc.content.size));
    const mid = (coords.top + coords.bottom) / 2;
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (head >= l.nodePos && head <= l.nodeEnd) {
        const lMid = (l.rectTop + l.rectBottom) / 2;
        const dist = Math.abs(mid - lMid);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
    }
    if (bestIdx >= 0) return bestIdx;
  } catch { }

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (head >= l.from && head <= l.to) return i;
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    if (head >= lines[i].from) return i;
  }
  return 0;
}

/**
 * 富文本编辑器独立视觉行号槽（每一实际显示行固定编号 1, 2, 3...，点击任何行都不会改变行号数字，不污染保存的 HTML 文档）。
 */
export class RichLineNumberGutter {
  private showNumbers = false;
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private lastEditor: Editor | null = null;
  private cachedLines: RichLineInfo[] = [];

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
      const lines = this.cachedLines.length > 0 ? this.cachedLines : collectRichLines(this.lastEditor);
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
    return this.showNumbers;
  }

  setConfig(showNumbers: boolean, _showRelative: boolean, editor: Editor | null): void {
    this.showNumbers = showNumbers;
    this.lastEditor = editor;

    this.containerEl.classList.toggle('has-line-numbers', showNumbers);
    this.gutterEl.classList.toggle('hidden', !showNumbers);

    if (showNumbers && editor) {
      this.scheduleRender(editor);
    } else {
      this.cachedLines = [];
      this.gutterEl.innerHTML = '';
    }
  }

  /** 光标移动/点击某行时仅更新蓝色高亮状态，绝不重排或改变任何行号数字。 */
  updateActiveHighlight(editor: Editor): void {
    this.lastEditor = editor;
    if (!this.isVisible()) return;
    if (this.cachedLines.length === 0) {
      this.scheduleRender(editor);
      return;
    }
    const curIdx = getCurrentRichLineIndex(editor, this.cachedLines);
    const activeLineNo = String(this.cachedLines[curIdx]?.lineNo ?? 1);
    const nodes = this.gutterEl.children;
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i] as HTMLElement;
      el.classList.toggle('active', el.dataset.line === activeLineNo);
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
    this.cachedLines = lines;
    if (lines.length === 0) {
      this.gutterEl.innerHTML = '';
      return;
    }

    const curIdx = getCurrentRichLineIndex(editor, lines);
    const wrapRect = this.wrapEl.getBoundingClientRect();

    const frag = document.createDocumentFragment();
    for (let i = 0; i < lines.length; i++) {
      const info = lines[i];
      const top = info.rectTop - wrapRect.top;
      const lineHeight = Math.max(18, info.rectBottom - info.rectTop);

      const item = document.createElement('div');
      item.className = i === curIdx ? 'rich-gutter-num active' : 'rich-gutter-num';
      item.dataset.line = String(info.lineNo);
      item.style.top = `${Math.round(top)}px`;
      item.style.height = `${Math.round(lineHeight)}px`;
      item.style.lineHeight = `${Math.round(lineHeight)}px`;
      // 始终显示固定连续行号 1, 2, 3...，绝不因光标移动而改变数值
      item.textContent = String(info.lineNo);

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
