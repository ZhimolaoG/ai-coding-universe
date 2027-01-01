import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILL_DIRECTORY = join(REPOSITORY_ROOT, 'skills', 'acu-review');
const SKILL_FILE = join(SKILL_DIRECTORY, 'SKILL.md');
const REFERENCES_DIRECTORY = join(SKILL_DIRECTORY, 'references');

function readSkill() {
  assert.ok(existsSync(SKILL_FILE), 'skills/acu-review/SKILL.md 应存在');
  return readFileSync(SKILL_FILE, 'utf8');
}

function readBody(source) {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
}

function readFrontmatter(source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  assert.ok(match, 'SKILL.md 必须以 --- 包围的 YAML frontmatter 开头');
  const data = parse(match[1]);
  assert.ok(
    data !== null && typeof data === 'object' && !Array.isArray(data),
    'SKILL.md 的 frontmatter 必须是 YAML 映射',
  );
  return data;
}

function expectPhrases(source, phrases, label = '正文') {
  for (const phrase of phrases) {
    assert.ok(source.includes(phrase), `${label}应明确包含“${phrase}”`);
  }
}

describe('/acu-review 两轴审核技能', () => {
  it('frontmatter 声明仅用户显式调用，中文 description 提到 /acu-review，license 为 MIT，正文简短', () => {
    const source = readSkill();
    const frontmatter = readFrontmatter(source);

    assert.equal(frontmatter.name, 'acu-review');
    assert.equal(frontmatter['disable-model-invocation'], true);
    assert.equal(frontmatter.license, 'MIT');
    assert.equal(typeof frontmatter.description, 'string');
    const description = frontmatter.description.trim();
    assert.ok(description.length > 0 && description.length <= 1024);
    assert.match(description, /[\u4e00-\u9fff]/u, 'description 必须是中文');
    assert.ok(description.includes('/acu-review'), 'description 应写明 /acu-review');

    const body = readBody(source);
    assert.ok(body.trimEnd().split(/\r?\n/).length <= 500, '正文应不超过 500 行');
  });

  it('按固定章节组织：适用条件 → 必读文件 → 步骤 → 产物模板与引用 → 阶段闸门摘要', () => {
    const source = readBody(readSkill());
    const headings = ['## 适用条件', '## 必读文件', '## 步骤', '## 产物模板与引用', '## 阶段闸门摘要'];
    const positions = headings.map((heading) => source.indexOf(heading));
    for (const [index, position] of positions.entries()) {
      assert.ok(position >= 0, `正文应有“${headings[index]}”章节`);
    }
    for (let index = 1; index < positions.length; index += 1) {
      assert.ok(positions[index - 1] < positions[index], `章节顺序应为：${headings.join(' → ')}`);
    }
  });

  it('从磁盘读取上下文：配置与原则、提案、行为契约、设计、任务、术语、ADR、既有报告与真实差异', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '/acu-review',
      '显式',
      '从磁盘读取',
      'acu/config.yaml',
      'acu/constitution.md',
      'proposal.md',
      'design.md',
      '行为契约',
      'tasks.md',
      'acu/GLOSSARY.md',
      'acu/adr/',
      'acu/specs/',
      '多个活跃变更',
      'review.md',
      'git status --porcelain',
      'git diff',
    ]);
    assert.match(source, /多个活跃变更[\s\S]{0,160}(?:选择|确认)/, '多个活跃变更时必须先让用户选择');
  });

  it('审核范围限定于本次变更差异并记录比较基线，不计无关既有代码与用户未提交改动', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '比较基线',
      '基线提交',
      '非 Git 范围',
      '本次变更',
      '差异',
      '既有代码',
      '用户未提交改动',
      '不计入',
      '阻塞项',
      '审核范围与基线',
    ]);
    assert.match(source, /只限本次变更|只聚焦本次变更|只审核本次变更/, '必须限定审核范围');
    assert.match(source, /无关[\s\S]{0,80}(?:不计入|不纳入|不算)/, '无关既有代码与未提交改动不得计入问题');
  });

  it('规范轴逐条核对本次 Spec 的需求、验收场景与任务清单，并核对覆盖率与变异测试证据', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '规范轴',
      '逐条',
      '每条',
      '需求',
      '验收场景',
      '任务清单',
      '漏实现',
      '偏离',
      '多做未要求',
      '任务',
      '覆盖率',
      '变异测试',
    ]);
    assert.match(source, /本次 `spec\.md`[\s\S]{0,120}每条[\s\S]{0,80}需求/, '审核必须以本次独立 Spec 为验收依据');
  });

  it('质量轴覆盖项目原则、可读性、复杂度、边界条件、错误处理、安全与测试质量', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '质量轴',
      '项目原则',
      'acu/constitution.md',
      '可读性',
      '复杂度',
      '边界条件',
      '错误处理',
      '安全',
      '测试质量',
      '测试先行',
    ]);
  });

  it('已配置检查实际运行并记录 acu/config.yaml 的 test/typecheck/lint/build 命令与结果；未配置如实说明、不得编造', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '已配置检查',
      'checks.test',
      'checks.typecheck',
      'checks.lint',
      'checks.build',
      '实际运行',
      '退出码',
      '未配置',
      '不得编造',
      '失败',
      '阻塞',
    ]);
    assert.match(source, /失败[\s\S]{0,120}阻塞项[\s\S]{0,80}阻塞|失败[\s\S]{0,160}结论必须是「\*\*阻塞\*\*」|失败[\s\S]{0,160}结论必须是「阻塞」/, '检查失败必须列入阻塞并置结论为阻塞');
    assert.match(source, /不得编造通过结果|不得编造通过/, '未配置的检查不得编造通过结果');
  });

  it('区分阻塞项与建议项；只有阻塞项为零才可通过；阻塞必须修复并复审更新 review.md，不得只删描述', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '阻塞项',
      '建议项',
      '通过',
      '阻塞',
      '「无」',
      '修复',
      '复审',
      '更新 `review.md`',
      '不得只删除',
    ]);
    assert.match(source, /只有阻塞项为零[\s\S]{0,80}才(?:允许|可以|可)[\s\S]{0,40}通过/, '只有阻塞项为零才允许通过');
    assert.match(source, /修复[\s\S]{0,80}复审[\s\S]{0,80}(?:更新|覆盖)[\s\S]{0,20}review\.md/, '有阻塞项必须修复、复审并更新报告');
    assert.match(source, /不得只删除或改写阻塞项|不得只删除阻塞项|不得仅删除/, '不得只删阻塞项文字来让结论变成通过');
  });

  it('未通过不得建议 /acu-commit；通过后才建议 /acu-commit；本阶段不自动提交', () => {
    const source = readBody(readSkill());
    expectPhrases(source, ['/acu-commit', '不创建 Git 提交', '不推送', '不归档']);
    assert.match(
      source,
      /(?:结论为「阻塞」时|未通过时|不通过时)[\s\S]{0,120}不得建议[\s\S]{0,30}\/acu-commit/,
      '结论阻塞时不得建议 /acu-commit',
    );
    assert.match(
      source,
      /(?:只有)?结论为「通过」[\s\S]{0,80}建议[\s\S]{0,80}\/acu-commit|通过后[\s\S]{0,80}建议[\s\S]{0,60}\/acu-commit/,
      '通过后才建议 /acu-commit',
    );
  });

  it('两视角可在同平台子代理能并行时并行，否则按顺序执行，但报告都必须包含两视角结论', () => {
    const source = readBody(readSkill());
    expectPhrases(source, ['子代理', '并行', '顺序', '规范轴', '质量轴', '两个视角', '任一', '不得只做一个轴']);
    assert.match(source, /支持子代理且能并行|能并行[\s\S]{0,30}并行/, '应说明子代理可并行时并行两视角');
    assert.match(source, /否则[\s\S]{0,80}顺序|顺序执行/, '子代理不可用时必须顺序执行两视角');
    assert.match(source, /报告都必须同时包含两个视角的结论|报告都必须包含两视角结论|报告都必须完整包含两个视角的结论/, '无论并行或顺序，报告都要包含两视角结论');
  });

  it('阶段闸门：展示完成内容、关键决定、待确认事项、下一阶段建议，等待用户确认且不自动调用提交', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '阶段闸门摘要',
      '等待用户确认',
      '不要自动调用',
      '完成了什么',
      '关键决定',
      '待确认事项',
      '下一阶段建议',
    ]);
    assert.match(source, /不要自动调用[\s\S]{0,20}\/acu-commit/, '阶段结束不得自动调用 /acu-commit');
    assert.match(source, /不要自动调用[\s\S]{0,80}不要自动修复、归档、提交或推送|不自动[^\n]*提交/, '阶段结束不得自动提交');
  });

  it('要求用 acu validate --change 校验报告，先解析本地 CLI 并提供 npx 与离线的中文回退', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      'acu validate --change <change-id>',
      'npx --yes ai-coding-universe validate --change <change-id>',
      '未运行 acu validate',
      '手工核对',
    ]);
    assert.match(source, /CLI 无法运行[\s\S]{0,120}未运行 acu validate/, 'CLI 不可用时必须诚实说明未校验');
  });

  it('调用同一验证状态，逐项记录验证证据，缺失/未运行/失败/过期/未决登记都阻止通过且没有有条件通过', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      'acu verification --change <change-id> --json',
      'currentlyVerified',
      'verificationBlocks',
      'verification.missing',
      'verification.not-run',
      'verification.failed',
      'verification.stale',
      'verification.registration-gap',
      'currentEvidence',
      '验证证据',
      '当前通过',
      '未运行',
      '证据过期',
      '有条件通过',
      '回退到 `npx --yes ai-coding-universe verification',
    ]);
    assert.match(
      source,
      /(?:missing|缺失)[\s\S]{0,120}(?:not-run|未运行)[\s\S]{0,120}(?:failed|失败)[\s\S]{0,120}(?:stale|过期)[\s\S]{0,160}(?:registration-gap|未决)/i,
      '验证项缺失、未运行、失败、过期与未决登记都必须成为阻断',
    );
    assert.match(source, /不得提供有条件通过|不存在「有条件通过」|没有“有条件通过”/, '必须明确没有有条件通过');
    assert.match(source, /不得从任务 `\[x\]` 推断当前验证通过|不得从任务 `\[x\]` 推断/, '不能从复选框推断当前验证通过');
  });

  it('分开已配置检查、补充验证与验证证据；未登记但真实运行并有记录的补充验证被接受，手写通过不能冒充', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '## 已配置检查',
      '## 补充验证',
      '## 验证证据',
      '补充验证',
      '真实执行记录',
      '执行记录编号',
      '不能冒充',
      '被判成编造',
      '不得把未配置命令的成功实跑放进「## 已配置检查」',
      '不改写任务、证据、配置或实现',
    ]);
    assert.match(source, /补充验证[\s\S]{0,300}(?:实际运行|真实运行|真实执行)[\s\S]{0,300}(?:执行记录|E ?编号)/, '补充验证必须对应真实执行记录');
    assert.match(source, /不改写任务、证据、配置或实现|不改业务代码、测试、依赖、配置/, '审核只读，不修改任务、证据、配置或实现');
  });

  it('只在本技能 references/ 内引用支持文件，模板与检查清单存在、非空且不越出技能目录', () => {
    const source = readBody(readSkill());
    const referenced = new Set(
      [...source.matchAll(/references\/[A-Za-z0-9._/-]+/g)].map((match) => match[0]),
    );
    for (const reference of referenced) {
      const absolutePath = join(SKILL_DIRECTORY, reference);
      assert.ok(existsSync(absolutePath), `正文引用的 ${reference} 应位于本技能目录内`);
      assert.ok(statSync(absolutePath).isFile(), `${reference} 必须是文件`);
      assert.ok(readFileSync(absolutePath, 'utf8').trim().length > 0, `${reference} 不能为空`);
    }
    for (const required of ['references/review-template.md', 'references/review-checklist.md']) {
      assert.ok(referenced.has(required), `正文应引用 ${required}`);
      assert.ok(existsSync(join(SKILL_DIRECTORY, required)), `acu-review 应包含 ${required}`);
    }
    for (const file of [
      SKILL_FILE,
      ...[...referenced].map((reference) => join(SKILL_DIRECTORY, reference)),
    ]) {
      assert.ok(!readFileSync(file, 'utf8').includes('../'), `${file} 不得用 ../ 跳出技能目录`);
    }

    const template = readFileSync(join(REFERENCES_DIRECTORY, 'review-template.md'), 'utf8');
    expectPhrases(
      template,
      [
        '# 审核报告：',
        '- 结论：通过',
        '- 结论：阻塞',
        '## 规范轴',
        '## 质量轴',
        '## 已配置检查',
        '## 补充验证',
        '## 验证证据',
        '## 阻塞项',
        '## 建议项',
        '比较基线',
        '非 Git 范围',
        '不计入',
        'REQ-<AREA>-001',
        '验收场景',
        '覆盖率',
        'checks.test',
        '未配置',
        '退出码',
        'E1',
        '当前通过',
        '未运行',
        '证据过期',
        'currentlyVerified',
        '有条件通过',
        '无',
      ],
      '审核报告模板',
    );
    assert.match(template, /## 阻塞项[\s\S]{0,200}(?:无|1\.)/, '阻塞项模板应写「无」或阻塞列表');

    const checklist = readFileSync(join(REFERENCES_DIRECTORY, 'review-checklist.md'), 'utf8');
    expectPhrases(
      checklist,
      [
        '比较基线',
        '非 Git 范围',
        '规范轴',
        '质量轴',
        '已配置检查',
        '补充验证',
        '验证证据',
        '当前通过',
        '未运行',
        '证据过期',
        'verificationBlocks',
        'currentlyVerified',
        '有条件通过',
        '阻塞项',
        '建议项',
        '复审',
        '不得只删除',
        '未配置',
        '退出码',
        '测试先行',
        '漏实现',
        '偏离',
        '多做未要求',
        '项目原则',
        '可读性',
        '复杂度',
        '边界条件',
        '错误处理',
        '安全',
        '测试质量',
        'acu validate --change <change-id>',
      ],
      '审核检查清单',
    );
  });

  it('审核历史：先归档、再撰写、最后校验；稳定阻塞编号、逐项关闭核对与旧报告只读', () => {
    const skill = readBody(readSkill());
    expectPhrases(skill, [
      'review-archive --change <change-id>',
      '先归档',
      '再撰写',
      '最后校验',
      'review-history/',
      '旧阻塞关闭核对',
      '已关闭',
      '未关闭',
      'B1：',
      '新问题',
      '回归',
      '沿用原编号',
      '证据：',
      '不得修改、覆盖或删除已归档旧报告',
    ]);
    assert.match(
      skill,
      /先归档[\s\S]{0,160}再撰写[\s\S]{0,160}最后校验/,
      '复审必须写明先归档、再撰写、最后校验的顺序',
    );
    assert.match(
      skill,
      /审核自身[\s\S]{0,120}不修改|审核只读[\s\S]{0,120}历史/u,
      '审核自身不得修改旧报告',
    );

    const template = readFileSync(join(REFERENCES_DIRECTORY, 'review-template.md'), 'utf8');
    expectPhrases(
      template,
      [
        '- 轮次：1',
        '## 旧阻塞关闭核对',
        'B1：',
        '已关闭',
        '未关闭',
        '证据：',
        '新问题',
        '回归',
        '沿用原编号',
        'review-archive --change <change-id>',
        '先归档',
        '再撰写',
        '最后校验',
        'review-history/',
        '不得修改、覆盖或删除已归档旧报告',
      ],
      '审核报告模板',
    );

    const checklist = readFileSync(join(REFERENCES_DIRECTORY, 'review-checklist.md'), 'utf8');
    expectPhrases(
      checklist,
      [
        '- 轮次：',
        '旧阻塞关闭核对',
        'B1：',
        '已关闭',
        '未关闭',
        '证据：',
        '新问题',
        '回归',
        '沿用原编号',
        'review-archive --change <change-id>',
        '先归档',
        '再撰写',
        '最后校验',
        'review-history/',
        '历史缺失',
        '补齐',
        '不得修改、覆盖或删除已归档旧报告',
      ],
      '审核检查清单',
    );
  });
});
