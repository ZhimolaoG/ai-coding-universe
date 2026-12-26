import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createTempProject, REPOSITORY_ROOT } from './support/temp-project.mjs';
import { runEsbuild } from './support/esbuild-cli.mjs';

const DEFAULT_CHECKS = {
  test: 'npm test',
  typecheck: 'npm run typecheck',
  lint: 'npm run lint',
  build: 'npm run build',
};

/** 生成 acu/config.yaml；checks 为要写入的检查命令（null 表示不写 checks 段）。 */
function configText(checks = DEFAULT_CHECKS) {
  const lines = [
    'version: 1',
    'language: zh-CN',
    'project:',
    '  name: demo-project',
    '  summary: 用于验证审核报告校验的示例项目。',
  ];
  if (checks !== null) {
    lines.push('checks:');
    for (const [key, command] of Object.entries(checks)) {
      lines.push(`  ${key}: ${command}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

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

function requirementBlock(id = 'REQ-AUTH-001') {
  return [
    `### ${id} 登录入口`,
    '',
    '登录页必须接受邮箱与密码。',
    '',
    '#### 验收场景',
    '',
    '- 假如用户输入正确的邮箱与密码，那么进入工作台。',
    '',
  ].join('\n');
}

function deltaText(id = 'REQ-AUTH-001') {
  return ['# 登录 规范增量', '', '## 新增需求', '', requirementBlock(id), ''].join('\n');
}

const DEFAULT_SECTIONS = {
  规范轴:
    '逐条核对 REQ-AUTH-001 与验收场景：登录页接受邮箱与密码，输入正确时进入工作台；无漏实现、无偏离、无未要求行为。',
  质量轴:
    '检查项目原则、可读性、复杂度、边界条件、错误处理、安全与测试质量，未发现阻塞项。',
  已配置检查: [
    '- `npm test`：通过（退出码 0）。',
    '- `npm run typecheck`：通过（退出码 0）。',
    '- `npm run lint`：通过（退出码 0）。',
    '- `npm run build`：通过（退出码 0）。',
  ].join('\n'),
  补充验证: '无。',
  验证证据: '- V1：当前通过；证据：E1（执行记录，退出码 0）。',
  阻塞项: '无',
  建议项: '无',
};

const DEFAULT_VERIFICATION_COMMAND = 'node -e "process.exit(0)"';

function tasksText(requirementId) {
  return [
    '# 任务清单：add-login',
    '',
    '## 任务',
    '',
    '- [x] **T1** 建立登录表单的校验规则',
    `  - 对应需求：${requirementId}`,
    '  - 依赖：无',
    '  - 验证：运行验证项 V1 的命令并核对结果。',
    '',
    '## 验证项',
    '',
    '### V1 登录表单校验通过',
    '',
    '- 证据方式：工具执行',
    `- 命令：${DEFAULT_VERIFICATION_COMMAND}`,
    '- 通过标准：运行声明命令，退出码为 0。',
    '- 关联任务：T1',
    `- 对应需求：${requirementId}`,
    '',
  ].join('\n');
}

/**
 * 生成一份审核报告。sections 中的键覆盖默认章节；值为 null 时省略该章节。
 * 章节顺序固定为：审核范围与基线 → 七个必需章节。
 */
function reviewText({
  verdict = '通过',
  title = '# 审核报告：add-login',
  sections = {},
  verdictLine,
  omitVerdict = false,
  legacy = false,
} = {}) {
  const merged = { ...DEFAULT_SECTIONS, ...sections };
  const lines = [title, ''];
  if (!omitVerdict) {
    lines.push(verdictLine ?? `- 结论：${verdict}`, '');
  }
  if (!legacy) {
    lines.push('- 轮次：1', '');
  }
  lines.push(
    '## 审核范围与基线',
    '',
    '比较基线：Git 提交 c62fe5d；只审核本次变更引入的差异，不计无关既有代码与用户未提交改动。',
    '',
  );
  const names = [
    '规范轴',
    '质量轴',
    '已配置检查',
    '补充验证',
    '验证证据',
    ...(legacy ? [] : ['旧阻塞关闭核对']),
    '阻塞项',
    '建议项',
  ];
  for (const name of names) {
    let content = name === '旧阻塞关闭核对' ? '无（首轮审核，无上一轮阻塞项）。' : merged[name];
    if (content === null) {
      continue;
    }
    if (!legacy && name === '阻塞项' && typeof content === 'string') {
      const trimmed = content.trim();
      const plain = trimmed
        .replace(/^(?:[-*+]|\d+[.)])\s+/u, '')
        .replace(/\*\*|__|`/gu, '')
        .replace(/[。.]+$/u, '')
        .trim();
      if (plain !== '无') {
        let index = 0;
        content = content
          .split('\n')
          .map((line) => {
            const match = /^\s*(?:[-*+]|\d+[.)])\s+(.+)$/u.exec(line);
            if (match === null || /^B[1-9]\d*/u.test(match[1])) {
              return line;
            }
            index += 1;
            return `- B${index}：${match[1]}`;
          })
          .join('\n');
      }
    }
    lines.push(`## ${name}`, '', content, '');
  }
  return lines.join('\n');
}

/** 写配置、提案、规范增量与可选审核报告，返回临时项目。 */
function createReviewProject({
  changeId = 'add-login',
  requirementId = 'REQ-AUTH-001',
  review,
  verify = review !== undefined,
  checks = DEFAULT_CHECKS,
} = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', configText(checks));
  project.write(`acu/changes/${changeId}/proposal.md`, proposalFor(changeId));
  project.write(`acu/changes/${changeId}/specs/auth/spec.md`, deltaText(requirementId));
  project.write(`acu/changes/${changeId}/tasks.md`, tasksText(requirementId));
  if (verify) {
    const verified = project.run([
      'verify',
      '--change',
      changeId,
      '--item',
      'V1',
      '--json',
    ]);
    assert.equal(
      verified.status,
      0,
      `夹具应能真实执行验证项 V1 并生成 E1：${verified.stdout}${verified.stderr}`,
    );
  }
  if (review !== undefined) {
    project.write(`acu/changes/${changeId}/review.md`, review);
  }
  return project;
}

/** 通过 esbuild 加载一个 TypeScript 核心模块，验证供 T09/T10 复用的解析接缝。 */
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

describe('acu validate：审核报告', () => {
  it('合法的通过报告与合法的阻塞报告都通过校验，且 validate 不改动文件', () => {
    const passed = createReviewProject({ review: reviewText() });
    try {
      const before = passed.snapshot();
      const result = passed.run(['validate']);
      assert.equal(result.status, 0, `合法通过报告应通过校验；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.match(result.stdout, /校验通过/);
      assert.match(result.stdout, /审核报告/);
      assert.deepEqual(passed.snapshot(), before, 'validate 不得改写审核报告或任何文件');
    } finally {
      passed.cleanup();
    }

    const blocked = createReviewProject({
      review: reviewText({
        verdict: '阻塞',
        sections: {
          规范轴:
            '逐条核对 REQ-AUTH-001 与验收场景：登录失败提示尚未覆盖，发现漏实现。',
          已配置检查: [
            '- `npm test`：失败（退出码 1）：存在未通过的登录用例。',
            '- `npm run typecheck`：通过（退出码 0）。',
            '- `npm run lint`：通过（退出码 0）。',
            '- `npm run build`：通过（退出码 0）。',
          ].join('\n'),
          阻塞项:
            '1. `src/login.ts:42` 未处理空邮箱：违反 REQ-AUTH-001 的验收场景，需修复后复审。\n2. `tests/login.test.mjs:10` 缺少失败路径断言：测试未覆盖错误密码的结果。',
        },
      }),
    });
    try {
      const result = blocked.run(['validate']);
      assert.equal(result.status, 0, `合法阻塞报告应通过结构校验；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.match(result.stdout, /校验通过/);
    } finally {
      blocked.cleanup();
    }
  });

  it('缺少任一必需二级章节或章节为空都报错，并指出章节名、文件与行号', () => {
    const names = ['规范轴', '质量轴', '已配置检查', '补充验证', '验证证据', '阻塞项', '建议项'];
    for (const name of names) {
      const missing = createReviewProject({ review: reviewText({ sections: { [name]: null } }) });
      try {
        const result = missing.run(['validate']);
        assert.equal(result.status, 1, `缺少「## ${name}」应校验失败`);
        assert.equal(result.stdout, '');
        assert.ok(result.stderr.includes('[review.missing-section]'), result.stderr);
        assert.ok(result.stderr.includes(`## ${name}`), result.stderr);
        assert.match(result.stderr, /add-login/);
        assert.match(result.stderr, /acu\/changes\/add-login\/review\.md:\d+/);
        for (const other of names.filter((candidate) => candidate !== name)) {
          assert.equal(
            result.stderr.includes(`缺少必需章节「## ${other}」`),
            false,
            `不应把其它章节误报为缺失：${result.stderr}`,
          );
        }
      } finally {
        missing.cleanup();
      }

      const review = reviewText({ sections: { [name]: '' } });
      const empty = createReviewProject({ review });
      try {
        const headingLine = review.split('\n').indexOf(`## ${name}`) + 1;
        const result = empty.run(['validate']);
        assert.equal(result.status, 1, `「## ${name}」为空应校验失败`);
        assert.equal(result.stdout, '');
        assert.ok(result.stderr.includes('[review.empty-section]'), result.stderr);
        assert.ok(result.stderr.includes(`「## ${name}」章节为空`), result.stderr);
        assert.match(result.stderr, /add-login/);
        assert.ok(
          result.stderr.includes(`acu/changes/add-login/review.md:${headingLine}`),
          `空节错误应指向章节标题行 ${headingLine}：${result.stderr}`,
        );
      } finally {
        empty.cleanup();
      }
    }
  });

  it('缺少结论、结论取值非法、结论不在标题后立即出现或出现多次都报错', () => {
    const cases = [
      {
        label: '缺少结论',
        review: reviewText({ omitVerdict: true }),
        code: 'review.missing-verdict',
        text: '结论',
      },
      {
        label: '结论取值非法',
        review: reviewText({ verdictLine: '- 结论：也许' }),
        code: 'review.invalid-verdict',
        text: '也许',
      },
      {
        label: '结论不在标题后立即出现',
        review: reviewText({ omitVerdict: true }).replace(
          '## 规范轴',
          '- 结论：通过\n\n## 规范轴',
        ),
        code: 'review.verdict-position',
        text: '紧跟在',
      },
      {
        label: '出现两个结论',
        review: `${reviewText()}\n- 结论：阻塞\n`,
        code: 'review.duplicate-verdict',
        text: '只能有一个结论',
      },
    ];
    for (const testCase of cases) {
      const project = createReviewProject({ review: testCase.review });
      try {
        const result = project.run(['validate']);
        assert.equal(result.status, 1, `${testCase.label}应校验失败`);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /[\u4e00-\u9fff]/u);
        assert.ok(result.stderr.includes(`[${testCase.code}]`), result.stderr);
        assert.ok(result.stderr.includes(testCase.text), result.stderr);
        assert.match(result.stderr, /add-login/);
        assert.match(result.stderr, /acu\/changes\/add-login\/review\.md:\d+/);
      } finally {
        project.cleanup();
      }
    }
  });

  it('结论“阻塞”却没有列出阻塞项时报错；只有建议项时仍可“通过”', () => {
    const declaredNone = createReviewProject({
      review: reviewText({ verdict: '阻塞', sections: { 阻塞项: '无' } }),
    });
    try {
      const result = declaredNone.run(['validate']);
      assert.equal(result.status, 1, '阻塞但没有阻塞项应校验失败');
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[review.blocked-without-blockers]'), result.stderr);
      assert.match(result.stderr, /阻塞/);
      assert.match(result.stderr, /acu\/changes\/add-login\/review\.md:\d+/);
    } finally {
      declaredNone.cleanup();
    }

    const suggestionsOnly = createReviewProject({
      review: reviewText({
        sections: { 建议项: '- 可以为登录表单补充注释，属于可选的措辞与可读性建议。' },
      }),
    });
    try {
      const result = suggestionsOnly.run(['validate']);
      assert.equal(result.status, 0, `只有建议项时应可通过；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      suggestionsOnly.cleanup();
    }
  });

  it('已配置检查必须记录已配置命令的实际结果；未配置项可以省略或注明“未配置”，但不得编造', () => {
    // (a) 只写“已检查通过”，没有记录任何命令。
    const noCommands = createReviewProject({
      review: reviewText({ sections: { 已配置检查: '已运行相关检查，全部通过。' } }),
    });
    try {
      const result = noCommands.run(['validate']);
      assert.equal(result.status, 1, '缺少已配置检查命令的记录应失败');
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[review.missing-check-evidence]'), result.stderr);
      for (const command of Object.values(DEFAULT_CHECKS)) {
        assert.ok(result.stderr.includes(command), `应指出漏记的命令 ${command}：${result.stderr}`);
      }
      assert.match(result.stderr, /checks\.test/);
      assert.match(result.stderr, /add-login/);
      assert.match(result.stderr, /acu\/changes\/add-login\/review\.md:\d+/);
    } finally {
      noCommands.cleanup();
    }

    // (b) 写了命令却没有任何结果证据（未运行、只写命令、空泛描述都不算）。
    const commandOnly = [
      '- `npm test`：未运行。',
      '- `npm run typecheck`',
      '- `npm run lint`：已完成检查。',
      '- `npm run build`',
    ].join('\n');
    const noResult = createReviewProject({ review: reviewText({ sections: { 已配置检查: commandOnly } }) });
    try {
      const result = noResult.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      const lines = result.stderr.split('\n').filter((line) => line.includes('[review.missing-check-evidence]'));
      assert.equal(lines.length, 4, `四条命令都应报告缺少结果证据：${result.stderr}`);
      for (const command of Object.values(DEFAULT_CHECKS)) {
        assert.ok(result.stderr.includes(command), `应包含命令 ${command}：${result.stderr}`);
      }
      assert.match(result.stderr, /acu\/changes\/add-login\/review\.md:\d+/);
    } finally {
      noResult.cleanup();
    }

    // (c) 配置里没有 checks：不强制列出“未配置”，如实说明没有可运行的检查即可。
    const noChecks = createReviewProject({
      review: reviewText({
        sections: { 已配置检查: 'acu/config.yaml 未配置检查命令，本轮没有可运行的已配置检查。' },
      }),
      checks: null,
    });
    try {
      const result = noChecks.run(['validate']);
      assert.equal(result.status, 0, `没有配置检查时不应强制列出未配置项：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      noChecks.cleanup();
    }

    // (d) 如实写明“未配置”可以通过。
    const declared = createReviewProject({
      review: reviewText({
        sections: {
          已配置检查:
            'acu/config.yaml 未设置 checks：test、typecheck、lint、build 均未配置，本轮没有可运行的已配置检查命令。',
        },
      }),
      checks: null,
    });
    try {
      const result = declared.run(['validate']);
      assert.equal(result.status, 0, `如实说明未配置应通过；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      declared.cleanup();
    }

    // 未配置的检查不得写成通过结果：那等于编造没有运行过的证据。
    const fabricated = createReviewProject({
      review: reviewText({
        sections: {
          已配置检查: '- `npm test`：通过（退出码 0）。\n- lint：通过（退出码 0）。',
        },
      }),
      checks: { test: 'npm test' },
    });
    try {
      const result = fabricated.run(['validate']);
      assert.equal(result.status, 1, '未配置的 lint 被写成通过应校验失败');
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[review.unconfigured-check-result]'), result.stderr);
      assert.match(result.stderr, /lint/);
      assert.match(result.stderr, /checks\.lint/);
      assert.match(result.stderr, /acu\/changes\/add-login\/review\.md:\d+/);
    } finally {
      fabricated.cleanup();
    }

    // (e) 只配置了部分检查：已配置的有结果即可，其余未配置项可以省略。
    const partial = createReviewProject({
      review: reviewText({ sections: { 已配置检查: '- `npm test`：通过（退出码 0）。' } }),
      checks: { test: 'npm test' },
    });
    try {
      const result = partial.run(['validate']);
      assert.equal(result.status, 0, `未配置的检查可以省略：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      partial.cleanup();
    }

    const partialDeclared = createReviewProject({
      review: reviewText({
        sections: {
          已配置检查: '- `npm test`：通过（退出码 0）。\n- typecheck、lint、build：未配置。',
        },
      }),
      checks: { test: 'npm test' },
    });
    try {
      const result = partialDeclared.run(['validate']);
      assert.equal(result.status, 0, `部分配置如实说明后应通过；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      partialDeclared.cleanup();
    }
  });

  it('已配置检查证据把缩进续行视为同一条证据：失败写在续行里也阻止“通过”', () => {
    const review = reviewText({
      sections: {
        已配置检查: [
          '- `npm test`',
          '  结果：失败（退出码 1）。',
          '- `npm run typecheck`：通过（退出码 0）。',
          '- `npm run lint`：通过（退出码 0）。',
          '- `npm run build`：通过（退出码 0）。',
        ].join('\n'),
      },
    });
    const project = createReviewProject({ review });
    try {
      const result = project.run(['validate']);
      assert.equal(result.status, 1, '续行中的失败结果应令通过报告校验失败');
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[review.passed-with-failed-check]'), result.stderr);
      const line = review.split('\n').indexOf('  结果：失败（退出码 1）。') + 1;
      assert.ok(
        result.stderr.includes(`review.md:${line}`),
        `错误应指向续行 ${line}：${result.stderr}`,
      );
    } finally {
      project.cleanup();
    }

    // 续行里的通过结果同样是有效证据。
    const passed = createReviewProject({
      review: reviewText({
        sections: {
          已配置检查: [
            '- `npm test`',
            '  通过（退出码 0）。',
            '- `npm run typecheck`：通过（退出码 0）。',
            '- `npm run lint`：通过（退出码 0）。',
            '- `npm run build`：通过（退出码 0）。',
          ].join('\n'),
        },
      }),
    });
    try {
      const result = passed.run(['validate']);
      assert.equal(result.status, 0, `续行证据应被接受：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      passed.cleanup();
    }

    // 列表项下再缩进一层的结果列表同样属于这一条证据。
    const nested = createReviewProject({
      review: reviewText({
        sections: {
          已配置检查: [
            '- `npm test`',
            '  - 结果：失败（退出码 1）。',
            '- `npm run typecheck`：通过（退出码 0）。',
            '- `npm run lint`：通过（退出码 0）。',
            '- `npm run build`：通过（退出码 0）。',
          ].join('\n'),
        },
      }),
    });
    try {
      const result = nested.run(['validate']);
      assert.equal(result.status, 1, '嵌套列表里的失败结果也应令通过报告校验失败');
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[review.passed-with-failed-check]'), result.stderr);
    } finally {
      nested.cleanup();
    }
  });

  it('围栏代码块中的命令与结果同样算已配置检查证据，既可证明通过也能揭示失败', () => {
    const fence = (lines) => ['```text', ...lines, '```'].join('\n');
    const passEvidence = [
      fence(['$ npm test', 'PASS']),
      fence(['$ npm run typecheck', 'PASS']),
      fence(['$ npm run lint', 'PASS']),
      fence(['$ npm run build', 'PASS']),
    ].join('\n\n');
    const passed = createReviewProject({
      review: reviewText({ sections: { 已配置检查: passEvidence } }),
    });
    try {
      const result = passed.run(['validate']);
      assert.equal(result.status, 0, `围栏中的通过证据应被接受：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      passed.cleanup();
    }

    const failing = createReviewProject({
      review: reviewText({
        sections: {
          已配置检查: [
            fence(['$ npm test', 'FAIL']),
            '- `npm run typecheck`：通过（退出码 0）。',
            '- `npm run lint`：通过（退出码 0）。',
            '- `npm run build`：通过（退出码 0）。',
          ].join('\n'),
        },
      }),
    });
    try {
      const result = failing.run(['validate']);
      assert.equal(result.status, 1, '围栏中的失败结果应令通过报告校验失败');
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[review.passed-with-failed-check]'), result.stderr);
    } finally {
      failing.cleanup();
    }
  });

  it('“## 阻塞项”写成单个列表项“- 无”时视为零阻塞项，结论“阻塞”仍须列出具体阻塞项', () => {
    for (const none of ['- 无', '* **无**。', '1. 无']) {
      const project = createReviewProject({ review: reviewText({ sections: { 阻塞项: none } }) });
      try {
        const result = project.run(['validate']);
        assert.equal(result.status, 0, `阻塞项「${none}」应被视为零阻塞：${result.stderr}`);
        assert.equal(result.stderr, '');
      } finally {
        project.cleanup();
      }
    }

    const blocked = createReviewProject({
      review: reviewText({ verdict: '阻塞', sections: { 阻塞项: '- 无' } }),
    });
    try {
      const result = blocked.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[review.blocked-without-blockers]'), result.stderr);
    } finally {
      blocked.cleanup();
    }
  });

  it('已配置检查记录了失败结果却写“通过”时校验失败', () => {
    const project = createReviewProject({
      review: reviewText({
        sections: {
          已配置检查: [
            '- `npm test`：失败（退出码 1）：存在未通过的登录用例。',
            '- `npm run typecheck`：通过（退出码 0）。',
            '- `npm run lint`：通过（退出码 0）。',
            '- `npm run build`：通过（退出码 0）。',
          ].join('\n'),
        },
      }),
    });
    try {
      const result = project.run(['validate']);
      assert.equal(result.status, 1, '已配置检查失败却写通过应失败');
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[review.passed-with-failed-check]'), result.stderr);
      assert.match(result.stderr, /acu\/changes\/add-login\/review\.md:\d+/);
      assert.match(result.stderr, /阻塞/);
    } finally {
      project.cleanup();
    }
  });

  it('“规范轴”没有写明验收依据（需求与验收场景，或小改动的预期结果）时校验失败', () => {
    const project = createReviewProject({
      review: reviewText({ sections: { 规范轴: '已阅读本次改动，整体看起来没有问题，可以通过。' } }),
    });
    try {
      const result = project.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[review.missing-acceptance-basis]'), result.stderr);
      assert.match(result.stderr, /验收依据|验收场景/);
      assert.match(result.stderr, /acu\/changes\/add-login\/review\.md:\d+/);
    } finally {
      project.cleanup();
    }
  });

  it('结论“通过”但阻塞项不是“无”时以中文错误拒绝，并带 change-id、文件与行号', () => {
    const project = createReviewProject({
      review: reviewText({
        sections: {
          阻塞项: '- `src/login.ts:42` 未处理空邮箱。',
        },
      }),
    });
    try {
      const result = project.run(['validate']);
      assert.equal(result.status, 1, `通过但仍有阻塞项必须失败；stdout：${result.stdout}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /[\u4e00-\u9fff]/u);
      assert.ok(result.stderr.includes('[review.pass-with-blockers]'), result.stderr);
      assert.match(result.stderr, /add-login/);
      assert.match(result.stderr, /acu\/changes\/add-login\/review\.md:\d+/);
      assert.match(result.stderr, /阻塞项/);
    } finally {
      project.cleanup();
    }
  });

  it('review.md 不存在时 validate 仍通过，且不会创建 review.md', () => {
    const project = createReviewProject({ verify: true });
    try {
      const result = project.run(['validate']);
      assert.equal(result.status, 0, `尚无 review.md 的早期变更应通过；stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.equal(project.exists('acu/changes/add-login/review.md'), false, 'validate 不得创建 review.md');
    } finally {
      project.cleanup();
    }
  });

  it('review.md 存在但不是普通文件时报告可定位的 review.unreadable', () => {
    const project = createReviewProject();
    try {
      project.write('acu/changes/add-login/review.md/not-a-review.txt', '占位文件\n');
      const result = project.run(['validate']);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('[review.unreadable]'), result.stderr);
      assert.match(result.stderr, /acu\/changes\/add-login\/review\.md/);
      assert.match(result.stderr, /add-login/);
      assert.match(result.stderr, /普通文件/);
    } finally {
      project.cleanup();
    }
  });

  it('--json 失败时 stdout 只有唯一合法 JSON，审核问题带变更、文件、行号与中文说明；成功时结构稳定', () => {
    const review = reviewText({ sections: { 阻塞项: '- `src/login.ts:42` 未处理空邮箱。' } });
    const project = createReviewProject({ review });
    try {
      const failed = project.run(['validate', '--json']);
      assert.equal(failed.status, 1);
      assert.equal(failed.stderr, '', '--json 时不应向 stderr 写日志');
      const parsed = JSON.parse(failed.stdout);
      assert.equal(parsed.version, 1);
      assert.equal(parsed.ok, false);
      assert.ok(Array.isArray(parsed.issues));
      const issue = parsed.issues.find((candidate) => candidate.code === 'review.pass-with-blockers');
      assert.ok(issue, `应包含通过但阻塞项非空的问题：${failed.stdout}`);
      assert.equal(issue.changeId, 'add-login');
      assert.equal(issue.file, 'acu/changes/add-login/review.md');
      assert.equal(typeof issue.line, 'number');
      assert.match(issue.message, /阻塞项/);
      for (const candidate of parsed.issues) {
        assert.match(candidate.message, /[\u4e00-\u9fff]/u, '每条问题说明都应为中文');
        assert.equal(candidate.changeId, 'add-login');
      }

      const legal = createReviewProject({ review: reviewText() });
      try {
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

  it('--change 只校验选中的变更：一份活跃变更的坏审核报告不连累另一份，两份活跃变更互不串线', () => {
    const project = createReviewProject({ review: reviewText() });
    try {
      project.write('acu/changes/add-export/proposal.md', proposalFor('add-export'));
      project.write('acu/changes/add-export/specs/export/spec.md', deltaText('REQ-EXP-001'));
      project.write('acu/changes/add-export/tasks.md', tasksText('REQ-EXP-001'));
      const addedVerification = project.run([
        'verify',
        '--change',
        'add-export',
        '--item',
        'V1',
        '--json',
      ]);
      assert.equal(addedVerification.status, 0, addedVerification.stderr);
      project.write(
        'acu/changes/add-export/review.md',
        reviewText({
          title: '# 审核报告：add-export',
          sections: {
            规范轴: '逐条核对 REQ-EXP-001 与验收场景：导出结果未覆盖，发现漏实现。',
            阻塞项: '- `src/export.ts:18` 未实现 CSV 转义：违反 REQ-EXP-001 的验收场景。',
          },
        }),
      );

      const all = project.run(['validate']);
      assert.equal(all.status, 1, '全量校验应发现 add-export 的坏审核报告');
      assert.equal(all.stdout, '');
      assert.ok(all.stderr.includes('[review.pass-with-blockers]'), all.stderr);
      assert.match(all.stderr, /add-export/);
      assert.equal(all.stderr.includes('add-login'), false, `不应把 add-login 牵连进来：${all.stderr}`);

      const selectedGood = project.run(['validate', '--change', 'add-login']);
      assert.equal(selectedGood.status, 0, `stderr：${selectedGood.stderr}`);
      assert.equal(selectedGood.stderr, '');
      assert.match(selectedGood.stdout, /1 个活跃变更/);
      assert.equal(selectedGood.stderr.includes('add-export'), false);

      const selectedGoodJson = project.run(['validate', '--change', 'add-login', '--json']);
      assert.equal(selectedGoodJson.status, 0, selectedGoodJson.stderr);
      assert.deepEqual(JSON.parse(selectedGoodJson.stdout), { version: 1, ok: true, issues: [] });

      const selectedBad = project.run(['validate', '--change', 'add-export']);
      assert.equal(selectedBad.status, 1);
      assert.equal(selectedBad.stdout, '');
      assert.ok(selectedBad.stderr.includes('[review.pass-with-blockers]'), selectedBad.stderr);
      assert.match(selectedBad.stderr, /add-export/);
      assert.equal(selectedBad.stderr.includes('add-login'), false);
    } finally {
      project.cleanup();
    }
  });
});

describe('审核报告核心解析：供后续归档与提交闸门复用', () => {
  it('解析结论、五个章节、阻塞项与建议项，并识别“无”', async () => {
    const { parseReviewText, validateReviewText } = await importCoreModule('src/core/review.ts');

    const blocked = parseReviewText(
      reviewText({
        verdict: '阻塞',
        legacy: true,
        sections: {
          阻塞项: '1. 第一个阻塞：缺少空邮箱校验。\n2. 第二个阻塞：失败路径没有测试。',
          建议项: '- 建议 A：补充注释。\n- 建议 B：拆分长函数。',
        },
      }),
    );
    assert.equal(blocked.verdict, '阻塞');
    assert.equal(blocked.title, '审核报告：add-login');
    assert.ok(blocked.verdictLine > 0);
    assert.deepEqual(blocked.blockers, ['第一个阻塞：缺少空邮箱校验。', '第二个阻塞：失败路径没有测试。']);
    assert.deepEqual(blocked.suggestions, ['建议 A：补充注释。', '建议 B：拆分长函数。']);
    assert.equal(blocked.blockersDeclaredNone, false);
    assert.equal(blocked.suggestionsDeclaredNone, false);
    assert.match(blocked.sections.规范轴, /REQ-AUTH-001/);
    assert.ok(blocked.sections.已配置检查.includes('npm test'));
    assert.equal(blocked.sections.阻塞项.startsWith('1. 第一个阻塞'), true);

    const passed = parseReviewText(reviewText());
    assert.equal(passed.verdict, '通过');
    assert.deepEqual(passed.blockers, []);
    assert.deepEqual(passed.suggestions, []);
    assert.equal(passed.blockersDeclaredNone, true);
    assert.equal(passed.suggestionsDeclaredNone, true);
    assert.equal(passed.sections.阻塞项, '无');

    const listedNone = parseReviewText(
      reviewText({ sections: { 阻塞项: '- 无', 建议项: '* **无**。' } }),
    );
    assert.deepEqual(listedNone.blockers, []);
    assert.deepEqual(listedNone.suggestions, []);
    assert.equal(listedNone.blockersDeclaredNone, true);
    assert.equal(listedNone.suggestionsDeclaredNone, true);

    const checks = Object.entries(DEFAULT_CHECKS).map(([key, command]) => ({ key, command }));
    assert.deepEqual(validateReviewText(reviewText(), { file: 'review.md', checks }), []);

    const issues = validateReviewText(
      reviewText({ legacy: true, sections: { 阻塞项: '- 缺少空邮箱校验。' } }),
      { file: 'acu/changes/add-login/review.md', changeId: 'add-login', checks },
    );
    const mismatch = issues.find((issue) => issue.code === 'review.pass-with-blockers');
    assert.ok(mismatch, '核心校验函数应报告通过但阻塞项非空');
    assert.equal(mismatch.file, 'acu/changes/add-login/review.md');
    assert.equal(mismatch.changeId, 'add-login');
    assert.equal(typeof mismatch.line, 'number');
  });
});
