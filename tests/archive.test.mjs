import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const DEFAULT_CHECKS = {
  test: 'npm test',
  typecheck: 'npm run typecheck',
  lint: 'npm run lint',
  build: 'npm run build',
};

function configText(checks = DEFAULT_CHECKS) {
  const lines = [
    'version: 1',
    'language: zh-CN',
    'project:',
    '  name: demo-project',
    '  summary: 用于验证独立变更归档的示例项目。',
    'checks:',
  ];
  for (const [key, command] of Object.entries(checks)) {
    lines.push(`  ${key}: ${command}`);
  }
  lines.push('');
  return lines.join('\n');
}

const VALID_PROPOSAL = [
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

function proposalFor(changeId) {
  return VALID_PROPOSAL.replaceAll('add-login', changeId);
}

function requirementBlock(patch = {}) {
  const {
    id = 'REQ-AUTH-001',
    title = '登录入口',
    prose = '登录页必须接受邮箱与密码。',
    scenarios = ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
  } = patch;
  const lines = [`### ${id} ${title}`, '', prose, '', '#### 验收场景', ''];
  for (const scenario of scenarios) {
    lines.push(`- ${scenario}`);
  }
  lines.push('');
  return lines.join('\n');
}

function specText(blocks, heading = '# 登录 行为契约') {
  return [heading, '', ...blocks.flatMap((block) => [block, ''])].join('\n');
}

function reviewText({ verdict = '通过', blockers = '无', requirementId = 'REQ-AUTH-001' } = {}) {
  const numberedBlockers =
    blockers.trim() === '无'
      ? blockers
      : blockers
          .split('\n')
          .map((line, index) => line.replace(/^\s*(?:\d+[.)]|[-*+])\s+/u, `- B${index + 1}：`))
          .join('\n');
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
    `逐条核对 ${requirementId} 与验收场景：登录页接受邮箱与密码，输入正确时进入工作台；无漏实现、无偏离、无未要求行为。`,
    '',
    '## 质量轴',
    '',
    '检查项目原则、可读性、复杂度、边界条件、错误处理、安全与测试质量，未发现阻塞项。',
    '',
    '## 已配置检查',
    '',
    '- `npm test`：通过（退出码 0）。',
    '- `npm run typecheck`：通过（退出码 0）。',
    '- `npm run lint`：通过（退出码 0）。',
    '- `npm run build`：通过（退出码 0）。',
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
    numberedBlockers,
    '',
    '## 建议项',
    '',
    '无',
    '',
  ].join('\n');
}

function taskText({ id = 'T1', status = 'x', requirements = 'REQ-AUTH-001', dependencies = '无' } = {}) {
  return [
    `- [${status}] **${id}** 实现登录入口`,
    `  - 对应需求：${requirements}`,
    `  - 依赖：${dependencies}`,
    '  - 验证：运行 npm test',
    '',
  ].join('\n');
}

function verificationSection(requirementId = 'REQ-AUTH-001', taskId = 'T1') {
  return [
    '## 验证项',
    '',
    '### V1 登录入口的真实执行验证',
    '',
    '- 证据方式：工具执行',
    '- 命令：node -e "process.exit(0)"',
    '- 通过标准：运行声明命令，退出码为 0。',
    `- 关联任务：${taskId}`,
    `- 对应需求：${requirementId}`,
    '',
  ].join('\n');
}

function tasksDocument(requirements) {
  const tasks = requirements.map((requirement, index) =>
    taskText({
      id: `T${index + 1}`,
      requirements: requirement,
      dependencies: index === 0 ? '无' : `T${index}`,
    }),
  );
  return [
    '# 任务清单：add-login',
    '',
    ...tasks.flatMap((task) => [task, '']),
    verificationSection(requirements[0], 'T1'),
  ].join('\n');
}

function requirementsOf(spec) {
  if (typeof spec !== 'string') return ['REQ-AUTH-001'];
  const ids = [...spec.matchAll(/^###\s+(REQ-[A-Z][A-Z0-9]*-\d{3})\b/gmu)].map((match) => match[1]);
  return ids.length === 0 ? ['REQ-AUTH-001'] : [...new Set(ids)];
}

function createArchiveProject({
  changeId = 'add-login',
  spec,
  main = {},
  tasks = undefined,
  review = undefined,
  includeSpec = true,
  includeTasks = true,
  includeReview = true,
} = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', configText());
  project.write(`acu/changes/${changeId}/proposal.md`, proposalFor(changeId));
  if (includeSpec && spec !== undefined) {
    project.write(`acu/changes/${changeId}/spec.md`, spec);
  }
  for (const [name, text] of Object.entries(main)) {
    project.write(`acu/specs/${name}/spec.md`, text);
  }
  const requirements = requirementsOf(spec);
  const tasksText = tasks === undefined ? tasksDocument(requirements) : tasks;
  if (includeTasks) {
    project.write(`acu/changes/${changeId}/tasks.md`, tasksText);
  }
  const reviewTextValue =
    review === undefined ? reviewText({ requirementId: requirements[0] }) : review;
  if (includeReview) {
    project.write(`acu/changes/${changeId}/review.md`, reviewTextValue);
    if (includeTasks && tasksText.includes('### V1 ')) {
      project.run(['verify', '--change', changeId, '--item', 'V1', '--json']);
    }
  }
  return project;
}

function expectArchiveRejected(project, changeId = 'add-login', patterns = []) {
  const before = project.snapshot();
  const result = project.run(['archive', changeId]);
  assert.equal(result.status, 1, `应拒绝归档；stdout：${result.stdout}；stderr：${result.stderr}`);
  assert.equal(result.stdout, '', '被拒绝时不应向 stdout 打印成功摘要');
  assert.match(result.stderr, /[\u4e00-\u9fff]/u, '错误必须是中文');
  for (const pattern of patterns) {
    assert.match(result.stderr, pattern);
  }
  assert.deepEqual(project.snapshot(), before, '拒绝归档时不得修改任何文件');
  return result;
}

describe('acu archive：原样归档独立变更', () => {
  it('只移动整个变更目录并逐字节保留 Spec、提案、任务与审核；不创建、不读取、不改写主规格', () => {
    const spec = specText([
      requirementBlock({ id: 'REQ-AUTH-001' }),
      requirementBlock({ id: 'REQ-AUTH-002', title: '记住登录', prose: '用户应该可以记住登录状态。' }),
    ]);
    const legacyMain = '# 历史遗留主规格\n\n只读哨兵，不得被归档改写。\n';
    const project = createArchiveProject({ spec, main: { auth: legacyMain } });
    try {
      const files = [
        'spec.md',
        'proposal.md',
        'tasks.md',
        'review.md',
      ].map((name) => [name, project.read(`acu/changes/add-login/${name}`)]);
      const snapshot = project.snapshot();
      const result = project.run(['archive', 'add-login']);
      assert.equal(result.status, 0, `归档应成功；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.match(result.stdout, /归档成功：add-login/);
      assert.match(result.stdout, /未合并、未改写/);
      assert.ok(result.stdout.includes('acu/archive/add-login'));
      assert.ok(!result.stdout.includes('已合并'));

      assert.equal(project.exists('acu/changes/add-login'), false);
      for (const [name, text] of files) {
        assert.equal(project.read(`acu/archive/add-login/${name}`), text, `${name} 必须原样保留`);
      }
      assert.equal(project.read('acu/specs/auth/spec.md'), legacyMain, '遗留主规格不是归档目标');

      const after = project.snapshot();
      const moved = Object.keys(snapshot).filter((path) => path.startsWith('acu/changes/add-login/'));
      assert.ok(moved.length > 0);
      assert.equal(after['acu/changes/add-login/spec.md'], undefined);
      assert.deepEqual(
        Object.keys(after).filter((path) => path.startsWith('acu/archive/add-login/')).sort(),
        moved.map((path) => path.replace('acu/changes/add-login/', 'acu/archive/add-login/')).sort(),
      );
      const validated = project.run(['validate']);
      assert.equal(validated.status, 0, `归档后 validate 应通过；stderr：${validated.stderr}`);
      assert.deepEqual(project.snapshot(), after, 'validate 不得改写归档内容');
    } finally {
      project.cleanup();
    }
  });

  it('没有任何主规格时不凭空创建 acu/specs；归档后的唯一产物是移动到 archive 的变更目录', () => {
    const project = createArchiveProject({ spec: specText([requirementBlock()]) });
    try {
      const before = project.snapshot();
      const result = project.run(['archive', 'add-login']);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(project.exists('acu/specs'), false, '不得创建 acu/specs');
      const after = project.snapshot();
      const changedKeys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
        (key) => before[key] !== after[key],
      );
      assert.ok(
        changedKeys.every(
          (key) =>
            key.startsWith('acu/changes/add-login') ||
            key.startsWith('acu/archive/add-login') ||
            key === 'acu/archive/',
        ),
      );
    } finally {
      project.cleanup();
    }
  });

  it('需求编号只属于本次独立 Spec：与已归档 Spec 使用相同编号也能正常归档', () => {
    const project = createArchiveProject({ spec: specText([requirementBlock()]) });
    try {
      project.write('acu/archive/old-change/spec.md', specText([requirementBlock()], '# 旧登录 行为契约'));
      const archivedSpec = project.read('acu/archive/old-change/spec.md');
      const result = project.run(['archive', 'add-login']);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(project.read('acu/archive/add-login/spec.md').includes('REQ-AUTH-001'), true);
      assert.equal(project.read('acu/archive/old-change/spec.md'), archivedSpec);
    } finally {
      project.cleanup();
    }
  });

  it('缺少 spec.md 时拒绝且零修改；旧 specs/<capability>/spec.md 布局给出迁移错误，不自动合并', () => {
    const missingProject = createArchiveProject({ spec: specText([requirementBlock()]) });
    try {
      missingProject.write('src/keep.txt', 'keep\n');
      rmSync(missingProject.path('acu/changes/add-login/spec.md'));
      expectArchiveRejected(missingProject, 'add-login', [/缺少行为契约/]);
    } finally {
      missingProject.cleanup();
    }
    const legacyProject = createArchiveProject({ spec: specText([requirementBlock()]) });
    try {
      legacyProject.write('acu/changes/add-login/specs/auth/spec.md', '# 登录 规范增量\n\n## 新增需求\n');
      rmSync(legacyProject.path('acu/changes/add-login/spec.md'));
      expectArchiveRejected(legacyProject, 'add-login', [/旧规范增量布局/]);
    } finally {
      legacyProject.cleanup();
    }
  });

  it('Spec 结构不合法或仍是旧操作小节时拒绝归档，变更目录与任何遗留主规格都零修改', () => {
    const cases = [
      specText([requirementBlock()], '# 登录 规范增量'),
      [
        '# 登录 行为契约',
        '',
        '## 新增需求',
        '',
        requirementBlock(),
      ].join('\n'),
      specText([requirementBlock()], '# 登录 行为契约').replace('登录页必须接受邮箱与密码。', '登录页接受邮箱与密码。'),
      specText([]),
    ];
    for (const spec of cases) {
      const project = createArchiveProject({ spec });
      try {
        expectArchiveRejected(project, 'add-login', [/行为契约|规范增量|需求/]);
      } finally {
        project.cleanup();
      }
    }
  });

  it('每次变更都必须有任务清单；缺失、为空或存在未勾选项时拒绝归档且零修改', () => {
    const spec = specText([requirementBlock()]);
    for (const tasks of [undefined, '# 任务清单：add-login\n', tasksDocument(['REQ-AUTH-001']).replace('- [x] **T1**', '- [ ] **T1**')]) {
      const project = createArchiveProject({ spec, includeTasks: false });
      try {
        if (tasks !== undefined) project.write('acu/changes/add-login/tasks.md', tasks);
        expectArchiveRejected(project, 'add-login', [/任务/]);
      } finally {
        project.cleanup();
      }
    }
  });

  it('活跃变更不存在、归档目标已存在或重复归档时拒绝并保持零修改', () => {
    const project = createArchiveProject({ spec: specText([requirementBlock()]) });
    try {
      project.write('acu/archive/add-login/old.txt', 'old\n');
      expectArchiveRejected(project, 'add-login', [/归档目标已存在/]);
      expectArchiveRejected(project, 'missing-change', [/未找到活跃变更/]);
    } finally {
      project.cleanup();
    }
  });

  it('用法错误退出 2 且零修改', () => {
    const project = createArchiveProject({ spec: specText([requirementBlock()]) });
    try {
      for (const args of [['archive'], ['archive', 'add-login', 'extra'], ['archive', 'add-login', '--unknown'], ['archive', 'Bad_ID']]) {
        const result = project.run(args);
        assert.equal(result.status, 2, result.stderr);
        assert.match(result.stderr, /[\u4e00-\u9fff]/u);
      }
    } finally {
      project.cleanup();
    }
  });

  it('缺少 review、结论阻塞或仍有阻塞项时拒绝归档且零修改', () => {
    for (const review of [
      null,
      reviewText({ verdict: '阻塞', blockers: '仍缺少证据。' }),
      reviewText({ verdict: '通过', blockers: '- 仍有一条阻塞项。' }),
    ]) {
      const project = createArchiveProject({ spec: specText([requirementBlock()]), includeReview: false });
      try {
        if (review !== null) {
          project.write('acu/changes/add-login/review.md', review);
        }
        expectArchiveRejected(project, 'add-login', [/审核|review/]);
      } finally {
        project.cleanup();
      }
    }
  });

  it('--json 成功只包含版本、成功标记、变更 ID 与归档位置，不再声明能力或主规格', () => {
    const project = createArchiveProject({ spec: specText([requirementBlock()]) });
    try {
      const result = project.run(['archive', 'add-login', '--json']);
      assert.equal(result.status, 0, result.stderr);
      const payload = JSON.parse(result.stdout);
      assert.deepEqual(payload, {
        version: 1,
        ok: true,
        changeId: 'add-login',
        archivedTo: 'acu/archive/add-login',
      });
    } finally {
      project.cleanup();
    }
  });
});
