import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createTempProject, REPOSITORY_ROOT } from './support/temp-project.mjs';
import { runEsbuild } from './support/esbuild-cli.mjs';

const VALID_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证任务清单校验的示例项目。',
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

/** 生成一段满足格式规则的需求块。 */
function requirementBlock({
  id = 'REQ-AUTH-001',
  title = '登录入口',
  prose = '登录页必须接受邮箱与密码。',
  scenarios = ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
} = {}) {
  return [
    `### ${id} ${title}`,
    '',
    prose,
    '',
    '#### 验收场景',
    '',
    ...scenarios.map((scenario) => `- ${scenario}`),
    '',
  ].join('\n');
}

/** 生成一份规范增量；sections 为 [小节名, 需求块文本[]] 的列表。 */
function deltaText(sections) {
  const lines = ['# 登录 规范增量', ''];
  for (const [name, blocks] of sections) {
    lines.push(`## ${name}`, '');
    for (const block of blocks) {
      lines.push(block, '');
    }
  }
  return lines.join('\n');
}

function taskText({
  id = 'T1',
  description = '建立登录表单的校验规则',
  status = ' ',
  requirements = 'REQ-AUTH-001',
  dependencies = '无',
  verification = '运行 npm test，并人工核对缺失字段时的提示。',
  fields = ['对应需求', '依赖', '验证'],
} = {}) {
  const values = { 对应需求: requirements, 依赖: dependencies, 验证: verification };
  return [
    `- [${status}] **${id}** ${description}`,
    ...fields.map((field) => `  - ${field}：${values[field]}`),
    '',
  ].join('\n');
}

/** 写配置、提案、主规格、规范增量与可选任务清单，返回临时项目。 */
function createTaskProject({ changeId = 'add-login', delta, main = {}, tasks } = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', VALID_CONFIG);
  project.write(`acu/changes/${changeId}/proposal.md`, proposalFor(changeId));
  project.write(
    `acu/changes/${changeId}/specs/auth/spec.md`,
    delta ?? deltaText([['新增需求', [requirementBlock()]]]),
  );
  if (tasks !== undefined) {
    let content = tasks;
    if (!content.includes('## 验证项')) {
      const taskId = /^\s*- \[[ xX]\] \*\*(T[1-9]\d*)\*\*/mu.exec(content)?.[1];
      const requirementId = /^\s+- 对应需求：.*?(REQ-[A-Z][A-Z0-9]*-\d{3})/mu.exec(content)?.[1];
      if (taskId !== undefined && requirementId !== undefined) {
        content = [
          content.trimEnd(),
          '',
          '## 验证项',
          '',
          '### V1 验证通过',
          '',
          '- 证据方式：工具执行',
          '- 命令：node -e "process.exit(0)"',
          '- 通过标准：命令退出码为 0。',
          `- 关联任务：${taskId}`,
          `- 对应需求：${requirementId}`,
          '',
        ].join('\n');
      }
    }
    project.write(`acu/changes/${changeId}/tasks.md`, content);
  }
  for (const [capability, text] of Object.entries(main)) {
    project.write(`acu/specs/${capability}/spec.md`, text);
  }
  return project;
}

/** 通过开发依赖 esbuild CLI 加载一个 TypeScript 核心模块，验证可复用的纯函数接缝。 */
async function importCoreModule(relativePath) {
  const directory = mkdtempSync(join(tmpdir(), 'acu-core-module-'));
  const outfile = join(directory, 'module.mjs');
  try {
    const result = runEsbuild(
      [
        join(REPOSITORY_ROOT, relativePath),
        '--bundle',
        '--platform=node',
        '--format=esm',
        '--target=node20',
        '--log-level=warning',
        `--outfile=${outfile}`,
      ],
      { cwd: REPOSITORY_ROOT },
    );
    if (result.error !== undefined) {
      throw result.error;
    }
    assert.equal(result.status, 0, `加载核心模块 ${relativePath} 失败`);
    return await import(pathToFileURL(outfile).href);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('acu validate：任务清单', () => {
  it('缺少必需字段时以中文错误拒绝：指出任务编号、文件、行号并退出 1', () => {
    const project = createTaskProject({
      tasks: taskText({ fields: ['对应需求', '依赖'] }),
    });
    try {
      const result = project.run(['validate']);
      assert.equal(result.status, 1, `缺少「验证：」应校验失败；stdout：${result.stdout}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /[\u4e00-\u9fff]/u);
      assert.ok(result.stderr.includes('[task.missing-field]'), result.stderr);
      assert.match(result.stderr, /T1/);
      assert.match(result.stderr, /验证/);
      assert.match(result.stderr, /acu\/changes\/add-login\/tasks\.md:\d+/);
    } finally {
      project.cleanup();
    }
  });

  it('合法任务清单（未完成与已完成）通过；没有 tasks.md 时也正常，validate 不改动文件', () => {
    const legalTasks = taskText({ id: 'T1', status: 'x' }) + taskText({
      id: 'T2',
      description: '显示登录失败提示',
      status: ' ',
      dependencies: 'T1',
      verification: '运行 npm test，并人工核对错误密码后的提示。',
    });
    const project = createTaskProject({ tasks: legalTasks });
    try {
      const verified = project.run([
        'verify',
        '--change',
        'add-login',
        '--item',
        'V1',
        '--json',
      ]);
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      const before = project.snapshot();
      const result = project.run(['validate']);
      assert.equal(result.status, 0, `合法任务清单应通过；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.match(result.stdout, /校验通过/);
      assert.match(result.stdout, /任务清单/);
      assert.deepEqual(project.snapshot(), before, 'validate 不得改写任务状态或任何文件');
    } finally {
      project.cleanup();
    }

    const early = createTaskProject();
    try {
      const result = early.run(['validate']);
      assert.equal(result.status, 0, `尚无 tasks.md 的早期变更应通过；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.equal(early.exists('acu/changes/add-login/tasks.md'), false, 'validate 不得创建 tasks.md');
    } finally {
      early.cleanup();
    }
  });

  it('tasks.md 路径存在但不是普通文件时报告可定位的 task.unreadable', () => {
    const project = createTaskProject();
    try {
      project.write('acu/changes/add-login/tasks.md/not-a-task.txt', '占位文件\n');
      const result = project.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[task.unreadable]'), result.stderr);
      assert.match(result.stderr, /acu\/changes\/add-login\/tasks\.md/);
      assert.match(result.stderr, /add-login/);
      assert.match(result.stderr, /普通文件/);
    } finally {
      project.cleanup();
    }
  });

  it('重复任务编号与非法任务行被拒绝，并给出任务编号或格式说明', () => {
    const duplicate = createTaskProject({
      tasks: taskText({ id: 'T1' }) + taskText({ id: 'T1', description: '重复声明的任务' }),
    });
    try {
      const result = duplicate.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[task.duplicate-id]'), result.stderr);
      assert.match(result.stderr, /T1/);
      assert.match(result.stderr, /重复/);
      assert.match(result.stderr, /acu\/changes\/add-login\/tasks\.md:\d+/);
    } finally {
      duplicate.cleanup();
    }

    const invalidIds = ['T0', 'T01', 'T-1', 'T01x'];
    for (const id of invalidIds) {
      const project = createTaskProject({
        tasks: taskText({ id }),
      });
      try {
        const result = project.run(['validate']);
        assert.equal(result.status, 1, `${id} 应被拒绝`);
        assert.equal(result.stdout, '');
        assert.ok(result.stderr.includes('[task.invalid-id]'), result.stderr);
        assert.ok(result.stderr.includes(id), result.stderr);
        assert.match(result.stderr, /正整数|前导零/);
        assert.match(result.stderr, /acu\/changes\/add-login\/tasks\.md:\d+/);
      } finally {
        project.cleanup();
      }
    }

    const noBoldId = createTaskProject({
      tasks: [
        '- [ ] T1 建立登录表单的校验规则',
        '  - 对应需求：REQ-AUTH-001',
        '  - 依赖：无',
        '  - 验证：运行 npm test。',
        '',
      ].join('\n'),
    });
    try {
      const result = noBoldId.run(['validate']);
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('[task.invalid-format]'), result.stderr);
      assert.match(result.stderr, /\*\*T<N>\*\*/);
      assert.match(result.stderr, /acu\/changes\/add-login\/tasks\.md:1/);
    } finally {
      noBoldId.cleanup();
    }
  });

  it('依赖不存在的任务被拒绝并定位到依赖行；合法的多依赖与较小任务引用通过', () => {
    const missingTasks =
      taskText({ id: 'T1' }) +
      taskText({
        id: 'T2',
        description: '显示登录失败提示',
        dependencies: 'T99',
      });
    const missing = createTaskProject({ tasks: missingTasks });
    try {
      const dependencyLine = missingTasks.split('\n').findIndex((line) => line.includes('依赖：T99')) + 1;
      const result = missing.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[task.dependency-not-found]'), result.stderr);
      assert.match(result.stderr, /T2/);
      assert.match(result.stderr, /T99/);
      assert.match(result.stderr, new RegExp(`acu/changes/add-login/tasks\\.md:${dependencyLine}\\b`));
    } finally {
      missing.cleanup();
    }

    const legalTasks =
      taskText({ id: 'T1' }) +
      taskText({ id: 'T2', description: '显示登录失败提示', dependencies: 'T1' }) +
      taskText({
        id: 'T3',
        description: '联调登录入口与失败提示',
        dependencies: 'T1、T2',
      });
    const legal = createTaskProject({ tasks: legalTasks });
    try {
      const result = legal.run(['validate']);
      assert.equal(result.status, 0, `合法依赖应通过；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      legal.cleanup();
    }
  });

  it('依赖语法只接受「无」或 T 正整数列表；非法依赖被拒绝并指向任务与依赖行', () => {
    for (const dependencies of ['T1x', 'AUTH-1', '无、T1', 'T0']) {
      const tasks = taskText({ dependencies });
      const project = createTaskProject({ tasks });
      try {
        const dependencyLine = tasks.split('\n').findIndex((line) => line.includes('  - 依赖：')) + 1;
        const result = project.run(['validate']);
        assert.equal(result.status, 1, `依赖「${dependencies}」应被拒绝`);
        assert.equal(result.stdout, '');
        assert.ok(result.stderr.includes('[task.invalid-dependency]'), result.stderr);
        assert.match(result.stderr, /T1/);
        assert.match(result.stderr, /依赖/);
        assert.match(result.stderr, /acu\/changes\/add-login\/tasks\.md:\d+/);
        assert.ok(result.stderr.includes(`.md:${dependencyLine}`), result.stderr);
      } finally {
        project.cleanup();
      }
    }
  });

  it('任务不能依赖自身：报告自依赖并定位到该任务与依赖行', () => {
    const tasks = taskText({ id: 'T1', dependencies: 'T1' });
    const project = createTaskProject({ tasks });
    try {
      const dependencyLine = tasks.split('\n').findIndex((line) => line.includes('依赖：T1')) + 1;
      const result = project.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[task.self-dependency]'), result.stderr);
      assert.match(result.stderr, /T1/);
      assert.match(result.stderr, /自身|自依赖/);
      assert.ok(result.stderr.includes(`.md:${dependencyLine}`), result.stderr);
    } finally {
      project.cleanup();
    }
  });

  it('任务不能依赖编号更大的既有任务：报告顺序错误并保留其他合法依赖', () => {
    const tasks =
      taskText({ id: 'T1', dependencies: 'T2' }) +
      taskText({ id: 'T2', description: '显示登录失败提示', dependencies: 'T1' });
    const project = createTaskProject({ tasks });
    try {
      const dependencyLine = tasks.split('\n').findIndex((line) => line.includes('依赖：T2')) + 1;
      const result = project.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[task.dependency-not-smaller]'), result.stderr);
      assert.match(result.stderr, /T1/);
      assert.match(result.stderr, /T2/);
      assert.match(result.stderr, /更大|编号更小/);
      assert.ok(result.stderr.includes(`.md:${dependencyLine}`), result.stderr);
      assert.equal(result.stderr.includes('[task.dependency-not-found]'), false, result.stderr);
    } finally {
      project.cleanup();
    }
  });

  it('依赖成环被拒绝：指出环上的任务编号、循环路径与文件行号', () => {
    const tasks =
      taskText({ id: 'T1', dependencies: 'T2' }) +
      taskText({ id: 'T2', description: '显示登录失败提示', dependencies: 'T1' });
    const project = createTaskProject({ tasks });
    try {
      const result = project.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      const cycleLines = result.stderr
        .split('\n')
        .filter((line) => line.includes('[task.dependency-cycle]'));
      assert.equal(cycleLines.length, 2, `环上的两个任务都应被报告：${result.stderr}`);
      assert.ok(cycleLines.some((line) => line.includes('T1')), result.stderr);
      assert.ok(cycleLines.some((line) => line.includes('T2')), result.stderr);
      assert.match(result.stderr, /T1\s*→\s*T2\s*→\s*T1/);
      assert.match(result.stderr, /依赖循环|成环/);
      for (const line of cycleLines) {
        assert.match(line, /acu\/changes\/add-login\/tasks\.md:\d+/);
      }
    } finally {
      project.cleanup();
    }
  });

  it('未知或格式错误的需求引用被拒绝，并定位到对应需求行', () => {
    const unknownTasks = taskText({ requirements: 'REQ-AUTH-001、REQ-AUTH-999' });
    const unknown = createTaskProject({ tasks: unknownTasks });
    try {
      const requirementLine =
        unknownTasks.split('\n').findIndex((line) => line.includes('REQ-AUTH-999')) + 1;
      const result = unknown.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[task.unknown-requirement]'), result.stderr);
      assert.match(result.stderr, /T1/);
      assert.match(result.stderr, /REQ-AUTH-999/);
      assert.match(result.stderr, /不存在|新增或修改/);
      assert.ok(result.stderr.includes(`.md:${requirementLine}`), result.stderr);
      assert.equal(result.stderr.includes('[task.uncovered-requirement]'), false, result.stderr);
    } finally {
      unknown.cleanup();
    }

    for (const reference of ['REQ-auth-001', '无', 'REQ-AUTH-001标题']) {
      const tasks = taskText({ requirements: `REQ-AUTH-001、${reference}` });
      const project = createTaskProject({ tasks });
      try {
        const result = project.run(['validate']);
        assert.equal(result.status, 1, `需求引用「${reference}」应被拒绝`);
        assert.equal(result.stdout, '');
        assert.ok(result.stderr.includes('[task.invalid-requirement-reference]'), result.stderr);
        assert.ok(result.stderr.includes('T1'), result.stderr);
        assert.ok(result.stderr.includes(reference), result.stderr);
        assert.match(result.stderr, /REQ-<AREA>-<NNN>/);
        assert.match(result.stderr, /acu\/changes\/add-login\/tasks\.md:\d+/);
      } finally {
        project.cleanup();
      }
    }
  });

  it('只能引用本变更增量新增或修改的需求：仅存在于主规格或其它变更的编号也算未知', () => {
    const main = [
      '# 登录',
      '',
      requirementBlock({ id: 'REQ-AUTH-002', title: '已有登录审计' }),
      '',
    ].join('\n');
    const project = createTaskProject({
      main: { auth: main },
      tasks: taskText({ requirements: 'REQ-AUTH-001、REQ-AUTH-002' }),
    });
    try {
      project.write(
        'acu/changes/add-login/specs/billing/spec.md',
        deltaText([['新增需求', [requirementBlock({ id: 'REQ-BILL-001' })]]]),
      );
      const result = project.run(['validate']);
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('[task.unknown-requirement]'), result.stderr);
      assert.match(result.stderr, /REQ-AUTH-002/);
      assert.match(result.stderr, /REQ-BILL-001/);
      assert.equal(result.stderr.includes('REQ-AUTH-001 不存在'), false, result.stderr);
    } finally {
      project.cleanup();
    }
  });

  it('删除的需求不得被任务引用，也不要求被任务覆盖；只引用新增需求可以通过', () => {
    const main = ['# 登录', '', requirementBlock({ id: 'REQ-AUTH-001' }), ''].join('\n');
    const delta = deltaText([
      ['新增需求', [requirementBlock({ id: 'REQ-AUTH-002', title: '登录失败提示' })]],
      ['删除需求', ['### REQ-AUTH-001 登录入口']],
    ]);
    const removedTasks = taskText({ requirements: 'REQ-AUTH-001、REQ-AUTH-002' });
    const removed = createTaskProject({ main: { auth: main }, delta, tasks: removedTasks });
    try {
      const requirementLine =
        removedTasks.split('\n').findIndex((line) => line.includes('对应需求：')) + 1;
      const result = removed.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[task.removed-requirement-reference]'), result.stderr);
      assert.match(result.stderr, /T1/);
      assert.match(result.stderr, /REQ-AUTH-001/);
      assert.match(result.stderr, /删除/);
      assert.ok(result.stderr.includes(`.md:${requirementLine}`), result.stderr);
      assert.equal(result.stderr.includes('[task.uncovered-requirement]'), false, result.stderr);
    } finally {
      removed.cleanup();
    }

    const valid = createTaskProject({
      main: { auth: main },
      delta,
      tasks: taskText({ requirements: 'REQ-AUTH-002' }),
    });
    try {
      const result = valid.run(['validate']);
      assert.equal(result.status, 0, `只覆盖新增需求应通过；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      valid.cleanup();
    }
  });

  it('新增与修改的需求都必须至少被一个任务覆盖，跨能力汇总且每条漏项单独报告', () => {
    const main = ['# 登录', '', requirementBlock({ id: 'REQ-AUTH-001' }), ''].join('\n');
    const authDelta = deltaText([
      ['新增需求', [requirementBlock({ id: 'REQ-AUTH-002', title: '登录失败提示' })]],
      ['修改需求', [requirementBlock({ id: 'REQ-AUTH-001', prose: '登录页必须接受邮箱与密码，并应该提示必填。' })]],
    ]);
    const tasksWith = (requirements) =>
      taskText({
        requirements,
        verification: '运行 npm test，并人工核对登录成功与失败提示。',
      });
    const valid = createTaskProject({ main: { auth: main }, delta: authDelta, tasks: tasksWith('REQ-AUTH-001、REQ-AUTH-002、REQ-BILL-001') });
    try {
      valid.write(
        'acu/changes/add-login/specs/billing/spec.md',
        deltaText([['新增需求', [requirementBlock({ id: 'REQ-BILL-001', title: '账单入口' })]]]),
      );
      const result = valid.run(['validate']);
      assert.equal(result.status, 0, `所有新增/修改需求均被引用应通过；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      valid.cleanup();
    }

    const cases = [
      { requirements: 'REQ-AUTH-001', missing: ['REQ-AUTH-002', 'REQ-BILL-001'] },
      { requirements: 'REQ-AUTH-002、REQ-BILL-001', missing: ['REQ-AUTH-001'] },
    ];
    for (const testCase of cases) {
      const project = createTaskProject({
        main: { auth: main },
        delta: authDelta,
        tasks: tasksWith(testCase.requirements),
      });
      try {
        project.write(
          'acu/changes/add-login/specs/billing/spec.md',
          deltaText([['新增需求', [requirementBlock({ id: 'REQ-BILL-001', title: '账单入口' })]]]),
        );
        const result = project.run(['validate']);
        assert.equal(result.status, 1);
        assert.equal(result.stdout, '');
        const uncoveredLines = result.stderr
          .split('\n')
          .filter((line) => line.includes('[task.uncovered-requirement]'));
        assert.equal(
          uncoveredLines.length,
          testCase.missing.length,
          `应只报告漏覆盖的需求：${result.stderr}`,
        );
        for (const id of testCase.missing) {
          const line = uncoveredLines.find((candidate) => candidate.includes(id));
          assert.ok(line, `漏覆盖错误应包含 ${id}：${result.stderr}`);
          assert.match(line, /acu\/changes\/add-login\/tasks\.md:\d+/);
          assert.match(line, /未.*引用|未覆盖/);
        }
      } finally {
        project.cleanup();
      }
    }
  });

  it('--json 失败时 stdout 只有唯一合法 JSON，任务问题带变更、文件、行号与中文说明', () => {
    const project = createTaskProject({
      tasks: taskText({ dependencies: 'T99' }),
    });
    try {
      const failed = project.run(['validate', '--json']);
      assert.equal(failed.status, 1);
      assert.equal(failed.stderr, '', '--json 时不应向 stderr 写日志');
      const parsed = JSON.parse(failed.stdout);
      assert.equal(parsed.version, 1);
      assert.equal(parsed.ok, false);
      assert.ok(Array.isArray(parsed.issues));
      const issue = parsed.issues.find((candidate) => candidate.code === 'task.dependency-not-found');
      assert.ok(issue, `应包含依赖不存在的问题：${failed.stdout}`);
      assert.equal(issue.changeId, 'add-login');
      assert.equal(issue.file, 'acu/changes/add-login/tasks.md');
      assert.equal(typeof issue.line, 'number');
      assert.match(issue.message, /T1/);
      assert.match(issue.message, /T99/);

      const legal = createTaskProject({ tasks: taskText({ status: 'x' }) });
      try {
        const verified = legal.run([
          'verify',
          '--change',
          'add-login',
          '--item',
          'V1',
          '--json',
        ]);
        assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
        const passed = legal.run(['validate', '--json']);
        assert.equal(passed.status, 0, passed.stderr);
        assert.equal(passed.stderr, '');
        assert.deepEqual(JSON.parse(passed.stdout), { version: 1, ok: true, issues: [] });
      } finally {
        legal.cleanup();
      }
    } finally {
      project.cleanup();
    }
  });

  it('--change 只校验选中的变更：合法变更不被另一个变更的坏任务清单连累', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', VALID_CONFIG);
      project.write('acu/changes/add-login/proposal.md', proposalFor('add-login'));
      project.write(
        'acu/changes/add-login/specs/auth/spec.md',
        deltaText([['新增需求', [requirementBlock({ id: 'REQ-AUTH-001' })]]]),
      );
      project.write(
        'acu/changes/add-login/tasks.md',
        [
          taskText({ requirements: 'REQ-AUTH-001' }),
          '## 验证项',
          '',
          '### V1 验证通过',
          '',
          '- 证据方式：工具执行',
          '- 命令：node -e "process.exit(0)"',
          '- 通过标准：命令退出码为 0。',
          '- 关联任务：T1',
          '- 对应需求：REQ-AUTH-001',
          '',
        ].join('\n'),
      );
      project.write('acu/changes/bad-change/proposal.md', proposalFor('bad-change'));
      project.write(
        'acu/changes/bad-change/specs/auth/spec.md',
        deltaText([['新增需求', [requirementBlock({ id: 'REQ-AUTH-002' })]]]),
      );
      project.write(
        'acu/changes/bad-change/tasks.md',
        taskText({ requirements: 'REQ-AUTH-002', fields: ['对应需求', '依赖'] }),
      );

      const selectedGood = project.run(['validate', '--change', 'add-login']);
      assert.equal(selectedGood.status, 0, `stderr：${selectedGood.stderr}`);
      assert.equal(selectedGood.stderr, '');
      assert.match(selectedGood.stdout, /1 个活跃变更/);
      assert.equal(selectedGood.stderr.includes('bad-change'), false);

      const selectedGoodJson = project.run([
        'validate',
        '--change',
        'add-login',
        '--json',
      ]);
      assert.equal(selectedGoodJson.status, 0, selectedGoodJson.stderr);
      assert.deepEqual(JSON.parse(selectedGoodJson.stdout), { version: 1, ok: true, issues: [] });

      const selectedBad = project.run(['validate', '--change', 'bad-change']);
      assert.equal(selectedBad.status, 1);
      assert.equal(selectedBad.stdout, '');
      assert.ok(selectedBad.stderr.includes('[task.missing-field]'), selectedBad.stderr);
      assert.match(selectedBad.stderr, /bad-change/);
      assert.match(selectedBad.stderr, /验证/);
      assert.equal(selectedBad.stderr.includes('add-login'), false);
    } finally {
      project.cleanup();
    }
  });
});

describe('任务清单核心解析：供后续状态统计与实现复用', () => {
  it('解析未完成与已完成状态、稳定编号、对应需求、依赖和验证标准', async () => {
    const { parseTasks, findUncoveredRequirements } = await importCoreModule('src/core/tasks.ts');
    const tasks = [
      '- [ ] **T1** 建立登录表单的校验规则',
      '  - 对应需求：REQ-AUTH-001、REQ-AUTH-002',
      '  - 依赖：无',
      '  - 验证：运行 npm test，并人工核对缺失字段时的提示。',
      '',
      '- [x] **T2** 显示登录失败提示',
      '  - 对应需求：REQ-AUTH-002',
      '  - 依赖：T1',
      '  - 验证：人工核对错误密码后的提示。',
      '',
    ].join('\n');
    const parsed = parseTasks(tasks);
    assert.equal(parsed.length, 2);

    const first = parsed[0];
    assert.equal(first.id, 'T1');
    assert.equal(first.number, 1);
    assert.equal(first.description, '建立登录表单的校验规则');
    assert.equal(first.done, false);
    assert.deepEqual(first.requirements, ['REQ-AUTH-001', 'REQ-AUTH-002']);
    assert.deepEqual(first.dependencies, []);
    assert.equal(first.verification, '运行 npm test，并人工核对缺失字段时的提示。');
    assert.equal(first.line, 1);

    const second = parsed[1];
    assert.equal(second.id, 'T2');
    assert.equal(second.number, 2);
    assert.equal(second.description, '显示登录失败提示');
    assert.equal(second.done, true);
    assert.deepEqual(second.requirements, ['REQ-AUTH-002']);
    assert.deepEqual(second.dependencies, ['T1']);
    assert.equal(second.verification, '人工核对错误密码后的提示。');
    assert.equal(second.line, 6);

    assert.deepEqual(
      findUncoveredRequirements(parsed, ['REQ-AUTH-001', 'REQ-AUTH-002', 'REQ-AUTH-003']),
      ['REQ-AUTH-003'],
    );
  });
});
