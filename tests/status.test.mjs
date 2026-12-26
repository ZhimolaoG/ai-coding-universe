import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证状态命令的示例项目。',
  '',
].join('\n');

const MEDIUM_FLOW = '需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交';
const SMALL_FLOW = '需求讨论 → 实现 → 审核 → 提交';

const DELTA = [
  '# 登录 规范增量',
  '',
  '## 新增需求',
  '',
  '### REQ-AUTH-001 登录入口',
  '',
  '登录页必须接受邮箱与密码。',
  '',
  '#### 验收场景',
  '',
  '- 假如输入正确的邮箱与密码，那么进入工作台。',
  '',
].join('\n');

const REVIEW_PASS = [
  '# 审核报告：<change-id>',
  '',
  '- 结论：通过',
  '- 轮次：1',
  '',
  '## 规范轴',
  '',
  '已逐条核对验收场景。',
  '',
  '## 质量轴',
  '',
  '未发现阻塞问题。',
  '',
  '## 已配置检查',
  '',
  '未配置任何检查。',
  '',
  '## 补充验证',
  '',
  '无。',
  '',
  '## 验证证据',
  '',
  '无。',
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

const REVIEW_BLOCKED = [
  '# 审核报告：<change-id>',
  '',
  '- 结论：阻塞',
  '- 轮次：1',
  '',
  '## 规范轴',
  '',
  '已逐条核对验收场景。',
  '',
  '## 质量轴',
  '',
  '发现一个阻塞问题。',
  '',
  '## 已配置检查',
  '',
  '未配置任何检查。',
  '',
  '## 补充验证',
  '',
  '无。',
  '',
  '## 验证证据',
  '',
  '无。',
  '',
  '## 旧阻塞关闭核对',
  '',
  '无（首轮审核，无上一轮阻塞项）。',
  '',
  '## 阻塞项',
  '',
  '- 登录失败时没有提示。',
  '',
  '## 建议项',
  '',
  '无',
  '',
].join('\n');

function proposalText({
  id,
  title = id,
  size = '中',
  flow = MEDIUM_FLOW,
} = {}) {
  return [
    `# 变更提案：${title}`,
    '',
    `- 变更 ID：${id}`,
    `- 规模：${size}`,
    `- 适用流程：${flow}`,
    '- 跳过阶段：无',
    '- 跳过原因：无',
    '- 基线提交：无',
    '',
    '## 背景与问题',
    '',
    '用户需要这个能力。',
    '',
    '## 目标',
    '',
    '交付这个能力。',
    '',
    '## 预期结果',
    '',
    '- 用户可以使用这个能力。',
    '',
    '## 范围',
    '',
    '- 只做这件事。',
    '',
    '## 约束',
    '',
    '- 不新增运行时依赖。',
    '',
  ].join('\n');
}

/** statuses 里 true 表示已完成；生成 N 个带完整字段的任务。 */
function tasksText(statuses) {
  const tasks = statuses
    .map((done, index) =>
      [
        `- [${done ? 'x' : ' '}] **T${index + 1}** 完成第 ${index + 1} 项工作`,
        '  - 对应需求：REQ-AUTH-001',
        '  - 依赖：无',
        '  - 验证：运行 npm test。',
        '',
      ].join('\n'),
    )
    .join('\n');
  return [
    tasks,
    '',
    '## 验证项',
    '',
    '### V1 登录表单校验通过',
    '',
    '- 证据方式：工具执行',
    '- 命令：node -e "process.exit(0)"',
    '- 通过标准：命令退出码为 0。',
    '- 关联任务：T1',
    '- 对应需求：REQ-AUTH-001',
    '',
  ].join('\n');
}

function reviewText(template, id) {
  return template.replaceAll('<change-id>', id);
}

/**
 * 摆放一个活跃变更：默认处于中等流程且已有规范增量。
 * tasks 传 null 表示不写 tasks.md；review 传 '通过' / '阻塞' 时写 review.md。
 */
function writeChange(
  project,
  {
    id,
    title = id,
    size = '中',
    flow = MEDIUM_FLOW,
    delta = true,
    tasks = null,
    review = null,
  } = {},
) {
  project.write(`acu/changes/${id}/proposal.md`, proposalText({ id, title, size, flow }));
  if (delta) {
    project.write(`acu/changes/${id}/specs/auth/spec.md`, DELTA);
  }
  if (tasks !== null) {
    project.write(`acu/changes/${id}/tasks.md`, tasksText(tasks));
  }
  if (review === '通过') {
    project.write(`acu/changes/${id}/review.md`, reviewText(REVIEW_PASS, id));
  } else if (review === '阻塞') {
    project.write(`acu/changes/${id}/review.md`, reviewText(REVIEW_BLOCKED, id));
  }
}

/** 以 --json 查看单个变更的状态，返回 changes[0]。 */
function statusOf(project, id) {
  const result = project.run(['status', '--json', '--change', id]);
  assert.equal(result.status, 0, `查看 ${id} 的状态应成功；stderr：${result.stderr}`);
  assert.equal(result.stderr, '');
  const data = JSON.parse(result.stdout);
  assert.equal(data.changes.length, 1);
  return data.changes[0];
}

describe('acu status', () => {
  it('同时列出多个活跃变更的 ID、标题、规模与任务进度，并建议继续实现', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, {
        id: 'add-login',
        title: '邮箱登录',
        size: '中',
        tasks: [true, true, false, false, false],
      });
      writeChange(project, {
        id: 'add-export',
        title: '导出报表',
        size: '大',
        tasks: [true, false],
      });
      const before = project.snapshot();

      const result = project.run(['status']);

      assert.equal(result.status, 0, `status 应成功；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      for (const expected of ['add-login', '邮箱登录', '中', '2/5', 'add-export', '导出报表', '大', '1/2']) {
        assert.ok(result.stdout.includes(expected), `status 输出应包含「${expected}」：\n${result.stdout}`);
      }
      assert.match(result.stdout, /\/acu-implement/, '有未完成任务时应建议继续实现');
      assert.deepEqual(project.snapshot(), before, 'status 不得修改任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('没有任务清单时也能正常显示，并明确说明尚无任务清单', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, { id: 'add-login', title: '邮箱登录' });
      const before = project.snapshot();

      const result = project.run(['status']);

      assert.equal(result.status, 0, `status 应成功；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.match(result.stdout, /add-login/);
      assert.match(result.stdout, /无任务清单/, '没有 tasks.md 时应显示无任务清单而不是 0/0 或报错');
      assert.match(result.stdout, /\/acu-tasks/);
      assert.deepEqual(project.snapshot(), before, 'status 不得创建 tasks.md 或修改任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('没有活跃变更时给出可读中文提示并以 0 退出，不创建任何文件', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      const before = project.snapshot();

      const result = project.run(['status']);

      assert.equal(result.status, 0, `没有活跃变更也应成功；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.match(result.stdout, /[\u4e00-\u9fff]/u);
      assert.match(result.stdout, /未发现活跃变更/);
      assert.deepEqual(project.snapshot(), before, 'status 不得创建 acu/changes 或修改任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('--change 只列出指定的那个活跃变更，--change=<id> 写法同样可用', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, { id: 'add-login', title: '邮箱登录' });
      writeChange(project, { id: 'add-export', title: '导出报表' });
      const before = project.snapshot();

      for (const args of [
        ['status', '--change', 'add-login'],
        ['status', '--change=add-login'],
      ]) {
        const result = project.run(args);
        assert.equal(result.status, 0, `status ${args.join(' ')} 应成功；stderr：${result.stderr}`);
        assert.equal(result.stderr, '');
        assert.match(result.stdout, /add-login/);
        assert.match(result.stdout, /邮箱登录/);
        assert.ok(!result.stdout.includes('add-export'), `--change 不应列出其它活跃变更：\n${result.stdout}`);
        assert.ok(!result.stdout.includes('导出报表'), '--change 不应输出其它变更的标题');
      }
      assert.deepEqual(project.snapshot(), before, '按变更查看状态不得修改文件');
    } finally {
      project.cleanup();
    }
  });

  it('--change 指向非法 ID 或不存在的活跃变更时以 1 退出并给出中文提示；已归档的变更也不算活跃', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, { id: 'add-login', title: '邮箱登录' });
      project.write('acu/archive/old-change/proposal.md', proposalText({ id: 'old-change' }));
      const before = project.snapshot();

      const invalid = project.run(['status', '--change', 'Bad_ID']);
      assert.equal(invalid.status, 1, '非法变更 ID 属于操作被拒绝，应以 1 退出');
      assert.equal(invalid.stdout, '', '文本模式错误只写标准错误');
      assert.match(invalid.stderr, /无效的变更 ID/);
      assert.match(invalid.stderr, /Bad_ID/);

      const missing = project.run(['status', '--change', 'no-such-change']);
      assert.equal(missing.status, 1);
      assert.equal(missing.stdout, '');
      assert.match(missing.stderr, /未找到活跃变更/);
      assert.match(missing.stderr, /no-such-change/);

      const archived = project.run(['status', '--change', 'old-change']);
      assert.equal(archived.status, 1, '已归档的变更不属于活跃变更');
      assert.match(archived.stderr, /未找到活跃变更/);
      assert.match(archived.stderr, /old-change/);

      assert.deepEqual(project.snapshot(), before, '失败的 status 不得修改任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('未知选项、位置参数、缺少 --change 的值或重复 --change 都是用法错误：退出 2 且不写文件', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, { id: 'add-login' });
      const before = project.snapshot();

      for (const args of [
        ['status', '--frobnicate'],
        ['status', 'extra'],
        ['status', '--change'],
        ['status', '--change', 'add-login', '--change', 'add-login'],
      ]) {
        const result = project.run(args);
        assert.equal(result.status, 2, `${args.join(' ')} 应为用法错误；stderr：${result.stderr}`);
        assert.equal(result.stdout, '', `${args.join(' ')} 的用法错误不应写标准输出`);
        assert.match(result.stderr, /[\u4e00-\u9fff]/u, '用法错误提示必须是中文');
        assert.match(result.stderr, /acu --help/, '用法错误应提示如何查看帮助');
      }
      assert.deepEqual(project.snapshot(), before, '用法错误不得修改任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('--json 只输出一个合法 JSON 文档，字段稳定：id、title、size、stage、tasks、next、reason', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, {
        id: 'add-login',
        title: '邮箱登录',
        size: '中',
        tasks: [true, true, false, false, false],
      });
      writeChange(project, {
        id: 'add-export',
        title: '导出报表',
        size: '大',
        tasks: null,
      });
      const before = project.snapshot();

      const result = project.run(['status', '--json']);
      assert.equal(result.status, 0, `status --json 应成功；stderr：${result.stderr}`);
      assert.equal(result.stderr, '', '--json 时标准错误不应混入输出');
      const data = JSON.parse(result.stdout);

      assert.equal(data.version, 1);
      assert.equal(data.ok, true);
      assert.equal(data.configured, true);
      assert.ok(Array.isArray(data.changes));
      assert.equal(data.changes.length, 2);

      const login = data.changes.find((change) => change.id === 'add-login');
      assert.ok(login, 'JSON 应包含 add-login');
      assert.equal(login.title, '邮箱登录');
      assert.equal(login.size, '中');
      assert.equal(login.stage, '实现');
      assert.deepEqual(login.tasks, { done: 2, total: 5 });
      assert.equal(login.next, '/acu-implement');
      assert.equal(typeof login.reason, 'string');
      assert.ok(login.reason.length > 0);

      const exportChange = data.changes.find((change) => change.id === 'add-export');
      assert.ok(exportChange, 'JSON 应包含 add-export');
      assert.equal(exportChange.title, '导出报表');
      assert.equal(exportChange.size, '大');
      assert.equal(exportChange.stage, '任务清单');
      assert.equal(exportChange.tasks, null, '没有 tasks.md 时 tasks 必须是 null');
      assert.equal(exportChange.next, '/acu-tasks');

      assert.deepEqual(project.snapshot(), before, 'status --json 不得修改任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('--json 与 --change 同用时仍保持 version 与 changes 结构，且只含指定的变更', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, { id: 'add-login', title: '邮箱登录' });
      writeChange(project, { id: 'add-export', title: '导出报表' });

      const result = project.run(['status', '--json', '--change', 'add-login']);
      assert.equal(result.status, 0, `status --json --change 应成功；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      const data = JSON.parse(result.stdout);
      assert.equal(data.version, 1);
      assert.equal(data.ok, true);
      assert.equal(Array.isArray(data.changes), true);
      assert.equal(data.changes.length, 1);
      assert.equal(data.changes[0].id, 'add-login');
      assert.equal(data.changes[0].title, '邮箱登录');
    } finally {
      project.cleanup();
    }
  });

  it('没有活跃变更时 --json 也输出合法 JSON，changes 为空数组', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);

      const result = project.run(['status', '--json']);
      assert.equal(result.status, 0);
      assert.equal(result.stderr, '');
      const data = JSON.parse(result.stdout);
      assert.equal(data.version, 1);
      assert.equal(data.ok, true);
      assert.deepEqual(data.changes, []);
    } finally {
      project.cleanup();
    }
  });

  it('--json 下无效或不存在的变更给出 JSON 错误并以 1 退出，stdout 仍是唯一合法 JSON', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, { id: 'add-login' });

      const invalid = project.run(['status', '--json', '--change', 'Bad_ID']);
      assert.equal(invalid.status, 1);
      assert.equal(invalid.stderr, '');
      const invalidData = JSON.parse(invalid.stdout);
      assert.equal(invalidData.version, 1);
      assert.equal(invalidData.ok, false);
      assert.equal(invalidData.code, 'change.invalid-id');
      assert.match(invalidData.message, /无效的变更 ID/);

      const missing = project.run(['status', '--json', '--change', 'no-such-change']);
      assert.equal(missing.status, 1);
      assert.equal(missing.stderr, '');
      const missingData = JSON.parse(missing.stdout);
      assert.equal(missingData.ok, false);
      assert.equal(missingData.code, 'change.not-found');
      assert.match(missingData.message, /未找到活跃变更/);
    } finally {
      project.cleanup();
    }
  });

  it('--json 与用法错误同用时不向 stdout 写入半截 JSON，错误只写标准错误', () => {
    const project = createTempProject();
    try {
      const result = project.run(['status', '--json', '--frobnicate']);
      assert.equal(result.status, 2);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /未知选项/);
    } finally {
      project.cleanup();
    }
  });

  it('无配置时优先建议 /acu-init，即使已有活跃变更也照常列出', () => {
    const project = createTempProject();
    try {
      writeChange(project, { id: 'add-login', title: '邮箱登录' });

      const change = statusOf(project, 'add-login');
      assert.equal(change.stage, '初始化');
      assert.equal(change.next, '/acu-init');
      assert.match(change.reason, /acu\/config\.yaml/);
      assert.equal(change.title, '邮箱登录');

      const text = project.run(['status']);
      assert.equal(text.status, 0);
      assert.match(text.stdout, /\/acu-init/);
      assert.match(text.stdout, /add-login/);
    } finally {
      project.cleanup();
    }
  });

  it('完全未初始化且没有活跃变更时：文本提示安装与 /acu-init，JSON 仍合法且 configured 为 false', () => {
    const project = createTempProject();
    try {
      const before = project.snapshot();
      const text = project.run(['status']);
      assert.equal(text.status, 0, `未初始化时 status 仍应以 0 退出；stderr：${text.stderr}`);
      assert.equal(text.stderr, '');
      assert.match(text.stdout, /[\u4e00-\u9fff]/u);
      assert.match(text.stdout, /\/acu-init/);
      assert.match(text.stdout, /npx ai-coding-universe init/);
      assert.deepEqual(project.snapshot(), before, '未初始化时 status 不得创建 acu/ 或任何文件');

      const json = project.run(['status', '--json']);
      assert.equal(json.status, 0);
      const data = JSON.parse(json.stdout);
      assert.equal(data.version, 1);
      assert.equal(data.ok, true);
      assert.equal(data.configured, false);
      assert.deepEqual(data.changes, []);
    } finally {
      project.cleanup();
    }
  });

  it('流程含规范设计但还没有规范增量时建议 /acu-spec', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, { id: 'add-login', delta: false, tasks: null });

      const change = statusOf(project, 'add-login');
      assert.equal(change.stage, '规范设计');
      assert.equal(change.next, '/acu-spec');
      assert.match(change.reason, /规范增量/);

      const text = project.run(['status']);
      assert.match(text.stdout, /\/acu-spec/);
    } finally {
      project.cleanup();
    }
  });

  it('流程含任务清单但还没有 tasks.md 时建议 /acu-tasks', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, { id: 'add-login', delta: true, tasks: null });

      const change = statusOf(project, 'add-login');
      assert.equal(change.stage, '任务清单');
      assert.equal(change.next, '/acu-tasks');
      assert.equal(change.tasks, null);
      assert.match(change.reason, /tasks\.md/);
    } finally {
      project.cleanup();
    }
  });

  it('任务未完成时建议 /acu-implement，并给出完成数与总数', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, {
        id: 'add-login',
        delta: true,
        tasks: [true, true, false, false, false],
      });

      const change = statusOf(project, 'add-login');
      assert.equal(change.stage, '实现');
      assert.equal(change.next, '/acu-implement');
      assert.deepEqual(change.tasks, { done: 2, total: 5 });
      assert.match(change.reason, /2\/5/);
      assert.match(change.reason, /\/acu-review/);

      const text = project.run(['status']);
      assert.match(text.stdout, /2\/5/);
      assert.match(text.stdout, /\/acu-implement/);
    } finally {
      project.cleanup();
    }
  });

  it('任务全部完成但没有 review.md 时建议 /acu-review', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, {
        id: 'add-login',
        delta: true,
        tasks: [true, true, true],
        review: null,
      });

      const change = statusOf(project, 'add-login');
      assert.equal(change.stage, '审核');
      assert.equal(change.next, '/acu-review');
      assert.deepEqual(change.tasks, { done: 3, total: 3 });

      const text = project.run(['status']);
      assert.match(text.stdout, /\/acu-review/);
      assert.match(text.stdout, /3\/3/);
    } finally {
      project.cleanup();
    }
  });

  it('审核结论为阻塞时仍建议 /acu-review，并提示先修复阻塞项后再复审', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, {
        id: 'add-login',
        delta: true,
        tasks: [true, true, true],
        review: '阻塞',
      });

      const change = statusOf(project, 'add-login');
      assert.equal(change.stage, '审核');
      assert.equal(change.next, '/acu-review');
      assert.match(change.reason, /阻塞/);
      assert.match(change.reason, /复审/);
    } finally {
      project.cleanup();
    }
  });

  it('审核结论为通过时建议 /acu-commit', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, {
        id: 'add-login',
        delta: true,
        tasks: [true, true, true],
        review: '通过',
      });
      const verified = project.run([
        'verify',
        '--change',
        'add-login',
        '--item',
        'V1',
        '--json',
      ]);
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      project.write(
        'acu/changes/add-login/review.md',
        reviewText(REVIEW_PASS, 'add-login').replace(
          '## 验证证据\n\n无。',
          '## 验证证据\n\n- V1：当前通过；证据：E1（执行记录，退出码 0）。',
        ),
      );

      const change = statusOf(project, 'add-login');
      assert.equal(change.stage, '提交');
      assert.equal(change.next, '/acu-commit');

      const text = project.run(['status']);
      assert.match(text.stdout, /\/acu-commit/);
      assert.ok(!/下一步：\/acu-implement/.test(text.stdout), '审核通过后不应再建议实现');
    } finally {
      project.cleanup();
    }
  });

  it('审核报告写了“通过”但结构或语义无效时仍建议 /acu-review，而不是 /acu-commit', () => {
    const cases = [
      ['缺少必需章节', REVIEW_PASS.replace('## 质量轴', '## 质量')],
      [
        '通过但列有阻塞项',
        REVIEW_PASS.replace('## 阻塞项\n\n无', '## 阻塞项\n\n- 登录失败时没有提示。'),
      ],
      ['缺少验收依据', REVIEW_PASS.replace('已逐条核对验收场景。', '整体看起来没有问题。')],
      ['结论没有问题但缺少结论行', REVIEW_PASS.replace('- 结论：通过\n', '')],
    ];
    for (const [label, content] of cases) {
      const project = createTempProject();
      try {
        project.write('acu/config.yaml', CONFIG);
        writeChange(project, {
          id: 'add-login',
          delta: true,
          tasks: [true, true, true],
        });
        project.write('acu/changes/add-login/review.md', reviewText(content, 'add-login'));

        const change = statusOf(project, 'add-login');
        assert.equal(change.stage, '审核', `${label}：stage 应为审核`);
        assert.equal(change.next, '/acu-review', `${label}：应建议重新审核`);
        assert.match(change.reason, /审核/);

        const text = project.run(['status']);
        assert.equal(text.status, 0);
        assert.match(text.stdout, /下一步：\/acu-review/);
        assert.ok(!/下一步：\/acu-commit/.test(text.stdout), `${label}：不得建议提交`);
      } finally {
        project.cleanup();
      }
    }
  });

  it('配置了已配置检查但审核报告缺少已配置命令的证据时，status 同样不给 /acu-commit', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', `${CONFIG}checks:\n  test: npm test\n`);
      writeChange(project, {
        id: 'add-login',
        delta: true,
        tasks: [true, true, true],
      });
      project.write(
        'acu/changes/add-login/review.md',
        reviewText(
          REVIEW_PASS.replace('未配置任何检查。', '已运行相关检查，全部通过。'),
          'add-login',
        ),
      );
      assert.equal(project.run(['validate']).status, 1, 'validate 应拒绝缺少已配置检查证据的报告');

      const change = statusOf(project, 'add-login');
      assert.equal(change.stage, '审核');
      assert.equal(change.next, '/acu-review');
      const text = project.run(['status']);
      assert.equal(text.status, 0);
      assert.ok(!/下一步：\/acu-commit/.test(text.stdout), '缺证据的报告不得被导向提交');
    } finally {
      project.cleanup();
    }
  });

  it('小改动流程：提案后建议 /acu-implement，并在理由中提示实现完成后由用户运行 /acu-review', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, {
        id: 'fix-typo',
        title: '修正文案错别字',
        size: '小',
        flow: SMALL_FLOW,
        delta: false,
        tasks: null,
      });

      const change = statusOf(project, 'fix-typo');
      assert.equal(change.stage, '实现');
      assert.equal(change.next, '/acu-implement');
      assert.equal(change.tasks, null);
      assert.match(change.reason, /小改动/);
      assert.match(change.reason, /\/acu-review/, '理由应提示实现完成后运行 /acu-review');

      const text = project.run(['status']);
      assert.match(text.stdout, /\/acu-implement/);
      assert.match(text.stdout, /\/acu-review/);
    } finally {
      project.cleanup();
    }
  });

  it('小改动流程：审核阻塞时建议 /acu-review，审核通过后建议 /acu-commit', () => {
    const blocked = createTempProject();
    try {
      blocked.write('acu/config.yaml', CONFIG);
      writeChange(blocked, {
        id: 'fix-typo',
        size: '小',
        flow: SMALL_FLOW,
        delta: false,
        tasks: null,
        review: '阻塞',
      });
      const blockedChange = statusOf(blocked, 'fix-typo');
      assert.equal(blockedChange.stage, '审核');
      assert.equal(blockedChange.next, '/acu-review');
    } finally {
      blocked.cleanup();
    }

    const passed = createTempProject();
    try {
      passed.write('acu/config.yaml', CONFIG);
      writeChange(passed, {
        id: 'fix-typo',
        size: '小',
        flow: SMALL_FLOW,
        delta: false,
        tasks: null,
        review: '通过',
      });
      passed.write(
        'acu/changes/fix-typo/verification.md',
        [
          '# 变更验证项：fix-typo',
          '',
          '## 验证项',
          '',
          '### V1 文案行为回归',
          '',
          '- 证据方式：工具执行',
          '- 命令：node -e "process.exit(0)"',
          '- 通过标准：运行声明命令，退出码为 0。',
          '- 关联任务：无',
          '- 对应需求：无',
          '- 验收依据：提案预期结果：用户可以使用这个能力。',
          '',
        ].join('\n'),
      );
      const verified = passed.run([
        'verify',
        '--change',
        'fix-typo',
        '--item',
        'V1',
        '--json',
      ]);
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      passed.write(
        'acu/changes/fix-typo/review.md',
        reviewText(REVIEW_PASS, 'fix-typo').replace(
          '## 验证证据\n\n无。',
          '## 验证证据\n\n- V1：当前通过；证据：E1（执行记录，退出码 0）。',
        ),
      );
      const passedChange = statusOf(passed, 'fix-typo');
      assert.equal(passedChange.stage, '提交');
      assert.equal(passedChange.next, '/acu-commit');
    } finally {
      passed.cleanup();
    }
  });

  it('小改动流程中也存在 tasks.md 且全部任务已完成时，建议 /acu-review', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeChange(project, {
        id: 'fix-typo',
        size: '小',
        flow: SMALL_FLOW,
        delta: false,
        tasks: [true, true],
        review: null,
      });

      const change = statusOf(project, 'fix-typo');
      assert.equal(change.stage, '审核');
      assert.equal(change.next, '/acu-review');
      assert.deepEqual(change.tasks, { done: 2, total: 2 });
    } finally {
      project.cleanup();
    }
  });
});
