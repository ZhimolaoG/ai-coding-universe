import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const esbuildCli = join(dirname(dirname(require.resolve('esbuild'))), 'bin', 'esbuild');

// Windows 的 esbuild 入口是带 shebang 的 JS 包装；Linux/macOS 上可能是原生 ELF/Mach-O。
// 按文件首字节区分：JS 用 node 运行，原生可执行文件直接运行，避免把 ELF 交给 node 解析。
const isJavaScriptEntry = readFileSync(esbuildCli).subarray(0, 2).toString() === '#!';

/** 用开发依赖 esbuild 打包并加载 TypeScript 源码，供测试在最高接缝直接导入。 */
export function runEsbuild(args, options = {}) {
  return spawnSync(
    isJavaScriptEntry ? process.execPath : esbuildCli,
    isJavaScriptEntry ? [esbuildCli, ...args] : args,
    { stdio: 'inherit', windowsHide: true, ...options },
  );
}
