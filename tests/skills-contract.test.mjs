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

  it('acu-discuss 覆盖设计树逐轮提问、规模与流程确认、跳过同意、提案与阶段闸门', () => {
    const source = readFileSync(join(SKILLS_DIRECTORY, 'acu-discuss', 'SKILL.md'), 'utf8');
    const requiredPhrases = [
      '/acu-discuss',
      '设计树',
      'frontier',
      '当前可回答',
      '编号',
      '推荐答案',
      '等待用户回答',
      '小改动',
      '中等变更',
      '大功能',
      '适用流程',
      '跳过阶段',
      '跳过原因',
      '明确同意',
      '不得擅自跳过',
      '基线提交',
      'git rev-parse HEAD',
      'git status --porcelain',
      'proposal.md',
      'acu/changes/',
      '多个活跃变更',
      '不写代码',
      '不写规范',
      '阶段闸门摘要',
      '等待用户确认',
      '不要自动调用',
      '/acu-spec',
      '/acu-implement',
      '/acu-prototype',
      '未运行 acu validate',
      'references/proposal-template.md',
      'references/question-round-guidance.md',
    ];
    for (const phrase of requiredPhrases) {
      assert.ok(source.includes(phrase), `acu-discuss 技能应明确包含“${phrase}”`);
    }

    for (const reference of ['references/proposal-template.md', 'references/question-round-guidance.md']) {
      const referencePath = join(SKILLS_DIRECTORY, 'acu-discuss', reference);
      assert.ok(existsSync(referencePath), `acu-discuss 应包含 ${reference}`);
      assert.ok(readFileSync(referencePath, 'utf8').trim().length > 0, `${reference} 不能为空`);
    }

    const template = readFileSync(
      join(SKILLS_DIRECTORY, 'acu-discuss', 'references', 'proposal-template.md'),
      'utf8',
    );
    for (const phrase of [
      '- 变更 ID：',
      '- 规模：',
      '- 适用流程：',
      '- 跳过阶段：',
      '- 跳过原因：',
      '- 基线提交：',
      '## 背景与问题',
      '## 目标',
      '## 预期结果',
      '## 范围',
      '## 约束',
      '不包含',
    ]) {
      assert.ok(template.includes(phrase), `提案模板应包含“${phrase}”`);
    }

    const guidance = readFileSync(
      join(SKILLS_DIRECTORY, 'acu-discuss', 'references', 'question-round-guidance.md'),
      'utf8',
    );
    for (const phrase of ['frontier', '推荐答案', '等待用户回答', '设计树']) {
      assert.ok(guidance.includes(phrase), `提问指南应说明“${phrase}”`);
    }
  });

  it('acu-spec 覆盖必读上下文、未决问题、按能力的规范增量、独立设计与阶段闸门', () => {
    const source = readFileSync(join(SKILLS_DIRECTORY, 'acu-spec', 'SKILL.md'), 'utf8');
    const requiredPhrases = [
      '/acu-spec',
      'acu/config.yaml',
      'acu/constitution.md',
      'proposal.md',
      'GLOSSARY.md',
      'docs/adr/',
      'acu/specs/',
      'acu/changes/',
      '多个活跃变更',
      '规范增量',
      'design.md',
      'REQ-<AREA>-<NNN>',
      '必须',
      '应该',
      '可以',
      '#### 验收场景',
      '假如',
      '当',
      '那么',
      '新增需求',
      '修改需求',
      '删除需求',
      '外部可观察行为',
      '不写实现方式',
      '按能力',
      '未决问题',
      '等待用户回答',
      '不得猜测',
      '模块边界',
      '接口',
      '数据流',
      '测试接缝',
      '备选方案',
      '风险',
      'acu validate',
      'npx --yes ai-coding-universe validate',
      '未运行 acu validate',
      '阶段闸门摘要',
      '等待用户确认',
      '不要自动调用',
      '/acu-tasks',
      '/acu-prototype',
      '/acu-discuss',
      'references/spec-delta-template.md',
      'references/design-template.md',
    ];
    for (const phrase of requiredPhrases) {
      assert.ok(source.includes(phrase), `acu-spec 技能应明确包含“${phrase}”`);
    }

    for (const reference of ['references/spec-delta-template.md', 'references/design-template.md']) {
      const referencePath = join(SKILLS_DIRECTORY, 'acu-spec', reference);
      assert.ok(existsSync(referencePath), `acu-spec 应包含 ${reference}`);
      assert.ok(readFileSync(referencePath, 'utf8').trim().length > 0, `${reference} 不能为空`);
    }

    const deltaTemplate = readFileSync(
      join(SKILLS_DIRECTORY, 'acu-spec', 'references', 'spec-delta-template.md'),
      'utf8',
    );
    for (const phrase of [
      '# <能力中文名> 规范增量',
      '## 新增需求',
      '## 修改需求',
      '## 删除需求',
      '### REQ-<AREA>-001',
      '#### 验收场景',
      'REQ-<AREA>-<NNN>',
      '假如',
      '那么',
      '必须',
      '完整',
      '同一编号',
      'kebab-case',
      'acu/specs/<capability>/spec.md',
      'acu validate',
    ]) {
      assert.ok(deltaTemplate.includes(phrase), `规范增量模板应包含“${phrase}”`);
    }

    const designTemplate = readFileSync(
      join(SKILLS_DIRECTORY, 'acu-spec', 'references', 'design-template.md'),
      'utf8',
    );
    for (const phrase of [
      '# 设计：',
      'design.md',
      '规范增量',
      '## 模块边界',
      '## 接口',
      '## 数据流',
      '## 测试接缝',
      '## 备选方案',
      '## 风险',
    ]) {
      assert.ok(designTemplate.includes(phrase), `设计模板应包含“${phrase}”`);
    }
  });
});
