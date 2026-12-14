/**
 * 离线 HTML 安全净化器（零外部依赖，兼容浏览器 DOMParser 与 Node.js 单元测试环境）。
 * 用于阻断外部导入或同步笔记在 WebView2 渲染态触发 Stored XSS、内联事件执行与危险协议外跳。
 */

const BLOCKED_TAGS = new Set([
  'script', 'iframe', 'object', 'embed', 'applet', 'base', 'meta',
  'link', 'style', 'form', 'noscript', 'template', 'svg', 'math',
  'audio', 'video', 'source', 'track', 'frame', 'frameset',
  'dialog', 'marquee', 'textarea', 'select', 'option', 'canvas'
]);

/** 渲染层严格允许的安全 HTML 排版标签白名单（DRF-G5 / ADR-007）。 */
const SAFE_HTML_TAGS = new Set([
  'p', 'br', 'hr', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'mark', 'sub', 'sup', 'small', 'big', 'strike', 'tt',
  'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  'a', 'img', 'figure', 'figcaption', 'label', 'section', 'header', 'footer', 'article', 'main', 'aside', 'nav',
  'font', 'center', 'wbr', 'bdi', 'bdo', 'ruby', 'rt', 'rp',
  'kbd', 'abbr', 'cite', 'q', 'time', 'details', 'summary'
]);

const URL_ATTRIBUTES = new Set([
  'href', 'src', 'xlink:href', 'action', 'formaction', 'poster',
  'srcset', 'background', 'data', 'ping'
]);

/** 允许保留的行内 CSS 排版属性白名单（杜绝 position:fixed 覆盖/钓鱼与未知样式注入）。 */
const SAFE_CSS_PROPERTIES = new Set([
  'color', 'background-color', 'font-size', 'font-family', 'font-weight', 'font-style',
  'text-align', 'text-decoration', 'text-indent', 'text-transform', 'line-height', 'letter-spacing',
  'word-break', 'overflow-wrap', 'word-wrap',
  'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right',
  'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
  'width', 'height', 'max-width', 'max-height', 'min-width',
  'border', 'border-color', 'border-width', 'border-style', 'border-radius',
  'vertical-align', 'white-space', 'list-style-type'
]);

const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i;

/** 解码属性内常见 HTML 实体，避免 URL 二次转义或实体绕过协议检查。 */
function decodeBasicHtmlEntities(input: string): string {
  return String(input ?? '')
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);?/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

/** HTML 实体转义，适用于拼接纯文本或属性值场景。 */
export function escapeHtml(input: string): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 校验并净化链接/资源 URL：拒绝 javascript:/vbscript:/file: 及非图片 data: URI。
 * 返回空字符串表示该 URL 被安全策略拦截。
 */
export function sanitizeUrl(rawUrl: string, allowDataImage = false): string {
  const decoded = decodeBasicHtmlEntities(rawUrl);
  const cleaned = decoded.replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim();
  if (!cleaned) return '';

  // 页内锚点与相对路径放行（禁止协议相对 // 外链）
  if (cleaned.startsWith('#')) return cleaned;
  if (cleaned.startsWith('//')) return '';

  const lower = cleaned.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('mailto:')) {
    return cleaned;
  }
  if (allowDataImage && SAFE_DATA_IMAGE_RE.test(cleaned)) {
    return cleaned;
  }
  // 无显式协议头的相对路径放行；其余未知协议一律拦截
  if (!/^[a-z][a-z0-9+.-]*:/i.test(cleaned)) {
    return cleaned;
  }
  return '';
}

/** 净化 srcset 逗号分隔的候选 URL 列表，逐项执行协议校验。 */
function sanitizeSrcset(rawSrcset: string, allowDataImage: boolean): string {
  const parts = decodeBasicHtmlEntities(rawSrcset).split(',');
  const kept: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    const safe = sanitizeUrl(tokens[0], allowDataImage);
    if (!safe) continue;
    const desc = tokens.slice(1).join(' ');
    kept.push(desc ? `${safe} ${desc}` : safe);
  }
  return kept.join(', ');
}

/** 解码 CSS 注释与反斜杠十六进制转义，阻断 u/*x*\/rl(...) 与 \75 rl(...) 绕过。 */
function normalizeCssForCheck(raw: string): string {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\\(.)/g, '$1');
}

/**
 * 净化行内 style 属性（严格白名单）：
 * 仅保留 SAFE_CSS_PROPERTIES 中的安全排版声明，并剥离注释、反斜杠转义、url()/expression() 与任意定位属性。
 */
export function sanitizeInlineStyle(styleValue: string): string {
  const normalized = normalizeCssForCheck(decodeBasicHtmlEntities(styleValue));
  if (!normalized.trim()) return '';

  const safeDecls: string[] = [];
  for (const decl of normalized.split(';')) {
    const colon = decl.indexOf(':');
    if (colon <= 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    if (!prop || !val) continue;
    if (!SAFE_CSS_PROPERTIES.has(prop)) continue;
    if (/expression\s*\(|javascript\s*:|vbscript\s*:|behavior\s*:|-moz-binding|@import|url\s*\(|var\s*\(/i.test(val)) {
      continue;
    }
    if (/[<>\\]/.test(val)) continue;
    safeDecls.push(`${prop}: ${val}`);
  }
  return safeDecls.join('; ');
}

/**
 * 纯字符串首层净化（在无 DOMParser 的 Node 环境与浏览器预处理阶段同时生效）。
 */
export function sanitizeHtmlString(rawHtml: string): string {
  if (!rawHtml) return '';
  let out = String(rawHtml);

  // 1. 移除高危成对标签及其内部全部内容
  out = out.replace(/<(script|iframe|object|embed|applet|style|noscript|template|svg|math|form|frameset|dialog|marquee|textarea|select|option|optgroup|audio|video|canvas)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  // 2. 移除孤立/自闭合高危标签
  out = out.replace(/<\/?(script|iframe|object|embed|applet|base|meta|link|style|form|noscript|template|svg|math|frame|frameset|dialog|marquee|textarea|select|option|optgroup|audio|video|source|track|canvas)\b[^>]*\/?>/gi, '');
  // 3. 移除全部 on* 事件处理器与 srcdoc 属性（兼容 HTML5 合法属性分隔符 `/`）
  out = out.replace(/[\s/]+(?:on[a-z0-9_-]+|srcdoc)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, ' ');
  // 4. 校验 URL 类属性（含 srcset/background/data/ping，先解实体再转义避免 &amp;amp; 双重转义）
  out = out.replace(/[\s/]+(href|src|srcset|background|data|ping|poster|action|formaction)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (_full, attr: string, d?: string, s?: string, u?: string) => {
    const val = d ?? s ?? u ?? '';
    const lowerAttr = attr.toLowerCase();
    if (lowerAttr === 'srcset') {
      const safeSet = sanitizeSrcset(val, true);
      return safeSet ? ` ${attr}="${escapeHtml(safeSet)}"` : ' ';
    }
    const isImgSrc = lowerAttr === 'src';
    const safe = sanitizeUrl(val, isImgSrc);
    if (!safe) return ' ';
    return ` ${attr}="${escapeHtml(safe)}"`;
  });
  // 5. 白名单净化内联 style（覆盖双引号、单引号与无引号写法）
  out = out.replace(/[\s/]+style\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (_full, d?: string, s?: string, u?: string) => {
    const safeStyle = sanitizeInlineStyle(d ?? s ?? u ?? '');
    return safeStyle ? ` style="${escapeHtml(safeStyle)}"` : ' ';
  });

  return out;
}

/**
 * 渲染前 HTML 纵深净化：
 * 1. 先执行纯字符串首层过滤；
 * 2. 在浏览器环境中使用惰性 DOMParser（解析时不执行脚本或图片事件）遍历整棵节点树，按黑名单剥离高危节点、on* 事件与非法 URL。
 */
export function sanitizeHtmlForRender(rawHtml: string): string {
  if (!rawHtml) return '';
  const preCleaned = sanitizeHtmlString(rawHtml);

  if (typeof DOMParser === 'undefined') {
    return preCleaned;
  }

  const doc = new DOMParser().parseFromString(preCleaned, 'text/html');
  const walk = (parent: Element): void => {
    const children = Array.from(parent.children);
    for (const el of children) {
      const tag = el.tagName.toLowerCase();
      if (BLOCKED_TAGS.has(tag)) {
        el.remove();
        continue;
      }
      // 严格元素白名单：仅允许安全排版标签、待办 checkbox <input type="checkbox"> 及代码块复制按钮 <button class="md-code-copy">（DRF-G5）
      const isAllowedCheckbox = tag === 'input' && (el.getAttribute('type') || '').toLowerCase() === 'checkbox';
      const isAllowedCodeCopyBtn = tag === 'button' && el.classList.contains('md-code-copy');
      if (!SAFE_HTML_TAGS.has(tag) && !isAllowedCheckbox && !isAllowedCodeCopyBtn) {
        // 先递归净化其内部子树，再仅剥离外层未知容器标签（保留内部 <p>/<br>/<img> 等合法排版结构，绝不拍平成单行纯文本）
        walk(el);
        el.replaceWith(...Array.from(el.childNodes));
        continue;
      }

      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || name === 'srcdoc') {
          el.removeAttribute(attr.name);
          continue;
        }
        if (URL_ATTRIBUTES.has(name)) {
          const allowDataImg = tag === 'img' && (name === 'src' || name === 'srcset');
          const safe = name === 'srcset'
            ? sanitizeSrcset(attr.value, allowDataImg)
            : sanitizeUrl(attr.value, allowDataImg);
          if (!safe) {
            el.removeAttribute(attr.name);
          } else {
            el.setAttribute(attr.name, safe);
          }
          continue;
        }
        if (name === 'style') {
          const safeStyle = sanitizeInlineStyle(attr.value);
          if (!safeStyle) {
            el.removeAttribute(attr.name);
          } else {
            el.setAttribute(attr.name, safeStyle);
          }
        }
      }

      walk(el);
    }
  };

  walk(doc.body);
  return doc.body.innerHTML;
}
