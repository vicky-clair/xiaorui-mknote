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

import { measureDomVisualRows as measureSharedVisualRows, type VisualRowBox } from '../utils/visualRowMeasure';

export type { VisualRowBox };

export interface VisualLineSnapshot {
  all: MdVisualLineInfo[];
  curVisualNo: number;
}

export function measureDomVisualRows(el: HTMLElement): VisualRowBox[] {
  return measureSharedVisualRows(el, true);
}

interface MeasuredCacheEntry {
  width: number;
  fontSize: string;
  avgRowH: number;
  rowsByLine: Map<number, { text: string; count: number }>;
}

/** 按 EditorView 缓存已实测的文档行视觉折行数与校准行高，避免滚动出视口后行号因估算偏差漂移。 */
const measuredRowCache = new WeakMap<EditorView, MeasuredCacheEntry>();

function getOrResetRowCache(view: EditorView): MeasuredCacheEntry {
  const width = Math.round(view.contentDOM.clientWidth || 0);
  const fontSize = getComputedStyle(view.contentDOM).fontSize || '';
  const prev = measuredRowCache.get(view);
  if (prev && Math.abs(prev.width - width) <= 2 && prev.fontSize === fontSize) {
    return prev;
  }
  const fresh: MeasuredCacheEntry = {
    width,
    fontSize,
    avgRowH: Math.max(18, view.defaultLineHeight || 24),
    rowsByLine: new Map()
  };
  measuredRowCache.set(view, fresh);
  return fresh;
}

/**
 * 定位 CodeMirror 视觉行首字符偏移（支持视口外回退 coordsAtPos 二分查找，避免 posAtCoords 返回 null 导致跳到段首）。
 */
function findCmVisualRowStartPos(
  view: EditorView,
  row: VisualRowBox,
  minPos: number,
  maxPos: number
): number {
  if (minPos >= maxPos) return minPos;
  const targetTop = row.top - 2;
  const targetBottom = row.bottom + 2;

  if (row.bottom >= 0 && row.top <= window.innerHeight) {
    const hit = view.posAtCoords({ x: row.left + 2, y: (row.top + row.bottom) / 2 });
    if (hit !== null) {
      const candidate = Math.max(minPos, Math.min(hit, maxPos));
      const c = view.coordsAtPos(candidate);
      if (c) {
        const mid = (c.top + c.bottom) / 2;
        if (mid >= targetTop && mid <= targetBottom) {
          return candidate;
        }
      }
    }
  }

  let lo = minPos;
  let hi = maxPos;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const c = view.coordsAtPos(mid);
    if (!c) break;
    const midY = (c.top + c.bottom) / 2;
    if (midY < targetTop) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(minPos, Math.min(lo, maxPos));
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
  const cache = getOrResetRowCache(view);
  const all: MdVisualLineInfo[] = [];
  const byDocLine = new Map<number, MdVisualLineInfo[]>();
  const { from: vpFrom, to: vpTo } = view.viewport;
  let visualNo = 1;
  let measuredHCount = 0;
  let measuredHSum = 0;

  // 第一轮：先扫描视口内普通行以校准实际视觉行高（避免 defaultLineHeight 与真实 1.75 倍行高不符）
  const vpMeasuredRows = new Map<number, { cmLineEl: HTMLElement; rows: VisualRowBox[] }>();
  for (let lineNo = 1; lineNo <= doc.lines; lineNo++) {
    const docLine = doc.line(lineNo);
    const inViewport = docLine.to >= vpFrom && docLine.from <= vpTo;
    if (!inViewport) continue;
    const cmLineEl = findCmLineElement(view, docLine.from);
    if (!cmLineEl) continue;
    const rows = docLine.length > 0 ? measureDomVisualRows(cmLineEl) : [];
    vpMeasuredRows.set(lineNo, { cmLineEl, rows });
    const rowCount = Math.max(1, rows.length);
    cache.rowsByLine.set(lineNo, { text: docLine.text, count: rowCount });
    if (rows.length > 0 && !/^#{1,6}\s/.test(docLine.text) && !/^!\[[^\]]*\]\([^)]+\)\s*$/.test(docLine.text.trim())) {
      for (const r of rows) {
        const rh = r.bottom - r.top;
        if (rh >= 16 && rh <= 64) {
          measuredHSum += rh;
          measuredHCount++;
        }
      }
    }
  }
  if (measuredHCount > 0) {
    cache.avgRowH = Math.max(18, measuredHSum / measuredHCount);
  }
  const calibratedLH = cache.avgRowH;

  for (let lineNo = 1; lineNo <= doc.lines; lineNo++) {
    const docLine = doc.line(lineNo);
    const block = view.lineBlockAt(docLine.from);
    const list: MdVisualLineInfo[] = [];

    const vpEntry = vpMeasuredRows.get(lineNo);

    if (vpEntry) {
      const { cmLineEl, rows } = vpEntry;
      if (rows.length <= 1) {
        const elRect = cmLineEl.getBoundingClientRect();
        const top = rows[0]?.top ?? elRect.top;
        const bottom = rows[0]?.bottom ?? Math.max(elRect.top + calibratedLH, elRect.bottom);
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
          starts.push(findCmVisualRowStartPos(view, rows[r], starts[r - 1], docLine.to));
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
            fallbackTop: block.top + r * calibratedLH
          };
          list.push(info);
          all.push(info);
        }
      }
    } else {
      // 视口外行：优先复用同宽同文已实测的精确视觉行数；独立图片行计 1 行；其余按校准行高估算
      const cached = cache.rowsByLine.get(lineNo);
      let count: number;
      if (cached && cached.text === docLine.text) {
        count = cached.count;
      } else if (docLine.length === 0 || /^!\[[^\]]*\]\([^)]+\)\s*$/.test(docLine.text.trim())) {
        count = 1;
      } else {
        count = Math.max(1, Math.round(block.height / calibratedLH));
      }
      const eachH = Math.max(calibratedLH, block.height / count);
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
        // 传入固定 key: this 使 CodeMirror 6 自动合并同一动画帧内来自 update/scroll/ResizeObserver 的重复测量（CQR-27）
        this.view.requestMeasure({
          key: this,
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

  // 若目标视觉行原本位于视口外（未挂 DOM），滚动后在下一测量帧按真实 DOM 折行二次精确定位
  if (!target.hasDomRect) {
    view.requestMeasure({
      read: (v) => {
        const refreshed = collectMdVisualLines(v);
        if (refreshed.all.length === 0) return null;
        const idx = Math.max(0, Math.min(targetVisualNo - 1, refreshed.all.length - 1));
        return Math.max(0, Math.min(refreshed.all[idx].from, v.state.doc.length));
      },
      write: (refinedPos, v) => {
        if (refinedPos === null) return;
        if (v.state.selection.main.head !== refinedPos) {
          v.dispatch({
            selection: { anchor: refinedPos },
            effects: EditorView.scrollIntoView(refinedPos, { y: 'center' })
          });
        }
      }
    });
  }

  return { lineNo: target.visualNo, total: snap.all.length };
}
