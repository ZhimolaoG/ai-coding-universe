import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const VALID_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证外部验收与观察证据的示例项目。',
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
  '- 假如用户输入正确的邮箱和密码，那么进入工作台。',
  '',
].join('\n');

const SUCCESS_COMMAND = 'node -e "process.exit(0)"';
const REQUIRED = 'REQ-AUTH-001';

function taskBlock({
  id = 'T1',
  description = '建立登录表单的校验规则',
  status = ' ',
  requirements = REQUIRED,
  dependencies = '无',
  verification = '运行验证项 V1 的命令并核对结果。',
  environment,
} = {}) {
  return [
    `- [${status}] **${id}** ${description}`,
    `  - 对应需求：${requirements}`,
    `  - 依赖：${dependencies}`,
    `  - 验证：${verification}`,
    ...(environment === undefined ? [] : [`  - 环境：${environment}`]),
    '',
  ].join('\n');
}

function verificationItem({
  id = 'V1',
  title = '登录表单校验通过',
  evidence = '工具执行',
  command = SUCCESS_COMMAND,
  criteria = '运行验证项的命令，退出码为 0，并观察到预期结果。',
  tasks = 'T1',
  requirements = REQUIRED,
  extraFields = [],
} = {}) {
  const fields = [
    ['证据方式', evidence],
    ...(evidence.includes('工具执行') && command !== null ? [['命令', command]] : []),
    ['通过标准', criteria],
    ['关联任务', tasks],
    ['对应需求', requirements],
  ].map(([label, value]) => `- ${label}：${value}`);
  return [`### ${id} ${title}`, '', ...fields, ...extraFields, ''].join('\n');
}

function tasksDocument({ tasks = taskBlock(), items = [verificationItem()] } = {}) {
  return [
    '# 任务清单：add-login',
    '',
    '## 任务',
    '',
    tasks,
    ...(items.length === 0 ? [] : ['## 验证项', '', ...items]),
  ].join('\n');
}

/**
 * V1：项目内工具执行；V2：外部观察验收；T2：独立的外部验收任务。
 */
function externalTasks({
  envVar = 'ACU_E2E_BROWSER_URL',
  requiresConfirmation = false,
  prerequisites = null,
  externalTaskStatus = ' ',
  observationMethod = '打开真实登录页，分别提交正确与错误凭据并记录可见结果。',
  v2Evidence = '观察证据',
  v2Command = null,
  v2ExtraFields = [],
} = {}) {
  const taskText =
    taskBlock({ id: 'T1', status: 'x', description: '实现登录表单的校验与提示' }) +
    taskBlock({
      id: 'T2',
      status: externalTaskStatus,
      description: '在真实浏览器中验收登录体验',
      dependencies: 'T1',
      environment: '外部',
      verification: '补齐外部环境后按验证项 V2 取得观察证据。',
    });
  const prerequisiteFields =
    prerequisites === null
      ? [
          `- 环境前提：环境变量 ${envVar} 指向真实浏览器入口`,
          '- 环境前提：存在可用的真实浏览器',
        ]
      : prerequisites;
  const items = [
    verificationItem({ id: 'V1', title: '登录表单自动校验', tasks: 'T1' }),
    verificationItem({
      id: 'V2',
      title: '真实浏览器中的登录体验',
      evidence: v2Evidence,
      command: v2Command,
      tasks: 'T2',
      extraFields: [
        '- 环境：外部',
        ...prerequisiteFields,
        `- 观察方式：${observationMethod}`,
        ...(requiresConfirmation ? ['- 需要用户确认：是'] : []),
        ...v2ExtraFields,
      ],
    }),
  ];
  return tasksDocument({ tasks: taskText, items });
}

function createProject({ tasks = tasksDocument(), config = VALID_CONFIG, files = {} } = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', config);
  project.write('acu/changes/add-login/proposal.md', PROPOSAL);
  project.write('acu/changes/add-login/specs/auth/spec.md', DELTA);
  project.write('acu/changes/add-login/tasks.md', tasks);
  for (const [path, content] of Object.entries(files)) {
    project.write(path, content);
  }
  return project;
}

function runVerification(project, options = {}) {
  const result = project.run(['verification', '--change', 'add-login', '--json'], options);
  return { result, state: result.stdout.trim().startsWith('{') ? JSON.parse(result.stdout) : null };
}

function itemOf(state, id) {
  return state.verificationItems.find((item) => item.id === id);
}

function evidenceOf(state, id) {
  return state.evidence.find((record) => record.id === id);
}

function runObserve(project, args = [], options = {}) {
  return project.run(
    [
      'observe',
      '--change',
      'add-login',
      '--item',
      'V2',
      '--observer',
      'agent',
      '--operation',
      '打开真实登录页，提交正确与错误凭据并记录可见结果。',
      '--result',
      'passed',
      '--json',
      ...args,
    ],
    options,
  );
}

function observeFor(project, item, extraArgs = [], options = {}) {
  return project.run(
    [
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
    ],
    options,
  );
}

function verifyItem(project, item, options = {}) {
  return project.run(['verify', '--change', 'add-login', '--item', item, '--json'], options);
}

function reviewText({
  verdict = '通过',
  verification = '- V1：当前通过；证据：E1（执行记录，退出码 0）。',
  external = '无。',
  includeExternal = true,
  blockers,
  basis = '逐条核对 REQ-AUTH-001 与验收场景：登录页接受邮箱与密码，输入正确时进入工作台；无漏实现、无偏离、无未要求行为。',
} = {}) {
  const resolvedBlockers =
    blockers === undefined
      ? verdict === '通过'
        ? '无'
        : '1. 必需的外部验收尚未取得当前证据，需要补齐环境并实际观察后复审。'
      : blockers;
  const numberedBlockers =
    resolvedBlockers.trim() === '无'
      ? resolvedBlockers
      : resolvedBlockers
          .split('\n')
          .map((line, index) =>
            line.replace(/^\s*(?:\d+[.)]|[-*+])\s+/u, `- B${index + 1}：`),
          )
          .join('\n');
  const lines = [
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
    basis,
    '',
    '## 质量轴',
    '',
    '检查项目原则、可读性、复杂度、边界条件、错误处理、安全与测试质量，未发现阻塞项。',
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
    verification,
    '',
  ];
  if (includeExternal) {
    lines.push('## 外部与观察验收', '', external, '');
  }
  lines.push(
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
  );
  return lines.join('\n');
}

function writeReview(project, text) {
  project.write('acu/changes/add-login/review.md', text);
}

function codesOf(result) {
  const payload = JSON.parse(result.stdout);
  return (payload.issues ?? []).map((issue) => issue.code);
}

describe('外部验收任务与环境前提', () => {
  it('外部验证项必须关联独立的外部验收任务，普通任务不能藏外部验收', () => {
    const invalid = createProject({
      tasks: tasksDocument({
        tasks: taskBlock({ id: 'T1', status: 'x' }),
        items: [
          verificationItem({
            id: 'V1',
            title: '登录表单自动校验',
            tasks: 'T1',
          }),
          verificationItem({
            id: 'V2',
            title: '真实浏览器中的登录体验',
            evidence: '观察证据',
            command: null,
            tasks: 'T1',
            extraFields: [
              '- 环境：外部',
              '- 环境前提：存在可用的真实浏览器',
              '- 观察方式：打开真实登录页并记录可见结果。',
            ],
          }),
        ],
      }),
    });
    try {
      const result = invalid.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, `外部验收不能藏在普通实现任务里：${result.stdout}`);
      const issues = JSON.parse(result.stdout).issues;
      const issue = issues.find(
        (candidate) => candidate.code === 'verification.external-task-required',
      );
      assert.ok(issue, result.stdout);
      assert.equal(issue.file, 'acu/changes/add-login/tasks.md');
      assert.match(issue.message, /V2/);
      assert.match(issue.message, /T1/);
      assert.match(issue.message, /环境：外部/);
    } finally {
      invalid.cleanup();
    }

    const orphan = createProject({
      tasks: tasksDocument({
        tasks:
          taskBlock({ id: 'T1', status: 'x' }) +
          taskBlock({
            id: 'T2',
            status: ' ',
            description: '在真实浏览器中验收',
            dependencies: 'T1',
            environment: '外部',
          }),
        items: [verificationItem({ id: 'V1', title: '登录表单自动校验', tasks: 'T1' })],
      }),
    });
    try {
      const result = orphan.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1);
      assert.ok(codesOf(result).includes('task.external-without-acceptance'), result.stdout);
    } finally {
      orphan.cleanup();
    }

    const badEnvironment = createProject({
      tasks: tasksDocument({
        tasks: taskBlock({ id: 'T1', status: 'x', environment: '远处' }),
      }),
    });
    try {
      const result = badEnvironment.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1);
      assert.ok(codesOf(result).includes('task.invalid-environment'), result.stdout);
    } finally {
      badEnvironment.cleanup();
    }

    const valid = createProject({ tasks: externalTasks() });
    try {
      const verified = verifyItem(valid, 'V1');
      assert.equal(verified.status, 0, verified.stdout);
      const before = valid.snapshot();
      const result = valid.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 0, `独立外部验收任务应通过校验：${result.stdout}${result.stderr}`);
      assert.deepEqual(JSON.parse(result.stdout), { version: 1, ok: true, issues: [] });
      assert.deepEqual(valid.snapshot(), before, 'validate 不得改写任务清单');
    } finally {
      valid.cleanup();
    }
  });

  it('环境变量前提只解析变量名；未写名称或非法用户确认取值被拒绝', () => {
    const nameless = createProject({
      tasks: externalTasks({ prerequisites: ['- 环境前提：环境变量 待用户提供'] }),
    });
    try {
      const result = nameless.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1);
      const issue = JSON.parse(result.stdout).issues.find(
        (candidate) => candidate.code === 'verification.invalid-environment-variable',
      );
      assert.ok(issue, result.stdout);
      assert.match(issue.message, /环境变量/);
      assert.match(issue.message, /名称/);
    } finally {
      nameless.cleanup();
    }

    const badConfirmation = createProject({
      tasks: tasksDocument({
        items: [
          verificationItem({
            evidence: '观察证据',
            command: null,
            extraFields: [
              '- 观察方式：打开真实登录页并记录可见结果。',
              '- 需要用户确认：也许',
            ],
          }),
        ],
      }),
    });
    try {
      const result = badConfirmation.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1);
      assert.ok(
        codesOf(result).includes('verification.invalid-user-confirmation'),
        result.stdout,
      );
    } finally {
      badConfirmation.cleanup();
    }

    const project = createProject({ tasks: externalTasks() });
    try {
      const secret = 'SENSITIVE_VALUE_0b7c2d_not_for_records';
      const { result, state } = runVerification(project, {
        env: {
          ACU_E2E_BROWSER_URL: secret,
        },
      });
      assert.equal(state.ok, true, result.stdout);
      const item = itemOf(state, 'V2');
      assert.deepEqual(item.prerequisites[0].envVariables, ['ACU_E2E_BROWSER_URL']);
      assert.equal(item.prerequisites[0].status, 'satisfied');
      assert.equal(item.prerequisites[1].status, 'unknown');
      assert.equal(item.prerequisiteStatus, 'unknown');
      assert.equal(result.stdout.includes(secret), false, '状态不得输出环境变量值');
    } finally {
      project.cleanup();
    }
  });

  it('缺少环境变量时状态说明外部前提缺失、保持未运行并给出具体阻断', () => {
    const project = createProject({ tasks: externalTasks() });
    try {
      assert.equal(verifyItem(project, 'V1').status, 0);
      const { result, state } = runVerification(project, {
        env: { ACU_E2E_BROWSER_URL: '' },
      });
      assert.equal(result.status, 1, '存在未运行的外部验收必须形成验证阻断');
      assert.equal(result.stderr, '');
      const item = itemOf(state, 'V2');
      assert.equal(item.environment, 'external');
      assert.equal(item.status, 'not-run');
      assert.equal(item.currentEvidence, null);
      assert.deepEqual(item.evidenceHistory, []);
      assert.equal(item.requiresUserConfirmation, false);
      assert.equal(item.prerequisiteStatus, 'missing');
      assert.deepEqual(item.prerequisites, [
        {
          text: '环境变量 ACU_E2E_BROWSER_URL 指向真实浏览器入口',
          envVariables: ['ACU_E2E_BROWSER_URL'],
          status: 'missing',
          missing: ['ACU_E2E_BROWSER_URL'],
        },
        {
          text: '存在可用的真实浏览器',
          envVariables: [],
          status: 'unknown',
          missing: [],
        },
      ]);
      assert.equal(state.currentlyVerified, false);
      const block = state.verificationBlocks.find(
        (candidate) =>
          candidate.code === 'verification.prerequisites-missing' &&
          candidate.verificationItem === 'V2',
      );
      assert.ok(block, result.stdout);
      assert.deepEqual(block.tasks, ['T2']);
      assert.deepEqual(block.requirements, [REQUIRED]);
      assert.match(block.message, /ACU_E2E_BROWSER_URL/);
      assert.match(block.message, /未运行/);
      const human = project.run(['verification', '--change', 'add-login'], {
        env: { ACU_E2E_BROWSER_URL: '' },
      });
      assert.equal(human.status, 1);
      assert.match(human.stdout, /ACU_E2E_BROWSER_URL/);
      assert.match(human.stdout, /V2[^\n]*未运行/);

      const blockedBefore = project.snapshot();
      const rejected = runObserve(project, [], { env: { ACU_E2E_BROWSER_URL: '' } });
      assert.equal(rejected.status, 1, '外部前提缺失时观察入口必须拒绝');
      assert.equal(rejected.stderr, '');
      const rejectedJson = JSON.parse(rejected.stdout);
      assert.equal(rejectedJson.ok, false);
      assert.equal(rejectedJson.code, 'verification.prerequisites-missing');
      assert.match(rejectedJson.message, /ACU_E2E_BROWSER_URL/);
      assert.deepEqual(project.snapshot(), blockedBefore, '被拒绝的观察不得写入任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('环境补齐后代理实际观察成为观察证据，观察证据不能被执行记录冒充', () => {
    const project = createProject({ tasks: externalTasks() });
    try {
      assert.equal(verifyItem(project, 'V1').status, 0);
      const blocked = runObserve(project, [], { env: { ACU_E2E_BROWSER_URL: '' } });
      assert.equal(blocked.status, 1);
      assert.equal(JSON.parse(blocked.stdout).code, 'verification.prerequisites-missing');

      const stillNotExecutable = verifyItem(project, 'V2', {
        env: { ACU_E2E_BROWSER_URL: 'https://e2e.invalid/browser' },
      });
      assert.equal(stillNotExecutable.status, 1);
      assert.equal(
        JSON.parse(stillNotExecutable.stdout).code,
        'verification.item-not-executable',
        '只接受观察证据的验证项不能由执行记录满足',
      );

      const secret = 'SECRET_URL_VALUE_91ad';
      const before = project.snapshot();
      const observed = runObserve(project, [], {
        env: { ACU_E2E_BROWSER_URL: secret },
      });
      assert.equal(observed.status, 0, `真实观察应通过：${observed.stdout}${observed.stderr}`);
      assert.equal(observed.stderr, '');
      assert.equal(observed.stdout.includes(secret), false, '观察记录输出不得泄露环境变量值');
      const output = JSON.parse(observed.stdout);
      assert.equal(output.version, 1);
      assert.equal(output.ok, true);
      assert.equal(output.changeId, 'add-login');
      assert.equal(output.verificationItem, 'V2');
      assert.equal(output.outcome, 'passed');
      const record = output.evidence;
      assert.equal(record.version, 1);
      assert.equal(record.id, 'O1');
      assert.equal(record.kind, 'observation-evidence');
      assert.equal(record.verificationItem, 'V2');
      assert.equal(record.observer, 'agent');
      assert.equal(
        record.operation,
        '打开真实登录页，提交正确与错误凭据并记录可见结果。',
      );
      assert.equal(record.outcome, 'passed');
      assert.ok(!Number.isNaN(Date.parse(record.observedAt)));
      assert.ok(!Number.isNaN(Date.parse(record.recordedAt)));
      assert.equal(record.userConfirmed, false);
      assert.equal(record.confirmedAt, null);
      assert.deepEqual(record.attachments, []);
      assert.match(record.inputFingerprint, /^[a-f0-9]{64}$/u);
      assert.equal(record.inputFingerprintVersion, 1);

      const recordFile = 'acu/changes/add-login/evidence/observations/O1.json';
      assert.equal(project.exists(recordFile), true);
      assert.deepEqual(JSON.parse(project.read(recordFile)), record);
      assert.equal(project.read(recordFile).includes(secret), false, '观察记录不得保存环境变量值');
      const after = project.snapshot();
      for (const [path, content] of Object.entries(before)) {
        assert.equal(after[path], content, `observe 不应改写既有文件 ${path}`);
      }
      assert.deepEqual(
        Object.keys(after)
          .filter((path) => !path.endsWith('/') && !(path in before))
          .sort(),
        [recordFile, `acu/changes/add-login/evidence/slots/${record.id}`].sort(),
        'observe 只应新增一份观察记录及其持久编号预留，不保存环境变量值',
      );

      const { result, state } = runVerification(project, {
        env: { ACU_E2E_BROWSER_URL: secret },
      });
      assert.equal(result.status, 0, `全部证据成立后不应有阻断：${result.stdout}`);
      assert.equal(result.stderr, '');
      assert.equal(result.stdout.includes(secret), false);
      assert.equal(state.currentlyVerified, true);
      assert.deepEqual(state.verificationBlocks, []);
      const item = itemOf(state, 'V2');
      assert.equal(item.status, 'passed');
      assert.equal(item.currentEvidence, 'O1');
      assert.deepEqual(item.evidenceHistory, ['O1']);
      assert.equal(item.prerequisiteStatus, 'satisfied');
      assert.deepEqual(
        item.prerequisites.map((entry) => entry.status),
        ['satisfied', 'satisfied'],
      );
      const evidence = evidenceOf(state, 'O1');
      assert.equal(evidence.kind, 'observation-evidence');
      assert.equal(evidence.observer, 'agent');
      assert.equal(evidence.operation, record.operation);
      assert.equal(evidence.outcome, 'passed');
      assert.equal(evidence.observedAt, record.observedAt);
      assert.equal(evidence.recordedAt, record.recordedAt);
      assert.equal(evidence.userConfirmed, false);
      assert.equal(evidence.confirmedAt, null);
      assert.equal(evidence.applicable, true);
      assert.equal(evidence.current, true);
      assert.deepEqual(evidence.attachments, []);

      const human = project.run(['verification', '--change', 'add-login'], {
        env: { ACU_E2E_BROWSER_URL: secret },
      });
      assert.equal(human.status, 0, human.stderr);
      assert.match(human.stdout, /O1 V2 通过（代理观察/);
      assert.match(human.stdout, /V2[^\n]*当前通过/);
    } finally {
      project.cleanup();
    }
  });

  it('工具驱动的外部执行走真实执行记录；环境缺失时桩命令不会被启动', () => {
    const tasks = tasksDocument({
      tasks:
        taskBlock({ id: 'T1', status: 'x', description: '实现登录表单的校验与提示' }) +
        taskBlock({
          id: 'T2',
          status: ' ',
          description: '在真实 DSH 运行时中自动冒烟',
          dependencies: 'T1',
          environment: '外部',
          verification: '补齐环境后通过 `acu verify` 运行真实外部命令。',
        }),
      items: [
        verificationItem({ id: 'V1', title: '登录表单自动校验', tasks: 'T1' }),
        verificationItem({
          id: 'V2',
          title: '真实 DSH 运行时中的自动冒烟',
          criteria: '真实外部命令退出码为 0。',
          tasks: 'T2',
          extraFields: [
            '- 环境：外部',
            '- 环境前提：环境变量 ACU_DSH_TOKEN 可用',
            '- 环境前提：存在可访问的真实 DSH 运行时',
          ],
        }),
      ],
    });
    const project = createProject({ tasks });
    try {
      assert.equal(verifyItem(project, 'V1').status, 0);
      const before = project.snapshot();
      const missing = verifyItem(project, 'V2', { env: { ACU_DSH_TOKEN: '' } });
      assert.equal(missing.status, 1, '环境缺失时不能运行桩命令并记成通过');
      assert.equal(missing.stderr, '');
      const missingJson = JSON.parse(missing.stdout);
      assert.equal(missingJson.ok, false);
      assert.equal(missingJson.code, 'verification.prerequisites-missing');
      assert.match(missingJson.message, /ACU_DSH_TOKEN/);
      assert.deepEqual(project.snapshot(), before, '被拒绝的外部执行不得写入任何记录');

      const secret = 'DSH_TOKEN_SECRET_42f1';
      const executed = verifyItem(project, 'V2', {
        env: { ACU_DSH_TOKEN: secret },
      });
      assert.equal(executed.status, 0, `环境补齐后真实执行应通过：${executed.stdout}`);
      assert.equal(executed.stdout.includes(secret), false);
      const output = JSON.parse(executed.stdout);
      const record = output.evidence;
      assert.equal(record.id, 'E2');
      assert.equal(record.kind, 'execution-record');
      assert.equal(record.verificationItem, 'V2');
      assert.equal(record.command, SUCCESS_COMMAND);
      assert.equal(record.exitCode, 0);
      assert.equal(
        project.read(`acu/changes/add-login/evidence/executions/${record.id}.json`).includes(secret),
        false,
      );

      const { result, state } = runVerification(project, {
        env: { ACU_DSH_TOKEN: secret },
      });
      assert.equal(result.status, 0, result.stdout);
      assert.equal(result.stdout.includes(secret), false);
      assert.equal(state.currentlyVerified, true);
      const item = itemOf(state, 'V2');
      assert.equal(item.status, 'passed');
      assert.equal(item.currentEvidence, record.id);
      assert.equal(item.prerequisiteStatus, 'satisfied');
      const evidence = evidenceOf(state, record.id);
      assert.equal(evidence.kind, 'execution-record');
      assert.equal(evidence.command, SUCCESS_COMMAND);
      assert.equal(evidence.exitCode, 0);
      assert.equal(evidence.applicable, true);
      assert.equal(evidence.current, true);
      assert.equal('observer' in evidence, false, '外部工具执行不得被标成人工观察');
    } finally {
      project.cleanup();
    }
  });

  it('主观或业务签收必须由用户明确确认；代理观察与用户观察明确区分', () => {
    const project = createProject({ tasks: externalTasks({ requiresConfirmation: true }) });
    try {
      assert.equal(verifyItem(project, 'V1').status, 0);
      const env = { ACU_E2E_BROWSER_URL: 'https://e2e.invalid/experience' };
      const agent = runObserve(project, [], { env });
      assert.equal(agent.status, 0, agent.stdout);
      const agentRecord = JSON.parse(agent.stdout).evidence;
      assert.equal(agentRecord.id, 'O1');
      assert.equal(agentRecord.observer, 'agent');
      assert.equal(agentRecord.userConfirmed, false);

      const pending = runVerification(project, { env });
      assert.equal(pending.result.status, 1, '未经用户确认的签收不能算当前通过');
      const pendingItem = itemOf(pending.state, 'V2');
      assert.equal(pendingItem.status, 'not-run');
      assert.equal(pendingItem.currentEvidence, null);
      assert.deepEqual(pendingItem.evidenceHistory, ['O1']);
      assert.equal(pendingItem.requiresUserConfirmation, true);
      const confirmationBlock = pending.state.verificationBlocks.find(
        (candidate) =>
          candidate.code === 'verification.confirmation-required' &&
          candidate.verificationItem === 'V2',
      );
      assert.ok(confirmationBlock, pending.result.stdout);
      assert.match(confirmationBlock.message, /用户/);
      assert.match(confirmationBlock.message, /O1/);
      const pendingEvidence = evidenceOf(pending.state, 'O1');
      assert.equal(pendingEvidence.observer, 'agent');
      assert.equal(pendingEvidence.userConfirmed, false);
      assert.equal(pendingEvidence.applicable, true);
      assert.equal(pendingEvidence.current, false);

      const firstRecordFile = 'acu/changes/add-login/evidence/observations/O1.json';
      const firstRecordText = project.read(firstRecordFile);
      const userObserved = project.run(
        [
          'observe',
          '--change',
          'add-login',
          '--item',
          'V2',
          '--observer',
          'user',
          '--operation',
          '用户亲自打开真实登录页，提交正确与错误凭据并签收结果。',
          '--result',
          'passed',
          '--confirm',
          '--json',
        ],
        { env },
      );
      assert.equal(userObserved.status, 0, userObserved.stdout);
      const userRecord = JSON.parse(userObserved.stdout).evidence;
      assert.equal(userRecord.id, 'O2');
      assert.equal(userRecord.observer, 'user');
      assert.equal(userRecord.userConfirmed, true);
      assert.ok(!Number.isNaN(Date.parse(userRecord.confirmedAt)));
      assert.equal(project.read(firstRecordFile), firstRecordText, '旧观察记录不得被改写');

      const passed = runVerification(project, { env });
      assert.equal(passed.result.status, 0, passed.result.stdout);
      assert.equal(passed.state.currentlyVerified, true);
      assert.deepEqual(passed.state.verificationBlocks, []);
      const item = itemOf(passed.state, 'V2');
      assert.equal(item.status, 'passed');
      assert.equal(item.currentEvidence, 'O2');
      assert.deepEqual(item.evidenceHistory, ['O1', 'O2']);
      assert.equal(evidenceOf(passed.state, 'O1').current, false);
      assert.equal(evidenceOf(passed.state, 'O2').current, true);
      assert.equal(evidenceOf(passed.state, 'O2').observer, 'user');
      assert.equal(evidenceOf(passed.state, 'O2').userConfirmed, true);

      const human = project.run(['verification', '--change', 'add-login'], { env });
      assert.equal(human.status, 0, human.stderr);
      assert.match(human.stdout, /O2 V2 通过（用户观察，用户已确认）/);
    } finally {
      project.cleanup();
    }
  });

  it('观察证据通过显式附件保存，时间与附件可核对，输入变化后过期并保留历史', () => {
    const project = createProject({
      tasks: externalTasks(),
      files: { 'artifacts/browser-result.txt': '真实浏览器可见结果：登录成功\n' },
    });
    try {
      assert.equal(verifyItem(project, 'V1').status, 0);
      const env = { ACU_E2E_BROWSER_URL: 'https://e2e.invalid/browser' };
      const at = '2026-12-25T10:30:00.000Z';
      const observed = runObserve(
        project,
        ['--at', at, '--attach', 'artifacts/browser-result.txt'],
        { env },
      );
      assert.equal(observed.status, 0, observed.stdout);
      const record = JSON.parse(observed.stdout).evidence;
      assert.equal(record.observedAt, at);
      assert.equal(record.attachments.length, 1);
      const attachment = record.attachments[0];
      assert.equal(attachment.name, 'browser-result.txt');
      assert.equal(
        attachment.storedAs,
        `evidence/attachments/${record.id}/browser-result.txt`,
      );
      assert.equal(
        attachment.bytes,
        Buffer.byteLength('真实浏览器可见结果：登录成功\n', 'utf8'),
      );
      assert.equal(
        project.read(`acu/changes/add-login/${attachment.storedAs}`),
        '真实浏览器可见结果：登录成功\n',
      );
      assert.equal(
        project.exists('acu/changes/add-login/evidence/observations/O1.json'),
        true,
      );
      const recordText = project.read(
        'acu/changes/add-login/evidence/observations/O1.json',
      );
      const state = runVerification(project, { env }).state;
      assert.deepEqual(evidenceOf(state, 'O1').attachments, [attachment]);

      const invalidTime = runObserve(project, ['--at', 'not-a-date'], { env });
      assert.equal(invalidTime.status, 1);
      assert.equal(JSON.parse(invalidTime.stdout).code, 'observation.invalid-time');
      assert.equal(project.exists('acu/changes/add-login/evidence/observations/O2.json'), false);

      project.write('src/app.js', 'export const login = () => true;\n');
      const stale = runVerification(project, { env });
      assert.equal(stale.result.status, 1);
      const staleItem = itemOf(stale.state, 'V2');
      assert.equal(staleItem.status, 'stale');
      assert.equal(staleItem.currentEvidence, null);
      assert.deepEqual(staleItem.evidenceHistory, ['O1']);
      const staleBlock = stale.state.verificationBlocks.find(
        (candidate) => candidate.verificationItem === 'V2',
      );
      assert.equal(staleBlock.code, 'verification.stale');
      assert.equal(evidenceOf(stale.state, 'O1').applicable, false);
      assert.equal(evidenceOf(stale.state, 'O1').current, false);
      assert.equal(
        project.read('acu/changes/add-login/evidence/observations/O1.json'),
        recordText,
        '过期不得改写旧观察记录',
      );

      assert.equal(verifyItem(project, 'V1').status, 0, '输入变化后 V1 也需要重新真实执行');
      const again = runObserve(project, [], { env });
      assert.equal(again.status, 0, again.stdout);
      assert.equal(JSON.parse(again.stdout).evidence.id, 'O2');
      const passed = runVerification(project, { env });
      assert.equal(passed.result.status, 0, passed.result.stdout);
      assert.equal(itemOf(passed.state, 'V2').currentEvidence, 'O2');
      assert.deepEqual(itemOf(passed.state, 'V2').evidenceHistory, ['O1', 'O2']);
    } finally {
      project.cleanup();
    }
  });

  it('observe 的用法错误、无效引用与未知验证项不写文件', () => {
    const project = createProject({ tasks: externalTasks() });
    try {
      const before = project.snapshot();
      const missingObserver = project.run([
        'observe',
        '--change',
        'add-login',
        '--item',
        'V2',
        '--operation',
        '打开真实登录页',
        '--result',
        'passed',
        '--json',
      ]);
      assert.equal(missingObserver.status, 2);
      assert.equal(missingObserver.stdout, '');
      assert.match(missingObserver.stderr, /--observer/);
      const badObserver = project.run([
        'observe',
        '--change',
        'add-login',
        '--item',
        'V2',
        '--observer',
        'robot',
        '--operation',
        '打开真实登录页',
        '--result',
        'passed',
      ]);
      assert.equal(badObserver.status, 2);
      assert.match(badObserver.stderr, /agent/);
      const badResult = project.run([
        'observe',
        '--change',
        'add-login',
        '--item',
        'V2',
        '--observer',
        'agent',
        '--operation',
        '打开真实登录页',
        '--result',
        'maybe',
      ]);
      assert.equal(badResult.status, 2);
      assert.match(badResult.stderr, /passed/);

      const invalidItem = observeFor(project, 'V01');
      assert.equal(invalidItem.status, 1);
      assert.equal(JSON.parse(invalidItem.stdout).code, 'verification.invalid-item-id');
      const unknownItem = observeFor(project, 'V9');
      assert.equal(unknownItem.status, 1);
      assert.equal(JSON.parse(unknownItem.stdout).code, 'verification.item-not-found');
      const executionOnly = observeFor(project, 'V1');
      assert.equal(executionOnly.status, 1);
      assert.equal(JSON.parse(executionOnly.stdout).code, 'verification.item-not-observable');
      const missingChange = project.run([
        'observe',
        '--change',
        'missing-change',
        '--item',
        'V2',
        '--observer',
        'agent',
        '--operation',
        '打开真实登录页',
        '--result',
        'passed',
        '--json',
      ]);
      assert.equal(missingChange.status, 1);
      assert.equal(JSON.parse(missingChange.stdout).code, 'change.not-found');
      const unknownOption = project.run([
        'observe',
        '--change',
        'add-login',
        '--item',
        'V2',
        '--observer',
        'agent',
        '--operation',
        '打开真实登录页',
        '--result',
        'passed',
        '--unknown',
      ]);
      assert.equal(unknownOption.status, 2);
      assert.deepEqual(project.snapshot(), before, '被拒绝的 observe 不得写任何文件');

      const help = project.run(['--help']);
      assert.equal(help.status, 0);
      assert.match(help.stdout, /^\s+observe\s+[^\n]*[\u4e00-\u9fff]/m);
      assert.match(help.stdout, /acu observe --change <change-id> --item <V#>/);
    } finally {
      project.cleanup();
    }
  });
});

describe('审核与外部验收', () => {
  async function readyProject() {
    const project = createProject({ tasks: externalTasks({ externalTaskStatus: 'x' }) });
    const verified = verifyItem(project, 'V1');
    assert.equal(verified.status, 0, verified.stdout);
    return project;
  }

  it('审核缺少外部与观察验收章节时拒绝；如实阻塞未运行的外部验收可以通过校验', async () => {
    const project = await readyProject();
    try {
      writeReview(
        project,
        reviewText({
          verdict: '阻塞',
          verification: '- V1：当前通过；证据：E1（执行记录，退出码 0）。\n- V2：未运行，尚无真实观察证据。',
          includeExternal: false,
        }),
      );
      const missingSection = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(missingSection.status, 1);
      const issues = JSON.parse(missingSection.stdout).issues;
      assert.ok(
        issues.some(
          (issue) =>
            issue.code === 'review.missing-section' && issue.message.includes('外部与观察验收'),
        ),
        missingSection.stdout,
      );

      // 外部验收尚未开始：任务还不能保持已完成的勾选状态。
      project.write(
        'acu/changes/add-login/tasks.md',
        externalTasks({ externalTaskStatus: ' ' }),
      );
      writeReview(
        project,
        reviewText({
          verdict: '阻塞',
          verification: '- V1：当前通过；证据：E1（执行记录，退出码 0）。\n- V2：未运行，尚无真实观察证据。',
          external:
            '- V2：未运行；外部前提缺失：环境变量 ACU_E2E_BROWSER_URL 未设置；存在可用的真实浏览器尚未确认。',
        }),
      );
      const honest = project.run(['validate', '--change', 'add-login', '--json'], {
        env: { ACU_E2E_BROWSER_URL: '' },
      });
      assert.equal(honest.status, 0, `如实记录未运行并阻塞应通过校验：${honest.stdout}${honest.stderr}`);

      writeReview(
        project,
        reviewText({
          verdict: '通过',
          verification: '- V1：当前通过；证据：E1（执行记录，退出码 0）。\n- V2：当前通过；证据：O1（观察记录，代理观察）。',
          external: '- V2：当前通过；证据：O1（代理观察）；外部前提已满足。',
          blockers: '无',
        }),
      );
      const forged = project.run(['validate', '--change', 'add-login', '--json'], {
        env: { ACU_E2E_BROWSER_URL: '' },
      });
      assert.equal(forged.status, 1, '未运行的外部验收不能写成当前通过');
      const forgedIssues = JSON.parse(forged.stdout).issues;
      for (const code of [
        'review.unknown-evidence',
        'review.verification-status-mismatch',
        'review.external-status-mismatch',
        'review.verification-blocked',
      ]) {
        assert.ok(
          forgedIssues.some((issue) => issue.code === code),
          `应报告 ${code}：${forged.stdout}`,
        );
      }
      assert.ok(
        forgedIssues.some(
          (issue) =>
            issue.code === 'review.external-prerequisite-gap' &&
            issue.message.includes('ACU_E2E_BROWSER_URL'),
        ),
        forged.stdout,
      );
    } finally {
      project.cleanup();
    }
  });

  it('补齐环境并观察后，逐项核对观察者与证据的审核通过并可归档', async () => {
    const project = await readyProject();
    try {
      const env = { ACU_E2E_BROWSER_URL: 'https://e2e.invalid/browser' };
      const observed = runObserve(project, [], { env });
      assert.equal(observed.status, 0, observed.stdout);

      writeReview(
        project,
        reviewText({
          verdict: '通过',
          verification:
            '- V1：当前通过；证据：E1（执行记录，退出码 0）。\n- V2：当前通过；证据：O1（观察记录，代理观察）。',
          external: '- V2：当前通过；证据：O1（代理观察）；环境前提已满足：ACU_E2E_BROWSER_URL 已设置，真实浏览器已由实际观察确认。',
        }),
      );
      const wrongObserver = project.read('acu/changes/add-login/review.md').replace(
        '- V2：当前通过；证据：O1（代理观察）；环境前提已满足',
        '- V2：当前通过；证据：O1（用户观察）；环境前提已满足',
      );
      writeReview(project, wrongObserver);
      const mismatch = project.run(['validate', '--change', 'add-login', '--json'], { env });
      assert.equal(mismatch.status, 1, '代理观察不能写成用户观察');
      assert.ok(
        JSON.parse(mismatch.stdout).issues.some(
          (issue) => issue.code === 'review.observation-observer-mismatch',
        ),
        mismatch.stdout,
      );

      writeReview(
        project,
        reviewText({
          verdict: '通过',
          verification:
            '- V1：当前通过；证据：E1（执行记录，退出码 0）。\n- V2：当前通过；证据：O1（观察记录，代理观察）。',
          external: '- V2：当前通过；证据：O1（代理观察）；环境前提已满足：ACU_E2E_BROWSER_URL 已设置，真实浏览器已由实际观察确认。',
        }),
      );
      const valid = project.run(['validate', '--change', 'add-login', '--json'], { env });
      assert.equal(valid.status, 0, `审核应通过：${valid.stdout}${valid.stderr}`);
      assert.deepEqual(JSON.parse(valid.stdout), { version: 1, ok: true, issues: [] });

      const archived = project.run(['archive', 'add-login', '--json'], { env });
      assert.equal(archived.status, 0, `完整外部证据应允许归档：${archived.stdout}${archived.stderr}`);
      assert.equal(project.exists('acu/archive/add-login/evidence/observations/O1.json'), true);
      assert.equal(project.exists('acu/changes/add-login'), false);
    } finally {
      project.cleanup();
    }
  });

  it('风险接受、手写通过或伪造观察记录都不能替代外部验收；移除义务必须修改清单并重审', async () => {
    const project = await readyProject();
    try {
      const env = { ACU_E2E_BROWSER_URL: '' };
      writeReview(
        project,
        reviewText({
          verdict: '通过',
          verification: '- V1：当前通过；证据：E1（执行记录，退出码 0）。\n- V2：未运行，尚无真实观察证据。',
          external: '- V2：未运行；外部前提缺失：环境变量 ACU_E2E_BROWSER_URL 未设置。',
          blockers: '1. 风险接受：外部验收暂缓，由负责人接受剩余风险。',
        }),
      );
      const riskAccepted = project.run(['validate', '--change', 'add-login', '--json'], { env });
      assert.equal(riskAccepted.status, 1, '风险接受不能替代外部验收');
      const riskIssues = JSON.parse(riskAccepted.stdout).issues;
      assert.ok(riskIssues.some((issue) => issue.code === 'review.pass-with-blockers'));
      assert.ok(
        riskIssues.some(
          (issue) =>
            issue.code === 'review.verification-blocked' && /V2/.test(issue.message),
        ),
        riskAccepted.stdout,
      );
      const riskyArchive = project.run(['archive', 'add-login', '--json'], { env });
      assert.equal(riskyArchive.status, 1);
      assert.equal(project.exists('acu/changes/add-login'), true, '被拒绝的归档不得移除变更');

      const fakeRecord = {
        version: 1,
        id: 'O1',
        kind: 'observation-evidence',
        verificationItem: 'V2',
        observer: 'user',
        operation: '伪造的观察',
        outcome: 'passed',
        observedAt: '2026-12-25T10:00:00.000Z',
        recordedAt: '2026-12-25T10:00:00.000Z',
      };
      project.write(
        'acu/changes/add-login/evidence/observations/O1.json',
        `${JSON.stringify(fakeRecord, null, 2)}\n`,
      );
      writeReview(
        project,
        reviewText({
          verdict: '通过',
          verification: '- V1：当前通过；证据：E1（执行记录，退出码 0）。\n- V2：当前通过；证据：O1（观察记录，用户观察）。',
          external: '- V2：当前通过；证据：O1（用户观察）；环境前提已满足。',
          blockers: '无',
        }),
      );
      const forged = project.run(['validate', '--change', 'add-login', '--json'], { env });
      assert.equal(forged.status, 1, '结构不合法的观察记录不能作为证据');
      assert.ok(codesOf(forged).includes('evidence.invalid-record'), forged.stdout);

      project.write('acu/changes/add-login/evidence/observations/O1.json', '{}\n');
      const stillInvalid = project.run(['validate', '--change', 'add-login', '--json'], { env });
      assert.equal(stillInvalid.status, 1);
      assert.ok(codesOf(stillInvalid).includes('evidence.invalid-record'));
      rmSync(
        resolve(project.root, 'acu/changes/add-login/evidence/observations/O1.json'),
      );

      // 删除伪造记录，改回只做本地的 V1；旧的审核报告仍引用 V2 与 O1，必须被拒绝。
      project.write(
        'acu/changes/add-login/tasks.md',
        tasksDocument({
          tasks:
            taskBlock({ id: 'T1', status: 'x', description: '实现登录表单的校验与提示' }) +
            taskBlock({
              id: 'T2',
              status: 'x',
              description: '在真实浏览器中验收登录体验',
              dependencies: 'T1',
              environment: '外部',
            }),
          items: [verificationItem({ id: 'V1', title: '登录表单自动校验', tasks: 'T1' })],
        }),
      );
      // 外部任务仍存在且没有外部验证项：清单本身也有问题，审核不能悄悄变成通过。
      const removedItem = project.run(['validate', '--change', 'add-login', '--json'], { env });
      assert.equal(removedItem.status, 1);
      const removedIssues = JSON.parse(removedItem.stdout).issues;
      assert.ok(
        removedIssues.some(
          (issue) => issue.code === 'task.external-without-acceptance',
        ),
        `外部任务不能没有外部验收验证项：${removedItem.stdout}`,
      );

      project.write(
        'acu/changes/add-login/tasks.md',
        tasksDocument({
          tasks:
            taskBlock({ id: 'T1', status: 'x', description: '实现登录表单的校验与提示' }),
          items: [verificationItem({ id: 'V1', title: '登录表单自动校验', tasks: 'T1' })],
        }),
      );
      // 修改清单后旧审核仍列出 V2，校验拒绝；重写审核后义务才不再要求外部验收。
      const staleReview = project.run(['validate', '--change', 'add-login', '--json'], { env });
      assert.equal(staleReview.status, 1);
      assert.ok(
        JSON.parse(staleReview.stdout).issues.some(
          (issue) => issue.code === 'review.unknown-verification-item',
        ),
        staleReview.stdout,
      );

      writeReview(
        project,
        reviewText({
          verdict: '通过',
          verification: '- V1：当前通过；证据：E1（执行记录，退出码 0）。',
          external: '无。',
          blockers: '无',
        }),
      );
      const afterSpecChange = project.run(['validate', '--change', 'add-login', '--json'], { env });
      assert.equal(
        afterSpecChange.status,
        0,
        `只有清单（已确认规范）改动并重写审核后才不再要求外部验收：${afterSpecChange.stdout}`,
      );
    } finally {
      project.cleanup();
    }
  });
});
