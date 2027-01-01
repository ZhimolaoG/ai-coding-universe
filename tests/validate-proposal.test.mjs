import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createTempProject, REPOSITORY_ROOT } from './support/temp-project.mjs';

const VALID_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证提案校验的示例项目。',
  '',
].join('\n');

const VALID_PROPOSAL = [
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

/** 计算某个标记所在的 1 起始行号，避免测试写死行号。 */
function lineOf(text, needle) {
  const index = text.split('\n').findIndex((line) => line.includes(needle));
  assert.ok(index >= 0, `夹具里应包含“${needle}”`);
  return index + 1;
}

/** 为新流程写入本次变更独立且合法的行为契约与任务清单。 */
function writeValidSpecAndTasks(project, changeId) {
  project.write(
    `acu/changes/${changeId}/spec.md`,
    [
      '# 登录入口 行为契约',
      '',
      '### REQ-AUTH-001 登录入口',
      '',
      '登录页必须接受邮箱与密码。',
      '',
      '#### 验收场景',
      '',
      '- 假如用户输入正确的邮箱与密码，那么进入工作台。',
      '',
    ].join('\n'),
  );
  project.write(
    `acu/changes/${changeId}/tasks.md`,
    [
      `# 任务清单：${changeId}`,
      '',
      '- [ ] **T1** 实现登录入口',
      '  - 对应需求：REQ-AUTH-001',
      '  - 依赖：无',
      '  - 验证：运行 npm test。',
      '',
      '## 验证项',
      '',
      '### V1 登录入口验证',
      '',
      '- 证据方式：工具执行',
      '- 命令：node -e "process.exit(0)"',
      '- 通过标准：命令退出码为 0。',
      '- 关联任务：T1',
      '- 对应需求：REQ-AUTH-001',
      '',
    ].join('\n'),
  );
}

/** 写一份合法的配置、提案、Spec 与任务，返回临时项目。 */
function createProposalProject(changeId = 'add-login', proposal = VALID_PROPOSAL) {
  const project = createTempProject();
  project.write('acu/config.yaml', VALID_CONFIG);
  project.write(`acu/changes/${changeId}/proposal.md`, proposal);
  writeValidSpecAndTasks(project, changeId);
  return project;
}

/** 生成一份变更 ID 与目录名一致的合法提案。 */
function proposalFor(changeId) {
  return VALID_PROPOSAL.replaceAll('add-login', changeId);
}

describe('acu validate：变更提案', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createProposalProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  it('合法提案连同本次 Spec 与任务通过校验：不要求设计或审核，且不修改任何文件', () => {
    const before = project.snapshot();

    const result = project.run(['validate']);

    assert.equal(result.status, 0, `stderr：${result.stderr}`);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /校验通过/);
    assert.match(result.stdout, /1 个活跃变更/);
    assert.deepEqual(project.snapshot(), before);
  });

  it('规模只能是 小/中/大：非法规模给出含文件与行号的中文错误并退出 1', () => {
    for (const badSize of ['巨大', 'small', '中（偏大）的', '']) {
      const temp = createProposalProject(
        'add-login',
        VALID_PROPOSAL.replace('- 规模：中', `- 规模：${badSize}`),
      );
      try {
        const result = temp.run(['validate']);
        assert.equal(result.status, 1, `规模「${badSize}」应被拒绝`);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /[\u4e00-\u9fff]/u);
        assert.match(result.stderr, /规模/, '错误应指出规模字段');
        if (badSize.length > 0) {
          assert.match(result.stderr, /acu\/changes\/add-login\/proposal\.md:\d+/, '应带文件与行号');
          assert.match(result.stderr, /\[proposal\.invalid-size\]/);
          assert.match(result.stderr, /小、中、大/);
        } else {
          assert.match(result.stderr, /\[proposal\.missing-field\]/);
        }
        assert.equal(result.stderr.includes('校验通过'), false);
      } finally {
        temp.cleanup();
      }
    }
  });

  it('缺少必需字段：逐项指出字段名、文件与行号并退出 1', () => {
    const fields = ['变更 ID', '规模', '适用流程', '跳过阶段', '基线提交'];
    for (const field of fields) {
      const text = VALID_PROPOSAL.replace(new RegExp(`^- ${field.replace(' ', '\\s')}：.*\\n`, 'mu'), '');
      assert.notEqual(text, VALID_PROPOSAL, `测试夹具应去掉字段「${field}」`);
      const temp = createProposalProject('add-login', text);
      try {
        const result = temp.run(['validate']);
        assert.equal(result.status, 1, `缺少「${field}」应失败`);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /[\u4e00-\u9fff]/u);
        assert.ok(result.stderr.includes(`缺少必填字段「${field}」`), `错误应指出缺少「${field}」：${result.stderr}`);
        assert.match(result.stderr, /\[proposal\.missing-field\]/);
        assert.match(result.stderr, /acu\/changes\/add-login\/proposal\.md/);
      } finally {
        temp.cleanup();
      }
    }
  });

  it('缺少必需章节：背景、目标、预期结果、范围、约束都被指出且退出 1', () => {
    const sections = ['## 背景与问题', '## 目标', '## 预期结果', '## 范围', '## 约束'];
    const keywords = ['背景', '目标', '预期结果', '范围', '约束'];
    for (const [index, heading] of sections.entries()) {
      const lines = VALID_PROPOSAL.split('\n');
      const start = lines.findIndex((line) => line === heading);
      assert.ok(start >= 0);
      let end = lines.findIndex((line, i) => i > start && (line.startsWith('## ') || line.startsWith('### ')));
      if (end === -1) end = lines.length;
      const text = [...lines.slice(0, start), ...lines.slice(end)].join('\n');
      const temp = createProposalProject('add-login', text);
      try {
        const result = temp.run(['validate']);
        assert.equal(result.status, 1, `缺少「${heading}」应失败`);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /\[proposal\.missing-section\]/);
        assert.ok(
          result.stderr.includes(`缺少必需章节「${keywords[index]}」`),
          `错误应指出缺少章节「${keywords[index]}」：${result.stderr}`,
        );
        assert.match(result.stderr, /acu\/changes\/add-login\/proposal\.md/);
      } finally {
        temp.cleanup();
      }
    }
  });

  it('预期结果为空章节：报告空章节错误并带标题行号；结论为空也算缺失', () => {
    const lines = VALID_PROPOSAL.split('\n');
    const start = lines.findIndex((line) => line === '## 预期结果');
    assert.ok(start >= 0);
    let end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
    assert.ok(end > start);
    const text = [...lines.slice(0, start + 1), ...lines.slice(end)].join('\n');
    const temp = createProposalProject('add-login', text);
    try {
      const result = temp.run(['validate']);
      assert.equal(result.status, 1, '预期结果为空应失败');
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /\[proposal\.empty-section\]/);
      assert.match(result.stderr, /预期结果/);
      assert.match(result.stderr, /验收要点/);
      assert.match(result.stderr, new RegExp(`acu/changes/add-login/proposal\\.md:${start + 1}\\b`));
      assert.match(result.stderr, /[\u4e00-\u9fff]/u);
    } finally {
      temp.cleanup();
    }
  });

  it('围栏代码块中的标题不算提案章节，也不能在头部冒充字段或章节边界', () => {
    const hiddenSection = VALID_PROPOSAL.replace(
      '## 目标\n\n提供邮箱密码登录。\n\n',
      '```markdown\n## 目标\n\n提供邮箱密码登录。\n```\n\n',
    );
    const missing = createProposalProject('add-login', hiddenSection);
    try {
      const result = missing.run(['validate']);
      assert.equal(result.status, 1, '只在围栏里的「## 目标」不应满足必需章节');
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[proposal.missing-section]'), result.stderr);
      assert.match(result.stderr, /缺少必需章节「目标」/);
    } finally {
      missing.cleanup();
    }

    const fencedHeader = VALID_PROPOSAL.replace(
      '- 变更 ID：add-login\n',
      '```markdown\n## 示例片段\n\n- 规模：超大\n```\n\n- 变更 ID：add-login\n',
    );
    const header = createProposalProject('add-login', fencedHeader);
    try {
      const result = header.run(['validate']);
      assert.equal(result.status, 0, `围栏中的标题与字段不应干扰头部解析：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      header.cleanup();
    }
  });

  it('没有活跃变更时只校验配置并成功；活跃变更但不含提案也会被校验', () => {
    const empty = createTempProject();
    try {
      empty.write('acu/config.yaml', VALID_CONFIG);
      const result = empty.run(['validate']);
      assert.equal(result.status, 0, `stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.match(result.stdout, /校验通过/);
      assert.match(result.stdout, /未发现活跃变更/);
    } finally {
      empty.cleanup();
    }

    const missing = createTempProject();
    try {
      missing.write('acu/config.yaml', VALID_CONFIG);
      missing.write('acu/changes/no-proposal/notes.md', '占位\n');
      const before = missing.snapshot();
      const result = missing.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /\[proposal\.missing\]/);
      assert.match(result.stderr, /acu\/changes\/no-proposal\/proposal\.md/);
      assert.ok(result.stderr.includes('no-proposal'));
      assert.deepEqual(missing.snapshot(), before);
    } finally {
      missing.cleanup();
    }
  });

  it('跳过阶段必须写明原因：无原因或原因为空时失败并指出阶段与行号；写清原因后通过', () => {
    const skipped = VALID_PROPOSAL.replace('- 跳过阶段：无', '- 跳过阶段：实现、提交');
    const withNoReason = createProposalProject('add-login', skipped);
    try {
      const result = withNoReason.run(['validate']);
      assert.equal(result.status, 1, '跳过阶段但原因为“无”应失败');
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /\[proposal\.missing-skip-reason\]/);
      assert.match(result.stderr, /实现/);
      assert.match(result.stderr, /提交/);
      assert.match(result.stderr, /明确同意/);
      assert.match(
        result.stderr,
        new RegExp(`acu/changes/add-login/proposal\\.md:${lineOf(skipped, '- 跳过阶段')}\\b`),
      );
      assert.match(result.stderr, /[\u4e00-\u9fff]/u);
    } finally {
      withNoReason.cleanup();
    }

    const withoutReasonField = skipped.replace(/^- 跳过原因：.*\n/mu, '');
    const missingReasonField = createProposalProject('add-login', withoutReasonField);
    try {
      const result = missingReasonField.run(['validate']);
      assert.equal(result.status, 1, '完全缺少跳过原因字段应失败');
      assert.match(result.stderr, /\[proposal\.missing-skip-reason\]/);
    } finally {
      missingReasonField.cleanup();
    }

    const explained = skipped.replace(
      '- 跳过原因：无',
      '- 跳过原因：实现——由用户确认本次只补齐流程产物；提交——由用户稍后自行完成。',
    );
    const withReason = createProposalProject('add-login', explained);
    try {
      const result = withReason.run(['validate']);
      assert.equal(result.status, 0, `写明原因后应通过：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      withReason.cleanup();
    }
  });

  it('可选的原型阶段跳过不需要原因；未知阶段与必经阶段会被拒绝', () => {
    const prototypeSkipped = createProposalProject(
      'add-login',
      VALID_PROPOSAL.replace('- 跳过阶段：无', '- 跳过阶段：原型'),
    );
    try {
      const result = prototypeSkipped.run(['validate']);
      assert.equal(result.status, 0, `跳过可选原型应通过：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      prototypeSkipped.cleanup();
    }

    for (const [stage, pattern] of [
      ['测试', /不是可识别的阶段/],
      ['需求讨论', /必经阶段/],
      ['规范设计', /必经阶段/],
      ['任务清单', /必经阶段/],
    ]) {
      const temp = createProposalProject(
        'add-login',
        VALID_PROPOSAL.replace('- 跳过阶段：无', `- 跳过阶段：${stage}`),
      );
      try {
        const result = temp.run(['validate']);
        assert.equal(result.status, 1, `跳过阶段「${stage}」应失败`);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /\[proposal\.invalid-skip-stage\]/);
        assert.match(result.stderr, pattern);
        assert.match(result.stderr, /acu\/changes\/add-login\/proposal\.md:\d+/);
      } finally {
        temp.cleanup();
      }
    }
  });

  it('也接受把原因写在跳过阶段后的括号里；只有“用户同意”不算原因', () => {
    const inline = VALID_PROPOSAL.replace('- 跳过阶段：无', '- 跳过阶段：实现（原因：由用户确认本次只补齐流程产物）').replace(
      /^- 跳过原因：.*\n/mu,
      '',
    );
    const withInline = createProposalProject('add-login', inline);
    try {
      const result = withInline.run(['validate']);
      assert.equal(result.status, 0, `括号内写明原因应通过：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      withInline.cleanup();
    }

    const consentOnly = VALID_PROPOSAL.replace('- 跳过阶段：无', '- 跳过阶段：实现（用户同意）').replace(
      /^- 跳过原因：.*\n/mu,
      '',
    );
    const consentProject = createProposalProject('add-login', consentOnly);
    try {
      const result = consentProject.run(['validate']);
      assert.equal(result.status, 1, '只写“用户同意”而没有原因应失败');
      assert.match(result.stderr, /\[proposal\.missing-skip-reason\]/);
    } finally {
      consentProject.cleanup();
    }
  });

  it('基线提交为 SHA 或“无（原因）”时合法；其他值报错并带行号', () => {
    const validBaselines = [
      'a'.repeat(40),
      '0123abc',
      '无（当前目录尚未初始化 Git）',
      '无（尚无提交）',
    ];
    for (const baseline of validBaselines) {
      const temp = createProposalProject(
        'add-login',
        VALID_PROPOSAL.replace('- 基线提交：无', `- 基线提交：${baseline}`),
      );
      try {
        const result = temp.run(['validate']);
        assert.equal(result.status, 0, `基线「${baseline}」应合法：${result.stderr}`);
      } finally {
        temp.cleanup();
      }
    }

    for (const baseline of ['abc', 'HEAD', 'zzzzzzz', '1234567890'.repeat(5)]) {
      const text = VALID_PROPOSAL.replace('- 基线提交：无', `- 基线提交：${baseline}`);
      const temp = createProposalProject('add-login', text);
      try {
        const result = temp.run(['validate']);
        assert.equal(result.status, 1, `基线「${baseline}」应被拒绝`);
        assert.match(result.stderr, /\[proposal\.invalid-baseline\]/);
        assert.match(result.stderr, /基线提交/);
        assert.match(
          result.stderr,
          new RegExp(`acu/changes/add-login/proposal\\.md:${lineOf(text, '- 基线提交')}\\b`),
        );
      } finally {
        temp.cleanup();
      }
    }
  });

  it('仓库自己的示例提案符合当前校验规则（允许“背景与问题”等带修饰的章节标题）', () => {
    const example = readFileSync(
      join(REPOSITORY_ROOT, 'acu', 'changes', 'bootstrap-acu-workflow', 'proposal.md'),
      'utf8',
    );
    const temp = createProposalProject('bootstrap-acu-workflow', example);
    try {
      const result = temp.run(['validate']);
      assert.equal(result.status, 0, `仓库示例提案应通过：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      temp.cleanup();
    }
  });

  it('变更 ID 必须是小写 kebab-case 且最长 64 字符；与目录不一致、目录名非法都会报错', () => {
    const invalidIds = ['Add_Login', 'add login', 'add--login', '-add-login', '添加登录', 'a'.repeat(65)];
    for (const invalidId of invalidIds) {
      const text = VALID_PROPOSAL.replace('- 变更 ID：add-login', `- 变更 ID：${invalidId}`);
      const temp = createProposalProject('add-login', text);
      try {
        const result = temp.run(['validate']);
        assert.equal(result.status, 1, `变更 ID「${invalidId}」应被拒绝`);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /\[proposal\.invalid-change-id\]/);
        assert.match(result.stderr, /小写 kebab-case/);
        assert.match(result.stderr, /64/);
        assert.match(
          result.stderr,
          new RegExp(`acu/changes/add-login/proposal\\.md:${lineOf(text, '- 变更 ID')}\\b`),
        );
      } finally {
        temp.cleanup();
      }
    }

    const longest = 'a'.repeat(64);
    const boundary = createProposalProject(longest, proposalFor(longest));
    try {
      const result = boundary.run(['validate']);
      assert.equal(result.status, 0, `64 字符的合法 ID 应通过：${result.stderr}`);
    } finally {
      boundary.cleanup();
    }

    const mismatchText = VALID_PROPOSAL.replace('- 变更 ID：add-login', '- 变更 ID：add-login-2');
    const mismatch = createProposalProject('add-login', mismatchText);
    try {
      const result = mismatch.run(['validate']);
      assert.equal(result.status, 1, '提案 ID 与目录名不一致应失败');
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /\[proposal\.change-id-mismatch\]/);
      assert.ok(result.stderr.includes('add-login-2'));
      assert.ok(result.stderr.includes('add-login”') || result.stderr.includes('add-login」'));
      assert.match(
        result.stderr,
        new RegExp(`acu/changes/add-login/proposal\\.md:${lineOf(mismatchText, '- 变更 ID')}\\b`),
      );
    } finally {
      mismatch.cleanup();
    }

    const badDirectory = createProposalProject('Add_Login', proposalFor('Add_Login'));
    try {
      const result = badDirectory.run(['validate']);
      assert.equal(result.status, 1, '非法目录名应失败');
      assert.match(result.stderr, /\[proposal\.invalid-change-id\]/);
      assert.ok(result.stderr.includes('变更目录名'));
    } finally {
      badDirectory.cleanup();
    }
  });

  it('变更 ID 在活跃与归档中必须唯一：归档已存在或另一活跃提案声明同一 ID 都会被拒绝', () => {
    const archived = createProposalProject();
    try {
      archived.write('acu/archive/add-login/proposal.md', VALID_PROPOSAL);
      const result = archived.run(['validate']);
      assert.equal(result.status, 1, '归档中已存在同 ID 应失败');
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /\[proposal\.change-id-duplicate\]/);
      assert.match(result.stderr, /acu\/archive\/add-login/);
      assert.match(result.stderr, /唯一/);
      assert.match(result.stderr, /acu\/changes\/add-login\/proposal\.md:\d+/);
    } finally {
      archived.cleanup();
    }

    const conflicting = createProposalProject('other-change', proposalFor('add-login'));
    try {
      conflicting.write('acu/changes/add-login/proposal.md', VALID_PROPOSAL);
      const result = conflicting.run(['validate']);
      assert.equal(result.status, 1, '另一个活跃变更已使用该 ID 应失败');
      assert.match(result.stderr, /\[proposal\.change-id-duplicate\]/);
      assert.match(result.stderr, /acu\/changes\/add-login/);
      assert.match(result.stderr, /\[proposal\.change-id-mismatch\]/);
    } finally {
      conflicting.cleanup();
    }
  });

  it('--change 只校验指定变更：其它活跃变更的合法或非法提案都不影响结果', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', VALID_CONFIG);
      project.write('acu/changes/good-change/proposal.md', proposalFor('good-change'));
      writeValidSpecAndTasks(project, 'good-change');
      project.write(
        'acu/changes/bad-change/proposal.md',
        proposalFor('bad-change').replace('- 规模：中', '- 规模：巨大'),
      );
      writeValidSpecAndTasks(project, 'bad-change');
      const before = project.snapshot();

      const all = project.run(['validate']);
      assert.equal(all.status, 1);
      assert.match(all.stderr, /bad-change/);
      assert.match(all.stderr, /\[proposal\.invalid-size\]/);
      assert.equal(all.stderr.includes('good-change'), false, '合法变更不应出现在错误里');

      const onlyGood = project.run(['validate', '--change', 'good-change']);
      assert.equal(onlyGood.status, 0, `stderr：${onlyGood.stderr}`);
      assert.equal(onlyGood.stderr, '');
      assert.match(onlyGood.stdout, /1 个活跃变更/);

      const onlyBad = project.run(['validate', '--change', 'bad-change']);
      assert.equal(onlyBad.status, 1);
      assert.equal(onlyBad.stdout, '');
      assert.match(onlyBad.stderr, /bad-change/);
      assert.match(onlyBad.stderr, /\[proposal\.invalid-size\]/);
      assert.equal(onlyBad.stderr.includes('good-change'), false);

      const equalsForm = project.run(['validate', '--change=good-change', '--json']);
      assert.equal(equalsForm.status, 0, `stderr：${equalsForm.stderr}`);
      const json = JSON.parse(equalsForm.stdout);
      assert.equal(json.ok, true);
      assert.deepEqual(json.issues, []);

      assert.deepEqual(project.snapshot(), before, 'validate 不应修改任何文件');
    } finally {
      project.cleanup();
    }
  });

  it('--change 指定不存在或非法的变更 ID：校验失败（退出 1）并给出稳定错误码', () => {
    const project = createProposalProject('add-login');
    try {
      const missing = project.run(['validate', '--change', 'does-not-exist']);
      assert.equal(missing.status, 1);
      assert.equal(missing.stdout, '');
      assert.match(missing.stderr, /\[change\.not-found\]/);
      assert.ok(missing.stderr.includes('does-not-exist'));
      assert.match(missing.stderr, /[\u4e00-\u9fff]/u);

      for (const invalid of ['Bad_ID', '../add-login', 'add login']) {
        const result = project.run(['validate', '--change', invalid]);
        assert.equal(result.status, 1, `非法 --change 值「${invalid}」应校验失败`);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /\[change\.invalid-id\]/);
        assert.match(result.stderr, /[\u4e00-\u9fff]/u);
      }
    } finally {
      project.cleanup();
    }
  });

  it('--change 缺少值、重复或出现多余参数属于用法错误：退出 2 且不写文件', () => {
    const project = createProposalProject('add-login');
    try {
      const before = project.snapshot();
      const cases = [
        ['validate', '--change'],
        ['validate', '--change', '--json'],
        ['validate', '--change', 'add-login', '--change', 'add-login'],
        ['validate', '--change='],
        ['validate', '--change', 'add-login', 'extra'],
        ['validate', '--change', 'add-login', '--frobnicate'],
      ];
      for (const args of cases) {
        const result = project.run(args);
        assert.equal(result.status, 2, `参数 ${args.join(' ')} 应为用法错误；stderr：${result.stderr}`);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /[\u4e00-\u9fff]/u);
      }
      assert.deepEqual(project.snapshot(), before);
    } finally {
      project.cleanup();
    }
  });

  it('validate --json：非法提案输出唯一合法 JSON，问题带 changeId、文件、行号、错误码与中文说明', () => {
    const text = proposalFor('add-login')
      .replace('- 规模：中', '- 规模：巨大')
      .replace('- 跳过阶段：无', '- 跳过阶段：实现');
    const project = createProposalProject('add-login', text);
    try {
      const result = project.run(['validate', '--json']);
      assert.equal(result.status, 1);
      assert.equal(result.stderr, '', '--json 时错误只放在 JSON 中，不夹日志');
      const parsed = JSON.parse(result.stdout);
      assert.equal(parsed.version, 1);
      assert.equal(parsed.ok, false);
      assert.ok(Array.isArray(parsed.issues));
      const codes = parsed.issues.map((issue) => issue.code);
      assert.ok(codes.includes('proposal.invalid-size'));
      assert.ok(codes.includes('proposal.missing-skip-reason'));

      const sizeIssue = parsed.issues.find((issue) => issue.code === 'proposal.invalid-size');
      assert.equal(sizeIssue.changeId, 'add-login');
      assert.equal(sizeIssue.file, 'acu/changes/add-login/proposal.md');
      assert.equal(sizeIssue.line, lineOf(text, '- 规模'));
      assert.equal(typeof sizeIssue.message, 'string');
      assert.match(sizeIssue.message, /[\u4e00-\u9fff]/u);
      for (const issue of parsed.issues) {
        assert.equal(typeof issue.code, 'string');
        assert.equal(typeof issue.file, 'string');
        assert.match(issue.message, /[\u4e00-\u9fff]/u);
        assert.equal(issue.changeId, 'add-login');
      }
    } finally {
      project.cleanup();
    }
  });

  it('validate --json 同时汇总配置与多个提案的问题；配置问题不带 changeId', () => {
    const project = createProposalProject(
      'add-login',
      proposalFor('add-login').replace('- 跳过阶段：无', '- 跳过阶段：实现'),
    );
    try {
      project.write('acu/config.yaml', VALID_CONFIG.replace('version: 1', 'version: 2'));
      const result = project.run(['validate', '--json']);
      assert.equal(result.status, 1);
      assert.equal(result.stderr, '');
      const parsed = JSON.parse(result.stdout);
      assert.equal(parsed.ok, false);
      const configIssue = parsed.issues.find((issue) => issue.code === 'config.invalid-version');
      assert.ok(configIssue, '应包含配置问题');
      assert.equal('changeId' in configIssue, false);
      assert.ok(parsed.issues.some((issue) => issue.code === 'proposal.missing-skip-reason'));
    } finally {
      project.cleanup();
    }
  });
});
