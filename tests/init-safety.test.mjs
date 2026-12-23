import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createTempProject, REPOSITORY_ROOT } from './support/temp-project.mjs';

const START = '<!-- acu-workflow:start -->';
const END = '<!-- acu-workflow:end -->';
const PACKAGE_INIT_SKILL = join(REPOSITORY_ROOT, 'skills', 'acu-init', 'SKILL.md');

function occurrences(text, needle) {
  return text.split(needle).length - 1;
}

describe('acu init：受管内容、幂等与冲突保护', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  it('已有 AGENTS.md 的正文逐字节保留，受管区块追加在末尾；已存在的 CLAUDE.md 同样管理', () => {
    const originalAgents = '# 我的项目\n\n这是项目说明，不能被改写。\n\n最后一行没有换行符';
    const originalClaude = '# Claude 指南\r\n\r\n保留 Windows 换行和正文。\r\n';
    project.write('AGENTS.md', originalAgents);
    project.write('CLAUDE.md', originalClaude);

    const result = project.run(['init', '--agent', 'dsh', '--yes']);

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    const agents = project.read('AGENTS.md');
    assert.ok(agents.startsWith(originalAgents), 'AGENTS.md 原有正文必须逐字节保留在前');
    assert.equal(occurrences(agents, START), 1);
    assert.equal(occurrences(agents, END), 1);
    assert.ok(agents.indexOf(START) > originalAgents.length - 1, '新区块应位于正文之后');

    const claude = project.read('CLAUDE.md');
    assert.ok(claude.startsWith(originalClaude), '已有 CLAUDE.md 的正文必须逐字节保留');
    assert.equal(occurrences(claude, START), 1);
    assert.equal(occurrences(claude, END), 1);
    assert.equal(claude.replace(originalClaude, '').includes('## ACU 工作流'), true);
  });

  it('选择 Claude Code 时即使 CLAUDE.md 不存在也会创建同样受管区块', () => {
    const result = project.run(['init', '--agent', 'claude-code', '--yes']);

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    assert.equal(project.exists('AGENTS.md'), true);
    assert.equal(project.exists('CLAUDE.md'), true);
    for (const file of ['AGENTS.md', 'CLAUDE.md']) {
      const text = project.read(file);
      assert.equal(occurrences(text, START), 1, `${file} 应有一份开始标记`);
      assert.equal(occurrences(text, END), 1, `${file} 应有一份结束标记`);
      assert.match(text, /\/acu-init/);
    }
    assert.equal(project.exists('.claude/skills/acu-init/SKILL.md'), true);
  });

  it('重复运行 init 幂等：区块不重复，技能内容保持正常，已写入的用户数据逐字节不变', () => {
    assert.equal(project.run(['init', '--agent', 'dsh', '--yes']).status, 0);

    project.write('acu/config.yaml', 'version: 1\nlanguage: zh-CN\nproject:\n  name: keep\n  summary: keep\n');
    project.write('acu/constitution.md', '# 项目原则\n\n保留我。\n');
    project.write('acu/specs/auth/spec.md', '# 认证 规范增量\n');
    project.write('acu/changes/demo-change/proposal.md', '# 演示提案\n\n保留我。\n');
    project.write('acu/archive/old-change/proposal.md', '# 旧提案\n');
    project.write('README.md', '# 用户 README\n');
    const originalAgents = project.read('AGENTS.md');
    const before = project.snapshot();

    const second = project.run(['init', '--agent', 'dsh', '--yes']);
    assert.equal(second.status, 0, `stdout：${second.stdout}\nstderr：${second.stderr}`);

    assert.deepEqual(project.snapshot(), before, '第二次 init 不应改动任何文件内容');
    assert.equal(project.read('AGENTS.md'), originalAgents);
    assert.equal(occurrences(project.read('AGENTS.md'), START), 1);
    assert.equal(project.read('acu/config.yaml').includes('name: keep'), true);
  });

  it('已存在的 ACU 管理技能会被刷新覆盖（篡改后的包内技能恢复为当前版本）', () => {
    assert.equal(project.run(['init', '--agent', 'dsh', '--yes']).status, 0);
    const installedSkill = '.agents/skills/acu-init/SKILL.md';
    project.write(installedSkill, '---\nname: acu-init\ndescription: 旧版本\n---\n\n旧内容\n');
    project.write('.agents/skills/acu-init/references/config-template.md', '旧模板\n');

    const result = project.run(['init', '--agent', 'dsh', '--yes']);

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    assert.equal(project.read(installedSkill), readFileSync(PACKAGE_INIT_SKILL, 'utf8'));
    assert.equal(
      project.read('.agents/skills/acu-init/references/config-template.md'),
      readFileSync(
        join(REPOSITORY_ROOT, 'skills', 'acu-init', 'references', 'config-template.md'),
        'utf8',
      ),
    );
  });

  it('非 ACU 管理的同名技能目录或文件：中文错误、退出 1，且一个字节都不写', () => {
    const cases = [
      {
        name: '同名目录里的 SKILL.md 声明的 name 不是 acu-*',
        setup(temp) {
          temp.write(
            '.agents/skills/acu-init/SKILL.md',
            '---\nname: my-own-skill\ndescription: 用户自己的技能\n---\n\n# 不归 ACU 管\n',
          );
          temp.write('.agents/skills/acu-init/notes.txt', '用户笔记\n');
        },
      },
      {
        name: '同名位置是普通文件',
        setup(temp) {
          temp.write('.agents/skills/acu-init', '用户自己的文件\n');
        },
      },
      {
        name: '同名目录缺少 SKILL.md',
        setup(temp) {
          temp.write('.agents/skills/acu-init/README.md', '不是技能目录\n');
        },
      },
    ];

    for (const testCase of cases) {
      const temp = createTempProject();
      try {
        testCase.setup(temp);
        temp.write('README.md', '# 保留\n');
        const before = temp.snapshot();

        const result = temp.run(['init', '--agent', 'dsh', '--yes']);

        assert.equal(result.status, 1, `${testCase.name}：应退出 1，实际 stderr：${result.stderr}`);
        assert.equal(result.stdout, '', `${testCase.name}：失败时不应报告安装成功`);
        assert.match(result.stderr, /[\u4e00-\u9fff]/u, `${testCase.name}：错误必须是中文`);
        assert.match(result.stderr, /acu-init/, '错误应指出冲突的技能');
        assert.deepEqual(temp.snapshot(), before, `${testCase.name}：不得修改任何文件`);
        assert.equal(temp.exists('AGENTS.md'), false, `${testCase.name}：不得写入入口指引`);
        assert.equal(temp.exists('acu'), false, `${testCase.name}：不得创建数据目录`);
      } finally {
        temp.cleanup();
      }
    }
  });

  it('AGENTS.md 的受管区块标记损坏时拒绝写入并保留原文件', () => {
    project.write(
      'AGENTS.md',
      '# 项目\n\n<!-- acu-workflow:start -->\n只有开始标记，没有结束标记。\n',
    );
    const before = project.snapshot();

    const result = project.run(['init', '--agent', 'dsh', '--yes']);

    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /[\u4e00-\u9fff]/u);
    assert.match(result.stderr, /AGENTS\.md/);
    assert.match(result.stderr, /标记/);
    assert.deepEqual(project.snapshot(), before);
  });

  it('受管区块可以原地更新：保留区块前后的正文，只替换标记之间的内容', () => {
    project.write(
      'AGENTS.md',
      '前言\n\n<!-- acu-workflow:start -->\n旧指引\n<!-- acu-workflow:end -->\n\n后记\n',
    );

    const result = project.run(['init', '--agent', 'dsh', '--yes']);

    assert.equal(result.status, 0, `stderr：${result.stderr}`);
    const text = project.read('AGENTS.md');
    assert.ok(text.startsWith('前言\n\n'), '区块前正文保留');
    assert.ok(text.endsWith('\n\n后记\n'), '区块后正文逐字节保留');
    assert.equal(text.includes('旧指引'), false, '旧受管内容应被替换');
    assert.equal(occurrences(text, START), 1);
    assert.equal(occurrences(text, END), 1);
    assert.ok(existsSync(project.path('AGENTS.md')));
  });
});
