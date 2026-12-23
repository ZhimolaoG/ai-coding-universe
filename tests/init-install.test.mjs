import assert from 'node:assert/strict';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createTempProject, REPOSITORY_ROOT } from './support/temp-project.mjs';

/** 包内 skills/ 下全部 acu-* 技能；安装器应动态安装这些技能，而不是写死某一个。 */
const PACKAGE_SKILLS = readdirSync(join(REPOSITORY_ROOT, 'skills'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name.startsWith('acu-'))
  .map((entry) => entry.name)
  .sort();

describe('acu init：安装技能与创建项目骨架', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  it('在空目录运行 init --agent dsh --yes：复制全部 acu-* 技能、创建数据骨架、写入受管区块并提示 /acu-init', () => {
    const result = project.run(['init', '--agent', 'dsh', '--yes']);

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    assert.equal(result.stderr, '');
    assert.ok(PACKAGE_SKILLS.includes('acu-init'), '包内应至少有 acu-init 技能');

    for (const skill of PACKAGE_SKILLS) {
      const installed = join(project.root, '.agents', 'skills', skill, 'SKILL.md');
      assert.ok(existsSync(installed), `应把包内技能 ${skill} 安装到 .agents/skills`);
      assert.equal(
        readFileSync(installed, 'utf8'),
        readFileSync(join(REPOSITORY_ROOT, 'skills', skill, 'SKILL.md'), 'utf8'),
        `${skill} 的 SKILL.md 应与包内版本一致`,
      );
    }
    assert.equal(
      existsSync(join(project.root, '.agents', 'skills', 'acu-init', 'references', 'config-template.md')),
      true,
      '技能目录内的参考文件也应随技能一起安装',
    );

    for (const directory of ['acu/specs', 'acu/changes', 'acu/archive']) {
      assert.equal(existsSync(project.path(directory)), true, `应创建 ${directory}`);
      assert.equal(existsSync(project.path(`${directory}/.gitkeep`)), true, `空目录 ${directory} 应以 .gitkeep 保留`);
    }
    assert.equal(existsSync(project.path('acu/config.yaml')), false, 'init 不应生成项目配置');
    assert.equal(existsSync(project.path('acu/constitution.md')), false, 'init 不应生成项目原则');

    const agents = project.read('AGENTS.md');
    assert.match(agents, /<!-- acu-workflow:start -->\n[\s\S]*\n<!-- acu-workflow:end -->/);
    assert.equal(existsSync(project.path('CLAUDE.md')), false, '未选择 Claude Code 且 CLAUDE.md 不存在时不应创建它');

    assert.match(result.stdout, /\/acu-init/, '应提示下一步运行 /acu-init');
    assert.match(result.stdout, /dsh/, '应告知已安装的平台');
    assert.match(result.stdout, /\.agents\/skills/, '应告知安装位置');

    const stat = lstatSync(project.path('.agents/skills/acu-init'));
    assert.equal(stat.isSymbolicLink(), false, '默认应复制而不是创建符号链接');
    assert.equal(stat.isDirectory(), true);
  });
});
