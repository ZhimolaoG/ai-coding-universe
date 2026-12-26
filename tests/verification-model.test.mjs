import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const VALID_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证结构化验证项的示例项目。',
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

function taskBlock({
  id = 'T1',
  description = '建立登录表单的校验规则',
  status = ' ',
  requirements = 'REQ-AUTH-001',
  dependencies = '无',
  verification = '运行 npm test，并人工核对缺失字段时的提示。',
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
  command = 'node -e "process.exit(0)"',
  criteria = '运行 `npm test -- test/login.test.js`，退出码为 0，并核对缺少字段的提示。',
  tasks = 'T1',
  requirements = 'REQ-AUTH-001',
  extraFields = [],
  omitFields = [],
} = {}) {
  const fields = [
    ['证据方式', evidence],
    ...(evidence.includes('工具执行') ? [['命令', command]] : []),
    ['通过标准', criteria],
    ['关联任务', tasks],
    ['对应需求', requirements],
  ]
    .filter(([label]) => !omitFields.includes(label))
    .map(([label, value]) => `- ${label}：${value}`);
  return [
    `### ${id} ${title}`,
    '',
    ...fields,
    ...extraFields,
    '',
  ].join('\n');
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

function createVerificationProject({ tasks = tasksDocument(), delta = DELTA, main = {} } = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', VALID_CONFIG);
  project.write('acu/changes/add-login/proposal.md', PROPOSAL);
  project.write('acu/changes/add-login/specs/auth/spec.md', delta);
  for (const [capability, text] of Object.entries(main)) {
    project.write(`acu/specs/${capability}/spec.md`, text);
  }
  if (tasks !== null) {
    project.write('acu/changes/add-login/tasks.md', tasks);
  }
  return project;
}

function lineOf(text, needle, occurrence = 1) {
  const lines = text.split('\n');
  let seen = 0;
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].includes(needle)) {
      seen += 1;
      if (seen === occurrence) {
        return index + 1;
      }
    }
  }
  throw new Error(`找不到第 ${occurrence} 个包含「${needle}」的行`);
}

describe('acu validate：结构化验证项', () => {
  it('重复的验证项编号被拒绝，诊断定位到重复项并说明首次声明位置', () => {
    const tasks = tasksDocument({
      items: [
        verificationItem({ id: 'V1', title: '登录表单校验通过' }),
        verificationItem({ id: 'V1', title: '重复声明的验证项' }),
      ],
    });
    const project = createVerificationProject({ tasks });
    try {
      const result = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, `重复验证项编号应校验失败；stdout：${result.stdout}`);
      assert.equal(result.stderr, '');
      const parsed = JSON.parse(result.stdout);
      assert.equal(parsed.ok, false);
      const issue = parsed.issues.find((candidate) => candidate.code === 'verification.duplicate-id');
      assert.ok(issue, `应报告 verification.duplicate-id：${result.stdout}`);
      assert.equal(issue.changeId, 'add-login');
      assert.equal(issue.file, 'acu/changes/add-login/tasks.md');
      assert.equal(issue.line, lineOf(tasks, '### V1 重复声明的验证项'));
      assert.match(issue.message, /V1/);
      assert.match(issue.message, /重复/);
    } finally {
      project.cleanup();
    }
  });

  it('关联任务不存在或任务编号不合法时被拒绝，并定位到关联任务行', () => {
    const cases = [
      {
        value: 'T99',
        code: 'verification.unknown-task',
        detail: /T99/,
      },
      {
        value: 'T1x',
        code: 'verification.invalid-task-reference',
        detail: /T1x/,
      },
      {
        value: '无',
        code: 'verification.invalid-task-reference',
        detail: /无/,
      },
    ];
    for (const testCase of cases) {
      const tasks = tasksDocument({
        items: [verificationItem({ tasks: testCase.value })],
      });
      const project = createVerificationProject({ tasks });
      try {
        const result = project.run(['validate', '--change', 'add-login', '--json']);
        assert.equal(result.status, 1, `关联任务「${testCase.value}」应被拒绝；stdout：${result.stdout}`);
        assert.equal(result.stderr, '');
        const issue = JSON.parse(result.stdout).issues.find(
          (candidate) => candidate.code === testCase.code,
        );
        assert.ok(issue, `应报告 ${testCase.code}：${result.stdout}`);
        assert.equal(issue.file, 'acu/changes/add-login/tasks.md');
        assert.equal(issue.line, lineOf(tasks, '- 关联任务：'));
        assert.match(issue.message, /V1/);
        assert.match(issue.message, testCase.detail);
      } finally {
        project.cleanup();
      }
    }
  });

  it('引用不存在、已删除或格式错误的需求时被拒绝，并定位到对应需求行', () => {
    const referenceCases = [
      {
        value: 'REQ-AUTH-999',
        code: 'verification.unknown-requirement',
        detail: /REQ-AUTH-999/,
      },
      {
        value: 'REQ-auth-001',
        code: 'verification.invalid-requirement-reference',
        detail: /REQ-auth-001/,
      },
      {
        value: '无',
        code: 'verification.invalid-requirement-reference',
        detail: /无/,
      },
    ];
    for (const testCase of referenceCases) {
      const tasks = tasksDocument({
        items: [verificationItem({ requirements: testCase.value })],
      });
      const project = createVerificationProject({ tasks });
      try {
        const result = project.run(['validate', '--change', 'add-login', '--json']);
        assert.equal(result.status, 1, `需求引用「${testCase.value}」应被拒绝；stdout：${result.stdout}`);
        assert.equal(result.stderr, '');
        const issue = JSON.parse(result.stdout).issues.find(
          (candidate) => candidate.code === testCase.code,
        );
        assert.ok(issue, `应报告 ${testCase.code}：${result.stdout}`);
        assert.equal(issue.file, 'acu/changes/add-login/tasks.md');
        assert.equal(issue.line, lineOf(tasks, '- 对应需求：', 2));
        assert.match(issue.message, /V1/);
        assert.match(issue.message, testCase.detail);
      } finally {
        project.cleanup();
      }
    }

    const mainSpec = [
      '# 登录',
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
    const removalDelta = [
      '# 登录 规范增量',
      '',
      '## 新增需求',
      '',
      '### REQ-AUTH-002 登录失败提示',
      '',
      '登录失败时应该显示明确提示。',
      '',
      '#### 验收场景',
      '',
      '- 假如用户输入错误的密码，那么显示登录失败提示。',
      '',
      '## 删除需求',
      '',
      '### REQ-AUTH-001 登录入口',
      '',
    ].join('\n');
    const tasks = tasksDocument({
      tasks: taskBlock({ requirements: 'REQ-AUTH-002' }),
      items: [verificationItem({ requirements: 'REQ-AUTH-001' })],
    });
    const project = createVerificationProject({
      tasks,
      delta: removalDelta,
      main: { auth: mainSpec },
    });
    try {
      const result = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, `已删除需求不得被验证项引用；stdout：${result.stdout}`);
      assert.equal(result.stderr, '');
      const issue = JSON.parse(result.stdout).issues.find(
        (candidate) => candidate.code === 'verification.removed-requirement-reference',
      );
      assert.ok(issue, `应报告 verification.removed-requirement-reference：${result.stdout}`);
      assert.equal(issue.file, 'acu/changes/add-login/tasks.md');
      assert.equal(issue.line, lineOf(tasks, '- 对应需求：', 2));
      assert.match(issue.message, /V1/);
      assert.match(issue.message, /REQ-AUTH-001/);
      assert.match(issue.message, /删除/);
    } finally {
      project.cleanup();
    }
  });

  it('缺少必需字段、证据方式不合法或条件字段缺失时被拒绝，并可定位到条目或字段', () => {
    for (const label of ['证据方式', '通过标准', '关联任务', '对应需求']) {
      const tasks = tasksDocument({
        items: [verificationItem({ omitFields: [label] })],
      });
      const project = createVerificationProject({ tasks });
      try {
        const result = project.run(['validate', '--change', 'add-login', '--json']);
        assert.equal(result.status, 1, `缺少「${label}」的验证项应被拒绝；stdout：${result.stdout}`);
        assert.equal(result.stderr, '');
        const issue = JSON.parse(result.stdout).issues.find(
          (candidate) => candidate.code === 'verification.missing-field',
        );
        assert.ok(issue, `应报告 verification.missing-field：${result.stdout}`);
        assert.equal(issue.line, lineOf(tasks, '### V1 '));
        assert.match(issue.message, /V1/);
        assert.ok(issue.message.includes(label), issue.message);
      } finally {
        project.cleanup();
      }
    }

    const invalidValues = [
      {
        label: '证据方式',
        fields: ['- 证据方式：自动通过'],
        omitFields: ['证据方式'],
        code: 'verification.invalid-evidence-method',
        detail: /自动通过/,
      },
      {
        label: '证据方式',
        fields: ['- 证据方式：工具执行、工具执行'],
        omitFields: ['证据方式'],
        code: 'verification.duplicate-evidence-method',
        detail: /工具执行/,
      },
      {
        label: '环境',
        fields: ['- 环境：任何地方'],
        code: 'verification.invalid-environment',
        detail: /任何地方/,
      },
    ];
    for (const testCase of invalidValues) {
      const tasks = tasksDocument({
        items: [
          verificationItem({
            extraFields: testCase.fields,
            ...(testCase.omitFields === undefined ? {} : { omitFields: testCase.omitFields }),
          }),
        ],
      });
      const project = createVerificationProject({ tasks });
      try {
        const result = project.run(['validate', '--change', 'add-login', '--json']);
        assert.equal(result.status, 1, `字段「${testCase.label}」应被拒绝；stdout：${result.stdout}`);
        assert.equal(result.stderr, '');
        const issue = JSON.parse(result.stdout).issues.find(
          (candidate) => candidate.code === testCase.code,
        );
        assert.ok(issue, `应报告 ${testCase.code}：${result.stdout}`);
        assert.equal(issue.line, lineOf(tasks, testCase.fields[0]));
        assert.match(issue.message, /V1/);
        assert.match(issue.message, testCase.detail);
      } finally {
        project.cleanup();
      }
    }

    const observation = tasksDocument({
      items: [verificationItem({ evidence: '观察证据' })],
    });
    const observationProject = createVerificationProject({ tasks: observation });
    try {
      const result = observationProject.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1);
      const issue = JSON.parse(result.stdout).issues.find(
        (candidate) => candidate.code === 'verification.missing-observation-method',
      );
      assert.ok(issue, `观察证据必须声明观察方式：${result.stdout}`);
      assert.equal(issue.line, lineOf(observation, '### V1 '));
      assert.match(issue.message, /观察方式/);
    } finally {
      observationProject.cleanup();
    }

    const external = tasksDocument({
      items: [verificationItem({ extraFields: ['- 环境：外部'] })],
    });
    const externalProject = createVerificationProject({ tasks: external });
    try {
      const result = externalProject.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1);
      const issue = JSON.parse(result.stdout).issues.find(
        (candidate) => candidate.code === 'verification.missing-environment-prerequisites',
      );
      assert.ok(issue, `外部验收必须声明环境前提：${result.stdout}`);
      assert.equal(issue.line, lineOf(external, '- 环境：外部'));
      assert.match(issue.message, /环境前提/);
    } finally {
      externalProject.cleanup();
    }
  });

  it('无法解析的验证项结构被拒绝，诊断带文件与行号', () => {
    const cases = [
      {
        name: '重复字段',
        build: (base) => base.replace('- 证据方式：工具执行', '- 证据方式：工具执行\n- 证据方式：观察证据'),
        code: 'verification.duplicate-field',
        needle: '- 证据方式：观察证据',
      },
      {
        name: '未知字段',
        build: (base) =>
          base.replace('\n- 对应需求：', '\n- 备注：这不是允许的字段\n- 对应需求：'),
        code: 'verification.invalid-field',
        needle: '- 备注：',
      },
      {
        name: '条目中的普通文本',
        build: (base) =>
          base.replace('\n- 对应需求：', '\n这里是一段无法解析的说明。\n- 对应需求：'),
        code: 'verification.invalid-format',
        needle: '这里是一段无法解析的说明。',
      },
      {
        name: '不合法的验证项编号',
        build: (base) => base.replace('### V1 ', '### V01 '),
        code: 'verification.invalid-id',
        needle: '### V01 ',
      },
      {
        name: '缺少标题的验证项',
        build: (base) => base.replace('### V1 登录表单校验通过', '### V1'),
        code: 'verification.invalid-format',
        needle: '### V1',
      },
    ];
    for (const testCase of cases) {
      const tasks = testCase.build(tasksDocument());
      const project = createVerificationProject({ tasks });
      try {
        const result = project.run(['validate', '--change', 'add-login', '--json']);
        assert.equal(result.status, 1, `${testCase.name}应被拒绝；stdout：${result.stdout}`);
        assert.equal(result.stderr, '');
        const issue = JSON.parse(result.stdout).issues.find(
          (candidate) => candidate.code === testCase.code,
        );
        assert.ok(issue, `应报告 ${testCase.code}：${result.stdout}`);
        assert.equal(issue.file, 'acu/changes/add-login/tasks.md');
        assert.equal(issue.line, lineOf(tasks, testCase.needle));
        assert.match(issue.message, /验证项|字段|标题|编号/);
      } finally {
        project.cleanup();
      }
    }

    const duplicatedSection = `${tasksDocument()}\n## 验证项\n\n${verificationItem({ id: 'V2', title: '重复的验证项区' })}`;
    const duplicateProject = createVerificationProject({ tasks: duplicatedSection });
    try {
      const result = duplicateProject.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1);
      const issue = JSON.parse(result.stdout).issues.find(
        (candidate) => candidate.code === 'verification.duplicate-section',
      );
      assert.ok(issue, `重复的验证项区应被拒绝：${result.stdout}`);
      assert.equal(issue.line, lineOf(duplicatedSection, '## 验证项', 2));
    } finally {
      duplicateProject.cleanup();
    }

    const outsideSection = `${tasksDocument({ items: [] })}\n${verificationItem()}`;
    const outsideProject = createVerificationProject({ tasks: outsideSection });
    try {
      const result = outsideProject.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1);
      const issue = JSON.parse(result.stdout).issues.find(
        (candidate) => candidate.code === 'verification.invalid-location',
      );
      assert.ok(issue, `验证项必须写在「## 验证项」区内：${result.stdout}`);
      assert.equal(issue.line, lineOf(outsideSection, '### V1 '));
    } finally {
      outsideProject.cleanup();
    }

    const fieldWithoutItem = tasksDocument().replace(
      '## 验证项\n\n',
      '## 验证项\n\n- 证据方式：工具执行\n\n',
    );
    const noItemProject = createVerificationProject({ tasks: fieldWithoutItem });
    try {
      const result = noItemProject.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1);
      const issue = JSON.parse(result.stdout).issues.find(
        (candidate) => candidate.code === 'verification.invalid-format',
      );
      assert.ok(issue, `验证项字段必须写在条目下：${result.stdout}`);
      assert.equal(issue.line, lineOf(fieldWithoutItem, '- 证据方式：工具执行'));
    } finally {
      noItemProject.cleanup();
    }
  });

  it('合法的工具执行、观察证据、外部环境和多任务关联通过校验且不改动文件', () => {
    const tasks = tasksDocument({
      tasks:
        taskBlock({ id: 'T1' }) +
        taskBlock({
          id: 'T2',
          description: '在真实浏览器中确认登录成功与失败提示',
          dependencies: 'T1',
          environment: '外部',
        }),
      items: [
        verificationItem({ id: 'V1', title: '登录表单自动校验', tasks: 'T1' }),
        verificationItem({
          id: 'V2',
          title: '真实浏览器中的登录体验',
          evidence: '观察证据',
          tasks: 'T2',
          extraFields: [
            '- 环境：外部',
            '- 环境前提：存在可用的真实浏览器',
            '- 环境前提：用户提供测试账号',
            '- 观察方式：打开登录页，分别提交正确与错误凭据，记录可见结果。',
          ],
        }),
        verificationItem({
          id: 'V3',
          title: '真实运行时中的自动化冒烟',
          tasks: 'T2',
          extraFields: ['- 环境：外部', '- 环境前提：存在可访问的真实运行时'],
        }),
      ],
    });
    const project = createVerificationProject({ tasks });
    try {
      const before = project.snapshot();
      const result = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(result.status, 0, `合法验证项应通过；stdout：${result.stdout}`);
      assert.equal(result.stderr, '');
      assert.deepEqual(JSON.parse(result.stdout), { version: 1, ok: true, issues: [] });
      assert.deepEqual(project.snapshot(), before, 'validate 不得改写 tasks.md');
    } finally {
      project.cleanup();
    }
  });
});

describe('acu verification：只读验证状态', () => {
  it('输出版本化的任务完成、当前验证通过与未运行验证阻断，任务全部完成也不代表当前验证通过', () => {
    const passCriteria = '运行 `npm test -- test/login.test.js`，退出码为 0，并核对缺少字段的提示。';
    const observationMethod = '打开登录页，分别提交正确与错误凭据，观察可见结果。';
    const tasks = tasksDocument({
      tasks:
        taskBlock({ id: 'T1', status: 'x' }) +
        taskBlock({
          id: 'T2',
          description: '在真实浏览器中确认登录成功与失败提示',
          status: 'x',
          dependencies: 'T1',
          environment: '外部',
        }),
      items: [
        verificationItem({
          id: 'V1',
          title: '登录表单自动校验',
          criteria: passCriteria,
          tasks: 'T1',
        }),
        verificationItem({
          id: 'V2',
          title: '真实浏览器中的登录体验',
          evidence: '观察证据',
          criteria: passCriteria,
          tasks: 'T2',
          extraFields: [
            '- 环境：外部',
            '- 环境前提：存在可用的真实浏览器',
            '- 环境前提：用户提供测试账号',
            `- 观察方式：${observationMethod}`,
          ],
        }),
      ],
    });
    const project = createVerificationProject({ tasks });
    try {
      const before = project.snapshot();
      const result = project.run(['verification', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, `初始状态存在未运行验证阻断，退出码应为 1；stdout：${result.stdout} stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      const state = JSON.parse(result.stdout);

      assert.deepEqual(
        Object.keys(state).sort(),
        [
          'changeId',
          'currentlyVerified',
          'checkRegistration',
          'evidence',
          'migration',
          'ok',
          'review',
          'taskCompletion',
          'verificationBlocks',
          'verificationItems',
          'version',
        ].sort(),
      );
      assert.equal(state.version, 1);
      assert.equal(state.ok, true);
      assert.equal(state.changeId, 'add-login');
      assert.deepEqual(state.taskCompletion, {
        state: 'complete',
        completed: 2,
        total: 2,
        tasks: [
          { id: 'T1', completed: true, verificationItems: ['V1'] },
          { id: 'T2', completed: true, verificationItems: ['V2'] },
        ],
      });
      assert.equal(state.currentlyVerified, false);

      const expectedKeys = [
        'command',
        'currentEvidence',
        'environment',
        'environmentPrerequisites',
        'evidenceHistory',
        'hasAcceptedSuccess',
        'id',
        'observationMethod',
        'passCriteria',
        'prerequisiteStatus',
        'prerequisites',
        'requiredEvidence',
        'requiresUserConfirmation',
        'requirements',
        'status',
        'tasks',
        'title',
      ].sort();
      assert.equal(state.verificationItems.length, 2);
      assert.deepEqual(state.verificationItems[0], {
        id: 'V1',
        title: '登录表单自动校验',
        requiredEvidence: ['execution-record'],
        command: 'node -e "process.exit(0)"',
        passCriteria,
        tasks: ['T1'],
        requirements: ['REQ-AUTH-001'],
        environment: 'project',
        environmentPrerequisites: [],
        observationMethod: null,
        requiresUserConfirmation: false,
        prerequisites: [],
        prerequisiteStatus: 'none',
        status: 'not-run',
        currentEvidence: null,
        evidenceHistory: [],
        hasAcceptedSuccess: false,
      });
      assert.deepEqual(state.verificationItems[1], {
        id: 'V2',
        title: '真实浏览器中的登录体验',
        requiredEvidence: ['observation-evidence'],
        command: null,
        passCriteria,
        tasks: ['T2'],
        requirements: ['REQ-AUTH-001'],
        environment: 'external',
        environmentPrerequisites: ['存在可用的真实浏览器', '用户提供测试账号'],
        observationMethod,
        requiresUserConfirmation: false,
        prerequisites: [
          {
            text: '存在可用的真实浏览器',
            envVariables: [],
            status: 'unknown',
            missing: [],
          },
          {
            text: '用户提供测试账号',
            envVariables: [],
            status: 'unknown',
            missing: [],
          },
        ],
        prerequisiteStatus: 'unknown',
        status: 'not-run',
        currentEvidence: null,
        evidenceHistory: [],
        hasAcceptedSuccess: false,
      });
      for (const item of state.verificationItems) {
        assert.deepEqual(Object.keys(item).sort(), expectedKeys, '初始状态不得伪装已有证据或历史');
      }

      assert.deepEqual(
        state.verificationBlocks.map((block) => ({
          code: block.code,
          verificationItem: block.verificationItem,
          tasks: block.tasks,
          requirements: block.requirements,
        })),
        [
          {
            code: 'verification.not-run',
            verificationItem: 'V1',
            tasks: ['T1'],
            requirements: ['REQ-AUTH-001'],
          },
          {
            code: 'verification.not-run',
            verificationItem: 'V2',
            tasks: ['T2'],
            requirements: ['REQ-AUTH-001'],
          },
        ],
      );
      for (const block of state.verificationBlocks) {
        assert.match(block.message, /未运行/);
        assert.ok(block.message.includes(block.verificationItem), block.message);
      }
      assert.deepEqual(project.snapshot(), before, 'verification 不得写入任何文件');

      const human = project.run(['verification', '--change', 'add-login']);
      assert.equal(human.status, 1, '存在验证阻断时人类可读状态也以 1 退出');
      assert.equal(human.stderr, '');
      assert.match(human.stdout, /任务完成：已完成（2\/2）/);
      assert.match(human.stdout, /当前验证通过：否/);
      assert.match(human.stdout, /V1[^\n]*未运行/);
      assert.match(human.stdout, /验证阻断/);
      assert.deepEqual(project.snapshot(), before, '非 JSON 状态输出也必须只读');
    } finally {
      project.cleanup();
    }
  });

  it('没有验证项区或没有 tasks.md 时不从任务复选框推断当前验证通过，并给出缺失验证阻断', () => {
    const legacy = tasksDocument({
      tasks: taskBlock({ status: 'x' }),
      items: [],
    });
    const legacyProject = createVerificationProject({ tasks: legacy });
    try {
      const result = legacyProject.run(['verification', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, '未声明验证项形成验证阻断，退出码应为 1');
      assert.equal(result.stderr, '');
      const state = JSON.parse(result.stdout);
      assert.equal(state.taskCompletion.state, 'complete');
      assert.equal(state.currentlyVerified, false);
      assert.deepEqual(state.verificationItems, []);
      assert.equal(state.verificationBlocks.length, 1);
      const block = state.verificationBlocks[0];
      assert.equal(block.code, 'verification.missing');
      assert.equal(block.verificationItem, null);
      assert.deepEqual(block.tasks, ['T1']);
      assert.deepEqual(block.requirements, ['REQ-AUTH-001']);
      assert.match(block.message, /未声明任何验证项|没有声明任何验证项/);
      assert.match(block.message, /复选框/);
    } finally {
      legacyProject.cleanup();
    }

    const earlyProject = createVerificationProject({ tasks: null });
    try {
      const before = earlyProject.snapshot();
      const result = earlyProject.run(['verification', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, '缺少任务清单形成验证阻断，退出码应为 1');
      assert.equal(result.stderr, '');
      const state = JSON.parse(result.stdout);
      assert.deepEqual(state.taskCompletion, {
        state: 'not-declared',
        completed: 0,
        total: 0,
        tasks: [],
      });
      assert.equal(state.currentlyVerified, false);
      assert.deepEqual(state.verificationItems, []);
      assert.equal(state.verificationBlocks.length, 1);
      assert.equal(state.verificationBlocks[0].code, 'verification.missing');
      assert.equal(state.verificationBlocks[0].verificationItem, null);
      assert.deepEqual(state.verificationBlocks[0].tasks, []);
      assert.deepEqual(earlyProject.snapshot(), before, '缺少 tasks.md 时查询状态不得创建文件');
    } finally {
      earlyProject.cleanup();
    }
  });

  it('验证项可声明可接受的多种证据方式，并原样保留证据与环境维度', () => {
    const tasks = tasksDocument({
      items: [
        verificationItem({
          evidence: '工具执行、观察证据',
          extraFields: ['- 观察方式：执行真实命令并观察输出。'],
        }),
      ],
    });
    const project = createVerificationProject({ tasks });
    try {
      const result = project.run(['verification', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1, '验证项未运行形成验证阻断，退出码应为 1');
      const item = JSON.parse(result.stdout).verificationItems[0];
      assert.deepEqual(item.requiredEvidence, ['execution-record', 'observation-evidence']);
      assert.equal(item.environment, 'project');
      assert.equal(item.observationMethod, '执行真实命令并观察输出。');
      assert.equal(item.status, 'not-run');
    } finally {
      project.cleanup();
    }
  });

  it('任务清单或验证项不合法时拒绝计算状态，并以可定位问题失败而不输出半份状态', () => {
    const tasks = tasksDocument({
      items: [
        verificationItem({ id: 'V1', title: '首次声明' }),
        verificationItem({ id: 'V1', title: '重复声明' }),
      ],
    });
    const project = createVerificationProject({ tasks });
    try {
      const before = project.snapshot();
      const result = project.run(['verification', '--change', 'add-login', '--json']);
      assert.equal(result.status, 1);
      assert.equal(result.stderr, '');
      const parsed = JSON.parse(result.stdout);
      assert.equal(parsed.version, 1);
      assert.equal(parsed.ok, false);
      assert.equal('currentlyVerified' in parsed, false, '无效清单不得产生可被消费的状态');
      const issue = parsed.issues.find((candidate) => candidate.code === 'verification.duplicate-id');
      assert.ok(issue, `应复用验证器诊断：${result.stdout}`);
      assert.equal(issue.file, 'acu/changes/add-login/tasks.md');
      assert.equal(issue.line, lineOf(tasks, '### V1 重复声明'));
      assert.deepEqual(project.snapshot(), before, '失败时也不得写入任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('缺少或无效的变更参数被拒绝且只读，帮助列出 verification 子命令', () => {
    const project = createVerificationProject();
    try {
      const before = project.snapshot();
      const missingChange = project.run(['verification', '--json']);
      assert.equal(missingChange.status, 2);
      assert.equal(missingChange.stdout, '');
      assert.match(missingChange.stderr, /--change/);
      assert.match(missingChange.stderr, /acu --help/);

      const invalid = project.run([
        'verification',
        '--change',
        'Add_Login',
        '--json',
      ]);
      assert.equal(invalid.status, 1);
      assert.equal(invalid.stderr, '');
      const invalidJson = JSON.parse(invalid.stdout);
      assert.equal(invalidJson.version, 1);
      assert.equal(invalidJson.ok, false);
      assert.equal(invalidJson.code, 'change.invalid-id');
      assert.match(invalidJson.message, /Add_Login/);

      const missing = project.run([
        'verification',
        '--change',
        'missing-change',
        '--json',
      ]);
      assert.equal(missing.status, 1);
      assert.equal(missing.stderr, '');
      const missingJson = JSON.parse(missing.stdout);
      assert.equal(missingJson.version, 1);
      assert.equal(missingJson.ok, false);
      assert.equal(missingJson.code, 'change.not-found');
      assert.match(missingJson.message, /missing-change/);

      const humanMissing = project.run(['verification', '--change', 'missing-change']);
      assert.equal(humanMissing.status, 1);
      assert.equal(humanMissing.stdout, '');
      assert.match(humanMissing.stderr, /missing-change/);
      assert.deepEqual(project.snapshot(), before, '参数与变更错误不得写入任何文件');

      const help = project.run(['--help']);
      assert.equal(help.status, 0);
      assert.match(help.stdout, /^\s+verification\s+[^\n]*[\u4e00-\u9fff]/m);
      assert.match(help.stdout, /acu verification --change <change-id> \[--json\]/);
    } finally {
      project.cleanup();
    }
  });
});
