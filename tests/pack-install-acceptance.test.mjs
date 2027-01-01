import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  ENTRY_SKILLS,
  resolveNpmCli,
  validatePack,
} from '../scripts/check-pack.mjs';
import { REPOSITORY_ROOT, createTempProject } from './support/temp-project.mjs';

const npmCli = resolveNpmCli();
const manifest = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'package.json'), 'utf8'));
const EXAMPLE_DIRECTORY = join(REPOSITORY_ROOT, 'site', 'examples', 'filter-bookmarks-by-tag');

/**
 * 通过 node 直接运行 npm CLI，并把 stdout/stderr 写入临时文件：
 * 不依赖 shell、不使用管道 stdio，也不访问网络（调用方负责 --offline）。
 */
function runNpm(args, cwd, env, options = {}) {
  const captureDirectory = mkdtempSync(join(tmpdir(), 'acu-npm-capture-'));
  const stdoutPath = join(captureDirectory, 'stdout.txt');
  const stderrPath = join(captureDirectory, 'stderr.txt');
  const stdoutFd = openSync(stdoutPath, 'w');
  const stderrFd = openSync(stderrPath, 'w');
  let result;
  try {
    result = spawnSync(process.execPath, [npmCli, ...args], {
      cwd,
      env,
      stdio: ['ignore', stdoutFd, stderrFd],
      timeout: options.timeoutMs ?? 120_000,
      windowsHide: true,
    });
  } finally {
    closeSync(stdoutFd);
    closeSync(stderrFd);
  }
  const stdout = readFileSync(stdoutPath, 'utf8');
  const stderr = readFileSync(stderrPath, 'utf8');
  rmSync(captureDirectory, { recursive: true, force: true });
  assert.equal(
    result.error,
    undefined,
    `运行 npm ${args.join(' ')} 失败：${result.error?.message}\nstdout：${stdout}\nstderr：${stderr}`,
  );
  return { status: result.status, stdout, stderr };
}

describe('干净环境 tarball 验收：npm pack → 离线安装 → init → validate/status', () => {
  /** @type {string} */
  let scratch;
  /** @type {Record<string, string>} */
  let npmEnv;
  /** @type {string} */
  let tarballPath;
  /** @type {Record<string, any>} */
  let packEntry;
  /** @type {string} */
  let consumer;
  /** @type {string} */
  let installedCli;
  let packResult;

  before(() => {
    assert.ok(npmCli, '应能找到 npm CLI 的 JavaScript 入口');
    scratch = mkdtempSync(join(tmpdir(), 'acu-pack-install-'));
    const userConfig = join(scratch, 'npmrc');
    writeFileSync(userConfig, '', 'utf8');
    npmEnv = {
      ...process.env,
      NO_COLOR: '1',
      npm_config_cache: join(scratch, 'npm-cache'),
      npm_config_userconfig: userConfig,
      npm_config_update_notifier: 'false',
      npm_config_fund: 'false',
      npm_config_audit: 'false',
      npm_config_progress: 'false',
      npm_config_loglevel: 'error',
    };

    // 真实运行 npm pack：prepack 会先构建 dist，然后生成 tarball 到临时目录。
    packResult = runNpm(
      ['pack', '--json', '--pack-destination', scratch],
      REPOSITORY_ROOT,
      npmEnv,
      { timeoutMs: 180_000 },
    );
    if (packResult.status !== 0) {
      throw new Error(`npm pack 失败（退出码 ${packResult.status}）：\n${packResult.stderr}`);
    }
    const entries = JSON.parse(packResult.stdout.replace(/^\uFEFF/, ''));
    packEntry = Array.isArray(entries) ? entries[0] : entries;
    tarballPath = join(scratch, packEntry.filename);
    assert.ok(existsSync(tarballPath), `应生成 tarball：${tarballPath}`);

    // 全新临时项目：只有最小 package.json，和仓库没有任何共享的 node_modules。
    consumer = join(scratch, 'consumer');
    mkdirSync(consumer, { recursive: true });
    writeFileSync(
      join(consumer, 'package.json'),
      `${JSON.stringify({ name: 'acu-pack-consumer', version: '1.0.0', private: true }, null, 2)}\n`,
      'utf8',
    );
  });

  after(() => {
    if (scratch) {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('npm pack 的 tarball 只包含十二个技能的 SKILL.md 与 references、CLI 产物、README 与 LICENSE', () => {
    assert.equal(packEntry.name, 'ai-coding-universe');
    assert.equal(packEntry.version, manifest.version);
    assert.equal(packEntry.filename, `ai-coding-universe-${manifest.version}.tgz`);
    assert.ok(packEntry.files.length > 0);

    const paths = packEntry.files.map((file) => file.path);
    const errors = validatePack({
      manifest,
      files: packEntry.files,
      repoRoot: REPOSITORY_ROOT,
    });
    assert.deepEqual(errors, [], `发布包校验应通过：${errors.join('；')}`);

    for (const required of ['package.json', 'README.md', 'LICENSE', 'dist/cli.js']) {
      assert.ok(paths.includes(required), `tarball 应包含 ${required}`);
    }
    for (const skill of ENTRY_SKILLS) {
      assert.ok(paths.includes(`skills/${skill}/SKILL.md`), `tarball 应包含 ${skill}/SKILL.md`);
      assert.ok(
        paths.some((path) => path.startsWith(`skills/${skill}/references/`)),
        `tarball 应包含 ${skill} 的 references`,
      );
    }
    assert.ok(
      paths.includes('skills/acu-init/references/config-template.md'),
      'tarball 应包含 /acu-init 的配置模板',
    );
    assert.ok(
      paths.includes('skills/acu-prototype/references/NOTES.md'),
      'tarball 应包含 /acu-prototype 的原型笔记模板',
    );

    for (const path of paths) {
      assert.doesNotMatch(
        path,
        /^(?:tests|site|\.scratch|src|scripts|docs|acu|\.github|node_modules)\//,
        `tarball 不应包含仓库内容：${path}`,
      );
      assert.ok(!path.endsWith('.tgz'), `tarball 不应包含临时 tarball：${path}`);
      assert.ok(!path.includes('/SKILL.md.tmp'), `tarball 不应包含临时文件：${path}`);
    }
  });

  it('在全新临时项目离线安装 tarball：没有第三方依赖，安装后的 acu --version 与 --help 可用', () => {
    const install = runNpm(
      ['install', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', '--no-package-lock', tarballPath],
      consumer,
      npmEnv,
    );
    assert.equal(
      install.status,
      0,
      `离线安装 tarball 应成功（退出码 ${install.status}）：\nstdout：${install.stdout}\nstderr：${install.stderr}`,
    );

    // 运行时依赖为空：node_modules 里除点文件外只有被安装的 ai-coding-universe 自己。
    const installedPackages = readdirSync(join(consumer, 'node_modules')).filter((name) => !name.startsWith('.'));
    assert.deepEqual(installedPackages, ['ai-coding-universe'], '不应安装任何第三方运行时依赖');
    const installedManifest = JSON.parse(
      readFileSync(join(consumer, 'node_modules', 'ai-coding-universe', 'package.json'), 'utf8'),
    );
    assert.deepEqual(installedManifest.dependencies ?? {}, {});
    assert.ok(!existsSync(join(consumer, 'node_modules', 'yaml')), 'devDependencies 不应被安装到使用者项目中');

    const version = runNpm(['exec', '--offline', '--', 'acu', '--version'], consumer, npmEnv);
    assert.equal(version.status, 0, `acu --version 应成功：${version.stderr}`);
    assert.equal(version.stdout.trim(), manifest.version, 'acu --version 应输出 package.json 的版本');

    const help = runNpm(['exec', '--offline', '--', 'acu', '--help'], consumer, npmEnv);
    assert.equal(help.status, 0, `acu --help 应成功：${help.stderr}`);
    assert.match(help.stdout, /[\u4e00-\u9fff]/u, '帮助应为中文');
    for (const command of ['init', 'update', 'validate', 'status', 'verification', 'verify', 'archive']) {
      assert.ok(help.stdout.includes(command), `帮助应列出 ${command} 命令`);
    }

    installedCli = join(consumer, 'node_modules', 'ai-coding-universe', 'dist', 'cli.js');
    assert.ok(existsSync(installedCli), '应存在安装后的 dist/cli.js');
    for (const excluded of ['tests', 'site', '.scratch', 'src', 'scripts', 'docs']) {
      assert.equal(
        existsSync(join(consumer, 'node_modules', 'ai-coding-universe', excluded)),
        false,
        `安装后的包不应包含 ${excluded}/`,
      );
    }
  });

  it('安装后的 npx ai-coding-universe init --agent dsh --yes 写入技能与受管区块，并可用技能模板生成 config/constitution', () => {
    const init = runNpm(
      ['exec', '--offline', '--yes', '--', 'ai-coding-universe', 'init', '--agent', 'dsh', '--yes'],
      consumer,
      npmEnv,
    );
    assert.equal(
      init.status,
      0,
      `npx ai-coding-universe init 应成功（退出码 ${init.status}）：\nstdout：${init.stdout}\nstderr：${init.stderr}`,
    );
    assert.match(init.stdout, /[\u4e00-\u9fff]/u, 'init 输出应为中文');
    assert.ok(init.stdout.includes('.agents/skills'), 'init 应告知技能安装位置');

    for (const skill of ENTRY_SKILLS) {
      const installedSkill = join(consumer, '.agents', 'skills', skill, 'SKILL.md');
      assert.ok(existsSync(installedSkill), `.agents/skills/${skill}/SKILL.md 应存在`);
      assert.equal(
        readFileSync(installedSkill, 'utf8'),
        readFileSync(join(REPOSITORY_ROOT, 'skills', skill, 'SKILL.md'), 'utf8'),
        `安装后的 ${skill} 应与包内技能一致`,
      );
    }
    for (const reference of [
      '.agents/skills/acu-init/references/config-template.md',
      '.agents/skills/acu-init/references/constitution-template.md',
      '.agents/skills/acu-prototype/references/NOTES.md',
      '.agents/skills/acu-tasks/references/tasks-template.md',
      '.agents/skills/acu-help/references/routing.md',
    ]) {
      assert.ok(existsSync(join(consumer, reference)), `应安装 ${reference}`);
    }

    const agents = readFileSync(join(consumer, 'AGENTS.md'), 'utf8');
    assert.match(agents, /<!-- acu-workflow:start -->[\s\S]*\/acu-init[\s\S]*<!-- acu-workflow:end -->/);
    for (const directory of ['acu/changes', 'acu/archive']) {
      assert.ok(existsSync(join(consumer, directory)), `init 应创建 ${directory} 目录`);
    }
    assert.equal(existsSync(join(consumer, 'acu', 'specs')), false, '新流程不再创建主规格目录');
    for (const excluded of ['acu/config.yaml', 'acu/constitution.md']) {
      assert.equal(existsSync(join(consumer, excluded)), false, `${excluded} 应由 /acu-init 生成，而不是由 init 自动写入`);
    }

    // /acu-init 技能自带模板：静态检查模板覆盖 config 与 constitution 的关键结构。
    const configTemplate = readFileSync(
      join(consumer, '.agents/skills/acu-init/references/config-template.md'),
      'utf8',
    );
    for (const phrase of ['version: 1', 'language: zh-CN', 'project:', 'checks:', 'conventions:']) {
      assert.ok(configTemplate.includes(phrase), `/acu-init 配置模板应包含 ${phrase}`);
    }
    const constitutionTemplate = readFileSync(
      join(consumer, '.agents/skills/acu-init/references/constitution-template.md'),
      'utf8',
    );
    for (const heading of ['项目原则', '代码与设计', '测试与验证', '协作与确认', '安全与隐私']) {
      assert.ok(constitutionTemplate.includes(heading), `/acu-init 原则模板应包含「${heading}」`);
    }
  });

  it('安装后的 CLI 能在临时项目里通过示例变更的 validate 与 status，并给出中文下一步', () => {
    const project = createTempProject('acu-installed-example-');
    try {
      cpSync(join(EXAMPLE_DIRECTORY, 'before'), project.root, { recursive: true });
      cpSync(
        join(EXAMPLE_DIRECTORY, 'change'),
        project.path('acu/changes/filter-bookmarks-by-tag'),
        { recursive: true },
      );

      const capture = mkdtempSync(join(tmpdir(), 'acu-installed-cli-'));
      const runInstalled = (args) => {
        const stdoutPath = join(capture, 'stdout.txt');
        const stderrPath = join(capture, 'stderr.txt');
        const stdoutFd = openSync(stdoutPath, 'w');
        const stderrFd = openSync(stderrPath, 'w');
        let result;
        try {
          result = spawnSync(process.execPath, [installedCli, ...args], {
            cwd: project.root,
            env: { ...process.env, NO_COLOR: '1' },
            stdio: ['ignore', stdoutFd, stderrFd],
            timeout: 60_000,
            windowsHide: true,
          });
        } finally {
          closeSync(stdoutFd);
          closeSync(stderrFd);
        }
        return {
          status: result.status,
          stdout: readFileSync(stdoutPath, 'utf8'),
          stderr: readFileSync(stderrPath, 'utf8'),
        };
      };
      try {
        const validate = runInstalled(['validate']);
        assert.equal(validate.status, 0, `安装后的 acu validate 应通过：${validate.stderr}`);
        assert.match(validate.stdout, /[\u4e00-\u9fff]/u, 'validate 输出应为中文');
        assert.equal(validate.stderr, '');

        const status = runInstalled(['status', '--json']);
        assert.equal(status.status, 0, `安装后的 acu status --json 应通过：${status.stderr}`);
        const parsed = JSON.parse(status.stdout);
        assert.equal(parsed.ok, true);
        assert.equal(parsed.configured, true);
        assert.equal(parsed.changes.length, 1);
        assert.equal(parsed.changes[0].id, 'filter-bookmarks-by-tag');
        assert.equal(parsed.changes[0].next, '/acu-commit');
        assert.deepEqual(parsed.changes[0].tasks, { done: 3, total: 3 });

        const humanStatus = runInstalled(['status']);
        assert.equal(humanStatus.status, 0);
        assert.match(humanStatus.stdout, /[\u4e00-\u9fff]/u, 'status 输出应为中文');
        assert.ok(humanStatus.stdout.includes('filter-bookmarks-by-tag'));
        assert.ok(humanStatus.stdout.includes('/acu-commit'));
      } finally {
        rmSync(capture, { recursive: true, force: true });
      }
    } finally {
      project.cleanup();
    }
  });
});
