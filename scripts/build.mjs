import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const esbuildPackage = dirname(dirname(require.resolve('esbuild')));
const esbuildCli = join(esbuildPackage, 'bin', 'esbuild');
const projectRoot = fileURLToPath(new URL('..', import.meta.url));

// 通过 esbuild 的命令行入口并以继承的 stdio 运行：
// 某些受限沙箱禁止子进程的管道 stdio，而继承 stdio 在本地、CI 与 Windows 上都可靠。
// 用 esbuild 把 CLI 与构建期依赖（yaml）打包进 dist/cli.js，发布包因此没有第三方运行时依赖。
const result = spawnSync(
  process.execPath,
  [
    esbuildCli,
    join(projectRoot, 'src', 'cli.ts'),
    '--bundle',
    '--platform=node',
    '--format=esm',
    '--target=node20',
    '--charset=utf8',
    '--legal-comments=eof',
    '--log-level=warning',
    // yaml 以 CommonJS 形式内联后会调用 require('process')；给 ESM 产物提供真实的 require。
    '--banner:js=import { createRequire as __acuCreateRequire } from "node:module"; const require = __acuCreateRequire(import.meta.url);',
    `--outfile=${join(projectRoot, 'dist', 'cli.js')}`,
  ],
  { stdio: 'inherit', cwd: projectRoot },
);

if (result.error !== undefined) {
  throw result.error;
}
if (result.status !== 0) {
  process.exitCode = result.status ?? 1;
  throw new Error(`esbuild 构建失败，退出码 ${result.status}`);
}
