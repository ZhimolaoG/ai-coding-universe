import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILLS_DIRECTORY = join(REPOSITORY_ROOT, 'skills');

/** 列出包内 skills/ 下的 acu-* 技能目录（技能契约只约束这些目录）。 */
function listSkillDirectories() {
  if (!existsSync(SKILLS_DIRECTORY)) {
    return [];
  }
  return readdirSync(SKILLS_DIRECTORY, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('acu-'))
    .map((entry) => entry.name)
    .sort();
}

/** 解析 SKILL.md 开头的 YAML frontmatter；解析失败时断言给出可读信息。 */
function readFrontmatter(skill, source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  assert.ok(match, `${skill}/SKILL.md 必须以 --- 包围的 YAML frontmatter 开头`);
  const data = parse(match[1]);
  assert.ok(
    data !== null && typeof data === 'object' && !Array.isArray(data),
    `${skill}/SKILL.md 的 frontmatter 必须是 YAML 映射`,
  );
  return data;
}

describe('包内 acu-* 技能契约', () => {
  it('skills/ 下已经加入 acu-init，且每个技能目录都有 SKILL.md', () => {
    const skills = listSkillDirectories();
    assert.ok(skills.includes('acu-init'), '包内 skills/ 应包含 acu-init 技能目录');
    for (const skill of skills) {
      const skillFile = join(SKILLS_DIRECTORY, skill, 'SKILL.md');
      assert.ok(existsSync(skillFile), `${skill} 技能目录缺少 SKILL.md`);
      assert.ok(statSync(skillFile).isFile(), `${skill}/SKILL.md 必须是文件`);
    }
  });

  it('frontmatter 的 name 与目录一致，description 为中文，仅用户显式调用，并声明 license', () => {
    for (const skill of listSkillDirectories()) {
      const source = readFileSync(join(SKILLS_DIRECTORY, skill, 'SKILL.md'), 'utf8');
      const frontmatter = readFrontmatter(skill, source);

      assert.equal(frontmatter.name, skill, `${skill} 的 name 必须与目录名一致`);
      assert.match(skill, /^acu-[a-z0-9]+(?:-[a-z0-9]+)*$/, '技能名应为 acu- 前缀的小写 kebab-case');
      assert.ok(skill.length <= 64, '技能名不得超过 64 个字符');

      assert.equal(typeof frontmatter.description, 'string', `${skill} 必须有 description`);
      const description = frontmatter.description.trim();
      assert.ok(description.length > 0, `${skill} 的 description 不能为空`);
      assert.ok(description.length <= 1024, `${skill} 的 description 不得超过 1024 个字符`);
      assert.match(description, /[\u4e00-\u9fff]/u, `${skill} 的 description 必须是中文`);
      assert.ok(
        description.includes(`/acu-${skill.slice('acu-'.length)}`),
        `${skill} 的 description 应写明用户显式调用的 /${skill}`,
      );

      assert.equal(
        frontmatter['disable-model-invocation'],
        true,
        `${skill} 必须设置 disable-model-invocation: true`,
      );
      assert.equal(typeof frontmatter.license, 'string', `${skill} 必须声明 license`);
      assert.ok(frontmatter.license.trim().length > 0, `${skill} 的 license 不能为空`);
    }
  });

  it('正文简短（不超过 500 行），只引用本技能目录内存在的支持文件', () => {
    for (const skill of listSkillDirectories()) {
      const skillDirectory = join(SKILLS_DIRECTORY, skill);
      const source = readFileSync(join(skillDirectory, 'SKILL.md'), 'utf8');
      const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');

      const lineCount = body.trimEnd().split(/\r?\n/).length;
      assert.ok(lineCount <= 500, `${skill}/SKILL.md 正文有 ${lineCount} 行，应不超过 500 行`);

      const referencedFiles = new Set(
        [...source.matchAll(/references\/[A-Za-z0-9._/-]+/g)].map((match) => match[0]),
      );
      for (const reference of referencedFiles) {
        assert.ok(
          existsSync(join(skillDirectory, reference)),
          `${skill}/SKILL.md 引用的 ${reference} 必须位于本技能目录内且存在`,
        );
      }

      assert.doesNotMatch(
        source,
        /\.\.\/(?:\.\.\/)*skills\/acu-/,
        `${skill}/SKILL.md 不得引用其他技能目录`,
      );
    }
  });

  it('acu-init 覆盖仓库事实、确认、非 Git 询问、更新模式与不生成业务脚手架', () => {
    const source = readFileSync(join(SKILLS_DIRECTORY, 'acu-init', 'SKILL.md'), 'utf8');
    const requiredPhrases = [
      '/acu-init',
      'git init',
      '更新模式',
      'acu/config.yaml',
      'acu/constitution.md',
      '等待用户确认',
    ];
    for (const phrase of requiredPhrases) {
      assert.ok(source.includes(phrase), `acu-init 技能应明确包含“${phrase}”`);
    }
    assert.match(source, /业务/, 'acu-init 应明确不生成业务脚手架或修改业务代码');
    assert.match(source, /确认/, 'acu-init 应在写入前向用户确认');
  });
});
