import { readFileSync, readdirSync, statSync, type Dirent } from 'node:fs';
import { join } from 'node:path';
import { isValidChangeId, parseProposalText } from '../core/proposal.js';
import { inspectReviewText } from '../core/review.js';
import {
  inferChangeStatus,
  type StatusReviewVerdict,
  type StatusSkill,
  type StatusStage,
  type StatusTaskProgress,
} from '../core/status.js';
import { parseTasks } from '../core/tasks.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { usageError } from '../usage.js';

interface StatusOptions {
  readonly json: boolean;
  readonly changeId?: string;
}

type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

/** 一个活跃变更在 `acu status` 中的稳定字段（`--json` 直接输出这些字段）。 */
export interface ChangeStatus {
  readonly id: string;
  readonly title: string;
  /** 提案声明的规模；未声明或不是小/中/大时为 null。 */
  readonly size: string | null;
  readonly stage: StatusStage;
  /** 无 tasks.md 时为 null；否则为已完成数与任务总数。 */
  readonly tasks: StatusTaskProgress | null;
  readonly next: StatusSkill;
  readonly reason: string;
}

function parseStatusArgs(argv: readonly string[]): ParseResult<StatusOptions> {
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
      return { ok: false, message: `status 不接受位置参数：${argument}。` };
    }
  }

  return { ok: true, value: changeId === undefined ? { json } : { json, changeId } };
}

/** 读取普通文本文件；不存在、不是普通文件或读取失败时返回 null。 */
function readRegularText(path: string): string | null {
  try {
    if (!statSync(path).isFile()) {
      return null;
    }
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/** 列出 acu/changes/ 下的直接子目录名（活跃变更 ID），按名称排序。 */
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

/** 提案标题去掉模板前缀「变更提案：」或「变更：」，其余原样保留。 */
function displayTitle(raw: string | null): string | null {
  if (raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  const withoutPrefix = trimmed
    .replace(/^变更提案\s*[：:]\s*/u, '')
    .replace(/^变更\s*[：:]\s*/u, '')
    .trim();
  return withoutPrefix.length > 0 ? withoutPrefix : trimmed;
}

/** 读取提案声明的规模；去掉末尾括号注记后只接受小、中、大。 */
function documentedSize(raw: string | undefined): string | null {
  if (raw === undefined) {
    return null;
  }
  const value = raw
    .trim()
    .replace(/\s*[（(][^（）()]*[）)]\s*$/u, '')
    .trim();
  return value === '小' || value === '中' || value === '大' ? value : null;
}

interface ProposalInfo {
  readonly hasProposal: boolean;
  readonly title: string | null;
  readonly size: string | null;
  readonly flow: string;
}

function readProposal(changeDirectory: string): ProposalInfo {
  const text = readRegularText(join(changeDirectory, 'proposal.md'));
  if (text === null) {
    return { hasProposal: false, title: null, size: null, flow: '' };
  }
  const parsed = parseProposalText(text);
  return {
    hasProposal: true,
    title: displayTitle(parsed.title),
    size: documentedSize(parsed.fields['规模']),
    flow: (parsed.fields['适用流程'] ?? '').trim(),
  };
}

/** acu/changes/<id>/specs/<capability>/spec.md 中存在可读增量文件即视为有规范增量。 */
function hasSpecDelta(changeDirectory: string): boolean {
  const specsDirectory = join(changeDirectory, 'specs');
  let entries: Dirent[];
  try {
    entries = readdirSync(specsDirectory, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    if (readRegularText(join(specsDirectory, entry.name, 'spec.md')) !== null) {
      return true;
    }
  }
  return false;
}

function readTaskProgress(changeDirectory: string): StatusTaskProgress | null {
  const text = readRegularText(join(changeDirectory, 'tasks.md'));
  if (text === null) {
    return null;
  }
  const tasks = parseTasks(text);
  return {
    done: tasks.filter((task) => task.done).length,
    total: tasks.length,
  };
}

interface ReviewInfo {
  readonly exists: boolean;
  readonly verdict: StatusReviewVerdict | null;
}

function readReview(changeDirectory: string, changeId: string): ReviewInfo {
  const text = readRegularText(join(changeDirectory, 'review.md'));
  if (text === null) {
    return { exists: false, verdict: null };
  }
  try {
    const inspection = inspectReviewText(text, {
      file: `acu/changes/${changeId}/review.md`,
      changeId,
    });
    return { exists: true, verdict: inspection.report.verdict };
  } catch {
    return { exists: true, verdict: null };
  }
}

function readConfigured(cwd: string): boolean {
  return readRegularText(join(cwd, 'acu', 'config.yaml')) !== null;
}

function inspectChange(cwd: string, changeId: string, configured: boolean): ChangeStatus {
  const changeDirectory = join(cwd, 'acu', 'changes', changeId);
  const proposal = readProposal(changeDirectory);
  const review = readReview(changeDirectory, changeId);
  const tasks = readTaskProgress(changeDirectory);
  const inference = inferChangeStatus({
    configured,
    hasProposal: proposal.hasProposal,
    flow: proposal.flow,
    hasSpecDelta: hasSpecDelta(changeDirectory),
    tasks,
    reviewExists: review.exists,
    reviewVerdict: review.verdict,
  });
  return {
    id: changeId,
    title: proposal.title ?? changeId,
    size: proposal.size,
    stage: inference.stage,
    tasks,
    next: inference.next,
    reason: inference.reason,
  };
}

function renderChange(change: ChangeStatus): string {
  const lines = [
    `变更：${change.id}`,
    `  标题：${change.title}`,
    `  规模：${change.size ?? '未知'}`,
    `  任务：${change.tasks === null ? '无任务清单' : `${change.tasks.done}/${change.tasks.total}`}`,
    `  阶段：${change.stage}`,
    `  下一步：${change.next}`,
    `  理由：${change.reason}`,
  ];
  return lines.join('\n');
}

export function runStatus(argv: readonly string[], io: CliIo, runtime: CliRuntime): number {
  const parsed = parseStatusArgs(argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message);
  }
  const options = parsed.value;
  const cwd = runtime.cwd;
  const configured = readConfigured(cwd);
  const activeIds = listChangeIds(join(cwd, 'acu', 'changes'));

  const reject = (code: string, message: string): number => {
    if (options.json) {
      io.out(`${JSON.stringify({ version: 1, ok: false, code, message }, null, 2)}\n`);
    } else {
      io.err(`${message}\n`);
    }
    return 1;
  };

  let targetIds = activeIds;
  if (options.changeId !== undefined) {
    if (!isValidChangeId(options.changeId)) {
      return reject(
        'change.invalid-id',
        `无效的变更 ID「${options.changeId}」：必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
      );
    }
    if (!activeIds.includes(options.changeId)) {
      return reject(
        'change.not-found',
        `未找到活跃变更「${options.changeId}」。请检查 acu/changes/ 下的变更目录；已归档的变更不在状态范围内。`,
      );
    }
    targetIds = [options.changeId];
  }

  const changes = targetIds.map((id) => inspectChange(cwd, id, configured));

  if (options.json) {
    io.out(`${JSON.stringify({ version: 1, ok: true, configured, changes }, null, 2)}\n`);
    return 0;
  }

  if (changes.length === 0) {
    if (!configured) {
      io.out(
        '尚未配置 ACU：未找到可读取的 acu/config.yaml。\n建议先运行 npx ai-coding-universe init 安装技能，再在 Agent 中运行 /acu-init 初始化项目配置与原则。\n',
      );
    } else {
      io.out('未发现活跃变更。\n下一步建议：/acu-discuss — 讨论新需求并创建变更提案。\n');
    }
    return 0;
  }

  const sections: string[] = [`ACU 状态：共 ${changes.length} 个活跃变更。`];
  if (!configured) {
    sections.push('尚未找到 acu/config.yaml；建议先运行 /acu-init 初始化项目配置与原则。');
  }
  for (const change of changes) {
    sections.push('', renderChange(change));
  }
  io.out(`${sections.join('\n')}\n`);
  return 0;
}
