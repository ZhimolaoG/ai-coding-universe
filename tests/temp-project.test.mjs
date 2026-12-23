import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createTempProject, REPOSITORY_ROOT } from './support/temp-project.mjs';

describe('临时项目目录测试夹具', () => {
  it('每次创建独立目录，可写入、读取、快照并清理', () => {
    const first = createTempProject();
    const second = createTempProject();
    try {
      assert.notEqual(first.root, second.root);

      first.write('acu/config.yaml', 'version: 1\n');
      first.write('nested/deep/note.md', '# 备注\n');
      assert.equal(first.read('acu/config.yaml'), 'version: 1\n');
      assert.equal(first.exists('acu/config.yaml'), true);
      assert.equal(first.exists('nested/deep/note.md'), true);
      assert.equal(second.exists('acu/config.yaml'), false, '夹具之间应互相隔离');

      const snapshot = first.snapshot();
      assert.equal(snapshot['acu/config.yaml'], 'version: 1\n');
      assert.equal(snapshot['nested/deep/note.md'], '# 备注\n');
      assert.equal(snapshot['nested/'], '<目录>');
      assert.throws(() => first.path('../escape.txt'), /临时项目/);

      first.cleanup();
      assert.equal(existsSync(first.root), false, 'cleanup 应删除临时目录');
    } finally {
      first.cleanup();
      second.cleanup();
    }
  });

  it('run 以临时项目为当前目录运行构建产物，并返回退出码与标准输出/标准错误', () => {
    const project = createTempProject();
    try {
      const manifest = JSON.parse(
        readFileSync(join(REPOSITORY_ROOT, 'package.json'), 'utf8'),
      );
      const result = project.run(['--version']);
      assert.equal(result.status, 0);
      assert.equal(result.stderr, '');
      assert.equal(result.stdout.trim(), manifest.version);

      project.write('sub/marker.txt', 'x');
      const nested = project.run(['--version'], { cwd: 'sub' });
      assert.equal(nested.status, 0);
      assert.equal(nested.stdout.trim(), manifest.version);

      const error = project.run(['frobnicate']);
      assert.equal(error.status, 2);
      assert.equal(error.stdout, '');
      assert.match(error.stderr, /未知命令/);
    } finally {
      project.cleanup();
    }
  });
});
