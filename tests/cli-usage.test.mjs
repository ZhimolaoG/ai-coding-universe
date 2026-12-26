import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const COMMAND_NAMES = ['init', 'update', 'validate', 'status', 'verification', 'verify', 'archive'];

describe('未知命令与用法错误', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createTempProject();
    // 夹具里放一些已有的项目文件，任何写操作都会在快照对比中暴露。
    project.write('package.json', '{"name":"demo-project","version":"1.0.0"}\n');
    project.write('README.md', '# 示例项目\n');
    project.write('acu/config.yaml', 'version: 1\n');
  });

  afterEach(() => {
    project.cleanup();
  });

  it('未知子命令：中文提示、列出可用命令、退出码 2 且不写任何文件', () => {
    const before = project.snapshot();

    const result = project.run(['frobnicate']);

    assert.equal(result.status, 2);
    assert.equal(result.stdout, '', '错误只写标准错误');
    assert.match(result.stderr, /[\u4e00-\u9fff]/u, '错误提示必须是中文');
    assert.match(result.stderr, /未知命令/);
    assert.match(result.stderr, /frobnicate/);
    for (const name of COMMAND_NAMES) {
      assert.ok(result.stderr.includes(name), `错误提示应列出可用命令 ${name}`);
    }
    assert.match(result.stderr, /acu --help/, '错误提示应告诉用户如何获取帮助');
    assert.deepEqual(project.snapshot(), before, '未知命令不得修改任何文件');
  });

  it('未知选项：中文提示并以 2 退出', () => {
    const before = project.snapshot();

    const result = project.run(['--frobnicate']);

    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /[\u4e00-\u9fff]/u);
    assert.match(result.stderr, /未知选项/);
    assert.match(result.stderr, /--frobnicate/);
    assert.match(result.stderr, /acu --help/);
    assert.deepEqual(project.snapshot(), before);
  });

  it('缺少子命令：中文用法提示并以 2 退出', () => {
    const before = project.snapshot();

    const result = project.run([]);

    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /[\u4e00-\u9fff]/u);
    assert.match(result.stderr, /缺少子命令/);
    assert.match(result.stderr, /acu --help/);
    assert.deepEqual(project.snapshot(), before);
  });

  it('--help、help、--version 带多余参数时属于用法错误', () => {
    for (const args of [
      ['--help', 'extra'],
      ['help', 'extra'],
      ['--version', 'extra'],
    ]) {
      const before = project.snapshot();
      const result = project.run(args);

      assert.equal(result.status, 2, `参数 ${args.join(' ')} 应返回用法错误退出码`);
      assert.equal(result.stdout, '', `参数 ${args.join(' ')} 不应把帮助或版本写到标准输出`);
      assert.match(result.stderr, /[\u4e00-\u9fff]/u);
      assert.match(result.stderr, /额外参数/, '应说明是参数用法错误');
      assert.match(result.stderr, /acu --help/);
      assert.deepEqual(project.snapshot(), before);
    }
  });

  it('错误提示在已有 stdin 输入的非交互环境中也不会等待输入', () => {
    const result = project.run(['frobnicate'], { input: '不应被读取\n', timeoutMs: 10_000 });

    assert.equal(result.status, 2);
    assert.match(result.stderr, /未知命令/);
  });
});
