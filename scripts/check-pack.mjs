// 校验 npm 发布包：运行 `npm pack --dry-run --json` 并检查 tarball 文件清单。
// 需要先构建 dist（CI 在 npm run build 之后调用；prepack 也会在真实打包前构建）。
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** 当前包内的全部入口技能。 */
export const ENTRY_SKILLS = [
  'acu-init',
  'acu-discuss',
  'acu-spec',
  'acu-prototype',
  'acu-tasks',
  'acu-implement',
  'acu-implement-with-test',
  'acu-bugfix',
  'acu-review',
  'acu-commit',
  'acu-push',
  'acu-help',
];

/** 发布包允许出现的顶层条目。README 与 LICENSE 由 npm 自动收录，但 files 仍显式声明。 */
const ALLOWED_TOP_LEVEL = ['package.json', 'README.md', 'LICENSE', 'dist', 'skills'];
const REQUIRED_CORE_FILES = ['package.json', 'README.md', 'LICENSE', 'dist/cli.js'];

/** 递归列出仓库 skills/acu-* 下的全部文件，返回 POSIX 风格的仓库相对路径。 */
export function listSkillFiles(repoRoot) {
  const skillsRoot = join(repoRoot, 'skills');
  /** @type {string[]} */
  const files = [];
  if (!existsSync(skillsRoot)) {
    return files;
  }
  /** @param {string} directory @param {string} prefix */
  const walk = (directory, prefix) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = join(directory, entry.name);
      const relativePath = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(absolutePath, relativePath);
      } else if (entry.isFile()) {
        files.push(relativePath);
      }
    }
  };
  for (const entry of readdirSync(skillsRoot, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith('acu-')) {
      walk(join(skillsRoot, entry.name), `skills/${entry.name}`);
    }
  }
  return files.sort();
}

/**
 * 校验 npm pack JSON 中的文件清单，返回中文错误数组（空数组代表通过）。
 * @param {{ manifest: Record<string, any>, files: Array<{ path: string } | string>, repoRoot: string }} input
 * @returns {string[]}
 */
export function validatePack({ manifest, files, repoRoot }) {
  /** @type {string[]} */
  const errors = [];
  const paths = new Set(
    files.map((file) => (typeof file === 'string' ? file : file.path)).map((path) => path.replaceAll('\\', '/')),
  );

  if (manifest.name !== 'ai-coding-universe') {
    errors.push(`package.json 的 name 应为 ai-coding-universe，实际为 ${String(manifest.name)}。`);
  }
  const binPath = typeof manifest.bin?.acu === 'string' ? manifest.bin.acu.replace(/^\.\//, '') : '';
  if (binPath !== 'dist/cli.js') {
    errors.push('package.json 的 bin.acu 应指向 dist/cli.js。');
  }
  if (manifest.engines?.node !== '>=20') {
    errors.push('package.json 的 engines.node 应为 >=20。');
  }

  const declaredFiles = Array.isArray(manifest.files) ? manifest.files : [];
  for (const required of ['dist', 'skills', 'README.md', 'LICENSE']) {
    if (!declaredFiles.includes(required)) {
      errors.push(`package.json 的 files 应显式包含 ${required}。`);
    }
  }

  const dependencies = Object.keys(manifest.dependencies ?? {});
  if (dependencies.length > 0) {
    errors.push(`发布包不得声明第三方运行时依赖：${dependencies.join('、')}。`);
  }

  for (const required of REQUIRED_CORE_FILES) {
    if (!paths.has(required)) {
      errors.push(`发布包缺少必需文件：${required}。`);
    }
  }

  if (![...paths].some((path) => path.startsWith('dist/') && path.length > 'dist/'.length)) {
    errors.push('发布包缺少 dist 构建产物。');
  }

  for (const path of [...paths].sort()) {
    const topLevel = path.split('/')[0];
    if (!ALLOWED_TOP_LEVEL.includes(topLevel)) {
      errors.push(`发布包不应包含仓库内容或临时文件：${path}。`);
    }
  }

  const expectedSkillFiles = listSkillFiles(repoRoot);
  const expectedSkillSet = new Set(expectedSkillFiles);
  for (const path of expectedSkillFiles) {
    if (!paths.has(path)) {
      errors.push(`发布包缺少技能文件：${path}。`);
    }
  }
  for (const path of [...paths].sort()) {
    if (path.startsWith('skills/') && !expectedSkillSet.has(path)) {
      errors.push(`发布包包含不在 skills/acu-* 中的文件：${path}。`);
    }
  }

  for (const skill of ENTRY_SKILLS) {
    if (!paths.has(`skills/${skill}/SKILL.md`)) {
      errors.push(`发布包缺少入口技能 ${skill}/SKILL.md（以及它的 references）。`);
    }
  }

  return errors;
}

/** 找到 npm CLI 的 JavaScript 入口，以便用 node 直接调用并避免 Windows 的 .cmd 问题。 */
export function resolveNpmCli() {
  const candidates = [];
  if (process.env.npm_execpath) {
    candidates.push(process.env.npm_execpath);
  }
  candidates.push(join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  candidates.push(
    resolve(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  );
  return candidates.find((candidate) => candidate.endsWith('.js') && existsSync(candidate));
}

/** 用临时文件收集 npm pack 的 stdout/stderr，避免受限环境禁止子进程管道。 */
function runPackDryRun(repoRoot, npmCli) {
  const capture = mkdtempSync(join(tmpdir(), 'acu-check-pack-'));
  const stdoutPath = join(capture, 'stdout.json');
  const stderrPath = join(capture, 'stderr.txt');
  const stdoutFd = openSync(stdoutPath, 'w');
  const stderrFd = openSync(stderrPath, 'w');
  let result;
  try {
    result = spawnSync(
      process.execPath,
      [npmCli, 'pack', '--dry-run', '--json', '--ignore-scripts'],
      {
        cwd: repoRoot,
        stdio: ['ignore', stdoutFd, stderrFd],
        timeout: 120_000,
        windowsHide: true,
      },
    );
  } finally {
    closeSync(stdoutFd);
    closeSync(stderrFd);
  }
  const stdout = readFileSync(stdoutPath, 'utf8').replace(/^\uFEFF/, '');
  const stderr = readFileSync(stderrPath, 'utf8');
  rmSync(capture, { recursive: true, force: true });
  return { result, stdout, stderr };
}

function main() {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
  const npmCli = resolveNpmCli();
  if (!npmCli) {
    process.stderr.write('npm 发布包内容检查失败：找不到 npm CLI，无法运行 npm pack。\n');
    process.exitCode = 1;
    return;
  }

  const { result, stdout, stderr } = runPackDryRun(repoRoot, npmCli);
  if (result.error !== undefined || result.status !== 0) {
    process.stderr.write(
      `npm 发布包内容检查失败：npm pack --dry-run 未能完成（退出码 ${String(result.status)}）。\n${stderr}\n`,
    );
    process.exitCode = 1;
    return;
  }

  let packEntry;
  try {
    const entries = JSON.parse(stdout);
    packEntry = Array.isArray(entries) ? entries[0] : entries;
  } catch {
    process.stderr.write(`npm 发布包内容检查失败：无法解析 npm pack 的 JSON 输出。\n${stdout}\n`);
    process.exitCode = 1;
    return;
  }
  if (!packEntry || !Array.isArray(packEntry.files) || packEntry.files.length === 0) {
    process.stderr.write('npm 发布包内容检查失败：npm pack 没有返回任何文件，请先运行 npm run build。\n');
    process.exitCode = 1;
    return;
  }

  const manifest = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  const errors = validatePack({ manifest, files: packEntry.files, repoRoot });
  if (packEntry.name !== manifest.name || packEntry.version !== manifest.version) {
    errors.push(
      `npm pack 结果 ${String(packEntry.name)}@${String(packEntry.version)} 与 package.json 的 ${manifest.name}@${manifest.version} 不一致。`,
    );
  }

  if (errors.length > 0) {
    process.stderr.write('npm 发布包内容检查失败：\n');
    for (const error of errors) {
      process.stderr.write(`  - ${error}\n`);
    }
    process.exitCode = 1;
    return;
  }

  const skillCount = ENTRY_SKILLS.length;
  process.stdout.write(
    `npm 发布包内容检查通过：${packEntry.name}@${packEntry.version}，共 ${packEntry.files.length} 个文件，包含 ${skillCount} 个入口技能及其 references、dist/cli.js、README.md 与 LICENSE；不含 tests、.scratch、site 或临时文件。\n`,
  );
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main();
}
