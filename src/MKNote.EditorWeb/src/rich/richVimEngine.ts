import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { hostBridge } from '../bridge/hostBridge';
import type { VimStatusCallbacks } from '../markdown/markdownEditor';
import { collectRichLines, getCurrentRichLineIndex, RichLineInfo } from './richLineNumbers';

export type RichVimMode = 'normal' | 'insert' | 'visual' | 'visual-line' | 'replace';

export interface RichVimRegister {
  text: string;
  linewise: boolean;
}

export interface RichVimLineNumberBridge {
  getShowLineNumbers: () => boolean;
  getRelativeLineNumbers: () => boolean;
  setLineNumbers: (show: boolean, relative: boolean, notifyHost: boolean) => void;
}

interface CharSearchState {
  type: 'f' | 'F' | 't' | 'T';
  char: string;
}

interface RecordedKey {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

const MATCH_PAIRS: Record<string, { close: string; dir: 1 | -1 }> = {
  '(': { close: ')', dir: 1 },
  ')': { close: '(', dir: -1 },
  '[': { close: ']', dir: 1 },
  ']': { close: '[', dir: -1 },
  '{': { close: '}', dir: 1 },
  '}': { close: '{', dir: -1 },
  '<': { close: '>', dir: 1 },
  '>': { close: '<', dir: -1 },
  '（': { close: '）', dir: 1 },
  '）': { close: '（', dir: -1 },
  '【': { close: '】', dir: 1 },
  '】': { close: '【', dir: -1 },
  '《': { close: '》', dir: 1 },
  '》': { close: '《', dir: -1 }
};

function isImeComposing(e: KeyboardEvent): boolean {
  return e.isComposing || e.key === 'Process' || e.keyCode === 229;
}

function isWordChar(ch: string): boolean {
  return /[\w\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(ch);
}

function isWhitespace(ch: string): boolean {
  return /\s/.test(ch);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * 富文本编辑器完整 Vim 引擎（参照 Vim Cheat Sheet 全面实现）：
 * 支持 Normal / Insert / Visual / Visual-Line / Replace 五种模式、数字次数前缀、
 * 全部常用移动与文本对象、寄存器（含系统剪贴板 "+）、标记与跳转历史、宏录制回放、
 * 点命令重复、查找替换与行号跳转 (:N / :$ / :+N / :3,5d / :g/pat/d / :%s/old/new/g / :set nu/rnu / 标签页命令)。
 */
export class RichVimEngine {
  private enabled = false;
  private jkEscape = true;
  private insertEscapeSeq = 'jk';
  private normalRemaps = new Map<string, string>();

  private mode: RichVimMode = 'normal';
  private oneShotNormal = false;
  private countStr = '';
  private pendingOp = ''; // '', 'd', 'c', 'y', '>', '<', '=', 'g', 'g~', 'gu', 'gU', 'z', 'f', 'F', 't', 'T', 'r', 'm', '`', "'", 'q', '@', '"', 'Z', 'ci', 'ca', 'di', 'da', 'yi', 'ya', '>i', '>a', '<i', '<a', 'i', 'a', 'df', 'dF', 'dt', 'dT', 'cf', ..., 'ctrlR'
  private activeRegister = '"';

  private registers = new Map<string, RichVimRegister>();
  private marks = new Map<string, number>();
  private jumpList: number[] = [];
  private jumpIndex = -1;
  private lastJumpPos: number | null = null;
  private lastEditPos: number | null = null;

  private lastSearchQuery = '';
  private lastSearchBackward = false;
  private lastCharSearch: CharSearchState | null = null;
  private lastExCommand = '';

  private visualAnchorPos = 1;
  private visualAnchorLine = 0;

  private recordingMacroReg: string | null = null;
  private macroBuffer: RecordedKey[] = [];
  private macros = new Map<string, RecordedKey[]>();
  private lastMacroReg: string | null = null;
  private isPlayingMacro = false;

  private lastEditFn: (() => void) | null = null;

  private lastInsertKey = '';
  private lastInsertKeyTime = 0;
  private insertCtrlRPending = false;

  constructor(
    private readonly getEditor: () => Editor | null,
    private readonly hostEl: HTMLElement,
    private readonly containerEl: HTMLElement,
    private readonly cmdInput: HTMLInputElement,
    private readonly vimCallbacks: VimStatusCallbacks,
    private readonly lineNumberBridge: RichVimLineNumberBridge
  ) {
    this.wireKeydown();
    this.wireCmdLine();
  }

  setConfig(enabled: boolean, jkEscape: boolean, customMappings?: { id?: string; mode: string; lhs: string; rhs: string }[]): void {
    this.enabled = enabled;
    this.jkEscape = jkEscape;
    this.insertEscapeSeq = 'jk';
    this.normalRemaps.clear();

    for (const m of customMappings || []) {
      if (m.mode === 'insert' && m.rhs === '<Esc>' && m.lhs.length === 2) {
        this.insertEscapeSeq = m.lhs;
      } else if (m.mode === 'normal' && m.lhs && m.rhs) {
        this.normalRemaps.set(m.lhs, m.rhs);
      }
    }

    this.resetPendingState();
    this.mode = enabled ? 'normal' : 'insert';
    this.syncVisualState();
  }

  onDocumentLoaded(): void {
    this.marks.clear();
    this.jumpList = [];
    this.jumpIndex = -1;
    this.lastJumpPos = null;
    this.lastEditPos = null;
    this.resetPendingState();
    if (this.enabled) {
      this.mode = 'normal';
    }
    this.syncVisualState();
  }

  getMode(): RichVimMode {
    return this.mode;
  }

  private resetPendingState(): void {
    this.countStr = '';
    this.pendingOp = '';
    this.activeRegister = '"';
    this.insertCtrlRPending = false;
  }

  private updateKeyBufferDisplay(): void {
    const regPrefix = this.activeRegister !== '"' ? `"${this.activeRegister}` : '';
    const recPrefix = this.recordingMacroReg ? `[REC @${this.recordingMacroReg}] ` : '';
    this.vimCallbacks.onKeyBufferChanged(`${recPrefix}${regPrefix}${this.countStr}${this.pendingOp}`);
  }

  private syncVisualState(): void {
    const pm = this.hostEl.querySelector('.ProseMirror');
    pm?.classList.toggle('vim-normal-mode', this.enabled && this.mode === 'normal');
    pm?.classList.toggle('vim-replace-mode', this.enabled && this.mode === 'replace');
    pm?.classList.toggle('vim-visual-mode', this.enabled && (this.mode === 'visual' || this.mode === 'visual-line'));
    if (this.enabled) {
      const label = this.mode === 'visual-line' ? 'visual line' : this.mode;
      this.vimCallbacks.onModeChanged(label);
      this.updateKeyBufferDisplay();
    }
  }

  private getCount(defaultVal = 1): number {
    const n = parseInt(this.countStr, 10);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 5000) : defaultVal;
  }

  private hasExplicitCount(): boolean {
    return this.countStr.length > 0;
  }

  private pushJump(pos: number): void {
    const editor = this.getEditor();
    if (!editor) return;
    const clamped = Math.max(1, Math.min(pos, Math.max(1, editor.state.doc.content.size)));
    this.lastJumpPos = clamped;
    if (this.jumpIndex >= 0 && this.jumpList[this.jumpIndex] === clamped) return;
    if (this.jumpIndex < this.jumpList.length - 1) {
      this.jumpList = this.jumpList.slice(0, this.jumpIndex + 1);
    }
    this.jumpList.push(clamped);
    if (this.jumpList.length > 80) this.jumpList.shift();
    this.jumpIndex = this.jumpList.length - 1;
  }

  private setRegister(regName: string, text: string, linewise: boolean, isYank: boolean): void {
    if (regName === '_') return; // 黑洞寄存器
    const entry: RichVimRegister = { text, linewise };
    this.registers.set('"', entry);
    if (isYank) this.registers.set('0', entry);
    else if (!linewise) this.registers.set('-', entry);

    if (regName === '+' || regName === '*') {
      this.registers.set('+', entry);
      this.registers.set('*', entry);
      try { navigator.clipboard?.writeText(text).catch(() => {}); } catch { }
    } else if (/^[a-z]$/.test(regName)) {
      this.registers.set(regName, entry);
    } else if (/^[A-Z]$/.test(regName)) {
      const lower = regName.toLowerCase();
      const prev = this.registers.get(lower);
      const sep = (prev?.linewise || linewise) ? '\n' : '';
      this.registers.set(lower, {
        text: prev ? `${prev.text}${sep}${text}` : text,
        linewise: prev ? (prev.linewise || linewise) : linewise
      });
    }
  }

  private getRegister(regName: string): RichVimRegister | null {
    if (regName === '/') return this.lastSearchQuery ? { text: this.lastSearchQuery, linewise: false } : null;
    if (regName === ':') return this.lastExCommand ? { text: this.lastExCommand, linewise: false } : null;
    const key = /^[A-Z]$/.test(regName) ? regName.toLowerCase() : (regName || '"');
    return this.registers.get(key) ?? this.registers.get('"') ?? null;
  }

  private setCursorPos(pos: number, extendVisual = false): void {
    const editor = this.getEditor();
    if (!editor) return;
    const docSize = editor.state.doc.content.size;
    const clamped = Math.max(0, Math.min(pos, docSize));

    try {
      if (extendVisual && this.mode === 'visual') {
        const anchor = Math.max(0, Math.min(this.visualAnchorPos, docSize));
        const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, anchor, clamped)).scrollIntoView();
        editor.view.dispatch(tr);
      } else if (extendVisual && this.mode === 'visual-line') {
        const lines = collectRichLines(editor);
        const curIdx = this.findLineIndexByPos(lines, clamped);
        const minIdx = Math.min(this.visualAnchorLine, curIdx);
        const maxIdx = Math.max(this.visualAnchorLine, curIdx);
        const startLine = lines[minIdx];
        const endLine = lines[maxIdx];
        if (startLine && endLine) {
          const anchor = curIdx >= this.visualAnchorLine ? startLine.from : endLine.to;
          const head = curIdx >= this.visualAnchorLine ? endLine.to : startLine.from;
          const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, anchor, head)).scrollIntoView();
          editor.view.dispatch(tr);
        }
      } else {
        const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, clamped)).scrollIntoView();
        editor.view.dispatch(tr);
      }
    } catch {
      editor.commands.setTextSelection(clamped);
    }
  }

  private findLineIndexByPos(lines: RichLineInfo[], pos: number): number {
    for (let i = 0; i < lines.length; i++) {
      if (pos >= lines[i].from && pos <= lines[i].to) return i;
      if (pos >= lines[i].nodePos && pos < lines[i].nodeEnd && !lines[i].isCodeLine) return i;
    }
    for (let i = lines.length - 1; i >= 0; i--) {
      if (pos >= lines[i].from) return i;
    }
    return 0;
  }

  /** 跳转到 1-based 行号并聚焦首个非空字符。 */
  jumpToLine(lineNumber: number, recordJump = true): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    if (lines.length === 0) return;

    if (recordJump) this.pushJump(editor.state.selection.head);
    const clampedIdx = Math.max(0, Math.min(lineNumber - 1, lines.length - 1));
    const target = lines[clampedIdx];
    const firstNonBlank = target.text.search(/\S/);
    const pos = target.from + (firstNonBlank >= 0 ? firstNonBlank : 0);
    this.setCursorPos(pos, this.mode === 'visual' || this.mode === 'visual-line');
    this.vimCallbacks.onStatusFeedback(`已跳转至第 ${target.lineNo} / ${lines.length} 行`);
  }

  private openCmdLine(prefix: ':' | '/' | '?'): void {
    this.cmdInput.value = prefix;
    this.cmdInput.classList.remove('hidden');
    this.cmdInput.focus();
    this.cmdInput.setSelectionRange(1, 1);
  }

  private closeCmdLine(): void {
    this.cmdInput.value = '';
    this.cmdInput.classList.add('hidden');
    this.getEditor()?.commands.focus();
  }

  private wireCmdLine(): void {
    this.cmdInput?.addEventListener('keydown', (e) => {
      if (!this.enabled || this.hostEl.closest('#rich-container')?.classList.contains('hidden')) return;
      if (isImeComposing(e)) return;

      if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'c' || e.key === '['))) {
        e.preventDefault();
        this.closeCmdLine();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const raw = this.cmdInput.value.trim();
        this.closeCmdLine();
        this.executeExOrSearch(raw);
      }
    });
  }

  private executeExOrSearch(rawInput: string): void {
    if (!rawInput) return;
    const normalized = rawInput.startsWith('：') ? `:${rawInput.slice(1)}` : rawInput;

    if (normalized.startsWith(':')) {
      const cmd = normalized.slice(1).trim();
      this.lastExCommand = cmd;
      this.executeExCommand(cmd);
    } else if (normalized.startsWith('/')) {
      const pattern = normalized.slice(1);
      if (pattern) {
        this.lastSearchQuery = pattern;
        this.lastSearchBackward = false;
        this.searchInDoc(pattern, false);
      }
    } else if (normalized.startsWith('?')) {
      const pattern = normalized.slice(1);
      if (pattern) {
        this.lastSearchQuery = pattern;
        this.lastSearchBackward = true;
        this.searchInDoc(pattern, true);
      }
    }
  }

  private parseLineAddress(spec: string, curLine1: number, totalLines: number): number | null {
    const s = spec.trim();
    if (!s) return null;
    if (s === '.') return curLine1;
    if (s === '$') return totalLines;
    if (/^\d+$/.test(s)) return Math.max(1, Math.min(parseInt(s, 10), totalLines));
    const rel = /^([.|$]?)([+-])(\d*)$/.exec(s);
    if (rel) {
      const base = rel[1] === '$' ? totalLines : curLine1;
      const delta = rel[3] ? parseInt(rel[3], 10) : 1;
      const val = rel[2] === '+' ? base + delta : base - delta;
      return Math.max(1, Math.min(val, totalLines));
    }
    if (s.startsWith("'") && s.length === 2) {
      const markPos = this.marks.get(s[1]);
      const editor = this.getEditor();
      if (markPos !== undefined && editor) {
        const lines = collectRichLines(editor);
        return this.findLineIndexByPos(lines, markPos) + 1;
      }
    }
    return null;
  }

  private executeExCommand(cmd: string): void {
    const editor = this.getEditor();
    if (!editor || !cmd) return;

    const lines = collectRichLines(editor);
    const totalLines = Math.max(1, lines.length);
    const curLine1 = getCurrentRichLineIndex(editor, lines) + 1;

    // 1. 纯行号 / 相对偏移 / 末行跳转：:15 / :$ / :+5 / :-3 / :'a
    const directJump = this.parseLineAddress(cmd, curLine1, totalLines);
    if (directJump !== null && !cmd.includes(',') && !cmd.includes(' ')) {
      this.jumpToLine(directJump, true);
      return;
    }

    // 2. 全局匹配删除：:g/pattern/d, :g!/pattern/d, :v/pattern/d
    const globalDel = /^(g!?|v)\/(.+?)\/d(?:elete)?$/i.exec(cmd);
    if (globalDel) {
      const invert = globalDel[1].toLowerCase() === 'g!' || globalDel[1].toLowerCase() === 'v';
      const pat = globalDel[2];
      let regex: RegExp;
      try {
        regex = new RegExp(pat.startsWith('\\v') ? pat.slice(2) : pat);
      } catch {
        this.vimCallbacks.onStatusFeedback(`正则表达式无效: ${pat}`);
        return;
      }
      const kept = lines.filter((l) => invert ? regex.test(l.text) : !regex.test(l.text));
      const deletedCount = lines.length - kept.length;
      if (deletedCount > 0) {
        const html = kept.length > 0
          ? kept.map((l) => `<p>${escapeHtml(l.text) || '<br>'}</p>`).join('')
          : '<p></p>';
        editor.commands.setContent(html, true);
      }
      this.vimCallbacks.onStatusFeedback(`:${cmd} 已删除 ${deletedCount} 行`);
      return;
    }

    // 3. 范围替换：:s/old/new/g, :%s/old/new/gi, :3,10s/old/new/g
    const subMatch = /^(%|[\d.$+-]+(?:,[\d.$+-]+)?)?s\/((?:\\\/|[^/])+)\/((?:\\\/|[^/])*)(?:\/([gic]*))?$/.exec(cmd);
    if (subMatch) {
      const rangeStr = subMatch[1] || '.';
      const rawPattern = subMatch[2].replace(/\\\//g, '/');
      const replacement = subMatch[3].replace(/\\\//g, '/');
      const flags = subMatch[4] || '';
      const isGlobal = flags.includes('g');
      const ignoreCase = flags.includes('i');

      let startLine = curLine1;
      let endLine = curLine1;
      if (rangeStr === '%') {
        startLine = 1;
        endLine = totalLines;
      } else if (rangeStr.includes(',')) {
        const [a, b] = rangeStr.split(',');
        startLine = this.parseLineAddress(a, curLine1, totalLines) ?? curLine1;
        endLine = this.parseLineAddress(b, curLine1, totalLines) ?? curLine1;
        if (startLine > endLine) [startLine, endLine] = [endLine, startLine];
      } else {
        startLine = this.parseLineAddress(rangeStr, curLine1, totalLines) ?? curLine1;
        endLine = startLine;
      }

      let regex: RegExp;
      try {
        const src = rawPattern.startsWith('\\v') ? rawPattern.slice(2) : rawPattern;
        regex = new RegExp(src, `${isGlobal ? 'g' : ''}${ignoreCase ? 'i' : ''}`);
      } catch {
        this.vimCallbacks.onStatusFeedback(`替换正则无效: ${rawPattern}`);
        return;
      }

      let replacedCount = 0;
      const tr = editor.state.tr;
      for (let i = endLine - 1; i >= startLine - 1; i--) {
        const info = lines[i];
        if (!info || !info.text) continue;
        const nextText = info.text.replace(regex, (...args) => {
          replacedCount++;
          return replacement.replace(/&/g, args[0]);
        });
        if (nextText !== info.text) {
          tr.insertText(nextText, info.from, info.to);
        }
      }
      if (replacedCount > 0) {
        editor.view.dispatch(tr);
        this.lastEditPos = editor.state.selection.head;
      }
      this.vimCallbacks.onStatusFeedback(`:${cmd} 已替换 ${replacedCount} 处`);
      return;
    }

    // 4. 范围删除 / 复制：:3,5d, :.,$d, :.,1d, :%d, :3,5y
    const rangeAct = /^(%|[\d.$+-]+(?:,[\d.$+-]+)?)?\s*(d|del|delete|y|yank)$/i.exec(cmd);
    if (rangeAct) {
      const rangeStr = rangeAct[1] || '.';
      const op = rangeAct[2].toLowerCase().startsWith('y') ? 'y' : 'd';
      let startLine = curLine1;
      let endLine = curLine1;
      if (rangeStr === '%') {
        startLine = 1;
        endLine = totalLines;
      } else if (rangeStr.includes(',')) {
        const [a, b] = rangeStr.split(',');
        startLine = this.parseLineAddress(a, curLine1, totalLines) ?? curLine1;
        endLine = this.parseLineAddress(b, curLine1, totalLines) ?? curLine1;
        if (startLine > endLine) [startLine, endLine] = [endLine, startLine];
      } else {
        startLine = this.parseLineAddress(rangeStr, curLine1, totalLines) ?? curLine1;
        endLine = startLine;
      }
      const slice = lines.slice(startLine - 1, endLine);
      const joined = slice.map((l) => l.text).join('\n');
      if (op === 'y') {
        this.setRegister('"', joined, true, true);
        this.vimCallbacks.onStatusFeedback(`:${cmd} 已复制第 ${startLine}-${endLine} 行（共 ${slice.length} 行）`);
      } else {
        this.setRegister('"', joined, true, false);
        this.deleteLineRange(startLine - 1, endLine - 1);
        this.vimCallbacks.onStatusFeedback(`:${cmd} 已删除第 ${startLine}-${endLine} 行（共 ${slice.length} 行）`);
      }
      return;
    }

    // 5. :set 选项（行号 / 相对行号）
    const setMatch = /^se(?:t|tlocal|tglobal)?\s+(.+)$/i.exec(cmd);
    if (setMatch) {
      const opt = setMatch[1].trim().toLowerCase();
      const curNu = this.lineNumberBridge.getShowLineNumbers();
      const curRnu = this.lineNumberBridge.getRelativeLineNumbers();
      if (opt === 'nu' || opt === 'number') {
        this.lineNumberBridge.setLineNumbers(true, curRnu, true);
        this.vimCallbacks.onStatusFeedback(':set number 已开启文档行号');
      } else if (opt === 'nonu' || opt === 'nonumber') {
        this.lineNumberBridge.setLineNumbers(false, curRnu, true);
        this.vimCallbacks.onStatusFeedback(':set nonumber 已关闭绝对行号');
      } else if (opt === 'nu!' || opt === 'number!') {
        this.lineNumberBridge.setLineNumbers(!curNu, curRnu, true);
        this.vimCallbacks.onStatusFeedback(!curNu ? ':set number 已开启文档行号' : ':set nonumber 已关闭绝对行号');
      } else if (opt === 'rnu' || opt === 'relativenumber') {
        this.lineNumberBridge.setLineNumbers(curNu, true, true);
        this.vimCallbacks.onStatusFeedback(':set relativenumber 已开启相对行号');
      } else if (opt === 'nornu' || opt === 'norelativenumber') {
        this.lineNumberBridge.setLineNumbers(curNu, false, true);
        this.vimCallbacks.onStatusFeedback(':set norelativenumber 已关闭相对行号');
      } else if (opt === 'rnu!' || opt === 'relativenumber!') {
        this.lineNumberBridge.setLineNumbers(curNu, !curRnu, true);
        this.vimCallbacks.onStatusFeedback(!curRnu ? ':set relativenumber 已开启相对行号' : ':set norelativenumber 已关闭相对行号');
      } else {
        this.vimCallbacks.onStatusFeedback(`支持 :set nu / nonu / rnu / nornu`);
      }
      return;
    }

    // 6. 常规 Ex 命令（保存、退出、标签页、帮助、排序、寄存器、标记、跳转历史）
    const parts = cmd.split(/\s+/);
    const name = parts[0].toLowerCase();
    const arg = parts.slice(1).join(' ').trim();

    switch (name) {
      case 'w':
      case 'write':
        hostBridge.postEvent('doc.forceSaveRequested');
        this.vimCallbacks.onStatusFeedback(':w 已写入并创建本地版本快照');
        break;
      case 'wq':
      case 'x':
      case 'xit':
        hostBridge.postEvent('vim.hostAction', { action: 'saveAndCloseTab' });
        this.vimCallbacks.onStatusFeedback(`:${name} 已保存并关闭当前标签`);
        break;
      case 'q':
      case 'q!':
      case 'quit':
      case 'quit!':
      case 'clo':
      case 'close':
      case 'tabc':
      case 'tabclose':
      case 'bd':
      case 'bdelete':
        hostBridge.postEvent('vim.hostAction', { action: 'closeTab' });
        this.vimCallbacks.onStatusFeedback(`:${name} 关闭当前标签页`);
        break;
      case 'wqa':
      case 'wqall':
      case 'qa':
      case 'qa!':
        hostBridge.postEvent('vim.hostAction', { action: 'saveAndCloseAllTabs' });
        this.vimCallbacks.onStatusFeedback(`:${name} 已保存并关闭全部标签页`);
        break;
      case 'sav':
      case 'saveas':
        hostBridge.postEvent('vim.hostAction', { action: 'exportNote' });
        this.vimCallbacks.onStatusFeedback(':saveas 打开导出/另存为窗口');
        break;
      case 'h':
      case 'help':
        hostBridge.postEvent('vim.hostAction', { action: 'openVimHelp', query: arg });
        this.vimCallbacks.onStatusFeedback(':help 已打开 Vim 快捷键指南');
        break;
      case 'tabnew':
      case 'e':
      case 'edit':
        hostBridge.postEvent('vim.hostAction', { action: 'newTab', title: arg });
        this.vimCallbacks.onStatusFeedback(`:${name} 新建笔记标签`);
        break;
      case 'tabn':
      case 'tabnext':
      case 'bn':
      case 'bnext':
        hostBridge.postEvent('vim.hostAction', { action: 'nextTab' });
        break;
      case 'tabp':
      case 'tabprevious':
      case 'bp':
      case 'bprevious':
        hostBridge.postEvent('vim.hostAction', { action: 'prevTab' });
        break;
      case 'tabo':
      case 'tabonly':
        hostBridge.postEvent('vim.hostAction', { action: 'closeOtherTabs' });
        this.vimCallbacks.onStatusFeedback(':tabonly 已关闭其他标签页');
        break;
      case 'tabm':
      case 'tabmove':
        hostBridge.postEvent('vim.hostAction', { action: 'moveTab', index: parseInt(arg || '0', 10) });
        break;
      case 'b':
      case 'buffer':
        if (/^\d+$/.test(arg)) {
          hostBridge.postEvent('vim.hostAction', { action: 'gotoTab', index: parseInt(arg, 10) });
        } else if (arg) {
          hostBridge.postEvent('vim.hostAction', { action: 'gotoTabByTitle', title: arg });
        }
        break;
      case 'ls':
      case 'buffers':
        hostBridge.postEvent('vim.hostAction', { action: 'listTabs' });
        break;
      case 'noh':
      case 'nohlsearch':
        this.lastSearchQuery = '';
        window.getSelection()?.collapseToEnd();
        this.vimCallbacks.onStatusFeedback(':noh 已清除搜索高亮');
        break;
      case 'sor':
      case 'sort': {
        const sorted = lines.map((l) => l.text).sort((a, b) => a.localeCompare(b, 'zh-CN'));
        editor.commands.setContent(sorted.map((l) => `<p>${escapeHtml(l) || '<br>'}</p>`).join(''), true);
        this.vimCallbacks.onStatusFeedback(':sort 已按行升序排序');
        break;
      }
      case 'reg':
      case 'registers': {
        const summary = Array.from(this.registers.entries())
          .filter(([, v]) => v.text.length > 0)
          .slice(0, 6)
          .map(([k, v]) => `"${k}=${v.text.replace(/\n/g, '↵').slice(0, 18)}`)
          .join('  ');
        this.vimCallbacks.onStatusFeedback(summary ? `寄存器: ${summary}` : '寄存器为空');
        break;
      }
      case 'marks': {
        const summary = Array.from(this.marks.entries())
          .map(([k, pos]) => `'${k}:L${this.findLineIndexByPos(lines, pos) + 1}`)
          .join('  ');
        this.vimCallbacks.onStatusFeedback(summary ? `标记: ${summary}` : '暂无已设置的标记 (按 ma 设置)');
        break;
      }
      case 'ju':
      case 'jumps': {
        const summary = this.jumpList
          .slice(-6)
          .map((pos, idx) => `#${idx + 1}:L${this.findLineIndexByPos(lines, pos) + 1}`)
          .join(' → ');
        this.vimCallbacks.onStatusFeedback(summary ? `跳转历史: ${summary}` : '跳转历史为空');
        break;
      }
      case 'u':
      case 'undo':
        editor.chain().focus().undo().run();
        this.vimCallbacks.onStatusFeedback(':undo 撤销');
        break;
      case 'red':
      case 'redo':
        editor.chain().focus().redo().run();
        this.vimCallbacks.onStatusFeedback(':redo 重做');
        break;
      default:
        this.vimCallbacks.onStatusFeedback(`未知命令 :${cmd}（支持 :行号 / :w / :q / :wq / :set nu / :%s/旧/新/g / :3,5d / :tabn / :h）`);
        break;
    }
  }

  private searchInDoc(pattern: string, backward: boolean): void {
    const editor = this.getEditor();
    if (!editor || !pattern) return;

    const lines = collectRichLines(editor);
    let regex: RegExp;
    try {
      const src = pattern.startsWith('\\v') ? pattern.slice(2) : escapeRegExp(pattern);
      regex = new RegExp(src, 'gi');
    } catch {
      this.vimCallbacks.onStatusFeedback(`搜索表达式无效: ${pattern}`);
      return;
    }

    const matches: { from: number; to: number; lineNo: number }[] = [];
    for (const l of lines) {
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(l.text)) !== null) {
        if (m[0].length === 0) {
          regex.lastIndex++;
          continue;
        }
        matches.push({ from: l.from + m.index, to: l.from + m.index + m[0].length, lineNo: l.lineNo });
      }
    }

    if (matches.length === 0) {
      this.vimCallbacks.onStatusFeedback(`${backward ? '?' : '/'}${pattern} 未找到匹配项`);
      return;
    }

    const curPos = editor.state.selection.head;
    this.pushJump(curPos);

    let chosen = matches[0];
    if (!backward) {
      chosen = matches.find((m) => m.from > curPos) ?? matches[0];
    } else {
      const prevs = matches.filter((m) => m.from < curPos);
      chosen = prevs.length > 0 ? prevs[prevs.length - 1] : matches[matches.length - 1];
    }

    const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, chosen.from, chosen.to)).scrollIntoView();
    editor.view.dispatch(tr);
    const idx = matches.indexOf(chosen) + 1;
    this.vimCallbacks.onStatusFeedback(`${backward ? '?' : '/'}${pattern} [${idx}/${matches.length}] 第 ${chosen.lineNo} 行 (n/N 切换)`);
  }

  private wireKeydown(): void {
    this.hostEl.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (isImeComposing(e)) return;
      this.handleKeyEvent(e);
    }, true);
  }

  private handleKeyEvent(e: KeyboardEvent): void {
    const editor = this.getEditor();
    if (!editor) return;

    // 录制宏（跳过停止录制的 q 本身，由 normal 分支处理）
    if (this.recordingMacroReg && !this.isPlayingMacro) {
      if (!(this.mode === 'normal' && !this.pendingOp && e.key === 'q' && !e.ctrlKey && !e.altKey && !e.metaKey)) {
        this.macroBuffer.push({
          key: e.key,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          metaKey: e.metaKey
        });
      }
    }

    if (this.mode === 'insert') {
      this.handleInsertKey(e, editor);
      return;
    }

    if (this.mode === 'replace') {
      this.handleReplaceKey(e, editor);
      return;
    }

    this.handleNormalOrVisualKey(e, editor);
  }

  private handleInsertKey(e: KeyboardEvent, editor: Editor): void {
    // Ctrl+r{reg} 等待寄存器名
    if (this.insertCtrlRPending) {
      e.preventDefault();
      this.insertCtrlRPending = false;
      this.pendingOp = '';
      this.updateKeyBufferDisplay();
      if (e.key === 'Escape') return;
      if (e.key === '+' || e.key === '*') {
        navigator.clipboard?.readText().then((txt) => {
          if (txt) editor.chain().focus().insertContent(txt).run();
        }).catch(() => {});
        return;
      }
      const reg = this.getRegister(e.key);
      if (reg?.text) {
        editor.chain().focus().insertContent(reg.text).run();
      }
      return;
    }

    if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'c' || e.key === '['))) {
      e.preventDefault();
      this.lastEditPos = editor.state.selection.head;
      this.mode = 'normal';
      this.resetPendingState();
      this.syncVisualState();
      return;
    }

    if (e.ctrlKey && !e.altKey && !e.metaKey) {
      const lk = e.key.toLowerCase();
      if (lk === 'h') {
        e.preventDefault();
        const { from } = editor.state.selection;
        if (from > 1) editor.chain().focus().deleteRange({ from: from - 1, to: from }).run();
        return;
      }
      if (lk === 'w') {
        e.preventDefault();
        const { $from } = editor.state.selection;
        const textBefore = $from.parent.textContent.slice(0, $from.parentOffset);
        const trimmed = textBefore.replace(/\s+$/, '');
        const match = /[\w\u4e00-\u9fff]+$|[^\s\w\u4e00-\u9fff]+$/.exec(trimmed);
        const delLen = match ? (textBefore.length - match.index) : textBefore.length;
        if (delLen > 0) {
          editor.chain().focus().deleteRange({ from: $from.pos - delLen, to: $from.pos }).run();
        }
        return;
      }
      if (lk === 'j') {
        e.preventDefault();
        editor.chain().focus().splitBlock().run();
        return;
      }
      if (lk === 't') {
        e.preventDefault();
        this.indentLines(1, true);
        return;
      }
      if (lk === 'd') {
        e.preventDefault();
        this.indentLines(1, false);
        return;
      }
      if (lk === 'r') {
        e.preventDefault();
        this.insertCtrlRPending = true;
        this.pendingOp = '^R';
        this.updateKeyBufferDisplay();
        return;
      }
      if (lk === 'o') {
        e.preventDefault();
        this.oneShotNormal = true;
        this.mode = 'normal';
        this.resetPendingState();
        this.syncVisualState();
        this.vimCallbacks.onStatusFeedback('Ctrl+O 临时普通模式（执行一条命令后返回插入）');
        return;
      }
    }

    const esc1 = this.insertEscapeSeq[0];
    const esc2 = this.insertEscapeSeq[1];
    if (this.jkEscape && !e.ctrlKey && !e.altKey && !e.metaKey && e.key === esc2 && this.lastInsertKey === esc1 && Date.now() - this.lastInsertKeyTime < 260) {
      e.preventDefault();
      const { from } = editor.state.selection;
      if (from > 1) editor.chain().focus().deleteRange({ from: from - 1, to: from }).run();
      this.lastEditPos = editor.state.selection.head;
      this.mode = 'normal';
      this.lastInsertKey = '';
      this.resetPendingState();
      this.syncVisualState();
      return;
    }

    this.lastInsertKey = e.key;
    this.lastInsertKeyTime = Date.now();
  }

  private handleReplaceKey(e: KeyboardEvent, editor: Editor): void {
    if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'c' || e.key === '['))) {
      e.preventDefault();
      this.lastEditPos = editor.state.selection.head;
      this.mode = 'normal';
      this.resetPendingState();
      this.syncVisualState();
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      const { from } = editor.state.selection;
      if (from > 1) this.setCursorPos(from - 1);
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      const { $from } = editor.state.selection;
      const lineEnd = $from.end($from.depth);
      const replaceTo = Math.min($from.pos + 1, lineEnd);
      const tr = editor.state.tr.insertText(e.key, $from.pos, replaceTo);
      editor.view.dispatch(tr);
      this.lastEditPos = editor.state.selection.head;
    }
  }

  private finishOneShotIfNeeded(): void {
    if (this.oneShotNormal && this.mode === 'normal' && !this.pendingOp) {
      this.oneShotNormal = false;
      this.mode = 'insert';
      this.syncVisualState();
    }
  }

  private handleNormalOrVisualKey(e: KeyboardEvent, editor: Editor): void {
    // 忽略纯修饰键
    if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;

    // 1. Ctrl 组合键
    if (e.ctrlKey || e.metaKey) {
      const lk = e.key.toLowerCase();
      if (lk === 'r') {
        e.preventDefault();
        editor.chain().focus().redo().run();
        this.vimCallbacks.onStatusFeedback('Ctrl+R 重做');
        this.finishOneShotIfNeeded();
        return;
      }
      if (lk === 'c' || e.key === '[') {
        e.preventDefault();
        this.mode = 'normal';
        this.oneShotNormal = false;
        this.resetPendingState();
        this.setCursorPos(editor.state.selection.head, false);
        this.syncVisualState();
        return;
      }
      if (lk === 'd') {
        e.preventDefault();
        this.scrollHalfPage(true);
        this.finishOneShotIfNeeded();
        return;
      }
      if (lk === 'u') {
        e.preventDefault();
        this.scrollHalfPage(false);
        this.finishOneShotIfNeeded();
        return;
      }
      if (lk === 'f') {
        e.preventDefault();
        this.scrollFullPage(true);
        this.finishOneShotIfNeeded();
        return;
      }
      if (lk === 'b') {
        e.preventDefault();
        this.scrollFullPage(false);
        this.finishOneShotIfNeeded();
        return;
      }
      if (lk === 'e') {
        e.preventDefault();
        this.containerEl.scrollTop += 32;
        return;
      }
      if (lk === 'y') {
        e.preventDefault();
        this.containerEl.scrollTop = Math.max(0, this.containerEl.scrollTop - 32);
        return;
      }
      if (lk === 'o') {
        e.preventDefault();
        if (this.jumpIndex > 0) {
          this.jumpIndex--;
          this.setCursorPos(this.jumpList[this.jumpIndex], false);
          this.vimCallbacks.onStatusFeedback('Ctrl+O 跳转至较早位置');
        }
        return;
      }
      if (lk === 'i') {
        e.preventDefault();
        if (this.jumpIndex >= 0 && this.jumpIndex < this.jumpList.length - 1) {
          this.jumpIndex++;
          this.setCursorPos(this.jumpList[this.jumpIndex], false);
          this.vimCallbacks.onStatusFeedback('Ctrl+I 跳转至较晚位置');
        }
        return;
      }
      if (lk === 'v') {
        e.preventDefault();
        this.enterVisual('visual');
        return;
      }
      return;
    }

    if (e.altKey) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      this.mode = 'normal';
      this.oneShotNormal = false;
      this.resetPendingState();
      this.setCursorPos(editor.state.selection.head, false);
      this.syncVisualState();
      return;
    }

    // 放行方向键/Backspace/Delete 给正常编辑习惯或简单移动
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Tab'].includes(e.key)) {
      return;
    }

    e.preventDefault();

    // 2. 等待单字符参数的 pendingOp：f/F/t/T, r, m, `, ', q, @, ", Z, 或 operator+f/F/t/T
    if (this.pendingOp === '"') {
      this.activeRegister = e.key;
      this.pendingOp = '';
      this.updateKeyBufferDisplay();
      return;
    }

    if (this.pendingOp === 'm') {
      if (/^[a-zA-Z]$/.test(e.key)) {
        this.marks.set(e.key, editor.state.selection.head);
        this.vimCallbacks.onStatusFeedback(`已设置标记 '${e.key}`);
      }
      this.resetPendingState();
      this.updateKeyBufferDisplay();
      this.finishOneShotIfNeeded();
      return;
    }

    if (this.pendingOp === '`' || this.pendingOp === "'") {
      const toLineStart = this.pendingOp === "'";
      this.pendingOp = '';
      this.jumpToMark(e.key, toLineStart);
      this.resetPendingState();
      this.updateKeyBufferDisplay();
      this.finishOneShotIfNeeded();
      return;
    }

    if (this.pendingOp === 'q') {
      this.pendingOp = '';
      if (/^[a-z]$/.test(e.key)) {
        this.recordingMacroReg = e.key;
        this.macroBuffer = [];
        this.vimCallbacks.onStatusFeedback(`开始录制宏 @${e.key}（再按 q 停止）`);
      }
      this.updateKeyBufferDisplay();
      return;
    }

    if (this.pendingOp === '@') {
      const count = this.getCount(1);
      this.resetPendingState();
      this.updateKeyBufferDisplay();
      const targetReg = e.key === '@' ? this.lastMacroReg : e.key;
      if (targetReg) this.playMacro(targetReg, count);
      this.finishOneShotIfNeeded();
      return;
    }

    if (this.pendingOp === 'r') {
      const count = this.getCount(1);
      const ch = e.key;
      this.resetPendingState();
      this.updateKeyBufferDisplay();
      if (ch.length === 1) {
        const exec = () => this.replaceChars(ch, count);
        exec();
        this.lastEditFn = exec;
      }
      this.finishOneShotIfNeeded();
      return;
    }

    if (this.pendingOp === 'Z') {
      this.resetPendingState();
      this.updateKeyBufferDisplay();
      if (e.key === 'Z') {
        hostBridge.postEvent('vim.hostAction', { action: 'saveAndCloseTab' });
        this.vimCallbacks.onStatusFeedback('ZZ 已保存并关闭当前标签');
      } else if (e.key === 'Q') {
        hostBridge.postEvent('vim.hostAction', { action: 'closeTab' });
        this.vimCallbacks.onStatusFeedback('ZQ 关闭当前标签');
      }
      return;
    }

    if (this.pendingOp === 'z') {
      this.resetPendingState();
      this.updateKeyBufferDisplay();
      if (e.key === 'z' || e.key === '.') this.scrollCursorAlign('center');
      else if (e.key === 't' || e.key === 'Enter') this.scrollCursorAlign('top');
      else if (e.key === 'b' || e.key === '-') this.scrollCursorAlign('bottom');
      this.finishOneShotIfNeeded();
      return;
    }

    if (this.pendingOp === 'f' || this.pendingOp === 'F' || this.pendingOp === 't' || this.pendingOp === 'T') {
      const type = this.pendingOp;
      const count = this.getCount(1);
      this.resetPendingState();
      this.updateKeyBufferDisplay();
      if (e.key.length === 1) {
        this.lastCharSearch = { type, char: e.key };
        const target = this.findCharInLine(type, e.key, count);
        if (target !== null) this.setCursorPos(target, this.isVisual());
      }
      this.finishOneShotIfNeeded();
      return;
    }

    // operator + f/F/t/T + char (e.g. dfa, ct), yf;)
    if (/^(d|c|y|gu|gU|g~)(f|F|t|T)$/.test(this.pendingOp)) {
      const op = this.pendingOp.slice(0, -1);
      const findType = this.pendingOp.slice(-1) as 'f' | 'F' | 't' | 'T';
      const count = this.getCount(1);
      const reg = this.activeRegister;
      this.resetPendingState();
      this.updateKeyBufferDisplay();
      if (e.key.length === 1) {
        this.lastCharSearch = { type: findType, char: e.key };
        const target = this.findCharInLine(findType, e.key, count);
        if (target !== null) {
          const cur = editor.state.selection.head;
          const from = Math.min(cur, target);
          const to = Math.max(cur, target) + (findType === 'f' || findType === 't' ? 1 : 0);
          const exec = () => this.applyOperatorRange(op, from, to, false, reg);
          exec();
          if (op !== 'y') this.lastEditFn = exec;
        }
      }
      this.finishOneShotIfNeeded();
      return;
    }

    // text object second char: (d|c|y|>|<|gu|gU|g~|visual)(i|a){obj}
    if (/^(d|c|y|>|<|=|gu|gU|g~)?[ia]$/.test(this.pendingOp)) {
      const isInner = this.pendingOp.endsWith('i');
      const op = this.pendingOp.slice(0, -1);
      const objChar = e.key;
      const reg = this.activeRegister;
      this.resetPendingState();
      this.updateKeyBufferDisplay();

      const range = this.resolveTextObject(objChar, isInner);
      if (range) {
        if (!op && this.isVisual()) {
          this.visualAnchorPos = range.from;
          this.setCursorPos(range.to, true);
        } else if (op) {
          const exec = () => {
            const r = this.resolveTextObject(objChar, isInner);
            if (r) this.applyOperatorRange(op, r.from, r.to, false, reg);
          };
          exec();
          if (op !== 'y') this.lastEditFn = exec;
        }
      }
      this.finishOneShotIfNeeded();
      return;
    }

    // 3. g 前缀命令：gg, g_, gJ, ge, gE, gj, gk, gt, gT, gp, gP, g~, gu, gU
    if (this.pendingOp === 'g') {
      const count = this.getCount(1);
      const hasCount = this.hasExplicitCount();
      const reg = this.activeRegister;
      if (e.key === '~' || e.key === 'u' || e.key === 'U') {
        this.pendingOp = `g${e.key}`;
        this.updateKeyBufferDisplay();
        return;
      }
      this.resetPendingState();
      this.updateKeyBufferDisplay();

      switch (e.key) {
        case 'g':
          this.jumpToLine(hasCount ? count : 1, true);
          break;
        case '_':
          this.moveToLastNonBlank();
          break;
        case 'J': {
          const exec = () => this.joinLines(count, false);
          exec();
          this.lastEditFn = exec;
          break;
        }
        case 'e':
          this.moveWordBackwardEnd(count, false);
          break;
        case 'E':
          this.moveWordBackwardEnd(count, true);
          break;
        case 'j':
          this.moveVertical(count);
          break;
        case 'k':
          this.moveVertical(-count);
          break;
        case 't':
          if (hasCount) hostBridge.postEvent('vim.hostAction', { action: 'gotoTab', index: count });
          else hostBridge.postEvent('vim.hostAction', { action: 'nextTab' });
          break;
        case 'T':
          hostBridge.postEvent('vim.hostAction', { action: 'prevTab' });
          break;
        case 'p': {
          const exec = () => this.pasteRegister(reg, true, count, true);
          exec();
          this.lastEditFn = exec;
          break;
        }
        case 'P': {
          const exec = () => this.pasteRegister(reg, false, count, true);
          exec();
          this.lastEditFn = exec;
          break;
        }
      }
      this.finishOneShotIfNeeded();
      return;
    }

    // 4. Operator-pending 状态：d, c, y, >, <, =, g~, gu, gU
    if (['d', 'c', 'y', '>', '<', '=', 'g~', 'gu', 'gU'].includes(this.pendingOp)) {
      const op = this.pendingOp;
      const count = this.getCount(1);
      const reg = this.activeRegister;

      // 双击同类运算符 → 整行操作：dd, cc, yy, >>, <<, ==, g~~, guu, gUU
      const doubleChar = op.length === 2 ? op[1] : op;
      if (e.key === doubleChar) {
        this.resetPendingState();
        this.updateKeyBufferDisplay();
        const exec = () => this.applyLineOperator(op, count, reg);
        exec();
        if (op !== 'y') this.lastEditFn = exec;
        this.finishOneShotIfNeeded();
        return;
      }

      // 进入文本对象：di / da / ci / ca / yi / ya / >i / >a / <i / <a
      if (e.key === 'i' || e.key === 'a') {
        this.pendingOp = `${op}${e.key}`;
        this.updateKeyBufferDisplay();
        return;
      }

      // 进入行内字符查找：df / dF / dt / dT / cf / yf ...
      if (e.key === 'f' || e.key === 'F' || e.key === 't' || e.key === 'T') {
        this.pendingOp = `${op}${e.key}`;
        this.updateKeyBufferDisplay();
        return;
      }

      // 支持 =G / dG / yG / dgg 等
      if (e.key === 'g') {
        this.pendingOp = `${op}g`;
        this.updateKeyBufferDisplay();
        return;
      }

      // 解析 operator + motion
      this.resetPendingState();
      this.updateKeyBufferDisplay();
      const motionRange = this.computeMotionRange(e.key, count);
      if (motionRange) {
        const exec = () => {
          const r = this.computeMotionRange(e.key, count);
          if (r) this.applyOperatorRange(op, r.from, r.to, r.linewise, reg);
        };
        this.applyOperatorRange(op, motionRange.from, motionRange.to, motionRange.linewise, reg);
        if (op !== 'y') this.lastEditFn = exec;
      }
      this.finishOneShotIfNeeded();
      return;
    }

    // 处理 dg / cg / yg / =g + g (如 dgg / =gg)
    if (/^(d|c|y|>|<|=)g$/.test(this.pendingOp)) {
      const op = this.pendingOp[0];
      const reg = this.activeRegister;
      this.resetPendingState();
      this.updateKeyBufferDisplay();
      if (e.key === 'g') {
        const lines = collectRichLines(editor);
        const curIdx = getCurrentRichLineIndex(editor, lines);
        const from = lines[0]?.from ?? 1;
        const to = lines[curIdx]?.to ?? editor.state.selection.head;
        this.applyOperatorRange(op, from, to, true, reg);
      }
      this.finishOneShotIfNeeded();
      return;
    }

    // 5. 数字前缀（非空时的 0 或任意 1-9）
    if (/^[1-9]$/.test(e.key) || (e.key === '0' && this.countStr.length > 0)) {
      this.countStr += e.key;
      this.updateKeyBufferDisplay();
      return;
    }

    // 6. 用户自定义映射
    const mappedKey = this.normalRemaps.has(e.key) ? this.normalRemaps.get(e.key)! : e.key;
    const count = this.getCount(1);
    const hasCount = this.hasExplicitCount();
    const reg = this.activeRegister;

    // Visual 模式下支持文本对象前缀 i / a
    if (this.isVisual() && (mappedKey === 'i' || mappedKey === 'a')) {
      this.pendingOp = mappedKey;
      this.updateKeyBufferDisplay();
      return;
    }

    // Visual 模式专用动作
    if (this.isVisual()) {
      if (mappedKey === 'o' || mappedKey === 'O') {
        const { anchor, head } = editor.state.selection;
        this.visualAnchorPos = head;
        const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, head, anchor)).scrollIntoView();
        editor.view.dispatch(tr);
        this.resetPendingState();
        this.updateKeyBufferDisplay();
        return;
      }
      if (['d', 'x', 'c', 's', 'y', '>', '<', '~', 'u', 'U', 'p'].includes(mappedKey)) {
        this.executeVisualOperator(mappedKey, reg);
        this.resetPendingState();
        this.updateKeyBufferDisplay();
        return;
      }
    }

    switch (mappedKey) {
      case ':':
      case '：':
        this.resetPendingState();
        this.updateKeyBufferDisplay();
        this.openCmdLine(':');
        return;
      case '/':
        this.resetPendingState();
        this.updateKeyBufferDisplay();
        this.openCmdLine('/');
        return;
      case '?':
        this.resetPendingState();
        this.updateKeyBufferDisplay();
        this.openCmdLine('?');
        return;
      case '"':
      case 'm':
      case '`':
      case "'":
      case '@':
      case 'r':
      case 'f':
      case 'F':
      case 't':
      case 'T':
      case 'g':
      case 'z':
      case 'Z':
      case 'd':
      case 'c':
      case 'y':
      case '>':
      case '<':
      case '=':
        this.pendingOp = mappedKey;
        this.updateKeyBufferDisplay();
        return;
      case 'q':
        if (this.recordingMacroReg) {
          this.macros.set(this.recordingMacroReg, [...this.macroBuffer]);
          this.vimCallbacks.onStatusFeedback(`已保存宏 @${this.recordingMacroReg}（${this.macroBuffer.length} 步）`);
          this.recordingMacroReg = null;
          this.macroBuffer = [];
          this.resetPendingState();
          this.updateKeyBufferDisplay();
        } else {
          this.pendingOp = 'q';
          this.updateKeyBufferDisplay();
        }
        return;

      // 模式切换
      case 'i':
        this.resetPendingState();
        this.mode = 'insert';
        this.syncVisualState();
        return;
      case 'I':
        this.resetPendingState();
        this.moveToFirstNonBlank();
        this.mode = 'insert';
        this.syncVisualState();
        return;
      case 'a': {
        this.resetPendingState();
        const { $from } = editor.state.selection;
        const nextPos = Math.min($from.pos + 1, $from.end($from.depth));
        this.setCursorPos(nextPos, false);
        this.mode = 'insert';
        this.syncVisualState();
        return;
      }
      case 'A':
        this.resetPendingState();
        this.moveToLineEnd();
        this.mode = 'insert';
        this.syncVisualState();
        return;
      case 'o':
        this.resetPendingState();
        this.openNewLine(true);
        return;
      case 'O':
        this.resetPendingState();
        this.openNewLine(false);
        return;
      case 'R':
        this.resetPendingState();
        this.mode = 'replace';
        this.syncVisualState();
        this.vimCallbacks.onStatusFeedback('REPLACE 替换模式（按 Esc 退出）');
        return;
      case 'v':
        this.resetPendingState();
        if (this.mode === 'visual') {
          this.mode = 'normal';
          this.setCursorPos(editor.state.selection.head, false);
          this.syncVisualState();
        } else {
          this.enterVisual('visual');
        }
        return;
      case 'V':
        this.resetPendingState();
        if (this.mode === 'visual-line') {
          this.mode = 'normal';
          this.setCursorPos(editor.state.selection.head, false);
          this.syncVisualState();
        } else {
          this.enterVisual('visual-line');
        }
        return;

      // 基础光标移动
      case 'h': this.moveHorizontal(-count); break;
      case 'l': this.moveHorizontal(count); break;
      case 'j': this.moveVertical(count); break;
      case 'k': this.moveVertical(-count); break;
      case '0': this.moveToLineStart(); break;
      case '^': this.moveToFirstNonBlank(); break;
      case '$': this.moveToLineEnd(); break;
      case 'w': this.moveWordForward(count, false); break;
      case 'W': this.moveWordForward(count, true); break;
      case 'e': this.moveWordEnd(count, false); break;
      case 'E': this.moveWordEnd(count, true); break;
      case 'b': this.moveWordBackward(count, false); break;
      case 'B': this.moveWordBackward(count, true); break;
      case '%': this.jumpMatchingBracket(); break;
      case '{': this.jumpParagraph(-count); break;
      case '}': this.jumpParagraph(count); break;
      case 'H': this.jumpViewportLine('top'); break;
      case 'M': this.jumpViewportLine('middle'); break;
      case 'L': this.jumpViewportLine('bottom'); break;
      case 'G':
        if (hasCount) this.jumpToLine(count, true);
        else {
          const lines = collectRichLines(editor);
          this.jumpToLine(lines.length, true);
        }
        break;
      case ';':
        if (this.lastCharSearch) {
          const target = this.findCharInLine(this.lastCharSearch.type, this.lastCharSearch.char, count);
          if (target !== null) this.setCursorPos(target, this.isVisual());
        }
        break;
      case ',':
        if (this.lastCharSearch) {
          const revMap: Record<'f' | 'F' | 't' | 'T', 'f' | 'F' | 't' | 'T'> = { f: 'F', F: 'f', t: 'T', T: 't' };
          const target = this.findCharInLine(revMap[this.lastCharSearch.type], this.lastCharSearch.char, count);
          if (target !== null) this.setCursorPos(target, this.isVisual());
        }
        break;

      // 搜索
      case 'n':
        if (this.lastSearchQuery) this.searchInDoc(this.lastSearchQuery, this.lastSearchBackward);
        break;
      case 'N':
        if (this.lastSearchQuery) this.searchInDoc(this.lastSearchQuery, !this.lastSearchBackward);
        break;
      case '*':
      case '#': {
        const w = this.getWordUnderCursor();
        if (w) {
          this.lastSearchQuery = w;
          this.lastSearchBackward = mappedKey === '#';
          this.searchInDoc(w, mappedKey === '#');
        }
        break;
      }

      // 编辑命令
      case 'x': {
        const exec = () => this.deleteChars(count, true, reg);
        exec();
        this.lastEditFn = exec;
        break;
      }
      case 'X': {
        const exec = () => this.deleteChars(count, false, reg);
        exec();
        this.lastEditFn = exec;
        break;
      }
      case 's': {
        const exec = () => {
          this.deleteChars(count, true, reg);
          this.mode = 'insert';
          this.syncVisualState();
        };
        exec();
        this.lastEditFn = exec;
        return;
      }
      case 'S': {
        const exec = () => this.applyLineOperator('c', count, reg);
        exec();
        this.lastEditFn = exec;
        return;
      }
      case 'D': {
        const exec = () => this.deleteToLineEnd(false, reg);
        exec();
        this.lastEditFn = exec;
        break;
      }
      case 'C': {
        const exec = () => this.deleteToLineEnd(true, reg);
        exec();
        this.lastEditFn = exec;
        return;
      }
      case 'Y': {
        const { $from } = editor.state.selection;
        const end = $from.end($from.depth);
        const txt = editor.state.doc.textBetween($from.pos, end);
        this.setRegister(reg, txt, false, true);
        this.vimCallbacks.onStatusFeedback('Y 已复制至行尾');
        break;
      }
      case 'J': {
        const exec = () => this.joinLines(count, true);
        exec();
        this.lastEditFn = exec;
        break;
      }
      case '~': {
        const exec = () => this.toggleCaseAtCursor(count);
        exec();
        this.lastEditFn = exec;
        break;
      }
      case 'p': {
        const exec = () => this.pasteRegister(reg, true, count, false);
        exec();
        this.lastEditFn = exec;
        break;
      }
      case 'P': {
        const exec = () => this.pasteRegister(reg, false, count, false);
        exec();
        this.lastEditFn = exec;
        break;
      }
      case 'u':
      case 'U':
        editor.chain().focus().undo().run();
        this.vimCallbacks.onStatusFeedback(`${mappedKey} 撤销`);
        break;
      case '.':
        if (this.lastEditFn) {
          this.lastEditFn();
          this.vimCallbacks.onStatusFeedback('. 重复上次编辑');
        }
        break;
    }

    this.resetPendingState();
    this.updateKeyBufferDisplay();
    this.finishOneShotIfNeeded();
  }

  private isVisual(): boolean {
    return this.mode === 'visual' || this.mode === 'visual-line';
  }

  private enterVisual(kind: 'visual' | 'visual-line'): void {
    const editor = this.getEditor();
    if (!editor) return;
    this.mode = kind;
    this.visualAnchorPos = editor.state.selection.head;
    const lines = collectRichLines(editor);
    this.visualAnchorLine = getCurrentRichLineIndex(editor, lines);
    if (kind === 'visual-line' && lines[this.visualAnchorLine]) {
      const l = lines[this.visualAnchorLine];
      const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, l.from, l.to)).scrollIntoView();
      editor.view.dispatch(tr);
    }
    this.syncVisualState();
  }

  private executeVisualOperator(op: string, reg: string): void {
    const editor = this.getEditor();
    if (!editor) return;
    const { from, to } = editor.state.selection;
    const isLinewise = this.mode === 'visual-line';

    if (op === 'p') {
      const entry = this.getRegister(reg);
      if (entry?.text) {
        editor.chain().focus().insertContentAt({ from, to }, entry.text).run();
      }
      this.mode = 'normal';
      this.syncVisualState();
      return;
    }

    const mappedOp = op === 'x' ? 'd' : op === 's' ? 'c' : op === '~' ? 'g~' : op === 'u' ? 'gu' : op === 'U' ? 'gU' : op;
    this.applyOperatorRange(mappedOp, from, to, isLinewise, reg);
    if (mappedOp !== 'c') {
      this.mode = 'normal';
      this.setCursorPos(Math.min(from, editor.state.doc.content.size), false);
    }
    this.syncVisualState();
  }

  private openNewLine(below: boolean): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    const idx = getCurrentRichLineIndex(editor, lines);
    const cur = lines[idx];
    if (!cur) return;

    if (below) {
      this.setCursorPos(cur.to, false);
      editor.chain().focus().splitBlock().run();
    } else {
      this.setCursorPos(cur.from, false);
      editor.chain().focus().splitBlock().run();
      const updated = collectRichLines(editor);
      if (updated[idx]) this.setCursorPos(updated[idx].from, false);
    }
    this.mode = 'insert';
    this.syncVisualState();
  }

  private moveHorizontal(delta: number): void {
    const editor = this.getEditor();
    if (!editor) return;
    const { $from } = editor.state.selection;
    const lineStart = $from.start($from.depth);
    const lineEnd = $from.end($from.depth);
    const target = Math.max(lineStart, Math.min(lineEnd, $from.pos + delta));
    this.setCursorPos(target, this.isVisual());
  }

  private moveVertical(lineDelta: number): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    if (lines.length === 0) return;
    const curIdx = getCurrentRichLineIndex(editor, lines);
    const curLine = lines[curIdx];
    const col = Math.max(0, editor.state.selection.head - curLine.from);
    const nextIdx = Math.max(0, Math.min(lines.length - 1, curIdx + lineDelta));
    const nextLine = lines[nextIdx];
    const targetPos = nextLine.from + Math.min(col, nextLine.text.length);
    this.setCursorPos(targetPos, this.isVisual());
  }

  private moveToLineStart(): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    const cur = lines[getCurrentRichLineIndex(editor, lines)];
    if (cur) this.setCursorPos(cur.from, this.isVisual());
  }

  private moveToFirstNonBlank(): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    const cur = lines[getCurrentRichLineIndex(editor, lines)];
    if (!cur) return;
    const idx = cur.text.search(/\S/);
    this.setCursorPos(cur.from + (idx >= 0 ? idx : 0), this.isVisual());
  }

  private moveToLineEnd(): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    const cur = lines[getCurrentRichLineIndex(editor, lines)];
    if (cur) this.setCursorPos(cur.to, this.isVisual());
  }

  private moveToLastNonBlank(): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    const cur = lines[getCurrentRichLineIndex(editor, lines)];
    if (!cur) return;
    const trimmed = cur.text.replace(/\s+$/, '');
    this.setCursorPos(cur.from + Math.max(0, trimmed.length - 1), this.isVisual());
  }

  private moveWordForward(count: number, bigWord: boolean): void {
    const target = this.calcWordForwardPos(count, bigWord);
    if (target !== null) this.setCursorPos(target, this.isVisual());
  }

  private calcWordForwardPos(count: number, bigWord: boolean): number | null {
    const editor = this.getEditor();
    if (!editor) return null;
    const lines = collectRichLines(editor);
    let idx = getCurrentRichLineIndex(editor, lines);
    let cur = lines[idx];
    if (!cur) return null;
    let offset = Math.max(0, editor.state.selection.head - cur.from);

    for (let step = 0; step < count; step++) {
      const text = cur.text;
      if (offset >= text.length) {
        if (idx < lines.length - 1) {
          idx++;
          cur = lines[idx];
          offset = Math.max(0, cur.text.search(/\S/));
          if (cur.text.search(/\S/) < 0) offset = 0;
        }
        continue;
      }
      if (bigWord) {
        while (offset < text.length && !isWhitespace(text[offset])) offset++;
      } else if (isWordChar(text[offset])) {
        while (offset < text.length && isWordChar(text[offset])) offset++;
      } else if (!isWhitespace(text[offset])) {
        while (offset < text.length && !isWordChar(text[offset]) && !isWhitespace(text[offset])) offset++;
      }
      while (offset < text.length && isWhitespace(text[offset])) offset++;
      if (offset >= text.length && idx < lines.length - 1) {
        idx++;
        cur = lines[idx];
        const first = cur.text.search(/\S/);
        offset = first >= 0 ? first : 0;
      }
    }
    return cur.from + Math.min(offset, cur.text.length);
  }

  private moveWordEnd(count: number, bigWord: boolean): void {
    const target = this.calcWordEndPos(count, bigWord);
    if (target !== null) this.setCursorPos(target, this.isVisual());
  }

  private calcWordEndPos(count: number, bigWord: boolean): number | null {
    const editor = this.getEditor();
    if (!editor) return null;
    const lines = collectRichLines(editor);
    let idx = getCurrentRichLineIndex(editor, lines);
    let cur = lines[idx];
    if (!cur) return null;
    let offset = Math.max(0, editor.state.selection.head - cur.from);

    for (let step = 0; step < count; step++) {
      let text = cur.text;
      offset++;
      while (offset >= text.length && idx < lines.length - 1) {
        idx++;
        cur = lines[idx];
        text = cur.text;
        offset = 0;
      }
      while (offset < text.length && isWhitespace(text[offset])) offset++;
      if (offset >= text.length) {
        offset = text.length;
        continue;
      }
      if (bigWord) {
        while (offset + 1 < text.length && !isWhitespace(text[offset + 1])) offset++;
      } else if (isWordChar(text[offset])) {
        while (offset + 1 < text.length && isWordChar(text[offset + 1])) offset++;
      } else {
        while (offset + 1 < text.length && !isWordChar(text[offset + 1]) && !isWhitespace(text[offset + 1])) offset++;
      }
    }
    return cur.from + Math.min(offset, cur.text.length);
  }

  private moveWordBackward(count: number, bigWord: boolean): void {
    const target = this.calcWordBackwardPos(count, bigWord);
    if (target !== null) this.setCursorPos(target, this.isVisual());
  }

  private calcWordBackwardPos(count: number, bigWord: boolean): number | null {
    const editor = this.getEditor();
    if (!editor) return null;
    const lines = collectRichLines(editor);
    let idx = getCurrentRichLineIndex(editor, lines);
    let cur = lines[idx];
    if (!cur) return null;
    let offset = Math.max(0, editor.state.selection.head - cur.from);

    for (let step = 0; step < count; step++) {
      let text = cur.text;
      offset--;
      while (offset < 0 && idx > 0) {
        idx--;
        cur = lines[idx];
        text = cur.text;
        offset = text.length - 1;
      }
      while (offset > 0 && isWhitespace(text[offset])) offset--;
      if (offset < 0) {
        offset = 0;
        continue;
      }
      if (bigWord) {
        while (offset > 0 && !isWhitespace(text[offset - 1])) offset--;
      } else if (isWordChar(text[offset])) {
        while (offset > 0 && isWordChar(text[offset - 1])) offset--;
      } else {
        while (offset > 0 && !isWordChar(text[offset - 1]) && !isWhitespace(text[offset - 1])) offset--;
      }
    }
    return cur.from + Math.max(0, offset);
  }

  private moveWordBackwardEnd(count: number, bigWord: boolean): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    let idx = getCurrentRichLineIndex(editor, lines);
    let cur = lines[idx];
    if (!cur) return;
    let offset = Math.max(0, editor.state.selection.head - cur.from);

    for (let step = 0; step < count; step++) {
      let text = cur.text;
      if (offset < text.length && !isWhitespace(text[offset])) {
        if (bigWord) {
          while (offset >= 0 && !isWhitespace(text[offset])) offset--;
        } else if (isWordChar(text[offset])) {
          while (offset >= 0 && isWordChar(text[offset])) offset--;
        } else {
          while (offset >= 0 && !isWordChar(text[offset]) && !isWhitespace(text[offset])) offset--;
        }
      } else {
        offset--;
      }
      while (offset < 0 && idx > 0) {
        idx--;
        cur = lines[idx];
        text = cur.text;
        offset = text.length - 1;
      }
      while (offset > 0 && isWhitespace(text[offset])) offset--;
    }
    this.setCursorPos(cur.from + Math.max(0, offset), this.isVisual());
  }

  private findCharInLine(type: 'f' | 'F' | 't' | 'T', targetChar: string, count: number): number | null {
    const editor = this.getEditor();
    if (!editor) return null;
    const lines = collectRichLines(editor);
    const cur = lines[getCurrentRichLineIndex(editor, lines)];
    if (!cur) return null;

    const text = cur.text;
    let offset = Math.max(0, editor.state.selection.head - cur.from);
    const forward = type === 'f' || type === 't';

    let found = -1;
    for (let c = 0; c < count; c++) {
      if (forward) {
        found = text.indexOf(targetChar, offset + 1);
      } else {
        found = offset > 0 ? text.lastIndexOf(targetChar, offset - 1) : -1;
      }
      if (found < 0) return null;
      offset = found;
    }

    if (type === 't') found = Math.max(0, found - 1);
    else if (type === 'T') found = Math.min(text.length, found + 1);
    return cur.from + found;
  }

  private jumpMatchingBracket(): void {
    const editor = this.getEditor();
    if (!editor) return;
    const target = this.findMatchingBracketPos();
    if (target !== null) {
      this.pushJump(editor.state.selection.head);
      this.setCursorPos(target, this.isVisual());
    }
  }

  private findMatchingBracketPos(): number | null {
    const editor = this.getEditor();
    if (!editor) return null;
    const lines = collectRichLines(editor);
    const curIdx = getCurrentRichLineIndex(editor, lines);
    const curLine = lines[curIdx];
    if (!curLine) return null;

    let offset = Math.max(0, editor.state.selection.head - curLine.from);
    // 若光标不在括号上，向当前行右侧找第一个括号
    if (!MATCH_PAIRS[curLine.text[offset] || '']) {
      let found = -1;
      for (let i = offset; i < curLine.text.length; i++) {
        if (MATCH_PAIRS[curLine.text[i]]) {
          found = i;
          break;
        }
      }
      if (found < 0) return null;
      offset = found;
    }

    const openCh = curLine.text[offset];
    const spec = MATCH_PAIRS[openCh];
    if (!spec) return null;

    let depth = 0;
    if (spec.dir === 1) {
      for (let li = curIdx; li < lines.length; li++) {
        const text = lines[li].text;
        const start = li === curIdx ? offset : 0;
        for (let ci = start; ci < text.length; ci++) {
          if (text[ci] === openCh) depth++;
          else if (text[ci] === spec.close) {
            depth--;
            if (depth === 0) return lines[li].from + ci;
          }
        }
      }
    } else {
      for (let li = curIdx; li >= 0; li--) {
        const text = lines[li].text;
        const start = li === curIdx ? offset : text.length - 1;
        for (let ci = start; ci >= 0; ci--) {
          if (text[ci] === openCh) depth++;
          else if (text[ci] === spec.close) {
            depth--;
            if (depth === 0) return lines[li].from + ci;
          }
        }
      }
    }
    return null;
  }

  private jumpParagraph(delta: number): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    if (lines.length === 0) return;
    let idx = getCurrentRichLineIndex(editor, lines);
    this.pushJump(editor.state.selection.head);

    const step = delta >= 0 ? 1 : -1;
    const steps = Math.abs(delta);
    for (let s = 0; s < steps; s++) {
      idx += step;
      while (idx > 0 && idx < lines.length - 1 && lines[idx].text.trim().length > 0) {
        idx += step;
      }
      idx = Math.max(0, Math.min(lines.length - 1, idx));
    }
    this.setCursorPos(lines[idx].from, this.isVisual());
  }

  private jumpViewportLine(where: 'top' | 'middle' | 'bottom'): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    if (lines.length === 0) return;

    const cRect = this.containerEl.getBoundingClientRect();
    const visible: RichLineInfo[] = [];
    for (const l of lines) {
      try {
        const coords = editor.view.coordsAtPos(Math.min(l.from, editor.state.doc.content.size));
        if (coords.bottom >= cRect.top && coords.top <= cRect.bottom) {
          visible.push(l);
        }
      } catch { }
    }
    const pool = visible.length > 0 ? visible : lines;
    const picked = where === 'top' ? pool[0] : where === 'bottom' ? pool[pool.length - 1] : pool[Math.floor(pool.length / 2)];
    if (picked) this.jumpToLine(picked.lineNo, true);
  }

  private scrollCursorAlign(align: 'center' | 'top' | 'bottom'): void {
    const editor = this.getEditor();
    if (!editor) return;
    try {
      const coords = editor.view.coordsAtPos(editor.state.selection.head);
      const cRect = this.containerEl.getBoundingClientRect();
      const relTop = coords.top - cRect.top + this.containerEl.scrollTop;
      if (align === 'center') {
        this.containerEl.scrollTop = Math.max(0, relTop - this.containerEl.clientHeight / 2);
      } else if (align === 'top') {
        this.containerEl.scrollTop = Math.max(0, relTop - 16);
      } else {
        this.containerEl.scrollTop = Math.max(0, relTop - this.containerEl.clientHeight + 44);
      }
    } catch { }
  }

  private scrollHalfPage(down: boolean): void {
    const delta = Math.max(120, Math.floor(this.containerEl.clientHeight / 2));
    this.containerEl.scrollTop = Math.max(0, this.containerEl.scrollTop + (down ? delta : -delta));
    this.moveVertical(down ? 10 : -10);
  }

  private scrollFullPage(down: boolean): void {
    const delta = Math.max(200, Math.floor(this.containerEl.clientHeight * 0.9));
    this.containerEl.scrollTop = Math.max(0, this.containerEl.scrollTop + (down ? delta : -delta));
    this.moveVertical(down ? 20 : -20);
  }

  private jumpToMark(markChar: string, toLineStart: boolean): void {
    const editor = this.getEditor();
    if (!editor) return;

    let targetPos: number | null = null;
    if (markChar === '`' || markChar === "'") {
      targetPos = this.lastJumpPos;
    } else if (markChar === '.') {
      targetPos = this.lastEditPos;
    } else {
      targetPos = this.marks.get(markChar) ?? null;
    }

    if (targetPos === null) {
      this.vimCallbacks.onStatusFeedback(`未找到标记 '${markChar}`);
      return;
    }

    this.pushJump(editor.state.selection.head);
    if (toLineStart) {
      const lines = collectRichLines(editor);
      const idx = this.findLineIndexByPos(lines, targetPos);
      this.jumpToLine(idx + 1, false);
    } else {
      this.setCursorPos(targetPos, this.isVisual());
    }
  }

  private resolveTextObject(objChar: string, inner: boolean): { from: number; to: number } | null {
    const editor = this.getEditor();
    if (!editor) return null;
    const lines = collectRichLines(editor);
    const cur = lines[getCurrentRichLineIndex(editor, lines)];
    if (!cur) return null;

    const text = cur.text;
    const offset = Math.max(0, Math.min(editor.state.selection.head - cur.from, Math.max(0, text.length - 1)));

    // 单词：iw / aw / iW / aW
    if (objChar === 'w' || objChar === 'W') {
      const big = objChar === 'W';
      let s = offset;
      let t = offset;
      if (big) {
        while (s > 0 && !isWhitespace(text[s - 1])) s--;
        while (t < text.length && !isWhitespace(text[t])) t++;
      } else if (text[offset] && isWordChar(text[offset])) {
        while (s > 0 && isWordChar(text[s - 1])) s--;
        while (t < text.length && isWordChar(text[t])) t++;
      } else if (text[offset] && isWhitespace(text[offset])) {
        while (s > 0 && isWhitespace(text[s - 1])) s--;
        while (t < text.length && isWhitespace(text[t])) t++;
      } else {
        while (s > 0 && !isWordChar(text[s - 1]) && !isWhitespace(text[s - 1])) s--;
        while (t < text.length && !isWordChar(text[t]) && !isWhitespace(text[t])) t++;
      }
      if (!inner) {
        if (t < text.length && isWhitespace(text[t])) {
          while (t < text.length && isWhitespace(text[t])) t++;
        } else {
          while (s > 0 && isWhitespace(text[s - 1])) s--;
        }
      }
      return t > s ? { from: cur.from + s, to: cur.from + t } : null;
    }

    // 引号：i" a" i' a' i` a`
    if (objChar === '"' || objChar === "'" || objChar === '`') {
      const left = text.lastIndexOf(objChar, offset);
      const right = text.indexOf(objChar, Math.max(offset, left + 1));
      if (left >= 0 && right > left) {
        return {
          from: cur.from + (inner ? left + 1 : left),
          to: cur.from + (inner ? right : right + 1)
        };
      }
      return null;
    }

    // 配对括号 / 标签：ib/ab/i(/a(/iB/aB/i{/a{/i[/a[/it/at/i</a<
    const pairMap: Record<string, [string, string]> = {
      'b': ['(', ')'], '(': ['(', ')'], ')': ['(', ')'],
      'B': ['{', '}'], '{': ['{', '}'], '}': ['{', '}'],
      '[': ['[', ']'], ']': ['[', ']'],
      't': ['<', '>'], '<': ['<', '>'], '>': ['<', '>']
    };
    const pair = pairMap[objChar];
    if (pair) {
      const [openCh, closeCh] = pair;
      let depth = 0;
      let left = -1;
      for (let i = offset; i >= 0; i--) {
        if (text[i] === closeCh && i !== offset) depth++;
        else if (text[i] === openCh) {
          if (depth === 0) { left = i; break; }
          depth--;
        }
      }
      if (left < 0) return null;
      depth = 0;
      let right = -1;
      for (let i = left + 1; i < text.length; i++) {
        if (text[i] === openCh) depth++;
        else if (text[i] === closeCh) {
          if (depth === 0) { right = i; break; }
          depth--;
        }
      }
      if (right > left) {
        return {
          from: cur.from + (inner ? left + 1 : left),
          to: cur.from + (inner ? right : right + 1)
        };
      }
    }

    return null;
  }

  private computeMotionRange(motionKey: string, count: number): { from: number; to: number; linewise: boolean } | null {
    const editor = this.getEditor();
    if (!editor) return null;
    const cur = editor.state.selection.head;
    const lines = collectRichLines(editor);
    const curIdx = getCurrentRichLineIndex(editor, lines);
    const curLine = lines[curIdx];
    if (!curLine) return null;

    switch (motionKey) {
      case 'w': {
        const end = this.calcWordForwardPos(count, false);
        return end !== null && end > cur ? { from: cur, to: end, linewise: false } : null;
      }
      case 'W': {
        const end = this.calcWordForwardPos(count, true);
        return end !== null && end > cur ? { from: cur, to: end, linewise: false } : null;
      }
      case 'e': {
        const end = this.calcWordEndPos(count, false);
        return end !== null && end >= cur ? { from: cur, to: Math.min(end + 1, curLine.to), linewise: false } : null;
      }
      case 'E': {
        const end = this.calcWordEndPos(count, true);
        return end !== null && end >= cur ? { from: cur, to: Math.min(end + 1, curLine.to), linewise: false } : null;
      }
      case 'b': {
        const start = this.calcWordBackwardPos(count, false);
        return start !== null && start < cur ? { from: start, to: cur, linewise: false } : null;
      }
      case 'B': {
        const start = this.calcWordBackwardPos(count, true);
        return start !== null && start < cur ? { from: start, to: cur, linewise: false } : null;
      }
      case '0':
        return cur > curLine.from ? { from: curLine.from, to: cur, linewise: false } : null;
      case '^': {
        const idx = curLine.text.search(/\S/);
        const target = curLine.from + (idx >= 0 ? idx : 0);
        return target !== cur ? { from: Math.min(cur, target), to: Math.max(cur, target), linewise: false } : null;
      }
      case '$':
        return curLine.to > cur ? { from: cur, to: curLine.to, linewise: false } : null;
      case 'h':
        return cur > curLine.from ? { from: Math.max(curLine.from, cur - count), to: cur, linewise: false } : null;
      case 'l':
        return cur < curLine.to ? { from: cur, to: Math.min(curLine.to, cur + count), linewise: false } : null;
      case 'j': {
        const endIdx = Math.min(lines.length - 1, curIdx + count);
        return { from: lines[curIdx].from, to: lines[endIdx].to, linewise: true };
      }
      case 'k': {
        const startIdx = Math.max(0, curIdx - count);
        return { from: lines[startIdx].from, to: lines[curIdx].to, linewise: true };
      }
      case 'G': {
        const targetIdx = this.hasExplicitCount() ? Math.min(lines.length - 1, count - 1) : lines.length - 1;
        const a = Math.min(curIdx, targetIdx);
        const b = Math.max(curIdx, targetIdx);
        return { from: lines[a].from, to: lines[b].to, linewise: true };
      }
      case '%': {
        const matchPos = this.findMatchingBracketPos();
        if (matchPos === null) return null;
        return { from: Math.min(cur, matchPos), to: Math.max(cur, matchPos) + 1, linewise: false };
      }
      default:
        return null;
    }
  }

  private applyOperatorRange(op: string, from: number, to: number, linewise: boolean, reg: string): void {
    const editor = this.getEditor();
    if (!editor || to <= from) return;

    const selectedText = editor.state.doc.textBetween(from, to, '\n');

    if (op === 'y') {
      this.setRegister(reg, selectedText, linewise, true);
      this.vimCallbacks.onStatusFeedback(`已复制 ${selectedText.length} 个字符`);
      return;
    }

    if (op === 'd' || op === 'c') {
      this.setRegister(reg, selectedText, linewise, false);
      if (linewise) {
        const lines = collectRichLines(editor);
        const startIdx = this.findLineIndexByPos(lines, from);
        const endIdx = this.findLineIndexByPos(lines, Math.max(from, to - 1));
        if (op === 'd') {
          this.deleteLineRange(startIdx, endIdx);
        } else {
          editor.chain().focus().deleteRange({ from: lines[startIdx].from, to: lines[endIdx].to }).run();
          this.mode = 'insert';
          this.syncVisualState();
        }
      } else {
        editor.chain().focus().deleteRange({ from, to }).run();
        if (op === 'c') {
          this.mode = 'insert';
          this.syncVisualState();
        }
      }
      this.lastEditPos = editor.state.selection.head;
      return;
    }

    if (op === 'gu' || op === 'gU' || op === 'g~') {
      const transformed = op === 'gu'
        ? selectedText.toLowerCase()
        : op === 'gU'
          ? selectedText.toUpperCase()
          : this.swapCase(selectedText);
      editor.chain().focus().insertContentAt({ from, to }, transformed).run();
      this.lastEditPos = from;
      return;
    }

    if (op === '>' || op === '<' || op === '=') {
      const lines = collectRichLines(editor);
      const startIdx = this.findLineIndexByPos(lines, from);
      const endIdx = this.findLineIndexByPos(lines, Math.max(from, to - 1));
      this.indentLineRange(startIdx, endIdx, op === '>' ? 'right' : op === '<' ? 'left' : 'auto');
      this.lastEditPos = editor.state.selection.head;
    }
  }

  private applyLineOperator(op: string, count: number, reg: string): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    if (lines.length === 0) return;
    const startIdx = getCurrentRichLineIndex(editor, lines);
    const endIdx = Math.min(lines.length - 1, startIdx + count - 1);
    const slice = lines.slice(startIdx, endIdx + 1);
    const joined = slice.map((l) => l.text).join('\n');

    if (op === 'y') {
      this.setRegister(reg, joined, true, true);
      this.vimCallbacks.onStatusFeedback(`已复制 ${slice.length} 行`);
      return;
    }

    if (op === 'd') {
      this.setRegister(reg, joined, true, false);
      this.deleteLineRange(startIdx, endIdx);
      this.vimCallbacks.onStatusFeedback(`已删除 ${slice.length} 行`);
      return;
    }

    if (op === 'c') {
      this.setRegister(reg, joined, true, false);
      editor.chain().focus().deleteRange({ from: lines[startIdx].from, to: lines[endIdx].to }).run();
      this.mode = 'insert';
      this.syncVisualState();
      this.vimCallbacks.onStatusFeedback('已清空行并进入插入模式');
      return;
    }

    if (op === '>' || op === '<' || op === '=') {
      this.indentLineRange(startIdx, endIdx, op === '>' ? 'right' : op === '<' ? 'left' : 'auto');
      return;
    }

    if (op === 'gu' || op === 'gU' || op === 'g~') {
      this.applyOperatorRange(op, lines[startIdx].from, lines[endIdx].to, true, reg);
    }
  }

  private deleteLineRange(startIdx: number, endIdx: number): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    if (lines.length === 0) return;
    const s = Math.max(0, Math.min(startIdx, lines.length - 1));
    const e = Math.max(s, Math.min(endIdx, lines.length - 1));

    if (s === 0 && e === lines.length - 1) {
      editor.commands.setContent('<p></p>', true);
      this.setCursorPos(1, false);
      this.lastEditPos = 1;
      return;
    }

    const first = lines[s];
    const last = lines[e];
    if (first.isCodeLine && last.isCodeLine && first.nodePos === last.nodePos) {
      const delFrom = s > 0 && lines[s - 1].nodePos === first.nodePos ? first.from - 1 : first.from;
      const delTo = e < lines.length - 1 && lines[e + 1].nodePos === last.nodePos && delFrom === first.from ? last.to + 1 : last.to;
      editor.chain().focus().deleteRange({ from: delFrom, to: delTo }).run();
    } else if (!first.isFullBlock || !last.isFullBlock) {
      // 折行段落内的局部视觉行删除：精确删除所选视觉行字符区间
      const delFrom = first.from;
      const delTo = last.to;
      if (delTo > delFrom) {
        editor.chain().focus().deleteRange({ from: delFrom, to: delTo }).run();
      }
    } else {
      editor.chain().focus().deleteRange({ from: first.nodePos, to: last.nodeEnd }).run();
    }
    this.lastEditPos = editor.state.selection.head;
  }

  private indentLines(count: number, right: boolean): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    const curIdx = getCurrentRichLineIndex(editor, lines);
    const endIdx = Math.min(lines.length - 1, curIdx + count - 1);
    this.indentLineRange(curIdx, endIdx, right ? 'right' : 'left');
  }

  private indentLineRange(startIdx: number, endIdx: number, dir: 'right' | 'left' | 'auto'): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    const tr = editor.state.tr;
    for (let i = Math.min(endIdx, lines.length - 1); i >= Math.max(0, startIdx); i--) {
      const l = lines[i];
      if (dir === 'right') {
        tr.insertText('  ', l.from, l.from);
      } else if (dir === 'left') {
        const m = /^(\t| {1,2})/.exec(l.text);
        if (m) tr.delete(l.from, l.from + m[0].length);
      } else {
        // auto: 清理多余行首空格为 2 格对齐
        const m = /^[ \t]+/.exec(l.text);
        if (m) {
          const spaces = m[0].replace(/\t/g, '  ').length;
          const aligned = ' '.repeat(Math.floor(spaces / 2) * 2);
          tr.insertText(aligned, l.from, l.from + m[0].length);
        }
      }
    }
    editor.view.dispatch(tr);
  }

  private deleteChars(count: number, forward: boolean, reg: string): void {
    const editor = this.getEditor();
    if (!editor) return;
    const { $from } = editor.state.selection;
    const start = $from.start($from.depth);
    const end = $from.end($from.depth);
    const from = forward ? $from.pos : Math.max(start, $from.pos - count);
    const to = forward ? Math.min(end, $from.pos + count) : $from.pos;
    if (to > from) {
      this.setRegister(reg, editor.state.doc.textBetween(from, to), false, false);
      editor.chain().focus().deleteRange({ from, to }).run();
      this.lastEditPos = editor.state.selection.head;
    }
  }

  private deleteToLineEnd(enterInsert: boolean, reg: string): void {
    const editor = this.getEditor();
    if (!editor) return;
    const { $from } = editor.state.selection;
    const end = $from.end($from.depth);
    if (end > $from.pos) {
      this.setRegister(reg, editor.state.doc.textBetween($from.pos, end), false, false);
      editor.chain().focus().deleteRange({ from: $from.pos, to: end }).run();
      this.lastEditPos = editor.state.selection.head;
    }
    if (enterInsert) {
      this.mode = 'insert';
      this.syncVisualState();
    }
  }

  private replaceChars(ch: string, count: number): void {
    const editor = this.getEditor();
    if (!editor) return;
    const { $from } = editor.state.selection;
    const end = $from.end($from.depth);
    const len = Math.min(count, end - $from.pos);
    if (len <= 0) return;
    const tr = editor.state.tr.insertText(ch.repeat(len), $from.pos, $from.pos + len);
    editor.view.dispatch(tr);
    this.setCursorPos($from.pos + len - 1, false);
    this.lastEditPos = $from.pos;
  }

  private joinLines(count: number, withSpace: boolean): void {
    const editor = this.getEditor();
    if (!editor) return;
    const lines = collectRichLines(editor);
    const curIdx = getCurrentRichLineIndex(editor, lines);
    const merges = Math.max(1, count > 1 ? count - 1 : 1);
    const endIdx = Math.min(lines.length - 1, curIdx + merges);
    if (endIdx <= curIdx) return;

    const pieces = [lines[curIdx].text];
    for (let i = curIdx + 1; i <= endIdx; i++) {
      pieces.push(withSpace ? lines[i].text.replace(/^\s+/, '') : lines[i].text);
    }
    const merged = pieces.join(withSpace ? ' ' : '');
    const tr = editor.state.tr;
    tr.delete(lines[curIdx + 1].nodePos, lines[endIdx].nodeEnd);
    tr.insertText(merged, lines[curIdx].from, lines[curIdx].to);
    editor.view.dispatch(tr);
    this.lastEditPos = editor.state.selection.head;
  }

  private swapCase(s: string): string {
    return Array.from(s).map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join('');
  }

  private toggleCaseAtCursor(count: number): void {
    const editor = this.getEditor();
    if (!editor) return;
    const { $from } = editor.state.selection;
    const end = $from.end($from.depth);
    const to = Math.min(end, $from.pos + count);
    if (to <= $from.pos) return;
    const orig = editor.state.doc.textBetween($from.pos, to);
    const swapped = this.swapCase(orig);
    editor.chain().focus().insertContentAt({ from: $from.pos, to }, swapped).run();
    this.setCursorPos(Math.min(to, editor.state.doc.content.size), false);
    this.lastEditPos = $from.pos;
  }

  private pasteRegister(reg: string, after: boolean, count: number, moveCursorAfter: boolean): void {
    const editor = this.getEditor();
    if (!editor) return;

    const doPaste = (text: string, linewise: boolean) => {
      if (!text) return;
      const repeated = Array.from({ length: count }, () => text).join(linewise ? '\n' : '');
      if (linewise) {
        const lines = collectRichLines(editor);
        const curIdx = getCurrentRichLineIndex(editor, lines);
        const cur = lines[curIdx];
        if (!cur) return;
        const paras = repeated.split('\n').map((l) => `<p>${escapeHtml(l) || '<br>'}</p>`).join('');
        const insertPos = after ? cur.nodeEnd : cur.nodePos;
        editor.chain().focus().insertContentAt(insertPos, paras).run();
        if (!moveCursorAfter) {
          const updated = collectRichLines(editor);
          const targetIdx = after ? curIdx + 1 : curIdx;
          if (updated[targetIdx]) this.setCursorPos(updated[targetIdx].from, false);
        }
      } else {
        const { $from } = editor.state.selection;
        const pos = after ? Math.min($from.pos + 1, $from.end($from.depth)) : $from.pos;
        const tr = editor.state.tr.insertText(repeated, pos, pos);
        editor.view.dispatch(tr);
        this.setCursorPos(moveCursorAfter ? pos + repeated.length : Math.max(pos, pos + repeated.length - 1), false);
      }
      this.lastEditPos = editor.state.selection.head;
      this.vimCallbacks.onStatusFeedback(`${after ? 'p' : 'P'} 已粘贴`);
    };

    if (reg === '+' || reg === '*') {
      navigator.clipboard?.readText().then((txt) => {
        if (txt) doPaste(txt, txt.includes('\n'));
      }).catch(() => {
        const fallback = this.getRegister(reg);
        if (fallback) doPaste(fallback.text, fallback.linewise);
      });
      return;
    }

    const entry = this.getRegister(reg);
    if (entry) doPaste(entry.text, entry.linewise);
  }

  private getWordUnderCursor(): string {
    const r = this.resolveTextObject('w', true);
    const editor = this.getEditor();
    if (!r || !editor) return '';
    return editor.state.doc.textBetween(r.from, r.to).trim();
  }

  private playMacro(reg: string, count: number): void {
    const seq = this.macros.get(reg);
    if (!seq || seq.length === 0) {
      this.vimCallbacks.onStatusFeedback(`宏 @${reg} 为空`);
      return;
    }
    this.lastMacroReg = reg;
    this.isPlayingMacro = true;
    try {
      for (let i = 0; i < Math.min(count, 100); i++) {
        for (const k of seq) {
          const synthetic = new KeyboardEvent('keydown', {
            key: k.key,
            ctrlKey: k.ctrlKey,
            shiftKey: k.shiftKey,
            altKey: k.altKey,
            metaKey: k.metaKey,
            cancelable: true
          });
          if (this.mode === 'insert' && k.key.length === 1 && !k.ctrlKey && !k.altKey && !k.metaKey) {
            this.getEditor()?.chain().focus().insertContent(k.key).run();
          } else {
            this.handleKeyEvent(synthetic);
          }
        }
      }
    } finally {
      this.isPlayingMacro = false;
    }
    this.vimCallbacks.onStatusFeedback(`已回放宏 @${reg}${count > 1 ? ` ×${count}` : ''}`);
  }
}
