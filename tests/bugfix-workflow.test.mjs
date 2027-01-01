import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证缺陷修复流程的示例项目。',
  '',
].join('\n');

const BUGFIX_FLOW = '缺陷修复 → 审核 → 提交';
const CHANGE_ID = 'fix-login-timeout';

function proposalText(id = CHANGE_ID, flow = BUGFIX_FLOW) {
  return [
    `# 变更提案：${id}`,
    '',
    `- 变更 ID：${id}`,
    '- 规模：小',
    `- 适用流程：${flow}`,
    '- 跳过阶段：无',
    '- 跳过原因：无',
    '- 基线提交：无',
    '',
    '## 背景与问题',
    '',
    '登录偶发超时并返回错误。',
    '',
    '## 目标',
    '',
    '恢复既有登录行为。',
    '',
    '## 预期结果',
    '',
    '- 原始登录场景成功。',
    '- 回归测试保留。',
    '',
    '## 范围',
    '',
    '- 只做最小修复。',
    '',
    '## 约束',
    '',
    '- 不新增运行时依赖。',
    '',
  ].join('\n');
}

const REVIEW_PASS = (id = CHANGE_ID) =>
  [
    `# 审核报告：${id}`,
    '',
    '- 结论：通过',
    '- 轮次：1',
    '',
    '## 审核范围与基线',
    '',
    '- 比较基线：非 Git；本次缺陷修复变更与相关源码、tests/repro.mjs。',
    '',
    '## 规范轴',
    '',
    '已按 REQ-LOGIN-001 的「令牌过期后刷新并登录成功」验收场景、提案预期结果与诊断记录核对，原始症状已经通过。',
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
    '无',
    '',
    '## 建议项',
    '',
    '无',
    '',
  ].join('\n');

function diagnosisText(id = CHANGE_ID, status = '已修复', overrides = {}) {
  const sections = {
    title: `# 缺陷诊断：${id}`,
    symptom: [
      '## 症状与期望',
      '',
      '- 症状：登录偶发超时并返回 500。',
      '- 期望：既有登录场景成功。',
      '',
    ].join('\n'),
    loop: [
      '## 反馈回路',
      '',
      '- 命令：`node tests/repro.mjs`',
      '- 位置：`tests/repro.mjs`',
      '- 断言：登录不超时且返回成功。',
      '- 修复前结果：失败，退出码 1。',
      '- 收紧：固定种子并隔离网络。',
      '- 复现率：每次。',
      '',
    ].join('\n'),
    minimize: '## 复现与最小化\n\n只保留过期的 token 与一次登录请求。\n',
    hypotheses: [
      '## 假设与证据',
      '',
      '1. **H1**：如果刷新分支读取过期状态，那么清理过期状态会让缺陷消失。结果：证实。',
      '2. **H2**：如果是网络超时，那么禁网后仍应失败。结果：证伪。',
      '3. **H3**：如果是配置错误，那么最小配置仍会失败。结果：证伪。',
      '',
    ].join('\n'),
    root: '## 根因\n\n刷新分支读取了过期状态，代码位置 src/login.ts。\n',
    protection: [
      '## 修复与回归保护',
      '',
      '针对根因清理过期状态；保留 tests/repro.mjs 作为回归测试。',
      '',
    ].join('\n'),
    verification: [
      '## 验证',
      '',
      '- 回归测试：`node tests/repro.mjs`；修复前：失败；修复后：通过。',
      '- 原始反馈回路：`node tests/repro.mjs`；修复后：通过。',
      '- 项目检查：未配置。',
      '',
    ].join('\n'),
    cleanup: '## 清理\n\n调试日志与临时探针均已删除。\n',
    ...overrides,
  };
  return [
    sections.title,
    '',
    `- 状态：${status}`,
    '',
    sections.symptom,
    sections.loop,
    sections.minimize,
    sections.hypotheses,
    sections.root,
    sections.protection,
    sections.verification,
    sections.cleanup,
  ].join('\n');
}

function writeBugfixChange(project, { id = CHANGE_ID, status = null, review = null, diagnosis = null } = {}) {
  project.write(`acu/changes/${id}/proposal.md`, proposalText(id));
  if (diagnosis !== null) {
    project.write(`acu/changes/${id}/diagnosis.md`, diagnosis);
  } else if (status !== null) {
    project.write(`acu/changes/${id}/diagnosis.md`, diagnosisText(id, status));
  }
  if (review === '通过') {
    project.write(`acu/changes/${id}/review.md`, REVIEW_PASS(id));
  }
}

function writeBugfixSpec(project, id = CHANGE_ID) {
  project.write(
    `acu/changes/${id}/spec.md`,
    [
      '# 登录超时恢复 行为契约',
      '',
      '### REQ-LOGIN-001 登录超时恢复',
      '',
      '登录在令牌过期后必须成功刷新而不是超时。',
      '',
      '#### 验收场景',
      '',
      '- 假如令牌过期，那么刷新后登录成功。',
      '',
    ].join('\n'),
  );
}

function writeBugfixTasks(project, id = CHANGE_ID, done = false) {
  project.write(
    `acu/changes/${id}/tasks.md`,
    [
      `# 任务清单：${id}`,
      '',
      `- [${done ? 'x' : ' '}] **T1** 清理过期状态并保留回归测试`,
      '  - 对应需求：REQ-LOGIN-001',
      '  - 依赖：无',
      '  - 验证：运行回归测试并核对通过。',
      '',
      '## 验证项',
      '',
      '### V1 过期令牌登录回归通过',
      '',
      '- 证据方式：工具执行',
      '- 命令：node -e "process.exit(0)"',
      '- 通过标准：运行声明命令，退出码为 0。',
      '- 关联任务：T1',
      '- 对应需求：REQ-LOGIN-001',
      '',
    ].join('\n'),
  );
}

function statusOf(project, id = CHANGE_ID) {
  const result = project.run(['status', '--json', '--change', id]);
  assert.equal(result.status, 0, `status 应成功；stderr：${result.stderr}`);
  return JSON.parse(result.stdout).changes[0];
}

describe('缺陷修复工作流：status 与 validate', () => {
  it('缺陷修复流程缺少 diagnosis.md 或尚未修复时建议 /acu-bugfix，已修复后进入审核与提交', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeBugfixChange(project);
      let status = statusOf(project);
      assert.equal(status.stage, '缺陷修复');
      assert.equal(status.next, '/acu-bugfix');
      assert.match(status.reason, /diagnosis\.md/);

      for (const [state, hint] of [
        ['进行中', /根因尚未定位|修复尚未完成/],
        ['已定位', /根因已定位[\s\S]{0,50}尚未完成修复/],
        ['受阻', /受阻/],
      ]) {
        project.write(`acu/changes/${CHANGE_ID}/diagnosis.md`, diagnosisText(CHANGE_ID, state));
        status = statusOf(project);
        assert.equal(status.stage, '缺陷修复');
        assert.equal(status.next, '/acu-bugfix');
        assert.match(status.reason, hint);
      }

      project.write(`acu/changes/${CHANGE_ID}/diagnosis.md`, diagnosisText(CHANGE_ID, '已修复'));
      status = statusOf(project);
      assert.equal(status.stage, '规范设计');
      assert.equal(status.next, '/acu-spec');
      writeBugfixSpec(project);
      status = statusOf(project);
      assert.equal(status.stage, '任务清单');
      assert.equal(status.next, '/acu-tasks');
      writeBugfixTasks(project, CHANGE_ID, false);
      status = statusOf(project);
      assert.equal(status.stage, '实现');
      assert.equal(status.next, '/acu-implement');
      writeBugfixTasks(project, CHANGE_ID, true);
      const verified = project.run([
        'verify',
        '--change',
        CHANGE_ID,
        '--item',
        'V1',
        '--json',
      ]);
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      project.write(`acu/changes/${CHANGE_ID}/review.md`, REVIEW_PASS());
      status = statusOf(project);
      assert.equal(status.stage, '提交');
      assert.equal(status.next, '/acu-commit');
    } finally {
      project.cleanup();
    }
  });

  it('结构有效但状态未完成的诊断记录可以通过校验，仍由 status 建议继续 bugfix', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeBugfixChange(project, { status: '已定位' });
      writeBugfixSpec(project);
      writeBugfixTasks(project);
      const result = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /校验通过/);
      assert.equal(statusOf(project).next, '/acu-bugfix');
    } finally {
      project.cleanup();
    }
  });

  it('缺陷修复流程缺少 diagnosis.md 时报 diagnosis.missing，而不是静默通过', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeBugfixChange(project);
      const result = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /diagnosis\.missing/);
      assert.match(result.stderr, /\/acu-bugfix/);
    } finally {
      project.cleanup();
    }
  });

  it('已修复记录必须同时有可重跑命令、回归保护与失败/通过证据', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      project.write(`acu/changes/${CHANGE_ID}/proposal.md`, proposalText());
      project.write(
        `acu/changes/${CHANGE_ID}/diagnosis.md`,
        diagnosisText(CHANGE_ID, '已修复', {
          loop: '## 反馈回路\n\n未建立。\n',
          protection: '## 修复与回归保护\n\n已经改了代码。\n',
          verification: '## 验证\n\n看起来没问题。\n',
        }),
      );
      const result = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /diagnosis\.missing-repro-command/);
      assert.match(result.stderr, /diagnosis\.missing-regression/);
      assert.match(result.stderr, /diagnosis\.incomplete-verification/);
    } finally {
      project.cleanup();
    }
  });

  it('非法状态、错误标题、缺失或空章节给出稳定诊断错误码', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      project.write(`acu/changes/${CHANGE_ID}/proposal.md`, proposalText());
      const broken = diagnosisText('wrong-id', '已完成', {
        cleanup: '## 清理\n\n',
      }).replace('## 修复与回归保护', '## 修复说明');
      project.write(`acu/changes/${CHANGE_ID}/diagnosis.md`, broken);
      const result = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(result.status, 1);
      for (const code of [
        'diagnosis.invalid-title',
        'diagnosis.invalid-status',
        'diagnosis.missing-section',
        'diagnosis.empty-section',
      ]) {
        assert.match(result.stderr, new RegExp(code.replace('.', '\\.')), `应报告 ${code}`);
      }
    } finally {
      project.cleanup();
    }
  });
});

describe('缺陷修复工作流：archive 闸门', () => {
  it('已修复、审核通过且带当前验证证据的缺陷修复变更可以归档', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeBugfixChange(project, { status: '已修复', review: '通过' });
      project.write(
        `acu/changes/${CHANGE_ID}/spec.md`,
        [
          '# 登录 行为契约',
          '',
          '',
          '### REQ-LOGIN-001 登录超时恢复',
          '',
          '登录在令牌过期后必须成功刷新而不是超时。',
          '',
          '#### 验收场景',
          '',
          '- 假如令牌过期，那么刷新后登录成功。',
          '',
        ].join('\n'),
      );
      project.write(
        `acu/changes/${CHANGE_ID}/tasks.md`,
        [
          '# 任务清单：fix-login-timeout',
          '',
          '## 任务',
          '',
          '- [x] **T1** 清理过期状态并保留回归测试',
          '  - 对应需求：REQ-LOGIN-001',
          '  - 依赖：无',
          '  - 验证：运行回归测试并核对通过。',
          '',
          '## 验证项',
          '',
          '### V1 过期令牌登录回归通过',
          '',
          '- 证据方式：工具执行',
          '- 命令：node -e "process.exit(0)"',
          '- 通过标准：运行声明命令，退出码为 0。',
          '- 关联任务：T1',
          '- 对应需求：REQ-LOGIN-001',
          '',
        ].join('\n'),
      );
      const verified = project.run([
        'verify',
        '--change',
        CHANGE_ID,
        '--item',
        'V1',
        '--json',
      ]);
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);

      const validation = project.run(['validate', '--change', CHANGE_ID]);
      assert.equal(validation.status, 0, validation.stderr);

      const archived = project.run(['archive', CHANGE_ID, '--json']);
      assert.equal(archived.status, 0, archived.stderr);
      const payload = JSON.parse(archived.stdout);
      assert.equal(payload.ok, true);
      assert.equal(payload.archivedTo, `acu/archive/${CHANGE_ID}`);
      assert.deepEqual(Object.keys(payload).sort(), ['archivedTo', 'changeId', 'ok', 'version']);
      assert.equal(project.exists(`acu/changes/${CHANGE_ID}`), false);
      assert.equal(project.exists(`acu/archive/${CHANGE_ID}/diagnosis.md`), true);
      assert.ok(
        project.read(`acu/archive/${CHANGE_ID}/review.md`).includes('验证证据'),
      );
    } finally {
      project.cleanup();
    }
  });

  it('诊断记录仍为已定位时拒绝归档，并指出需要继续 /acu-bugfix', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', CONFIG);
      writeBugfixChange(project, { status: '已定位', review: '通过' });
      const before = project.snapshot();
      const archived = project.run(['archive', CHANGE_ID, '--json']);
      assert.equal(archived.status, 1);
      const payload = JSON.parse(archived.stdout);
      assert.equal(payload.ok, false);
      assert.equal(payload.code, 'archive.bugfix-not-fixed');
      assert.match(payload.message, /\/acu-bugfix/);
      assert.deepEqual(project.snapshot(), before, '归档失败时不得移动或写入任何文件');
    } finally {
      project.cleanup();
    }
  });
});
