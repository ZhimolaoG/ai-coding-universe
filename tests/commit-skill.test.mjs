import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILL_DIRECTORY = join(REPOSITORY_ROOT, 'skills', 'acu-commit');
const SKILL_FILE = join(SKILL_DIRECTORY, 'SKILL.md');
const REFERENCES_DIRECTORY = join(SKILL_DIRECTORY, 'references');

function readSkill() {
  assert.ok(existsSync(SKILL_FILE), 'skills/acu-commit/SKILL.md 应存在');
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

describe('/acu-commit 归档与提交技能', () => {
  it('frontmatter 声明仅用户显式调用，中文 description 提到 /acu-commit，license 为 MIT，正文简短', () => {
    const source = readSkill();
    const frontmatter = readFrontmatter(source);

    assert.equal(frontmatter.name, 'acu-commit');
    assert.equal(frontmatter['disable-model-invocation'], true);
    assert.equal(frontmatter.license, 'MIT');
    assert.equal(typeof frontmatter.description, 'string');
    const description = frontmatter.description.trim();
    assert.ok(description.length > 0 && description.length <= 1024);
    assert.match(description, /[\u4e00-\u9fff]/u, 'description 必须是中文');
    assert.ok(description.includes('/acu-commit'), 'description 应写明 /acu-commit');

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

  it('从磁盘读取配置、原则、提案、规范增量、设计、任务与审核报告，多个活跃变更先让用户选择', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '/acu-commit',
      '显式',
      '从磁盘读取',
      'acu/config.yaml',
      'acu/constitution.md',
      'proposal.md',
      'design.md',
      '规范增量',
      'tasks.md',
      'review.md',
      'acu/specs/',
      '多个活跃变更',
      'git status --porcelain',
    ]);
    assert.match(
      source,
      /多个活跃变更[\s\S]{0,200}(?:选择|确认)/,
      '多个活跃变更且未指明时必须先让用户选择',
    );
  });

  it('前置闸门：review.md 结论为通过、任务全部完成（流程含任务清单时必须有 tasks.md）、最终检查通过且是 Git 仓库', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '前置',
      'review.md',
      '结论',
      '通过',
      '阻塞',
      '复核',
      '任务',
      '全部完成',
      '[x]',
      '未完成',
      '适用流程',
      '任务清单',
      '最终检查',
      'Git 仓库',
      'git rev-parse --is-inside-work-tree',
      '停止',
    ]);
    assert.match(source, /结论[^\n]{0,30}(?:不是|不为|非)[^\n]{0,20}通过|\b(?:不是|不为|非)[^\n]{0,20}「?通过」?/, '必须检查 review.md 的结论是通过');
    assert.match(
      source,
      /(?:结论|阻塞|未完成|失败)[\s\S]{0,120}(?:停止|拒绝|不继续|不得继续)/,
      '任一前置条件不满足时必须停止',
    );
    assert.match(source, /不得绕过审核/, '不得绕过审核');
    assert.match(source, /不得伪造|绝不伪造|不伪造/, '不得伪造完成状态');
    assert.match(
      source,
      /(?:适用流程|流程)[\s\S]{0,120}任务清单[\s\S]{0,160}tasks\.md/,
      '流程包含任务清单时必须要求 tasks.md 存在',
    );
    assert.match(source, /(?:tasks\.md|任务清单)[\s\S]{0,160}(?:全部|每个|所有)[^\n]{0,30}(?:完成|\[x\])/, '任务必须全部完成');
  });

  it('最终检查实际运行 acu/config.yaml 中已配置的 test/typecheck/lint/build 并记录结果；未配置如实说明，失败即停止', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '最终检查',
      'acu/config.yaml',
      'checks.test',
      'checks.typecheck',
      'checks.lint',
      'checks.build',
      '实际运行',
      '记录结果',
      '退出码',
      '未配置',
      '不得编造',
      '失败',
      'acu validate --change <change-id>',
    ]);
    assert.match(
      source,
      /(?:失败)[\s\S]{0,160}(?:停止|不得归档|不归档|不得提交|不提交)/,
      '最终检查失败时必须停止，不归档不提交',
    );
    assert.match(source, /不得编造[^\n]*(?:结果|通过)/, '未配置的检查不得编造结果');
  });

  it('继续前重新调用同一验证状态：要求最新审核通过且没有验证阻断，证据或配置在审核后改变就停止', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      'acu verification --change <change-id> --json',
      'npx --yes ai-coding-universe verification --change <change-id> --json',
      'currentlyVerified',
      'verificationBlocks',
      '验证阻断',
      '缺失',
      '未运行',
      '失败',
      '过期',
      '未决',
      '当前执行记录编号',
      '审核后',
      '重新 `/acu-review`',
      '最新审核',
    ]);
    assert.match(
      source,
      /currentlyVerified[\s\S]{0,40}true[\s\S]{0,120}verificationBlocks[\s\S]{0,40}为空[\s\S]{0,200}(?:停止|不得归档|不得提交)/,
      '没有验证阻断与当前验证通过是继续归档的必要条件',
    );
    assert.match(
      source,
      /审核后证据、配置或输入已变化[\s\S]{0,160}重新 `\/acu-review`/,
      '审核后输入变化必须重新审核',
    );
  });

  it('先解析本地 CLI 并运行 acu archive <change-id>（含 npx 回退）后才暂存：归档失败就停止，不手工伪造归档', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      'acu archive <change-id>',
      'npx --yes ai-coding-universe archive <change-id>',
      '归档',
      '主规格',
      'acu/archive/<change-id>',
      '归档失败',
    ]);
    assert.match(
      source,
      /归档失败[\s\S]{0,120}(?:停止|不得暂存|不暂存|不得提交|不提交)/,
      '归档失败必须停止，不创建提交',
    );
    const archivePosition = source.indexOf('acu archive <change-id>');
    const stageGuidance = source.indexOf('git add --');
    assert.ok(
      archivePosition >= 0 && stageGuidance > archivePosition,
      '暂存/提交步骤必须排在调用 acu archive 之后',
    );
    assert.match(source, /归档成功[\s\S]{0,80}(?:git status|查看|检查)/, '归档成功后才检查 git status 与差异');
  });

  it('归档后查看 git status 与 diff，展示将暂存文件清单与中文提交说明，获得明确确认后才 git add / git commit', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      'git status',
      'git diff',
      '文件清单',
      '中文提交说明',
      '明确确认',
      '等待用户确认',
      'git add --',
      'git commit',
      '不自动提交',
      '不得自动提交',
      '未确认',
    ]);
    assert.match(
      source,
      /(?:明确确认|用户确认|确认后)[\s\S]{0,200}(?:git add|git commit)/,
      '必须在用户明确确认后才暂存与提交',
    );
    assert.match(source, /未确认[\s\S]{0,80}(?:不得|不要|绝不|不能)[\s\S]{0,40}(?:git add|git commit|暂存|提交)/, '未确认前不得暂存或提交');
    assert.match(source, /提交说明[^\n]{0,40}中文|中文提交说明/, '提交说明必须使用中文');
  });

  it('只提交本次变更相关文件，不吞并用户无关未提交改动；默认一次变更一个提交，仅用户明确要求才拆分', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '只提交本次变更',
      '无关',
      '用户未提交改动',
      '不吞并',
      '不暂存',
      '一次变更一个提交',
      '明确要求',
      '拆分',
    ]);
    assert.match(source, /不(?:得|要)?(?:使用|用|执行)[^\n]{0,20}git add -A|不要使用[^\n]{0,30}git add -A|禁止[^\n]{0,20}git add -A|不得直接[^\n]{0,20}git add \./, '不得用 git add -A / git add . 吞并无关改动');
    assert.match(source, /(?:无法判断|不确定)[^\n]{0,80}(?:确认|询问|问用户)/, '无法判断归属时必须先问用户');
  });

  it('不执行 git push，不自动调用 /acu-push，禁止 force；提交后建议用户另行运行 /acu-push', () => {
    const source = readBody(readSkill());
    expectPhrases(source, ['不执行 `git push`', '不自动调用 `/acu-push`', '/acu-push', 'force', '--force-with-lease', '本地提交']);
    assert.match(source, /不执行\s*`?git push`?/, '不得执行 git push');
    assert.match(source, /不自动调用\s*`?\/acu-push`?/, '不得自动调用 /acu-push');
    assert.match(source, /(?:禁止|绝不|不得|不)[^\n]{0,30}(?:force|强制推送)/, '禁止强制推送');
    assert.match(source, /(?:建议|由用户)[^\n]{0,80}\/acu-push/, '提交后建议由用户另行运行 /acu-push');
  });

  it('阶段闸门：展示完成了什么、关键决定、待确认事项、下一阶段建议，等待用户确认且不自动调用下一技能', () => {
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
    assert.match(source, /不要自动调用[\s\S]{0,30}\/acu-push/, '结束不得自动调用 /acu-push');
    assert.match(lastSection(source), /由用户[\s\S]{0,40}\/acu-push|用户[\s\S]{0,20}另行[\s\S]{0,20}\/acu-push/, '下一阶段建议应让用户另行运行 /acu-push');
  });

  it('只在本技能 references/ 内引用支持文件；提交说明模板与检查清单存在、非空且包含中文提交与安全检查要点', () => {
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
    for (const required of ['references/commit-message-template.md', 'references/commit-checklist.md']) {
      assert.ok(referenced.has(required), `正文应引用 ${required}`);
      assert.ok(existsSync(join(SKILL_DIRECTORY, required)), `acu-commit 应包含 ${required}`);
    }
    for (const file of [SKILL_FILE, ...[...referenced].map((reference) => join(SKILL_DIRECTORY, reference))]) {
      assert.ok(!readFileSync(file, 'utf8').includes('../'), `${file} 不得用 ../ 跳出技能目录`);
    }

    const template = readFileSync(join(REFERENCES_DIRECTORY, 'commit-message-template.md'), 'utf8');
    expectPhrases(template, [
      '提交说明',
      '中文',
      '<change-id>',
      '归档',
      '主规格',
      '检查',
      '示例',
      '模板',
    ], '提交说明模板');
    assert.match(template, /<[^>\n]+>/, '模板应包含可替换的占位符');

    const checklist = readFileSync(join(REFERENCES_DIRECTORY, 'commit-checklist.md'), 'utf8');
    expectPhrases(checklist, [
      'Git 仓库',
      'review.md',
      '结论',
      '通过',
      '已配置检查',
      '补充验证',
      '验证证据',
      '验证阻断',
      'currentlyVerified',
      'verificationBlocks',
      '当前执行记录编号',
      '手写通过',
      '审核后',
      '重新 `/acu-review`',
      '任务',
      '[x]',
      '最终检查',
      'acu archive <change-id>',
      'git status',
      'git diff',
      'git add',
      'git commit',
      '无关',
      '不执行 `git push`',
      '/acu-push',
      '文件清单',
      '中文提交说明',
      '明确确认',
      '--force',
    ], '提交检查清单');
  });
});

/** 取「## 阶段闸门摘要」之后的文字，确保下一阶段建议出现在闸门摘要中。 */
function lastSection(source) {
  const index = source.indexOf('## 阶段闸门摘要');
  return index < 0 ? '' : source.slice(index);
}
