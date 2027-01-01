import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { evaluateCoverage } from '../scripts/check-coverage.mjs';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const at = (path) => readFileSync(join(REPOSITORY_ROOT, path), 'utf8');
const perfect = { statements: { pct: 100 }, branches: { pct: 100 }, functions: { pct: 100 }, lines: { pct: 100 } };

describe('测试质量门禁契约', () => {
  it('覆盖率门禁默认要求四个指标都为 100%，缺少文件或低于门槛都会失败', () => {
    assert.deepEqual(evaluateCoverage({ 'E:\\repo\\src\\core\\spec.ts': perfect }), []);
    const below = evaluateCoverage({
      '/repo/src/core/spec.ts': { ...perfect, branches: { pct: 99.99 } },
    });
    assert.equal(below.length, 1);
    assert.match(below[0], /branches.*99\.99%.*100%/u);
    assert.match(evaluateCoverage({})[0], /缺少范围文件.*src\/core\/spec\.ts/u);
    assert.match(evaluateCoverage(null)[0], /摘要必须是对象/u);
    assert.match(evaluateCoverage({ 'src/core/spec.ts': perfect }, { minimum: 101 })[0], /0 到 100/u);
    assert.deepEqual(
      evaluateCoverage(
        { '/repo/src/core/spec.ts': { ...perfect, lines: { pct: 99 } } },
        { minimum: 99 },
      ),
      [],
      '显式指定更低门槛时按指定值检查',
    );
  });

  it('仓库配置真实接入覆盖率（默认 100%）与 Stryker 变异测试（独立范围与门槛）', () => {
    const manifest = JSON.parse(at('package.json'));
    assert.match(manifest.scripts['test:coverage'], /coverage:check/u);
    assert.match(manifest.scripts['coverage:check'], /scripts\/check-coverage\.mjs/u);
    assert.equal(manifest.scripts['test:mutation'], 'stryker run');
    assert.match(manifest.scripts.ci, /test:coverage/u);
    assert.match(manifest.scripts.ci, /test:mutation/u);
    assert.ok(manifest.devDependencies.c8);
    assert.ok(manifest.devDependencies['@stryker-mutator/core']);

    const mutation = JSON.parse(at('stryker.config.json'));
    assert.deepEqual(mutation.mutate, ['src/core/spec.ts']);
    assert.equal(mutation.testRunner, 'command');
    assert.equal(mutation.commandRunner.command, 'node tests/archive-core.test.mjs');
    assert.equal(mutation.thresholds.break, 99);
    assert.equal(mutation.reporters.includes('json'), true);

    const ci = at('.github/workflows/ci.yml');
    assert.match(ci, /npm run test:coverage/u);
    assert.match(ci, /npm run test:mutation/u);
    const parallel = at('scripts/ci-parallel.mjs');
    assert.match(parallel, /coverage:check/u);
    assert.match(parallel, /test:mutation/u);
  });

  it('测试策略文档记录覆盖率范围、变异得分、存活变异体结论与运行命令', () => {
    const policy = at('docs/testing.md');
    for (const phrase of [
      '默认门槛：100%',
      'src/core/spec.ts',
      'npm run test:mutation',
      '变异得分',
      '99.17%',
      '存活变异体',
      '边界语义等价',
      'ACU_COVERAGE_MIN',
    ]) {
      assert.ok(policy.includes(phrase), `测试策略应包含「${phrase}」`);
    }
    const readme = at('README.md');
    assert.match(readme, /npm run test:coverage/u);
    assert.match(readme, /npm run test:mutation/u);
    assert.match(readme, /覆盖率默认 100%/u);
  });
});
