/**
 * 轻量本地声明：在零新增 npm 依赖（无 @types/node）条件下，使 tsconfig.test.json 严格覆盖 Node 24 原生测试文件。
 */
declare module 'node:test' {
  export function describe(name: string, fn: () => void | Promise<void>): void;
  export function it(name: string, fn: () => void | Promise<void>): void;
  export function test(name: string, fn: () => void | Promise<void>): void;
}

declare module 'node:assert/strict' {
  const assert: {
    (value: unknown, message?: string | Error): asserts value;
    ok(value: unknown, message?: string | Error): asserts value;
    strictEqual<T>(actual: unknown, expected: T, message?: string | Error): asserts actual is T;
    notStrictEqual(actual: unknown, expected: unknown, message?: string | Error): void;
    deepStrictEqual<T>(actual: unknown, expected: T, message?: string | Error): asserts actual is T;
    match(string: string, regexp: RegExp, message?: string | Error): void;
    doesNotMatch(string: string, regexp: RegExp, message?: string | Error): void;
    throws(fn: () => unknown, error?: RegExp | Function | Error, message?: string): void;
    doesNotThrow(fn: () => unknown, message?: string): void;
  };
  export default assert;
}
