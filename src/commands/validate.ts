import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { validateConfigText, type ConfigIssue } from '../core/config.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { usageError } from '../usage.js';

interface ValidateOptions {
  readonly json: boolean;
}

type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

const CONFIG_FILE = 'acu/config.yaml';

function parseValidateArgs(argv: readonly string[]): ParseResult<ValidateOptions> {
  let json = false;
  for (const argument of argv) {
    if (argument === '--json') {
      json = true;
    } else if (argument.startsWith('-')) {
      return { ok: false, message: `未知选项：${argument}。` };
    } else {
      return { ok: false, message: `validate 不接受位置参数：${argument}。` };
    }
  }
  return { ok: true, value: { json } };
}

function readConfigIssues(cwd: string): ConfigIssue[] {
  const configPath = join(cwd, 'acu', 'config.yaml');
  if (!existsSync(configPath)) {
    return [
      {
        code: 'config.missing',
        file: CONFIG_FILE,
        message: '未找到 ACU 项目配置 acu/config.yaml；请先在 Agent 中运行 /acu-init 生成。',
      },
    ];
  }

  let isFile = false;
  try {
    isFile = statSync(configPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return [
      {
        code: 'config.unreadable',
        file: CONFIG_FILE,
        message: '无法读取 acu/config.yaml：它必须是可读的普通文件。',
      },
    ];
  }

  try {
    return validateConfigText(readFileSync(configPath, 'utf8'), CONFIG_FILE);
  } catch {
    return [
      {
        code: 'config.unreadable',
        file: CONFIG_FILE,
        message: '无法读取 acu/config.yaml：它必须是可读的普通文件。',
      },
    ];
  }
}

function formatIssue(issue: ConfigIssue): string {
  const location = issue.line === undefined ? issue.file : `${issue.file}:${issue.line}`;
  return `  ${location} [${issue.code}] ${issue.message}`;
}

export function runValidate(argv: readonly string[], io: CliIo, runtime: CliRuntime): number {
  const parsed = parseValidateArgs(argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message);
  }
  const options = parsed.value;
  const issues = readConfigIssues(runtime.cwd);

  if (options.json) {
    io.out(`${JSON.stringify({ version: 1, ok: issues.length === 0, issues }, null, 2)}\n`);
    return issues.length === 0 ? 0 : 1;
  }

  if (issues.length === 0) {
    io.out('校验通过：acu/config.yaml 结构合法。\n');
    return 0;
  }

  io.err(`校验失败：发现 ${issues.length} 个问题。\n`);
  for (const issue of issues) {
    io.err(`${formatIssue(issue)}\n`);
  }
  return 1;
}
