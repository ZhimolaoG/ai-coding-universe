import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const CHANGE_ID = 'legacy-login';
const CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: legacy-project',
  '  summary: 用于验证旧活跃变更迁移的作品。',
  '',
].join('\n');

const PROPOSAL = [
  `# 变更提案：${CHANGE_ID}`,
  '',
  `- 变更 ID：${CHANGE_ID}`,
  '- 规模：中',
  '- 适用流程：需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交',
  '- 跳过阶段：无',
  '- 跳过原因：无',
  '- 基线提交：无',
  '',
  '## 背景与问题',
  '',
  '登录入口需要表单校验。',
  '',
  '## 目标',
  '',
  '交付带校验提示的登录入口。',
  '',
  '## 预期结果',
  '',
  '- 登录表单在输入不合法时给出提示。',
  '',
  '## 范围',
  '',
  '### 包含',
  '',
  '- 登录表单校验与提示。',
  '',
  '### 不包含',
  '',
  '- 注册与找回密码。',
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

/** 升级前的任务清单：只有任务与文字验证标准，没有结构化验证项。 */
const LEGACY_TASKS = [
  `# 任务清单：${CHANGE_ID}`,
  '',
  '## 任务',
  '',
  '- [x] **T1** 完成登录表单校验',
  '  - 对应需求：REQ-AUTH-001',
  '  - 依赖：无',
  '  - 验证：运行 npm test，并人工确认错误提示。',
  '',
].join('\n');

/** 升级前的审核报告：只有旧的自动检查文字与手写通过结论。 */
const LEGACY_REVIEW = [
  `# 审核报告：${CHANGE_ID}`,
  '',
  '- 结论：通过',
  '',
  '## 审核范围与基线',
  '',
  '- 比较基线：无（非 Git 范围）。',
  '',
  '## 规范轴',
  '',
  '已逐条核对 REQ-AUTH-001 的验收场景：满足。',
  '',
  '## 质量轴',
  '',
  '未发现阻塞问题。',
  '',
  '## 自动检查',
  '',
  '- `npm test`：通过（退出码 0）。',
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

/** 升级前的阻塞报告：旧编号列表没有稳定 B#，仍必须原样保留。 */
const LEGACY_BLOCKED_REVIEW = LEGACY_REVIEW.replace(
  '- 结论：通过',
  '- 结论：阻塞',
).replace(
  '## 阻塞项\n\n无',
  '## 阻塞项\n\n1. 登录表单的提示尚未核对，见 `src/login.ts`；修复后复审。',
);

const VERIFY_COMMAND = 'node -e "process.exit(0)"';

/** 由用户在任务阶段确认后补录的验证项；既有 T1 编号与 [x] 原样保留。 */
const BACKFILLED_TASKS = [
  LEGACY_TASKS.trimEnd(),
  '',
  '## 验证项',
  '',
  '### V1 登录表单校验通过',
  '',
  '- 证据方式：工具执行',
  `- 命令：${VERIFY_COMMAND}`,
  '- 通过标准：命令退出码为 0，确认登录表单校验通过。',
  '- 关联任务：T1',
  '- 对应需求：REQ-AUTH-001',
  '',
].join('\n');

function newReviewText({ round = 2, closure = '无（上一轮旧格式报告没有稳定编号的阻塞项，原报告原样保留。）' } = {}) {
  return [
    `# 审核报告：${CHANGE_ID}`,
    '',
    '- 结论：通过',
    `- 轮次：${round}`,
    '',
    '## 审核范围与基线',
    '',
    '- 比较基线：无（非 Git 范围）。',
    '',
    '## 规范轴',
    '',
    '已逐条核对 REQ-AUTH-001 的验收场景：满足。',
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
    `- ${`\`${VERIFY_COMMAND}\``}：通过（退出码 0）；验证项 V1；执行记录 E1。`,
    '',
    '## 验证证据',
    '',
    '- V1：当前通过；证据：E1。',
    '',
    '## 阻塞项',
    '',
    '无',
    '',
    '## 旧阻塞关闭核对',
    '',
    closure,
    '',
    '## 建议项',
    '',
    '无',
    '',
  ].join('\n');
}

function createLegacyProject({ tasks = LEGACY_TASKS, review = LEGACY_REVIEW } = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', CONFIG);
  project.write(`acu/changes/${CHANGE_ID}/proposal.md`, PROPOSAL);
  project.write(`acu/changes/${CHANGE_ID}/specs/auth/spec.md`, DELTA);
  if (tasks !== null) {
    project.write(`acu/changes/${CHANGE_ID}/tasks.md`, tasks);
  }
  if (review !== null) {
    project.write(`acu/changes/${CHANGE_ID}/review.md`, review);
  }
  return project;
}

describe('旧活跃变更迁移：公开状态与闸门', () => {
  it('只读验证状态明确给出需要迁移与缺少的具体产物，不把旧勾选或旧通过当成证据', () => {
    const project = createLegacyProject();
    try {
      const before = project.snapshot();
      const result = project.run(['verification', '--change', CHANGE_ID, '--json']);
      assert.equal(result.status, 1, `需要迁移的旧变更应以 1 退出：${result.stdout}${result.stderr}`);
      assert.equal(result.stderr, '');
      const state = JSON.parse(result.stdout);
      assert.equal(state.version, 1);
      assert.equal(state.ok, true);
      assert.equal(state.taskCompletion.state, 'complete', '旧 [x] 仍是任务完成事实');
      assert.equal(state.currentlyVerified, false, '旧 [x] 与旧文字通过不能变成当前验证通过');
      assert.deepEqual(state.evidence, [], '旧报告没有被升级成执行记录或观察证据');
      assert.equal(state.migration.version, 1);
      assert.equal(state.migration.required, true);
      assert.deepEqual(
        state.migration.gaps.map((gap) => gap.code),
        [
          'migration.verification-items-missing',
          'migration.current-evidence-missing',
          'migration.new-review-missing',
        ],
      );
      for (const gap of state.migration.gaps) {
        assert.match(gap.message, /补录|重新|保留|审核/u);
      }
      assert.match(JSON.stringify(state.migration), /验证项/u);
      assert.match(JSON.stringify(state.migration), /证据/u);
      assert.match(JSON.stringify(state.migration), /审核/u);
      assert.deepEqual(project.snapshot(), before, '只读状态不得改写旧任务、旧报告或任何用户产物');
    } finally {
      project.cleanup();
    }
  });

  it('状态命令把旧活跃变更标为需要迁移并导向任务阶段，不静默导向审核或提交', () => {
    const project = createLegacyProject();
    try {
      const before = project.snapshot();
      const result = project.run(['status', '--json']);
      assert.equal(result.status, 0, result.stderr);
      const change = JSON.parse(result.stdout).changes[0];
      assert.equal(change.stage, '需要迁移');
      assert.equal(change.next, '/acu-tasks');
      assert.equal(change.migration.version, 1);
      assert.equal(change.migration.required, true);
      assert.match(change.reason, /需要迁移/u);
      assert.match(change.reason, /补录|验证项/u);
      assert.ok(!/下一步：\/acu-commit/.test(project.run(['status']).stdout));

      const human = project.run(['status']);
      assert.equal(human.status, 0, human.stderr);
      assert.match(human.stdout, /需要迁移/u);
      assert.match(human.stdout, /\/acu-tasks/u);
      assert.match(human.stdout, /旧.*(?:报告|通过)|不会.*升级/u);
      assert.deepEqual(project.snapshot(), before, 'status 只读，不得自动补录或改写任何产物');
    } finally {
      project.cleanup();
    }
  });

  it('校验入口对旧活跃变更报告可定位的 migration.required，并保持全部旧产物零修改', () => {
    const project = createLegacyProject();
    try {
      const before = project.snapshot();
      const result = project.run(['validate', '--change', CHANGE_ID, '--json']);
      assert.equal(result.status, 1, `旧活跃变更不能通过校验继续：${result.stdout}${result.stderr}`);
      assert.equal(result.stderr, '');
      const payload = JSON.parse(result.stdout);
      assert.equal(payload.ok, false);
      const issue = payload.issues.find((candidate) => candidate.code === 'migration.required');
      assert.ok(issue, `应报告 migration.required：${result.stdout}`);
      assert.equal(issue.changeId, CHANGE_ID);
      assert.match(issue.file, /^acu\/changes\/legacy-login\/(tasks|review)\.md$/u);
      assert.match(issue.message, /需要迁移/u);
      assert.match(issue.message, /验证项/u);
      assert.match(issue.message, /审核/u);
      assert.match(issue.message, /不会.*(?:升级|转成)|不.*升级/u);
      assert.deepEqual(project.snapshot(), before, '迁移核对只读，不得为了迁移改写旧产物');
    } finally {
      project.cleanup();
    }
  });

  it('归档闸门阻止旧活跃变更继续并保留旧任务、旧报告与主规格原样', () => {
    const project = createLegacyProject();
    try {
      project.write('acu/specs/auth/spec.md', '# 登录\n');
      const before = project.snapshot();
      const result = project.run(['archive', CHANGE_ID, '--json']);
      assert.equal(result.status, 1, `需要迁移的旧变更不能归档：${result.stdout}${result.stderr}`);
      assert.equal(result.stderr, '');
      const payload = JSON.parse(result.stdout);
      assert.equal(payload.ok, false);
      assert.equal(payload.code, 'archive.migration-required');
      assert.match(payload.message, /需要迁移/u);
      assert.match(payload.message, /补录|验证项/u);
      assert.deepEqual(project.snapshot(), before, '被迁移闸门拒绝的归档不得移动或改写任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('旧格式审核可以原样保留为历史，不改成新格式也不丢失旧结论与自动检查文字', () => {
    const project = createLegacyProject();
    try {
      const archivedFile = `acu/changes/${CHANGE_ID}/review-history/001.md`;
      const result = project.run(['review-archive', '--change', CHANGE_ID, '--json']);
      assert.equal(result.status, 0, `旧报告应能原样保留：${result.stdout}${result.stderr}`);
      const payload = JSON.parse(result.stdout);
      assert.equal(payload.ok, true);
      assert.equal(payload.archivedRound, 1);
      assert.equal(payload.nextRound, 2);
      assert.equal(payload.archivedFile, archivedFile);
      assert.equal(project.exists(`acu/changes/${CHANGE_ID}/review.md`), false);
      assert.equal(project.read(archivedFile), LEGACY_REVIEW, '历史文件必须逐字节保留旧报告原文');
      assert.ok(!project.read(archivedFile).includes('- 轮次：'));
      assert.match(project.read(archivedFile), /自动检查/u);

      const state = JSON.parse(
        project.run(['verification', '--change', CHANGE_ID, '--json']).stdout,
      );
      assert.equal(state.migration.required, true, '旧任务仍缺少验证项，迁移尚未完成');
      assert.ok(
        !state.migration.gaps.some((gap) => gap.code === 'migration.new-review-missing'),
        '旧报告已保留后，等待撰写新审核不是旧格式残留',
      );
      assert.ok(state.migration.gaps.some((gap) => gap.artifact === 'current-evidence'));
    } finally {
      project.cleanup();
    }
  });

  it('补录验证项、由实现阶段取得新证据并撰写新审核后可以继续归档，旧阻塞报告仍原样保留', () => {
    const project = createLegacyProject();
    try {
      project.write(`acu/changes/${CHANGE_ID}/review.md`, LEGACY_BLOCKED_REVIEW);
      const archived = project.run(['review-archive', '--change', CHANGE_ID, '--json']);
      assert.equal(archived.status, 0, `旧阻塞报告必须能原样保留：${archived.stdout}${archived.stderr}`);
      assert.equal(archived.stderr, '');

      project.write(`acu/changes/${CHANGE_ID}/tasks.md`, BACKFILLED_TASKS);
      const beforeVerify = JSON.parse(
        project.run(['verification', '--change', CHANGE_ID, '--json']).stdout,
      );
      assert.equal(beforeVerify.taskCompletion.state, 'complete', '补录验证项不自动取消旧 [x]');
      assert.equal(beforeVerify.migration.required, false, '补录新格式验证项后不再是旧任务格式');
      assert.equal(beforeVerify.currentlyVerified, false, '旧勾选不会自动变成当前通过');
      assert.equal(beforeVerify.evidence.length, 0, '补录验证项不会凭空生成执行记录');
      assert.ok(beforeVerify.verificationBlocks.some((block) => block.code === 'verification.not-run'));

      const validatedTasks = project.run(['validate', '--change', CHANGE_ID, '--json']);
      assert.equal(
        validatedTasks.status,
        1,
        `补录验证项不会让旧勾选凭空取得成功证据：${validatedTasks.stdout}${validatedTasks.stderr}`,
      );
      assert.ok(
        JSON.parse(validatedTasks.stdout).issues.some(
          (issue) => issue.code === 'task.completed-without-verification-evidence',
        ),
        validatedTasks.stdout,
      );

      const verified = project.run(['verify', '--change', CHANGE_ID, '--item', 'V1', '--json']);
      assert.equal(verified.status, 0, `实现阶段应能真实执行并保存新证据：${verified.stdout}${verified.stderr}`);
      const afterVerify = JSON.parse(
        project.run(['verification', '--change', CHANGE_ID, '--json']).stdout,
      );
      assert.equal(afterVerify.currentlyVerified, true);
      assert.equal(afterVerify.evidence.length, 1);
      assert.equal(afterVerify.evidence[0].kind, 'execution-record');
      assert.equal(afterVerify.evidence[0].current, true);
      assert.equal(afterVerify.migration.required, false);

      project.write(`acu/changes/${CHANGE_ID}/review.md`, newReviewText());
      const validatedReview = project.run(['validate', '--change', CHANGE_ID, '--json']);
      assert.equal(
        validatedReview.status,
        0,
        `旧报告已冻结为历史后，新格式审核应能继续：${validatedReview.stdout}${validatedReview.stderr}`,
      );

      const archivedResult = project.run(['archive', CHANGE_ID, '--json']);
      assert.equal(archivedResult.status, 0, `迁移完成后应能归档：${archivedResult.stdout}${archivedResult.stderr}`);
      const historyFile = `acu/archive/${CHANGE_ID}/review-history/001.md`;
      assert.equal(project.exists(`acu/changes/${CHANGE_ID}`), false);
      assert.equal(project.read(historyFile), LEGACY_BLOCKED_REVIEW, '旧阻塞报告原文跨归档保持不变');
      assert.equal(project.exists(historyFile.replace('001.md', '002.md')), false);
      assert.match(project.read(`acu/archive/${CHANGE_ID}/review.md`), /- 轮次：2/u);
      assert.match(project.read(`acu/archive/${CHANGE_ID}/tasks.md`), /- \[x\] \*\*T1\*\*/u);
      assert.equal(project.run(['validate']).status, 0, '归档完成后项目仍应保持有效');
    } finally {
      project.cleanup();
    }
  });

  it('新格式变更尚未运行验证或尚无审核时只报正常未运行阻断，不误报需要迁移', () => {
    const project = createLegacyProject({ tasks: BACKFILLED_TASKS, review: null });
    try {
      const verified = project.run(['verification', '--change', CHANGE_ID, '--json']);
      assert.equal(verified.status, 1, '新格式尚未运行验证仍应被正常验证阻断');
      const state = JSON.parse(verified.stdout);
      assert.equal(state.migration.version, 1);
      assert.equal(state.migration.required, false);
      assert.deepEqual(state.migration.gaps, []);
      assert.equal(state.currentlyVerified, false);
      assert.deepEqual(
        state.verificationBlocks.map((block) => block.code),
        ['verification.not-run'],
      );
      const status = JSON.parse(project.run(['status', '--json']).stdout).changes[0];
      assert.equal(status.stage, '审核');
      assert.equal(status.next, '/acu-review');
      assert.equal(status.migration, null);
      const validated = project.run(['validate', '--change', CHANGE_ID, '--json']);
      assert.equal(validated.status, 1, '旧勾选尚未取得成功证据时不能宣告任务完成');
      assert.ok(
        JSON.parse(validated.stdout).issues.some(
          (issue) => issue.code === 'task.completed-without-verification-evidence',
        ),
        validated.stdout,
      );
    } finally {
      project.cleanup();
    }
  });

  it('旧任务清单尚无审核时也同样需要迁移，补录验证项后旧勾选仍只是任务完成事实', () => {
    const project = createLegacyProject({ review: null });
    try {
      const before = JSON.parse(
        project.run(['verification', '--change', CHANGE_ID, '--json']).stdout,
      );
      assert.equal(before.migration.required, true);
      assert.deepEqual(
        before.migration.gaps.map((gap) => gap.code),
        ['migration.verification-items-missing', 'migration.current-evidence-missing'],
      );
      const status = JSON.parse(project.run(['status', '--json']).stdout).changes[0];
      assert.equal(status.stage, '需要迁移');
      assert.equal(status.next, '/acu-tasks');
      assert.match(status.reason, /需要迁移/u);

      project.write(`acu/changes/${CHANGE_ID}/tasks.md`, BACKFILLED_TASKS);
      const after = JSON.parse(
        project.run(['verification', '--change', CHANGE_ID, '--json']).stdout,
      );
      assert.equal(after.migration.required, false);
      assert.equal(after.taskCompletion.state, 'complete');
      assert.equal(after.currentlyVerified, false);
      assert.equal(after.evidence.length, 0);
      assert.equal(after.verificationBlocks[0].code, 'verification.not-run');
    } finally {
      project.cleanup();
    }
  });

  it('新格式验证证据齐全但当前审核仍是旧格式时仍要求迁移，旧报告不能继续导向提交', () => {
    const project = createLegacyProject({ tasks: BACKFILLED_TASKS });
    try {
      const verified = project.run(['verify', '--change', CHANGE_ID, '--item', 'V1', '--json']);
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      const state = JSON.parse(
        project.run(['verification', '--change', CHANGE_ID, '--json']).stdout,
      );
      assert.equal(state.currentlyVerified, true);
      assert.equal(state.migration.required, true);
      assert.deepEqual(
        state.migration.gaps.map((gap) => gap.code),
        ['migration.new-review-missing'],
      );
      const change = JSON.parse(project.run(['status', '--json']).stdout).changes[0];
      assert.equal(change.stage, '需要迁移');
      assert.equal(change.next, '/acu-review');
      assert.match(change.reason, /旧格式|旧报告|新审核/u);
      const validation = project.run(['validate', '--change', CHANGE_ID, '--json']);
      assert.equal(validation.status, 1);
      assert.ok(
        JSON.parse(validation.stdout).issues.some((issue) => issue.code === 'migration.required'),
      );
      const before = project.snapshot();
      const archived = project.run(['archive', CHANGE_ID, '--json']);
      assert.equal(archived.status, 1);
      assert.equal(JSON.parse(archived.stdout).code, 'archive.migration-required');
      assert.deepEqual(project.snapshot(), before);
    } finally {
      project.cleanup();
    }
  });

  it('已归档的旧格式历史不参与活跃迁移校验，内容保持可读且一个字节都不改写', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      const tasks = `acu/archive/legacy-done/tasks.md`;
      const review = `acu/archive/legacy-done/review.md`;
      project.write(tasks, LEGACY_TASKS.replaceAll(CHANGE_ID, 'legacy-done'));
      project.write(review, LEGACY_BLOCKED_REVIEW.replaceAll(CHANGE_ID, 'legacy-done'));
      const before = project.snapshot();

      const validation = project.run(['validate']);
      assert.equal(validation.status, 0, validation.stderr);
      const status = JSON.parse(project.run(['status', '--json']).stdout);
      assert.deepEqual(status.changes, []);
      const verification = project.run(['verification', '--change', 'legacy-done', '--json']);
      assert.equal(verification.status, 1);
      assert.equal(JSON.parse(verification.stdout).code, 'change.not-found');
      assert.deepEqual(project.snapshot(), before, '活跃命令不得迁移或改写归档历史');
      assert.equal(project.read(tasks), before[tasks]);
      assert.equal(project.read(review), before[review]);
      assert.match(project.read(review), /- 结论：阻塞/u);
      assert.match(project.read(review), /## 自动检查/u);
      assert.ok(!project.read(review).includes('- 轮次：'));
    } finally {
      project.cleanup();
    }
  });
});
