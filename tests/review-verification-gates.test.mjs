import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const BASE_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证审核与提交证据闸门的示例项目。',
  '',
].join('\n');

const CONFIG_WITH_TEST_CHECK = `${BASE_CONFIG}checks:\n  test: npm test\n`;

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

const SUCCESS_COMMAND = 'node -e "console.log(\'lint ok\')"';
const FAILURE_COMMAND = 'node -e "process.exit(3)"';

function taskBlock({ status = 'x' } = {}) {
  return [
    `- [${status}] **T1** 建立登录表单的校验规则`,
    '  - 对应需求：REQ-AUTH-001',
    '  - 依赖：无',
    '  - 验证：运行验证项 V1 的命令并核对结果。',
    '',
  ].join('\n');
}

function externalTaskBlock({ status = ' ' } = {}) {
  return [
    `- [${status}] **T2** 在真实浏览器中确认登录成功与失败提示`,
    '  - 对应需求：REQ-AUTH-001',
    '  - 环境：外部',
    '  - 依赖：T1',
    '  - 验证：补齐环境后按验证项 V2 取得观察证据。',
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
    ...(evidence.includes('工具执行') ? [['命令', command]] : []),
    ['通过标准', '运行声明命令，退出码为 0，并观察到预期结果。'],
    ['关联任务', tasks],
    ['对应需求', requirements],
  ].map(([label, value]) => `- ${label}：${value}`);
  return [`### ${id} ${title}`, '', ...fields, ...extraFields, ''].join('\n');
}

function tasksDocument({
  status = 'x',
  items = [verificationItem()],
  extraTasks = '',
} = {}) {
  return [
    '# 任务清单：add-login',
    '',
    '## 任务',
    '',
    taskBlock({ status }),
    extraTasks,
    ...(items.length === 0 ? [] : ['## 验证项', '', ...items]),
  ].join('\n');
}

function createGateProject({
  config = BASE_CONFIG,
  tasks = tasksDocument(),
  files = { 'src/app.js': 'export const value = 1;\n' },
} = {}) {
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

function verify(project, item = 'V1') {
  return project.run(['verify', '--change', 'add-login', '--item', item, '--json']);
}

function passedEvidenceOf(project) {
  const result = verify(project);
  assert.equal(result.status, 0, `真实执行应通过：${result.stdout}${result.stderr}`);
  return JSON.parse(result.stdout).evidence;
}

function reviewText({
  verdict = '通过',
  configured = 'acu/config.yaml 未配置检查命令，本轮没有可运行的已配置检查。',
  supplementary = '无。',
  verification = '- V1：当前通过；证据：E1（执行记录，退出码 0）。',
  external = '无。',
  blockers = verdict === '通过' ? '无' : '1. 验证项 V1 尚未取得当前有效证据，需要修复后复审。',
  basis = '逐条核对 REQ-AUTH-001 与验收场景：登录页接受邮箱与密码，输入正确时进入工作台；无漏实现、无偏离、无未要求行为。',
} = {}) {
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
    basis,
    '',
    '## 质量轴',
    '',
    '检查项目原则、可读性、复杂度、边界条件、错误处理、安全与测试质量，未发现阻塞项。',
    '',
    '## 已配置检查',
    '',
    configured,
    '',
    '## 补充验证',
    '',
    supplementary,
    '',
    '## 验证证据',
    '',
    verification,
    '',
    '## 外部与观察验收',
    '',
    external,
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

function writeReview(project, text) {
  project.write('acu/changes/add-login/review.md', text);
}

function reviewWithEvidence(record, options = {}) {
  return reviewText({
    verification: `- V1：当前通过；证据：${record.id}（执行记录，退出码 0）。`,
    supplementary: `- \`${record.command}\`：通过（退出码 0）；执行记录 ${record.id}。`,
    ...options,
  });
}

describe('审核与提交闸门：验证项与真实证据', () => {
  it('未登记但真实运行并有执行记录的补充验证可作为通过依据，审核通过后可以归档', () => {
    const project = createGateProject();
    try {
      const record = passedEvidenceOf(project);
      assert.equal(record.id, 'E1');
      writeReview(project, reviewWithEvidence(record));

      const validation = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(validation.status, 0, `审核报告应通过校验：${validation.stdout}${validation.stderr}`);
      assert.deepEqual(JSON.parse(validation.stdout), { version: 1, ok: true, issues: [] });

      const archived = project.run(['archive', 'add-login', '--json']);
      assert.equal(archived.status, 0, `有效证据与通过的审核应允许归档：${archived.stdout}${archived.stderr}`);
      assert.equal(JSON.parse(archived.stdout).ok, true);
      assert.equal(project.exists('acu/changes/add-login'), false);
      assert.equal(project.exists('acu/archive/add-login/review.md'), true);
    } finally {
      project.cleanup();
    }
  });

  it('没有执行记录的手写“通过”被拒绝；如实记录未运行并给出阻塞结论可以通过校验', () => {
    const project = createGateProject({
      tasks: tasksDocument({ status: ' ', items: [verificationItem()] }),
    });
    try {
      writeReview(
        project,
        reviewText({
          verification: '- V1：当前通过；证据：E1（执行记录，退出码 0）。',
          supplementary: `- \`${SUCCESS_COMMAND}\`：通过（退出码 0）；执行记录 E1。`,
        }),
      );

      const forged = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(forged.status, 1, '没有真实执行记录的手写通过必须被拒绝');
      const forgedIssues = JSON.parse(forged.stdout).issues;
      for (const code of [
        'review.unknown-evidence',
        'review.verification-status-mismatch',
        'review.verification-blocked',
      ]) {
        assert.ok(
          forgedIssues.some((issue) => issue.code === code),
          `应报告 ${code}：${forged.stdout}`,
        );
      }
      assert.ok(
        forgedIssues.some((issue) => issue.code === 'review.verification-blocked' && /not-run/.test(issue.message)),
        `应指出验证项未运行的阻断：${forged.stdout}`,
      );

      writeReview(
        project,
        reviewText({
          verdict: '阻塞',
          verification: '- V1：未运行，尚无验证证据。',
          supplementary: '无。',
          blockers: '1. 必需验证项 V1 未运行，尚未取得任何执行记录，需要实际运行后复审。',
        }),
      );
      const honest = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(honest.status, 0, `如实记录未运行并给出阻塞结论应通过结构校验：${honest.stdout}${honest.stderr}`);
      assert.deepEqual(JSON.parse(honest.stdout), { version: 1, ok: true, issues: [] });

      const archived = project.run(['archive', 'add-login', '--json']);
      assert.equal(archived.status, 1, '结论为阻塞时不得归档');
      assert.equal(JSON.parse(archived.stdout).code, 'archive.review-not-passed');
    } finally {
      project.cleanup();
    }
  });

  it('失败的执行记录阻止通过；如实记录失败并给出阻塞结论可以保留失败证据', () => {
    const project = createGateProject({
      tasks: tasksDocument({
        status: ' ',
        items: [verificationItem({ command: FAILURE_COMMAND })],
      }),
    });
    try {
      const failedRun = verify(project);
      assert.equal(failedRun.status, 1);
      const record = JSON.parse(failedRun.stdout).evidence;
      assert.equal(record.outcome, 'failed');
      assert.equal(record.exitCode, 3);

      writeReview(
        project,
        reviewText({
          verification: `- V1：当前通过；证据：${record.id}（执行记录，退出码 0）。`,
          supplementary: `- \`${FAILURE_COMMAND}\`：失败（退出码 3）；执行记录 ${record.id}。`,
        }),
      );
      const forged = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(forged.status, 1, '失败证据存在时不得写通过');
      const issues = JSON.parse(forged.stdout).issues;
      assert.ok(issues.some((issue) => issue.code === 'review.passed-with-failed-check'), forged.stdout);
      assert.ok(
        issues.some(
          (issue) => issue.code === 'review.verification-blocked' && /verification\.failed/.test(issue.message),
        ),
        `应报告失败验证阻断：${forged.stdout}`,
      );
      assert.ok(issues.some((issue) => issue.code === 'review.verification-status-mismatch'), forged.stdout);

      writeReview(
        project,
        reviewText({
          verdict: '阻塞',
          verification: `- V1：失败；证据：${record.id}（执行记录，退出码 3）。`,
          supplementary: `- \`${FAILURE_COMMAND}\`：失败（退出码 3）；执行记录 ${record.id}。`,
          blockers: '1. 验证项 V1 的真实执行失败（退出码 3），必须修复后重新取得当前通过证据。',
        }),
      );
      const honest = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(honest.status, 0, `如实记录失败并给出阻塞结论应通过：${honest.stdout}${honest.stderr}`);
    } finally {
      project.cleanup();
    }
  });

  it('输入变化后旧证据变为过期，旧通过结论不能继续通过校验或归档', () => {
    const project = createGateProject();
    try {
      const record = passedEvidenceOf(project);
      writeReview(project, reviewWithEvidence(record));
      assert.equal(project.run(['validate', '--change', 'add-login', '--json']).status, 0);

      project.write('src/app.js', 'export const value = 2;\n');
      const frozen = project.snapshot();

      const validation = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(validation.status, 1, '证据过期后审核不得继续通过校验');
      const issues = JSON.parse(validation.stdout).issues;
      assert.ok(
        issues.some((issue) => issue.code === 'review.verification-blocked' && /过期/.test(issue.message)),
        `应报告证据过期阻断：${validation.stdout}`,
      );
      assert.ok(
        issues.some((issue) => issue.code === 'review.verification-status-mismatch'),
        validation.stdout,
      );

      const archived = project.run(['archive', 'add-login', '--json']);
      assert.equal(archived.status, 1, '证据过期后不得归档');
      const payload = JSON.parse(archived.stdout);
      assert.equal(payload.ok, false);
      assert.ok(
        payload.issues.some((issue) => issue.code === 'review.verification-blocked'),
        archived.stdout,
      );
      assert.deepEqual(project.snapshot(), frozen, '被拒绝的归档不得改写任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('审核后重新执行产生新证据或配置改变都会使旧审核不再匹配当前状态，提交停止', () => {
    const evidenceChanged = createGateProject();
    try {
      const first = passedEvidenceOf(evidenceChanged);
      writeReview(evidenceChanged, reviewWithEvidence(first));
      assert.equal(evidenceChanged.run(['validate', '--change', 'add-login', '--json']).status, 0);

      const second = passedEvidenceOf(evidenceChanged);
      assert.notEqual(second.id, first.id);
      const validation = evidenceChanged.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(validation.status, 1, '审核后出现新的当前证据时旧审核不得继续通过');
      const issues = JSON.parse(validation.stdout).issues;
      assert.ok(
        issues.some(
          (issue) =>
            issue.code === 'review.verification-evidence-mismatch' &&
            issue.message.includes(second.id),
        ),
        validation.stdout,
      );

      const frozen = evidenceChanged.snapshot();
      const archived = evidenceChanged.run(['archive', 'add-login', '--json']);
      assert.equal(archived.status, 1, '证据在审核后改变时提交必须停止');
      assert.deepEqual(evidenceChanged.snapshot(), frozen);
    } finally {
      evidenceChanged.cleanup();
    }

    const configChanged = createGateProject({ config: CONFIG_WITH_TEST_CHECK });
    try {
      const record = passedEvidenceOf(configChanged);
      writeReview(
        configChanged,
        reviewWithEvidence(record, {
          configured: '- `npm test`：通过（退出码 0）。',
        }),
      );
      assert.equal(
        configChanged.run(['validate', '--change', 'add-login', '--json']).status,
        0,
        '配置与审核一致的报告应通过',
      );

      configChanged.write(
        'acu/config.yaml',
        CONFIG_WITH_TEST_CHECK.replace('test: npm test', 'test: npm run test:ci'),
      );
      const validation = configChanged.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(validation.status, 1, '审核后已配置检查改变时旧审核不得继续通过');
      const issues = JSON.parse(validation.stdout).issues;
      assert.ok(
        issues.some((issue) => issue.code === 'review.verification-blocked' && /过期/.test(issue.message)),
        validation.stdout,
      );

      const frozen = configChanged.snapshot();
      const archived = configChanged.run(['archive', 'add-login', '--json']);
      assert.equal(archived.status, 1, '配置在审核后改变时提交必须停止');
      assert.deepEqual(configChanged.snapshot(), frozen);
    } finally {
      configChanged.cleanup();
    }
  });

  it('未决的检查登记缺口阻止审核通过；明确判定不适用且验证证据仍有效后才可通过', () => {
    const project = createGateProject({
      tasks: tasksDocument({ items: [verificationItem({ command: 'npm test' })] }),
      files: {
        'package.json': `${JSON.stringify(
          { name: 'demo-project', private: true, scripts: { test: 'node -e "process.exit(0)"' } },
          null,
          2,
        )}\n`,
      },
    });
    try {
      const verified = verify(project);
      assert.equal(verified.status, 0, `真实 npm test 应通过：${verified.stdout}${verified.stderr}`);
      const record = JSON.parse(verified.stdout).evidence;
      writeReview(
        project,
        reviewWithEvidence(record, {
          supplementary: `- \`npm test\`：通过（退出码 0）；执行记录 ${record.id}。`,
        }),
      );

      const blocked = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(blocked.status, 1, '未决的检查登记缺口必须阻止审核通过');
      const issues = JSON.parse(blocked.stdout).issues;
      assert.ok(
        issues.some(
          (issue) =>
            issue.code === 'review.verification-blocked' &&
            /registration-gap/.test(issue.message),
        ),
        blocked.stdout,
      );

      const decided = project.run([
        'check-decision',
        '--change',
        'add-login',
        '--candidate',
        'test',
        '--decision',
        'not-applicable',
        '--confirm',
        '--json',
      ]);
      assert.equal(decided.status, 0, `记录不适用决定应成功：${decided.stdout}${decided.stderr}`);
      const validation = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(
        validation.status,
        0,
        `缺口关闭且验证证据仍有效时审核应通过：${validation.stdout}${validation.stderr}`,
      );
    } finally {
      project.cleanup();
    }
  });

  it('人工观察或外部说明不能冒充自动验证，也不能满足只接受观察证据的验证项', () => {
    const project = createGateProject({
      tasks: tasksDocument({
        extraTasks: externalTaskBlock({ status: ' ' }),
        items: [
          verificationItem(),
          verificationItem({
            id: 'V2',
            title: '真实浏览器中的登录体验',
            evidence: '观察证据',
            tasks: 'T2',
            extraFields: [
              '- 环境：外部',
              '- 环境前提：存在可用的真实浏览器',
              '- 观察方式：打开真实登录页，分别提交正确与错误凭据并记录可见结果。',
            ],
          }),
        ],
      }),
    });
    try {
      const record = passedEvidenceOf(project);
      writeReview(
        project,
        reviewText({
          verification: [
            `- V1：当前通过；证据：${record.id}（执行记录，退出码 0）。`,
            '- V2：当前通过；证据：用户口头确认已人工观察，没有执行记录。',
          ].join('\n'),
          external: '- V2：当前通过；证据：用户口头确认已人工观察，没有执行记录。',
          supplementary: `- \`${SUCCESS_COMMAND}\`：通过（退出码 0）；执行记录 ${record.id}。`,
        }),
      );
      const rejected = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(rejected.status, 1, '人工说明不能满足观察证据或替代自动执行证据');
      const issues = JSON.parse(rejected.stdout).issues;
      assert.ok(
        issues.some(
          (issue) =>
            issue.code === 'review.verification-status-mismatch' &&
            issue.message.includes('V2') &&
            /未运行/.test(issue.message),
        ),
        rejected.stdout,
      );
      assert.ok(
        issues.some(
          (issue) =>
            issue.code === 'review.verification-blocked' &&
            /V2/.test(issue.message),
        ),
        rejected.stdout,
      );

      writeReview(
        project,
        reviewText({
          verdict: '阻塞',
          verification: [
            `- V1：当前通过；证据：${record.id}（执行记录，退出码 0）。`,
            '- V2：未运行，尚无真实观察证据。',
          ].join('\n'),
          external:
            '- V2：未运行；外部前提尚未确认：存在可用的真实浏览器。',
          supplementary: `- \`${SUCCESS_COMMAND}\`：通过（退出码 0）；执行记录 ${record.id}。`,
          blockers: '1. 验证项 V2 需要真实浏览器中的观察证据，目前未运行，不能用口头或人工说明替代。',
        }),
      );
      const honest = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(honest.status, 0, `如实记录 V2 未运行并阻塞应通过校验：${honest.stdout}${honest.stderr}`);
    } finally {
      project.cleanup();
    }
  });

  it('结构不合法的执行记录不能作为验证证据，校验与归档都拒绝手写通过', () => {
    const project = createGateProject();
    try {
      project.write(
        'acu/changes/add-login/evidence/executions/E1.json',
        `${JSON.stringify({ id: 'E1', kind: 'execution-record', outcome: 'passed' }, null, 2)}\n`,
      );
      writeReview(project, reviewWithEvidence({ id: 'E1', command: SUCCESS_COMMAND }));

      const validation = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(validation.status, 1);
      const issues = JSON.parse(validation.stdout).issues;
      assert.ok(
        issues.some((issue) => issue.code === 'evidence.invalid-record'),
        validation.stdout,
      );

      const archived = project.run(['archive', 'add-login', '--json']);
      assert.equal(archived.status, 1);
      const payload = JSON.parse(archived.stdout);
      assert.equal(payload.code, 'archive.verification-invalid');
      assert.ok(
        payload.issues.some((issue) => issue.code === 'evidence.invalid-record'),
        archived.stdout,
      );
      assert.equal(project.exists('acu/changes/add-login'), true);
    } finally {
      project.cleanup();
    }
  });
});
