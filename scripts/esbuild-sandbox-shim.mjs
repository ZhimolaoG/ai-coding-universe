// 受限沙箱会拒绝带管道 stdio 的子进程，Vite 原生 esbuild 服务因此无法启动（spawn EPERM）。
// 文档构建脚本通过 ESM loader 把 Vite 对 `esbuild` 的导入重定向到这里：
// - build：用 esbuild 命令行 + 继承 stdio 打包 VitePress 配置（仅支持 Vite 配置打包所需的选项）；
// - transform / formatMessages：用进程内的 esbuild-wasm 完成 TypeScript 转译与压缩。
// 站点内容与输出不受影响；常规环境同样适用。
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

if (globalThis.self === undefined) {
  globalThis.self = globalThis;
}

const require = createRequire(import.meta.url);
const wasmDirectory = dirname(require.resolve('esbuild-wasm/package.json'));
const browserModule = await import(
  pathToFileURL(join(wasmDirectory, 'lib', 'browser.js')).href
);
const wasm = browserModule.default ?? browserModule;
await wasm.initialize({
  wasmModule: new WebAssembly.Module(readFileSync(join(wasmDirectory, 'esbuild.wasm'))),
  worker: false,
});

// Vite 自带固定版本的 esbuild；优先从 vite 的依赖位置取同版本命令行。
const viteRequire = createRequire(require.resolve('vite/package.json'));
const esbuildCli = viteRequire.resolve('esbuild/bin/esbuild');

export const version = wasm.version;
export const transform = wasm.transform;
export const formatMessages = wasm.formatMessages;

/** 只实现 Vite 的 bundleConfigFile 所需的那一次 esbuild.build 调用。 */
export async function build(options = {}) {
  const entry = Array.isArray(options.entryPoints) ? options.entryPoints[0] : undefined;
  const unsupportedPlugins = Array.isArray(options.plugins) && options.plugins.length > 0;
  if (
    typeof entry !== 'string' ||
    options.write !== false ||
    options.bundle !== true ||
    options.entryPoints?.length !== 1 ||
    !unsupportedPlugins
  ) {
    throw new Error(
      '文档构建的 esbuild 替身只支持打包 Vite/VitePress 配置；请升级 scripts/esbuild-sandbox-shim.mjs。',
    );
  }

  const format = options.format === 'cjs' ? 'cjs' : 'esm';
  const directory = mkdtempSync(join(tmpdir(), 'acu-vitepress-config-'));
  const outfile = join(directory, `config.${format === 'cjs' ? 'cjs' : 'mjs'}`);
  const target = Array.isArray(options.target)
    ? options.target.join(',')
    : (options.target ?? `node${process.versions.node}`);
  // Vite 的 inject-file-scope-variables 插件会为配置文件注入这几个常量；这里用 banner 达到同样效果。
  const banner = [
    `const __vite_injected_original_dirname = ${JSON.stringify(dirname(entry))};`,
    `const __vite_injected_original_filename = ${JSON.stringify(entry)};`,
    `const __vite_injected_original_import_meta_url = ${JSON.stringify(pathToFileURL(entry).href)};`,
  ].join('');

  const args = [
    esbuildCli,
    entry,
    '--bundle',
    `--format=${format}`,
    `--platform=${typeof options.platform === 'string' ? options.platform : 'node'}`,
    `--target=${target}`,
    '--packages=external',
    '--log-level=warning',
    '--charset=utf8',
    `--outfile=${outfile}`,
    `--banner:js=${banner}`,
  ];
  if (options.sourcemap === 'inline') {
    args.push('--sourcemap=inline');
  }
  for (const [key, value] of Object.entries(options.define ?? {})) {
    args.push(`--define:${key}=${String(value)}`);
  }

  try {
    const result = spawnSync(process.execPath, args, {
      cwd: typeof options.absWorkingDir === 'string' ? options.absWorkingDir : process.cwd(),
      stdio: 'inherit',
    });
    if (result.error !== undefined) {
      throw result.error;
    }
    if (result.status !== 0) {
      throw new Error(`esbuild 打包 VitePress 配置失败，退出码 ${String(result.status)}。`);
    }
    const text = readFileSync(outfile, 'utf8');
    return {
      outputFiles: [{ path: outfile, text, contents: Buffer.from(text) }],
      metafile: { inputs: { [entry]: { bytes: 0, imports: [] } }, outputs: {} },
      warnings: [],
      errors: [],
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export const context = () => {
  throw new Error('文档构建的 esbuild 替身不支持 esbuild.context。');
};
export const analyzeMetafile = wasm.analyzeMetafile;

export default {
  version,
  build,
  transform,
  formatMessages,
  context,
  analyzeMetafile,
};
