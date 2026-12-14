/**
 * 双内核 Vim 无 DOM 纯逻辑辅助模块：
 * 1. `:set nu / nonu / rnu / nornu` 行号选项解析（统一固定视觉行号策略）；
 * 2. `:N` / `:$` / `:+N` / `:-N` 视觉行号跳转地址解析；
 * 3. `@replit/codemirror-vim` 系统剪贴板 `+` / `*` 寄存器安全接管（防止重复 defineRegister 抛错）。
 */

export interface VimSetLineNumberResult {
  handled: boolean;
  nextShow?: boolean;
  shouldPersist: boolean;
  feedback: string;
}

export interface VimRegisterLike {
  keyBuffer: string[];
  insertModeChanges: unknown[];
  searchQueries: string[];
  linewise: boolean;
  blockwise: boolean;
  setText(text?: string, linewise?: boolean, blockwise?: boolean): void;
  pushText(text: string, linewise?: boolean): void;
  pushInsertModeChanges(): void;
  pushSearchQuery(): void;
  clear(): void;
  toString(): string;
}

export interface VimRegisterControllerLike {
  registers?: Record<string, VimRegisterLike>;
}

/** 固定视觉行号策略下对 `:set` 行号选项的统一解析。 */
export function parseVimSetLineNumberOption(rawOpt: string, currentShow: boolean): VimSetLineNumberResult {
  const opt = String(rawOpt ?? '').trim().toLowerCase();
  if (opt === 'nu' || opt === 'number') {
    return { handled: true, nextShow: true, shouldPersist: true, feedback: ':set number 已开启固定视觉行号' };
  }
  if (opt === 'nonu' || opt === 'nonumber') {
    return { handled: true, nextShow: false, shouldPersist: true, feedback: ':set nonumber 已关闭文档行号' };
  }
  if (opt === 'nu!' || opt === 'number!') {
    const next = !currentShow;
    return {
      handled: true,
      nextShow: next,
      shouldPersist: true,
      feedback: next ? ':set number 已开启固定视觉行号' : ':set nonumber 已关闭文档行号'
    };
  }
  if (
    opt === 'rnu' || opt === 'relativenumber' ||
    opt === 'nornu' || opt === 'norelativenumber' ||
    opt === 'rnu!' || opt === 'relativenumber!'
  ) {
    return {
      handled: true,
      shouldPersist: false,
      feedback: '当前版本使用固定视觉行号 1, 2, 3...，不支持相对行号'
    };
  }
  return {
    handled: false,
    shouldPersist: false,
    feedback: '支持 :set nu / nonu'
  };
}

/** 解析 Ex 跳转命令（`:N` / `:$` / `:$-N` / `:.` / `:.±N` / `:+N` / `:-N`）对应的目标视觉行号（1-based 钳制）。 */
export function resolveVimTargetVisualLine(
  rawInput: string,
  currentVisualLine: number,
  totalVisualLines: number,
  fallbackZeroBasedLine?: number
): number {
  const total = Math.max(1, totalVisualLines);
  const raw = String(rawInput ?? '').trim().replace(/^:+/, '').trim();
  let target = (fallbackZeroBasedLine ?? 0) + 1;
  if (raw === '$') {
    target = total;
  } else if (raw === '.') {
    target = currentVisualLine;
  } else if (/^\$\s*([+-])\s*(\d+)$/.test(raw)) {
    const m = /^\$\s*([+-])\s*(\d+)$/.exec(raw)!;
    const delta = parseInt(m[2], 10);
    target = total + (m[1] === '+' ? delta : -delta);
  } else if (/^\.\s*([+-])\s*(\d*)$/.test(raw)) {
    const m = /^\.\s*([+-])\s*(\d*)$/.exec(raw)!;
    const delta = m[2] ? parseInt(m[2], 10) : 1;
    target = currentVisualLine + (m[1] === '+' ? delta : -delta);
  } else if (/^\d+$/.test(raw)) {
    target = parseInt(raw, 10);
  } else if (/^([+-])(\d*)$/.test(raw)) {
    const m = /^([+-])(\d*)$/.exec(raw)!;
    const delta = m[2] ? parseInt(m[2], 10) : 1;
    target = currentVisualLine + (m[1] === '+' ? delta : -delta);
  }
  return Math.max(1, Math.min(total, target));
}

/**
 * 安全接管 CodeMirror Vim 的 `+` 与 `*` 系统剪贴板寄存器（共享文本与行/块级状态）：
 * 直接覆写 registerController.registers 而不是重复调用 Vim.defineRegister('+', ...)，
 * 避免抛出 "Register already defined +" 导致编辑器初始化白屏（RISK-009）。
 */
export function installClipboardRegisters(
  registerController: VimRegisterControllerLike | null | undefined,
  getCache: () => string,
  setCache: (val: string) => void,
  writeSystemClipboard: (val: string) => void
): boolean {
  if (!registerController?.registers) return false;

  const sharedFlags = { linewise: false, blockwise: false };
  const sharedReg: VimRegisterLike = {
    keyBuffer: [],
    insertModeChanges: [],
    searchQueries: [],
    get linewise() { return sharedFlags.linewise; },
    set linewise(v: boolean) { sharedFlags.linewise = !!v; },
    get blockwise() { return sharedFlags.blockwise; },
    set blockwise(v: boolean) { sharedFlags.blockwise = !!v; },
    setText: (text?: string, linewise?: boolean, blockwise?: boolean) => {
      const val = text ?? '';
      setCache(val);
      sharedFlags.linewise = !!linewise;
      sharedFlags.blockwise = !!blockwise;
      try { writeSystemClipboard(val); } catch { /* 剪贴板不可用时静默降级至内存缓冲 */ }
    },
    pushText: (text: string, linewise?: boolean) => {
      const merged = (getCache() || '') + text;
      setCache(merged);
      if (linewise !== undefined) sharedFlags.linewise = !!linewise;
      try { writeSystemClipboard(merged); } catch { /* 静默降级 */ }
    },
    pushInsertModeChanges: () => {},
    pushSearchQuery: () => {},
    clear: () => {
      setCache('');
      sharedFlags.linewise = false;
      sharedFlags.blockwise = false;
    },
    toString: () => getCache()
  };

  registerController.registers['+'] = sharedReg;
  registerController.registers['*'] = sharedReg;
  return true;
}

export interface PendingNotePayload {
  noteId: string;
  content: string;
  plainText: string;
}

/**
 * 防抖编辑事件安全派发器（CQR-01）：
 * 调度时静态捕获发起编辑时的 noteId，杜绝快速切换笔记导致笔记 A 正文覆写笔记 B，
 * 并支持在切换笔记、`:w`/`:wq`、`Ctrl+S` 与锁屏前同步 flush 末次编辑。
 */
export class DeferredNoteEmitter {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: PendingNotePayload | null = null;

  constructor(
    private readonly onEmit: (payload: PendingNotePayload) => void,
    private readonly delayMs = 240
  ) {}

  schedule(noteId: string, content: string, plainText: string): void {
    if (!noteId) return;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const captured: PendingNotePayload = { noteId, content, plainText };
    this.pending = captured;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pending = null;
      this.onEmit(captured);
    }, this.delayMs);
  }

  /** 若存在尚未发出的防抖编辑，立即同步派发给其原属 noteId 并清空定时器。 */
  flush(): boolean {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.pending) return false;
    const payload = this.pending;
    this.pending = null;
    this.onEmit(payload);
    return true;
  }

  /** 取消挂起定时器并丢弃未派发载荷。 */
  cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;
  }

  hasPending(): boolean {
    return this.pending !== null;
  }
}
