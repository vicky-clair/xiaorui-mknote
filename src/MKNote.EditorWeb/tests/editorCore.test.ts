import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hostBridge } from '../src/bridge/hostBridge';
import { computeWordCountStats } from '../src/utils/wordCount';
import { clusterVisualRowBoxes } from '../src/utils/visualRowMeasure';
import { escapeHtml, sanitizeHtmlForRender, sanitizeHtmlString, sanitizeInlineStyle, sanitizeUrl } from '../src/utils/htmlSanitizer';
import { DeferredNoteEmitter, installClipboardRegisters, parseVimSetLineNumberOption, resolveVimTargetVisualLine, type VimRegisterControllerLike, type VimRegisterLike } from '../src/utils/vimHelpers';
import { EMOJI_COMPLETION_LIST, lookupEmoji } from '../src/markdown/emojiCatalog';
import {
  extractFootnotes,
  maskFencedCodeBlocks,
  postprocessExtendedHtml,
  preprocessDefinitionLists,
  preprocessHeadingIds,
  preprocessInlineExtensions,
  unmaskFencedCodeBlocks
} from '../src/markdown/mdExtendedSyntax';

describe('MKNote.EditorWeb 安全净化与离线 XSS 防护 (GAR-01 / ADR-007)', () => {
  it('阻断 script / iframe / svg / style 标签与 on* 内联事件处理器', () => {
    const payload = '<p>正常文本</p><script>alert(1)</script><img src="https://vault.mknote.local/attachments/abc" onerror="window.open(\'https://evil.test\')" /><iframe src="https://evil.test"></iframe><svg onload="alert(2)"></svg>';
    const cleaned = sanitizeHtmlForRender(payload);

    assert.match(cleaned, /正常文本/);
    assert.match(cleaned, /https:\/\/vault\.mknote\.local\/attachments\/abc/);
    assert.doesNotMatch(cleaned, /<script/i);
    assert.doesNotMatch(cleaned, /<iframe/i);
    assert.doesNotMatch(cleaned, /<svg/i);
    assert.doesNotMatch(cleaned, /onerror/i);
    assert.doesNotMatch(cleaned, /onload/i);
  });

  it('拦截 javascript: / vbscript: / data:text/html 协议并放行安全图片与锚点', () => {
    assert.strictEqual(sanitizeUrl('javascript:alert(1)'), '');
    assert.strictEqual(sanitizeUrl('  JaVaScRiPt:alert(1)'), '');
    assert.strictEqual(sanitizeUrl('vbscript:msgbox(1)'), '');
    assert.strictEqual(sanitizeUrl('data:text/html,<script>alert(1)</script>', true), '');
    assert.strictEqual(sanitizeUrl('//evil.example/leak.png', true), '');

    assert.strictEqual(sanitizeUrl('#heading-1'), '#heading-1');
    assert.strictEqual(sanitizeUrl('https://vault.mknote.local/attachments/sha256', true), 'https://vault.mknote.local/attachments/sha256');
    assert.strictEqual(sanitizeUrl('data:image/png;base64,iVBORw0KGgo=', true), 'data:image/png;base64,iVBORw0KGgo=');
  });

  it('过滤危险内联 style 中的 url() / expression() 并保留安全颜色样式', () => {
    assert.strictEqual(sanitizeInlineStyle('background: url(https://evil.test/track.png)'), '');
    assert.strictEqual(sanitizeInlineStyle('width: expression(alert(1))'), '');
    assert.strictEqual(sanitizeInlineStyle('color: #1F2328; font-size: 16px'), 'color: #1F2328; font-size: 16px');
  });

  it('escapeHtml 与纯字符串净化正确转义属性注入', () => {
    const escaped = escapeHtml('" onclick="alert(1)" <tag>');
    assert.strictEqual(escaped, '&quot; onclick=&quot;alert(1)&quot; &lt;tag&gt;');

    const badLink = sanitizeHtmlString('<a href="javascript:alert(1)" onclick="steal()">点我</a>');
    assert.doesNotMatch(badLink, /javascript:/i);
    assert.doesNotMatch(badLink, /onclick/i);
    assert.match(badLink, /点我/);
  });

  it('拦截 HTML5 斜杠分隔事件、无引号 style、CSS 转义/position:fixed 与 srcset 绕过，且不二次转义 URL 实体 (CQR-11)', () => {
    const slashXss = sanitizeHtmlString('<img/onerror="alert(1)" src="https://vault.mknote.local/attachments/a" srcset="javascript:alert(2) 2x" style=background:url(https://evil.test/x)>');
    assert.doesNotMatch(slashXss, /onerror/i);
    assert.doesNotMatch(slashXss, /javascript:/i);
    assert.doesNotMatch(slashXss, /evil\.test/i);

    assert.strictEqual(sanitizeInlineStyle('background-image: u/*x*/rl(https://evil.test/1)'), '');
    assert.strictEqual(sanitizeInlineStyle('background: \\75 rl(https://evil.test/2)'), '');
    assert.strictEqual(sanitizeInlineStyle('position: fixed; inset: 0; color: #333'), 'color: #333');

    const ampLink = sanitizeHtmlString('<a href="https://example.com/?a=1&amp;b=2">链接</a>');
    assert.match(ampLink, /href="https:\/\/example\.com\/\?a=1&amp;b=2"/);
    assert.doesNotMatch(ampLink, /&amp;amp;/);
  });
});

describe('MKNote.EditorWeb 双内核 Vim 辅助与固定行号约束 (ADR-005 / RISK-009)', () => {
  it(':set nu / nonu / nu! 正确切换固定行号且触发持久化', () => {
    const on = parseVimSetLineNumberOption('nu', false);
    assert.strictEqual(on.handled, true);
    assert.strictEqual(on.nextShow, true);
    assert.strictEqual(on.shouldPersist, true);

    const off = parseVimSetLineNumberOption('nonumber', true);
    assert.strictEqual(off.handled, true);
    assert.strictEqual(off.nextShow, false);
    assert.strictEqual(off.shouldPersist, true);

    const toggled = parseVimSetLineNumberOption('nu!', true);
    assert.strictEqual(toggled.nextShow, false);
    assert.strictEqual(toggled.shouldPersist, true);
  });

  it(':set rnu / nornu / rnu! 返回固定行号提示且绝不触发持久化', () => {
    for (const opt of ['rnu', 'relativenumber', 'nornu', 'norelativenumber', 'rnu!']) {
      const res = parseVimSetLineNumberOption(opt, true);
      assert.strictEqual(res.handled, true);
      assert.strictEqual(res.shouldPersist, false);
      assert.match(res.feedback, /固定视觉行号/);
    }
  });

  it('Ex 视觉行号跳转地址正确解析并钳制至 1..total（含 . 与 $-N）', () => {
    assert.strictEqual(resolveVimTargetVisualLine('15', 1, 50), 15);
    assert.strictEqual(resolveVimTargetVisualLine('$', 1, 50), 50);
    assert.strictEqual(resolveVimTargetVisualLine('$-2', 1, 50), 48);
    assert.strictEqual(resolveVimTargetVisualLine('.', 12, 50), 12);
    assert.strictEqual(resolveVimTargetVisualLine('.+3', 12, 50), 15);
    assert.strictEqual(resolveVimTargetVisualLine('+4', 10, 50), 14);
    assert.strictEqual(resolveVimTargetVisualLine('-20', 10, 50), 1);
    assert.strictEqual(resolveVimTargetVisualLine('999', 10, 50), 50);
  });

  it('安全覆写已存在的 + / * 剪贴板寄存器而不抛错，且共享 linewise 状态与异常降级', () => {
    let cache = '';
    const written: string[] = [];
    const fakeController: VimRegisterControllerLike = {
      registers: {
        '+': {} as unknown as VimRegisterLike
      }
    };

    const ok = installClipboardRegisters(
      fakeController,
      () => cache,
      (v) => { cache = v; },
      (v) => {
        if (v === 'THROW') throw new Error('clipboard denied');
        written.push(v);
      }
    );

    assert.strictEqual(ok, true);
    assert.ok(fakeController.registers?.['+']);
    assert.ok(fakeController.registers?.['*']);

    fakeController.registers!['+'].setText('第一行', true);
    assert.strictEqual(fakeController.registers!['+'].toString(), '第一行');
    assert.strictEqual(fakeController.registers!['*'].linewise, true);
    assert.deepStrictEqual(written, ['第一行']);

    fakeController.registers!['+'].pushText('\n第二行');
    assert.strictEqual(fakeController.registers!['+'].toString(), '第一行\n第二行');

    // 剪贴板写入抛错时不得中断 Vim 寄存器缓存更新
    assert.doesNotThrow(() => fakeController.registers!['+'].setText('THROW'));
    assert.strictEqual(cache, 'THROW');

    fakeController.registers!['+'].clear();
    assert.strictEqual(fakeController.registers!['+'].toString(), '');
    assert.strictEqual(fakeController.registers!['*'].linewise, false);
  });

  it('DeferredNoteEmitter 静态绑定发起编辑时的 noteId 并在切笔记/保存前安全 flush，杜绝跨笔记覆写 (CQR-01)', async () => {
    const emitted: { noteId: string; content: string }[] = [];
    const emitter = new DeferredNoteEmitter((p) => emitted.push({ noteId: p.noteId, content: p.content }), 40);

    emitter.schedule('note-A', 'A 的新正文', 'A 的新正文');
    assert.strictEqual(emitter.hasPending(), true);

    // 模拟 10ms 后快速切换至 note-B：先 flush 立即落盘至 note-A，再编辑 note-B 绝不串号
    assert.strictEqual(emitter.flush(), true);
    assert.strictEqual(emitter.hasPending(), false);
    assert.deepStrictEqual(emitted, [{ noteId: 'note-A', content: 'A 的新正文' }]);

    emitter.schedule('note-B', 'B 的正文', 'B 的正文');
    await new Promise((r) => setTimeout(r, 70));
    assert.deepStrictEqual(emitted, [
      { noteId: 'note-A', content: 'A 的新正文' },
      { noteId: 'note-B', content: 'B 的正文' }
    ]);
  });
});

describe('MKNote.EditorWeb Markdown 扩展语法、离线 Emoji 与字数统计', () => {
  it('围栏代码块掩码与还原不破坏代码块内容', () => {
    const md = '普通段 :smile:\n```ts\nconst x = ":smile:";\n```\n尾段';
    const { masked, blocks } = maskFencedCodeBlocks(md);
    assert.strictEqual(blocks.length, 1);
    assert.doesNotMatch(masked, /const x/);
    assert.strictEqual(unmaskFencedCodeBlocks(masked, blocks), md);
  });

  it('脚注提取、标题 ID 预处理、定义列表与 HTML 后处理工作正常', () => {
    const src = '## 章节标题 {#sec-1}\n\n正文引用[^1]\n\n术语\n: 术语解释\n\n[^1]: 脚注内容';
    const { body, definitions } = extractFootnotes(src);
    assert.strictEqual(definitions.get('1'), '脚注内容');

    const withHeading = preprocessHeadingIds(body);
    assert.match(withHeading, /@@MK_HID:sec-1@@/);

    const withDef = preprocessDefinitionLists(withHeading);
    assert.match(withDef, /<dl class="md-deflist">/);

    const inline = preprocessInlineExtensions(withDef, definitions);
    assert.deepStrictEqual(inline.orderedFootnoteIds, ['1']);

    const finalHtml = postprocessExtendedHtml(
      '<h2>章节标题 @@MK_HID:sec-1@@</h2><pre><code class="language-ts">const a = 1;</code></pre>',
      definitions,
      inline.orderedFootnoteIds
    );
    assert.match(finalHtml, /id="sec-1"/);
    assert.match(finalHtml, /md-code-copy/);
    assert.match(finalHtml, /脚注内容/);
  });

  it('离线 Emoji 词典支持常用短代码且无网络依赖', () => {
    assert.ok(EMOJI_COMPLETION_LIST.length >= 150);
    assert.strictEqual(lookupEmoji('smile'), '😄');
    assert.strictEqual(lookupEmoji('rocket'), '🚀');
    assert.strictEqual(lookupEmoji('non_existent_emoji_xyz'), undefined);
  });

  it('中日英混合字数统计与 Node 24 下 hostBridge 环境守卫正常', () => {
    const stats = computeWordCountStats('你好世界 Hello World', '');
    assert.strictEqual(stats.cjkChars, 4);
    assert.strictEqual(stats.latinWords, 2);
    assert.strictEqual(stats.wordStyleTotal, 6);

    assert.doesNotThrow(() => hostBridge.postEvent('test.ping', { ok: true }));
  });

  it('clusterVisualRowBoxes 按视觉折行正确聚类同行盒并过滤空矩形 (DRF-G4)', () => {
    const rows = clusterVisualRowBoxes([
      { top: 100, bottom: 122, left: 0, right: 80 },
      { top: 102, bottom: 124, left: 82, right: 142 }, // 同视觉行合并
      { top: 100, bottom: 100, left: 0, right: 50 },   // 零高度过滤
      { top: 130, bottom: 154, left: 0, right: 90 },   // 第二视觉行
      { top: 162, bottom: 184, left: 0, right: 40 }    // 第三视觉行
    ]);
    assert.strictEqual(rows.length, 3);
    assert.strictEqual(rows[0].top, 100);
    assert.strictEqual(rows[0].bottom, 124);
    assert.strictEqual(rows[1].top, 130);
    assert.strictEqual(rows[2].top, 162);
  });

  it('htmlSanitizer 严格过滤 dialog/marquee/textarea 等非白名单危险标签，同时保留 text-indent 与前导冒号行号解析', () => {
    const dirty = '<p style="text-indent: 2em">安全文本</p><dialog open>弹窗劫持</dialog><textarea>注入</textarea><marquee>滚动</marquee>';
    const clean = sanitizeHtmlString(dirty);
    assert.match(clean, /安全文本/);
    assert.match(clean, /text-indent:\s*2em/);
    assert.doesNotMatch(clean, /<dialog/i);
    assert.doesNotMatch(clean, /<textarea/i);
    assert.doesNotMatch(clean, /<marquee/i);
    assert.strictEqual(resolveVimTargetVisualLine(':15', 3, 40), 15);
    assert.strictEqual(resolveVimTargetVisualLine('::8', 3, 40), 8);
  });
});
