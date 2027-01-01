// 本地发布预检：先构建一次，再并行运行彼此独立的检查，省掉重复构建和纯串行等待。
// GitHub Actions 仍保留明确的逐步骤日志；这个入口用于 /acu-release 的本地闸门。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cache = join(root, '.tmp-release-npm-cache');
const env = { ...process.env, npm_config_cache: cache };
const npmCli = [
  process.env.npm_execpath,
  join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
].find((candidate) => candidate?.endsWith('.js') && existsSync(candidate));
if (!npmCli) {
  process.stderr.write('无法定位 npm CLI，不能运行本地并行预检。\n');
  process.exit(1);
}

function run(label, command, args) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    process.stdout.write(`\n[${label}] ${command} ${args.join(' ')}\n`);
    const child = spawn(command, args, {
      cwd: root,
      env,
      stdio: 'inherit',
      windowsHide: true,
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) {
        process.stdout.write(`[${label}] 通过（${((Date.now() - started) / 1000).toFixed(1)}s）\n`);
        resolve();
      } else {
        reject(new Error(`${label} 失败（exit=${String(code)}, signal=${String(signal)}）`));
      }
    });
  });
}

async function parallel(steps) {
  const results = await Promise.allSettled(steps.map((step) => run(...step)));
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}

try {
  rmSync(cache, { recursive: true, force: true });
  mkdirSync(cache, { recursive: true });

  // 构建一次即可；测试直接走 tests/run.mjs，避免 npm test 的 pretest 再构建一次。
  await run('build', process.execPath, [npmCli, 'run', 'build']);
  await parallel([
    ['skills', process.execPath, [npmCli, 'run', 'check:skills']],
    ['typecheck', process.execPath, [npmCli, 'run', 'typecheck']],
    ['lint', process.execPath, [npmCli, 'run', 'lint']],
    ['mutation', process.execPath, [npmCli, 'run', 'test:mutation']],
  ]);
  // 打包安装验收会在准备 tarball 时触发 prepack，重新构建并清理根目录 dist；
  // 测试与覆盖率都包含该验收，必须顺序运行，避免并发清理导致其他测试短暂找不到 dist。
  await run('tests', process.execPath, ['tests/run.mjs']);
  await run('coverage', process.execPath, [npmCli, 'run', 'coverage:check']);
  // 文档构建在本仓库的受限环境中会驱逐部分 VitePress 依赖，放在测试后单独执行。
  await run('docs', process.execPath, [npmCli, 'run', 'docs:build']);
  await parallel([
    ['docs-links', process.execPath, [npmCli, 'run', 'check:docs-links']],
    ['pack', process.execPath, [npmCli, 'run', 'check:pack']],
  ]);
  process.stdout.write('\n本地并行预检全部通过。\n');
} catch (error) {
  process.stderr.write(`\n本地并行预检失败：${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  rmSync(cache, { recursive: true, force: true });
}
