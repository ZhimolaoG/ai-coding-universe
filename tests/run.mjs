// 零依赖的测试入口：逐个以独立 Node 进程运行 tests/ 下的 *.test.mjs，
// 不依赖各 Node 20 版本之间仍有差异的 `node --test` 文件发现行为。
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const testsDirectory = dirname(fileURLToPath(import.meta.url));

/** 递归收集测试文件，按路径排序保证输出顺序稳定。 */
function collectTestFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTestFiles(absolutePath));
    } else if (entry.isFile() && entry.name.endsWith('.test.mjs')) {
      files.push(absolutePath);
    }
  }
  return files;
}

const testFiles = collectTestFiles(testsDirectory).sort();
if (testFiles.length === 0) {
  process.stderr.write('没有找到任何测试文件。\n');
  process.exitCode = 1;
}

const captureDir = mkdtempSync(join(tmpdir(), 'acu-test-run-'));
let failed = 0;

try {
  for (const [index, testFile] of testFiles.entries()) {
    const stdoutPath = join(captureDir, `stdout-${index}.txt`);
    const stderrPath = join(captureDir, `stderr-${index}.txt`);
    writeFileSync(stdoutPath, '');
    writeFileSync(stderrPath, '');
    const stdoutFd = openSync(stdoutPath, 'w');
    const stderrFd = openSync(stderrPath, 'w');
    let result;
    try {
      result = spawnSync(process.execPath, [testFile], {
        cwd: resolve(testsDirectory, '..'),
        env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
        stdio: ['ignore', stdoutFd, stderrFd],
        timeout: 120_000,
        windowsHide: true,
      });
    } finally {
      closeSync(stdoutFd);
      closeSync(stderrFd);
    }
    const stdout = readFileSync(stdoutPath, 'utf8');
    const stderr = readFileSync(stderrPath, 'utf8');
    const relativePath = testFile.slice(testsDirectory.length + 1).split('\\').join('/');
    process.stdout.write(`\n── ${relativePath} ──\n${stdout}`);
    if (stderr.length > 0) {
      process.stderr.write(stderr);
    }
    if (result.error !== undefined) {
      process.stderr.write(`运行 ${relativePath} 失败：${result.error.message}\n`);
      failed += 1;
    } else if (result.status !== 0) {
      process.stderr.write(`测试文件失败：${relativePath}（退出码 ${result.status}）\n`);
      failed += 1;
    }
  }
} finally {
  rmSync(captureDir, { recursive: true, force: true });
}

process.stdout.write(
  `\n共 ${testFiles.length} 个测试文件，${testFiles.length - failed} 个通过，${failed} 个失败。\n`,
);
process.exitCode = failed === 0 ? 0 : 1;
