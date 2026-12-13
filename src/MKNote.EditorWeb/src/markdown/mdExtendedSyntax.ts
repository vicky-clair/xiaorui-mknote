import { replaceEmojiShortcodes } from './emojiCatalog';

export interface FootnoteExtractResult {
  body: string;
  definitions: Map<string, string>;
}

/**
 * 安全分段处理：将围栏代码块（``` / ~~~）暂存为占位符，避免后续扩展语法预处理误伤代码内容。
 */
export function maskFencedCodeBlocks(md: string): { masked: string; blocks: string[] } {
  const blocks: string[] = [];
  const masked = md.replace(/(^|\n)(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n\2[ \t]*(?=\n|$)/g, (full, lead: string) => {
    const idx = blocks.length;
    blocks.push(full.slice(lead.length));
    return `${lead}@@MK_FENCE_BLOCK_${idx}@@`;
  });
  return { masked, blocks };
}

export function unmaskFencedCodeBlocks(text: string, blocks: string[]): string {
  return text.replace(/@@MK_FENCE_BLOCK_(\d+)@@/g, (_, idxStr: string) => blocks[Number(idxStr)] ?? '');
}

/**
 * 对非行内代码区域执行文本变换（自动跳过 `` `...` `` 行内代码）。
 */
function transformOutsideInlineCode(text: string, fn: (segment: string) => string): string {
  const parts = text.split(/(`+[^`]*?`+)/g);
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) parts[i] = fn(parts[i]);
  }
  return parts.join('');
}

/**
 * 提取并剥离标准 Markdown 脚注定义 `[^id]: 脚注正文`（支持多行缩进续行）。
 */
export function extractFootnotes(maskedMd: string): FootnoteExtractResult {
  const definitions = new Map<string, string>();
  const lines = maskedMd.split('\n');
  const outLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const m = /^\[\^([^\]]+)\]:[ \t]*(.*)$/.exec(lines[i]);
    if (m) {
      const id = m[1].trim();
      const parts = [m[2]];
      while (i + 1 < lines.length && /^(?: {2,4}|\t)\S/.test(lines[i + 1])) {
        i++;
        parts.push(lines[i].replace(/^(?: {2,4}|\t)/, ''));
      }
      definitions.set(id, parts.join('\n').trim());
    } else {
      outLines.push(lines[i]);
    }
  }

  return { body: outLines.join('\n'), definitions };
}

/**
 * 预处理自定义标题 ID：`### My Great Heading {#custom-id}` → 记录占位标记并在渲染后挂载到 `<h1..h6 id="...">`。
 */
export function preprocessHeadingIds(maskedMd: string): string {
  return maskedMd.replace(/^(#{1,6}[ \t]+.+?)[ \t]+\{#([A-Za-z0-9_\-\u4e00-\u9fff]+)\}[ \t]*$/gm, '$1 @@MK_HID:$2@@');
}

/**
 * 预处理 Markdown 定义列表语法：
 * ```markdown
 * term
 * : definition
 * ```
 * 转为语义化 `<dl><dt>...</dt><dd>...</dd></dl>` HTML 块。
 */
export function preprocessDefinitionLists(maskedMd: string): string {
  const lines = maskedMd.split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const cur = lines[i];
    const next = i + 1 < lines.length ? lines[i + 1] : '';
    const isTermCandidate =
      cur.trim().length > 0 &&
      !/^\s*(#{1,6}\s|>|[-*+]\s|\d+\.\s|\||@@MK_FENCE_BLOCK_|`{3}|~{3}|:\s)/.test(cur) &&
      /^:[ \t]+(.+)$/.test(next);

    if (isTermCandidate) {
      const dlParts: string[] = ['<dl class="md-deflist">'];
      while (i < lines.length) {
        const termLine = lines[i];
        const firstDef = i + 1 < lines.length ? lines[i + 1] : '';
        if (!termLine.trim() || !/^:[ \t]+(.+)$/.test(firstDef)) break;

        dlParts.push(`<dt>${escapeInlineHtml(termLine.trim())}</dt>`);
        i++;
        while (i < lines.length && /^:[ \t]+(.+)$/.test(lines[i])) {
          const defText = lines[i].replace(/^:[ \t]+/, '').trim();
          dlParts.push(`<dd>${renderSimpleInline(defText)}</dd>`);
          i++;
        }
      }
      dlParts.push('</dl>');
      out.push(dlParts.join(''));
      continue;
    }

    out.push(cur);
    i++;
  }

  return out.join('\n');
}

function escapeInlineHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderSimpleInline(s: string): string {
  let r = escapeInlineHtml(s);
  r = replaceEmojiShortcodes(r);
  r = r.replace(/`([^`]+)`/g, '<code>$1</code>');
  r = r.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  r = r.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  r = r.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  r = r.replace(/==([^=]+)==/g, '<mark>$1</mark>');
  r = r.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|#[^)\s]+)\)/g, '<a href="$2">$1</a>');
  return r;
}

/**
 * 预处理 Emoji 短代码与行内脚注引用占位符（避开代码块与行内代码）。
 */
export function preprocessInlineExtensions(
  maskedMd: string,
  footnoteDefs: Map<string, string>
): { text: string; orderedFootnoteIds: string[] } {
  const orderedFootnoteIds: string[] = [];
  const fnIndex = new Map<string, number>();

  const processed = transformOutsideInlineCode(maskedMd, (seg) => {
    // 1. 替换 Emoji 短代码 :smile: -> 😄
    let res = replaceEmojiShortcodes(seg);

    // 2. 替换行内脚注引用 [^id]（仅当存在对应定义时转换，否则保留原文）
    if (footnoteDefs.size > 0) {
      res = res.replace(/(?<!\\)\[\^([^\]]+)\](?!:)/g, (full, rawId: string) => {
        const id = rawId.trim();
        if (!footnoteDefs.has(id)) return full;
        let num = fnIndex.get(id);
        if (!num) {
          orderedFootnoteIds.push(id);
          num = orderedFootnoteIds.length;
          fnIndex.set(id, num);
        }
        const safeId = encodeURIComponent(id);
        return `<sup class="md-fn-ref" id="fnref-${safeId}"><a href="#fn-${safeId}" data-fn-jump="fn-${safeId}" title="跳转到脚注 ${num}">[${num}]</a></sup>`;
      });
    }

    return res;
  });

  return { text: processed, orderedFootnoteIds };
}

/**
 * 后处理 rendered HTML：
 * 1. 将 `@@MK_HID:id@@` 挂载为 `<h1..h6 id="id">` 属性；
 * 2. 附加文末脚注区 `<section class="md-footnotes">`（带返回引用锚点 `↩`）；
 * 3. 为围栏代码块附加语言徽章与一键复制按钮。
 */
export function postprocessExtendedHtml(
  html: string,
  footnoteDefs: Map<string, string>,
  orderedFootnoteIds: string[]
): string {
  // 1. 挂载自定义标题 ID
  let out = html.replace(
    /<(h[1-6])([^>]*)>([\s\S]*?)\s*@@MK_HID:([A-Za-z0-9_\-\u4e00-\u9fff]+)@@\s*<\/\1>/g,
    (_full, tag: string, attrs: string, inner: string, customId: string) => {
      const cleanedAttrs = attrs.replace(/\s+id="[^"]*"/i, '');
      return `<${tag}${cleanedAttrs} id="${escapeInlineHtml(customId)}">${inner}</${tag}>`;
    }
  );

  // 2. 为围栏代码块包上语言头与一键复制按钮（跳过 mermaid 占位块）
  out = out.replace(
    /<pre><code(?:\s+class="language-([^"]+)")?>([\s\S]*?)<\/code><\/pre>/g,
    (_full, lang: string | undefined, codeInner: string) => {
      const label = escapeInlineHtml((lang || 'text').trim());
      return `<div class="md-code-wrap"><div class="md-code-header"><span class="md-code-lang">${label}</span><button type="button" class="md-code-copy-btn">复制</button></div><pre><code class="language-${label}">${codeInner}</code></pre></div>`;
    }
  );

  // 3. 渲染文末脚注区（包含未被引用的定义作为兜底，避免用户刚写定义时看不到）
  if (footnoteDefs.size > 0) {
    const finalOrder = [...orderedFootnoteIds];
    for (const id of footnoteDefs.keys()) {
      if (!finalOrder.includes(id)) finalOrder.push(id);
    }
    const items = finalOrder.map((id) => {
      const safeId = encodeURIComponent(id);
      const body = renderSimpleInline(footnoteDefs.get(id) || '');
      return `<li id="fn-${safeId}"><span class="md-fn-body">${body}</span> <a href="#fnref-${safeId}" data-fn-jump="fnref-${safeId}" class="md-fn-back" title="返回正文引用">↩</a></li>`;
    });
    out += `<section class="md-footnotes"><hr /><ol>${items.join('')}</ol></section>`;
  }

  return out;
}
