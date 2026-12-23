import type { ValidationIssue } from '../core/issues.js';
import {
  isPlatformId,
  PLATFORM_IDS,
  PLATFORMS,
  type InstallTarget,
  type PlatformId,
} from '../core/platforms.js';

/** 命令参数解析的共享结果类型。 */
export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

/** 一个需要取值的选项：`--name value` 与 `--name=value` 两种写法都接受。 */
export interface ValueOptionSpec {
  /** 不带前导 `--` 的选项名。 */
  readonly name: string;
  /** 缺少取值或取值为空白时的完整错误说明。 */
  readonly missingValue: string;
  /** 是否允许重复出现；默认不允许。 */
  readonly multiple?: boolean;
  /** 不允许重复时的错误说明；缺省为 `--<name> 只能指定一次。`。 */
  readonly duplicateMessage?: string;
}

export interface CommandOptionSpec {
  /** 命令名，用于位置参数错误说明。 */
  readonly command: string;
  /** 不带前导 `--` 的布尔开关名。 */
  readonly flags: readonly string[];
  readonly values: readonly ValueOptionSpec[];
}

export interface ParsedCommandArgs {
  /** 布尔开关按出现顺序记录。 */
  readonly flags: readonly string[];
  /** 每个取值选项的全部取值（已去掉首尾空白）；未出现的选项不在映射中。 */
  readonly values: ReadonlyMap<string, readonly string[]>;
}

/**
 * 解析命令层的 `--flag` 与 `--value` 选项。只处理参数形状与共享错误文案，
 * 不执行任何业务判断；未知选项、位置参数、缺值与重复取值都是用法错误。
 */
export function parseCommandArgs(
  argv: readonly string[],
  spec: CommandOptionSpec,
): ParseResult<ParsedCommandArgs> {
  const flags: string[] = [];
  const values = new Map<string, string[]>();
  const valueOptions = new Map(spec.values.map((option) => [option.name, option]));
  const flagNames = new Set(spec.flags);

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    if (argument.startsWith('--')) {
      const body = argument.slice(2);
      const equalsIndex = body.indexOf('=');
      const name = equalsIndex === -1 ? body : body.slice(0, equalsIndex);
      const inlineValue = equalsIndex === -1 ? undefined : body.slice(equalsIndex + 1);
      const valueOption = valueOptions.get(name);
      if (valueOption !== undefined) {
        let raw: string;
        if (inlineValue !== undefined) {
          raw = inlineValue;
        } else {
          const next = argv[index + 1];
          if (next === undefined || next.startsWith('-')) {
            return { ok: false, message: valueOption.missingValue };
          }
          raw = next;
          index += 1;
        }
        const value = raw.trim();
        if (value.length === 0) {
          return { ok: false, message: valueOption.missingValue };
        }
        const existing = values.get(name) ?? [];
        if (existing.length > 0 && valueOption.multiple !== true) {
          return {
            ok: false,
            message: valueOption.duplicateMessage ?? `--${name} 只能指定一次。`,
          };
        }
        existing.push(value);
        values.set(name, existing);
        continue;
      }
      if (inlineValue === undefined && flagNames.has(name)) {
        flags.push(name);
        continue;
      }
      return { ok: false, message: `未知选项：${argument}。` };
    }
    if (argument.startsWith('-')) {
      return { ok: false, message: `未知选项：${argument}。` };
    }
    return { ok: false, message: `${spec.command} 不接受位置参数：${argument}。` };
  }
  return { ok: true, value: { flags, values } };
}

export interface JsonChangeOptions {
  readonly json: boolean;
  readonly changeId?: string;
}

/** `validate` 与 `status` 共用的 `[--change <change-id>] [--json]` 解析。 */
export function parseJsonChangeArgs(
  command: string,
  argv: readonly string[],
): ParseResult<JsonChangeOptions> {
  const parsed = parseCommandArgs(argv, {
    command,
    flags: ['json'],
    values: [
      {
        name: 'change',
        missingValue: '--change 需要一个变更 ID，例如 --change add-login。',
        duplicateMessage: '--change 只能指定一次。',
      },
    ],
  });
  if (!parsed.ok) {
    return parsed;
  }
  const json = parsed.value.flags.includes('json');
  const changeId = parsed.value.values.get('change')?.[0];
  return {
    ok: true,
    value: changeId === undefined ? { json } : { json, changeId },
  };
}

function agentHint(): string {
  return `可用平台：${PLATFORM_IDS.join('、')}；或使用 --agent all 选择全部平台。`;
}

/** `init` 与 `update` 共用的 `[--agent <id>]... [--global]` 及命令自己的布尔开关解析。 */
export function parseAgentArgs(
  command: string,
  argv: readonly string[],
  extraFlags: readonly string[] = [],
): ParseResult<ParsedCommandArgs> {
  return parseCommandArgs(argv, {
    command,
    flags: ['global', ...extraFlags],
    values: [
      {
        name: 'agent',
        multiple: true,
        missingValue: `选项 --agent 缺少平台标识。${agentHint()}`,
      },
    ],
  });
}

/** 把多个 `--agent` 值（支持逗号分隔）解析并去重成平台标识列表。 */
export function resolveAgentValues(values: readonly string[]): ParseResult<PlatformId[]> {
  const parts = values
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  if (parts.length === 0) {
    return { ok: false, message: `缺少 --agent 的平台标识。${agentHint()}` };
  }

  const wanted = new Set<PlatformId>();
  for (const part of parts) {
    if (part === 'all') {
      for (const id of PLATFORM_IDS) {
        wanted.add(id);
      }
      continue;
    }
    if (!isPlatformId(part)) {
      return { ok: false, message: `未知平台：${part}。${agentHint()}` };
    }
    wanted.add(part);
  }
  return {
    ok: true,
    value: PLATFORMS.filter((platform) => wanted.has(platform.id)).map((platform) => platform.id),
  };
}

/** 安装目标的一行展示。 */
export function formatTarget(target: InstallTarget): string {
  const platformList = target.platforms.map((platform) => platform.id).join('、');
  return `  - ${target.display}（${platformList}）`;
}

/** 一条校验问题的文本展示（文件:行号、变更范围、稳定错误码与中文说明）。 */
export function formatIssue(issue: ValidationIssue): string {
  const location = issue.line === undefined ? issue.file : `${issue.file}:${issue.line}`;
  const scope = issue.changeId === undefined ? '' : `[变更 ${issue.changeId}] `;
  return `  ${scope}${location} [${issue.code}] ${issue.message}`;
}

/** 多条校验问题，每条以换行结尾；供拒绝归档等命令直接写到 stderr。 */
export function formatIssues(issues: readonly ValidationIssue[]): string {
  return issues.map((issue) => `${formatIssue(issue)}\n`).join('');
}
