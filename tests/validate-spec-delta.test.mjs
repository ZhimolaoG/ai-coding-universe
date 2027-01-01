import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const VALID_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证独立行为契约校验的示例项目。',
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

function proposalFor(changeId) {
  return VALID_PROPOSAL.replaceAll('add-login', changeId);
}

function requirementBlock({
  id = 'REQ-AUTH-001',
  title = '登录入口',
  prose = '登录页必须接受邮箱与密码。',
  scenarios = ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
} = {}) {
  const lines = [`### ${id} ${title}`, '', prose, ''];
  if (scenarios !== null) {
    lines.push('#### 验收场景', '');
    for (const scenario of scenarios) {
      lines.push(`- ${scenario}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

function specText(blocks, heading = '# 登录 行为契约') {
  return [heading, '', ...blocks.flatMap((block) => [block, ''])].join('\n');
}

function tasksText(changeId, ids = ['REQ-AUTH-001']) {
  return [
    `# 任务清单：${changeId}`,
    '',
    ...ids.flatMap((id, index) => [
      `- [ ] **T${index + 1}** 实现 ${id}`,
      `  - 对应需求：${id}`,
      `  - 依赖：${index === 0 ? '无' : `T${index}`}`,
      '  - 验证：运行 npm test。',
      '',
    ]),
    '## 验证项',
    '',
    '### V1 登录入口验证',
    '',
    '- 证据方式：工具执行',
    '- 命令：node -e "process.exit(0)"',
    '- 通过标准：命令退出码为 0。',
    '- 关联任务：T1',
    `- 对应需求：${ids[0]}`,
    '',
  ].join('\n');
}

function createSpecProject({
  changeId = 'add-login',
  spec,
  tasks = undefined,
  includeSpec = true,
  includeTasks = true,
  main = {},
} = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', VALID_CONFIG);
  project.write(`acu/changes/${changeId}/proposal.md`, proposalFor(changeId));
  if (includeSpec) {
    project.write(`acu/changes/${changeId}/spec.md`, spec ?? specText([requirementBlock()]));
  }
  const ids = typeof spec === 'string'
    ? [...new Set([...spec.matchAll(/^###\s+(REQ-[A-Z][A-Z0-9]*-\d{3})\b/gmu)].map((match) => match[1]))]
    : ['REQ-AUTH-001'];
  if (includeTasks) {
    project.write(
      `acu/changes/${changeId}/tasks.md`,
      tasks ?? tasksText(changeId, ids.length === 0 ? ['REQ-AUTH-001'] : ids),
    );
  }
  for (const [name, text] of Object.entries(main)) {
    project.write(`acu/specs/${name}/spec.md`, text);
  }
  return project;
}

function issueCodes(result) {
  return JSON.parse(result.stdout).issues.map((issue) => issue.code);
}

describe('acu validate：独立行为契约', () => {
  it('合法的 spec.md 通过校验；早期阶段允许尚未写任务，旧布局则明确报错', () => {
    const valid = createSpecProject();
    try {
      const before = valid.snapshot();
      const result = valid.run(['validate']);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, '');
      assert.match(result.stdout, /校验通过/);
      assert.deepEqual(valid.snapshot(), before, 'validate 不得改写任何文件');
    } finally {
      valid.cleanup();
    }

    const early = createSpecProject({ includeTasks: false });
    try {
      const result = early.run(['validate']);
      assert.equal(result.status, 0, `早期阶段尚未写任务应可校验；stderr：${result.stderr}`);
      assert.equal(early.exists('acu/changes/add-login/tasks.md'), false);
    } finally {
      early.cleanup();
    }

    const legacy = createSpecProject({ includeSpec: false });
    try {
      legacy.write('acu/changes/add-login/specs/auth/spec.md', '# 登录 规范增量\n\n## 新增需求\n');
      const result = legacy.run(['validate', '--json']);
      assert.equal(result.status, 1);
      assert.ok(issueCodes(result).includes('spec.legacy-layout'));
      assert.match(JSON.parse(result.stdout).issues.find((issue) => issue.code === 'spec.legacy-layout').message, /spec\.md/);
    } finally {
      legacy.cleanup();
    }
  });

  it('旧操作小节、旧标题、无需求与游离内容全部拒绝，并给出文件、行号与中文说明', () => {
    const block = requirementBlock();
    const cases = [
      { text: ['# 登录 规范增量', '', block].join('\n'), code: 'spec.invalid-heading' },
      { text: ['# 登录 行为契约', '', '## 新增需求', '', block].join('\n'), code: 'spec.invalid-section' },
      { text: ['# 登录 行为契约', '', '这段说明无法归入需求块。', '', block].join('\n'), code: 'spec.content-outside-section' },
      { text: '# 登录 行为契约\n', code: 'spec.missing-requirement' },
    ];
    for (const testCase of cases) {
      const project = createSpecProject({ spec: testCase.text });
      try {
        const result = project.run(['validate', '--change', 'add-login', '--json']);
        assert.equal(result.status, 1);
        assert.equal(result.stderr, '');
        const issues = JSON.parse(result.stdout).issues;
        const issue = issues.find((candidate) => candidate.code === testCase.code);
        assert.ok(issue, `${testCase.code} 未出现：${result.stdout}`);
        assert.equal(issue.file, 'acu/changes/add-login/spec.md');
        assert.equal(issue.changeId, 'add-login');
        assert.equal(typeof issue.line, 'number');
        assert.match(issue.message, /[\u4e00-\u9fff]/u);
      } finally {
        project.cleanup();
      }
    }
  });

  it('缺少验收场景、缺少规范用语、非法编号与缺少标题均按需求块规则报告', () => {
    const cases = [
      { text: specText([requirementBlock({ scenarios: null })]), code: 'spec.missing-acceptance-scenario' },
      { text: specText([requirementBlock({ scenarios: ['场景缺少连接词。'] })]), code: 'spec.missing-acceptance-scenario' },
      { text: specText([requirementBlock({ prose: '登录页接受邮箱与密码。' })]), code: 'spec.missing-normative-word' },
      { text: specText([requirementBlock({ id: 'bad-id' })]), code: 'spec.invalid-requirement-id' },
      { text: specText(['### REQ-AUTH-001\n\n登录页必须接受邮箱与密码。\n\n#### 验收场景\n\n- 假如输入正确，那么进入工作台。\n']), code: 'spec.missing-requirement-title' },
    ];
    for (const testCase of cases) {
      const project = createSpecProject({ spec: testCase.text });
      try {
        const result = project.run(['validate', '--change', 'add-login', '--json']);
        assert.equal(result.status, 1);
        const issue = JSON.parse(result.stdout).issues.find((candidate) => candidate.code === testCase.code);
        assert.ok(issue, `${testCase.code} 未出现：${result.stdout}`);
        assert.equal(issue.file, 'acu/changes/add-login/spec.md');
        assert.match(issue.message, /需求/);
      } finally {
        project.cleanup();
      }
    }
  });

  it('规范用语只检查验收场景之前的正文；两种验收场景写法都可接受', () => {
    const valid = createSpecProject({
      spec: specText([
        requirementBlock({ id: 'REQ-AUTH-001', prose: '登录页必须接受邮箱与密码。' }),
        requirementBlock({
          id: 'REQ-AUTH-002',
          prose: '登录失败时系统应该显示明确提示。',
          scenarios: ['假如用户输入错误密码，当提交表单时，那么显示明确提示。'],
        }),
        requirementBlock({
          id: 'REQ-AUTH-003',
          prose: '用户应该可以退出登录。',
          scenarios: ['假如用户已登录，那么可以选择退出。'],
        }),
      ]),
    });
    try {
      const result = valid.run(['validate']);
      assert.equal(result.status, 0, result.stderr);
    } finally {
      valid.cleanup();
    }

    const scenarioCannotSupplyNormativeWord = createSpecProject({
      spec: specText([
        requirementBlock({
          prose: '登录页接受邮箱与密码。',
          scenarios: ['假如用户输入正确凭据，那么可以进入工作台。'],
        }),
      ]),
    });
    try {
      const result = scenarioCannotSupplyNormativeWord.run(['validate']);
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('[spec.missing-normative-word]'), result.stderr);
    } finally {
      scenarioCannotSupplyNormativeWord.cleanup();
    }
  });

  it('同一份 Spec 中需求编号重复被拒绝并指出两个位置；缺一级标题或存在多个一级标题也被拒绝', () => {
    const duplicate = createSpecProject({
      spec: specText([
        requirementBlock({ id: 'REQ-AUTH-001', title: '登录入口' }),
        requirementBlock({ id: 'REQ-AUTH-001', title: '重复入口' }),
      ]),
    });
    try {
      const result = duplicate.run(['validate', '--change', 'add-login']);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /\[spec\.duplicate-requirement-id\]/);
      assert.match(result.stderr, /第 3 行与第 12 行/);
    } finally {
      duplicate.cleanup();
    }

    for (const text of [
      specText([requirementBlock()], '# '),
      specText([requirementBlock()], '# 登录 行为契约\n\n# 另一个 行为契约'),
    ]) {
      const project = createSpecProject({ spec: text });
      try {
        const result = project.run(['validate', '--change', 'add-login']);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /\[spec\.invalid-heading\]|\[spec\.missing-heading\]/);
      } finally {
        project.cleanup();
      }
    }
  });

  it('每次变更独立：两个活跃变更可使用相同需求编号，各自引用自己的契约，不比较、不合并', () => {
    const first = createSpecProject({ changeId: 'first-change' });
    try {
      first.write(
        'acu/changes/second-change/proposal.md',
        proposalFor('second-change'),
      );
      first.write(
        'acu/changes/second-change/spec.md',
        specText([requirementBlock({ title: '第二个独立需求' })], '# 第二个需求 行为契约'),
      );
      first.write('acu/changes/second-change/tasks.md', tasksText('second-change', ['REQ-AUTH-001']));
      const result = first.run(['validate']);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(first.exists('acu/specs'), false, '不得创建全局主规格');
    } finally {
      first.cleanup();
    }
  });

  it('遗留 acu/specs 主规格只是普通历史文件，不参与解释或校验；非法内容不会连累独立变更', () => {
    const project = createSpecProject({
      main: {
        auth: '# 登录\n\n## 新增需求\n\n### REQ-BAD\n\n这不是合法的历史主规格。\n',
      },
    });
    try {
      const result = project.run(['validate']);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(project.read('acu/specs/auth/spec.md').includes('REQ-BAD'), true);
    } finally {
      project.cleanup();
    }
  });

  it('--change 只校验选中变更：其它活跃变更的坏 Spec 不影响结果，--json 仍输出唯一合法 JSON', () => {
    const project = createSpecProject({ changeId: 'good-change' });
    try {
      project.write('acu/changes/bad-change/proposal.md', proposalFor('bad-change'));
      project.write('acu/changes/bad-change/spec.md', '# 坏的 规范增量\n\n## 新增需求\n');
      project.write('acu/changes/bad-change/tasks.md', tasksText('bad-change', ['REQ-AUTH-001']));
      const good = project.run(['validate', '--change', 'good-change', '--json']);
      assert.equal(good.status, 0, good.stderr);
      assert.deepEqual(JSON.parse(good.stdout), { version: 1, ok: true, issues: [] });

      const bad = project.run(['validate', '--change', 'bad-change', '--json']);
      assert.equal(bad.status, 1);
      const codes = issueCodes(bad);
      assert.ok(codes.includes('spec.invalid-heading'));
      assert.ok(!codes.includes('task.missing'));
    } finally {
      project.cleanup();
    }
  });
});
