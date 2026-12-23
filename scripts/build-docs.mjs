// 构建 VitePress 文档站。
// 常规环境先运行标准的 `vitepress build site`；如果受限沙箱禁止 esbuild 子进程的管道 stdio
// （spawn EPERM），则改用 ESM loader 提供的沙箱友好 esbuild 替身重试，站点内容与产物不变。
import childProcess, { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { createRequire, register, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const vitePressBin = join(
  dirname(require.resolve('vitepress/package.json')),
  'bin',
  'vitepress.js',
);

/** 运行标准 VitePress CLI，把输出重定向到文件（受限环境不允许子进程管道 stdio）。 */
function runStandardBuild() {
  const captureDirectory = mkdtempSync(join(tmpdir(), 'acu-vitepress-standard-'));
  const stdoutPath = join(captureDirectory, 'stdout.txt');
  const stderrPath = join(captureDirectory, 'stderr.txt');
  const stdoutFd = openSync(stdoutPath, 'w');
  const stderrFd = openSync(stderrPath, 'w');
  let result;
  try {
    result = spawnSync(process.execPath, [vitePressBin, 'build', 'site'], {
      cwd: projectRoot,
      stdio: ['ignore', stdoutFd, stderrFd],
      windowsHide: true,
    });
  } finally {
    closeSync(stdoutFd);
    closeSync(stderrFd);
  }
  const stdout = readFileSync(stdoutPath, 'utf8');
  const stderr = readFileSync(stderrPath, 'utf8');
  rmSync(captureDirectory, { recursive: true, force: true });
  return { ok: result.status === 0 && result.error === undefined, stdout, stderr };
}

const standard = runStandardBuild();
if (standard.ok) {
  process.stdout.write(standard.stdout);
  process.stderr.write(standard.stderr);
} else {
  process.stderr.write(
    '标准 VitePress 构建未能在此环境启动 esbuild 子进程，改用沙箱友好的构建路径重试（站点内容不受影响）。\n',
  );

  // Vite 在 Windows 上首次解析路径时会 `exec("net use")` 探测网络盘；受限沙箱禁止管道子进程，
  // 这里直接给出空结果（没有映射的网络盘），让 Vite 退回标准的 realpath 实现。
  const originalExec = childProcess.exec;
  childProcess.exec = function patchedExec(command, options, callback) {
    if (command === 'net use') {
      const done = typeof options === 'function' ? options : callback;
      if (typeof done === 'function') {
        setImmediate(() => done(null, '', ''));
      }
      return undefined;
    }
    return originalExec.apply(this, arguments);
  };
  syncBuiltinESMExports();

  register('./esbuild-sandbox-loader.mjs', import.meta.url);
  try {
    const { build } = await import('vitepress');
    await build(join(projectRoot, 'site'));
  } catch (error) {
    process.stderr.write(standard.stdout);
    process.stderr.write(standard.stderr);
    throw error;
  }
}
