import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const CHANGE_ID = 'add-login';
const REVIEW_FILE = `acu/changes/${CHANGE_ID}/review.md`;
const SUCCESS_COMMAND = 'node -e "process.exit(0)"';

const BASE_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证审核历史的示例项目。',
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
  '## 验证项',
  '',
  '### V1 登录表单校验通过',
  '',
  '- 证据方式：工具执行',
  `- 命令：${SUCCESS_COMMAND}`,
  '- 通过标准：运行声明命令，退出码为 0。',
  '- 关联任务：T1',
  '- 对应需求：REQ-AUTH-001',
  '',
].join('\n');

/** 建立一个验证项 V1 已真实执行并取得当前证据 E1 的临时变更。 */
function createHistoryProject() {
  const project = createTempProject();
  project.write('acu/config.yaml', BASE_CONFIG);
  project.write(`acu/changes/${CHANGE_ID}/proposal.md`, PROPOSAL);
  project.write(`acu/changes/${CHANGE_ID}/specs/auth/spec.md`, DELTA);
  project.write(`acu/changes/${CHANGE_ID}/tasks.md`, TASKS);
  const verified = project.run(['verify', '--change', CHANGE_ID, '--item', 'V1', '--json']);
  assert.equal(verified.status, 0, `夹具应能生成当前执行记录 E1：${verified.stdout}${verified.stderr}`);
  return project;
}

/**
 * 生成一份审核报告。round 省略时不写轮次行（旧格式）。
 * blockers/closure 为 null 时省略对应章节。
 */
function reviewText({
  round,
  verdict = '通过',
  blockers = verdict === '通过' ? '无' : 'B1：默认阻塞项，需修复后复审。',
  closure,
  suggestions = '无',
} = {}) {
  const lines = ['# 审核报告：add-login', '', `- 结论：${verdict}`];
  if (round !== undefined) {
    lines.push(`- 轮次：${round}`);
  }
  lines.push(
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
    'acu/config.yaml 未配置检查命令，本轮没有可运行的已配置检查。',
    '',
    '## 补充验证',
    '',
    '无。',
    '',
    '## 验证证据',
    '',
    '- V1：当前通过；证据：E1（执行记录，退出码 0）。',
    '',
  );
  const effectiveClosure =
    closure !== undefined
      ? closure
      : round !== undefined
        ? round === 1
          ? '无（首轮审核，无上一轮阻塞项）。'
          : '无（上一轮无阻塞项）。'
        : undefined;
  if (effectiveClosure !== undefined && effectiveClosure !== null) {
    lines.push('## 旧阻塞关闭核对', '', effectiveClosure ?? '', '');
  }
  if (blockers !== null) {
    lines.push('## 阻塞项', '', blockers, '');
  }
  lines.push('## 建议项', '', suggestions, '');
  return lines.join('\n');
}

function writeReview(project, text) {
  project.write(REVIEW_FILE, text);
}

function archiveRound(project) {
  const result = project.run(['review-archive', '--change', CHANGE_ID, '--json']);
  assert.equal(result.status, 0, `归档上一轮审核失败：${result.stdout}${result.stderr}`);
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
}

function expectInvalid(project, ...codes) {
  const result = project.run(['validate', '--change', CHANGE_ID]);
  assert.equal(result.status, 1, `应校验失败并报告 ${codes.join('、')}；stdout：${result.stdout}`);
  assert.equal(result.stdout, '');
  for (const code of codes) {
    assert.ok(result.stderr.includes(`[${code}]`), `应报告 ${code}：${result.stderr}`);
  }
  return result;
}

describe('审核历史：开始新一轮前保留完整旧报告', () => {
  it('先归档再撰写：上一轮完整报告原样进入不可变历史，当前 review.md 仍是唯一最新结论', () => {
    const project = createHistoryProject();
    try {
      const first = reviewText({ round: 1 });
      writeReview(project, first);
      assert.equal(project.run(['validate']).status, 0, '首轮新格式报告应合法');

      const archived = archiveRound(project);
      assert.equal(archived.version, 1);
      assert.equal(archived.ok, true);
      assert.equal(archived.changeId, CHANGE_ID);
      assert.equal(archived.archivedRound, 1);
      assert.equal(archived.archivedFile, `acu/changes/${CHANGE_ID}/review-history/001.md`);
      assert.equal(archived.nextRound, 2);

      assert.equal(project.exists(REVIEW_FILE), false, '归档后当前 review.md 暂时不存在，等待撰写新一轮');
      assert.equal(project.exists(`acu/changes/${CHANGE_ID}/review-history/001.md`), true);
      assert.equal(
        project.read(`acu/changes/${CHANGE_ID}/review-history/001.md`),
        first,
        '历史文件必须逐字节保留上一轮完整报告（含结论与证据）',
      );
      assert.equal(project.run(['validate']).status, 0, '等待撰写新一轮时不应误报旧格式');

      const second = reviewText({ round: 2 });
      writeReview(project, second);
      const validated = project.run(['validate']);
      assert.equal(validated.status, 0, `两轮报告关系合法时应通过：${validated.stderr}`);
      assert.equal(
        project.read(`acu/changes/${CHANGE_ID}/review-history/001.md`),
        first,
        '撰写与校验新一轮都不得改写旧报告',
      );

      const status = JSON.parse(project.run(['status', '--json']).stdout);
      assert.equal(status.changes[0].next, '/acu-commit', '当前 review.md 仍是后续命令读取的最新结论');
      assert.equal(status.changes[0].stage, '提交');

      const before = project.snapshot();
      const readOnly = project.run(['validate', '--change', CHANGE_ID, '--json']);
      assert.equal(readOnly.status, 0, readOnly.stderr);
      assert.deepEqual(project.snapshot(), before, 'validate 与 status 不得修改当前或历史审核报告');
    } finally {
      project.cleanup();
    }
  });
});

describe('审核历史：逐项旧阻塞关闭核对', () => {
  const ROUND_ONE_BLOCKERS = [
    'B1：`src/login.ts:42` 未处理空邮箱，违反 REQ-AUTH-001 的验收场景。',
    'B2：`tests/login.test.mjs:10` 缺少失败路径断言。',
  ].join('\n');

  it('已关闭必须给出具体证据；未关闭的旧阻塞必须保持为当前阻塞，不能省略', () => {
    const project = createHistoryProject();
    try {
      writeReview(
        project,
        reviewText({ round: 1, verdict: '阻塞', blockers: ROUND_ONE_BLOCKERS }),
      );
      const firstValidate = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(firstValidate.status, 0, `第 1 轮报告应合法：${firstValidate.stderr}`);
      archiveRound(project);

      // 第 2 轮：B1 仍未关闭且继续列为当前阻塞，B2 已关闭并有具体证据。
      writeReview(
        project,
        reviewText({
          round: 2,
          verdict: '阻塞',
          blockers: 'B1：`src/login.ts:42` 仍未拒绝空邮箱，问题仍未修复。',
          closure: [
            'B1：未关闭。证据：`src/login.ts:42` 仍直接提交空邮箱，复测失败（退出码 1）。',
            'B2：已关闭。证据：`tests/login.test.mjs:32` 新增空密码用例，npm test 通过（退出码 0）。',
          ].join('\n'),
        }),
      );
      const secondValidate = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(secondValidate.status, 0, `未关闭保持、已关闭核对合法时应通过：${secondValidate.stderr}`);
      archiveRound(project);

      // 第 3 轮：只剩 B1，且这次有当前证据证明已关闭。
      writeReview(
        project,
        reviewText({
          round: 3,
          verdict: '通过',
          blockers: '无',
          closure:
            'B1：已关闭。证据：`src/login.ts:42` 已拒绝空邮箱，`npm test` 通过（退出码 0），执行记录 E1。',
        }),
      );
      const thirdValidate = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(thirdValidate.status, 0, `已关闭且有证据时应通过：${thirdValidate.stderr}`);

      assert.equal(
        project.read(`acu/changes/${CHANGE_ID}/review-history/001.md`),
        reviewText({ round: 1, verdict: '阻塞', blockers: ROUND_ONE_BLOCKERS }),
        '后续归档与复审不得覆盖第 1 轮完整报告',
      );
      assert.match(
        project.read(`acu/changes/${CHANGE_ID}/review-history/002.md`),
        /B1：未关闭。证据：`src\/login\.ts:42`/u,
      );
    } finally {
      project.cleanup();
    }
  });

  it('同一问题回归沿用原编号，新问题使用新编号；新问题错误复用较小编号被拒绝', () => {
    const project = createHistoryProject();
    try {
      writeReview(project, reviewText({ round: 1, verdict: '阻塞', blockers: ROUND_ONE_BLOCKERS }));
      assert.equal(project.run(['validate']).status, 0);
      archiveRound(project);

      // 第 2 轮：旧项关闭，同时出现一个全新的阻塞 B3。
      writeReview(
        project,
        reviewText({
          round: 2,
          verdict: '阻塞',
          blockers: 'B3：`src/session.ts:18` 登录成功后没有清理旧会话。',
          closure: [
            'B1：已关闭。证据：`src/login.ts:42` 已拒绝空邮箱，npm test 通过（退出码 0）。',
            'B2：已关闭。证据：`tests/login.test.mjs:32` 新增空密码用例，退出码 0。',
          ].join('\n'),
        }),
      );
      const second = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(second.status, 0, `新问题使用新编号 B3 应通过：${second.stderr}`);
      archiveRound(project);

      // 第 3 轮：B1 同一问题回归，沿用原编号 B1。
      writeReview(
        project,
        reviewText({
          round: 3,
          verdict: '阻塞',
          blockers: 'B1：空邮箱问题回归，`src/login.ts:42` 再次直接提交空邮箱。',
          closure:
            'B3：已关闭。证据：`src/session.ts:18` 已清理旧会话，`npm test` 退出码 0。',
        }),
      );
      const third = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(third.status, 0, `回归沿用 B1 应通过：${third.stderr}`);
    } finally {
      project.cleanup();
    }

    // 历史已用到 B3，却给“新问题”分配从未使用且更小的 B2：不是回归也不是新编号。
    const invalid = createHistoryProject();
    try {
      writeReview(
        invalid,
        reviewText({
          round: 1,
          verdict: '阻塞',
          blockers: 'B3：`src/login.ts:42` 未处理空邮箱。',
        }),
      );
      assert.equal(invalid.run(['validate']).status, 0);
      archiveRound(invalid);
      writeReview(
        invalid,
        reviewText({
          round: 2,
          verdict: '阻塞',
          blockers: 'B2：`src/session.ts:18` 登录成功后没有清理旧会话。',
          closure:
            'B3：已关闭。证据：`src/login.ts:42` 已拒绝空邮箱，`npm test` 通过（退出码 0）。',
        }),
      );
      const result = expectInvalid(invalid, 'review.blocker-id-allocation');
      assert.match(result.stderr, /B2/u);
      assert.match(result.stderr, /B4|新编号|新问题/u);
    } finally {
      invalid.cleanup();
    }
  });
});

describe('审核历史：拒绝遗漏、含糊证据与非法编号引用', () => {
  it('遗漏上一轮阻塞或以“无”代替逐项核对都校验失败，并指出缺失编号', () => {
    const project = createHistoryProject();
    try {
      writeReview(
        project,
        reviewText({
          round: 1,
          verdict: '阻塞',
          blockers: 'B1：`src/login.ts:42` 未处理空邮箱。\nB2：`tests/login.test.mjs:10` 缺少失败路径断言。',
        }),
      );
      archiveRound(project);

      writeReview(
        project,
        reviewText({
          round: 2,
          verdict: '通过',
          blockers: '无',
          closure: 'B1：已关闭。证据：`src/login.ts:42` 已拒绝空邮箱，npm test 退出码 0。',
        }),
      );
      const omitted = expectInvalid(project, 'review.missing-blocker-closure');
      assert.match(omitted.stderr, /B2/u);
      assert.match(omitted.stderr, /已关闭.*未关闭|未关闭.*已关闭/u);

      writeReview(
        project,
        reviewText({ round: 2, verdict: '通过', blockers: '无', closure: '无。' }),
      );
      const none = expectInvalid(project, 'review.missing-blocker-closure');
      for (const id of ['B1', 'B2']) {
        assert.ok(none.stderr.includes(id), `应逐项指出遗漏 ${id}：${none.stderr}`);
      }
    } finally {
      project.cleanup();
    }
  });

  it('只写“已处理”或缺少“证据：”不算关闭依据；含糊状态也不算', () => {
    const project = createHistoryProject();
    try {
      writeReview(
        project,
        reviewText({
          round: 1,
          verdict: '阻塞',
          blockers: 'B1：`src/login.ts:42` 未处理空邮箱。\nB2：`src/login.ts:50` 缺少失败提示。',
        }),
      );
      archiveRound(project);

      writeReview(
        project,
        reviewText({
          round: 2,
          verdict: '通过',
          blockers: '无',
          closure: [
            'B1：已关闭。证据：已处理。',
            'B2：已关闭。已修复。',
          ].join('\n'),
        }),
      );
      const vague = expectInvalid(project, 'review.blocker-closure-evidence-missing');
      assert.match(vague.stderr, /B1/u);
      assert.match(vague.stderr, /B2/u);
      assert.match(vague.stderr, /B1|B2[\s\S]*证据/u);

      writeReview(
        project,
        reviewText({
          round: 2,
          verdict: '通过',
          blockers: '无',
          closure: [
            'B1：已处理。证据：`src/login.ts:42` 已拒绝空邮箱，退出码 0。',
            'B2：已关闭。证据：`src/login.ts:50` 已增加失败提示，退出码 0。',
          ].join('\n'),
        }),
      );
      const ambiguous = expectInvalid(project, 'review.invalid-blocker-closure');
      assert.match(ambiguous.stderr, /B1/u);
      assert.match(ambiguous.stderr, /已关闭.*未关闭/u);
    } finally {
      project.cleanup();
    }
  });

  it('重复阻塞编号、非法引用、未关闭却不保留、已关闭却仍列出都被拒绝', () => {
    // 重复编号
    const duplicate = createHistoryProject();
    try {
      writeReview(
        duplicate,
        reviewText({
          round: 1,
          verdict: '阻塞',
          blockers: 'B1：`src/login.ts:42` 未处理空邮箱。\nB1：`src/login.ts:50` 缺少失败提示。',
        }),
      );
      const result = expectInvalid(duplicate, 'review.duplicate-blocker-id');
      assert.match(result.stderr, /B1/u);
    } finally {
      duplicate.cleanup();
    }

    // 引用上一轮不存在的编号
    const reference = createHistoryProject();
    try {
      writeReview(
        reference,
        reviewText({
          round: 1,
          verdict: '阻塞',
          blockers: 'B1：`src/login.ts:42` 未处理空邮箱。',
        }),
      );
      archiveRound(reference);
      writeReview(
        reference,
        reviewText({
          round: 2,
          verdict: '通过',
          blockers: '无',
          closure: [
            'B1：已关闭。证据：`src/login.ts:42` 已拒绝空邮箱，npm test 退出码 0。',
            'B9：已关闭。证据：`src/login.ts:42` 已拒绝空邮箱，npm test 退出码 0。',
          ].join('\n'),
        }),
      );
      const result = expectInvalid(reference, 'review.invalid-blocker-reference');
      assert.match(result.stderr, /B9/u);
      assert.match(result.stderr, /B1/u);
    } finally {
      reference.cleanup();
    }

    // 关闭核对写“未关闭”，当前阻塞项却删掉了它
    const omitted = createHistoryProject();
    try {
      writeReview(
        omitted,
        reviewText({
          round: 1,
          verdict: '阻塞',
          blockers: 'B1：`src/login.ts:42` 未处理空邮箱。',
        }),
      );
      archiveRound(omitted);
      writeReview(
        omitted,
        reviewText({
          round: 2,
          verdict: '通过',
          blockers: '无',
          closure:
            'B1：未关闭。证据：`src/login.ts:42` 仍直接提交空邮箱，复测失败（退出码 1）。',
        }),
      );
      const result = expectInvalid(omitted, 'review.unresolved-blocker-omitted');
      assert.match(result.stderr, /B1/u);
    } finally {
      omitted.cleanup();
    }

    // 关闭核对写“已关闭”，当前阻塞项却仍列出它
    const contradictory = createHistoryProject();
    try {
      writeReview(
        contradictory,
        reviewText({
          round: 1,
          verdict: '阻塞',
          blockers: 'B1：`src/login.ts:42` 未处理空邮箱。',
        }),
      );
      archiveRound(contradictory);
      writeReview(
        contradictory,
        reviewText({
          round: 2,
          verdict: '阻塞',
          blockers: 'B1：`src/login.ts:42` 仍未处理空邮箱。',
          closure:
            'B1：已关闭。证据：`src/login.ts:42` 已拒绝空邮箱，npm test 通过（退出码 0）。',
        }),
      );
      const result = expectInvalid(contradictory, 'review.closed-blocker-still-listed');
      assert.match(result.stderr, /B1/u);
    } finally {
      contradictory.cleanup();
    }
  });

  it('非法格式的阻塞编号（B0、B01）被拒绝并要求使用 B1、B2……', () => {
    for (const badId of ['B0', 'B01']) {
      const project = createHistoryProject();
      try {
        writeReview(
          project,
          reviewText({
            round: 1,
            verdict: '阻塞',
            blockers: `${badId}：\`src/login.ts:42\` 未处理空邮箱。`,
          }),
        );
        const result = expectInvalid(project, 'review.invalid-blocker-id');
        assert.match(result.stderr, new RegExp(badId, 'u'));
        assert.match(result.stderr, /B 后接不带前导零的正整数|B1、B2/u);
      } finally {
        project.cleanup();
      }
    }
  });
});

describe('审核历史：缺失要求补齐，旧记录不被覆盖', () => {
  it('当前报告声称第 2 轮却没有历史时要求补齐第一轮完整报告', () => {
    const project = createHistoryProject();
    try {
      writeReview(
        project,
        reviewText({
          round: 2,
          verdict: '通过',
          blockers: '无',
          closure: '无（上一轮无阻塞项）。',
        }),
      );
      const result = expectInvalid(project, 'review.history-missing');
      assert.match(result.stderr, /第 1 轮/u);
      assert.match(result.stderr, /review-history\/001\.md/u);
      assert.match(result.stderr, /补齐/u);
      assert.equal(project.exists(`acu/changes/${CHANGE_ID}/review-history/001.md`), false);
    } finally {
      project.cleanup();
    }
  });

  it('删除已归档历史后校验失败并要求补齐，不能用当前通过报告绕过', () => {
    const project = createHistoryProject();
    try {
      const first = reviewText({
        round: 1,
        verdict: '阻塞',
        blockers: 'B1：`src/login.ts:42` 未处理空邮箱。',
      });
      writeReview(project, first);
      archiveRound(project);
      rmSync(project.path(`acu/changes/${CHANGE_ID}/review-history/001.md`));

      writeReview(
        project,
        reviewText({
          round: 2,
          verdict: '通过',
          blockers: '无',
          closure:
            'B1：已关闭。证据：`src/login.ts:42` 已拒绝空邮箱，npm test 通过（退出码 0）。',
        }),
      );
      const missing = expectInvalid(project, 'review.history-missing');
      assert.match(missing.stderr, /第 1 轮/u);
      assert.match(missing.stderr, /补齐/u);

      const status = JSON.parse(project.run(['status', '--json']).stdout);
      assert.equal(status.changes[0].next, '/acu-review', '历史缺失的通过报告不算有效最新结论');
      assert.equal(status.changes[0].stage, '审核');

      const beforeArchive = project.snapshot();
      const archiveChange = project.run(['archive', CHANGE_ID, '--json']);
      assert.equal(archiveChange.status, 1, '历史缺失的审核通过报告不得用于归档变更');
      const archiveChangePayload = JSON.parse(archiveChange.stdout);
      assert.equal(archiveChangePayload.ok, false);
      assert.equal(archiveChangePayload.code, 'archive.review-invalid');
      assert.ok(
        archiveChangePayload.issues?.some((issue) => issue.code === 'review.history-missing'),
        archiveChange.stdout,
      );
      assert.deepEqual(project.snapshot(), beforeArchive, '被拒绝的归档不得修改任何文件');

      const archive = project.run(['review-archive', '--change', CHANGE_ID, '--json']);
      assert.equal(archive.status, 1, '历史缺失时不得开始归档下一轮');
      const payload = JSON.parse(archive.stdout);
      assert.equal(payload.ok, false);
      assert.ok(
        payload.issues?.some((issue) => issue.code === 'review.history-missing'),
        `归档拒绝应带历史缺失问题：${archive.stdout}`,
      );
      assert.equal(
        project.exists(`acu/changes/${CHANGE_ID}/review-history/002.md`),
        false,
        '被拒绝的归档不得写入新历史',
      );
      assert.equal(project.exists(REVIEW_FILE), true, '被拒绝的归档不得删除当前报告');
    } finally {
      project.cleanup();
    }
  });

  it('把当前报告改回旧轮次或改写旧结论不能通过，归档命令也拒绝覆盖已有历史', () => {
    const project = createHistoryProject();
    try {
      const first = reviewText({
        round: 1,
        verdict: '阻塞',
        blockers: 'B1：`src/login.ts:42` 未处理空邮箱。',
      });
      writeReview(project, first);
      archiveRound(project);
      const historyFile = `acu/changes/${CHANGE_ID}/review-history/001.md`;
      assert.equal(project.read(historyFile), first);

      // 恶意重写当前报告：去掉旧阻塞、写成通过，但仍自称第 1 轮。
      const rewritten = reviewText({ round: 1, verdict: '通过', blockers: '无' });
      writeReview(project, rewritten);
      const ahead = expectInvalid(project, 'review.history-ahead');
      assert.match(ahead.stderr, /第 1 轮/u);

      const archive = project.run(['review-archive', '--change', CHANGE_ID, '--json']);
      assert.equal(archive.status, 1, '不能把已被历史占用的轮次再次归档');
      const payload = JSON.parse(archive.stdout);
      assert.equal(payload.ok, false);
      assert.equal(payload.code, 'review-archive.invalid-report');
      assert.ok(
        payload.issues?.some((issue) => issue.code === 'review.history-ahead'),
        archive.stdout,
      );
      assert.equal(project.read(historyFile), first, '旧报告原文必须保持不变');
      assert.equal(project.read(REVIEW_FILE), rewritten, '被拒绝的归档不得删除当前报告');
      assert.equal(project.exists(`acu/changes/${CHANGE_ID}/review-history/002.md`), false);
    } finally {
      project.cleanup();
    }
  });
});

describe('审核历史：兼容旧格式首轮与历史快照', () => {
  it('旧格式报告不再升级为当前有效审核，但可原样归档为历史并继续新一轮', () => {
    const project = createHistoryProject();
    try {
      const legacy = reviewText({
        verdict: '阻塞',
        blockers: '1. `src/login.ts:42` 未处理空邮箱。',
      });
      writeReview(project, legacy);
      const validation = project.run(['validate', '--change', CHANGE_ID, '--json']);
      assert.equal(validation.status, 1, '旧格式报告仍须迁移核对，不能直接当作当前有效审核');
      const codes = JSON.parse(validation.stdout).issues.map((issue) => issue.code);
      assert.ok(codes.includes('migration.required'), validation.stdout);
      assert.ok(!codes.includes('review.missing-blocker-id'), '旧格式报告不应被按新格式结构拒绝');
      assert.equal(project.read(REVIEW_FILE), legacy, '迁移核对不得改写当前旧报告');

      archiveRound(project);
      assert.equal(
        project.read(`acu/changes/${CHANGE_ID}/review-history/001.md`),
        legacy,
        '旧报告必须逐字节保留，不补轮次、不改编号、不改写旧结论',
      );
      assert.equal(project.exists(REVIEW_FILE), false);

      const next = reviewText({
        round: 2,
        verdict: '通过',
        blockers: '无',
        closure: '无（上一轮旧格式报告没有稳定编号，原报告原样保留；本轮重新按当前证据审核）。',
      });
      writeReview(project, next);
      const validated = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(validated.status, 0, `旧报告只读保留后应能继续新审核：${validated.stderr}`);
      assert.equal(
        project.read(`acu/changes/${CHANGE_ID}/review-history/001.md`),
        legacy,
        '撰写新报告不得改写旧历史',
      );
    } finally {
      project.cleanup();
    }
  });

  it('归档上一轮时不按当前证据重验旧结论：旧报告保留当时的证据快照', () => {
    const project = createHistoryProject();
    try {
      const first = reviewText({
        round: 1,
        verdict: '阻塞',
        blockers: 'B1：`src/login.ts:42` 未处理空邮箱。',
      });
      writeReview(project, first);
      assert.equal(project.run(['validate']).status, 0);

      // 改代码后 E1 对当前工作状态不再适用；旧报告仍然是当时的完整快照。
      project.write('src/app.js', 'export const changedAfterReview = true;\n');
      const current = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(current.status, 1, '当前状态变化后旧报告不得继续作为当前通过依据');

      const archived = archiveRound(project);
      assert.equal(archived.archivedRound, 1);
      assert.equal(
        project.read(`acu/changes/${CHANGE_ID}/review-history/001.md`),
        first,
        '归档保留原结论、原阻塞项与原证据，不因当前状态变化而改写',
      );
    } finally {
      project.cleanup();
    }
  });
});
