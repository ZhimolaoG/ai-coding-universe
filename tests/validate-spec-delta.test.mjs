import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const VALID_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证规范增量校验的示例项目。',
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

/** 生成一段需求块；默认满足全部格式规则。 */
function requirementBlock(patch = {}) {
  const {
    id = 'REQ-AUTH-001',
    title = '登录入口',
    prose = '登录页必须接受邮箱与密码。',
    scenarios = ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
  } = patch;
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

/** 生成一份主规格。 */
function mainSpec(blocks, heading = '# 登录') {
  return [heading, '', ...blocks.flatMap((block) => [block, ''])].join('\n');
}

/**
 * 写配置、提案、可选增量与可选主规格，返回临时项目。
 * main 为 { capability: 主规格全文 }；delta 写到 capability 指定的能力目录。
 */
function createSpecProject({ changeId = 'add-login', capability = 'auth', delta, main = {} } = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', VALID_CONFIG);
  project.write(`acu/changes/${changeId}/proposal.md`, proposalFor(changeId));
  if (delta !== undefined) {
    project.write(`acu/changes/${changeId}/specs/${capability}/spec.md`, delta);
  }
  for (const [name, text] of Object.entries(main)) {
    project.write(`acu/specs/${name}/spec.md`, text);
  }
  return project;
}

/** 断言一次 validate 失败：退出 1、stdout 为空、stderr 为中文且包含期望内容。 */
function expectFailure(project, { code, patterns = [], args = ['validate'] } = {}) {
  const result = project.run(args);
  assert.equal(result.status, 1, `应校验失败；stderr：${result.stderr}`);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /[\u4e00-\u9fff]/u);
  if (code !== undefined) {
    assert.ok(result.stderr.includes(`[${code}]`), `错误码应包含 [${code}]：${result.stderr}`);
  }
  for (const pattern of patterns) {
    assert.match(result.stderr, pattern);
  }
  return result;
}

/** 只写配置与若干主规格，没有活跃变更。 */
function createMainProject(main = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', VALID_CONFIG);
  for (const [name, text] of Object.entries(main)) {
    project.write(`acu/specs/${name}/spec.md`, text);
  }
  return project;
}

describe('acu validate：规范增量与需求块', () => {
  it('新增、全文修改与只给编号的删除都合法；接受两种验收场景写法，不要求设计、任务或审核存在', () => {
    const main = mainSpec([
      requirementBlock({
        id: 'REQ-AUTH-001',
        prose: '登录页必须接受邮箱与密码，并应该提示输入错误。',
      }),
      requirementBlock({
        id: 'REQ-AUTH-003',
        title: '退出登录',
        prose: '用户退出后会话可以被清除。',
        scenarios: ['假如用户点击退出，那么回到登录页。'],
      }),
    ]);
    const added = requirementBlock({
      id: 'REQ-AUTH-002',
      title: '登录失败提示',
      prose: '登录失败时系统必须显示明确的错误提示，并应该保留已输入的邮箱。',
      scenarios: [
        '假如用户输入错误的密码，当点击登录时，那么显示“邮箱或密码不正确”。',
        '假如用户输入正确的邮箱与密码，那么进入工作台。',
      ],
    });
    const modified = requirementBlock({
      id: 'REQ-AUTH-001',
      title: '登录入口',
      prose: '登录页必须接受邮箱与密码，并应该在输入为空时提示必填。',
      scenarios: [
        '假如邮箱或密码为空，当点击登录时，那么显示必填提示且不发送请求。',
        '假如用户输入正确的邮箱与密码，那么进入工作台。',
      ],
    });
    const delta = deltaText([
      ['新增需求', [added]],
      ['修改需求', [modified]],
      // 删除只需给出编号；这里即使附带正文也按规则被忽略，不要求规范用语或验收场景。
      ['删除需求', ['### REQ-AUTH-003\n\n删除正文可以写说明，但校验会忽略它。']],
    ]);
    const project = createSpecProject({ delta, main: { auth: main } });
    try {
      const before = project.snapshot();
      const result = project.run(['validate']);
      assert.equal(result.status, 0, `stderr：${result.stderr}`);
      assert.equal(result.stderr, '');
      assert.match(result.stdout, /校验通过/);
      assert.match(result.stdout, /1 个活跃变更/);
      assert.deepEqual(project.snapshot(), before, 'validate 不应修改任何文件');

      const jsonResult = project.run(['validate', '--json']);
      assert.equal(jsonResult.status, 0, `stderr：${jsonResult.stderr}`);
      assert.equal(jsonResult.stderr, '');
      assert.deepEqual(JSON.parse(jsonResult.stdout), { version: 1, ok: true, issues: [] });
    } finally {
      project.cleanup();
    }
  });

  it('缺少验收场景或场景不合格：给出带需求编号、文件与行号的中文错误并退出 1', () => {
    const cases = [
      { name: '完全没有验收场景小节', block: requirementBlock({ scenarios: null }) },
      {
        name: '场景只有假如没有那么',
        block: requirementBlock({ scenarios: ['假如用户输入正确的邮箱与密码。'] }),
      },
      {
        name: '场景只有那么没有假如',
        block: requirementBlock({ scenarios: ['那么进入工作台。'] }),
      },
    ];
    for (const testCase of cases) {
      const project = createSpecProject({
        delta: deltaText([['新增需求', [testCase.block]]]),
      });
      try {
        const result = expectFailure(project, {
          code: 'spec.missing-acceptance-scenario',
          patterns: [
            /REQ-AUTH-001/,
            /验收场景/,
            /假如/,
            /那么/,
            /acu\/changes\/add-login\/specs\/auth\/spec\.md:\d+/,
          ],
        });
        assert.match(result.stderr, /[\u4e00-\u9fff]/u, testCase.name);
      } finally {
        project.cleanup();
      }
    }

    // 两条列表项各自只含一半，也不算“同时包含假如与那么”。
    const splitProject = createSpecProject({
      delta: deltaText([
        [
          '新增需求',
          [requirementBlock({ scenarios: ['假如用户已注册。', '那么可以登录。'] })],
        ],
      ]),
    });
    try {
      expectFailure(splitProject, { code: 'spec.missing-acceptance-scenario' });
    } finally {
      splitProject.cleanup();
    }
  });

  it('缺少规范用语被拒；只写“必须”“应该”或“可以”之一即可通过', () => {
    const withoutNormativeWord = requirementBlock({
      prose: '登录页接受邮箱与密码。',
      scenarios: ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
    });
    const project = createSpecProject({
      delta: deltaText([['新增需求', [withoutNormativeWord]]]),
    });
    try {
      expectFailure(project, {
        code: 'spec.missing-normative-word',
        patterns: [
          /REQ-AUTH-001/,
          /必须/,
          /应该/,
          /可以/,
          /acu\/changes\/add-login\/specs\/auth\/spec\.md:\d+/,
        ],
      });
    } finally {
      project.cleanup();
    }

    for (const word of ['必须', '应该', '可以']) {
      const valid = requirementBlock({
        prose: `登录页${word}提供邮箱与密码输入。`,
        scenarios: ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
      });
      const okProject = createSpecProject({
        delta: deltaText([['新增需求', [valid]]]),
      });
      try {
        const result = okProject.run(['validate']);
        assert.equal(result.status, 0, `规范用语「${word}」应被接受：${result.stderr}`);
      } finally {
        okProject.cleanup();
      }
    }
  });

  it('规范用语只看验收场景之前的陈述正文：场景里的“可以”不能替正文补上规范用语', () => {
    const scenarioOnly = requirementBlock({
      prose: '登录页接受邮箱与密码。',
      scenarios: ['假如用户输入正确的邮箱与密码，那么用户可以进入工作台。'],
    });
    const project = createSpecProject({
      delta: deltaText([['新增需求', [scenarioOnly]]]),
    });
    try {
      expectFailure(project, {
        code: 'spec.missing-normative-word',
        patterns: [/REQ-AUTH-001/, /必须/, /应该/, /可以/],
      });
    } finally {
      project.cleanup();
    }

    const wordAfterScenario = `${requirementBlock({
      prose: '登录页接受邮箱与密码。',
    })}\n补充说明：这里必须被拒绝，因为它写在验收场景之后。\n`;
    const after = createSpecProject({
      delta: deltaText([['新增需求', [wordAfterScenario]]]),
    });
    try {
      expectFailure(after, { code: 'spec.missing-normative-word', patterns: [/REQ-AUTH-001/] });
    } finally {
      after.cleanup();
    }

    const proseWithWord = createSpecProject({
      delta: deltaText([
        [
          '新增需求',
          [
            requirementBlock({
              prose: '登录页应该接受邮箱与密码。',
              scenarios: ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
            }),
          ],
        ],
      ]),
    });
    try {
      const result = proseWithWord.run(['validate']);
      assert.equal(result.status, 0, `验收场景之前的规范用语应被接受：${result.stderr}`);
    } finally {
      proseWithWord.cleanup();
    }
  });

  it('修改需求必须给出完整替换全文：只写标题会被判为缺少规范用语与验收场景', () => {
    const main = mainSpec([
      requirementBlock({
        id: 'REQ-AUTH-001',
        title: '登录入口',
        prose: '登录页必须接受邮箱与密码。',
      }),
    ]);
    const project = createSpecProject({
      main: { auth: main },
      delta: deltaText([['修改需求', ['### REQ-AUTH-001 登录入口']]]),
    });
    try {
      const result = expectFailure(project, {
        code: 'spec.missing-normative-word',
        patterns: [
          /REQ-AUTH-001/,
          /必须/,
          /应该/,
          /可以/,
          /acu\/changes\/add-login\/specs\/auth\/spec\.md:\d+/,
        ],
      });
      assert.match(result.stderr, /\[spec\.missing-acceptance-scenario\]/);
      assert.match(result.stderr, /REQ-AUTH-001/);
    } finally {
      project.cleanup();
    }
  });

  it('非法需求编号与缺少标题：中文报错并带文件与行号', () => {
    const invalidIds = [
      'REQ-auth-001',
      'REQ-AUTH-01',
      'REQ-AUTH-0001',
      'REQ-001',
      'REQ-AUTH-1',
      'REQAUTH-001',
      'REQ-AUTH-001标题',
      'REQ-AUTH_001',
      'REQ-1AUTH-001',
    ];
    for (const id of invalidIds) {
      const project = createSpecProject({
        delta: deltaText([['新增需求', [requirementBlock({ id })]]]),
      });
      try {
        expectFailure(project, {
          code: 'spec.invalid-requirement-id',
          patterns: [/编号/, /REQ-<AREA>-<NNN>/, /acu\/changes\/add-login\/specs\/auth\/spec\.md:\d+/],
        });
      } finally {
        project.cleanup();
      }
    }

    const missingTitle = createSpecProject({
      delta: deltaText([['新增需求', [requirementBlock({ title: '' })]]]),
    });
    try {
      expectFailure(missingTitle, {
        code: 'spec.missing-requirement-title',
        patterns: [/REQ-AUTH-001/, /标题/, /spec\.md:\d+/],
      });
    } finally {
      missingTitle.cleanup();
    }
  });

  it('同一增量文件中编号重复（同节或跨节）被拒，并指出两个位置', () => {
    const duplicateInSameSection = createSpecProject({
      delta: deltaText([
        [
          '新增需求',
          [
            requirementBlock({ id: 'REQ-AUTH-010', title: '登录入口' }),
            requirementBlock({ id: 'REQ-AUTH-010', title: '另一个登录入口' }),
          ],
        ],
      ]),
    });
    try {
      expectFailure(duplicateInSameSection, {
        code: 'spec.duplicate-requirement-id',
        patterns: [/REQ-AUTH-010/, /重复/, /跨节/, /spec\.md:\d+/],
      });
    } finally {
      duplicateInSameSection.cleanup();
    }

    const main = mainSpec([
      requirementBlock({ id: 'REQ-AUTH-001', prose: '登录页必须接受邮箱与密码。' }),
    ]);
    const duplicateAcrossSections = createSpecProject({
      main: { auth: main },
      delta: deltaText([
        [
          '修改需求',
          [requirementBlock({ id: 'REQ-AUTH-001', prose: '登录页必须接受邮箱与密码，并应该提示错误。' })],
        ],
        ['删除需求', ['### REQ-AUTH-001 登录入口']],
      ]),
    });
    try {
      expectFailure(duplicateAcrossSections, {
        code: 'spec.duplicate-requirement-id',
        patterns: [/REQ-AUTH-001/, /重复/, /跨节/, /只出现一次|只能出现一次/],
      });
    } finally {
      duplicateAcrossSections.cleanup();
    }

    const duplicateAcrossAddAndModify = createSpecProject({
      delta: deltaText([
        ['新增需求', [requirementBlock({ id: 'REQ-AUTH-020', title: '新需求' })]],
        ['修改需求', [requirementBlock({ id: 'REQ-AUTH-020', title: '改需求' })]],
      ]),
    });
    try {
      expectFailure(duplicateAcrossAddAndModify, {
        code: 'spec.duplicate-requirement-id',
        patterns: [/REQ-AUTH-020/, /重复/],
      });
    } finally {
      duplicateAcrossAddAndModify.cleanup();
    }
  });

  it('只允许三个操作小节；非法小节、重复小节、小节外内容、坏标题都给出中文格式错误', () => {
    const validBlock = requirementBlock({ id: 'REQ-AUTH-001' });

    const invalidSection = createSpecProject({
      delta: `# 登录 规范增量\n\n## 移除需求\n\n${validBlock}\n`,
    });
    try {
      expectFailure(invalidSection, {
        code: 'spec.invalid-section',
        patterns: [/新增需求/, /修改需求/, /删除需求/, /移除需求/, /spec\.md:\d+/],
      });
    } finally {
      invalidSection.cleanup();
    }

    const duplicateSection = createSpecProject({
      delta: `# 登录 规范增量\n\n## 新增需求\n\n${validBlock}\n\n## 新增需求\n\n${requirementBlock({
        id: 'REQ-AUTH-002',
      })}\n`,
    });
    try {
      expectFailure(duplicateSection, {
        code: 'spec.duplicate-section',
        patterns: [/新增需求/, /重复/],
      });
    } finally {
      duplicateSection.cleanup();
    }

    const outsideSection = createSpecProject({
      delta: `# 登录 规范增量\n\n${validBlock}\n`,
    });
    try {
      expectFailure(outsideSection, {
        code: 'spec.requirement-outside-section',
        patterns: [/REQ-AUTH-001/, /新增需求/, /修改需求/, /删除需求/],
      });
    } finally {
      outsideSection.cleanup();
    }

    const strayContent = createSpecProject({
      delta: `# 登录 规范增量\n\n这里不该有说明文字。\n\n## 新增需求\n\n${validBlock}\n`,
    });
    try {
      expectFailure(strayContent, {
        code: 'spec.content-outside-section',
        patterns: [/空行|一级标题/, /新增需求/],
      });
    } finally {
      strayContent.cleanup();
    }

    const missingHeading = createSpecProject({
      delta: `## 新增需求\n\n${validBlock}\n`,
    });
    try {
      expectFailure(missingHeading, {
        code: 'spec.missing-heading',
        patterns: [/一级标题/, /规范增量/],
      });
    } finally {
      missingHeading.cleanup();
    }

    const wrongHeading = createSpecProject({
      delta: `# 登录\n\n## 新增需求\n\n${validBlock}\n`,
    });
    try {
      expectFailure(wrongHeading, {
        code: 'spec.invalid-heading',
        patterns: [/规范增量/, /# <能力中文名> 规范增量/],
      });
    } finally {
      wrongHeading.cleanup();
    }
  });

  it('格式错误的中文信息与 --json 兼容：stdout 只有一个合法 JSON，问题带稳定字段', () => {
    const badBlock = requirementBlock({
      id: 'REQ-auth-001',
      prose: '登录页接受邮箱与密码。',
      scenarios: ['假如用户输入正确的邮箱与密码，那么进入工作台。'],
    });
    const project = createSpecProject({ delta: deltaText([['新增需求', [badBlock]]]) });
    try {
      const result = project.run(['validate', '--json']);
      assert.equal(result.status, 1);
      assert.equal(result.stderr, '', '--json 时不应向 stderr 写日志');
      const parsed = JSON.parse(result.stdout);
      assert.equal(parsed.version, 1);
      assert.equal(parsed.ok, false);
      assert.ok(Array.isArray(parsed.issues));
      const codes = parsed.issues.map((issue) => issue.code);
      assert.ok(codes.includes('spec.invalid-requirement-id'));
      for (const issue of parsed.issues) {
        assert.equal(issue.changeId, 'add-login');
        assert.equal(issue.file, 'acu/changes/add-login/specs/auth/spec.md');
        assert.equal(typeof issue.line, 'number');
        assert.equal(typeof issue.code, 'string');
        assert.match(issue.message, /[\u4e00-\u9fff]/u);
      }
    } finally {
      project.cleanup();
    }
  });

  it('修改与删除必须指向对应主规格中已存在的编号；新增不得与任何主规格的编号冲突', () => {
    const authMain = mainSpec([
      requirementBlock({
        id: 'REQ-AUTH-001',
        title: '登录入口',
        prose: '登录页必须接受邮箱与密码。',
      }),
    ]);
    const billingMain = mainSpec(
      [
        requirementBlock({
          id: 'REQ-AUTH-100',
          title: '账单列表',
          prose: '账单页必须列出当前账号的账单。',
          scenarios: ['假如用户打开账单页，那么看到自己的账单列表。'],
        }),
      ],
      '# 账单',
    );

    const missingModifyTarget = createSpecProject({
      main: { auth: authMain },
      delta: deltaText([['修改需求', [requirementBlock({ id: 'REQ-AUTH-404' })]]]),
    });
    try {
      expectFailure(missingModifyTarget, {
        code: 'spec.modified-target-missing',
        patterns: [
          /REQ-AUTH-404/,
          /修改/,
          /不存在/,
          /acu\/specs\/auth\/spec\.md/,
          /acu\/changes\/add-login\/specs\/auth\/spec\.md:\d+/,
        ],
      });
    } finally {
      missingModifyTarget.cleanup();
    }

    const missingRemoveTarget = createSpecProject({
      main: { auth: authMain },
      delta: deltaText([['删除需求', ['### REQ-AUTH-404']]]),
    });
    try {
      expectFailure(missingRemoveTarget, {
        code: 'spec.removed-target-missing',
        patterns: [/REQ-AUTH-404/, /删除/, /不存在/, /acu\/specs\/auth\/spec\.md/],
      });
    } finally {
      missingRemoveTarget.cleanup();
    }

    for (const [section, code] of [
      ['修改需求', 'spec.modified-target-missing'],
      ['删除需求', 'spec.removed-target-missing'],
    ]) {
      const block =
        section === '删除需求'
          ? '### REQ-AUTH-001 登录入口'
          : requirementBlock({ id: 'REQ-AUTH-001' });
      const noMain = createSpecProject({
        delta: deltaText([[section, [block]]]),
      });
      try {
        expectFailure(noMain, {
          code,
          patterns: [/REQ-AUTH-001/, /acu\/specs\/auth\/spec\.md/, /主规格/],
        });
      } finally {
        noMain.cleanup();
      }
    }

    const addedExistingSameCapability = createSpecProject({
      main: { auth: authMain },
      delta: deltaText([['新增需求', [requirementBlock({ id: 'REQ-AUTH-001' })]]]),
    });
    try {
      expectFailure(addedExistingSameCapability, {
        code: 'spec.added-already-exists',
        patterns: [/REQ-AUTH-001/, /已存在/, /acu\/specs\/auth\/spec\.md/, /修改需求/],
      });
    } finally {
      addedExistingSameCapability.cleanup();
    }

    const addedExistingOtherCapability = createSpecProject({
      main: { billing: billingMain },
      delta: deltaText([['新增需求', [requirementBlock({ id: 'REQ-AUTH-100' })]]]),
    });
    try {
      expectFailure(addedExistingOtherCapability, {
        code: 'spec.added-already-exists',
        patterns: [/REQ-AUTH-100/, /acu\/specs\/billing\/spec\.md/, /全仓库|唯一/],
      });
    } finally {
      addedExistingOtherCapability.cleanup();
    }

    const modifyOtherCapabilityId = createSpecProject({
      main: { auth: authMain, billing: billingMain },
      delta: deltaText([['修改需求', [requirementBlock({ id: 'REQ-AUTH-100' })]]]),
    });
    try {
      expectFailure(modifyOtherCapabilityId, {
        code: 'spec.modified-target-missing',
        patterns: [/REQ-AUTH-100/, /对应主规格/, /acu\/specs\/auth\/spec\.md/],
      });
    } finally {
      modifyOtherCapabilityId.cleanup();
    }
  });

  it('非法能力目录、错误文件名、缺少 spec.md、非法 change-id 目录都给出中文错误', () => {
    const validBlock = requirementBlock({ id: 'REQ-AUTH-001' });
    for (const capability of ['Auth', 'add_auth', 'add auth', '-auth', 'a'.repeat(65)]) {
      const project = createSpecProject({
        capability,
        delta: deltaText([['新增需求', [validBlock]]]),
      });
      try {
        expectFailure(project, {
          code: 'spec.invalid-capability',
          patterns: [/能力/, /kebab-case/, /64/],
        });
      } finally {
        project.cleanup();
      }
    }

    const wrongFilename = createTempProject();
    try {
      wrongFilename.write('acu/config.yaml', VALID_CONFIG);
      wrongFilename.write('acu/changes/add-login/proposal.md', proposalFor('add-login'));
      wrongFilename.write(
        'acu/changes/add-login/specs/auth/auth.md',
        deltaText([['新增需求', [validBlock]]]),
      );
      expectFailure(wrongFilename, {
        code: 'spec.invalid-delta-path',
        patterns: [/acu\/changes\/add-login\/specs\/auth\/auth\.md/, /spec\.md/],
      });
      assert.match(wrongFilename.run(['validate']).stderr, /\[spec\.missing-delta-file\]/);
    } finally {
      wrongFilename.cleanup();
    }

    const extraFile = createSpecProject({
      delta: deltaText([['新增需求', [validBlock]]]),
    });
    try {
      extraFile.write('acu/changes/add-login/specs/auth/notes.md', '额外说明\n');
      expectFailure(extraFile, {
        code: 'spec.invalid-delta-path',
        patterns: [/acu\/changes\/add-login\/specs\/auth\/notes\.md/, /spec\.md/],
      });
    } finally {
      extraFile.cleanup();
    }

    const missingSpecFile = createTempProject();
    try {
      missingSpecFile.write('acu/config.yaml', VALID_CONFIG);
      missingSpecFile.write('acu/changes/add-login/proposal.md', proposalFor('add-login'));
      missingSpecFile.write('acu/changes/add-login/specs/auth/.gitkeep', '');
      expectFailure(missingSpecFile, {
        code: 'spec.missing-delta-file',
        patterns: [/acu\/changes\/add-login\/specs\/auth\/spec\.md/, /缺少 spec\.md/],
      });
    } finally {
      missingSpecFile.cleanup();
    }

    const fileUnderSpecs = createTempProject();
    try {
      fileUnderSpecs.write('acu/config.yaml', VALID_CONFIG);
      fileUnderSpecs.write('acu/changes/add-login/proposal.md', proposalFor('add-login'));
      fileUnderSpecs.write('acu/changes/add-login/specs/auth.md', '# 登录 规范增量\n');
      expectFailure(fileUnderSpecs, {
        code: 'spec.invalid-delta-path',
        patterns: [/acu\/changes\/add-login\/specs\/auth\.md/],
      });
    } finally {
      fileUnderSpecs.cleanup();
    }

    const invalidChangeId = createTempProject();
    try {
      invalidChangeId.write('acu/config.yaml', VALID_CONFIG);
      invalidChangeId.write(
        'acu/changes/Bad_ID/proposal.md',
        proposalFor('Bad_ID'),
      );
      invalidChangeId.write(
        'acu/changes/Bad_ID/specs/auth/spec.md',
        deltaText([['新增需求', [validBlock]]]),
      );
      expectFailure(invalidChangeId, {
        code: 'spec.invalid-change-id',
        patterns: [/Bad_ID/, /kebab-case/],
      });
    } finally {
      invalidChangeId.cleanup();
    }
  });

  it('主规格存在时会校验基本语法：缺一级标题、坏需求块、重复编号、二级小节都被拒；合法主规格通过', () => {
    const validMain = createMainProject({
      auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]),
    });
    try {
      const result = validMain.run(['validate']);
      assert.equal(result.status, 0, `合法主规格应通过：${result.stderr}`);
      assert.equal(result.stderr, '');
      const jsonResult = validMain.run(['validate', '--json']);
      assert.deepEqual(JSON.parse(jsonResult.stdout), { version: 1, ok: true, issues: [] });
    } finally {
      validMain.cleanup();
    }

    const missingHeading = createMainProject({
      auth: `\n${requirementBlock({ id: 'REQ-AUTH-001' })}\n`,
    });
    try {
      expectFailure(missingHeading, {
        code: 'spec.missing-main-heading',
        patterns: [/一级标题/, /acu\/specs\/auth\/spec\.md/],
      });
    } finally {
      missingHeading.cleanup();
    }

    const badRequirement = createMainProject({
      auth: mainSpec([
        requirementBlock({ id: 'REQ-auth-001', prose: '登录页接受邮箱。' }),
      ]),
    });
    try {
      expectFailure(badRequirement, {
        code: 'spec.invalid-requirement-id',
        patterns: [/REQ-auth-001|REQ-<AREA>-<NNN>/, /acu\/specs\/auth\/spec\.md:\d+/],
      });
    } finally {
      badRequirement.cleanup();
    }

    const missingWordsAndScenarios = createMainProject({
      auth: mainSpec([
        requirementBlock({ id: 'REQ-AUTH-002', prose: '登录页接受邮箱。', scenarios: null }),
      ]),
    });
    try {
      const result = expectFailure(missingWordsAndScenarios, {
        code: 'spec.missing-normative-word',
        patterns: [/REQ-AUTH-002/, /必须/, /应该/, /可以/, /acu\/specs\/auth\/spec\.md:\d+/],
      });
      assert.match(result.stderr, /\[spec\.missing-acceptance-scenario\]/);
    } finally {
      missingWordsAndScenarios.cleanup();
    }

    const duplicateInMain = createMainProject({
      auth: mainSpec([
        requirementBlock({ id: 'REQ-AUTH-001' }),
        requirementBlock({ id: 'REQ-AUTH-001', title: '第二个登录入口' }),
      ]),
    });
    try {
      expectFailure(duplicateInMain, {
        code: 'spec.duplicate-requirement-id',
        patterns: [/REQ-AUTH-001/, /主规格中重复/, /acu\/specs\/auth\/spec\.md:\d+/],
      });
    } finally {
      duplicateInMain.cleanup();
    }

    const duplicateAcrossMain = createMainProject({
      auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]),
      billing: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })], '# 账单'),
    });
    try {
      expectFailure(duplicateAcrossMain, {
        code: 'spec.duplicate-requirement-id',
        patterns: [/REQ-AUTH-001/, /多个主规格/, /acu\/specs\/auth\/spec\.md/, /acu\/specs\/billing\/spec\.md/],
      });
    } finally {
      duplicateAcrossMain.cleanup();
    }

    const mainWithSection = createMainProject({
      auth: `# 登录\n\n## 新增需求\n\n${requirementBlock({ id: 'REQ-AUTH-001' })}\n`,
    });
    try {
      expectFailure(mainWithSection, {
        code: 'spec.invalid-main-section',
        patterns: [/新增需求/, /二级/],
      });
    } finally {
      mainWithSection.cleanup();
    }

    const invalidCapabilityMain = createMainProject({
      Auth: mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]),
    });
    try {
      expectFailure(invalidCapabilityMain, {
        code: 'spec.invalid-capability',
        patterns: [/Auth/, /kebab-case/],
      });
    } finally {
      invalidCapabilityMain.cleanup();
    }
  });

  it('主规格拒绝需求块之外的散文、标题与列表，避免校验通过后合并时静默丢弃内容', () => {
    const block = requirementBlock({ id: 'REQ-AUTH-001' });
    const cases = [
      ['一级标题与需求块之间的散文', `# 登录\n\n这里是需求块之外的说明文字。\n\n${block}\n`, '这里是需求块之外的说明文字。'],
      ['需求块之外的列表', `# 登录\n\n- 一条游离在需求块之外的说明。\n\n${block}\n`, '- 一条游离在需求块之外的说明。'],
      ['需求块之外的其它标题', `# 登录\n\n#### 杂项说明\n\n${block}\n`, '#### 杂项说明'],
      ['只有一级标题与散文', '# 登录\n\n说明文字\n', '说明文字'],
    ];
    for (const [label, text, marker] of cases) {
      const project = createMainProject({ auth: text });
      try {
        const result = expectFailure(project, {
          code: 'spec.main-content-outside-requirement',
          patterns: [/需求块之外/, /一级标题/, /acu\/specs\/auth\/spec\.md:\d+/],
        });
        const stray = text.split('\n').findIndex((line) => line.includes(marker));
        assert.ok(stray >= 0, `${label}：夹具应包含「${marker}」`);
        assert.ok(
          result.stderr.includes(`acu/specs/auth/spec.md:${stray + 1}`),
          `${label}：错误应指向第一处需求块之外的内容：${result.stderr}`,
        );
      } finally {
        project.cleanup();
      }
    }
  });

  it('跨活跃变更重复编号被拒；--change 只报告选中变更的问题，但选中变更与他人的编号冲突仍算错误', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', VALID_CONFIG);
      project.write('acu/changes/change-one/proposal.md', proposalFor('change-one'));
      project.write('acu/changes/change-two/proposal.md', proposalFor('change-two'));
      const sharedBlock = requirementBlock({ id: 'REQ-AUTH-001' });
      project.write(
        'acu/changes/change-one/specs/auth/spec.md',
        deltaText([['新增需求', [sharedBlock]]]),
      );
      project.write(
        'acu/changes/change-two/specs/auth/spec.md',
        deltaText([['新增需求', [sharedBlock]]]),
      );
      project.write(
        'acu/changes/change-two/specs/billing/spec.md',
        deltaText([['新增需求', [requirementBlock({ id: 'REQ-BILL-001', scenarios: null })]]]),
      );

      const all = expectFailure(project, {
        code: 'spec.duplicate-requirement-id',
        patterns: [/REQ-AUTH-001/, /多个活跃变更/, /change-one/, /change-two/, /重复/],
      });
      assert.match(all.stderr, /acu\/changes\/change-one\/specs\/auth\/spec\.md:\d+/);
      assert.match(all.stderr, /acu\/changes\/change-two\/specs\/auth\/spec\.md:\d+/);
      assert.match(all.stderr, /\[spec\.missing-acceptance-scenario\]/);

      const one = expectFailure(project, {
        code: 'spec.duplicate-requirement-id',
        args: ['validate', '--change', 'change-one'],
        patterns: [/REQ-AUTH-001/, /change-one/],
      });
      assert.equal(one.stderr.includes('REQ-BILL-001'), false, '未选中变更的独立问题不应出现');
      assert.match(one.stderr, /acu\/changes\/change-one\/specs\/auth\/spec\.md:\d+/);
    } finally {
      project.cleanup();
    }
  });

  it('--change 选中的合法变更不受另一个活跃变更非法增量的影响', () => {
    const project = createTempProject();
    try {
      project.write('acu/config.yaml', VALID_CONFIG);
      project.write('acu/changes/good-change/proposal.md', proposalFor('good-change'));
      project.write(
        'acu/changes/good-change/specs/auth/spec.md',
        deltaText([['新增需求', [requirementBlock({ id: 'REQ-AUTH-001' })]]]),
      );
      project.write('acu/changes/bad-change/proposal.md', proposalFor('bad-change'));
      project.write(
        'acu/changes/bad-change/specs/auth/spec.md',
        deltaText([['新增需求', [requirementBlock({ id: 'REQ-AUTH-002', scenarios: null })]]]),
      );

      const onlyGood = project.run(['validate', '--change', 'good-change']);
      assert.equal(onlyGood.status, 0, `stderr：${onlyGood.stderr}`);
      assert.equal(onlyGood.stderr, '');
      assert.match(onlyGood.stdout, /1 个活跃变更/);

      const onlyBad = project.run(['validate', '--change', 'bad-change']);
      assert.equal(onlyBad.status, 1);
      assert.match(onlyBad.stderr, /\[spec\.missing-acceptance-scenario\]/);
      assert.equal(onlyBad.stderr.includes('good-change'), false);
    } finally {
      project.cleanup();
    }
  });

  it('已归档历史中用过的需求编号不得再次新增；修改仍在主规格中的原编号不受影响', () => {
    const reused = createSpecProject({
      delta: deltaText([
        ['新增需求', [requirementBlock({ id: 'REQ-AUTH-002', title: '重新使用旧编号' })]],
      ]),
    });
    try {
      reused.write(
        'acu/archive/remove-old/specs/auth/spec.md',
        deltaText([['删除需求', ['### REQ-AUTH-002 旧需求']]]),
      );
      const result = expectFailure(reused, {
        code: 'spec.reused-requirement-id',
        patterns: [/REQ-AUTH-002/, /归档/, /复用/],
      });
      const line = deltaText([
        ['新增需求', [requirementBlock({ id: 'REQ-AUTH-002', title: '重新使用旧编号' })]],
      ])
        .split('\n')
        .indexOf('### REQ-AUTH-002 重新使用旧编号') + 1;
      assert.ok(
        result.stderr.includes(`acu/changes/add-login/specs/auth/spec.md:${line}`),
        `应指向新增需求所在行 ${line}：${result.stderr}`,
      );
    } finally {
      reused.cleanup();
    }

    const reusedAfterAdd = createSpecProject({
      delta: deltaText([['新增需求', [requirementBlock({ id: 'REQ-AUTH-003' })]]]),
    });
    try {
      reusedAfterAdd.write(
        'acu/archive/add-old/specs/auth/spec.md',
        deltaText([['新增需求', [requirementBlock({ id: 'REQ-AUTH-003' })]]]),
      );
      expectFailure(reusedAfterAdd, {
        code: 'spec.reused-requirement-id',
        patterns: [/REQ-AUTH-003/, /归档/],
      });
    } finally {
      reusedAfterAdd.cleanup();
    }

    const stillInMain = mainSpec([requirementBlock({ id: 'REQ-AUTH-001' })]);
    const modified = createSpecProject({
      main: { auth: stillInMain },
      delta: deltaText([
        [
          '修改需求',
          [
            requirementBlock({
              id: 'REQ-AUTH-001',
              prose: '登录页必须接受邮箱与密码，并应该提示输入错误。',
            }),
          ],
        ],
      ]),
    });
    try {
      modified.write(
        'acu/archive/add-old/specs/auth/spec.md',
        deltaText([['新增需求', [requirementBlock({ id: 'REQ-AUTH-001' })]]]),
      );
      const result = modified.run(['validate']);
      assert.equal(result.status, 0, `修改仍存在于主规格的编号不应被当作复用：${result.stderr}`);
      assert.equal(result.stderr, '');
    } finally {
      modified.cleanup();
    }
  });
});
