import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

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

/**
 * 在临时项目里运行 git：隔离全局配置与用户身份，用临时文件收集 stdout/stderr，
 * 不触碰真实仓库的 Git 配置，也不访问网络。
 */
function git(project, args, { allowFailure = false } = {}) {
  const capture = mkdtempSync(join(tmpdir(), 'acu-git-'));
  const home = join(capture, 'home');
  mkdirSync(home, { recursive: true });
  const stdoutPath = join(capture, 'stdout.txt');
  const stderrPath = join(capture, 'stderr.txt');
  const stdoutFd = openSync(stdoutPath, 'w');
  const stderrFd = openSync(stderrPath, 'w');
  let result;
  try {
    result = spawnSync(
      'git',
      [
        '-c', 'user.name=ACU 测试',
        '-c', 'user.email=acu-test@example.invalid',
        '-c', 'commit.gpgsign=false',
        '-c', 'core.autocrlf=false',
        '-c', 'core.safecrlf=false',
        ...args,
      ],
      {
        cwd: project.root,
        env: {
          ...process.env,
          HOME: home,
          USERPROFILE: home,
          XDG_CONFIG_HOME: home,
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_TERMINAL_PROMPT: '0',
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
}

const DEFAULT_CHECKS = {
  test: 'npm test',
  typecheck: 'npm run typecheck',
  lint: 'npm run lint',
  build: 'npm run build',
};

function configText() {
  return [
    'version: 1',
    'language: zh-CN',
    'project:',
    '  name: demo-project',
    '  summary: 用于端到端验证归档与本地提交的示例项目。',
    'checks:',
    ...Object.entries(DEFAULT_CHECKS).map(([key, command]) => `  ${key}: ${command}`),
    '',
  ].join('\n');
}

const PROPOSAL = [
  '# 变更提案：add-login',
  '',
  '- 变更 ID：add-login',
  '- 规模：中',
  '- 适用流程：需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交',
  '- 跳过阶段：无',
  '- 跳过原因：无',
  '- 基线提交：无',
  '',
  '## 背景与问题',
  '',
  '用户目前缺少统一的登录入口。',
  '',
  '## 目标',
  '',
  '提供邮箱密码登录。',
  '',
  '## 预期结果',
  '',
  '- 用户输入正确的邮箱与密码后可以进入工作台。',
  '',
  '## 范围',
  '',
  '### 包含',
  '',
  '- 登录表单与登录成功后的跳转。',
  '',
  '### 不包含',
  '',
  '- 用户注册与找回密码。',
  '',
  '## 约束',
  '',
  '- 不新增运行时依赖。',
  '',
].join('\n');

function requirementBlock({ id, title, prose, scenarios }) {
  return [
    `### ${id} ${title}`,
    '',
    prose,
    '',
    '#### 验收场景',
    '',
    ...scenarios.map((scenario) => `- ${scenario}`),
    '',
  ].join('\n');
}

function mainSpec(blocks) {
  return ['# 登录', '', ...blocks.flatMap((block) => [block, '']), ''].join('\n');
}

function deltaText({ added = [], modified = [], removed = [] }) {
  const lines = ['# 登录 规范增量', ''];
  for (const [name, blocks] of [
    ['新增需求', added],
    ['修改需求', modified],
    ['删除需求', removed],
  ]) {
    if (blocks.length === 0) {
      continue;
    }
    lines.push(`## ${name}`, '', ...blocks.flatMap((block) => [block, '']));
  }
  return lines.join('\n');
}

const AUTO_CHECKS = [
  '- `npm test`：通过（退出码 0）。',
  '- `npm run typecheck`：通过（退出码 0）。',
  '- `npm run lint`：通过（退出码 0）。',
  '- `npm run build`：通过（退出码 0）。',
].join('\n');

function reviewText(verdict = '通过') {
  return [
    '# 审核报告：add-login',
    '',
    `- 结论：${verdict}`,
    '- 轮次：1',
    '',
    '## 审核范围与基线',
    '',
    '比较基线：无（非 Git 范围）；只审核本次变更引入的差异，不计无关既有代码与用户未提交改动。',
    '',
    '## 规范轴',
    '',
    '逐条核对 REQ-AUTH-001、REQ-AUTH-002 与验收场景：登录与失败提示均已满足，无漏实现、无偏离、无未要求行为。',
    '',
    '## 质量轴',
    '',
    '检查项目原则、可读性、复杂度、边界条件、错误处理、安全与测试质量，未发现阻塞项。',
    '',
    '## 已配置检查',
    '',
    AUTO_CHECKS,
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
    verdict === '通过' ? '无' : '- B1：REQ-AUTH-002 的验收场景尚未覆盖，属于漏实现。',
    '',
    '## 建议项',
    '',
    '无',
    '',
  ].join('\n');
}

function tasksText({ done = true } = {}) {
  return [
    '# 任务清单：add-login',
    '',
    `- [${done ? 'x' : ' '}] **T1** 实现登录入口`,
    '  - 对应需求：REQ-AUTH-001',
    '  - 依赖：无',
    '  - 验证：运行 npm test 并人工核对登录流程',
    '',
    `- [${done ? 'x' : ' '}] **T2** 实现登录失败提示`,
    '  - 对应需求：REQ-AUTH-002',
    '  - 依赖：T1',
    '  - 验证：运行 npm test 并人工核对错误密码提示',
    '',
    '## 验证项',
    '',
    '### V1 登录入口和失败提示的自动化回归',
    '',
    '- 证据方式：工具执行',
    '- 命令：node -e "process.exit(0)"',
    '- 通过标准：运行声明命令，退出码为 0。',
    '- 关联任务：T1、T2',
    '- 对应需求：REQ-AUTH-001、REQ-AUTH-002',
    '',
  ].join('\n');
}

const ORIGINAL_AUTH_001 = requirementBlock({
  id: 'REQ-AUTH-001',
  title: '登录入口',
  prose: '登录页必须接受邮箱与密码。',
  scenarios: ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
});
const ORIGINAL_AUTH_003 = requirementBlock({
  id: 'REQ-AUTH-003',
  title: '旧版验证码',
  prose: '登录必须使用旧版图形验证码。',
  scenarios: ['假如用户登录，那么必须输入图形验证码。'],
});
const MODIFIED_AUTH_001 = requirementBlock({
  id: 'REQ-AUTH-001',
  title: '登录入口',
  prose: '登录页必须接受邮箱与密码，并应该在输入为空时提示必填。',
  scenarios: [
    '假如邮箱或密码为空，当点击登录时，那么显示必填提示且不发送请求。',
    '假如用户输入正确的邮箱与密码，那么进入工作台。',
  ],
});
const ADDED_AUTH_002 = requirementBlock({
  id: 'REQ-AUTH-002',
  title: '登录失败提示',
  prose: '登录失败时系统必须显示明确的错误提示。',
  scenarios: ['假如用户输入错误的密码，当点击登录时，那么显示“邮箱或密码不正确”。'],
});

/**
 * 构造一个临时 Git 仓库：提交全部基线文件，再修改本次变更相关的源码，
 * 同时制造两个无关改动（已跟踪的 README.md 与未跟踪的 unrelated.txt）。
 */
function createCommittedProject({
  review = reviewText(),
  tasks = tasksText(),
  delta = deltaText({ added: [ADDED_AUTH_002], modified: [MODIFIED_AUTH_001], removed: ['### REQ-AUTH-003 旧版验证码\n'] }),
  main = mainSpec([ORIGINAL_AUTH_001, ORIGINAL_AUTH_003]),
} = {}) {
  const project = createTempProject('acu-git-e2e-');
  project.write('acu/config.yaml', configText());
  project.write('acu/changes/add-login/proposal.md', PROPOSAL);
  project.write('acu/changes/add-login/design.md', '# 设计：add-login\n\n本变更实现登录入口。\n');
  project.write('acu/changes/add-login/specs/auth/spec.md', delta);
  project.write('acu/changes/add-login/tasks.md', tasks);
  project.write('acu/changes/add-login/review.md', review);
  project.write('acu/changes/add-login/prototype/NOTES.md', '# 原型笔记\n\n登录交互原型已验证。\n');
  project.write('acu/specs/auth/spec.md', main);
  project.write('README.md', '# 示例项目\n\n这是用户的说明文档。\n');
  project.write('src/app.js', 'export function login() {\n  return false;\n}\n');

  git(project, ['init', '-q']);
  git(project, ['add', '-A']);
  git(project, ['commit', '-q', '-m', '初始提交：登录功能基线']);

  // 本次变更相关的实现改动。
  project.write(
    'src/app.js',
    'export function login(email, password) {\n  if (!email || !password) return { ok: false, error: "必填" };\n  return { ok: true };\n}\n',
  );
  // 用户与本次变更无关的未提交改动：一个已跟踪文件被修改，一个文件未跟踪。
  project.write('README.md', '# 示例项目\n\n这是用户的说明文档。\n\n用户尚未要求提交的无关改动。\n');
  project.write('unrelated.txt', '用户自己的草稿，不属于 add-login。\n');
  // 正常流程里成功生成 E1；个别故意破坏规范增量的用例会在校验处失败，
  // 随后由 archive 的更早专用校验证明拒绝原因，因此这里不把执行结果当作前置断言。
  project.run(['verify', '--change', 'add-login', '--item', 'V1', '--json']);
  return project;
}

function assertRejectedWithoutCommit(project, patterns) {
  const headBefore = git(project, ['rev-parse', 'HEAD']).stdout.trim();
  const statusBefore = git(project, ['status', '--porcelain']).stdout;
  const result = project.run(['archive', 'add-login']);
  assert.equal(result.status, 1, `应拒绝归档；stdout：${result.stdout}；stderr：${result.stderr}`);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /[\u4e00-\u9fff]/u);
  for (const pattern of patterns) {
    assert.match(result.stderr, pattern);
  }
  assert.equal(git(project, ['rev-parse', 'HEAD']).stdout.trim(), headBefore, '失败时不得创建 Git 提交');
  assert.equal(git(project, ['status', '--porcelain']).stdout, statusBefore, '失败时工作区与暂存区必须保持原样');
  assert.equal(git(project, ['diff', '--cached', '--name-only']).stdout.trim(), '', '失败时不得留下已暂存改动');
  assert.equal(existsSync(project.path('acu/changes/add-login')), true, '变更目录必须仍在活跃位置');
  assert.equal(existsSync(project.path('acu/archive/add-login')), false, '不得移动变更目录');
}

describe('临时 Git 仓库端到端：通过审核 → 归档合并 → 本地提交', { skip: !GIT_AVAILABLE }, () => {
  it('归档后只暂存本次变更相关文件并创建一个中文提交，无关改动保持未提交且不推送', () => {
    const project = createCommittedProject();
    try {
      const validated = project.run(['validate']);
      assert.equal(validated.status, 0, `归档前 validate 应通过；stderr：${validated.stderr}`);
      const baseCount = Number.parseInt(git(project, ['rev-list', '--count', 'HEAD']).stdout.trim(), 10);
      assert.equal(baseCount, 1);

      const originalDelta = project.read('acu/changes/add-login/specs/auth/spec.md');
      const archived = project.run(['archive', 'add-login']);
      assert.equal(archived.status, 0, `归档应成功；stderr：${archived.stderr}`);
      assert.equal(archived.stderr, '');
      assert.equal(project.exists('acu/changes/add-login'), false);
      assert.equal(project.exists('acu/archive/add-login'), true);

      const statusAfterArchive = git(project, ['status', '--porcelain']).stdout;
      assert.match(statusAfterArchive, /^\?\? acu\/archive\//m, '移动后的归档目录应显示为未跟踪的新路径');
      assert.match(statusAfterArchive, /^ M acu\/specs\/auth\/spec\.md$/m);
      assert.match(statusAfterArchive, /^ M README\.md$/m);
      assert.match(statusAfterArchive, /^\?\? unrelated\.txt$/m);
      assert.match(statusAfterArchive, /^ M src\/app\.js$/m);
      assert.match(statusAfterArchive, /^ D acu\/changes\/add-login\//m, '移动前的旧路径应根据 Git 状态显示为删除');

      // 技能契约中的提交步骤：展示清单与中文提交说明 → 用户确认 → 只暂存相关路径。
      const relatedPaths = [
        'acu/changes/add-login',
        'acu/archive/add-login',
        'acu/specs/auth/spec.md',
        'src/app.js',
      ];
      git(project, ['add', '-A', '--', ...relatedPaths]);
      const staged = git(project, ['diff', '--cached', '--name-only']).stdout
        .split(/\r?\n/u)
        .filter((line) => line.length > 0)
        .sort();
      assert.ok(staged.includes('acu/specs/auth/spec.md'));
      assert.ok(staged.includes('src/app.js'));
      assert.ok(staged.includes('acu/archive/add-login/specs/auth/spec.md'));
      assert.ok(staged.includes('acu/archive/add-login/review.md'));
      assert.ok(staged.includes('acu/archive/add-login/prototype/NOTES.md'));
      assert.ok(!staged.includes('README.md'), '无关的已跟踪改动不得暂存');
      assert.ok(!staged.includes('unrelated.txt'), '无关的未跟踪文件不得暂存');
      assert.ok(staged.every((path) => path !== 'acu/changes/add-login' && !path.startsWith('acu/changes/add-login/')), '旧路径的删除应与新归档路径一起暂存');

      const commitMessage = [
        'docs: 归档 add-login 并合并登录规范',
        '',
        '- 归档变更 add-login 到 acu/archive/add-login',
        '- 合并 auth 能力的规范增量到 acu/specs/auth/spec.md',
        '- 实现登录入口与登录失败提示',
      ].join('\n');
      git(project, ['commit', '-q', '-m', commitMessage]);

      assert.equal(Number.parseInt(git(project, ['rev-list', '--count', 'HEAD']).stdout.trim(), 10), baseCount + 1, '默认一次变更只创建一个提交');
      assert.equal(git(project, ['log', '-1', '--pretty=%s']).stdout.trim(), 'docs: 归档 add-login 并合并登录规范');
      assert.match(git(project, ['log', '-1', '--pretty=%B']).stdout, /[\u4e00-\u9fff]/u, '提交说明必须是中文');

      const remaining = git(project, ['status', '--porcelain']).stdout;
      assert.match(remaining, /^ M README\.md$/m, '无关的已跟踪改动应保持未提交');
      assert.match(remaining, /^\?\? unrelated\.txt$/m, '无关的未跟踪文件应保持原样');
      assert.doesNotMatch(remaining, /acu\//, '本次变更相关的工作流文件不得留下未提交改动');
      assert.doesNotMatch(remaining, /src\/app\.js/);

      const committedFiles = git(project, ['show', '--name-only', '--pretty=format:', 'HEAD']).stdout
        .split(/\r?\n/u)
        .filter((line) => line.length > 0);
      for (const expected of [
        'acu/specs/auth/spec.md',
        'acu/archive/add-login/specs/auth/spec.md',
        'acu/archive/add-login/review.md',
        'acu/archive/add-login/tasks.md',
        'acu/archive/add-login/proposal.md',
        'acu/archive/add-login/design.md',
        'src/app.js',
      ]) {
        assert.ok(committedFiles.includes(expected), `提交应包含 ${expected}；实际：${committedFiles.join('、')}`);
      }
      assert.ok(!committedFiles.includes('README.md'));
      assert.ok(!committedFiles.includes('unrelated.txt'));

      assert.equal(git(project, ['show', 'HEAD:acu/archive/add-login/specs/auth/spec.md']).stdout, originalDelta, '归档记录中的规范增量应在提交中原样保留');
      const committedMain = git(project, ['show', 'HEAD:acu/specs/auth/spec.md']).stdout;
      assert.ok(committedMain.includes(MODIFIED_AUTH_001));
      assert.ok(committedMain.includes(ADDED_AUTH_002));
      assert.equal(committedMain.includes('REQ-AUTH-003'), false);
      assert.equal(git(project, ['cat-file', '-e', 'HEAD:acu/changes/add-login'], { allowFailure: true }).status !== 0, true, '提交中活跃路径应已移走');

      assert.equal(git(project, ['remote']).stdout.trim(), '', '本测试没有配置远程，提交不应触发任何推送');
      assert.equal(project.read('README.md').includes('用户尚未要求提交的无关改动'), true);
      assert.equal(existsSync(project.path('unrelated.txt')), true);

      const validatedAfter = project.run(['validate']);
      assert.equal(validatedAfter.status, 0, `归档提交后 validate 应通过；stderr：${validatedAfter.stderr}`);
    } finally {
      project.cleanup();
    }
  });

  it('未通过审核（结论阻塞）时拒绝归档，不产生 Git 提交', () => {
    const project = createCommittedProject({ review: reviewText('阻塞') });
    try {
      assertRejectedWithoutCommit(project, [/审核/, /阻塞/]);
    } finally {
      project.cleanup();
    }
  });

  it('任务未完成时拒绝归档，不产生 Git 提交', () => {
    const project = createCommittedProject({ tasks: tasksText({ done: false }) });
    try {
      assertRejectedWithoutCommit(project, [/未完成/, /T1|T2/]);
    } finally {
      project.cleanup();
    }
  });

  it('合并失败（新增需求编号已存在）时拒绝归档，主规格、变更目录与 Git 历史都保持原样', () => {
    const project = createCommittedProject({
      delta: deltaText({ added: [ADDED_AUTH_002, ORIGINAL_AUTH_001] }),
    });
    try {
      assertRejectedWithoutCommit(project, [/spec\.added-already-exists/, /REQ-AUTH-001/]);
      assert.equal(project.read('acu/specs/auth/spec.md'), mainSpec([ORIGINAL_AUTH_001, ORIGINAL_AUTH_003]));
      assert.ok(project.read('acu/changes/add-login/specs/auth/spec.md').includes('REQ-AUTH-001'));
    } finally {
      project.cleanup();
    }
  });
});
