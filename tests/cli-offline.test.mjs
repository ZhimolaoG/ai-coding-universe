import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  createTempProject,
  FORBID_NETWORK_PRELOAD,
} from './support/temp-project.mjs';

describe('从构建产物离线运行', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  it('禁止一切网络访问时，帮助、版本与用法错误仍按预期工作且不报网络错误', () => {
    const cases = [
      { args: ['--help'], expectedStatus: 0 },
      { args: ['--version'], expectedStatus: 0 },
      { args: ['frobnicate'], expectedStatus: 2 },
    ];

    for (const { args, expectedStatus } of cases) {
      const result = project.run(args, {
        nodeArgs: ['--import', FORBID_NETWORK_PRELOAD],
        timeoutMs: 10_000,
      });

      assert.equal(
        result.status,
        expectedStatus,
        `acu ${args.join(' ')} 在禁止网络时应返回 ${expectedStatus}，实际 stderr：${result.stderr}`,
      );
      assert.doesNotMatch(
        result.stderr,
        /禁止访问网络/,
        `acu ${args.join(' ')} 不应尝试网络访问`,
      );
    }
  });

  it('离线运行时未知命令同样不写任何文件', () => {
    project.write('keep.txt', '原始内容\n');
    const before = project.snapshot();

    const result = project.run(['frobnicate'], {
      nodeArgs: ['--import', FORBID_NETWORK_PRELOAD],
      timeoutMs: 10_000,
    });

    assert.equal(result.status, 2);
    assert.match(result.stderr, /未知命令/);
    assert.deepEqual(project.snapshot(), before);
  });
});
