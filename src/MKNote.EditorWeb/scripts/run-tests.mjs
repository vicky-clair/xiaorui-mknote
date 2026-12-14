/**
 * MKNote.EditorWeb 零依赖离线测试运行器（ADR-001）：
 * 复用 Vite 现有依赖链中的 esbuild 将 tests/*.test.ts 编译至系统临时目录 os.tmpdir()，
 * 调用 Node 24 原生 `node --test` 单次非交互执行，并在 finally 中清理临时目录。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const testsDir = path.join(projectRoot, 'tests');

function collectTestFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTestFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results.sort();
}

const entryPoints = collectTestFiles(testsDir);
if (entryPoints.length === 0) {
  console.error('未找到任何 tests/**/*.test.ts 测试文件。');
  process.exit(1);
}

const tmpOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mknote-editorweb-test-'));
let exitCode = 1;

try {
  const builtFiles = [];
  for (let i = 0; i < entryPoints.length; i++) {
    const entry = entryPoints[i];
    const base = path.basename(entry, '.ts');
    const outFile = path.join(tmpOutDir, `${i}_${base}.mjs`);
    await build({
      entryPoints: [entry],
      outfile: outFile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      sourcemap: false,
      logLevel: 'warning'
    });
    builtFiles.push(outFile);
  }

  const run = spawnSync(process.execPath, ['--test', ...builtFiles], {
    stdio: 'inherit',
    env: { ...process.env, CI: 'true' }
  });
  if (run.error) {
    console.error('[run-tests] Failed to launch node --test:', run.error);
  }
  exitCode = run.status ?? 1;
} finally {
  try {
    fs.rmSync(tmpOutDir, { recursive: true, force: true });
  } catch {
    // 临时目录清理失败不影响测试真实退出码
  }
}

process.exit(exitCode);
