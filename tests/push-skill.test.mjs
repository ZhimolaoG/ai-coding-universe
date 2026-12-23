import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILL_DIRECTORY = join(REPOSITORY_ROOT, 'skills', 'acu-push');
const SKILL_FILE = join(SKILL_DIRECTORY, 'SKILL.md');

function readSkill() {
  assert.ok(existsSync(SKILL_FILE), 'skills/acu-push/SKILL.md 应存在');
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

describe('/acu-push 推送技能', () => {
  it('frontmatter 声明仅用户显式调用，中文 description 提到 /acu-push，license 为 MIT，正文简短', () => {
    const source = readSkill();
    const frontmatter = readFrontmatter(source);

    assert.equal(frontmatter.name, 'acu-push');
    assert.equal(frontmatter['disable-model-invocation'], true);
    assert.equal(frontmatter.license, 'MIT');
    assert.equal(typeof frontmatter.description, 'string');
    const description = frontmatter.description.trim();
    assert.ok(description.length > 0 && description.length <= 1024);
    assert.match(description, /[\u4e00-\u9fff]/u, 'description 必须是中文');
    assert.ok(description.includes('/acu-push'), 'description 应写明 /acu-push');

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

  it('只由用户显式调用、在本地提交之后独立运行：先确认当前分支与远程并展示给用户，再等待用户确认', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '仅由用户显式',
      '显式调用',
      '本地提交之后',
      '独立运行',
      '不自动调用',
      '不自动运行',
      'git branch --show-current',
      'git remote -v',
      '上游',
      '展示',
      '等待用户确认',
    ]);
    assert.match(source, /本地提交[\s\S]{0,120}(?:独立|单独)/, '推送应是本地提交之后的独立阶段');
    assert.match(source, /(?:分支|branch)[\s\S]{0,200}(?:远程|remote)[\s\S]{0,200}(?:展示|呈现|告知用户)/, '应确认分支与远程并展示给用户');
    assert.match(source, /(?:展示|呈现)[\s\S]{0,200}等待用户确认|等待用户确认[\s\S]{0,200}(?:展示|呈现)/, '展示后应等待用户确认再推送');
  });

  it('已有 upstream 时普通推送；首次推送用 git push -u origin <branch> 设置 upstream', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      'upstream',
      'git push -u origin <branch>',
      '普通推送',
      '首次推送',
      '设置 upstream',
    ]);
    assert.match(source, /已有\s*upstream[\s\S]{0,120}git push|git push[\s\S]{0,120}已有\s*upstream/, '已有 upstream 时应使用普通 git push');
    assert.match(source, /首次推送[\s\S]{0,160}git push -u origin <branch>/, '首次推送必须用 -u origin <branch> 设置 upstream');
  });

  it('推送失败时报告原因并停止；不重试强制推送，不自动改写历史，由用户手动解决分歧', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '失败',
      '停止',
      '原因',
      '非快进',
      'non-fast-forward',
      '不改写提交历史',
      '手动',
    ]);
    assert.match(source, /(?:推送失败|失败[^\n]{0,30}退出码)[\s\S]{0,200}(?:停止|不继续)/, '推送失败时必须停止');
    assert.match(source, /(?:推送失败|失败)[\s\S]{0,240}(?:原因|错误)/, '推送失败时应报告原因');
    assert.match(source, /非快进[\s\S]{0,200}(?:手动|用户|自行)/, '非快进时应让用户手动解决分歧');
  });

  it('绝不执行或建议 --force / --force-with-lease 等强制推送，也不出现任何强制推送命令', () => {
    const source = readBody(readSkill());
    expectPhrases(source, ['绝不', '--force', '--force-with-lease', '强制']);
    assert.match(source, /绝不[^\n]{0,60}(?:执行|建议)[^\n]{0,60}(?:--force|强制推送)/, '必须明确禁止执行或建议强制推送');
    assert.match(source, /(?:不得|绝不|不)[^\n]{0,60}建议[^\n]{0,80}(?:强制推送|--force)/, '不得建议用户强制推送');
    assert.doesNotMatch(source, /git\s+push[^\n]*(?:--force|-f\b)/, '不得出现带强制参数的 git push 命令');
    assert.doesNotMatch(source, /--force-with-lease\s+origin|git\s+push[^\n]*--force-with-lease/, '不得出现强制推送示例命令');
  });

  it('不创建 PR/MR、不自动合并、不删除分支，也不在 /acu-commit 后自动运行或修改 Git 配置', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '不创建 PR/MR',
      '不自动合并',
      '不删除分支',
      '不自动修改 Git 配置',
      '/acu-commit',
      '不自动调用',
    ]);
    assert.match(source, /不创建\s*PR\/MR/, '必须明确不创建 PR/MR');
    assert.match(source, /不自动合并/, '必须明确不自动合并');
    assert.match(source, /不删除分支/, '必须明确不删除分支');
    assert.match(source, /(?:不执行|不运行|不改|不自动修改)[^\n]{0,30}Git 配置|不自动修改 Git 配置/, '不得修改 Git 配置');
    assert.match(source, /不在\s*`?\/acu-commit`?\s*(?:之后|后)[^\n]{0,30}自动运行|不自动在\s*`?\/acu-commit`?\s*后运行/, '不得在 /acu-commit 后自动运行');
  });

  it('结束时给出中文结果摘要，并附阶段闸门摘要四部分', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '中文结果摘要',
      '阶段闸门摘要',
      '完成了什么',
      '关键决定',
      '待确认事项',
      '下一阶段建议',
    ]);
    assert.match(source, /推送成功[\s\S]{0,200}(?:摘要|完成|退出码)/, '推送成功应给出结果');
  });

  it('只引用本技能目录内存在的 references/push-checklist.md，清单覆盖推送前确认、首次推送、失败停止与禁止强制推送', () => {
    const source = readBody(readSkill());
    const referenced = new Set(
      [...source.matchAll(/references\/[A-Za-z0-9._/-]+/g)].map((match) => match[0]),
    );
    assert.ok(referenced.has('references/push-checklist.md'), '正文应引用 references/push-checklist.md');
    for (const reference of referenced) {
      const absolutePath = join(SKILL_DIRECTORY, reference);
      assert.ok(existsSync(absolutePath), `正文引用的 ${reference} 应位于本技能目录内`);
      assert.ok(statSync(absolutePath).isFile(), `${reference} 必须是文件`);
      assert.ok(readFileSync(absolutePath, 'utf8').trim().length > 0, `${reference} 不能为空`);
    }

    const checklist = readFileSync(join(SKILL_DIRECTORY, 'references', 'push-checklist.md'), 'utf8');
    expectPhrases(checklist, [
      '推送前',
      'git branch --show-current',
      'git remote -v',
      'upstream',
      'git push -u origin <branch>',
      'git push',
      '失败',
      '停止',
      '非快进',
      '--force',
      '不创建 PR/MR',
      '不自动合并',
      '不删除分支',
      '显式',
    ], '推送检查清单');
    assert.doesNotMatch(checklist, /git\s+push[^\n]*(?:--force|-f\b)/, '清单不得给出强制推送命令');
  });
});
