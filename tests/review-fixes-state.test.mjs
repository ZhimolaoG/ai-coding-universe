import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const VALID_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证审查修复的示例项目。',
  '',
].join('\n');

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
  '- 假如用户输入正确的邮箱与密码，那么进入工作台。',
  '',
].join('\n');

const SUCCESS_COMMAND = 'node -e "process.exit(0)"';
const FAILURE_COMMAND = 'node -e "process.exit(3)"';

function taskBlock({ id = 'T1', status = ' ', requirements = 'REQ-AUTH-001' } = {}) {
  return [
    `- [${status}] **${id}** 建立登录表单的校验规则`,
    `  - 对应需求：${requirements}`,
    '  - 依赖：无',
    '  - 验证：运行验证项的命令并核对结果。',
    '',
  ].join('\n');
}

function verificationItem({
  id = 'V1',
  title = '登录表单校验通过',
  evidence = '工具执行',
  command = SUCCESS_COMMAND,
  tasks = 'T1',
  requirements = 'REQ-AUTH-001',
  extraFields = [],
} = {}) {
  const fields = [
    ['证据方式', evidence],
    ...(evidence.includes('工具执行') && command !== null ? [['命令', command]] : []),
    ['通过标准', '运行声明命令，退出码为 0。'],
    ['关联任务', tasks],
    ['对应需求', requirements],
    ...extraFields.map((line) => {
      const separator = line.indexOf('：');
      return [line.slice(0, separator), line.slice(separator + 1)];
    }),
  ].map(([label, value]) => `- ${label}：${value}`);
  return [`### ${id} ${title}`, '', ...fields, ''].join('\n');
}

function tasksDocument({ tasks = taskBlock(), items = [verificationItem()] } = {}) {
  return [
    '# 任务清单：add-login',
    '',
    '## 任务',
    '',
    tasks,
    '## 验证项',
    '',
    ...items,
  ].join('\n');
}

function createProject({ tasks = tasksDocument(), files = {}, withDelta = true } = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', VALID_CONFIG);
  project.write('acu/changes/add-login/proposal.md', PROPOSAL);
  if (withDelta) {
    project.write('acu/changes/add-login/specs/auth/spec.md', DELTA);
  }
  if (tasks !== null) {
    project.write('acu/changes/add-login/tasks.md', tasks);
  }
  for (const [path, content] of Object.entries(files)) {
    project.write(path, content);
  }
  return project;
}

function runVerify(project, item = 'V1') {
  return project.run(['verify', '--change', 'add-login', '--item', item, '--json']);
}

function runObserve(project, item, extraArgs = []) {
  return project.run([
    'observe',
    '--change',
    'add-login',
    '--item',
    item,
    '--observer',
    'agent',
    '--operation',
    '打开真实登录页，提交正确与错误凭据并记录可见结果。',
    '--result',
    'passed',
    '--json',
    ...extraArgs,
  ]);
}

function stateOf(project) {
  const result = project.run(['verification', '--change', 'add-login', '--json']);
  assert.ok(result.stdout.trim().startsWith('{'), `状态应是 JSON：${result.stdout}${result.stderr}`);
  return { result, state: JSON.parse(result.stdout) };
}

function itemOf(state, id) {
  return state.verificationItems.find((item) => item.id === id);
}

const SMALL_FLOW = '需求讨论 → 实现 → 审核 → 提交';
const BUGFIX_FLOW = '缺陷修复 → 审核 → 提交';

function proposalWithFlow(flow) {
  return PROPOSAL.replace(
    '需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交',
    flow,
  );
}

function reviewText({
  verdict = '通过',
  evidence = '- V1：当前通过；证据：E1（执行记录，退出码 0）。',
  basis = '已逐条核对 REQ-AUTH-001 与验收场景：登录页接受邮箱与密码，无漏实现、无偏离。',
  blockers = '无',
  round = 1,
} = {}) {
  return [
    '# 审核报告：add-login',
    '',
    `- 结论：${verdict}`,
    `- 轮次：${round}`,
    '',
    '## 规范轴',
    '',
    basis,
    '',
    '## 质量轴',
    '',
    '未发现阻塞问题。',
    '',
    '## 已配置检查',
    '',
    'acu/config.yaml 未配置检查命令，本轮没有可运行的已配置检查。',
    '',
    '## 补充验证',
    '',
    '无。',
    '',
    '## 验证证据',
    '',
    evidence,
    '',
    '## 旧阻塞关闭核对',
    '',
    '无（首轮审核，无上一轮阻塞项）。',
    '',
    '## 阻塞项',
    '',
    blockers,
    '',
    '## 建议项',
    '',
    '无',
    '',
  ].join('\n');
}

function changeVerificationText({
  items,
  taskless = true,
}) {
  return [
    '# 变更验证项：add-login',
    '',
    ...(taskless ? ['- 验证依据：提案预期结果 / 诊断记录', ''] : []),
    '## 验证项',
    '',
    ...items,
  ].join('\n');
}

function tasklessItem({
  id = 'V1',
  command = SUCCESS_COMMAND,
  basis = '提案预期结果：用户输入正确的邮箱与密码后可以进入工作台。',
  requirements = '无',
  extraFields = [],
} = {}) {
  return [
    `### ${id} 登录入口的真实执行验证`,
    '',
    '- 证据方式：工具执行',
    `- 命令：${command}`,
    '- 通过标准：运行声明命令，退出码为 0。',
    '- 关联任务：无',
    `- 对应需求：${requirements}`,
    `- 验收依据：${basis}`,
    ...extraFields,
    '',
  ].join('\n');
}

function diagnosisText() {
  return [
    '# 缺陷诊断：add-login',
    '',
    '- 状态：已修复',
    '',
    '## 症状与期望',
    '',
    '- 症状：登录偶发超时并返回 500。',
    '- 期望：既有登录场景成功。',
    '',
    '## 反馈回路',
    '',
    '- 命令：`node tests/repro.mjs`',
    '- 位置：`tests/repro.mjs`',
    '- 断言：登录不超时且返回成功。',
    '- 修复前结果：失败，退出码 1。',
    '- 收紧：固定种子并隔离网络。',
    '- 复现率：每次。',
    '',
    '## 复现与最小化',
    '',
    '只保留过期的 token 与一次登录请求。',
    '',
    '## 假设与证据',
    '',
    '1. **H1**：如果刷新分支读取过期状态，那么清理过期状态会让缺陷消失。结果：证实。',
    '2. **H2**：如果是网络超时，那么禁网后仍应失败。结果：证伪。',
    '3. **H3**：如果是配置错误，那么最小配置仍会失败。结果：证伪。',
    '',
    '## 根因',
    '',
    '刷新分支读取了过期状态，代码位置 src/login.ts。',
    '',
    '## 修复与回归保护',
    '',
    '针对根因清理过期状态；保留 tests/repro.mjs 作为回归测试。',
    '',
    '## 验证',
    '',
    '- 回归测试：`node tests/repro.mjs`；修复前：失败；修复后：通过。',
    '- 原始反馈回路：`node tests/repro.mjs`；修复后：通过。',
    '- 项目检查：未配置。',
    '',
    '## 清理',
    '',
    '调试日志与临时探针均已删除。',
    '',
  ].join('\n');
}

describe('审查修复 D：用户确认要求独立于证据方式', () => {
  it('需要用户确认的验证项不能被工具执行或未确认观察绕过，只有确认后的观察证据通过', () => {
    const project = createProject({
      tasks: tasksDocument({
        items: [
          verificationItem({
            evidence: '工具执行、观察证据',
            extraFields: ['观察方式：打开真实登录页并核验可见结果。', '需要用户确认：是'],
          }),
        ],
      }),
    });
    try {
      const verified = runVerify(project, 'V1');
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      let current = stateOf(project);
      let item = itemOf(current.state, 'V1');
      assert.notEqual(item.status, 'passed', '工具执行不能绕过用户确认要求');
      assert.equal(current.state.currentlyVerified, false);
      assert.ok(
        current.state.verificationBlocks.some(
          (block) => block.code === 'verification.confirmation-required',
        ),
      );

      const unconfirmed = runObserve(project, 'V1');
      assert.equal(unconfirmed.status, 0, `${unconfirmed.stdout}${unconfirmed.stderr}`);
      current = stateOf(project);
      item = itemOf(current.state, 'V1');
      assert.equal(item.status, 'not-run');
      assert.equal(item.currentEvidence, null);
      assert.ok(
        current.state.verificationBlocks.some(
          (block) => block.code === 'verification.confirmation-required',
        ),
      );

      const confirmed = runObserve(project, 'V1', ['--confirm']);
      assert.equal(confirmed.status, 0, `${confirmed.stdout}${confirmed.stderr}`);
      current = stateOf(project);
      item = itemOf(current.state, 'V1');
      assert.equal(item.status, 'passed');
      assert.equal(item.currentEvidence, JSON.parse(confirmed.stdout).evidence.id);
      assert.equal(current.state.currentlyVerified, true);
      assert.deepEqual(current.state.verificationBlocks, []);
    } finally {
      project.cleanup();
    }
  });

  it('validate 拒绝“需要用户确认：是”却不接受观察证据的组合', () => {
    const project = createProject({
      tasks: tasksDocument({
        items: [
          verificationItem({
            extraFields: ['需要用户确认：是'],
          }),
        ],
      }),
    });
    try {
      const result = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, result.stdout);
      const payload = JSON.parse(result.stdout);
      assert.ok(
        payload.issues.some(
          (issue) => issue.code === 'verification.confirmation-requires-observation',
        ),
        '应指出需要用户确认却不接受观察证据',
      );
    } finally {
      project.cleanup();
    }
  });

  it('validate 接受带观察方式、接受观察证据且需要用户确认的组合', () => {
    const project = createProject({
      tasks: tasksDocument({
        items: [
          verificationItem({
            evidence: '观察证据',
            command: null,
            extraFields: ['观察方式：打开真实登录页并核验可见结果。', '需要用户确认：是'],
          }),
        ],
      }),
    });
    try {
      const result = project.run(['validate', '--change', 'add-login']);
      assert.equal(result.status, 0, result.stderr);
    } finally {
      project.cleanup();
    }
  });
});

describe('审查修复 E：不创建任务清单的变更也能声明并验证', () => {
  it('跳过任务清单的小改动通过 verification.md 声明验收依据，能验证、审核、校验并归档', () => {
    const project = createProject({
      tasks: null,
      withDelta: false,
      files: { 'src/app.js': 'export const message = "fixed";\n' },
    });
    try {
      project.write('acu/changes/add-login/proposal.md', proposalWithFlow(SMALL_FLOW));
      project.write(
        'acu/changes/add-login/verification.md',
        changeVerificationText({ items: [tasklessItem()] }),
      );
      const validated = project.run(['validate', '--change', 'add-login']);
      assert.equal(validated.status, 0, validated.stderr);
      const verified = runVerify(project, 'V1');
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      const { result, state } = stateOf(project);
      assert.equal(result.status, 0, result.stdout);
      assert.equal(state.currentlyVerified, true);
      assert.equal(itemOf(state, 'V1').status, 'passed');
      assert.equal(state.taskCompletion.state, 'not-declared');

      project.write(
        'acu/changes/add-login/review.md',
        reviewText({
          basis: '已逐条核对提案的预期结果与范围：用户输入正确的邮箱与密码后可以进入工作台。',
        }),
      );
      const afterReview = project.run(['validate', '--change', 'add-login']);
      assert.equal(afterReview.status, 0, afterReview.stderr);
      const status = project.run(['status', '--json', '--change', 'add-login']);
      assert.equal(status.status, 0);
      assert.equal(JSON.parse(status.stdout).changes[0].next, '/acu-commit');
      const archived = project.run(['archive', 'add-login', '--json']);
      assert.equal(archived.status, 0, archived.stderr);
      assert.equal(project.exists('acu/changes/add-login'), false);
    } finally {
      project.cleanup();
    }
  });

  it('缺陷修复流程在没有 tasks.md 时通过 verification.md 声明并可用诊断记录作为验收依据', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', VALID_CONFIG);
      project.write('acu/changes/add-login/proposal.md', proposalWithFlow(BUGFIX_FLOW));
      project.write('acu/changes/add-login/diagnosis.md', diagnosisText());
      project.write(
        'acu/changes/add-login/verification.md',
        changeVerificationText({
          items: [
            tasklessItem({
              basis: '诊断记录：刷新分支读取了过期状态，代码位置 src/login.ts。',
            }),
          ],
        }),
      );
      project.write('src/login.ts', 'export const fixed = true;\n');
      const validated = project.run(['validate', '--change', 'add-login']);
      assert.equal(validated.status, 0, validated.stderr);
      const verified = runVerify(project, 'V1');
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      project.write(
        'acu/changes/add-login/review.md',
        reviewText({
          evidence: '- V1：当前通过；证据：E1（执行记录，退出码 0）。',
          basis: '已逐条核对提案的预期结果与诊断记录：原始登录场景成功，回归测试通过。',
        }),
      );
      const afterReview = project.run(['validate', '--change', 'add-login']);
      assert.equal(afterReview.status, 0, afterReview.stderr);
      const archived = project.run(['archive', 'add-login', '--json']);
      assert.equal(archived.status, 0, archived.stderr);
      assert.equal(project.exists('acu/archive/add-login/verification.md'), true);
    } finally {
      project.cleanup();
    }
  });

  it('没有验证项声明时审核不能通过；verification.md 缺失验收依据或依据不可核对会被 validate 拒绝', () => {
    const project = createProject({ tasks: null, withDelta: false });
    try {
      project.write('acu/changes/add-login/proposal.md', proposalWithFlow(SMALL_FLOW));
      project.write(
        'acu/changes/add-login/review.md',
        reviewText({
          basis: '已逐条核对提案的预期结果与范围。',
        }),
      );
      const missing = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(missing.status, 1);
      const missingCodes = JSON.parse(missing.stdout).issues.map((issue) => issue.code);
      assert.ok(missingCodes.includes('review.verification-blocked'), missingCodes.join(','));

      project.write(
        'acu/changes/add-login/verification.md',
        changeVerificationText({
          items: [tasklessItem({ basis: '我觉得已经修好了' })],
        }),
      );
      const invalidBasis = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(invalidBasis.status, 1);
      const codes = JSON.parse(invalidBasis.stdout).issues.map((issue) => issue.code);
      assert.ok(
        codes.includes('verification.invalid-acceptance-basis'),
        codes.join(','),
      );

      project.write(
        'acu/changes/add-login/verification.md',
        changeVerificationText({
          items: [
            tasklessItem().replace(
              '- 验收依据：提案预期结果：用户输入正确的邮箱与密码后可以进入工作台。\n',
              '',
            ),
          ],
        }),
      );
      const missingBasis = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(missingBasis.status, 1);
      assert.ok(
        JSON.parse(missingBasis.stdout).issues.some(
          (issue) => issue.code === 'verification.missing-acceptance-basis',
        ),
      );
    } finally {
      project.cleanup();
    }
  });

  it('旧任务清单没有验证项区时可用 verification.md 补录并继续引用原任务', () => {
    const legacyTasks = [
      '# 任务清单：add-login',
      '',
      '- [x] **T1** 建立登录表单的校验规则',
      '  - 对应需求：REQ-AUTH-001',
      '  - 依赖：无',
      '  - 验证：运行验证项的命令并核对结果。',
      '',
    ].join('\n');
    const project = createProject({ tasks: legacyTasks });
    try {
      project.write(
        'acu/changes/add-login/verification.md',
        changeVerificationText({
          taskless: false,
          items: [
            [
              '### V1 登录表单校验通过',
              '',
              '- 证据方式：工具执行',
              `- 命令：${SUCCESS_COMMAND}`,
              '- 通过标准：运行声明命令，退出码为 0。',
              '- 关联任务：T1',
              '- 对应需求：REQ-AUTH-001',
              '',
            ].join('\n'),
          ],
        }),
      );
      const verified = runVerify(project, 'V1');
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      const validated = project.run(['validate', '--change', 'add-login']);
      assert.equal(validated.status, 0, validated.stderr);
      const { state } = stateOf(project);
      assert.equal(state.migration.required, false, 'verification.md 补齐声明后不应再要求迁移');
      assert.equal(itemOf(state, 'V1').status, 'passed');
    } finally {
      project.cleanup();
    }
  });

  it('tasks.md 与 verification.md 同时声明验证项时 validate 拒绝重复来源', () => {
    const project = createProject();
    try {
      project.write(
        'acu/changes/add-login/verification.md',
        changeVerificationText({ items: [tasklessItem()] }),
      );
      const validated = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(validated.status, 1);
      assert.ok(
        JSON.parse(validated.stdout).issues.some(
          (issue) => issue.code === 'verification.duplicate-declaration',
        ),
      );
    } finally {
      project.cleanup();
    }
  });
});

describe('审查修复 G：任务完成必须有可接受的成功证据', () => {
  it('任务已勾选但关联验证项从未成功时 validate 拒绝', () => {
    const project = createProject({
      tasks: tasksDocument({ tasks: taskBlock({ status: 'x' }) }),
    });
    try {
      const result = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, result.stdout);
      assert.ok(
        JSON.parse(result.stdout).issues.some(
          (issue) => issue.code === 'task.completed-without-verification-evidence',
        ),
      );

      const verified = runVerify(project, 'V1');
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      const afterEvidence = project.run(['validate', '--change', 'add-login']);
      assert.equal(afterEvidence.status, 0, afterEvidence.stderr);

      project.write('src/app.js', 'export const changedLater = true;\n');
      const staleState = stateOf(project).state;
      assert.equal(itemOf(staleState, 'V1').status, 'stale');
      const afterStale = project.run(['validate', '--change', 'add-login']);
      assert.equal(
        afterStale.status,
        0,
        `完成后输入变化导致证据过期不应取消任务完成：${afterStale.stderr}`,
      );
    } finally {
      project.cleanup();
    }
  });

  it('只有失败记录不足以支撑已完成任务', () => {
    const project = createProject({
      tasks: tasksDocument({
        tasks: taskBlock({ status: 'x' }),
        items: [verificationItem({ command: FAILURE_COMMAND })],
      }),
    });
    try {
      const failed = runVerify(project, 'V1');
      assert.equal(failed.status, 1);
      const result = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, result.stdout);
      assert.ok(
        JSON.parse(result.stdout).issues.some(
          (issue) => issue.code === 'task.completed-without-verification-evidence',
        ),
      );
    } finally {
      project.cleanup();
    }
  });

  it('需要用户确认的验证项只在用户确认的观察证据成立后才允许任务完成', () => {
    const project = createProject({
      tasks: tasksDocument({
        tasks: taskBlock({ status: 'x' }),
        items: [
          verificationItem({
            evidence: '工具执行、观察证据',
            extraFields: ['观察方式：打开真实登录页并核验可见结果。', '需要用户确认：是'],
          }),
        ],
      }),
    });
    try {
      const verified = runVerify(project, 'V1');
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      let result = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, '工具执行不能作为确认要求的成功证据');
      assert.ok(
        JSON.parse(result.stdout).issues.some(
          (issue) => issue.code === 'task.completed-without-verification-evidence',
        ),
      );
      const unconfirmed = runObserve(project, 'V1');
      assert.equal(unconfirmed.status, 0, `${unconfirmed.stdout}${unconfirmed.stderr}`);
      result = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, '未经确认的观察不能支撑完成');
      const confirmed = runObserve(project, 'V1', ['--confirm']);
      assert.equal(confirmed.status, 0, `${confirmed.stdout}${confirmed.stderr}`);
      result = project.run(['validate', '--change', 'add-login']);
      assert.equal(result.status, 0, result.stderr);
    } finally {
      project.cleanup();
    }
  });
});

describe('审查修复 F：统一只读状态与 status 消费验证状态', () => {
  it('verification 状态包含审核结论、轮次与历史引用，并与验证状态一起计算', () => {
    const project = createProject({
      tasks: tasksDocument({ tasks: taskBlock({ status: 'x' }) }),
    });
    try {
      assert.equal(runVerify(project, 'V1').status, 0);
      project.write('acu/changes/add-login/review.md', reviewText());
      let { state } = stateOf(project);
      assert.deepEqual(state.review, {
        exists: true,
        valid: true,
        verdict: '通过',
        round: 1,
        legacyFormat: false,
        history: [],
      });
      assert.equal(state.version, 1);
      assert.ok(Array.isArray(state.verificationItems));
      assert.ok(Array.isArray(state.evidence));
      assert.ok(state.checkRegistration !== undefined);
      assert.equal(state.migration.required, false);

      const roundOneText = project.read('acu/changes/add-login/review.md');
      project.write('acu/changes/add-login/review-history/001.md', roundOneText);
      project.write(
        'acu/changes/add-login/review.md',
        reviewText({ round: 2 }).replace(
          '无（首轮审核，无上一轮阻塞项）。',
          '无（上一轮无阻塞项）。',
        ),
      );
      ({ state } = stateOf(project));
      assert.equal(state.review.valid, true);
      assert.equal(state.review.round, 2);
      assert.deepEqual(state.review.history, [
        { round: 1, file: 'acu/changes/add-login/review-history/001.md' },
      ]);

      // 审核后输入变化：同一状态必须同时看到证据过期与审核不再成立。
      project.write('src/app.js', 'export const changedAfterReview = true;\n');
      ({ state } = stateOf(project));
      assert.equal(itemOf(state, 'V1').status, 'stale');
      assert.equal(state.review.verdict, '通过');
      assert.equal(state.review.valid, false, '审核引用的证据过期后审核不再合法');
      assert.ok(state.verificationBlocks.length > 0);
    } finally {
      project.cleanup();
    }
  });

  it('审核通过后源码变化使证据过期时，status 不得建议 /acu-commit', () => {
    const project = createProject({
      tasks: null,
      withDelta: false,
      files: { 'src/app.js': 'export const message = "fixed";\n' },
    });
    try {
      project.write('acu/changes/add-login/proposal.md', proposalWithFlow(SMALL_FLOW));
      project.write(
        'acu/changes/add-login/verification.md',
        changeVerificationText({ items: [tasklessItem()] }),
      );
      assert.equal(runVerify(project, 'V1').status, 0);
      project.write(
        'acu/changes/add-login/review.md',
        reviewText({
          basis: '已逐条核对提案的预期结果与范围：用户输入正确的邮箱与密码后可以进入工作台。',
        }),
      );
      let status = JSON.parse(
        project.run(['status', '--json', '--change', 'add-login']).stdout,
      ).changes[0];
      assert.equal(status.next, '/acu-commit');

      project.write('src/app.js', 'export const message = "changed after review";\n');
      status = JSON.parse(
        project.run(['status', '--json', '--change', 'add-login']).stdout,
      ).changes[0];
      assert.notEqual(status.next, '/acu-commit', '有验证阻断时不得建议提交');
      assert.equal(status.stage, '审核');
      assert.match(status.reason, /验证阻断|验证状态/);
    } finally {
      project.cleanup();
    }
  });

  it('没有验证项声明与证据时，即使审核报告写通过也不得建议 /acu-commit', () => {
    const project = createProject({ tasks: null, withDelta: false });
    try {
      project.write('acu/changes/add-login/proposal.md', proposalWithFlow(SMALL_FLOW));
      project.write(
        'acu/changes/add-login/review.md',
        reviewText({
          basis: '已逐条核对提案的预期结果与范围。',
        }),
      );
      const before = project.snapshot();
      const result = project.run(['status', '--json', '--change', 'add-login']);
      assert.equal(result.status, 0);
      const status = JSON.parse(result.stdout).changes[0];
      assert.notEqual(status.next, '/acu-commit');
      assert.equal(status.next, '/acu-review');
      assert.deepEqual(project.snapshot(), before, 'status 必须是只读的');
    } finally {
      project.cleanup();
    }
  });
});
