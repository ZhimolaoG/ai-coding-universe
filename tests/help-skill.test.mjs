import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILL_DIRECTORY = join(REPOSITORY_ROOT, 'skills', 'acu-help');
const SKILL_FILE = join(SKILL_DIRECTORY, 'SKILL.md');

function readSkill() {
  assert.ok(existsSync(SKILL_FILE), 'skills/acu-help/SKILL.md 应存在');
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

describe('/acu-help 帮助技能', () => {
  it('frontmatter 声明仅用户显式调用，中文 description 提到 /acu-help，license 为 MIT，正文简短', () => {
    const source = readSkill();
    const frontmatter = readFrontmatter(source);

    assert.equal(frontmatter.name, 'acu-help');
    assert.equal(frontmatter['disable-model-invocation'], true);
    assert.equal(frontmatter.license, 'MIT');
    assert.equal(typeof frontmatter.description, 'string');
    const description = frontmatter.description.trim();
    assert.ok(description.length > 0 && description.length <= 1024);
    assert.match(description, /[\u4e00-\u9fff]/u, 'description 必须是中文');
    assert.ok(description.includes('/acu-help'), 'description 应写明 /acu-help');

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

  it('只读当前仓库状态：优先解析本地 CLI 运行 acu status，不可用时按文件读取，不改文件也不代替用户执行技能', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '/acu-help',
      '仅由用户显式',
      '只读',
      '优先',
      'acu status',
      'npx --yes ai-coding-universe status',
      '不可用',
      'acu/config.yaml',
      'proposal.md',
      'specs',
      'tasks.md',
      'review.md',
      '不改任何文件',
      '不修改任何文件',
      '不代替用户执行',
      '不自动调用',
    ]);
    assert.match(source, /优先[^\n]{0,40}acu status/, '应优先调用 acu status');
    assert.match(
      source,
      /(?:不可用|无法运行|无法执行)[\s\S]{0,160}(?:按文件|读取|回退)/,
      'CLI 不可用时应回退到读取文件',
    );
    assert.match(
      source,
      /(?:不改|不修改|不得修改)[^\n]{0,30}(?:任何)?文件/,
      '必须明确不修改任何文件',
    );
    assert.match(
      source,
      /(?:不代替|不替用户|不得代替)[^\n]{0,30}(?:用户)?[^\n]{0,20}(?:执行|调用)/,
      '不得代替用户执行技能',
    );
    assert.match(source, /不自动调用|不要自动调用|不得自动调用/, '不得自动调用下一个技能');
    assert.match(
      source,
      /(?:未运行|没有运行)\s*`?acu status`?/,
      'CLI 不可用时应说明未运行 acu status',
    );
  });

  it('说明活跃变更、最可能所处阶段与下一步入口技能及理由，覆盖各阶段的推荐路由', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '活跃变更',
      '阶段',
      '下一步',
      '理由',
      '/acu-discuss',
      '/acu-spec',
      '/acu-tasks',
      '/acu-implement',
      '/acu-review',
      '/acu-commit',
      '/acu-push',
      '小改动',
      '规范增量',
      '任务全部完成',
      '审核',
      '通过',
    ]);
    assert.match(source, /(?:最可能|可能|当前)[^\n]{0,20}阶段/, '应说明最可能所处的阶段');
    assert.match(source, /(?:为什么|理由|因为|依据)/, '建议必须给出理由');
    assert.match(source, /多个活跃变更[\s\S]{0,160}(?:逐个|全部|每个|分别)/, '多个活跃变更时应逐个说明');
    assert.match(
      source,
      /小改动[\s\S]{0,160}\/acu-implement[\s\S]{0,160}\/acu-review/,
      '小改动流程应建议实现，并在实现完成后建议 /acu-review',
    );
  });

  it('未初始化时建议 npx ai-coding-universe init 与 /acu-init，且不创建任何文件', () => {
    const source = readBody(readSkill());
    expectPhrases(source, ['未初始化', 'npx ai-coding-universe init', '/acu-init', '安装']);
    assert.match(
      source,
      /未初始化[\s\S]{0,240}npx ai-coding-universe init[\s\S]{0,240}\/acu-init/,
      '未初始化时应先建议安装技能，再建议 /acu-init',
    );
  });

  it('只引用本技能目录内存在的 references/routing.md，且路由参考覆盖阶段、命令与未初始化场景', () => {
    const source = readBody(readSkill());
    const referenced = new Set(
      [...source.matchAll(/references\/[A-Za-z0-9._/-]+/g)].map((match) => match[0]),
    );
    assert.ok(referenced.has('references/routing.md'), '正文应引用 references/routing.md');
    for (const reference of referenced) {
      const absolutePath = join(SKILL_DIRECTORY, reference);
      assert.ok(existsSync(absolutePath), `正文引用的 ${reference} 应位于本技能目录内`);
      assert.ok(statSync(absolutePath).isFile(), `${reference} 必须是文件`);
      assert.ok(readFileSync(absolutePath, 'utf8').trim().length > 0, `${reference} 不能为空`);
    }

    const routing = readFileSync(join(SKILL_DIRECTORY, 'references', 'routing.md'), 'utf8');
    expectPhrases(routing, [
      'acu status',
      'acu/config.yaml',
      'proposal.md',
      'tasks.md',
      'review.md',
      '规范增量',
      '/acu-init',
      '/acu-discuss',
      '/acu-spec',
      '/acu-tasks',
      '/acu-implement',
      '/acu-review',
      '/acu-commit',
      '/acu-push',
      '小改动',
      '未初始化',
      'npx ai-coding-universe init',
      '只读',
    ], '路由参考');
  });
});
