import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { validateConfigText, type ConfigIssue } from '../core/config.js';
import type { ValidationIssue } from '../core/issues.js';
import { isValidChangeId, validateProposalText } from '../core/proposal.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { usageError } from '../usage.js';

interface ValidateOptions {
  readonly json: boolean;
  readonly changeId?: string;
}

type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

const CONFIG_FILE = 'acu/config.yaml';

function parseValidateArgs(argv: readonly string[]): ParseResult<ValidateOptions> {
  let json = false;
  let changeId: string | undefined;
  let changeSeen = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    if (argument === '--json') {
      json = true;
    } else if (argument === '--change' || argument.startsWith('--change=')) {
      if (changeSeen) {
        return { ok: false, message: '--change 只能指定一次。' };
      }
      let value: string;
      if (argument === '--change') {
        const next = argv[index + 1];
        if (next === undefined || next.startsWith('-')) {
          return { ok: false, message: '--change 需要一个变更 ID，例如 --change add-login。' };
        }
        value = next;
        index += 1;
      } else {
        value = argument.slice('--change='.length);
      }
      value = value.trim();
      if (value.length === 0) {
        return { ok: false, message: '--change 需要一个变更 ID，例如 --change add-login。' };
      }
      changeSeen = true;
      changeId = value;
    } else if (argument.startsWith('-')) {
      return { ok: false, message: `未知选项：${argument}。` };
    } else {
      return { ok: false, message: `validate 不接受位置参数：${argument}。` };
    }
  }

  return { ok: true, value: changeId === undefined ? { json } : { json, changeId } };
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

/** 列出某个工作流目录下的直接子目录名（变更 ID），按名称排序。 */
function listChangeIds(directory: string): string[] {
  let names: string[];
  try {
    names = readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
  return names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function unreadableProposal(changeId: string, file: string): ValidationIssue {
  return {
    code: 'proposal.unreadable',
    file,
    message: `无法读取 ${file}：它必须是可读的普通文件。`,
    changeId,
  };
}

/** 读取一个活跃变更的 proposal.md 并返回该变更的全部提案问题。 */
function readProposalIssues(
  cwd: string,
  changeId: string,
  activeIds: readonly string[],
  archiveIds: readonly string[],
): ValidationIssue[] {
  const file = `acu/changes/${changeId}/proposal.md`;
  const proposalPath = join(cwd, 'acu', 'changes', changeId, 'proposal.md');

  if (!existsSync(proposalPath)) {
    return [
      {
        code: 'proposal.missing',
        file,
        message: `活跃变更 ${changeId} 缺少提案 ${file}；请先运行 /acu-discuss 生成提案。`,
        changeId,
      },
    ];
  }

  let isFile = false;
  try {
    isFile = statSync(proposalPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return [unreadableProposal(changeId, file)];
  }

  let text: string;
  try {
    text = readFileSync(proposalPath, 'utf8');
  } catch {
    return [unreadableProposal(changeId, file)];
  }

  return validateProposalText(text, {
    file,
    directoryId: changeId,
    activeIds,
    archiveIds,
  }).map((issue) => ({ ...issue, changeId }));
}

function formatIssue(issue: ValidationIssue): string {
  const location = issue.line === undefined ? issue.file : `${issue.file}:${issue.line}`;
  const scope = issue.changeId === undefined ? '' : `[变更 ${issue.changeId}] `;
  return `  ${scope}${location} [${issue.code}] ${issue.message}`;
}

export function runValidate(argv: readonly string[], io: CliIo, runtime: CliRuntime): number {
  const parsed = parseValidateArgs(argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message);
  }
  const options = parsed.value;
  const cwd = runtime.cwd;
  const issues: ValidationIssue[] = [...readConfigIssues(cwd)];

  const activeIds = listChangeIds(join(cwd, 'acu', 'changes'));
  const archiveIds = listChangeIds(join(cwd, 'acu', 'archive'));

  let targetIds: string[];
  if (options.changeId === undefined) {
    targetIds = activeIds;
  } else if (!isValidChangeId(options.changeId)) {
    issues.push({
      code: 'change.invalid-id',
      file: `acu/changes/${options.changeId}`,
      message: `无效的变更 ID「${options.changeId}」：必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
      changeId: options.changeId,
    });
    targetIds = [];
  } else if (!activeIds.includes(options.changeId)) {
    issues.push({
      code: 'change.not-found',
      file: `acu/changes/${options.changeId}`,
      message: `未找到活跃变更「${options.changeId}」。请检查 acu/changes/ 下的变更目录；已归档的变更不在校验范围内。`,
      changeId: options.changeId,
    });
    targetIds = [];
  } else {
    targetIds = [options.changeId];
  }

  for (const id of targetIds) {
    issues.push(...readProposalIssues(cwd, id, activeIds, archiveIds));
  }

  if (options.json) {
    io.out(`${JSON.stringify({ version: 1, ok: issues.length === 0, issues }, null, 2)}\n`);
    return issues.length === 0 ? 0 : 1;
  }

  if (issues.length === 0) {
    const changeNote =
      targetIds.length === 0
        ? '未发现活跃变更。'
        : `${targetIds.length} 个活跃变更的提案合法。`;
    io.out(`校验通过：acu/config.yaml 结构合法；${changeNote}\n`);
    return 0;
  }

  io.err(`校验失败：发现 ${issues.length} 个问题。\n`);
  for (const issue of issues) {
    io.err(`${formatIssue(issue)}\n`);
  }
  return 1;
}
