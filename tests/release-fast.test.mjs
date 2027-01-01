import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

describe('快速发布工具', () => {
  it('帮助命令无需 GitHub 凭据即可运行，并列出版本与标题参数', () => {
    const env = { ...process.env };
    delete env.GH_TOKEN;
    const capture = mkdtempSync(join(tmpdir(), 'acu-release-help-'));
    const stdoutPath = join(capture, 'stdout.txt');
    const stderrPath = join(capture, 'stderr.txt');
    const outFd = openSync(stdoutPath, 'w');
    const errFd = openSync(stderrPath, 'w');
    let result;
    try {
      result = spawnSync(process.execPath, [join(REPOSITORY_ROOT, 'scripts', 'release.mjs'), '--help'], {
        cwd: REPOSITORY_ROOT,
        env,
        stdio: ['ignore', outFd, errFd],
        windowsHide: true,
      });
    } finally {
      closeSync(outFd);
      closeSync(errFd);
    }
    const stdout = readFileSync(stdoutPath, 'utf8');
    const stderr = readFileSync(stderrPath, 'utf8');
    rmSync(capture, { recursive: true, force: true });
    assert.equal(result.status, 0, stderr);
    assert.match(stdout, /--version X\.Y\.Z/u);
    assert.match(stdout, /--title/u);
    assert.equal(stderr, '');
  });

  it('本地快速预检脚本存在，并保留完整检查项', () => {
    const manifest = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'package.json'), 'utf8'));
    assert.equal(manifest.scripts?.['ci:parallel'], 'node scripts/ci-parallel.mjs');
    const source = readFileSync(join(REPOSITORY_ROOT, 'scripts', 'ci-parallel.mjs'), 'utf8');
    for (const script of [
      'check:skills',
      'typecheck',
      'lint',
      'coverage:check',
      'test:mutation',
      'docs:build',
      'check:docs-links',
      'check:pack',
    ]) {
      assert.ok(source.includes(`'${script}'`), `快速预检应包含 ${script}`);
    }
    assert.ok(source.includes("['tests', process.execPath, ['tests/run.mjs']]"), '测试应复用已构建的 dist，避免再次运行 pretest 构建');
  });

  it('发布执行器用并发对象上传替代逐提交串行，并且不使用 force push', () => {
    const script = join(REPOSITORY_ROOT, 'scripts', 'release.mjs');
    assert.ok(existsSync(script));
    const source = readFileSync(script, 'utf8');
    assert.match(source, /Math\.min\(8, queue\.length\)/u, 'Git blob 上传应使用有界并发');
    assert.match(source, /ci:parallel/u, '发布前应调用一次本地并行预检');
    assert.match(source, /merge_method:\s*'merge'/u, 'PR 应使用 merge commit');
    assert.doesNotMatch(source, /force['"`]?\s*[:=]?\s*true|--force/u, '发布工具不得 force push');
  });
});
