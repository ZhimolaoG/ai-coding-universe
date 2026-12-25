import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const COMMAND_NAMES = [
  'init',
  'update',
  'validate',
  'status',
  'verification',
  'verify',
  'check-decision',
  'review-archive',
  'archive',
];

describe('acu --help', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  it('用中文列出全部子命令、用法与获取帮助的方法，并以 0 退出', () => {
    const before = project.snapshot();

    const result = project.run(['--help']);

    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /[\u4e00-\u9fff]/u, '帮助必须是中文');
    assert.match(result.stdout, /用法/, '帮助应说明用法');
    for (const name of COMMAND_NAMES) {
      assert.match(
        result.stdout,
        new RegExp(`^\\s+${name}\\s+[^\\n]*[\\u4e00-\\u9fff]`, 'm'),
        `帮助应列出子命令 ${name} 及其中文说明`,
      );
    }
    assert.match(result.stdout, /acu --help/, '帮助应说明如何获取帮助');
    assert.match(result.stdout, /acu --version/, '帮助应说明如何查看版本');
    assert.deepEqual(project.snapshot(), before, '帮助不得写任何文件');
  });

  it('acu help 与 acu --help 输出相同内容', () => {
    const flagResult = project.run(['--help']);
    const helpResult = project.run(['help']);

    assert.equal(helpResult.status, 0);
    assert.equal(helpResult.stderr, '');
    assert.equal(helpResult.stdout, flagResult.stdout);
  });
});
