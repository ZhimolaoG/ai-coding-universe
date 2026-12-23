import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createTempProject, REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILL = 'acu-init';
const PACKAGE_SKILLS = readdirSync(join(REPOSITORY_ROOT, 'skills'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name.startsWith('acu-'))
  .map((entry) => entry.name)
  .sort();

/** 设计 6.1 的项目级映射；共享 `.agents/skills` 的平台各自成行。 */
const PROJECT_MAPPING = [
  ['dsh', '.agents/skills'],
  ['claude-code', '.claude/skills'],
  ['codex', '.agents/skills'],
  ['cursor', '.agents/skills'],
  ['github-copilot', '.github/skills'],
  ['gemini-cli', '.agents/skills'],
  ['opencode', '.agents/skills'],
];

/** 项目级可能出现的三个不同技能根目录。 */
const PROJECT_SKILL_ROOTS = ['.agents/skills', '.claude/skills', '.github/skills'];

function installedSkillRoots(project) {
  return PROJECT_SKILL_ROOTS.filter((root) => project.exists(`${root}/${SKILL}/SKILL.md`));
}

describe('acu init：平台映射、去重与全局安装', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  it('--agent all 覆盖 .agents、.claude 与 .github 三个目录，共享目录只写一次', () => {
    const result = project.run(['init', '--agent', 'all', '--yes']);

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    assert.equal(result.stderr, '');
    assert.deepEqual(installedSkillRoots(project), [
      '.agents/skills',
      '.claude/skills',
      '.github/skills',
    ]);
    for (const root of PROJECT_SKILL_ROOTS) {
      for (const skill of PACKAGE_SKILLS) {
        assert.equal(project.exists(`${root}/${skill}/SKILL.md`), true, `${root} 应包含 ${skill}`);
      }
    }

    const targetLines = result.stdout
      .split(/\r?\n/)
      .filter((line) => line.trimStart().startsWith('- '));
    const sharedLines = targetLines.filter((line) => line.includes('.agents/skills'));
    assert.equal(sharedLines.length, 1, '共享的 .agents/skills 只能报告并写入一次');
    assert.match(sharedLines[0], /dsh、codex、cursor、gemini-cli、opencode/);
    assert.equal(
      targetLines.filter((line) => line.includes('.claude/skills')).length,
      1,
      'Claude Code 目录只报告一次',
    );
    assert.equal(
      targetLines.filter((line) => line.includes('.github/skills')).length,
      1,
      'GitHub Copilot 目录只报告一次',
    );
  });

  it('七个平台各自映射到设计的项目级目录，不落到其它平台目录', () => {
    for (const [agent, directory] of PROJECT_MAPPING) {
      const temp = createTempProject();
      try {
        const result = temp.run(['init', '--agent', agent, '--yes']);
        assert.equal(result.status, 0, `${agent}：${result.stderr}`);
        assert.equal(
          temp.exists(`${directory}/${SKILL}/SKILL.md`),
          true,
          `${agent} 应安装到 ${directory}`,
        );
        assert.deepEqual(installedSkillRoots(temp), [directory], `${agent} 不应写入其它目录`);
      } finally {
        temp.cleanup();
      }
    }
  });

  it('--agent 可以重复指定或使用 --agent=<id>，并合并共享目录', () => {
    const result = project.run([
      'init',
      '--agent',
      'dsh',
      '--agent=claude-code',
      '--agent',
      'codex',
      '--yes',
    ]);

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    assert.deepEqual(installedSkillRoots(project), ['.agents/skills', '.claude/skills']);
    assert.equal(project.exists('.github/skills'), false, '未选择的平台目录不应创建');
  });

  it('--agent claude-code --global 把技能装到临时主目录的 .claude/skills，而不是项目目录', () => {
    const result = project.run(['init', '--agent', 'claude-code', '--global', '--yes'], {
      home: 'home',
    });

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    assert.equal(result.stderr, '');
    for (const skill of PACKAGE_SKILLS) {
      assert.equal(
        project.exists(`home/.claude/skills/${skill}/SKILL.md`),
        true,
        `应把 ${skill} 安装到用户主目录`,
      );
    }
    assert.equal(existsSync(join(project.root, '.claude')), false, '全局安装不应写入项目目录');
    assert.equal(project.exists('.agents/skills'), false, '未选择 dsh 时不应写入共享目录');
    assert.equal(project.exists('acu'), false, '全局安装不应在当前目录创建 ACU 数据目录');
    assert.equal(project.exists('AGENTS.md'), false, '全局安装不应在当前目录创建入口指引');
    assert.match(result.stdout, /~\/\.claude\/skills/, '应报告用户级安装位置');
  });

  it('--global --agent all 写入用户级三组目录：.agents、.claude 与 .copilot', () => {
    const result = project.run(['init', '--agent', 'all', '--global', '--yes'], { home: 'home' });

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    for (const root of ['.agents/skills', '.claude/skills', '.copilot/skills']) {
      for (const skill of PACKAGE_SKILLS) {
        assert.equal(
          project.exists(`home/${root}/${skill}/SKILL.md`),
          true,
          `全局安装应包含 home/${root}/${skill}`,
        );
      }
    }
    assert.equal(project.exists('home/.github/skills'), false, '全局安装不得误用项目级 .github 映射');
    assert.equal(project.exists('home/.copilot/skills'), true, 'GitHub Copilot 用户级目录应为 .copilot/skills');
    const stdoutLines = result.stdout.split(/\r?\n/);
    assert.equal(
      stdoutLines.filter((line) => line.includes('~/.copilot/skills')).length,
      1,
      '用户级 .copilot/skills 只应报告一次',
    );
    assert.equal(project.exists('.agents'), false);
    assert.equal(project.exists('acu'), false);
  });
});
