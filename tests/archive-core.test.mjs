import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';
import { runEsbuild } from './support/esbuild-cli.mjs';

/** 通过 esbuild 加载 TypeScript 核心模块，验证可复用的纯函数接缝。 */
async function importCoreModule(relativePath) {
  // 输出放在仓库工作区内：受限的变异测试子进程通常不能写系统临时目录。
  const directory = mkdtempSync(join(REPOSITORY_ROOT, '.tmp-core-module-'));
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
    rmDirectory(directory);
  }
}

function rmDirectory(directory) {
  rmSync(directory, { recursive: true, force: true });
}

function requirementBlock(id, title, prose, scenarios = ['假如满足前提，那么观察到结果。']) {
  return [`### ${id} ${title}`, '', prose, '', '#### 验收场景', '', ...scenarios.map((s) => `- ${s}`), ''].join('\n');
}

function specText(blocks = [], heading = '# 登录 行为契约') {
  return [heading, '', ...blocks.flatMap((block) => [block, ''])].join('\n');
}

describe('独立行为契约核心 API（纯函数接缝）', () => {
  it('parseSpecText 读取标题与本次变更的全部需求，不依赖任何主规格或旧增量', async () => {
    const { parseSpecText, specRelativeFile, specRequirementIds } = await importCoreModule('src/core/spec.ts');
    const first = requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。');
    const second = requirementBlock(
      'REQ-AUTH-002',
      '失败提示',
      '登录失败时系统应该显示明确提示。',
      ['假如密码错误，当提交登录时，那么显示明确提示。'],
    );
    const parsed = parseSpecText(specText([first, second]));
    assert.equal(parsed.heading, '登录 行为契约');
    assert.deepEqual(parsed.requirements.map((block) => block.id), ['REQ-AUTH-001', 'REQ-AUTH-002']);
    assert.deepEqual(specRequirementIds(specText([first, second])), ['REQ-AUTH-001', 'REQ-AUTH-002']);
    assert.equal(specRelativeFile('add-login'), 'acu/changes/add-login/spec.md');
  });

  it('validateSpecText 接受只有一级标题与需求块的独立契约，不要求设计、任务或旧操作小节', async () => {
    const { validateSpecText } = await importCoreModule('src/core/spec.ts');
    const text = specText([
      requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。'),
      requirementBlock('REQ-AUTH-002', '失败提示', '登录失败时系统应该提示错误，并可以保留输入。'),
    ]);
    assert.deepEqual(validateSpecText(text, { file: 'acu/changes/add-login/spec.md', changeId: 'add-login' }), []);
  });

  it('旧的新增、修改、删除操作小节与按能力拆分的标题都明确拒绝，不会触发隐藏合并', async () => {
    const { validateSpecText } = await importCoreModule('src/core/spec.ts');
    const block = requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。');
    const legacy = [
      '# 登录 规范增量',
      '',
      '## 新增需求',
      '',
      block,
      '## 修改需求',
      '',
      requirementBlock('REQ-AUTH-002', '退出登录', '用户必须可以退出登录。'),
      '## 删除需求',
      '',
      '### REQ-AUTH-003 旧需求',
      '',
    ].join('\n');
    const issues = validateSpecText(legacy, { file: 'acu/changes/add-login/spec.md', changeId: 'add-login' });
    assert.ok(issues.some((issue) => issue.code === 'spec.invalid-heading'));
    assert.ok(issues.some((issue) => issue.code === 'spec.invalid-section' && issue.message.includes('新增需求')));
    assert.ok(issues.some((issue) => issue.code === 'spec.invalid-section' && issue.message.includes('修改需求')));
    assert.ok(issues.some((issue) => issue.code === 'spec.invalid-section' && issue.message.includes('删除需求')));
  });

  it('结构问题全部返回稳定错误码与中文说明：标题、需求块、编号重复与游离内容', async () => {
    const { validateSpecText } = await importCoreModule('src/core/spec.ts');
    const first = requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。');
    const duplicate = requirementBlock('REQ-AUTH-001', '重复需求', '系统必须重复出现同一编号。');
    const invalid = validateSpecText(
      [
        '# 登录',
        '',
        '未归入需求块的说明。',
        '',
        first,
        duplicate,
        '### 不是需求',
        '',
        '这条标题的编号格式不合法。',
        '',
        '## 行为说明',
        '',
      ].join('\n'),
      { file: 'spec.md', changeId: 'add-login' },
    );
    const codes = new Set(invalid.map((issue) => issue.code));
    assert.ok(codes.has('spec.invalid-heading'));
    assert.ok(codes.has('spec.invalid-section'));
    assert.ok(codes.has('spec.content-outside-section'));
    assert.ok(codes.has('spec.duplicate-requirement-id'));
    assert.ok(codes.has('spec.invalid-requirement-id'));

    const missing = validateSpecText('# 空契约 行为契约\n\n## 说明\n', { file: 'spec.md', changeId: 'add-login' });
    assert.ok(missing.some((issue) => issue.code === 'spec.missing-requirement'));
    assert.ok(missing.some((issue) => issue.code === 'spec.missing-heading' || issue.code === 'spec.invalid-heading') === false);

    const noHeading = validateSpecText(
      [requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。'), ''].join('\n'),
      { file: 'spec.md', changeId: 'add-login' },
    );
    assert.ok(noHeading.some((issue) => issue.code === 'spec.missing-heading'));

    const twoHeadings = validateSpecText(
      ['# 登录 行为契约', '', '# 另一个 行为契约', '', requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。')].join('\n'),
      { file: 'spec.md', changeId: 'add-login' },
    );
    assert.ok(twoHeadings.some((issue) => issue.code === 'spec.invalid-heading' && issue.message.includes('只能有一个')));
  });

  it('同一需求编号可以在不同变更的独立契约中各自重新立项，编号只在本次 Spec 内唯一', async () => {
    const { validateSpecText } = await importCoreModule('src/core/spec.ts');
    const one = specText([requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。')]);
    const two = specText([requirementBlock('REQ-AUTH-001', '记住登录', '用户应该可以记住登录状态。')]);
    assert.deepEqual(validateSpecText(one, { file: 'acu/changes/first/spec.md', changeId: 'first' }), []);
    assert.deepEqual(validateSpecText(two, { file: 'acu/changes/second/spec.md', changeId: 'second' }), []);
  });

  it('parseSpecText 只选一级标题：没有一级标题返回 null，二级标题不会冒充标题', async () => {
    const { parseSpecText } = await importCoreModule('src/core/spec.ts');
    assert.equal(parseSpecText('### REQ-AUTH-001 标题\n').heading, null);
    assert.equal(
      parseSpecText('## 说明\n\n# 真正标题 行为契约\n').heading,
      '真正标题 行为契约',
    );
  });

  it('标题必须以行为契约结尾；空白行可忽略，但游离内容与转义边界按行号报告', async () => {
    const { validateSpecText } = await importCoreModule('src/core/spec.ts');
    const block = requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。');
    const context = { file: 'spec.md', changeId: 'add-login' };

    const trailingHeading = validateSpecText(
      specText([block], '# 登录 行为契约 尾巴'),
      context,
    );
    assert.ok(trailingHeading.some((issue) => issue.code === 'spec.invalid-heading' && issue.line === 1));

    const whitespaceOnly = validateSpecText(
      ['# 登录 行为契约', '   ', block].join('\n'),
      context,
    );
    assert.deepEqual(whitespaceOnly, [], '只含空白的行不是游离内容');

    const strayFirst = validateSpecText(
      ['游离内容', '', '# 登录 行为契约', '', block].join('\n'),
      context,
    );
    assert.deepEqual(
      strayFirst.map((issue) => [issue.code, issue.line]),
      [['spec.content-outside-section', 1]],
    );
    assert.equal(
      strayFirst[0]?.message,
      '行为契约在需求块之外只能有一级标题、需求标题与空行；这行内容无法归入任何 `### REQ-...` 需求块。',
    );

    const strayAfterSection = validateSpecText(
      ['# 登录 行为契约', '', block, '## 不允许的小节', '', '小节后的游离内容。'].join('\n'),
      context,
    );
    assert.ok(
      strayAfterSection.some(
        (issue) => issue.code === 'spec.content-outside-section',
      ),
      '需求块在下个二级标题处结束后，其后的说明内容不能借旧块范围逃过检查',
    );
    assert.equal(
      strayAfterSection.filter((issue) => issue.code === 'spec.content-outside-section').length,
      1,
      '二级小节标题本身只报告非法小节，不再重复报告为游离内容',
    );
    assert.equal(
      strayAfterSection.find((issue) => issue.code === 'spec.content-outside-section')?.line,
      13,
      '游离内容必须定位到二级小节之后的正文行',
    );
  });

  it('错误信息给出可读细节，按行号排序，并在只有非法需求编号时同时报告缺少有效需求', async () => {
    const { validateSpecText } = await importCoreModule('src/core/spec.ts');
    const context = { file: 'spec.md', changeId: 'add-login' };
    const block = requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。');

    const noHeading = validateSpecText(
      ['### REQ-AUTH-001 登录入口', '', '登录页必须接受邮箱与密码。', '', '#### 验收场景', '', '- 假如输入正确，那么进入工作台。'].join('\n'),
      context,
    );
    assert.equal(noHeading[0]?.message, '行为契约缺少一级标题；应为「# <变更标题> 行为契约」。');
    assert.equal(noHeading.length, 1);

    const emptySpec = validateSpecText('# 空 行为契约\n', context);
    assert.equal(
      emptySpec.at(-1)?.message,
      '行为契约至少需要一条需求：请写成「### REQ-<AREA>-<NNN> <标题>」，并用「#### 验收场景」给出可验证结果。',
    );

    const invalidIdOnly = validateSpecText(
      ['# 登录 行为契约', '', '### 不是需求', '', '这条标题的编号格式不合法。'].join('\n'),
      context,
    );
    assert.deepEqual(
      invalidIdOnly.map((issue) => issue.code),
      ['spec.missing-requirement', 'spec.invalid-requirement-id'],
    );
    assert.match(invalidIdOnly[1].message, /需求标题的编号「不是需求」不合法/);

    const outOfOrder = validateSpecText(
      [
        '# 坏标题',
        '',
        '### REQ-AUTH-001 登录入口',
        '',
        '登录页接受邮箱与密码。',
        '',
        '#### 验收场景',
        '',
        '- 假如输入正确，那么进入工作台。',
        '',
        '# 第二个 行为契约',
      ].join('\n'),
      context,
    );
    assert.deepEqual(
      outOfOrder.map((issue) => issue.line),
      [1, 3, 11],
      '问题必须按行号排序',
    );
    assert.equal(
      outOfOrder[0]?.message,
      '行为契约的一级标题必须形如「# <变更标题> 行为契约」（当前为「# 坏标题」）。',
    );
    assert.equal(
      outOfOrder[1]?.message,
      '需求 REQ-AUTH-001 的正文缺少规范用语：必须使用「必须」「应该」或「可以」描述外部可观察行为。',
    );
    assert.equal(outOfOrder[1]?.file, 'spec.md');
    assert.equal(outOfOrder[2]?.message, '行为契约只能有一个一级标题。');

    const duplicate = validateSpecText(
      specText([block, block]),
      context,
    );
    assert.ok(
      duplicate.some(
        (issue) =>
          issue.code === 'spec.duplicate-requirement-id' &&
          issue.message ===
            '需求编号 REQ-AUTH-001 在本行为契约中重复出现（第 3 行与第 12 行）；同一需求编号在本次变更中只能出现一次。',
      ),
    );
  });
});
