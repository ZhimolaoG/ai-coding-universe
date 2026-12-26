import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const VALID_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证执行证据的示例项目。',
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

function taskBlock({
  id = 'T1',
  description = '建立登录表单的校验规则',
  status = ' ',
  requirements = 'REQ-AUTH-001',
  dependencies = '无',
  verification = '运行 npm test，并人工核对缺失字段时的提示。',
} = {}) {
  return [
    `- [${status}] **${id}** ${description}`,
    `  - 对应需求：${requirements}`,
    `  - 依赖：${dependencies}`,
    `  - 验证：${verification}`,
    '',
  ].join('\n');
}

function verificationItem({
  id = 'V1',
  title = '登录表单校验通过',
  evidence = '工具执行',
  command = SUCCESS_COMMAND,
  criteria = '运行 `npm test -- test/login.test.js`，退出码为 0，并核对缺少字段的提示。',
  tasks = 'T1',
  requirements = 'REQ-AUTH-001',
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

function createEvidenceProject({
  tasks = tasksDocument(),
  delta = DELTA,
  config = VALID_CONFIG,
  files = {},
} = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', config);
  project.write('acu/changes/add-login/proposal.md', PROPOSAL);
  project.write('acu/changes/add-login/specs/auth/spec.md', delta);
  if (tasks !== null) {
    project.write('acu/changes/add-login/tasks.md', tasks);
  }
  for (const [relativePath, content] of Object.entries(files)) {
    project.write(relativePath, content);
  }
  return project;
}

function runVerify(project, item = 'V1', extraArgs = [], options = {}) {
  return project.run(['verify', '--change', 'add-login', '--item', item, '--json', ...extraArgs], options);
}

function runVerification(project) {
  const result = project.run(['verification', '--change', 'add-login', '--json']);
  return { result, state: result.stdout.trim().startsWith('{') ? JSON.parse(result.stdout) : null };
}

function itemOf(state, id) {
  return state.verificationItems.find((item) => item.id === id);
}

describe('acu verify：真实执行产生可过期的执行证据', () => {
  it('真实运行成功命令并保存执行记录，状态变为当前验证通过', () => {
    const project = createEvidenceProject();
    try {
      const before = project.snapshot();
      const result = runVerify(project);
      assert.equal(result.status, 0, `验证应通过；stdout：${result.stdout} stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      const output = JSON.parse(result.stdout);
      assert.equal(output.version, 1);
      assert.equal(output.ok, true);
      assert.equal(output.changeId, 'add-login');
      assert.equal(output.verificationItem, 'V1');
      assert.equal(output.outcome, 'passed');
      assert.equal(output.exitCode, 0);

      const record = output.evidence;
      assert.equal(record.kind, 'execution-record');
      assert.equal(record.verificationItem, 'V1');
      assert.equal(record.command, SUCCESS_COMMAND);
      assert.equal(resolve(record.workingDirectory), resolve(project.root));
      assert.equal(record.exitCode, 0);
      assert.equal(record.outcome, 'passed');
      assert.equal(record.signal, null);
      assert.ok(!Number.isNaN(Date.parse(record.startedAt)));
      assert.ok(!Number.isNaN(Date.parse(record.endedAt)));
      assert.ok(Date.parse(record.endedAt) >= Date.parse(record.startedAt));
      assert.match(record.inputFingerprint, /^[a-f0-9]{64}$/u);
      assert.equal(record.inputFingerprintVersion, 1);
      assert.deepEqual(record.attachments, []);
      assert.match(record.id, /^E[1-9]\d*$/u);

      const recordFile = `acu/changes/add-login/evidence/executions/${record.id}.json`;
      assert.ok(project.exists(recordFile), `应保存执行记录 ${recordFile}`);
      assert.deepEqual(JSON.parse(project.read(recordFile)), record);

      const after = project.snapshot();
      for (const [path, content] of Object.entries(before)) {
        assert.equal(after[path], content, `verify 不应改写既有文件 ${path}`);
      }
      const addedFiles = Object.keys(after)
        .filter((path) => !path.endsWith('/') && !(path in before))
        .sort();
      const reservationFile = `acu/changes/add-login/evidence/slots/${record.id}`;
      assert.equal(project.read(reservationFile).includes('"id"'), true, '成功提交后必须保留该编号的持久预留');
      assert.deepEqual(
        addedFiles,
        [recordFile, reservationFile].sort(),
        'verify 只应新增一份执行记录及其持久编号预留，不保存完整输出或环境值',
      );

      const { result: stateResult, state } = runVerification(project);
      assert.equal(stateResult.status, 0, `当前验证通过时不应有验证阻断；stdout：${stateResult.stdout}`);
      assert.equal(stateResult.stderr, '');
      assert.equal(state.ok, true);
      assert.equal(state.version, 1);
      assert.equal(state.currentlyVerified, true);
      assert.deepEqual(state.verificationBlocks, []);
      const item = itemOf(state, 'V1');
      assert.equal(item.status, 'passed');
      assert.equal(item.command, SUCCESS_COMMAND);
      assert.equal(item.currentEvidence, record.id);
      assert.deepEqual(item.evidenceHistory, [record.id]);
      assert.equal(state.evidence.length, 1);
      assert.equal(state.evidence[0].id, record.id);
      assert.equal(state.evidence[0].outcome, 'passed');
      assert.equal(state.evidence[0].current, true);
      assert.equal(state.evidence[0].applicable, true);

      const human = project.run(['verification', '--change', 'add-login']);
      assert.equal(human.status, 0, human.stderr);
      assert.match(human.stdout, /当前验证通过：是/);
      assert.match(human.stdout, /V1[^\n]*当前通过/);
      assert.match(human.stdout, new RegExp(record.id));
    } finally {
      project.cleanup();
    }
  });

  it('真实失败命令留下失败记录和真实退出码，验证状态为失败并给出阻断', () => {
    const tasks = tasksDocument({ items: [verificationItem({ command: FAILURE_COMMAND })] });
    const project = createEvidenceProject({ tasks });
    try {
      const result = runVerify(project);
      assert.equal(result.status, 1, `失败命令必须以非零退出；stdout：${result.stdout}`);
      assert.equal(result.stderr, '');
      const output = JSON.parse(result.stdout);
      assert.equal(output.version, 1);
      assert.equal(output.ok, false);
      assert.equal(output.outcome, 'failed');
      assert.equal(output.exitCode, 3);
      const record = output.evidence;
      assert.equal(record.outcome, 'failed');
      assert.equal(record.exitCode, 3);
      assert.equal(record.signal, null);
      assert.deepEqual(record.attachments, []);
      const recordFile = `acu/changes/add-login/evidence/executions/${record.id}.json`;
      assert.deepEqual(JSON.parse(project.read(recordFile)), record);

      const { result: stateResult, state } = runVerification(project);
      assert.equal(stateResult.status, 1, '存在失败证据时 verification 必须以 1 退出以示验证阻断');
      assert.equal(stateResult.stderr, '');
      assert.equal(state.ok, true, '状态读取成功，只是验证不通过');
      assert.equal(state.currentlyVerified, false);
      const item = itemOf(state, 'V1');
      assert.equal(item.status, 'failed');
      assert.equal(item.currentEvidence, record.id);
      assert.deepEqual(item.evidenceHistory, [record.id]);
      assert.equal(state.evidence.length, 1);
      assert.equal(state.evidence[0].outcome, 'failed');
      assert.equal(state.evidence[0].current, true);
      assert.equal(state.evidence[0].applicable, true);
      const block = state.verificationBlocks.find((candidate) => candidate.verificationItem === 'V1');
      assert.ok(block, '失败证据必须形成验证阻断');
      assert.equal(block.code, 'verification.failed');
      assert.match(block.message, /失败/);
      assert.match(block.message, /3/);

      const human = project.run(['verification', '--change', 'add-login']);
      assert.equal(human.status, 1);
      assert.match(human.stdout, /V1[^\n]*失败/);
      assert.match(human.stdout, /验证阻断/);
    } finally {
      project.cleanup();
    }
  });

  it('默认不保存环境变量值与完整输出；附件只有在显式 --attach 时才复制保存', () => {
    const secret = 'ACU_TEST_SECRET_VALUE_9f3b';
    const outputMarker = 'ACU_OUTPUT_MARKER_7a1c';
    const command =
      'node -e "console.log(process.env.ACU_TEST_SECRET); console.log(\'ACU_OUTPUT\'+\'_MARKER_7a1c\')"';
    const attachmentContent = '显式附件的可核对内容 42\n';
    const tasks = tasksDocument({ items: [verificationItem({ command })] });
    const project = createEvidenceProject({
      tasks,
      files: { 'artifacts/result.txt': attachmentContent },
    });
    try {
      const before = project.snapshot();
      const result = runVerify(project, 'V1', [], { env: { ACU_TEST_SECRET: secret } });
      assert.equal(result.status, 0, `stdout：${result.stdout} stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.equal(result.stdout.includes(secret), false, 'verify 输出不得回显环境变量值');
      assert.equal(result.stdout.includes(outputMarker), false, 'verify 输出不得回显完整子进程输出');
      const output = JSON.parse(result.stdout);
      const first = output.evidence;
      assert.deepEqual(first.attachments, []);
      assert.equal('stdout' in first, false);
      assert.equal('stderr' in first, false);
      assert.equal('output' in first, false);
      assert.equal('environment' in first, false);
      assert.equal(project.exists('acu/changes/add-login/evidence/attachments'), false);

      const after = project.snapshot();
      const addedFiles = Object.entries(after).filter(
        ([path]) => !path.endsWith('/') && !(path in before),
      );
      const storedText = addedFiles.map(([, content]) => content).join('\n');
      assert.equal(storedText.includes(secret), false, '执行记录不得保存环境变量值');
      assert.equal(storedText.includes(outputMarker), false, '执行记录不得保存完整子进程输出');

      const stateResult = runVerification(project);
      assert.equal(stateResult.result.status, 0, stateResult.result.stdout);
      assert.equal(stateResult.result.stdout.includes(secret), false);
      assert.equal(stateResult.result.stdout.includes(outputMarker), false);
      const firstRecordText = project.read(
        `acu/changes/add-login/evidence/executions/${first.id}.json`,
      );

      const withAttachment = runVerify(project, 'V1', ['--attach', 'artifacts/result.txt'], {
        env: { ACU_TEST_SECRET: secret },
      });
      assert.equal(withAttachment.status, 0, `stdout：${withAttachment.stdout}`);
      const second = JSON.parse(withAttachment.stdout).evidence;
      assert.equal(second.attachments.length, 1);
      const attachment = second.attachments[0];
      assert.equal(attachment.name, 'result.txt');
      assert.equal(attachment.storedAs, `evidence/attachments/${second.id}/result.txt`);
      assert.equal(attachment.bytes, Buffer.byteLength(attachmentContent, 'utf8'));
      assert.equal(
        project.read(`acu/changes/add-login/${attachment.storedAs}`),
        attachmentContent,
        '显式附件应复制为证据目录内可读取的副本',
      );
      assert.equal(
        project.read(`acu/changes/add-login/evidence/executions/${first.id}.json`),
        firstRecordText,
        '新执行不得改写旧记录',
      );

      const withAttachmentState = runVerification(project);
      assert.equal(withAttachmentState.result.status, 0);
      const item = itemOf(withAttachmentState.state, 'V1');
      assert.equal(item.status, 'passed');
      assert.equal(item.currentEvidence, second.id);
      assert.deepEqual(item.evidenceHistory, [first.id, second.id]);
      const listed = withAttachmentState.state.evidence.find((record) => record.id === second.id);
      assert.deepEqual(listed.attachments, [attachment]);
    } finally {
      project.cleanup();
    }
  });

  it('实现、测试、依赖、构建配置、验证项定义、适用命令或检查登记变化后，成功证据过期', () => {
    const baseFiles = {
      'src/app.js': 'export const value = 1;\n',
      'test/app.test.js': 'export const cases = 1;\n',
      'package-lock.json': '{"name":"demo","lockfileVersion":3}\n',
      'tsconfig.json': '{"compilerOptions":{"strict":true}}\n',
    };
    const configWithChecks = `${VALID_CONFIG}checks:\n  test: npm test\n`;
    const cases = [
      {
        name: '修改实现文件',
        files: baseFiles,
        mutate: (project) => project.write('src/app.js', 'export const value = 2;\n'),
      },
      {
        name: '新增实现文件',
        files: baseFiles,
        mutate: (project) => project.write('src/extra.js', 'export const extra = true;\n'),
      },
      {
        name: '修改测试文件',
        files: baseFiles,
        mutate: (project) => project.write('test/app.test.js', 'export const cases = 2;\n'),
      },
      {
        name: '修改依赖锁文件',
        files: baseFiles,
        mutate: (project) =>
          project.write('package-lock.json', '{"name":"demo","lockfileVersion":3,"changed":true}\n'),
      },
      {
        name: '修改构建配置',
        files: baseFiles,
        mutate: (project) =>
          project.write('tsconfig.json', '{"compilerOptions":{"strict":false}}\n'),
      },
      {
        name: '修改验证项定义',
        files: baseFiles,
        mutate: (project) =>
          project.write(
            'acu/changes/add-login/tasks.md',
            tasksDocument().replace('并核对缺少字段的提示。', '并核对新的通过标准。'),
          ),
      },
      {
        name: '修改适用命令',
        files: baseFiles,
        mutate: (project) =>
          project.write(
            'acu/changes/add-login/tasks.md',
            tasksDocument().replace(SUCCESS_COMMAND, 'node -e "process.exit(0);"'),
          ),
      },
      {
        name: '修改检查登记的命令',
        files: baseFiles,
        config: configWithChecks,
        mutate: (project) =>
          project.write(
            'acu/config.yaml',
            configWithChecks.replace('test: npm test', 'test: npm run test:ci'),
          ),
      },
    ];

    for (const testCase of cases) {
      const project = createEvidenceProject({
        files: testCase.files,
        ...(testCase.config === undefined ? {} : { config: testCase.config }),
      });
      try {
        const verified = runVerify(project);
        assert.equal(verified.status, 0, `${testCase.name}：首次真实执行应通过；${verified.stdout}`);
        const record = JSON.parse(verified.stdout).evidence;
        const recordFile = `acu/changes/add-login/evidence/executions/${record.id}.json`;
        const originalRecord = project.read(recordFile);

        testCase.mutate(project);
        const { result, state } = runVerification(project);
        assert.equal(result.status, 1, `${testCase.name}：过期证据必须形成验证阻断`);
        assert.equal(result.stderr, '');
        assert.equal(state.ok, true);
        assert.equal(state.currentlyVerified, false, `${testCase.name}：旧成功不得继续算当前通过`);
        const item = itemOf(state, 'V1');
        assert.equal(item.status, 'stale', `${testCase.name}：状态应为证据过期`);
        assert.equal(item.currentEvidence, null);
        assert.deepEqual(item.evidenceHistory, [record.id]);
        const block = state.verificationBlocks.find(
          (candidate) => candidate.verificationItem === 'V1',
        );
        assert.ok(block, `${testCase.name}：应给出验证阻断`);
        assert.equal(block.code, 'verification.stale');
        assert.match(block.message, /过期/);
        assert.equal(state.evidence[0].applicable, false);
        assert.equal(state.evidence[0].current, false);
        assert.equal(project.read(recordFile), originalRecord, `${testCase.name}：旧记录不得改写`);
      } finally {
        project.cleanup();
      }
    }
  });

  it('任务勾选、审核报告与自己新增的旧证据不会使当前证据过期，历史保留', () => {
    const files = { 'src/app.js': 'export const value = 1;\n' };
    const project = createEvidenceProject({ files });
    try {
      const first = runVerify(project);
      assert.equal(first.status, 0, first.stdout);
      const firstRecord = JSON.parse(first.stdout).evidence;
      const firstRecordFile = `acu/changes/add-login/evidence/executions/${firstRecord.id}.json`;
      const firstRecordText = project.read(firstRecordFile);

      project.write(
        'acu/changes/add-login/tasks.md',
        tasksDocument().replace('- [ ] **T1**', '- [x] **T1**'),
      );
      project.write(
        'acu/changes/add-login/review.md',
        '# 审核报告：add-login\n\n- 结论：通过\n- 轮次：1\n',
      );
      project.write('acu/changes/add-login/notes.md', '人工记账备注，不属于验证输入。\n');

      const afterBookkeeping = runVerification(project);
      assert.equal(afterBookkeeping.result.status, 0, afterBookkeeping.result.stdout);
      const bookkeepingItem = itemOf(afterBookkeeping.state, 'V1');
      assert.equal(bookkeepingItem.status, 'passed');
      assert.equal(bookkeepingItem.currentEvidence, firstRecord.id);
      assert.deepEqual(bookkeepingItem.evidenceHistory, [firstRecord.id]);
      assert.equal(afterBookkeeping.state.currentlyVerified, true);
      assert.equal(afterBookkeeping.state.evidence[0].applicable, true);
      assert.equal(afterBookkeeping.state.evidence[0].current, true);

      const second = runVerify(project);
      assert.equal(second.status, 0, second.stdout);
      const secondRecord = JSON.parse(second.stdout).evidence;
      assert.notEqual(secondRecord.id, firstRecord.id);
      assert.equal(project.read(firstRecordFile), firstRecordText, '旧证据文件不得被改写');

      const finalState = runVerification(project);
      assert.equal(finalState.result.status, 0);
      const item = itemOf(finalState.state, 'V1');
      assert.equal(item.status, 'passed');
      assert.equal(item.currentEvidence, secondRecord.id);
      assert.deepEqual(item.evidenceHistory, [firstRecord.id, secondRecord.id]);
      assert.equal(finalState.state.evidence.length, 2);
      assert.equal(finalState.state.evidence[0].current, false);
      assert.equal(finalState.state.evidence[0].applicable, true);
      assert.equal(finalState.state.evidence[1].current, true);
    } finally {
      project.cleanup();
    }
  });

  it('过期、重跑通过、再失败都会追加历史记录，已写入的记录永不改写', () => {
    const project = createEvidenceProject({ files: { 'src/app.js': 'export const value = 1;\n' } });
    try {
      const first = runVerify(project);
      assert.equal(first.status, 0, first.stdout);
      const firstRecord = JSON.parse(first.stdout).evidence;
      const firstFile = `acu/changes/add-login/evidence/executions/${firstRecord.id}.json`;
      const firstText = project.read(firstFile);

      project.write('src/app.js', 'export const value = 2;\n');
      const stale = runVerification(project);
      assert.equal(stale.result.status, 1);
      assert.equal(itemOf(stale.state, 'V1').status, 'stale');

      const second = runVerify(project);
      assert.equal(second.status, 0, second.stdout);
      const secondRecord = JSON.parse(second.stdout).evidence;
      assert.equal(project.read(firstFile), firstText);

      const passed = runVerification(project);
      assert.equal(passed.result.status, 0);
      const passedItem = itemOf(passed.state, 'V1');
      assert.equal(passedItem.status, 'passed');
      assert.equal(passedItem.currentEvidence, secondRecord.id);
      assert.deepEqual(passedItem.evidenceHistory, [firstRecord.id, secondRecord.id]);

      project.write(
        'acu/changes/add-login/tasks.md',
        tasksDocument({ items: [verificationItem({ command: FAILURE_COMMAND })] }),
      );
      const failedRun = runVerify(project);
      assert.equal(failedRun.status, 1, '改为失败命令后必须如实记成失败');
      const failedRecord = JSON.parse(failedRun.stdout).evidence;
      assert.equal(failedRecord.outcome, 'failed');
      assert.equal(failedRecord.exitCode, 3);
      assert.equal(project.read(firstFile), firstText);

      const failedState = runVerification(project);
      assert.equal(failedState.result.status, 1);
      const failedItem = itemOf(failedState.state, 'V1');
      assert.equal(failedItem.status, 'failed');
      assert.equal(failedItem.currentEvidence, failedRecord.id);
      assert.deepEqual(failedItem.evidenceHistory, [
        firstRecord.id,
        secondRecord.id,
        failedRecord.id,
      ]);
      assert.deepEqual(
        failedState.state.evidence.map((record) => [record.id, record.outcome, record.current]),
        [
          [firstRecord.id, 'passed', false],
          [secondRecord.id, 'passed', false],
          [failedRecord.id, 'failed', true],
        ],
      );
      assert.equal(
        failedState.state.verificationBlocks.find(
          (block) => block.verificationItem === 'V1',
        )?.code,
        'verification.failed',
      );
    } finally {
      project.cleanup();
    }
  });

  it('缺少命令或只接受观察证据的验证项不能由执行记录满足；参数与引用错误可定位且不写文件', () => {
    const missingCommandTasks = tasksDocument().replace(`- 命令：${SUCCESS_COMMAND}\n`, '');
    const missingCommand = createEvidenceProject({ tasks: missingCommandTasks });
    try {
      const before = missingCommand.snapshot();
      const validation = missingCommand.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(validation.status, 1, '工具执行验证项必须声明命令');
      const issue = JSON.parse(validation.stdout).issues.find(
        (candidate) => candidate.code === 'verification.missing-command',
      );
      assert.ok(issue, validation.stdout);
      assert.equal(issue.file, 'acu/changes/add-login/tasks.md');
      assert.equal(issue.line, 1 + missingCommandTasks.split('\n').findIndex((line) => line.startsWith('### V1 ')));
      assert.match(issue.message, /V1/);
      assert.match(issue.message, /命令/);

      const rejected = runVerify(missingCommand);
      assert.equal(rejected.status, 1);
      assert.equal(JSON.parse(rejected.stdout).ok, false);
      assert.deepEqual(missingCommand.snapshot(), before, '被拒绝的执行不得写文件');
    } finally {
      missingCommand.cleanup();
    }

    const observationTasks = tasksDocument({
      items: [
        verificationItem({
          evidence: '观察证据',
          command: null,
          extraFields: ['- 观察方式：打开真实登录页，分别提交正确与错误凭据并观察结果。'],
        }),
      ],
    });
    const observation = createEvidenceProject({ tasks: observationTasks });
    try {
      const before = observation.snapshot();
      const rejected = runVerify(observation);
      assert.equal(rejected.status, 1);
      assert.equal(rejected.stderr, '');
      const parsed = JSON.parse(rejected.stdout);
      assert.equal(parsed.ok, false);
      assert.equal(parsed.code, 'verification.item-not-executable');
      assert.match(parsed.message, /观察证据/);
      assert.deepEqual(observation.snapshot(), before, '观察证据验证项不得被执行记录满足或写入');
      const state = runVerification(observation);
      assert.equal(state.result.status, 1);
      assert.equal(itemOf(state.state, 'V1').status, 'not-run');
      assert.equal(state.state.currentlyVerified, false);
    } finally {
      observation.cleanup();
    }
  });

  it('verify 的用法错误、无效引用与未知验证项不启动命令且给出稳定结果', () => {
    const project = createEvidenceProject();
    try {
      const before = project.snapshot();
      const missingChange = project.run(['verify', '--item', 'V1', '--json']);
      assert.equal(missingChange.status, 2);
      assert.equal(missingChange.stdout, '');
      assert.match(missingChange.stderr, /--change/);
      const missingItem = project.run(['verify', '--change', 'add-login', '--json']);
      assert.equal(missingItem.status, 2);
      assert.equal(missingItem.stdout, '');
      assert.match(missingItem.stderr, /--item/);

      const invalidItem = runVerify(project, 'V01');
      assert.equal(invalidItem.status, 1);
      assert.equal(JSON.parse(invalidItem.stdout).code, 'verification.invalid-item-id');
      const unknownItem = runVerify(project, 'V9');
      assert.equal(unknownItem.status, 1);
      assert.equal(JSON.parse(unknownItem.stdout).code, 'verification.item-not-found');
      const missingChangeId = project.run([
        'verify',
        '--change',
        'missing-change',
        '--item',
        'V1',
        '--json',
      ]);
      assert.equal(missingChangeId.status, 1);
      assert.equal(JSON.parse(missingChangeId.stdout).code, 'change.not-found');
      const invalidChangeId = project.run([
        'verify',
        '--change',
        'Add_Login',
        '--item',
        'V1',
        '--json',
      ]);
      assert.equal(invalidChangeId.status, 1);
      assert.equal(JSON.parse(invalidChangeId.stdout).code, 'change.invalid-id');
      const unknownOption = project.run([
        'verify',
        '--change',
        'add-login',
        '--item',
        'V1',
        '--unknown',
      ]);
      assert.equal(unknownOption.status, 2);
      assert.deepEqual(project.snapshot(), before, '被拒绝的 verify 不得写任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('非 JSON 模式真实执行并展示结果，仍把记录写入证据目录', () => {
    const command = 'node -e "console.log(\'HUMAN_MODE_OUTPUT\')"';
    const project = createEvidenceProject({
      tasks: tasksDocument({ items: [verificationItem({ command })] }),
    });
    try {
      const result = project.run(['verify', '--change', 'add-login', '--item', 'V1']);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /HUMAN_MODE_OUTPUT/);
      assert.match(result.stdout, /验证项 V1：通过/);
      assert.match(result.stdout, /证据记录：E1/);
      const state = runVerification(project);
      assert.equal(state.result.status, 0);
      assert.equal(itemOf(state.state, 'V1').status, 'passed');
      assert.equal(state.state.evidence.length, 1);
    } finally {
      project.cleanup();
    }
  });
});
