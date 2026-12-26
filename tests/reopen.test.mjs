import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const CHANGE_ID = 'add-login';
const TASKS_FILE = `acu/changes/${CHANGE_ID}/tasks.md`;
const REVIEW_FILE = `acu/changes/${CHANGE_ID}/review.md`;
const REOPENS_FILE = `acu/changes/${CHANGE_ID}/reopens.json`;
const EVIDENCE_FILE = `acu/changes/${CHANGE_ID}/evidence/executions/E1.json`;
const SUCCESS_COMMAND = 'node -e "process.exit(0)"';

const BASE_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证任务重开的示例项目。',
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

const TASKS = [
  '# 任务清单：add-login',
  '',
  '## 任务',
  '',
  '- [x] **T1** 建立登录表单的校验规则',
  '  - 对应需求：REQ-AUTH-001',
  '  - 依赖：无',
  '  - 验证：运行验证项 V1 的命令并核对结果。',
  '',
  '- [x] **T2** 实现登录失败提示',
  '  - 对应需求：REQ-AUTH-001',
  '  - 依赖：T1',
  '  - 验证：运行验证项 V1 的命令并核对错误提示。',
  '',
  '- [x] **T3** 接入登录失败后的跳转',
  '  - 对应需求：REQ-AUTH-001',
  '  - 依赖：T2',
  '  - 验证：运行验证项 V1 的命令并核对跳转。',
  '',
  '- [x] **T4** 补充登录页说明文案',
  '  - 对应需求：REQ-AUTH-001',
  '  - 依赖：无',
  '  - 验证：运行验证项 V1 的命令并核对文案。',
  '',
  '## 验证项',
  '',
  '### V1 登录入口的自动化回归',
  '',
  '- 证据方式：工具执行',
  `- 命令：${SUCCESS_COMMAND}`,
  '- 通过标准：运行声明命令，退出码为 0。',
  '- 关联任务：T1、T2、T3、T4',
  '- 对应需求：REQ-AUTH-001',
  '',
].join('\n');

/**
 * 建立一个四个任务均已勾选、V1 已真实执行并取得当前证据 E1 的临时变更。
 * 依赖链为 T1 → T2 → T3，T4 不依赖任何任务。
 */
function createReopenProject() {
  const project = createTempProject();
  project.write('acu/config.yaml', BASE_CONFIG);
  project.write(`acu/changes/${CHANGE_ID}/proposal.md`, PROPOSAL);
  project.write(`acu/changes/${CHANGE_ID}/specs/auth/spec.md`, DELTA);
  project.write(TASKS_FILE, TASKS);
  project.write('src/app.js', 'export const loginHint = "";\n');
  const verified = project.run(['verify', '--change', CHANGE_ID, '--item', 'V1', '--json']);
  assert.equal(verified.status, 0, `夹具应能生成当前执行记录 E1：${verified.stdout}${verified.stderr}`);
  return project;
}

/**
 * 生成一份轮次化审核报告。blockers 默认写一条带有「不实任务」与「关联验证项」的阻塞，
 * 证明已勾选任务 T2 实际未完成。verificationLine 可改成「证据过期」等当前真实状态。
 */
function reviewText({
  round = 1,
  verdict = '阻塞',
  blockers = 'B1：已勾选任务 T2 实际未完成登录失败提示，交付物缺失。不实任务：T2；关联验证项：V1。',
  closure,
  verificationLine = '- V1：当前通过；证据：E1（执行记录，退出码 0）。',
} = {}) {
  const lines = ['# 审核报告：add-login', '', `- 结论：${verdict}`, `- 轮次：${round}`, ''];
  lines.push(
    '## 审核范围与基线',
    '',
    '比较基线：无（非 Git 范围）；只审核本次变更引入的差异，不计无关既有代码与用户未提交改动。',
    '',
    '## 规范轴',
    '',
    '逐条核对 REQ-AUTH-001 与验收场景：登录页接受邮箱与密码，输入正确时进入工作台；发现 T2 的失败提示未实现。',
    '',
    '## 质量轴',
    '',
    '检查项目原则、可读性、复杂度、边界条件、错误处理、安全与测试质量，未发现其它问题。',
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
    verificationLine,
    '',
  );
  const effectiveClosure =
    closure !== undefined
      ? closure
      : round === 1
        ? '无（首轮审核，无上一轮阻塞项）。'
        : '无（上一轮无阻塞项）。';
  lines.push('## 旧阻塞关闭核对', '', effectiveClosure, '');
  lines.push('## 阻塞项', '', blockers, '');
  lines.push('## 建议项', '', '无。', '');
  return lines.join('\n');
}

function validateJson(project) {
  const result = project.run(['validate', '--change', CHANGE_ID, '--json']);
  return { status: result.status, payload: JSON.parse(result.stdout), stderr: result.stderr };
}

function issueCodes(result) {
  return result.payload.issues.map((issue) => issue.code);
}

function taskLine(project, taskId) {
  return project.read(TASKS_FILE).split('\n').find((line) => line.includes(`**${taskId}**`));
}

describe('审核阻塞项可关联被质疑的任务与验证项', () => {
  it('审核报告用「不实任务」与「关联验证项」引用存在的任务和验证项时通过校验', () => {
    const project = createReopenProject();
    try {
      project.write(REVIEW_FILE, reviewText());
      const result = validateJson(project);
      assert.equal(result.status, 0, `带关联引用的阻塞报告应合法：${JSON.stringify(result.payload.issues)}`);
      assert.deepEqual(result.payload.issues, []);
    } finally {
      project.cleanup();
    }
  });

  it('未知名任务、未知名验证项、缺少验证项引用或非法编号都被校验拒绝', () => {
    const project = createReopenProject();
    try {
      const cases = [
        {
          blocker: 'B1：已勾选任务实际未完成。不实任务：T9；关联验证项：V1。',
          code: 'review.unknown-task-reference',
        },
        {
          blocker: 'B1：已勾选任务实际未完成。不实任务：T2；关联验证项：V9。',
          code: 'review.unknown-verification-reference',
        },
        {
          blocker: 'B1：已勾选任务实际未完成。不实任务：T2。',
          code: 'review.false-task-without-verification',
        },
        {
          blocker: 'B1：已勾选任务实际未完成。不实任务：T0；关联验证项：V1。',
          code: 'review.invalid-false-task-reference',
        },
        {
          blocker: 'B1：验证项证据待重跑。关联验证项：V0。',
          code: 'review.invalid-verification-reference',
        },
      ];
      for (const testCase of cases) {
        project.write(REVIEW_FILE, reviewText({ blockers: testCase.blocker }));
        const result = validateJson(project);
        assert.equal(result.status, 1, `应拒绝：${testCase.blocker}`);
        assert.ok(
          issueCodes(result).includes(testCase.code),
          `应报告 ${testCase.code}，实际：${issueCodes(result).join('、')}`,
        );
      }
    } finally {
      project.cleanup();
    }
  });
});

describe('实现阶段可依据最新审核重开不实任务', () => {
  it('重开被质疑任务及其已完成下游，未依赖任务保持完成，旧审核与旧证据原样保留', () => {
    const project = createReopenProject();
    try {
      project.write(REVIEW_FILE, reviewText());
      assert.equal(project.run(['validate', '--change', CHANGE_ID]).status, 0, '首轮阻塞报告应合法');

      // 第二轮：先归档旧报告，再撰写带关闭核对的新报告；同一阻塞回归沿用 B1。
      const archived = project.run(['review-archive', '--change', CHANGE_ID, '--json']);
      assert.equal(archived.status, 0, `归档失败：${archived.stdout}${archived.stderr}`);
      project.write(
        REVIEW_FILE,
        reviewText({
          round: 2,
          closure:
            'B1：未关闭。证据：T2 的登录失败提示仍缺失，见 acu/changes/add-login/tasks.md；沿用原编号。',
        }),
      );
      assert.equal(project.run(['validate', '--change', CHANGE_ID]).status, 0, '第二轮阻塞报告应合法');

      const reviewBefore = project.read(REVIEW_FILE);
      const historyBefore = project.read(`acu/changes/${CHANGE_ID}/review-history/001.md`);
      const evidenceBefore = project.read(EVIDENCE_FILE);
      const tasksBefore = project.read(TASKS_FILE);

      const reason = 'T2 的登录失败提示未实现，审核第 2 轮 B1 证明任务不实。';
      const reopened = project.run([
        'reopen',
        '--change',
        CHANGE_ID,
        '--task',
        'T2',
        '--reason',
        reason,
        '--json',
      ]);
      assert.equal(reopened.status, 0, `重开失败：${reopened.stdout}${reopened.stderr}`);
      assert.equal(reopened.stderr, '');
      const payload = JSON.parse(reopened.stdout);
      assert.equal(payload.version, 1);
      assert.equal(payload.ok, true);
      assert.equal(payload.changeId, CHANGE_ID);
      assert.equal(payload.record.id, 'R1');
      assert.equal(payload.record.targetTask, 'T2');
      assert.deepEqual(payload.record.reopenedTasks, ['T2', 'T3']);
      assert.equal(payload.record.reason, reason);
      assert.equal(payload.record.reviewRound, 2);
      assert.deepEqual(payload.record.reviewBlockers, ['B1']);
      assert.match(payload.record.reopenedAt, /^\d{4}-\d{2}-\d{2}T/u);

      assert.match(taskLine(project, 'T1'), /^ {0,3}- \[x\] \*\*T1\*\*/u, '前置依赖 T1 不在重开范围，保持完成');
      assert.match(taskLine(project, 'T2'), /^ {0,3}- \[ \] \*\*T2\*\*/u, '被质疑任务重开为未完成');
      assert.match(taskLine(project, 'T3'), /^ {0,3}- \[ \] \*\*T3\*\*/u, '依赖 T2 且已完成的后续任务一并重开');
      assert.match(taskLine(project, 'T4'), /^ {0,3}- \[x\] \*\*T4\*\*/u, '未依赖被重开任务的任务保持完成');

      // 不自动新增任务，不重排、不重新编号；只改受影响的复选框。
      const taskIdsAfter = [...project.read(TASKS_FILE).matchAll(/\*\*(T\d+)\*\*/gu)].map(
        (match) => match[1],
      );
      assert.deepEqual(taskIdsAfter, ['T1', 'T2', 'T3', 'T4']);
      const expectedTasks = tasksBefore
        .replace(/- \[x\] \*\*T2\*\*/u, '- [ ] **T2**')
        .replace(/- \[x\] \*\*T3\*\*/u, '- [ ] **T3**');
      assert.equal(project.read(TASKS_FILE), expectedTasks, '重开只修改受影响任务的复选框');

      assert.equal(project.read(REVIEW_FILE), reviewBefore, '重开不得改写最新审核报告');
      assert.equal(
        project.read(`acu/changes/${CHANGE_ID}/review-history/001.md`),
        historyBefore,
        '重开不得改写旧审核历史',
      );
      assert.equal(project.read(EVIDENCE_FILE), evidenceBefore, '重开不得删除或改写旧完成证据');

      const records = JSON.parse(project.read(REOPENS_FILE));
      assert.equal(records.version, 1);
      assert.equal(records.changeId, CHANGE_ID);
      assert.equal(records.records.length, 1);
      assert.deepEqual(records.records[0], payload.record, '落盘记录必须与命令输出一致');

      const validated = validateJson(project);
      assert.equal(validated.status, 0, `重开后的依赖一致状态应通过校验：${JSON.stringify(validated.payload.issues)}`);

      const state = project.run(['verification', '--change', CHANGE_ID, '--json']);
      const parsedState = JSON.parse(state.stdout);
      assert.equal(parsedState.taskCompletion.completed, 2, '重开后任务完成数为 2');
      assert.equal(parsedState.evidence.length, 1, '旧执行记录仍在只读状态中可读取');
      assert.equal(parsedState.evidence[0].id, 'E1');
    } finally {
      project.cleanup();
    }
  });

  it('依赖未完成却仍勾选的下游任务会被校验拒绝，不能当作可继续验收的状态', () => {
    const project = createReopenProject();
    try {
      project.write(REVIEW_FILE, reviewText());
      const reopened = project.run([
        'reopen',
        '--change',
        CHANGE_ID,
        '--task',
        'T2',
        '--reason',
        '依据审核 B1 重开不实任务。',
      ]);
      assert.equal(reopened.status, 0, reopened.stderr);

      // 人为把依赖未完成的 T3 重新勾选，模拟绕过重开闭包的不一致清单。
      project.write(
        TASKS_FILE,
        project.read(TASKS_FILE).replace('- [ ] **T3**', '- [x] **T3**'),
      );
      const result = validateJson(project);
      assert.equal(result.status, 1, '依赖未完成却仍完成的下游任务必须被拒绝');
      const issue = result.payload.issues.find(
        (candidate) => candidate.code === 'task.completed-with-incomplete-dependency',
      );
      assert.ok(issue, `应报告 task.completed-with-incomplete-dependency：${issueCodes(result).join('、')}`);
      assert.match(issue.message, /T3/u);
      assert.match(issue.message, /T2/u);

      const state = project.run(['verification', '--change', CHANGE_ID, '--json']);
      assert.equal(state.status, 1, '校验不通过的任务清单不能产出可继续验收的状态');
      assert.equal(JSON.parse(state.stdout).ok, false);
    } finally {
      project.cleanup();
    }
  });

  it('仅在审核中记录证据过期不足以授权重开；旧完成状态不会被自动取消', () => {
    const project = createReopenProject();
    try {
      // 改代码使 V1 的证据过期：任务勾选不应自动改变。
      project.write('src/app.js', 'export const loginHint = "changed after verification";\n');
      const staleState = project.run(['verification', '--change', CHANGE_ID, '--json']);
      assert.equal(staleState.status, 1, '证据过期形成验证阻断');
      const parsedStale = JSON.parse(staleState.stdout);
      assert.ok(
        parsedStale.verificationBlocks.some((block) => block.code === 'verification.stale'),
        '应报告 verification.stale',
      );
      assert.equal(parsedStale.taskCompletion.completed, 4, '仅证据过期不自动取消任务完成');
      assert.match(taskLine(project, 'T2'), /^ {0,3}- \[x\] \*\*T2\*\*/u, '证据过期后任务勾选保持不变');

      project.write(
        REVIEW_FILE,
        reviewText({
          verificationLine: '- V1：证据过期；证据：E1（执行记录，退出码 0）。',
          blockers: 'B1：验证项 V1 的证据已过期，需要重新运行；没有发现任务交付不实。关联验证项：V1。',
        }),
      );
      assert.equal(
        project.run(['validate', '--change', CHANGE_ID]).status,
        0,
        '只声明证据过期与关联验证项的阻塞报告应合法',
      );
      const before = project.snapshot();
      const result = project.run([
        'reopen',
        '--change',
        CHANGE_ID,
        '--task',
        'T2',
        '--reason',
        '验证证据过期，需要重跑。',
        '--json',
      ]);
      assert.equal(result.status, 1, '仅证据过期不得重开任务');
      assert.equal(result.stderr, '');
      const payload = JSON.parse(result.stdout);
      assert.equal(payload.ok, false);
      assert.equal(payload.code, 'reopen.task-not-challenged');
      assert.deepEqual(project.snapshot(), before, '被拒绝的重开不得修改任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('没有最新审核、任务未完成或任务未被审核质疑时拒绝重开且不写文件', () => {
    const project = createReopenProject();
    try {
      const before = project.snapshot();
      const missingReview = project.run([
        'reopen',
        '--change',
        CHANGE_ID,
        '--task',
        'T2',
        '--reason',
        '依据最新审核重开。',
        '--json',
      ]);
      assert.equal(missingReview.status, 1);
      assert.equal(JSON.parse(missingReview.stdout).code, 'reopen.review-missing');
      assert.deepEqual(project.snapshot(), before, '缺少审核时不得写文件');

      project.write(REVIEW_FILE, reviewText());
      const beforeRejected = project.snapshot();
      const unknownTask = project.run([
        'reopen',
        '--change',
        CHANGE_ID,
        '--task',
        'T9',
        '--reason',
        '依据最新审核重开。',
        '--json',
      ]);
      assert.equal(unknownTask.status, 1);
      assert.equal(JSON.parse(unknownTask.stdout).code, 'reopen.task-not-found');

      const unchallenged = project.run([
        'reopen',
        '--change',
        CHANGE_ID,
        '--task',
        'T1',
        '--reason',
        '依据最新审核重开。',
        '--json',
      ]);
      assert.equal(unchallenged.status, 1);
      assert.equal(JSON.parse(unchallenged.stdout).code, 'reopen.task-not-challenged');
      assert.deepEqual(project.snapshot(), beforeRejected, '拒绝时不得修改任务或写入记录');

      const missingReason = project.run(['reopen', '--change', CHANGE_ID, '--task', 'T2']);
      assert.equal(missingReason.status, 2, '缺少 --reason 是用法错误');
      assert.match(missingReason.stderr, /--reason/u);

      assert.equal(project.run(['--help']).status, 0);
    } finally {
      project.cleanup();
    }
  });
});

describe('重开记录自身也受校验保护', () => {
  it('被篡改或不合法的重开记录会让 acu validate 失败，而不是被忽略', () => {
    const project = createReopenProject();
    try {
      project.write(REVIEW_FILE, reviewText());
      const reopened = project.run([
        'reopen',
        '--change',
        CHANGE_ID,
        '--task',
        'T2',
        '--reason',
        '依据审核 B1 重开不实任务。',
        '--json',
      ]);
      assert.equal(reopened.status, 0, reopened.stderr);
      const records = JSON.parse(project.read(REOPENS_FILE));
      records.records[0].reason = '   ';
      project.write(REOPENS_FILE, `${JSON.stringify(records, null, 2)}\n`);

      const result = validateJson(project);
      assert.equal(result.status, 1, '原因缺失的重开记录应被拒绝');
      assert.ok(
        issueCodes(result).includes('reopen.invalid-records'),
        `应报告 reopen.invalid-records：${issueCodes(result).join('、')}`,
      );
    } finally {
      project.cleanup();
    }
  });
});
