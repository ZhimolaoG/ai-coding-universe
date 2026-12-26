import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { REPOSITORY_ROOT, createTempProject } from './support/temp-project.mjs';

const EXAMPLE_DIRECTORY = join(REPOSITORY_ROOT, 'site', 'examples', 'filter-bookmarks-by-tag');
const CHANGE_ID = 'filter-bookmarks-by-tag';
const ENTRY_SKILLS = [
  'acu-init',
  'acu-discuss',
  'acu-spec',
  'acu-prototype',
  'acu-tasks',
  'acu-implement',
  'acu-bugfix',
  'acu-review',
  'acu-commit',
  'acu-push',
  'acu-help',
];

/** 用继承/丢弃的 stdio 探测 git，避免受限环境对子进程管道的限制。 */
function detectGit() {
  try {
    const result = spawnSync('git', ['--version'], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 15_000,
    });
    return result.error === undefined && result.status === 0;
  } catch {
    return false;
  }
}

const GIT_AVAILABLE = detectGit();

/** 读取示例产物中的文本。 */
function readExample(relativePath) {
  return readFileSync(join(EXAMPLE_DIRECTORY, relativePath), 'utf8');
}

/**
 * 构造一个隔离的 Git 运行器：临时 HOME 隔离用户配置，临时文件收集输出；
 * LC_ALL=C 让非快进失败信息稳定为英文，便于断言。
 */
function createGitRunner(scratch) {
  const home = join(scratch, 'git-home');
  mkdirSync(home, { recursive: true });
  return function git(cwd, args, { allowFailure = false, env = {} } = {}) {
    const capture = mkdtempSync(join(tmpdir(), 'acu-workflow-git-'));
    const stdoutPath = join(capture, 'stdout.txt');
    const stderrPath = join(capture, 'stderr.txt');
    const stdoutFd = openSync(stdoutPath, 'w');
    const stderrFd = openSync(stderrPath, 'w');
    let result;
    try {
      result = spawnSync(
        'git',
        [
          '-c', 'user.name=ACU 验收',
          '-c', 'user.email=acu-acceptance@example.invalid',
          '-c', 'commit.gpgsign=false',
          '-c', 'core.autocrlf=false',
          '-c', 'core.safecrlf=false',
          '-c', 'init.defaultBranch=main',
          ...args,
        ],
        {
          cwd,
          env: {
            ...process.env,
            HOME: home,
            USERPROFILE: home,
            XDG_CONFIG_HOME: home,
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_TERMINAL_PROMPT: '0',
            LC_ALL: 'C',
            LANG: 'C',
            ...env,
          },
          stdio: ['ignore', stdoutFd, stderrFd],
          timeout: 30_000,
          windowsHide: true,
        },
      );
    } finally {
      closeSync(stdoutFd);
      closeSync(stderrFd);
    }
    const stdout = readFileSync(stdoutPath, 'utf8');
    const stderr = readFileSync(stderrPath, 'utf8');
    rmSync(capture, { recursive: true, force: true });
    if (result.error !== undefined) {
      throw new Error(`运行 git ${args.join(' ')} 失败：${result.error.message}`);
    }
    if (!allowFailure) {
      assert.equal(result.status, 0, `git ${args.join(' ')} 失败（退出码 ${result.status}）：${stderr}`);
    }
    return { status: result.status, stdout, stderr };
  };
}

/** 用临时文件收集任意 Node 进程的 stdout/stderr。 */
function runNodeCapture(args, cwd) {
  const capture = mkdtempSync(join(tmpdir(), 'acu-workflow-node-'));
  const stdoutPath = join(capture, 'stdout.txt');
  const stderrPath = join(capture, 'stderr.txt');
  const stdoutFd = openSync(stdoutPath, 'w');
  const stderrFd = openSync(stderrPath, 'w');
  let result;
  try {
    result = spawnSync(process.execPath, args, {
      cwd,
      env: { ...process.env, NO_COLOR: '1' },
      stdio: ['ignore', stdoutFd, stderrFd],
      timeout: 60_000,
      windowsHide: true,
    });
  } finally {
    closeSync(stdoutFd);
    closeSync(stderrFd);
  }
  const stdout = readFileSync(stdoutPath, 'utf8');
  const stderr = readFileSync(stderrPath, 'utf8');
  rmSync(capture, { recursive: true, force: true });
  assert.equal(result.error, undefined, `运行 node ${args.join(' ')} 失败：${result.error?.message}`);
  return { status: result.status, stdout, stderr };
}

/**
 * 仅用于受限沙箱的 GIT_SSH 垫片：把 git 的 ssh 调用转给同一个 bare 仓库上真实的
 * git receive-pack / upload-pack。它不模拟协议、不改断言，只绕开沙箱里无法启动的 sh.exe；
 * 普通机器与 GitHub Actions 的本地 file 传输不会走这条路径。
 */
function createSandboxSshHelper(scratch, remote) {
  const scriptPath = join(scratch, 'acu-fake-ssh.cjs');
  const scriptSource = [
    "'use strict';",
    "const { spawn } = require('node:child_process');",
    'const repo = process.env.ACU_FAKE_SSH_REPO;',
    "if (!repo) { process.stderr.write('ACU_FAKE_SSH_REPO is missing\\n'); process.exit(1); }",
    'const args = process.argv.slice(2);',
    "if (args.includes('-G')) { process.exit(0); }",
    "const command = args.join(' ');",
    "const program = command.includes('git-upload-pack') ? 'upload-pack' : command.includes('git-receive-pack') ? 'receive-pack' : null;",
    "if (program === null) { process.stderr.write('unexpected ssh invocation: ' + command + '\\n'); process.exit(1); }",
    "const child = spawn('git', [program, repo], { stdio: ['inherit', 'inherit', 'inherit'], env: process.env });",
    "child.on('error', (error) => { process.stderr.write(String(error) + '\\n'); process.exit(1); });",
    "child.on('exit', (code) => process.exit(code === null ? 1 : code));",
    '',
  ].join('\n');
  writeFileSync(scriptPath, scriptSource, 'utf8');

  let wrapperPath;
  if (process.platform === 'win32') {
    // Windows 上 git 的 GIT_SSH 不能直接运行 .cjs，需要用 .cmd 包装到当前 Node 可执行文件。
    wrapperPath = join(scratch, 'acu-fake-ssh.cmd');
    writeFileSync(
      wrapperPath,
      `@echo off\r\n"${process.execPath}" "${scriptPath}" %*\r\n`,
      'ascii',
    );
  } else {
    wrapperPath = join(scratch, 'acu-fake-ssh.sh');
    const quote = (value) => `"${value.replaceAll('"', '\\"')}"`;
    writeFileSync(
      wrapperPath,
      `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(scriptPath)} "$@"\n`,
      'utf8',
    );
    chmodSync(wrapperPath, 0o755);
  }
  return { GIT_SSH: wrapperPath, ACU_FAKE_SSH_REPO: remote };
}

function configText() {
  return [
    'version: 1',
    'language: zh-CN',
    'project:',
    '  name: bookmarks-demo',
    '  summary: 一个用于验收 ACU 完整流程的本地书签示例项目。',
    'checks:',
    '  test: node test/filter.test.js',
    'conventions:',
    '  - 所有文档与提交说明使用中文',
    '  - 行为变更先写失败测试，再写最小实现',
    '',
  ].join('\n');
}

function constitutionText() {
  return [
    '# 项目原则',
    '',
    '> 最后确认：2026-12-23；适用版本：ACU 0.1。',
    '',
    '## 一、我们优先什么',
    '',
    '- 可读与可维护优先于一次交付的速度。',
    '- 行为以主规格与验收场景为准。',
    '',
    '## 二、代码与设计',
    '',
    '- 小型纯函数承担可复用的过滤逻辑，不引入第三方运行时依赖。',
    '',
    '## 三、测试与验证',
    '',
    '- 行为变更必须先写会失败的测试，再写最小实现使其通过。',
    '- 检查必须实际运行并记录结果；未运行的检查不得写成通过，也不得编造结果。',
    '',
    '## 四、协作与确认',
    '',
    '- 每个阶段结束展示摘要并等待用户确认。',
    '- 提交只包含本次变更相关的文件；提交不自动推送。',
    '',
    '## 五、安全与隐私',
    '',
    '- 不提交密钥与个人数据，不读取用户未要求纳入的文件。',
    '',
    '## 六、变更管理',
    '',
    '- 主规格与归档是唯一长期真相；修订原则需用户确认并记录日期。',
    '',
  ].join('\n');
}

const BOOKMARKS_SOURCE = [
  '/**',
  ' * 返回带有指定标签的书签，并保持传入顺序。',
  ' * @param {Array<{ title: string, tags: string[] }>} bookmarks',
  ' * @param {string} tag',
  ' */',
  'export function filterByTag(bookmarks, tag) {',
  '  return bookmarks.filter((bookmark) => bookmark.tags.includes(tag));',
  '}',
  '',
].join('\n');

const BOOKMARKS_TEST = [
  "import assert from 'node:assert/strict';",
  "import { test } from 'node:test';",
  "import { filterByTag } from '../src/core/bookmarks.js';",
  '',
  'const bookmarks = [',
  "  { title: '工作笔记', tags: ['工作'] },",
  "  { title: '旅行清单', tags: ['旅行'] },",
  "  { title: '工作复盘', tags: ['工作', '复盘'] },",
  '];',
  '',
  "test('只保留带指定标签的书签并保持保存顺序', () => {",
  "  assert.deepEqual(filterByTag(bookmarks, '工作').map((bookmark) => bookmark.title), [",
  "    '工作笔记',",
  "    '工作复盘',",
  '  ]);',
  '});',
  '',
  "test('没有匹配标签时返回空列表', () => {",
  "  assert.deepEqual(filterByTag(bookmarks, '学习'), []);",
  '});',
  '',
].join('\n');

function reviewText(baselineCommit) {
  return [
    '# 审核报告：filter-bookmarks-by-tag',
    '',
    '- 结论：通过',
    '- 轮次：1',
    '',
    '## 审核范围与基线',
    '',
    `- 比较基线：${baselineCommit}；审核范围为本变更的 acu 产物、实现文件 src/core/bookmarks.js 与测试 test/filter.test.js。`,
    '- 不计入：与本次变更无关的既有代码与用户未提交改动。',
    '',
    '## 规范轴',
    '',
    '- REQ-BOOK-002「列出书签」：指定的标签只返回匹配书签，保持原顺序；证据：src/core/bookmarks.js 的 filterByTag 与 test/filter.test.js。',
    '- REQ-BOOK-003「处理未知标签与空结果」：没有匹配标签时返回空列表；验收由测试覆盖。',
    '- 任务 T1、T2、T3：均已勾选并完成验证。',
    '- 漏实现、偏离、多做未要求的行为：无。',
    '',
    '## 质量轴',
    '',
    '- 项目原则（acu/constitution.md）：符合；过滤逻辑是纯函数，不引入依赖。',
    '- 边界条件与错误处理：符合；无匹配标签返回空列表。',
    '- 测试质量：符合；测试只断言可观察的过滤结果并先于实现编写。',
    '',
    '## 已配置检查',
    '',
    '- `node test/filter.test.js`：通过（退出码 0）。',
    '- `npm run typecheck`：未配置。',
    '- `npm run lint`：未配置。',
    '- `npm run build`：未配置。',
    '',
    '## 补充验证',
    '',
    '- `node -e "process.exit(0)"`：通过（退出码 0）；验证项 V1；执行记录 E1。',
    '',
    '## 验证证据',
    '',
    '- V1：当前通过；证据：E1（执行记录，退出码 0）。',
    '',
    '## 旧阻塞关闭核对',
    '',
    '无（首轮审核，无上一轮阻塞项）。',
    '',
    '## 阻塞项',
    '',
    '无',
    '',
    '## 建议项',
    '',
    '无',
    '',
  ].join('\n');
}

describe('端到端验收：中等变更走通安装 → 归档 → 本地提交 → 推送与失败恢复', { skip: !GIT_AVAILABLE }, () => {
  it('退出码、中文输出、规范合并、本地提交、首次推送 upstream 与远程分支更新都符合规格', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'acu-workflow-scratch-'));
    const project = createTempProject('acu-workflow-project-');
    const git = createGitRunner(scratch);
    try {
      // 1. npx init 等价入口：安装技能与受管区块。
      const init = project.run(['init', '--agent', 'dsh', '--yes']);
      assert.equal(init.status, 0, `init 应成功：${init.stderr}`);
      assert.match(init.stdout, /[\u4e00-\u9fff]/u, 'init 输出应为中文');
      for (const skill of ENTRY_SKILLS) {
        assert.ok(project.exists(`.agents/skills/${skill}/SKILL.md`), `应安装 ${skill}`);
      }
      assert.match(
        project.read('AGENTS.md'),
        /<!-- acu-workflow:start -->\n[\s\S]*\n<!-- acu-workflow:end -->/,
        'init 应写入受管区块',
      );
      // /acu-prototype 与 /acu-help 的入口契约随安装一起就位（详细契约由各自的契约测试覆盖）。
      const prototypeSkill = project.read('.agents/skills/acu-prototype/SKILL.md');
      const helpSkill = project.read('.agents/skills/acu-help/SKILL.md');
      assert.match(prototypeSkill, /^---\r?\n[\s\S]*?name: acu-prototype[\s\S]*?---\r?\n/u);
      assert.match(prototypeSkill, /disable-model-invocation: true/u);
      assert.ok(prototypeSkill.includes('/acu-prototype'));
      assert.ok(project.exists('.agents/skills/acu-prototype/references/NOTES.md'));
      assert.match(helpSkill, /^---\r?\n[\s\S]*?name: acu-help[\s\S]*?---\r?\n/u);
      assert.ok(helpSkill.includes('/acu-help'));
      assert.ok(project.exists('.agents/skills/acu-help/references/routing.md'));
      for (const recommended of ['/acu-spec', '/acu-implement', '/acu-review', '/acu-commit', '/acu-push']) {
        assert.ok(
          project.read('.agents/skills/acu-help/references/routing.md').includes(recommended),
          `acu-help 的路由应覆盖 ${recommended}`,
        );
      }

      // 2. /acu-init 的产物：按已安装模板的结构写出 config 与 constitution，然后用 CLI 校验。
      const configTemplate = project.read('.agents/skills/acu-init/references/config-template.md');
      const constitutionTemplate = project.read('.agents/skills/acu-init/references/constitution-template.md');
      for (const phrase of ['version: 1', 'language: zh-CN', 'project:', 'checks:', 'conventions:']) {
        assert.ok(configTemplate.includes(phrase), `config 模板应包含 ${phrase}`);
      }
      for (const heading of ['项目原则', '代码与设计', '测试与验证', '协作与确认', '安全与隐私', '变更管理']) {
        assert.ok(constitutionTemplate.includes(heading), `constitution 模板应包含「${heading}」`);
      }
      // 项目已经有 bookmarks 能力的主规格（来自已确认的基线）；本次变更将修改其中的需求。
      cpSync(join(EXAMPLE_DIRECTORY, 'before', 'acu', 'specs'), project.path('acu/specs'), {
        recursive: true,
      });
      project.write('acu/config.yaml', configText());
      project.write('acu/constitution.md', constitutionText());
      // 这个临时项目自身的最小包清单属于基线（已存在项目），不随本次变更提交。
      project.write('package.json', `${JSON.stringify({
        name: 'bookmarks-demo',
        version: '0.0.0',
        private: true,
        type: 'module',
        scripts: { test: 'node test/filter.test.js' },
      }, null, 2)}\n`);
      const validateAfterInit = project.run(['validate']);
      assert.equal(validateAfterInit.status, 0, `初始化后 validate 应通过：${validateAfterInit.stderr}`);
      assert.match(validateAfterInit.stdout, /[\u4e00-\u9fff]/u, 'validate 输出应为中文');
      const statusAfterInit = project.run(['status', '--json']);
      assert.equal(statusAfterInit.status, 0, statusAfterInit.stderr);
      const initializedStatus = JSON.parse(statusAfterInit.stdout);
      assert.equal(initializedStatus.configured, true);
      assert.deepEqual(initializedStatus.changes, []);

      // 基线提交：技能、受管区块、配置与原则。
      git(project.root, ['init', '-q']);
      git(project.root, ['add', '-A']);
      git(project.root, ['commit', '-q', '-m', '初始化 ACU 配置与项目原则']);
      const baselineCommit = git(project.root, ['rev-parse', 'HEAD']).stdout.trim();
      assert.equal(git(project.root, ['branch', '--show-current']).stdout.trim(), 'main');
      assert.equal(git(project.root, ['status', '--porcelain']).stdout.trim(), '');

      // 3. /acu-discuss：写入提案。此时下一步应是 /acu-spec。
      const changeDirectory = `acu/changes/${CHANGE_ID}`;
      project.write(`${changeDirectory}/proposal.md`, readExample('change/proposal.md'));
      let status = JSON.parse(project.run(['status', '--json']).stdout);
      assert.equal(status.changes[0].size, '中');
      assert.equal(status.changes[0].next, '/acu-spec');
      assert.match(status.changes[0].reason, /[\u4e00-\u9fff]/u);

      // 4. /acu-spec：规范增量 + 独立设计。下一步应是 /acu-tasks。
      project.write(
        `${changeDirectory}/specs/bookmarks/spec.md`,
        readExample('change/specs/bookmarks/spec.md'),
      );
      project.write(`${changeDirectory}/design.md`, readExample('change/design.md'));
      status = JSON.parse(project.run(['status', '--json']).stdout);
      assert.equal(status.changes[0].next, '/acu-tasks');

      // 5. /acu-tasks：先写入全部未完成的任务，下一步应是 /acu-implement。
      const unfinishedTasks = readExample('change/tasks.md').replaceAll('[x]', '[ ]');
      project.write(`${changeDirectory}/tasks.md`, unfinishedTasks);
      status = JSON.parse(project.run(['status', '--json']).stdout);
      assert.equal(status.changes[0].next, '/acu-implement');
      assert.deepEqual(status.changes[0].tasks, { done: 0, total: 3 });

      // 6. /acu-implement：写入实现与测试，并实际运行测试；完成后勾选任务。
      project.write('src/core/bookmarks.js', BOOKMARKS_SOURCE);
      project.write('test/filter.test.js', BOOKMARKS_TEST);
      // 直接运行测试文件让 node:test 在当前进程内执行，避免嵌套 `node --test` 再派生进程
      // （受限环境可能禁止子进程管道）；在普通机器与 CI 上等价。
      const implementationTests = runNodeCapture(['test/filter.test.js'], project.root);
      assert.equal(
        implementationTests.status,
        0,
        `实现测试应通过：\n${implementationTests.stdout}\n${implementationTests.stderr}`,
      );
      project.write(`${changeDirectory}/tasks.md`, readExample('change/tasks.md'));
      status = JSON.parse(project.run(['status', '--json']).stdout);
      assert.deepEqual(status.changes[0].tasks, { done: 3, total: 3 });
      assert.equal(status.changes[0].next, '/acu-review');
      const verified = project.run(['verify', '--change', CHANGE_ID, '--item', 'V1', '--json']);
      assert.equal(verified.status, 0, `验证项 V1 的真实执行应产生当前证据：${verified.stdout}${verified.stderr}`);

      // 7. /acu-review：写入结论为通过的审核报告，validate 通过，下一步应是 /acu-commit。
      project.write(`${changeDirectory}/review.md`, reviewText(baselineCommit));
      status = JSON.parse(project.run(['status', '--json']).stdout);
      assert.equal(status.changes[0].next, '/acu-commit');
      assert.equal(status.changes[0].stage, '提交');
      const validateBeforeArchive = project.run(['validate']);
      assert.equal(validateBeforeArchive.status, 0, `归档前 validate 应通过：${validateBeforeArchive.stderr}`);

      // 8. /acu-commit 的归档：合并主规格、移动变更目录、输出中文摘要。
      const archived = project.run(['archive', CHANGE_ID]);
      assert.equal(archived.status, 0, `归档应成功：${archived.stderr}`);
      assert.equal(archived.stderr, '');
      assert.match(archived.stdout, /[\u4e00-\u9fff]/u, '归档输出应为中文');
      assert.ok(archived.stdout.includes(`acu/archive/${CHANGE_ID}`), '归档输出应告知归档位置');
      assert.ok(archived.stdout.includes('acu/specs/bookmarks/spec.md'), '归档输出应告知更新的主规格');
      assert.equal(project.exists(`acu/changes/${CHANGE_ID}`), false);
      assert.equal(project.exists(`acu/archive/${CHANGE_ID}`), true);
      assert.equal(
        project.read('acu/specs/bookmarks/spec.md'),
        readExample('after/acu/specs/bookmarks/spec.md'),
        '主规格应与归档后的示例一致',
      );
      assert.equal(
        project.read(`acu/archive/${CHANGE_ID}/specs/bookmarks/spec.md`),
        readExample('change/specs/bookmarks/spec.md'),
        '归档应保留原规范增量',
      );
      const validateAfterArchive = project.run(['validate']);
      assert.equal(validateAfterArchive.status, 0, `归档后 validate 应通过：${validateAfterArchive.stderr}`);
      status = JSON.parse(project.run(['status', '--json']).stdout);
      assert.deepEqual(status.changes, [], '归档后不应再有活跃变更');
      const helpAfterArchive = project.run(['status']);
      assert.equal(helpAfterArchive.status, 0);
      assert.match(helpAfterArchive.stdout, /[\u4e00-\u9fff]/u, '没有活跃变更时的提示应为中文');

      // 9. /acu-commit 的本地提交：只暂存本次变更相关文件，使用中文提交说明。
      const relatedPaths = [
        `acu/archive/${CHANGE_ID}`,
        'acu/specs/bookmarks/spec.md',
        'src/core/bookmarks.js',
        'test/filter.test.js',
      ];
      git(project.root, ['add', '-A', '--', ...relatedPaths]);
      const staged = git(project.root, ['diff', '--cached', '--name-only']).stdout
        .split(/\r?\n/u)
        .filter((line) => line.length > 0)
        .sort();
      assert.deepEqual(staged, [
        `acu/archive/${CHANGE_ID}/design.md`,
        `acu/archive/${CHANGE_ID}/evidence/executions/E1.json`,
        `acu/archive/${CHANGE_ID}/evidence/slots/E1`,
        `acu/archive/${CHANGE_ID}/proposal.md`,
        `acu/archive/${CHANGE_ID}/review.md`,
        `acu/archive/${CHANGE_ID}/specs/bookmarks/spec.md`,
        `acu/archive/${CHANGE_ID}/tasks.md`,
        'acu/specs/bookmarks/spec.md',
        'src/core/bookmarks.js',
        'test/filter.test.js',
      ], '暂存区应只包含本次变更相关的归档、主规格、实现与测试文件');

      const commitSubject = 'feat: 书签列表支持按标签筛选';
      const commitBody = [
        `- 归档变更 ${CHANGE_ID} 到 acu/archive/${CHANGE_ID}`,
        '- 合并 bookmarks 能力的规范增量到 acu/specs/bookmarks/spec.md',
        '- 实现 filterByTag 与对应测试',
      ].join('\n');
      git(project.root, ['commit', '-q', '-m', commitSubject, '-m', commitBody]);
      assert.equal(
        Number.parseInt(git(project.root, ['rev-list', '--count', 'HEAD']).stdout.trim(), 10),
        2,
        '默认一次变更只创建一个提交（加基线共两个）',
      );
      assert.equal(git(project.root, ['log', '-1', '--pretty=%s']).stdout.trim(), commitSubject);
      assert.match(git(project.root, ['log', '-1', '--pretty=%B']).stdout, /[\u4e00-\u9fff]/u);
      const committedFiles = git(project.root, ['show', '--name-only', '--pretty=format:', 'HEAD']).stdout
        .split(/\r?\n/u)
        .filter((line) => line.length > 0)
        .sort();
      assert.deepEqual(committedFiles, staged, '提交应恰好包含暂存的本次变更文件');
      assert.equal(git(project.root, ['status', '--porcelain']).stdout.trim(), '', '提交后工作区应干净');
      assert.equal(git(project.root, ['remote']).stdout.trim(), '', '提交本身不配置远程、不推送');

      // 10. /acu-push：本地 bare remote 模拟。首次推送设置 upstream，推送后远端与本地一致。
      const remote = join(scratch, 'origin.git');
      git(scratch, ['init', '-q', '--bare', remote]);
      assert.notEqual(
        git(remote, ['show-ref'], { allowFailure: true }).status,
        0,
        '推送前远端应没有分支',
      );
      git(project.root, ['remote', 'add', 'origin', remote]);
      assert.ok(git(project.root, ['remote', '-v']).stdout.includes(remote));

      // 普通机器（含 GitHub Actions）直接用本地 file 传输推送。受限沙箱里 Git for Windows 的
      // sh.exe 可能无法创建信号管道（"couldn't create signal pipe"），此时改用仅测试用的 GIT_SSH
      // 垫片：仍然执行真实 `git push -u origin main`，由同一个 bare 仓库上真实的 git receive-pack /
      // upload-pack 收发数据；断言与本地 file 传输完全相同。
      let remoteEnv = {};
      let remoteUrl = remote;
      let firstPush = git(project.root, ['push', '-u', 'origin', 'main'], { allowFailure: true });
      const transportUnavailable =
        firstPush.status !== 0 &&
        /couldn't create signal pipe|Exec format error|unable to fork/i.test(firstPush.stderr);
      if (transportUnavailable) {
        assert.notEqual(
          git(remote, ['show-ref'], { allowFailure: true }).status,
          0,
          '传输层失败不应已经改变远端',
        );
        remoteEnv = createSandboxSshHelper(scratch, remote);
        remoteUrl = 'ssh://acu-acceptance-helper/local-bare-repository';
        git(project.root, ['remote', 'set-url', 'origin', remoteUrl]);
        firstPush = git(project.root, ['push', '-u', 'origin', 'main'], {
          allowFailure: true,
          env: remoteEnv,
        });
      }
      assert.equal(firstPush.status, 0, `首次推送应成功：${firstPush.stderr}`);
      assert.match(firstPush.stderr, /main/u, '首次推送应报告 main 分支');
      assert.equal(
        git(project.root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).stdout.trim(),
        'origin/main',
        '首次推送应设置 upstream',
      );
      assert.equal(git(project.root, ['config', '--get', 'branch.main.remote']).stdout.trim(), 'origin');
      assert.equal(git(project.root, ['config', '--get', 'branch.main.merge']).stdout.trim(), 'refs/heads/main');
      assert.equal(
        git(remote, ['rev-parse', 'main']).stdout.trim(),
        git(project.root, ['rev-parse', 'HEAD']).stdout.trim(),
        '远端 main 应指向本地提交',
      );
      assert.equal(git(remote, ['log', '-1', '--pretty=%s']).stdout.trim(), commitSubject);
      assert.equal(
        Number.parseInt(git(remote, ['rev-list', '--count', 'main']).stdout.trim(), 10),
        2,
        '远端应包含基线与本次变更两个提交',
      );

      // 11. 失败路径：另一个克隆向远端追加提交后，本地的普通推送必须被拒绝，
      //     不得覆盖远端，也不得丢失本地提交；用户手动 rebase 解决分歧后可以正常推送。
      const other = join(scratch, 'other-clone');
      git(scratch, ['clone', '-q', remoteUrl, other], { env: remoteEnv });
      writeFileSync(join(other, 'remote-note.md'), '# 远程并行改动\n', 'utf8');
      git(other, ['add', 'remote-note.md']);
      git(other, ['commit', '-q', '-m', '远程并行改动：补充标签筛选说明']);
      git(other, ['push', '-q', 'origin', 'main'], { env: remoteEnv });
      const remoteTipAfterOther = git(remote, ['rev-parse', 'main']).stdout.trim();
      assert.notEqual(remoteTipAfterOther, git(project.root, ['rev-parse', 'HEAD']).stdout.trim());

      writeFileSync(join(project.root, 'local-note.md'), '# 本地并行改动\n', 'utf8');
      git(project.root, ['add', 'local-note.md']);
      git(project.root, ['commit', '-q', '-m', '本地并行改动：补充使用说明']);
      const localTipBeforeRejectedPush = git(project.root, ['rev-parse', 'HEAD']).stdout.trim();

      const rejected = git(project.root, ['push', 'origin', 'main'], {
        allowFailure: true,
        env: remoteEnv,
      });
      assert.notEqual(rejected.status, 0, '非快进推送应返回非零退出码');
      assert.match(
        rejected.stderr,
        /non-fast-forward|fetch first|rejected/i,
        `推送失败应报告非快进原因：${rejected.stderr}`,
      );
      assert.equal(
        git(remote, ['rev-parse', 'main']).stdout.trim(),
        remoteTipAfterOther,
        '被拒绝的推送不得改变远端分支，更不得强制覆盖',
      );
      assert.equal(
        git(project.root, ['rev-parse', 'HEAD']).stdout.trim(),
        localTipBeforeRejectedPush,
        '推送失败后本地提交必须保留',
      );
      assert.equal(git(project.root, ['status', '--porcelain']).stdout.trim(), '', '推送失败不污染工作区');
      assert.equal(
        git(project.root, ['cat-file', '-e', `${localTipBeforeRejectedPush}^{commit}`], { allowFailure: true }).status,
        0,
        '本地提交对象应仍然存在',
      );

      // 手动解决分歧（不是 ACU 自动行为）：rebase 到远端最新提交后再次普通推送。
      git(project.root, ['pull', '--rebase', 'origin', 'main'], { env: remoteEnv });
      const rebased = git(project.root, ['push', 'origin', 'main'], { env: remoteEnv });
      assert.equal(rebased.status, 0);
      assert.equal(
        git(remote, ['rev-parse', 'main']).stdout.trim(),
        git(project.root, ['rev-parse', 'HEAD']).stdout.trim(),
        '手动 rebase 后远端应追上本地',
      );
      const remoteSubjects = git(remote, ['log', '--pretty=%s', '--reverse']).stdout
        .split(/\r?\n/u)
        .filter((line) => line.length > 0);
      assert.deepEqual(remoteSubjects, [
        '初始化 ACU 配置与项目原则',
        commitSubject,
        '远程并行改动：补充标签筛选说明',
        '本地并行改动：补充使用说明',
      ]);
    } finally {
      project.cleanup();
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
