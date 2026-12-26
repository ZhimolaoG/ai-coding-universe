import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const DEFAULT_CHECKS = {
  test: 'npm test',
  typecheck: 'npm run typecheck',
  lint: 'npm run lint',
  build: 'npm run build',
};

/** 生成 acu/config.yaml；checks 为要写入的检查命令。 */
function configText(checks = DEFAULT_CHECKS) {
  const lines = [
    'version: 1',
    'language: zh-CN',
    'project:',
    '  name: demo-project',
    '  summary: 用于验证归档合并的示例项目。',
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

function proposalFor(
  changeId,
  {
    size = '中',
    flow = '需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交',
    skip = '无',
    skipReason = '无',
  } = {},
) {
  return VALID_PROPOSAL.replaceAll('add-login', changeId)
    .replace('- 规模：中', `- 规模：${size}`)
    .replace('需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交', flow)
    .replace('- 跳过阶段：无', `- 跳过阶段：${skip}`)
    .replace('- 跳过原因：无', `- 跳过原因：${skipReason}`);
}

/** 生成一段合法的需求块。 */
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

function mainSpec(blocks, heading = '# 登录') {
  return [heading, '', ...blocks.flatMap((block) => [block, ''])].join('\n');
}

function deltaText({ heading = '# 登录 规范增量', added = [], modified = [], removed = [] } = {}) {
  const lines = [heading, ''];
  for (const [name, blocks] of [
    ['新增需求', added],
    ['修改需求', modified],
    ['删除需求', removed],
  ]) {
    if (blocks.length === 0) {
      continue;
    }
    lines.push(`## ${name}`, '');
    for (const block of blocks) {
      lines.push(block, '');
    }
  }
  return lines.join('\n');
}

function reviewText({ verdict = '通过', blockers = '无' } = {}) {
  const numberedBlockers =
    blockers.trim() === '无'
      ? blockers
      : blockers
          .split('\n')
          .map((line, index) =>
            line.replace(/^\s*(?:\d+[.)]|[-*+])\s+/u, `- B${index + 1}：`),
          )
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
    '逐条核对 REQ-AUTH-001 与验收场景：登录页接受邮箱与密码，输入正确时进入工作台；无漏实现、无偏离、无未要求行为。',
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

function tasksDocument(tasks, requirementId = 'REQ-AUTH-001') {
  const taskIds = [...tasks.join('\n').matchAll(/\*\*(T[1-9]\d*)\*\*/gu)].map((match) => match[1]);
  const firstTask = taskIds[0];
  return [
    '# 任务清单：add-login',
    '',
    ...tasks.flatMap((task) => [task, '']),
    ...(firstTask === undefined ? [] : [verificationSection(requirementId, firstTask)]),
  ].join('\n');
}

/** 从规范增量的新增/修改小节里取出任务与验证项必须覆盖的需求编号。 */
function activeRequirements(delta) {
  if (typeof delta !== 'string') {
    return [];
  }
  let active = false;
  const requirements = [];
  for (const line of delta.split(/\r?\n/u)) {
    if (/^##\s+/u.test(line)) {
      active = /新增需求|修改需求/u.test(line);
      continue;
    }
    if (!active) {
      continue;
    }
    const match = /^###\s+(REQ-[A-Z][A-Z0-9]*-\d{3})\b/u.exec(line);
    if (match?.[1] !== undefined) {
      requirements.push(match[1]);
    }
  }
  return [...new Set(requirements)];
}

/**
 * 写一个几乎完整的归档夹具：
 * config、proposal、规范增量（capability 默认 auth）、审核报告、已完成任务与可选主规格。
 */
function createArchiveProject({
  changeId = 'add-login',
  capability = 'auth',
  delta,
  extraDeltas = {},
  main = {},
  tasks = undefined,
  review = reviewText(),
  proposal,
  includeReview = true,
  includeTasks = true,
  includeProposal = true,
} = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', configText());
  if (includeProposal) {
    project.write(`acu/changes/${changeId}/proposal.md`, proposalFor(changeId));
  }
  if (proposal !== undefined) {
    project.write(`acu/changes/${changeId}/proposal.md`, proposal);
  }
  if (delta !== undefined) {
    project.write(`acu/changes/${changeId}/specs/${capability}/spec.md`, delta);
  }
  for (const [extraCapability, text] of Object.entries(extraDeltas)) {
    project.write(`acu/changes/${changeId}/specs/${extraCapability}/spec.md`, text);
  }
  for (const [name, text] of Object.entries(main)) {
    project.write(`acu/specs/${name}/spec.md`, text);
  }
  const active = [
    ...activeRequirements(delta),
    ...Object.values(extraDeltas).flatMap((text) => activeRequirements(text)),
  ];
  const effectiveRequirements = active.length === 0 ? ['REQ-AUTH-001'] : [...new Set(active)];
  const tasksText =
    tasks === undefined
      ? tasksDocument(
          effectiveRequirements.map((requirement, index) =>
            taskText({
              id: `T${index + 1}`,
              requirements: requirement,
              dependencies: index === 0 ? '无' : `T${index}`,
            }),
          ),
          effectiveRequirements[0],
        )
      : tasks;
  if (includeTasks) {
    project.write(`acu/changes/${changeId}/tasks.md`, tasksText);
  }
  if (includeReview) {
    project.write(`acu/changes/${changeId}/review.md`, review);
    if (includeTasks && tasksText.includes('### V1 ')) {
      // 真实产生当前执行证据；若任务或需求本身不合法，后续断言会证明归档仍在
      // 更早的专用校验处拒绝，而不是被这份证据掩盖。
      project.run(['verify', '--change', changeId, '--item', 'V1', '--json']);
    }
  }
  return project;
}

/** 归档应被拒绝：退出 1、stdout 为空、中文错误，并且快照逐字节不变。 */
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

describe('acu archive：规范合并与归档', () => {
  it('新增需求追加到已有主规格末尾、保留原有顺序，移动整个变更目录并保留规范增量', () => {
    const project = createArchiveProject({
      main: {
        auth: mainSpec([
          requirementBlock({ id: 'REQ-AUTH-001', title: '登录入口' }),
          requirementBlock({ id: 'REQ-AUTH-003', title: '退出登录', prose: '用户必须可以主动退出登录。' }),
        ]),
      },
      delta: deltaText({
        added: [
          requirementBlock({ id: 'REQ-AUTH-002', title: '登录失败提示', prose: '登录失败时系统必须显示明确的错误提示。' }),
          requirementBlock({ id: 'REQ-AUTH-004', title: '记住登录状态', prose: '用户应该可以勾选记住登录状态。' }),
        ],
      }),
    });
    try {
      const archivedDelta = project.read('acu/changes/add-login/specs/auth/spec.md');
      const archivedReview = project.read('acu/changes/add-login/review.md');
      const archivedTasks = project.read('acu/changes/add-login/tasks.md');
      const archivedProposal = project.read('acu/changes/add-login/proposal.md');

      const result = project.run(['archive', 'add-login']);
      assert.equal(result.status, 0, `归档应成功；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.match(result.stdout, /[\u4e00-\u9fff]/u, '摘要必须是中文');
      assert.ok(result.stdout.includes('auth'), '摘要应列出合并的能力');
      assert.ok(result.stdout.includes('acu/archive/add-login'), '摘要应说明归档位置');

      assert.equal(project.exists('acu/changes/add-login'), false, '活跃变更目录应被移走');
      assert.equal(project.exists('acu/archive/add-login'), true, '归档目录应存在');
      assert.equal(project.read('acu/archive/add-login/specs/auth/spec.md'), archivedDelta, '规范增量应原样保留');
      assert.equal(project.read('acu/archive/add-login/review.md'), archivedReview, '审核报告应保留');
      assert.equal(project.read('acu/archive/add-login/tasks.md'), archivedTasks, '任务清单应保留');
      assert.equal(project.read('acu/archive/add-login/proposal.md'), archivedProposal, '提案应保留');

      const main = project.read('acu/specs/auth/spec.md');
      const lines = main.split(/\r?\n/u);
      assert.equal(lines[0], '# 登录', '已有主规格应保留原标题');
      assert.ok(!main.includes('规范增量'), '主规格不保留增量操作标题');
      assert.ok(!main.includes('## 新增需求'));
      assert.ok(!main.includes('## 修改需求'));
      assert.ok(!main.includes('## 删除需求'));
      assert.ok(!main.includes('### REQ-AUTH-001 登录入口\n') || main.includes('登录页必须接受邮箱与密码'), '原有需求块不应被改写');

      const order = ['### REQ-AUTH-001 ', '### REQ-AUTH-003 ', '### REQ-AUTH-002 ', '### REQ-AUTH-004 '].map(
        (heading) => main.indexOf(heading),
      );
      for (const [index, position] of order.entries()) {
        assert.ok(position >= 0, `主规格应包含需求块序号 ${index}`);
      }
      assert.deepEqual([...order].sort((a, b) => a - b), order, '修改/删除原位保留，新增按增量顺序追加到最后');
      assert.equal((main.match(/^# /gmu) ?? []).length, 1, '主规格只能有一个一级标题');
      assert.equal((main.match(/^## /gmu) ?? []).length, 0, '主规格不应含二级小节');

      const archivedProjectState = project.snapshot();
      const validated = project.run(['validate']);
      assert.equal(validated.status, 0, `归档后 validate 应通过；stderr：${validated.stderr}`);
      assert.equal(validated.stderr, '');
      assert.match(validated.stdout, /校验通过/);
      assert.deepEqual(project.snapshot(), archivedProjectState, 'validate 不得再改写已归档的内容');

      const missing = project.run(['validate', '--change', 'add-login']);
      assert.equal(missing.status, 1, '已归档的变更不再作为活跃变更校验');
      assert.match(missing.stderr, /add-login/);
    } finally {
      project.cleanup();
    }
  });

  it('修改需求原位整块替换并保留编号，删除需求移除对应块，其余需求的顺序与原文保持不变', () => {
    const untouchedBefore = requirementBlock({
      id: 'REQ-AUTH-001',
      title: '登录入口',
      prose: '登录页必须接受邮箱与密码。',
      scenarios: ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
    });
    const untouchedAfter = requirementBlock({
      id: 'REQ-AUTH-004',
      title: '登录审计',
      prose: '系统应该记录每次登录的结果。',
      scenarios: ['假如用户登录成功，那么记录一条成功事件。'],
    });
    const oldModified = requirementBlock({
      id: 'REQ-AUTH-002',
      title: '登录失败提示',
      prose: '登录失败时系统必须提示“登录失败”。',
      scenarios: ['假如用户输入错误的密码，那么提示“登录失败”。'],
    });
    const removedBlock = requirementBlock({
      id: 'REQ-AUTH-003',
      title: '旧版验证码',
      prose: '登录必须使用旧版图形验证码。',
      scenarios: ['假如用户登录，那么必须输入图形验证码。'],
    });
    const newModified = requirementBlock({
      id: 'REQ-AUTH-002',
      title: '登录失败提示',
      prose: '登录失败时系统必须显示明确的错误提示，并应该保留已输入的邮箱。',
      scenarios: [
        '假如用户输入错误的密码，当点击登录时，那么显示“邮箱或密码不正确”。',
        '假如邮箱或密码为空，当点击登录时，那么显示必填提示且不发送请求。',
      ],
    });
    const project = createArchiveProject({
      main: {
        auth: mainSpec([untouchedBefore, oldModified, removedBlock, untouchedAfter]),
      },
      delta: deltaText({
        modified: [newModified],
        removed: ['### REQ-AUTH-003 旧版验证码\n'],
      }),
      // 任务清单沿用夹具默认；这里归档流程的审核报告只作形式检查。
    });
    try {
      const result = project.run(['archive', 'add-login']);
      assert.equal(result.status, 0, `归档应成功；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');

      const main = project.read('acu/specs/auth/spec.md');
      assert.ok(main.includes(untouchedBefore), '未涉及的需求块应逐字保留');
      assert.ok(main.includes(untouchedAfter), '未涉及的需求块应逐字保留');
      assert.ok(main.includes(newModified), '修改后的完整需求块应写入主规格');
      assert.equal(main.includes('登录失败时系统必须提示“登录失败”。'), false, '旧的修改前正文应被替换');
      assert.equal(main.includes('REQ-AUTH-003'), false, '删除的需求编号不应再出现在主规格中');
      assert.equal(main.includes('旧版图形验证码'), false, '删除的需求正文应一并移除');

      const positions = ['### REQ-AUTH-001 ', '### REQ-AUTH-002 ', '### REQ-AUTH-004 '].map((heading) =>
        main.indexOf(heading),
      );
      assert.deepEqual([...positions].sort((a, b) => a - b), positions, '修改应原位保留编号顺序');
      assert.ok(
        main.indexOf('### REQ-AUTH-001 ') < main.indexOf('### REQ-AUTH-002 ') &&
          main.indexOf('### REQ-AUTH-002 ') < main.indexOf('### REQ-AUTH-004 '),
        '修改块应位于原位置（在 001 与 004 之间）',
      );
      assert.equal((main.match(/^### REQ-AUTH-002 /gmu) ?? []).length, 1, '修改后同一编号只出现一次');

      assert.equal(project.exists('acu/changes/add-login'), false);
      assert.ok(project.read('acu/archive/add-login/specs/auth/spec.md').includes('## 删除需求'));
      const validated = project.run(['validate']);
      assert.equal(validated.status, 0, `归档后 validate 应通过；stderr：${validated.stderr}`);
    } finally {
      project.cleanup();
    }
  });

  it('新能力由增量创建主规格，标题去掉末尾「 规范增量」，新增按增量顺序排列，已有主规格不受影响', () => {
    const billing = mainSpec([
      requirementBlock({
        id: 'REQ-BILL-001',
        title: '账单展示',
        prose: '账单页必须列出当期费用。',
        scenarios: ['假如用户打开账单页，那么显示当期费用。'],
      }),
    ], '# 计费');
    const first = requirementBlock({
      id: 'REQ-AUTH-001',
      title: '登录入口',
      prose: '登录页必须接受邮箱与密码。',
      scenarios: ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
    });
    const second = requirementBlock({
      id: 'REQ-AUTH-002',
      title: '登录失败提示',
      prose: '登录失败时系统必须显示明确的错误提示。',
      scenarios: ['假如用户输入错误的密码，那么显示错误提示。'],
    });
    const project = createArchiveProject({
      main: { billing },
      delta: deltaText({
        heading: '# 登录与身份 规范增量',
        added: [first, second],
      }),
    });
    try {
      const result = project.run(['archive', 'add-login']);
      assert.equal(result.status, 0, `归档应成功；stderr：${result.stderr}`);
      assert.equal(project.read('acu/specs/billing/spec.md'), billing, '无关能力的已有主规格应保持原样');

      const main = project.read('acu/specs/auth/spec.md');
      assert.equal(main.split(/\r?\n/u)[0], '# 登录与身份', '新能力标题应取自增量 H1 并去掉「 规范增量」');
      assert.ok(!main.includes('规范增量'), '新主规格不应保留增量标题后缀');
      assert.ok(main.includes(first));
      assert.ok(main.includes(second));
      assert.ok(main.indexOf(first) < main.indexOf(second), '新增需求应按增量顺序排列');
      assert.equal((main.match(/^# /gmu) ?? []).length, 1);
      assert.equal((main.match(/^## /gmu) ?? []).length, 0);

      const validated = project.run(['validate']);
      assert.equal(validated.status, 0, `归档后 validate 应通过；stderr：${validated.stderr}`);
      assert.equal(project.exists('acu/archive/add-login/specs/auth/spec.md'), true);
    } finally {
      project.cleanup();
    }
  });

  it('一次归档可合并多个已有能力的主规格，并在摘要中列出全部能力', () => {
    const billingDelta = deltaText({
      heading: '# 计费 规范增量',
      added: [
        requirementBlock({
          id: 'REQ-BILL-002',
          title: '账单导出',
          prose: '用户必须可以导出当前账单。',
          scenarios: ['假如用户点击导出，那么下载当期账单文件。'],
        }),
      ],
    });
    const project = createArchiveProject({
      main: {
        auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]),
        billing: mainSpec([
          requirementBlock({
            id: 'REQ-BILL-001',
            title: '账单展示',
            prose: '账单页必须列出当期费用。',
            scenarios: ['假如用户打开账单页，那么显示当期费用。'],
          }),
        ]),
      },
      delta: deltaText({
        added: [requirementBlock({ id: 'REQ-AUTH-002', title: '登录失败提示', prose: '登录失败时系统必须显示错误提示。' })],
      }),
      extraDeltas: { billing: billingDelta },
    });
    try {
      const result = project.run(['archive', 'add-login']);
      assert.equal(result.status, 0, `归档应成功；stderr：${result.stderr}`);
      assert.ok(result.stdout.includes('auth'));
      assert.ok(result.stdout.includes('billing'));
      assert.ok(project.read('acu/specs/auth/spec.md').includes('REQ-AUTH-002'));
      assert.ok(project.read('acu/specs/billing/spec.md').includes('REQ-BILL-002'));
      const validated = project.run(['validate']);
      assert.equal(validated.status, 0, `归档后 validate 应通过；stderr：${validated.stderr}`);
    } finally {
      project.cleanup();
    }
  });
});

describe('acu archive：前置条件、合并失败与原子性', () => {
  it('活跃变更不存在时以中文错误退出 1，并且不修改任何文件', () => {
    const project = createArchiveProject({ delta: deltaText({ added: [requirementBlock()] }) });
    try {
      const before = project.snapshot();
      const result = project.run(['archive', 'missing-change']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /[\u4e00-\u9fff]/u);
      assert.match(result.stderr, /未找到活跃变更/);
      assert.match(result.stderr, /missing-change/);
      assert.deepEqual(project.snapshot(), before);
    } finally {
      project.cleanup();
    }
  });

  it('用法错误（缺少 ID、多余参数、未知选项、非法变更 ID）退出 2，中文错误且零修改', () => {
    const project = createArchiveProject({ delta: deltaText({ added: [requirementBlock()] }) });
    try {
      const before = project.snapshot();
      for (const args of [
        ['archive'],
        ['archive', '--json'],
        ['archive', 'add-login', 'extra'],
        ['archive', '--force', 'add-login'],
        ['archive', '../escape'],
        ['archive', 'Add_Login'],
        ['archive', 'a/b'],
      ]) {
        const result = project.run(args);
        assert.equal(result.status, 2, `参数 ${args.join(' ')} 应为用法错误；stderr：${result.stderr}`);
        assert.equal(result.stdout, '', `用法错误不应写 stdout：${args.join(' ')}`);
        assert.match(result.stderr, /[\u4e00-\u9fff]/u);
        assert.match(result.stderr, /acu --help/, '用法错误应指引查看帮助');
      }
      assert.deepEqual(project.snapshot(), before, '任何用法错误都不得写文件');
    } finally {
      project.cleanup();
    }
  });

  it('缺少 review.md 或结论为阻塞时拒绝归档，保持零修改', () => {
    const withoutReview = createArchiveProject({
      includeReview: false,
      delta: deltaText({ added: [requirementBlock()] }),
    });
    try {
      expectArchiveRejected(withoutReview, 'add-login', [/review\.md/, /审核/]);
    } finally {
      withoutReview.cleanup();
    }

    const blocked = createArchiveProject({
      delta: deltaText({ added: [requirementBlock()] }),
      review: reviewText({ verdict: '阻塞', blockers: '1. REQ-AUTH-001 的验收场景尚未覆盖，属于漏实现。' }),
    });
    try {
      expectArchiveRejected(blocked, 'add-login', [/结论/, /阻塞/]);
    } finally {
      blocked.cleanup();
    }
  });

  it('结论为通过但报告无效（仍有阻塞项）时复用审核校验拒绝归档', () => {
    const project = createArchiveProject({
      delta: deltaText({ added: [requirementBlock()] }),
      review: reviewText({ blockers: '1. 仍有一个阻塞问题没有解决。' }),
    });
    try {
      expectArchiveRejected(project, 'add-login', [/review\.pass-with-blockers/, /阻塞项/]);
    } finally {
      project.cleanup();
    }
  });

  it('用 config 的 checks 校验审核报告：缺少已配置检查命令的证据时拒绝归档', () => {
    const review = reviewText().replace('- `npm test`：通过（退出码 0）。\n', '');
    const project = createArchiveProject({
      delta: deltaText({ added: [requirementBlock()] }),
      review,
    });
    try {
      expectArchiveRejected(project, 'add-login', [/review\.missing-check-evidence/, /npm test/]);
    } finally {
      project.cleanup();
    }
  });

  it('流程包含任务清单时必须存在 tasks.md 且全部完成；存在 tasks.md 时即使流程未列任务清单也必须全部完成', () => {
    const noTasks = createArchiveProject({
      includeTasks: false,
      delta: deltaText({ added: [requirementBlock()] }),
    });
    try {
      expectArchiveRejected(noTasks, 'add-login', [/tasks\.md/, /任务清单/]);
    } finally {
      noTasks.cleanup();
    }

    const incomplete = createArchiveProject({
      delta: deltaText({ added: [requirementBlock()] }),
      tasks: tasksDocument([
        taskText({ id: 'T1', status: 'x' }),
        taskText({ id: 'T2', status: ' ', dependencies: 'T1' }),
      ]),
    });
    try {
      expectArchiveRejected(incomplete, 'add-login', [/T2/, /未完成/]);
    } finally {
      incomplete.cleanup();
    }

    const smallFlow = proposalFor('add-login', {
      size: '小',
      flow: '需求讨论 → 实现 → 审核 → 提交',
      skip: '规范设计、任务清单',
      skipReason: '用户确认只改一处文案',
    });
    const smallWithUndoneTasks = createArchiveProject({
      proposal: smallFlow,
      delta: deltaText({ added: [requirementBlock()] }),
      tasks: tasksDocument([taskText({ status: ' ' })]),
    });
    try {
      expectArchiveRejected(smallWithUndoneTasks, 'add-login', [/T1/, /未完成/]);
    } finally {
      smallWithUndoneTasks.cleanup();
    }

    const emptyTasks = createArchiveProject({ delta: deltaText({ added: [requirementBlock()] }), tasks: '' });
    try {
      expectArchiveRejected(emptyTasks, 'add-login', [/需要迁移|没有任何任务|tasks\.md/]);
    } finally {
      emptyTasks.cleanup();
    }
  });

  it('适用流程不含任务清单但存在带真实验证证据的 tasks.md 时可以归档，归档后 validate 通过', () => {
    const project = createArchiveProject({
      proposal: proposalFor('add-login', {
        size: '小',
        flow: '需求讨论 → 实现 → 审核 → 提交',
        skip: '规范设计、任务清单',
        skipReason: '用户确认只改一处文案',
      }),
      delta: deltaText({ added: [requirementBlock()] }),
    });
    try {
      const before = project.run(['validate']);
      assert.equal(before.status, 0, `归档前 validate 应通过；stderr：${before.stderr}`);
      const result = project.run(['archive', 'add-login']);
      assert.equal(result.status, 0, `小改动流程应能归档；stderr：${result.stderr}`);
      assert.equal(project.exists('acu/changes/add-login'), false);
      assert.equal(project.exists('acu/archive/add-login'), true);
      assert.equal(project.exists('acu/archive/add-login/tasks.md'), true);
      const validated = project.run(['validate']);
      assert.equal(validated.status, 0, `归档后 validate 应通过；stderr：${validated.stderr}`);
      assert.match(validated.stdout, /未发现活跃变更/);
    } finally {
      project.cleanup();
    }
  });

  it('没有规范增量时无法引用有效需求形成验证项，归档在验证状态处拒绝且不改写主规格', () => {
    const main = mainSpec([requirementBlock()]);
    const project = createArchiveProject({ main: { auth: main } });
    try {
      const before = project.snapshot();
      const result = project.run(['archive', 'add-login']);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /验证|任务|需求/);
      assert.deepEqual(project.snapshot(), before, '拒绝归档不得改写主规格或移动变更目录');
    } finally {
      project.cleanup();
    }
  });

  it('归档目标 acu/archive/<id> 已存在时拒绝归档并保持零修改', () => {
    const project = createArchiveProject({ delta: deltaText({ added: [requirementBlock()] }) });
    try {
      project.write('acu/archive/add-login/proposal.md', '# 旧的归档提案\n');
      expectArchiveRejected(project, 'add-login', [/归档目标已存在/, /acu\/archive\/add-login/]);
      assert.equal(project.read('acu/archive/add-login/proposal.md'), '# 旧的归档提案\n', '旧归档不得被覆盖');
    } finally {
      project.cleanup();
    }
  });

  it('已归档的变更不能再次归档：按未找到活跃变更拒绝且保持零修改', () => {
    const project = createArchiveProject({ delta: deltaText({ added: [requirementBlock()] }) });
    try {
      const first = project.run(['archive', 'add-login']);
      assert.equal(first.status, 0, `首次归档应成功；stderr：${first.stderr}`);
      const before = project.snapshot();
      const second = project.run(['archive', 'add-login']);
      assert.equal(second.status, 1);
      assert.equal(second.stdout, '');
      assert.match(second.stderr, /未找到活跃变更/);
      assert.match(second.stderr, /acu\/archive\/add-login/);
      assert.deepEqual(project.snapshot(), before);
    } finally {
      project.cleanup();
    }
  });

  it('合并校验失败（新增已存在、修改/删除不存在、跨能力或增量内重复编号、非法主规格或增量）时零修改', () => {
    const cases = [
      {
        name: '新增已存在于对应主规格',
        options: {
          main: { auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]) },
          delta: deltaText({ added: [requirementBlock({ id: 'REQ-AUTH-001' })] }),
        },
        patterns: [/spec\.added-already-exists/, /REQ-AUTH-001/],
      },
      {
        name: '新增已存在于其它能力主规格',
        options: {
          main: {
            auth: mainSpec([
              requirementBlock({
                id: 'REQ-AUTH-002',
                title: '登录入口',
                prose: '登录页必须接受邮箱与密码。',
                scenarios: ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
              }),
            ]),
            billing: mainSpec([
              requirementBlock({
                id: 'REQ-AUTH-001',
                title: '登录入口',
                prose: '登录页必须接受邮箱与密码。',
                scenarios: ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
              }),
            ], '# 计费'),
          },
          delta: deltaText({ added: [requirementBlock({ id: 'REQ-AUTH-001', title: '另一种登录入口', prose: '登录页必须支持另一种入口。' })] }),
        },
        patterns: [/spec\.added-already-exists/, /acu\/specs\/billing\/spec\.md/],
      },
      {
        name: '修改目标不存在（同一增量还含合法新增，仍不得部分写入）',
        options: {
          main: { auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]) },
          delta: deltaText({
            added: [requirementBlock({ id: 'REQ-AUTH-002', title: '新需求', prose: '系统必须记录登录成功。' })],
            modified: [requirementBlock({ id: 'REQ-AUTH-009', title: '不存在', prose: '不存在的需求必须被修改。' })],
          }),
        },
        patterns: [/spec\.modified-target-missing/, /REQ-AUTH-009/],
      },
      {
        name: '修改目标没有对应主规格',
        options: {
          delta: deltaText({
            added: [requirementBlock({ id: 'REQ-AUTH-002', title: '新需求', prose: '系统必须记录登录成功。' })],
            modified: [requirementBlock({ id: 'REQ-AUTH-009', title: '不存在', prose: '不存在的需求必须被修改。' })],
          }),
        },
        patterns: [/spec\.modified-target-missing/, /REQ-AUTH-009/],
      },
      {
        name: '删除目标不存在',
        options: {
          main: { auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]) },
          delta: deltaText({
            added: [requirementBlock({ id: 'REQ-AUTH-002', title: '新需求', prose: '系统必须记录登录成功。' })],
            removed: ['### REQ-AUTH-003 不存在的需求\n'],
          }),
        },
        patterns: [/spec\.removed-target-missing/, /REQ-AUTH-003/],
      },
      {
        name: '同一变更两个能力增量重复编号',
        options: {
          delta: deltaText({ added: [requirementBlock({ id: 'REQ-AUTH-001' })] }),
          extraDeltas: {
            billing: deltaText({ heading: '# 计费 规范增量', added: [requirementBlock({ id: 'REQ-AUTH-001' })] }),
          },
        },
        patterns: [/spec\.duplicate-requirement-id/, /REQ-AUTH-001/],
      },
      {
        name: '同一增量跨小节重复编号',
        options: {
          main: { auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]) },
          delta: deltaText({
            added: [requirementBlock({ id: 'REQ-AUTH-001' })],
            modified: [requirementBlock({ id: 'REQ-AUTH-001' })],
          }),
        },
        patterns: [/spec\.duplicate-requirement-id/, /REQ-AUTH-001/],
      },
      {
        name: '已有主规格语法不合法（需求缺验收场景）',
        options: {
          main: {
            auth: '# 登录\n\n### REQ-AUTH-001 登录入口\n\n登录页必须接受邮箱与密码。\n',
          },
          delta: deltaText({ added: [requirementBlock({ id: 'REQ-AUTH-002', title: '新需求', prose: '系统必须记录登录成功。' })] }),
        },
        patterns: [/spec\.missing-acceptance-scenario/, /REQ-AUTH-001/],
      },
      {
        name: '已有主规格缺少一级标题',
        options: {
          main: { auth: requirementBlock({ id: 'REQ-AUTH-001' }) },
          delta: deltaText({ added: [requirementBlock({ id: 'REQ-AUTH-002', title: '新需求', prose: '系统必须记录登录成功。' })] }),
        },
        patterns: [/spec\.missing-main-heading/],
      },
      {
        name: '两个主规格之间重复编号',
        options: {
          main: {
            auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]),
            billing: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })], '# 计费'),
          },
          delta: deltaText({ added: [requirementBlock({ id: 'REQ-AUTH-002', title: '新需求', prose: '系统必须记录登录成功。' })] }),
        },
        patterns: [/spec\.duplicate-requirement-id/, /REQ-AUTH-001/],
      },
      {
        name: '增量包含非法小节',
        options: {
          delta: '# 登录 规范增量\n\n## 奇怪小节\n\n### REQ-AUTH-001 登录入口\n\n登录页必须接受邮箱与密码。\n\n#### 验收场景\n\n- 假如用户输入正确的邮箱与密码，那么进入工作台。\n',
        },
        patterns: [/spec\.invalid-section/],
      },
      {
        name: '修改后的需求缺少验收场景',
        options: {
          main: { auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]) },
          delta: deltaText({
            modified: ['### REQ-AUTH-001 登录入口\n\n登录页必须接受邮箱与密码。\n'],
          }),
        },
        patterns: [/spec\.missing-acceptance-scenario/, /REQ-AUTH-001/],
      },
    ];

    for (const testCase of cases) {
      const project = createArchiveProject(testCase.options);
      try {
        expectArchiveRejected(project, 'add-login', testCase.patterns);
      } finally {
        project.cleanup();
      }
    }
  });

  it('已归档历史中用过的编号不得再次新增：归档拒绝、零修改并指出复用的编号', () => {
    const project = createArchiveProject({
      delta: deltaText({
        added: [requirementBlock({ id: 'REQ-AUTH-002', title: '重新使用旧编号' })],
      }),
    });
    try {
      project.write(
        'acu/archive/remove-old/specs/auth/spec.md',
        deltaText({ removed: ['### REQ-AUTH-002 旧需求\n'] }),
      );
      expectArchiveRejected(project, 'add-login', [
        /spec\.reused-requirement-id/,
        /REQ-AUTH-002/,
        /归档/,
        /复用/,
      ]);
      assert.equal(project.exists('acu/specs/auth/spec.md'), false, '拒绝归档不得创建主规格');
    } finally {
      project.cleanup();
    }
  });

  it('写入后移动归档目录失败时回滚已写入的已有主规格，不留部分合并结果', () => {
    const main = mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]);
    const project = createArchiveProject({
      main: { auth: main },
      delta: deltaText({ added: [requirementBlock({ id: 'REQ-AUTH-002', title: '新需求', prose: '系统必须记录登录成功。' })] }),
    });
    try {
      project.write('acu/archive', '这是普通文件，用来模拟归档目录不可用。\n');
      const before = project.snapshot();
      const result = project.run(['archive', 'add-login']);
      assert.equal(result.status, 1, `写入失败应退出 1；stdout：${result.stdout}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /[\u4e00-\u9fff]/u);
      assert.match(result.stderr, /归档写入失败/);
      assert.match(result.stderr, /恢复|回滚/);
      assert.deepEqual(project.snapshot(), before, '失败后主规格与变更目录都必须恢复原样');
    } finally {
      project.cleanup();
    }
  });

  it('新能力主规格写入后移动失败时删除新文件与新建目录，回滚到零修改', () => {
    const project = createArchiveProject({
      main: { billing: mainSpec([requirementBlock({ id: 'REQ-BILL-001', title: '账单展示', prose: '账单页必须列出当期费用。', scenarios: ['假如用户打开账单页，那么显示当期费用。'] })], '# 计费') },
      delta: deltaText({ added: [requirementBlock({ id: 'REQ-AUTH-001' })] }),
    });
    try {
      project.write('acu/archive', '这是普通文件，用来模拟归档目录不可用。\n');
      const before = project.snapshot();
      const result = project.run(['archive', 'add-login']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /归档写入失败/);
      assert.equal(project.exists('acu/specs/auth'), false, '本次新建的能力目录应被清理');
      assert.deepEqual(project.snapshot(), before, '失败后不得留下新主规格文件或目录');
    } finally {
      project.cleanup();
    }
  });
});

describe('acu archive：--json 输出', () => {
  it('--json 成功时 stdout 只有一个合法 JSON 文档，包含归档位置、合并能力与主规格', () => {
    const project = createArchiveProject({
      main: { auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]) },
      delta: deltaText({ added: [requirementBlock({ id: 'REQ-AUTH-002', title: '新需求', prose: '系统必须记录登录成功。' })] }),
    });
    try {
      const result = project.run(['archive', 'add-login', '--json']);
      assert.equal(result.status, 0, `stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      const payload = JSON.parse(result.stdout);
      assert.equal(payload.version, 1);
      assert.equal(payload.ok, true);
      assert.equal(payload.changeId, 'add-login');
      assert.equal(payload.archivedTo, 'acu/archive/add-login');
      assert.deepEqual(payload.capabilities, ['auth']);
      assert.deepEqual(payload.mainSpecs, ['acu/specs/auth/spec.md']);
      assert.equal(project.exists('acu/archive/add-login/specs/auth/spec.md'), true);
      assert.equal(project.exists('acu/changes/add-login'), false);
    } finally {
      project.cleanup();
    }
  });

  it('--json 被拒绝时 stdout 是合法 JSON（ok=false 与中文 message），退出 1 且零修改', () => {
    const project = createArchiveProject({ delta: deltaText({ added: [requirementBlock()] }), includeReview: false });
    try {
      const before = project.snapshot();
      const result = project.run(['archive', 'add-login', '--json']);
      assert.equal(result.status, 1);
      assert.equal(result.stderr, '');
      const payload = JSON.parse(result.stdout);
      assert.equal(payload.ok, false);
      assert.equal(payload.code, 'archive.missing-review');
      assert.match(payload.message, /[\u4e00-\u9fff]/u);
      assert.deepEqual(project.snapshot(), before);
    } finally {
      project.cleanup();
    }

    const mergeFailure = createArchiveProject({
      main: { auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]) },
      delta: deltaText({ added: [requirementBlock({ id: 'REQ-AUTH-001' })] }),
    });
    try {
      const before = mergeFailure.snapshot();
      const result = mergeFailure.run(['archive', 'add-login', '--json']);
      assert.equal(result.status, 1);
      assert.equal(result.stderr, '');
      const payload = JSON.parse(result.stdout);
      assert.equal(payload.ok, false);
      assert.equal(payload.code, 'archive.merge-invalid');
      assert.ok(Array.isArray(payload.issues) && payload.issues.length > 0);
      assert.ok(payload.issues.some((issue) => issue.code === 'spec.added-already-exists'));
      assert.deepEqual(mergeFailure.snapshot(), before);
    } finally {
      mergeFailure.cleanup();
    }
  });
});
