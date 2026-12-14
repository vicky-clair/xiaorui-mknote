/**
 * 双内核共享的视觉行矩形聚类与 DOM 测量模块（DRF-G4 / ADR-001）：
 * 1. `clusterVisualRowBoxes` 为纯函数（无 DOM 依赖），按纵坐标中线容差将内联矩形聚合成逐个视觉行，供 Node 24 单元测试验证；
 * 2. `measureDomVisualRows` 供 Markdown 视觉行号与富文本视觉行号共同复用，消除 ~65 行跨文件重复实现。
 */

export interface VisualRowBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * 将一组原始 ClientRect 按垂直中线容差聚类合并为递增排序的视觉行盒子。
 */
export function clusterVisualRowBoxes(rawRects: readonly VisualRowBox[]): VisualRowBox[] {
  if (!rawRects || rawRects.length === 0) return [];

  const sorted = rawRects
    .filter((r) => r.bottom - r.top > 1 && r.right >= r.left)
    .map((r) => ({ top: r.top, bottom: r.bottom, left: r.left, right: r.right }))
    .sort((a, b) => a.top - b.top || a.left - b.left);

  if (sorted.length === 0) return [];

  const rows: VisualRowBox[] = [];
  for (const r of sorted) {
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

/**
 * 测量指定 DOM 元素内全部文本节点与内联图片/换行的视觉折行盒子。
 */
export function measureDomVisualRows(el: HTMLElement, includeCmInlineWrap = false): VisualRowBox[] {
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
      if (
        child.tagName === 'IMG' ||
        child.tagName === 'BR' ||
        (includeCmInlineWrap && child.classList.contains('cm-img-inline-wrap'))
      ) {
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

  return clusterVisualRowBoxes(rawRects);
}
