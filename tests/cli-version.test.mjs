import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createTempProject, REPOSITORY_ROOT } from './support/temp-project.mjs';

const manifest = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'package.json'), 'utf8'));

describe('acu --version', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  it('输出 npm 包版本号并以 0 退出，且不写任何文件', () => {
    const before = project.snapshot();

    const result = project.run(['--version']);

    assert.equal(result.stdout.trim(), manifest.version);
    assert.equal(result.stderr, '');
    assert.equal(result.status, 0);
    assert.deepEqual(project.snapshot(), before);
  });
});
