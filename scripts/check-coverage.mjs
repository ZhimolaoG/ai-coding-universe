// 覆盖率门禁：默认 100%。统计范围是本次新增的行为契约核心模块；
// 其它模块仍由 c8 报告展示，但不作为本次变更的 100% 门槛范围。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_COVERAGE_SCOPE = ['src/core/spec.ts'];
export const DEFAULT_COVERAGE_MINIMUM = 100;
const METRICS = ['statements', 'branches', 'functions', 'lines'];

/**
 * 对 c8 coverage-summary.json 的对象检查指定范围的四个指标。
 * 返回失败说明列表；空数组表示通过。
 */
export function evaluateCoverage(
  summary,
  {
    scope = DEFAULT_COVERAGE_SCOPE,
    minimum = DEFAULT_COVERAGE_MINIMUM,
  } = {},
) {
  if (!Number.isFinite(minimum) || minimum < 0 || minimum > 100) {
    return ['覆盖率门槛必须是 0 到 100 之间的数字。'];
  }
  if (summary === null || typeof summary !== 'object' || Array.isArray(summary)) {
    return ['覆盖率摘要必须是对象。'];
  }
  const failures = [];
  for (const relativePath of scope) {
    const normalized = relativePath.split('\\').join('/');
    const entry = Object.entries(summary).find(([file]) => {
      const normalizedFile = file.split('\\').join('/');
      return normalizedFile === normalized || normalizedFile.endsWith(`/${normalized}`);
    });
    if (entry === undefined) {
      failures.push(`覆盖率摘要缺少范围文件：${relativePath}`);
      continue;
    }
    const data = entry[1];
    for (const metric of METRICS) {
      const actual = data?.[metric]?.pct;
      if (typeof actual !== 'number' || actual < minimum) {
        failures.push(
          `${relativePath} 的 ${metric} 覆盖率为 ${String(actual)}%，未达到门槛 ${minimum}%。`,
        );
      }
    }
  }
  return failures;
}

function main() {
  const minimum = Number(process.env.ACU_COVERAGE_MIN ?? String(DEFAULT_COVERAGE_MINIMUM));
  const summaryPath = join(process.cwd(), 'coverage', 'coverage-summary.json');
  let summary;
  try {
    summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
  } catch (error) {
    process.stderr.write(
      `无法读取覆盖率摘要 ${summaryPath}：${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  }
  const failures = evaluateCoverage(summary, { minimum });
  if (failures.length > 0) {
    for (const failure of failures) process.stderr.write(`${failure}\n`);
    process.stderr.write(
      `覆盖率门禁失败。统计范围：${DEFAULT_COVERAGE_SCOPE.join('、')}；覆盖率默认门槛 100%，可用 ACU_COVERAGE_MIN 显式指定目标（须在结果与任务摘要中说明原因）。\n`,
    );
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    `覆盖率门禁通过：${DEFAULT_COVERAGE_SCOPE.join('、')} 的语句、分支、函数、行覆盖率均 ≥ ${minimum}%。\n`,
  );
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
