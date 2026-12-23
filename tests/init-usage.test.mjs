import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

describe('acu init / update 的参数用法错误', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createTempProject();
    project.write('README.md', '# 保留\n');
  });

  afterEach(() => {
    project.cleanup();
  });

  it('非交互环境没有 --agent：中文用法错误、退出 2、不等待输入且不写任何文件', () => {
    for (const args of [['init'], ['init', '--yes'], ['init', '--global', '--yes']]) {
      const before = project.snapshot();
      const result = project.run(args, { input: '不应被读取\n', timeoutMs: 10_000 });

      assert.equal(result.status, 2, `参数 ${args.join(' ')} 应退出 2`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /[\u4e00-\u9fff]/u);
      assert.match(result.stderr, /--agent/);
      assert.match(result.stderr, /非交互|--agent all/, '应说明如何提供平台');
      assert.match(result.stderr, /acu --help/);
      assert.deepEqual(project.snapshot(), before, '参数错误不得写任何文件');
    }
  });

  it('未知平台、缺少 --agent 值、未知选项与多余位置参数都退出 2 且不写文件', () => {
    const before = project.snapshot();
    const cases = [
      { args: ['init', '--agent', 'unknown-agent', '--yes'], expects: /未知平台/ },
      { args: ['init', '--agent', 'all,unknown-agent', '--yes'], expects: /未知平台/ },
      { args: ['init', '--agent'], expects: /缺少平台标识/ },
      { args: ['init', '--agent', '--yes'], expects: /缺少平台标识/ },
      { args: ['init', '--agent='], expects: /缺少平台标识/ },
      { args: ['init', '--agent', 'dsh', '--force', '--yes'], expects: /未知选项/ },
      { args: ['init', '--agent', 'dsh', 'extra', '--yes'], expects: /位置参数/ },
      { args: ['update', '--agent', 'unknown-agent'], expects: /未知平台/ },
      { args: ['update', '--agent'], expects: /缺少平台标识/ },
      { args: ['update', '--yes'], expects: /未知选项/ },
      { args: ['update', 'extra'], expects: /位置参数/ },
    ];

    for (const { args, expects } of cases) {
      const result = project.run(args);
      assert.equal(result.status, 2, `参数 ${args.join(' ')} 应退出 2，stderr：${result.stderr}`);
      assert.equal(result.stdout, '', `参数 ${args.join(' ')} 不应写标准输出`);
      assert.match(result.stderr, /[\u4e00-\u9fff]/u);
      assert.match(result.stderr, expects);
      assert.match(result.stderr, /acu --help/);
    }
    assert.deepEqual(project.snapshot(), before, '所有用法错误都不得写任何文件');
  });

  it('非交互但有 --agent 时无需 --yes 也不会挂起，按复制方式正常安装', () => {
    const result = project.run(['init', '--agent', 'dsh'], {
      input: '不应被读取\n',
      timeoutMs: 15_000,
    });

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    assert.equal(project.exists('.agents/skills/acu-init/SKILL.md'), true);
    assert.match(result.stdout, /\/acu-init/);
  });

  it('--agent all 可以和其他选项任意顺序组合（--yes 放在最后或最前）', () => {
    const result = project.run(['init', '--yes', '--agent', 'all']);

    assert.equal(result.status, 0, `stderr：${result.stderr}`);
    assert.equal(project.exists('.agents/skills/acu-init/SKILL.md'), true);
    assert.equal(project.exists('.claude/skills/acu-init/SKILL.md'), true);
    assert.equal(project.exists('.github/skills/acu-init/SKILL.md'), true);
  });
});
