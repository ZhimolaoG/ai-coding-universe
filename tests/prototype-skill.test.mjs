import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILL_DIRECTORY = join(REPOSITORY_ROOT, 'skills', 'acu-prototype');
const SKILL_FILE = join(SKILL_DIRECTORY, 'SKILL.md');
const REFERENCES_DIRECTORY = join(SKILL_DIRECTORY, 'references');

/** 读取 /acu-prototype 的正文；文件缺失时让断言给出明确信息。 */
function readSkill() {
  assert.ok(existsSync(SKILL_FILE), 'skills/acu-prototype/SKILL.md 应存在');
  return readFileSync(SKILL_FILE, 'utf8');
}

/** 去掉 YAML frontmatter，只保留技能正文；关键约束必须写在正文而非仅写在 description 里。 */
function readBody(source) {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
}

/** 解析 SKILL.md 开头的 YAML frontmatter。 */
function readFrontmatter(skill, source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  assert.ok(match, 'SKILL.md 必须以 --- 包围的 YAML frontmatter 开头');
  const data = parse(match[1]);
  assert.ok(
    data !== null && typeof data === 'object' && !Array.isArray(data),
    'SKILL.md 的 frontmatter 必须是 YAML 映射',
  );
  return data;
}

/** 列出 references/ 下递归的全部文件（技能自身支持文件）。 */
function listReferenceFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listReferenceFiles(absolutePath));
    } else if (entry.isFile()) {
      files.push(absolutePath);
    }
  }
  return files.sort();
}

describe('/acu-prototype 验证原型技能', () => {
  it('frontmatter 声明仅用户显式调用，description 为中文并提到 /acu-prototype', () => {
    const source = readSkill();
    const frontmatter = readFrontmatter('acu-prototype', source);

    assert.equal(frontmatter.name, 'acu-prototype');
    assert.equal(frontmatter['disable-model-invocation'], true);
    assert.equal(frontmatter.license, 'MIT');
    assert.equal(typeof frontmatter.description, 'string');
    const description = frontmatter.description.trim();
    assert.ok(description.length > 0 && description.length <= 1024);
    assert.match(description, /[\u4e00-\u9fff]/u, 'description 必须是中文');
    assert.ok(description.includes('/acu-prototype'), 'description 应写明 /acu-prototype');

    const body = readBody(source);
    assert.ok(body.trimEnd().split(/\r?\n/).length <= 500, '正文应不超过 500 行');
  });

  it('正文先要求列出要验证的问题与判断标准，再按问题类型选择最便宜的原型形式', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '要验证的问题',
      '判断标准',
      'Web UI',
      '无需构建、浏览器可直接打开的单文件 HTML/CSS/JS',
      '逻辑',
      '状态',
      '可运行脚本',
      'CLI/API',
      'mock',
      '最便宜',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }

    const problemsAt = source.indexOf('要验证的问题');
    const formsAt = source.indexOf('最便宜的原型形式');
    assert.ok(problemsAt >= 0 && formsAt > problemsAt, '必须先写要验证的问题与判断标准，再选择原型形式');
  });

  it('正文规定原型产物只写入本次变更的 prototype/ 并维护 NOTES.md', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      'acu/changes/<change-id>/prototype/',
      'prototype/NOTES.md',
      '操作步骤',
      '观察',
      '结论',
      '后续决定',
      '只写入',
      '正式产品源代码',
      '依赖',
      '构建',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }

    // 正文里凡是指向原型目录的路径，都必须落在本次变更的 prototype/ 内。
    for (const match of source.matchAll(/`([^`]*prototype\/[^`]*)`/g)) {
      const path = match[1];
      assert.ok(
        path.startsWith('prototype/') || path.startsWith('acu/changes/<change-id>/prototype'),
        `原型产物路径不得落到变更原型目录之外：${path}`,
      );
    }
  });

  it('正文要求结论回写规范或设计，推翻已确认需求时回到需求讨论或规范设计', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '回写',
      'design.md',
      '规范',
      '设计',
      '推翻',
      '已确认需求',
      '回到',
      '/acu-discuss',
      '/acu-spec',
      '需求讨论',
      '规范设计',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }
    assert.match(source, /推翻[\s\S]{0,80}已确认需求/, '应明确原型推翻已确认需求时的处理');
  });

  it('技能按固定顺序组织，阶段结束等待用户确认且不自动推进', () => {
    const source = readBody(readSkill());
    const headings = ['## 适用条件', '## 必读文件', '## 步骤', '## 产物模板与引用', '## 阶段闸门摘要'];
    const positions = headings.map((heading) => source.indexOf(heading));
    for (const [index, position] of positions.entries()) {
      assert.ok(position >= 0, `正文应有“${headings[index]}”章节`);
    }
    for (let index = 1; index < positions.length; index += 1) {
      assert.ok(positions[index - 1] < positions[index], `章节顺序应为：${headings.join(' → ')}`);
    }

    for (const phrase of ['等待用户确认', '不要自动调用', '完成了什么', '关键决定', '待确认事项', '下一阶段建议']) {
      assert.ok(source.includes(phrase), `阶段闸门应明确包含“${phrase}”`);
    }
  });

  it('引用文件都在本技能目录内、非空，正文与参考文件不跳出技能目录', () => {
    const source = readBody(readSkill());
    const referencedFiles = new Set(
      [...source.matchAll(/references\/[A-Za-z0-9._/-]+/g)].map((match) => match[0]),
    );
    assert.ok(referencedFiles.size > 0, '正文应直接引用 references/ 下的支持文件');
    for (const reference of referencedFiles) {
      const absolutePath = join(SKILL_DIRECTORY, reference);
      assert.ok(existsSync(absolutePath), `正文引用的 ${reference} 应位于本技能目录内且存在`);
      assert.ok(statSync(absolutePath).isFile(), `${reference} 必须是文件`);
      assert.ok(readFileSync(absolutePath, 'utf8').trim().length > 0, `${reference} 不能为空`);
    }

    for (const required of [
      'references/NOTES.md',
      'references/prototype-forms.md',
      'references/single-file-html-checklist.md',
    ]) {
      assert.ok(referencedFiles.has(required), `正文应引用 ${required}`);
    }

    assert.ok(existsSync(REFERENCES_DIRECTORY), 'acu-prototype 应有 references/ 目录');
    const referenceFiles = listReferenceFiles(REFERENCES_DIRECTORY);
    for (const file of [SKILL_FILE, ...referenceFiles]) {
      const content = readFileSync(file, 'utf8');
      assert.ok(!content.includes('../'), `${file} 不得用 ../ 跳出技能目录`);
    }
  });

  it('references 提供 NOTES.md 模板与按原型形式选择、单文件 HTML 的清单', () => {
    const notes = readFileSync(join(REFERENCES_DIRECTORY, 'NOTES.md'), 'utf8');
    for (const phrase of ['要验证的问题', '判断标准', '操作步骤', '观察', '结论', '后续决定']) {
      assert.ok(notes.includes(phrase), `NOTES.md 模板应包含“${phrase}”`);
    }

    const forms = readFileSync(join(REFERENCES_DIRECTORY, 'prototype-forms.md'), 'utf8');
    for (const phrase of ['Web UI', '单文件', '可运行脚本', 'mock', 'prototype/']) {
      assert.ok(forms.includes(phrase), `原型形式指南应包含“${phrase}”`);
    }

    const checklist = readFileSync(
      join(REFERENCES_DIRECTORY, 'single-file-html-checklist.md'),
      'utf8',
    );
    for (const phrase of ['单文件', 'HTML', 'CSS', '无需构建', '浏览器']) {
      assert.ok(checklist.includes(phrase), `单文件 HTML 清单应包含“${phrase}”`);
    }
  });
});
