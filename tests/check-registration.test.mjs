import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const BASE_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于检查登记预检的示例项目。',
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

function taskBlock({ id = 'T1', status = ' ' } = {}) {
  return [
    `- [${status}] **${id}** 建立登录表单的校验规则`,
    '  - 对应需求：REQ-AUTH-001',
    '  - 依赖：无',
    '  - 验证：运行检查命令并核对退出码为 0。',
    '',
  ].join('\n');
}

function verificationItem({
  id = 'V1',
  command = SUCCESS_COMMAND,
  tasks = 'T1',
} = {}) {
  return [
    `### ${id} 登录表单校验通过`,
    '',
    '- 证据方式：工具执行',
    `- 命令：${command}`,
    '- 通过标准：检查命令退出码为 0，并观察到预期的校验结果。',
    `- 关联任务：${tasks}`,
    '- 对应需求：REQ-AUTH-001',
    '',
  ].join('\n');
}

function tasksDocument({ tasks = taskBlock(), items = [verificationItem()] } = {}) {
  return ['# 任务清单：add-login', '', '## 任务', '', tasks, '## 验证项', '', ...items].join('\n');
}

function createRegistrationProject({ tasks = tasksDocument(), config = BASE_CONFIG, files = {} } = {}) {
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

function packageJson(scripts) {
  return `${JSON.stringify({ name: 'demo-project', scripts }, null, 2)}\n`;
}

function readVerification(project) {
  const result = project.run(['verification', '--change', 'add-login', '--json']);
  return { result, state: JSON.parse(result.stdout) };
}

describe('检查登记预检：只针对已声明验证寻找相关脚本候选', () => {
  it('未登记的相关脚本报告检查键、当前/候选命令、适用验证项与差异；无关脚本不形成要求', () => {
    const tasks = tasksDocument({
      items: [verificationItem({ command: 'npm run test:unit' })],
    });
    const project = createRegistrationProject({
      tasks,
      files: {
        'package.json': packageJson({
          test: 'node --test',
          'test:unit': 'node --test test/unit.test.js',
          'test:watch': 'node --test --watch',
          lint: 'eslint .',
          dev: 'vite',
        }),
      },
    });
    try {
      const before = project.snapshot();
      const { result, state } = readVerification(project);
      assert.equal(result.status, 1, `未运行的验证与未决登记都应阻断；stdout：${result.stdout}`);
      assert.equal(result.stderr, '');
      assert.equal(state.ok, true);

      assert.equal(state.checkRegistration.candidates.length, 1);
      assert.equal(state.checkRegistration.gaps.length, 1);
      assert.deepEqual(state.checkRegistration.decisions, []);
      const candidate = state.checkRegistration.gaps[0];
      assert.equal(candidate.id, 'test:unit');
      assert.equal(candidate.checkKey, 'test');
      assert.equal(candidate.scriptName, 'test:unit');
      assert.equal(candidate.scriptCommand, 'node --test test/unit.test.js');
      assert.equal(candidate.currentCommand, null);
      assert.equal(candidate.candidateCommand, 'npm run test:unit');
      assert.deepEqual(candidate.applicableVerificationItems, ['V1']);
      assert.deepEqual(candidate.difference, {
        kind: 'unregistered',
        beforeCommand: null,
        afterCommand: 'npm run test:unit',
      });
      assert.equal(candidate.status, 'pending');
      assert.equal(typeof candidate.scopeFingerprint, 'string');
      assert.ok(candidate.scopeFingerprint.length > 0);

      assert.ok(
        !state.checkRegistration.candidates.some((entry) =>
          ['test', 'test:watch', 'lint', 'dev'].includes(entry.id),
        ),
        '只报告被已声明验证实际引用且能映射到检查键的脚本',
      );
      const gapBlock = state.verificationBlocks.find(
        (block) => block.code === 'verification.registration-gap',
      );
      assert.ok(gapBlock, '未决检查登记必须是验证阻断');
      assert.equal(gapBlock.registrationCandidate, 'test:unit');
      assert.deepEqual(gapBlock.tasks, ['T1']);
      assert.deepEqual(gapBlock.requirements, ['REQ-AUTH-001']);
      assert.match(gapBlock.message, /test:unit/);
      assert.match(gapBlock.message, /npm run test:unit/);
      assert.deepEqual(project.snapshot(), before, '只读预检不得写任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('没有明确 --confirm 时拒绝登记；明确确认后只差量修改目标检查命令并保存决定', () => {
    const config = [
      BASE_CONFIG.trimEnd(),
      'checks:',
      '  # 保留这条检查与注释',
      '  lint: npm run lint',
      '  test: npm test # 原检查命令',
      '  build: npm run build',
      'conventions:',
      '  - 保持中文文档',
      '',
    ].join('\n');
    const tasks = tasksDocument({
      items: [verificationItem({ command: 'npm run test:unit' })],
    });
    const project = createRegistrationProject({
      tasks,
      config,
      files: {
        'package.json': packageJson({
          test: 'node --test',
          'test:unit': 'node --test test/unit.test.js',
          lint: 'eslint .',
        }),
      },
    });
    try {
      const before = project.snapshot();
      const refused = project.run([
        'check-decision',
        '--change',
        'add-login',
        '--candidate',
        'test:unit',
        '--decision',
        'register',
        '--json',
      ]);
      assert.equal(refused.status, 2, '缺少 --confirm 是用法错误，不能把决定当成已确认');
      assert.equal(refused.stdout, '');
      assert.match(refused.stderr, /--confirm/);
      assert.deepEqual(project.snapshot(), before, '缺少明确确认时不得修改配置或写决定');

      const confirmed = project.run([
        'check-decision',
        '--change',
        'add-login',
        '--candidate',
        'test:unit',
        '--decision',
        'register',
        '--confirm',
        '--json',
      ]);
      assert.equal(confirmed.status, 0, `确认登记应成功；stdout：${confirmed.stdout} stderr：${confirmed.stderr}`);
      assert.equal(confirmed.stderr, '');
      const output = JSON.parse(confirmed.stdout);
      assert.equal(output.version, 1);
      assert.equal(output.ok, true);
      assert.equal(output.changeId, 'add-login');
      assert.equal(output.configChanged, true);
      const record = output.decision;
      assert.equal(record.version, 1);
      assert.equal(record.id, 'D1');
      assert.equal(record.checkKey, 'test');
      assert.equal(record.candidateId, 'test:unit');
      assert.equal(record.scriptName, 'test:unit');
      assert.equal(record.scriptCommand, 'node --test test/unit.test.js');
      assert.equal(record.candidateCommand, 'npm run test:unit');
      assert.equal(record.beforeCommand, 'npm test');
      assert.equal(record.afterCommand, 'npm run test:unit');
      assert.deepEqual(record.applicableVerificationItems, ['V1']);
      assert.equal(record.decision, 'register');
      assert.ok(!Number.isNaN(Date.parse(record.decidedAt)));
      assert.ok(record.decidedAt.includes('T'));
      assert.equal(typeof record.scopeFingerprint, 'string');
      assert.ok(record.scopeFingerprint.length > 0);

      const expectedConfig = config.replace(
        '  test: npm test # 原检查命令',
        '  test: npm run test:unit # 原检查命令',
      );
      assert.equal(project.read('acu/config.yaml'), expectedConfig, '登记只能替换目标检查命令，其它行原样保留');
      const artifactFile = 'acu/changes/add-login/check-decisions.json';
      assert.deepEqual(JSON.parse(project.read(artifactFile)), {
        version: 1,
        changeId: 'add-login',
        decisions: [record],
      });
      const after = project.snapshot();
      const changedFiles = Object.keys(after).filter((path) => after[path] !== before[path]);
      assert.deepEqual(changedFiles.sort(), ['acu/changes/add-login/check-decisions.json', 'acu/config.yaml']);

      const { result, state } = readVerification(project);
      assert.equal(result.status, 1, '登记后仍没有实际验证证据，必须继续阻断任务完成');
      assert.equal(state.checkRegistration.gaps.length, 0);
      assert.equal(state.checkRegistration.candidates.length, 1);
      assert.equal(state.checkRegistration.candidates[0].status, 'registered');
      assert.deepEqual(state.checkRegistration.candidates[0].difference, {
        kind: 'none',
        beforeCommand: 'npm run test:unit',
        afterCommand: 'npm run test:unit',
      });
      assert.equal(state.checkRegistration.decisions.length, 1);
      assert.equal(state.checkRegistration.decisions[0].id, 'D1');
      assert.equal(state.checkRegistration.decisions[0].current, true);
      assert.ok(
        state.verificationBlocks.every((block) => block.code !== 'verification.registration-gap'),
        '登记到一致命令后关闭的是登记缺口，不是未运行证据',
      );
      assert.ok(state.verificationBlocks.some((block) => block.code === 'verification.not-run'));
    } finally {
      project.cleanup();
    }
  });

  it('明确不适用只关闭登记缺口：不改配置，也不跳过必须取得的实际验证证据', () => {
    const tasks = tasksDocument({
      items: [verificationItem({ command: 'npm run test:unit' })],
    });
    const project = createRegistrationProject({
      tasks,
      files: {
        'package.json': packageJson({
          'test:unit': 'node -e "process.exit(0)"',
        }),
      },
    });
    try {
      const before = project.snapshot();
      const recorded = project.run([
        'check-decision',
        '--change',
        'add-login',
        '--candidate',
        'test:unit',
        '--decision',
        'not-applicable',
        '--confirm',
        '--json',
      ]);
      assert.equal(recorded.status, 0, `stdout：${recorded.stdout} stderr：${recorded.stderr}`);
      assert.equal(recorded.stderr, '');
      const output = JSON.parse(recorded.stdout);
      assert.equal(output.configChanged, false);
      const record = output.decision;
      assert.equal(record.decision, 'not-applicable');
      assert.equal(record.beforeCommand, null);
      assert.equal(record.afterCommand, null);
      assert.equal(record.candidateCommand, 'npm run test:unit');
      assert.deepEqual(record.applicableVerificationItems, ['V1']);
      assert.equal(project.read('acu/config.yaml'), BASE_CONFIG, '不适用决定不得修改项目配置');
      const afterDecision = project.snapshot();
      const changedFiles = Object.keys(afterDecision).filter(
        (path) => afterDecision[path] !== before[path],
      );
      assert.deepEqual(changedFiles, ['acu/changes/add-login/check-decisions.json']);

      const after = readVerification(project);
      assert.equal(after.result.status, 1, '关闭登记缺口后未运行证据仍必须阻断');
      assert.deepEqual(after.state.checkRegistration.gaps, []);
      assert.equal(after.state.checkRegistration.candidates.length, 1);
      assert.equal(after.state.checkRegistration.candidates[0].status, 'not-applicable');
      assert.equal(after.state.checkRegistration.decisions.length, 1);
      assert.equal(after.state.checkRegistration.decisions[0].decision, 'not-applicable');
      assert.equal(after.state.checkRegistration.decisions[0].current, true);
      assert.equal(after.state.currentlyVerified, false);
      assert.ok(after.state.verificationBlocks.every((block) => block.code !== 'verification.registration-gap'));
      assert.deepEqual(
        after.state.verificationBlocks.map((block) => block.code),
        ['verification.not-run'],
        '不适用不解除验证项必须取得实际证据的义务',
      );

      const verified = project.run(['verify', '--change', 'add-login', '--item', 'V1', '--json']);
      assert.equal(verified.status, 0, `真实验证仍应可执行；stdout：${verified.stdout} stderr：${verified.stderr}`);
      const final = readVerification(project);
      assert.equal(final.result.status, 0, final.result.stdout);
      assert.equal(final.state.currentlyVerified, true);
      assert.deepEqual(final.state.verificationBlocks, []);
      assert.equal(final.state.checkRegistration.decisions[0].current, true);
      assert.equal(final.state.checkRegistration.candidates[0].status, 'not-applicable');
    } finally {
      project.cleanup();
    }
  });

  it('旧的不适用确认不覆盖后续脚本、命令或验证项的新差异，每次改变都重新阻断', () => {
    const cases = [
      {
        name: '脚本命令改变',
        mutate: (project) =>
          project.write(
            'package.json',
            packageJson({ 'test:unit': 'node -e "process.exit(0);"' }),
          ),
      },
      {
        name: '验证项命令改变',
        mutate: (project) =>
          project.write(
            'acu/changes/add-login/tasks.md',
            tasksDocument({
              items: [verificationItem({ command: 'npm run test:unit -- --check' })],
            }),
          ),
      },
      {
        name: '验证项通过标准改变',
        mutate: (project) =>
          project.write(
            'acu/changes/add-login/tasks.md',
            tasksDocument({
              items: [verificationItem({ command: 'npm run test:unit' })],
            }).replace('并观察到预期的校验结果。', '并观察到更新后的校验结果。'),
          ),
      },
      {
        name: '项目配置中的检查命令改变',
        mutate: (project) =>
          project.write('acu/config.yaml', `${BASE_CONFIG}checks:\n  test: npm test\n`),
      },
    ];
    for (const testCase of cases) {
      const project = createRegistrationProject({
        tasks: tasksDocument({
          items: [verificationItem({ command: 'npm run test:unit' })],
        }),
        files: {
          'package.json': packageJson({ 'test:unit': 'node -e "process.exit(0)"' }),
        },
      });
      try {
        const recorded = project.run([
          'check-decision',
          '--change',
          'add-login',
          '--candidate',
          'test:unit',
          '--decision',
          'not-applicable',
          '--confirm',
          '--json',
        ]);
        assert.equal(recorded.status, 0, `${testCase.name}：记录不适用应成功；${recorded.stdout}`);
        assert.equal(readVerification(project).state.checkRegistration.gaps.length, 0);

        testCase.mutate(project);
        const { result, state } = readVerification(project);
        assert.equal(result.status, 1, `${testCase.name}：旧确认失效后必须重新阻断`);
        assert.equal(state.checkRegistration.decisions.length, 1, '旧决定保留为历史');
        assert.equal(state.checkRegistration.decisions[0].decision, 'not-applicable');
        assert.equal(state.checkRegistration.decisions[0].current, false, `${testCase.name}：旧确认不再适用`);
        assert.equal(state.checkRegistration.candidates.length, 1);
        assert.equal(state.checkRegistration.candidates[0].status, 'pending', testCase.name);
        assert.equal(state.checkRegistration.gaps.length, 1, testCase.name);
        const gapBlock = state.verificationBlocks.find(
          (block) => block.code === 'verification.registration-gap',
        );
        assert.ok(gapBlock, `${testCase.name}：新差异必须再次形成登记阻断`);
      } finally {
        project.cleanup();
      }
    }
  });

  it('已有真实通过证据仍被未决登记阻断；拒绝确认不改配置，登记后旧证据过期，重跑通过且配置再变时旧登记决定失效', () => {
    const config = `${BASE_CONFIG}checks:\n  test: npm test\n`;
    const project = createRegistrationProject({
      tasks: tasksDocument({
        items: [verificationItem({ command: 'npm run test:unit' })],
      }),
      config,
      files: {
        'package.json': packageJson({
          test: 'node -e "process.exit(0)"',
          'test:unit': 'node -e "process.exit(0)"',
        }),
      },
    });
    try {
      const first = readVerification(project);
      assert.equal(first.state.checkRegistration.gaps.length, 1);
      assert.deepEqual(first.state.checkRegistration.candidates[0].difference, {
        kind: 'command-mismatch',
        beforeCommand: 'npm test',
        afterCommand: 'npm run test:unit',
      });
      assert.equal(first.state.checkRegistration.candidates[0].status, 'pending');

      const verifiedBeforeDecision = project.run([
        'verify',
        '--change',
        'add-login',
        '--item',
        'V1',
        '--json',
      ]);
      assert.equal(verifiedBeforeDecision.status, 0, verifiedBeforeDecision.stdout);
      const firstRecord = JSON.parse(verifiedBeforeDecision.stdout).evidence;
      const firstRecordFile = `acu/changes/add-login/evidence/executions/${firstRecord.id}.json`;
      const firstRecordText = project.read(firstRecordFile);
      const pending = readVerification(project);
      assert.equal(pending.result.status, 1, '真实证据通过不能越过未决登记');
      assert.equal(pending.state.currentlyVerified, true, '当前验证通过只由实际证据决定');
      assert.deepEqual(
        pending.state.verificationBlocks.map((block) => block.code),
        ['verification.registration-gap'],
      );
      assert.equal(pending.state.verificationItems[0].status, 'passed');

      const beforeRefusal = project.snapshot();
      const refused = project.run([
        'check-decision',
        '--change',
        'add-login',
        '--candidate',
        'test:unit',
        '--decision',
        'register',
        '--json',
      ]);
      assert.equal(refused.status, 2);
      assert.match(refused.stderr, /--confirm/);
      assert.deepEqual(project.snapshot(), beforeRefusal, '拒绝/未确认不得改写配置、证据或决定');
      const afterRefusal = readVerification(project);
      assert.equal(afterRefusal.result.status, 1);
      assert.deepEqual(
        afterRefusal.state.checkRegistration.gaps.map((gap) => gap.id),
        ['test:unit'],
        '未确认时登记缺口保持待决',
      );
      assert.equal(afterRefusal.state.taskCompletion.tasks[0].completed, false);

      const registered = project.run([
        'check-decision',
        '--change',
        'add-login',
        '--candidate',
        'test:unit',
        '--decision',
        'register',
        '--confirm',
        '--json',
      ]);
      assert.equal(registered.status, 0, registered.stdout);
      const afterRegistration = readVerification(project);
      assert.equal(afterRegistration.result.status, 1);
      assert.equal(afterRegistration.state.checkRegistration.gaps.length, 0);
      assert.equal(afterRegistration.state.checkRegistration.decisions[0].current, true);
      assert.equal(afterRegistration.state.currentlyVerified, false, '登记改变了证据输入，旧通过必须过期');
      assert.equal(afterRegistration.state.verificationItems[0].status, 'stale');
      assert.equal(afterRegistration.state.evidence[0].applicable, false);
      assert.equal(project.read(firstRecordFile), firstRecordText, '登记不得改写已有执行记录');
      assert.ok(
        afterRegistration.state.verificationBlocks.some((block) => block.code === 'verification.stale'),
      );

      const rerun = project.run(['verify', '--change', 'add-login', '--item', 'V1', '--json']);
      assert.equal(rerun.status, 0, rerun.stdout);
      const passed = readVerification(project);
      assert.equal(passed.result.status, 0, passed.result.stdout);
      assert.equal(passed.state.currentlyVerified, true);
      assert.deepEqual(passed.state.verificationBlocks, []);
      assert.deepEqual(passed.state.verificationItems[0].evidenceHistory, ['E1', 'E2']);

      project.write('acu/config.yaml', config);
      const drifted = readVerification(project);
      assert.equal(drifted.result.status, 1, '登记后的配置再变为不同命令必须重新阻断');
      assert.equal(drifted.state.checkRegistration.decisions.length, 1);
      assert.equal(drifted.state.checkRegistration.decisions[0].current, false);
      assert.equal(drifted.state.checkRegistration.candidates[0].status, 'pending');
      assert.equal(drifted.state.checkRegistration.gaps.length, 1);
      assert.ok(
        drifted.state.verificationBlocks.some(
          (block) => block.code === 'verification.registration-gap',
        ),
        '旧登记确认不覆盖新的命令差异',
      );
    } finally {
      project.cleanup();
    }
  });

  it('人类可读预检列出未决登记的命令差异、适用验证项与保留的配置决定', () => {
    const project = createRegistrationProject({
      tasks: tasksDocument({
        items: [verificationItem({ command: 'npm run test:unit' })],
      }),
      files: {
        'package.json': packageJson({ 'test:unit': 'node -e "process.exit(0)"' }),
      },
    });
    try {
      const pending = project.run(['verification', '--change', 'add-login']);
      assert.equal(pending.status, 1);
      assert.equal(pending.stderr, '');
      assert.match(pending.stdout, /检查登记候选（1）/);
      assert.match(pending.stdout, /\[未决\] test:unit（检查键 test）/);
      assert.match(pending.stdout, /当前命令「未登记」/);
      assert.match(pending.stdout, /候选命令「npm run test:unit」/);
      assert.match(pending.stdout, /适用验证项 V1/);
      assert.match(pending.stdout, /差异：未登记 → npm run test:unit/);

      const recorded = project.run([
        'check-decision',
        '--change',
        'add-login',
        '--candidate',
        'test:unit',
        '--decision',
        'not-applicable',
        '--confirm',
      ]);
      assert.equal(recorded.status, 0, recorded.stderr);
      assert.match(recorded.stdout, /已记录用户确认：D1/);
      assert.match(recorded.stdout, /明确不适用/);
      assert.match(recorded.stdout, /配置：未修改/);
      const after = project.run(['verification', '--change', 'add-login']);
      assert.equal(after.status, 1, '不适用不跳过未运行证据');
      assert.match(after.stdout, /\[不适用\] test:unit（检查键 test）/);
      assert.match(after.stdout, /配置决定（1）/);
      assert.match(after.stdout, /D1[^\n]*明确不适用[^\n]*test:unit[^\n]*当前适用/);
      assert.match(after.stdout, /V1[^\n]*未运行/);
      assert.doesNotMatch(after.stdout, /\[verification\.registration-gap\]/);
    } finally {
      project.cleanup();
    }
  });

  it('登记保留原配置的换行风格与结尾，不把格式归一化算作配置变化', () => {
    for (const [label, config] of [
      ['无结尾换行的 LF', BASE_CONFIG.trimEnd()],
      ['无结尾换行的 CRLF', BASE_CONFIG.replace(/\n/gu, '\r\n').trimEnd()],
      ['有结尾空行的 CRLF', `${BASE_CONFIG.replace(/\n/gu, '\r\n')}\r\n`],
    ]) {
      const project = createRegistrationProject({
        tasks: tasksDocument({
          items: [verificationItem({ command: 'npm run test:unit' })],
        }),
        config,
        files: {
          'package.json': packageJson({ 'test:unit': 'node -e "process.exit(0)"' }),
        },
      });
      try {
        const recorded = project.run([
          'check-decision',
          '--change',
          'add-login',
          '--candidate',
          'test:unit',
          '--decision',
          'register',
          '--confirm',
          '--json',
        ]);
        assert.equal(recorded.status, 0, `${label}：${recorded.stdout} ${recorded.stderr}`);
        const newline = config.includes('\r\n') ? '\r\n' : '\n';
        const ending = /(?:\r?\n)+$/u.exec(config)?.[0] ?? '';
        const base = config.slice(0, config.length - ending.length);
        const expected = `${base}${newline}checks:${newline}  test: npm run test:unit${ending}`;
        assert.equal(project.read('acu/config.yaml'), expected, `${label}：不得改写无关格式或换行`);
      } finally {
        project.cleanup();
      }
    }
  });

  it('用户可从不适用改判为确认登记：追加新决定，保留旧决定且只应用当前确认', () => {
    const project = createRegistrationProject({
      tasks: tasksDocument({
        items: [verificationItem({ command: 'npm run test:unit' })],
      }),
      files: {
        'package.json': packageJson({ 'test:unit': 'node -e "process.exit(0)"' }),
      },
    });
    try {
      const first = project.run([
        'check-decision',
        '--change',
        'add-login',
        '--candidate',
        'test:unit',
        '--decision',
        'not-applicable',
        '--confirm',
        '--json',
      ]);
      assert.equal(first.status, 0, first.stdout);
      const second = project.run([
        'check-decision',
        '--change',
        'add-login',
        '--candidate',
        'test:unit',
        '--decision',
        'register',
        '--confirm',
        '--json',
      ]);
      assert.equal(second.status, 0, `${second.stdout} ${second.stderr}`);
      const output = JSON.parse(second.stdout);
      assert.equal(output.configChanged, true);
      assert.equal(output.decision.id, 'D2');
      assert.equal(output.decision.decision, 'register');
      assert.equal(output.decision.beforeCommand, null);
      assert.equal(output.decision.afterCommand, 'npm run test:unit');
      const artifact = JSON.parse(project.read('acu/changes/add-login/check-decisions.json'));
      assert.deepEqual(artifact.decisions.map((entry) => [entry.id, entry.decision]), [
        ['D1', 'not-applicable'],
        ['D2', 'register'],
      ]);
      assert.match(project.read('acu/config.yaml'), /checks:\n\s{2}test: npm run test:unit/u);
      const { state } = readVerification(project);
      assert.equal(state.checkRegistration.candidates[0].status, 'registered');
      assert.equal(state.checkRegistration.decisions.length, 2);
      assert.equal(state.checkRegistration.decisions[0].current, false);
      assert.equal(state.checkRegistration.decisions[1].current, true);
      assert.equal(state.checkRegistration.gaps.length, 0);
    } finally {
      project.cleanup();
    }
  });

  it('损坏的配置决定文件不能被当作关闭缺口；预检与记录都以可定位问题拒绝', () => {
    const project = createRegistrationProject({
      tasks: tasksDocument({
        items: [verificationItem({ command: 'npm run test:unit' })],
      }),
      files: {
        'package.json': packageJson({ 'test:unit': 'node -e "process.exit(0)"' }),
        'acu/changes/add-login/check-decisions.json': JSON.stringify({
          version: 1,
          changeId: 'add-login',
          decisions: [{ id: 'D1' }],
        }),
      },
    });
    try {
      const before = project.snapshot();
      const { result, state } = readVerification(project);
      assert.equal(result.status, 1);
      assert.equal(result.stderr, '');
      assert.equal(state.version, 1);
      assert.equal(state.ok, false);
      assert.equal('currentlyVerified' in state, false, '无效决定文件不得产生半份可消费状态');
      const issue = state.issues.find(
        (entry) => entry.code === 'registration.invalid-decisions',
      );
      assert.ok(issue, result.stdout);
      assert.equal(issue.file, 'acu/changes/add-login/check-decisions.json');
      assert.equal(issue.changeId, 'add-login');

      const rejected = project.run([
        'check-decision',
        '--change',
        'add-login',
        '--candidate',
        'test:unit',
        '--decision',
        'register',
        '--confirm',
        '--json',
      ]);
      assert.equal(rejected.status, 1);
      assert.equal(JSON.parse(rejected.stdout).ok, false);
      assert.ok(
        JSON.parse(rejected.stdout).issues.some(
          (entry) => entry.code === 'registration.invalid-decisions',
        ),
      );
      const validation = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(validation.status, 1, 'validate 必须报告损坏的检查登记决定');
      assert.ok(
        JSON.parse(validation.stdout).issues.some(
          (entry) => entry.code === 'registration.invalid-decisions',
        ),
      );
      assert.deepEqual(project.snapshot(), before, '损坏决定文件时不得改写配置或决定');
    } finally {
      project.cleanup();
    }
  });
});
