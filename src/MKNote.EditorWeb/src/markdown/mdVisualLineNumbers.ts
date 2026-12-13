import { EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view';

/**
 * Markdown 编辑器视觉行信息（从头开始每一显示行固定编号 1, 2, 3...，点击任何行都不会改变行号数字）。
 */
export interface MdVisualLineInfo {
  visualNo: number;
  docLineNo: number;
  from: number;
  to: number;
  height: number;
  rectTop: number;
  rectBottom: number;
  hasDomRect: boolean;
  fallbackTop: number;
}

interface VisualRowBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface VisualLineSnapshot {
  all: MdVisualLineInfo[];
  curVisualNo: number;
}

export function measureDomVisualRows(el: HTMLElement): VisualRowBox[] {
  const rawRects: VisualRowBox[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) {
      const val = node.nodeValue || '';
      if (!val) continue;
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
      const child = node as HTMLElement;
      if (child.tagName === 'IMG' || child.tagName === 'BR' || child.classList.contains('cm-img-inline-wrap')) {
        const r = child.getBoundingClientRect();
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
    if (!merged) rows.push({ ...r });
  }

  rows.sort((a, b) => a.top - b.top);
  return rows;
}

function findCmLineElement(view: EditorView, pos: number): HTMLElement | null {
  try {
    const domPos = view.domAtPos(pos);
    let cur: Node | null = domPos.node;
    while (cur && cur !== view.contentDOM) {
      if (cur instanceof HTMLElement && cur.classList.contains('cm-line')) {
        return cur;
      }
      cur = cur.parentNode;
    }
  } catch { }
  return null;
}

/**
 * 收集 CodeMirror 6 文档的全部视觉行（仅在 requestMeasure.read 或事件回调中调用，严禁在 update 中调用）。
 */
export function collectMdVisualLines(view: EditorView): VisualLineSnapshot {
  const doc = view.state.doc;
  const defaultLH = Math.max(18, view.defaultLineHeight || 24);
  const all: MdVisualLineInfo[] = [];
  const byDocLine = new Map<number, MdVisualLineInfo[]>();
  const { from: vpFrom, to: vpTo } = view.viewport;
  let visualNo = 1;

  for (let lineNo = 1; lineNo <= doc.lines; lineNo++) {
    const docLine = doc.line(lineNo);
    const block = view.lineBlockAt(docLine.from);
    const list: MdVisualLineInfo[] = [];

    const inViewport = docLine.to >= vpFrom && docLine.from <= vpTo;
    const cmLineEl = inViewport ? findCmLineElement(view, docLine.from) : null;

    if (cmLineEl) {
      const rows = docLine.length > 0 ? measureDomVisualRows(cmLineEl) : [];
      if (rows.length <= 1) {
        const elRect = cmLineEl.getBoundingClientRect();
        const top = rows[0]?.top ?? elRect.top;
        const bottom = rows[0]?.bottom ?? Math.max(elRect.top + defaultLH, elRect.bottom);
        const info: MdVisualLineInfo = {
          visualNo: visualNo++,
          docLineNo: lineNo,
          from: docLine.from,
          to: docLine.to,
          height: Math.max(18, bottom - top),
          rectTop: top,
          rectBottom: bottom,
          hasDomRect: true,
          fallbackTop: block.top
        };
        list.push(info);
        all.push(info);
      } else {
        const starts: number[] = [docLine.from];
        for (let r = 1; r < rows.length; r++) {
          const hit = view.posAtCoords({ x: rows[r].left + 2, y: (rows[r].top + rows[r].bottom) / 2 });
          const pos = hit !== null ? Math.max(starts[r - 1], Math.min(hit, docLine.to)) : starts[r - 1];
          starts.push(pos);
        }
        for (let r = 0; r < rows.length; r++) {
          const from = starts[r];
          const to = r < rows.length - 1 ? Math.max(from, starts[r + 1]) : docLine.to;
          const info: MdVisualLineInfo = {
            visualNo: visualNo++,
            docLineNo: lineNo,
            from,
            to,
            height: Math.max(18, rows[r].bottom - rows[r].top),
            rectTop: rows[r].top,
            rectBottom: rows[r].bottom,
            hasDomRect: true,
            fallbackTop: block.top + r * defaultLH
          };
          list.push(info);
          all.push(info);
        }
      }
    } else {
      const count = docLine.length === 0 ? 1 : Math.max(1, Math.round(block.height / defaultLH));
      const eachH = Math.max(defaultLH, block.height / count);
      for (let i = 0; i < count; i++) {
        const info: MdVisualLineInfo = {
          visualNo: visualNo++,
          docLineNo: lineNo,
          from: docLine.from,
          to: docLine.to,
          height: eachH,
          rectTop: 0,
          rectBottom: eachH,
          hasDomRect: false,
          fallbackTop: block.top + i * eachH
        };
        list.push(info);
        all.push(info);
      }
    }

    byDocLine.set(lineNo, list);
  }

  // 计算当前光标所在视觉行（仅用于蓝色高亮，绝不改变任何行号数字）
  const head = view.state.selection.main.head;
  const curDocLineNo = doc.lineAt(head).number;
  const curList = byDocLine.get(curDocLineNo) || [];
  let curVisualNo = curList[0]?.visualNo ?? 1;

  if (curList.length > 1) {
    const headCoords = view.coordsAtPos(head);
    if (headCoords) {
      const mid = (headCoords.top + headCoords.bottom) / 2;
      let bestDist = Infinity;
      for (const item of curList) {
        if (!item.hasDomRect) continue;
        const lMid = (item.rectTop + item.rectBottom) / 2;
        const dist = Math.abs(mid - lMid);
        if (dist < bestDist) {
          bestDist = dist;
          curVisualNo = item.visualNo;
        }
      }
    } else {
      for (const item of curList) {
        if (head >= item.from && head <= item.to) {
          curVisualNo = item.visualNo;
          break;
        }
      }
    }
  }

  return { all, curVisualNo };
}

/**
 * 创建 CodeMirror 6 视觉行号插件（使用官方 requestMeasure 读写分离，彻底规避 UpdateState 冲突；
 * 始终显示固定连续行号 1, 2, 3...，点击任意行永不改变行号数值）。
 */
export function createMdVisualLineNumbersExtension() {
  return ViewPlugin.fromClass(
    class {
      private readonly gutterEl: HTMLDivElement;
      private readonly onScroll: () => void;
      private resizeObserver: ResizeObserver | null = null;
      private destroyed = false;

      constructor(private readonly view: EditorView) {
        this.gutterEl = document.createElement('div');
        this.gutterEl.className = 'cm-visual-gutter';
        this.gutterEl.setAttribute('aria-hidden', 'true');
        this.gutterEl.addEventListener('mousedown', (e) => {
          const target = (e.target as HTMLElement).closest<HTMLElement>('.cm-vline-num');
          if (!target) return;
          e.preventDefault();
          const pos = parseInt(target.dataset.pos || '0', 10);
          const safePos = Math.max(0, Math.min(pos, this.view.state.doc.length));
          this.view.dispatch({
            selection: { anchor: safePos },
            effects: EditorView.scrollIntoView(safePos, { y: 'nearest' })
          });
          this.view.focus();
        });

        this.view.scrollDOM.classList.add('has-visual-gutter');
        this.view.scrollDOM.insertBefore(this.gutterEl, this.view.contentDOM);

        this.onScroll = () => this.scheduleMeasure();
        this.view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true });

        if (typeof ResizeObserver !== 'undefined') {
          this.resizeObserver = new ResizeObserver(() => this.scheduleMeasure());
          this.resizeObserver.observe(this.view.contentDOM);
        }

        this.scheduleMeasure();
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged || update.geometryChanged) {
          this.scheduleMeasure();
        }
      }

      private scheduleMeasure() {
        if (this.destroyed) return;
        this.view.requestMeasure({
          read: (view) => {
            if (this.destroyed) return null;
            const snap = collectMdVisualLines(view);
            const gutterRect = this.gutterEl.getBoundingClientRect();
            const contentHeight = Math.max(view.contentHeight, view.contentDOM.scrollHeight, view.scrollDOM.clientHeight);
            const scrollTop = view.scrollDOM.scrollTop;
            const clientHeight = view.scrollDOM.clientHeight;
            return { snap, gutterTop: gutterRect.top, contentHeight, scrollTop, clientHeight };
          },
          write: (data) => {
            if (!data || this.destroyed) return;
            const { snap, gutterTop, contentHeight, scrollTop, clientHeight } = data;
            const minY = scrollTop - 240;
            const maxY = scrollTop + clientHeight + 240;

            const frag = document.createDocumentFragment();
            for (const row of snap.all) {
              const relTop = row.hasDomRect ? (row.rectTop - gutterTop) : row.fallbackTop;
              if (relTop + row.height < minY || relTop > maxY) continue;

              const el = document.createElement('div');
              el.className = row.visualNo === snap.curVisualNo ? 'cm-vline-num active' : 'cm-vline-num';
              el.dataset.pos = String(row.from);
              el.dataset.line = String(row.visualNo);
              el.style.top = `${Math.round(relTop)}px`;
              el.style.height = `${Math.round(row.height)}px`;
              el.style.lineHeight = `${Math.round(row.height)}px`;
              el.textContent = String(row.visualNo);
              frag.appendChild(el);
            }

            this.gutterEl.style.height = `${Math.round(contentHeight)}px`;
            this.gutterEl.innerHTML = '';
            this.gutterEl.appendChild(frag);
          }
        });
      }

      destroy() {
        this.destroyed = true;
        this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
        this.view.scrollDOM.classList.remove('has-visual-gutter');
        this.resizeObserver?.disconnect();
        this.gutterEl.remove();
      }
    }
  );
}

/**
 * 在 Markdown 编辑器中跳转至指定的 1-based 视觉行号（与左侧固定行号 1, 2, 3... 完全一致）。
 */
export function jumpToMdVisualLine(view: EditorView, targetVisualNo: number): { lineNo: number; total: number } {
  const snap = collectMdVisualLines(view);
  if (snap.all.length === 0) return { lineNo: 1, total: 1 };
  const clampedIdx = Math.max(0, Math.min(targetVisualNo - 1, snap.all.length - 1));
  const target = snap.all[clampedIdx];
  const safePos = Math.max(0, Math.min(target.from, view.state.doc.length));
  view.dispatch({
    selection: { anchor: safePos },
    effects: EditorView.scrollIntoView(safePos, { y: 'center' })
  });
  view.focus();
  return { lineNo: target.visualNo, total: snap.all.length };
}
