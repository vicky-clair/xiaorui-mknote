import { EditorView, gutter, GutterMarker } from '@codemirror/view';

/**
 * Markdown 编辑器视觉行信息（每一折行显示出的实际行独立编号 1, 2, 3...）。
 */
export interface MdVisualLineInfo {
  visualNo: number;
  docLineNo: number;
  from: number;
  to: number;
  height: number;
  rectTop: number;
  rectBottom: number;
}

interface VisualRowBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface VisualLineSnapshot {
  all: MdVisualLineInfo[];
  byDocLine: Map<number, MdVisualLineInfo[]>;
  curVisualNo: number;
}

function measureCmLineVisualRows(lineEl: HTMLElement): VisualRowBox[] {
  const rawRects: VisualRowBox[] = [];
  const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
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
      const el = node as HTMLElement;
      if (el.tagName === 'IMG' || el.classList.contains('cm-img-inline-wrap')) {
        const r = el.getBoundingClientRect();
        if (r.height > 1) {
          rawRects.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
        }
      }
    }
  }

  if (rawRects.length === 0) {
    const r = lineEl.getBoundingClientRect();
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
 * 收集 CodeMirror 6 文档的全部视觉行（按实际折行逐行编号 1, 2, 3...）。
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

    if (cmLineEl && docLine.length > 0) {
      const rows = measureCmLineVisualRows(cmLineEl);
      if (rows.length <= 1) {
        const h = Math.max(defaultLH, block.height);
        const info: MdVisualLineInfo = {
          visualNo: visualNo++,
          docLineNo: lineNo,
          from: docLine.from,
          to: docLine.to,
          height: h,
          rectTop: rows[0]?.top ?? 0,
          rectBottom: rows[0]?.bottom ?? h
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
        const totalRowsHeight = rows.reduce((acc, r) => acc + Math.max(16, r.bottom - r.top), 0);
        const scale = totalRowsHeight > 0 ? (block.height / totalRowsHeight) : 1;

        for (let r = 0; r < rows.length; r++) {
          const from = starts[r];
          const to = r < rows.length - 1 ? Math.max(from, starts[r + 1]) : docLine.to;
          const h = Math.max(16, (rows[r].bottom - rows[r].top) * scale);
          const info: MdVisualLineInfo = {
            visualNo: visualNo++,
            docLineNo: lineNo,
            from,
            to,
            height: h,
            rectTop: rows[r].top,
            rectBottom: rows[r].bottom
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
          rectBottom: eachH
        };
        list.push(info);
        all.push(info);
      }
    }

    byDocLine.set(lineNo, list);
  }

  // 计算当前光标所在的精确视觉行号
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

  return { all, byDocLine, curVisualNo };
}

class VisualLineGutterMarker extends GutterMarker {
  constructor(
    private readonly rows: MdVisualLineInfo[],
    private readonly curVisualNo: number,
    private readonly relative: boolean
  ) {
    super();
  }

  eq(other: VisualLineGutterMarker): boolean {
    if (this.relative !== other.relative || this.curVisualNo !== other.curVisualNo || this.rows.length !== other.rows.length) {
      return false;
    }
    for (let i = 0; i < this.rows.length; i++) {
      if (
        this.rows[i].visualNo !== other.rows[i].visualNo ||
        Math.round(this.rows[i].height) !== Math.round(other.rows[i].height)
      ) {
        return false;
      }
    }
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const group = document.createElement('div');
    group.className = 'cm-vline-group';
    for (const row of this.rows) {
      const numEl = document.createElement('div');
      const isCurrent = row.visualNo === this.curVisualNo;
      numEl.className = isCurrent ? 'cm-vline-num active' : 'cm-vline-num';
      numEl.style.height = `${Math.round(row.height)}px`;
      numEl.style.lineHeight = `${Math.round(row.height)}px`;
      numEl.textContent = (this.relative && !isCurrent)
        ? String(Math.abs(row.visualNo - this.curVisualNo))
        : String(row.visualNo);
      numEl.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const safePos = Math.max(0, Math.min(row.from, view.state.doc.length));
        view.dispatch({
          selection: { anchor: safePos },
          effects: EditorView.scrollIntoView(safePos, { y: 'nearest' })
        });
        view.focus();
      });
      group.appendChild(numEl);
    }
    return group;
  }
}

class SpacerMarker extends GutterMarker {
  constructor(private readonly digits: string) {
    super();
  }
  toDOM(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'cm-vline-num';
    el.textContent = this.digits;
    return el;
  }
}

/**
 * 创建 CodeMirror 6 视觉行号槽扩展（支持连续绝对行号 1, 2, 3... 与 Vim 相对行号）。
 */
export function createMdVisualLineNumbersExtension(relative: boolean) {
  let cachedSnapshot: VisualLineSnapshot | null = null;
  let cachedView: EditorView | null = null;

  return gutter({
    class: 'cm-lineNumbers cm-visual-lineNumbers',
    lineMarkerChange: (update) => {
      if (update.docChanged || update.selectionSet || update.viewportChanged || update.geometryChanged) {
        cachedSnapshot = null;
        return true;
      }
      return false;
    },
    lineMarker: (view, block) => {
      if (!cachedSnapshot || cachedView !== view) {
        cachedSnapshot = collectMdVisualLines(view);
        cachedView = view;
      }
      const docLineNo = view.state.doc.lineAt(block.from).number;
      const rows = cachedSnapshot.byDocLine.get(docLineNo);
      if (!rows || rows.length === 0) return null;
      return new VisualLineGutterMarker(rows, cachedSnapshot.curVisualNo, relative);
    },
    initialSpacer: (view) => {
      const total = Math.max(99, view.state.doc.lines * 2);
      return new SpacerMarker('9'.repeat(String(total).length));
    }
  });
}

/**
 * 在 Markdown 编辑器中跳转至指定的 1-based 视觉行号（与行号槽 1, 2, 3... 完全一致）。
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
