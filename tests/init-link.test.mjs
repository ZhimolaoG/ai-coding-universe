import assert from 'node:assert/strict';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createTempProject, REPOSITORY_ROOT } from './support/temp-project.mjs';

describe('acu init：默认复制与 --link', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  it('--copy 显式使用复制：技能是真实目录与文件，不依赖符号链接', () => {
    const result = project.run(['init', '--agent', 'dsh', '--copy', '--yes']);

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    const target = project.path('.agents/skills/acu-init');
    assert.equal(lstatSync(target).isSymbolicLink(), false);
    assert.equal(lstatSync(target).isDirectory(), true);
    assert.equal(
      readFileSync(join(target, 'SKILL.md'), 'utf8'),
      readFileSync(join(REPOSITORY_ROOT, 'skills', 'acu-init', 'SKILL.md'), 'utf8'),
    );
  });

  it('--link 尝试为每个技能创建指向包内目录的链接，重复运行保持幂等', () => {
    const first = project.run(['init', '--agent', 'dsh', '--link', '--yes']);
    assert.equal(first.status, 0, `stdout：${first.stdout}\nstderr：${first.stderr}`);

    const target = project.path('.agents/skills/acu-init');
    const source = realpathSync(join(REPOSITORY_ROOT, 'skills', 'acu-init'));
    const stat = lstatSync(target);
    if (stat.isSymbolicLink()) {
      assert.equal(realpathSync(target), source, '链接应指向当前包内对应技能目录');
    } else if (process.platform === 'win32') {
      // Windows 不要求管理员权限或符号链接：创建失败时允许回退为复制，但必须如实提示。
      assert.equal(stat.isDirectory(), true, 'Windows 回退后应是真实的技能目录');
      assert.match(first.stdout, /符号链接/, '回退为复制时应提示符号链接不可用');
    } else {
      assert.fail('POSIX 上 --link 应创建符号链接');
    }
    assert.equal(
      readFileSync(join(target, 'SKILL.md'), 'utf8'),
      readFileSync(join(REPOSITORY_ROOT, 'skills', 'acu-init', 'SKILL.md'), 'utf8'),
    );

    const before = project.snapshot();
    const second = project.run(['init', '--agent', 'dsh', '--link', '--yes']);
    assert.equal(second.status, 0, `stdout：${second.stdout}\nstderr：${second.stderr}`);
    assert.deepEqual(project.snapshot(), before, '重复 --link 安装应幂等');
  });
});
