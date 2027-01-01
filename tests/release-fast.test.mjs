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
    assert.ok(
      source.includes("await run('tests', process.execPath, ['tests/run.mjs']);"),
      '测试应复用已构建的 dist，避免再次运行 pretest 构建',
    );
  });

  it('测试与覆盖率顺序执行，避免打包验收重建 dist 时干扰另一路完整测试', () => {
    const source = readFileSync(join(REPOSITORY_ROOT, 'scripts', 'ci-parallel.mjs'), 'utf8');
    const parallelStart = source.indexOf('await parallel([');
    const parallelEnd = source.indexOf(']);', parallelStart);
    assert.ok(parallelStart >= 0 && parallelEnd > parallelStart, '应保留并行检查阶段');
    const firstGroup = source.slice(parallelStart, parallelEnd + 3);
    assert.ok(
      !firstGroup.includes("['tests'") && !firstGroup.includes("'coverage:check'"),
      '完整测试与覆盖率检查不得放进同一并行阶段',
    );
    const testsIndex = source.indexOf("await run('tests', process.execPath, ['tests/run.mjs']);");
    const coverageIndex = source.indexOf("await run('coverage', process.execPath, [npmCli, 'run', 'coverage:check']);");
    assert.ok(testsIndex >= 0, '应保留完整测试步骤');
    assert.ok(coverageIndex > testsIndex, '覆盖率检查应在完整测试之后顺序运行');
  });

  it('需要 esbuild 子进程写 bundle 的测试夹具使用仓库工作区临时目录', () => {
    for (const file of [
      'tests/archive-core.test.mjs',
      'tests/validate-review.test.mjs',
      'tests/validate-tasks.test.mjs',
    ]) {
      const source = readFileSync(join(REPOSITORY_ROOT, file), 'utf8');
      assert.ok(
        source.includes("mkdtempSync(join(REPOSITORY_ROOT, '.tmp-core-module-'))"),
        `${file} 应把 esbuild bundle 输出放在工作区临时目录`,
      );
      assert.ok(
        !source.includes("join(tmpdir(), 'acu-core-module-')"),
        `${file} 不应让 esbuild 子进程写入受限的系统临时目录`,
      );
    }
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
