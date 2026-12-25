import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { makeIssue, type ValidationIssue } from '../core/issues.js';
import { isValidChangeId } from '../core/proposal.js';
import {
  analyzeDeltaDocuments,
  inspectDeltaSpecTree,
  inspectMainSpecTree,
  requirementIdsByChange,
  validateMainSpecDocuments,
} from '../core/spec-files.js';
import { parseTasks, validateTasksText } from '../core/tasks.js';
import { parseVerificationItems } from '../core/verification.js';
import {
  deriveVerificationState,
  type VerificationState,
} from '../core/verification-state.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { readArchivedRequirementIds, snapshotSpecDirectory } from '../spec-tree.js';
import { usageError } from '../usage.js';
import { formatIssues, parseJsonChangeArgs } from './options.js';

const VERIFICATION_USAGE = 'acu verification --change <change-id> [--json]';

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

interface RequirementIds {
  readonly active: readonly string[];
  readonly removed: readonly string[];
  readonly issues: readonly ValidationIssue[];
}

/** 用与 validate 相同的规范摘要取得该变更的任务/验证项必须引用的需求编号。 */
function readRequirementIds(cwd: string, changeId: string): RequirementIds {
  const mainTree = inspectMainSpecTree(snapshotSpecDirectory(join(cwd, 'acu', 'specs')));
  const mainValidation = validateMainSpecDocuments(mainTree.documents);
  const deltaTree = inspectDeltaSpecTree(
    changeId,
    snapshotSpecDirectory(join(cwd, 'acu', 'changes', changeId, 'specs')),
  );
  const analysis = analyzeDeltaDocuments(deltaTree.documents, {
    mainSpecs: mainValidation.summaries,
    archivedIds: readArchivedRequirementIds(cwd),
    reportIssuesFor: [changeId],
    reportDuplicatesFor: [changeId],
  });
  const ids = requirementIdsByChange(analysis.documents).get(changeId);
  return {
    active: ids?.active ?? [],
    removed: ids?.removed ?? [],
    issues: [...mainTree.issues, ...mainValidation.issues, ...deltaTree.issues, ...analysis.issues],
  };
}

interface TaskManifest {
  readonly text: string | null;
  readonly issues: readonly ValidationIssue[];
}

function readTaskManifest(cwd: string, changeId: string): TaskManifest {
  const file = `acu/changes/${changeId}/tasks.md`;
  const tasksPath = join(cwd, 'acu', 'changes', changeId, 'tasks.md');
  if (!existsSync(tasksPath)) {
    return { text: null, issues: [] };
  }
  let isFile = false;
  try {
    isFile = statSync(tasksPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return {
      text: null,
      issues: [
        makeIssue({
          code: 'task.unreadable',
          file,
          changeId,
          message: `无法读取 ${file}：任务清单必须是可读的普通文件。`,
        }),
      ],
    };
  }
  try {
    return { text: readFileSync(tasksPath, 'utf8'), issues: [] };
  } catch {
    return {
      text: null,
      issues: [
        makeIssue({
          code: 'task.unreadable',
          file,
          changeId,
          message: `无法读取 ${file}：任务清单必须是可读的普通文件。`,
        }),
      ],
    };
  }
}

function renderHumanState(state: VerificationState): string {
  const delivery =
    state.taskCompletion.state === 'complete'
      ? `已完成（${state.taskCompletion.completed}/${state.taskCompletion.total}）`
      : state.taskCompletion.state === 'incomplete'
        ? `未完成（${state.taskCompletion.completed}/${state.taskCompletion.total}）`
        : '未声明';
  const lines = [
    `变更：${state.changeId}`,
    `任务完成：${delivery}`,
    `当前验证通过：${state.currentlyVerified ? '是' : '否'}`,
  ];
  if (state.verificationItems.length === 0) {
    lines.push('验证项：未声明');
  } else {
    lines.push(`验证项（${state.verificationItems.length}）：`);
    for (const item of state.verificationItems) {
      const status = item.status === 'not-run' ? '未运行' : item.status;
      lines.push(`  ${item.id} ${item.title}：${status}`);
    }
  }
  if (state.verificationBlocks.length > 0) {
    lines.push('验证阻断：');
    for (const block of state.verificationBlocks) {
      lines.push(`  [${block.code}] ${block.message}`);
    }
  }
  return lines.join('\n');
}

function writeJsonState(io: CliIo, state: VerificationState): void {
  const { version, ...details } = state;
  io.out(`${JSON.stringify({ version, ok: true, ...details }, null, 2)}\n`);
}

export function runVerification(
  argv: readonly string[],
  io: CliIo,
  runtime: CliRuntime,
): number {
  const parsed = parseJsonChangeArgs('verification', argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message);
  }
  const options = parsed.value;
  if (options.changeId === undefined) {
    return usageError(
      io,
      'verification 需要 --change <change-id>，用于指定要读取的活跃变更。',
      `用法：${VERIFICATION_USAGE}。运行 acu --help 查看用法。`,
    );
  }
  const changeId = options.changeId;
  const changeIdIssue = (code: string, message: string): number => {
    if (options.json) {
      io.out(
        `${JSON.stringify({ version: 1, ok: false, code, message, changeId }, null, 2)}\n`,
      );
    } else {
      io.err(`${message}\n`);
    }
    return 1;
  };

  const cwd = runtime.cwd;
  const activeIds = listChangeIds(join(cwd, 'acu', 'changes'));
  if (!isValidChangeId(changeId)) {
    return changeIdIssue(
      'change.invalid-id',
      `无效的变更 ID「${changeId}」：必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
    );
  }
  if (!activeIds.includes(changeId)) {
    return changeIdIssue(
      'change.not-found',
      `未找到活跃变更「${changeId}」。请检查 acu/changes/ 下的变更目录；已归档的变更不在状态范围内。`,
    );
  }

  const manifest = readTaskManifest(cwd, changeId);
  if (manifest.text === null) {
    if (manifest.issues.length > 0) {
      if (options.json) {
        io.out(
          `${JSON.stringify({ version: 1, ok: false, issues: manifest.issues }, null, 2)}\n`,
        );
      } else {
        io.err(`验证失败：发现 ${manifest.issues.length} 个问题。\n${formatIssues(manifest.issues)}`);
      }
      return 1;
    }
    const earlyState = deriveVerificationState({ changeId, tasks: [], items: [] });
    if (options.json) {
      writeJsonState(io, earlyState);
    } else {
      io.out(`${renderHumanState(earlyState)}\n`);
    }
    return 0;
  }

  const tasksText = manifest.text;
  const tasks = parseTasks(tasksText);
  const requirementIds = readRequirementIds(cwd, changeId);
  const taskIssues = validateTasksText(tasksText, {
    file: `acu/changes/${changeId}/tasks.md`,
    changeId,
    activeRequirements: requirementIds.active,
    removedRequirements: requirementIds.removed,
  });
  const issues = [...requirementIds.issues, ...taskIssues];
  if (issues.length > 0) {
    if (options.json) {
      io.out(`${JSON.stringify({ version: 1, ok: false, issues }, null, 2)}\n`);
    } else {
      io.err(`验证失败：发现 ${issues.length} 个问题。\n`);
      io.err(formatIssues(issues));
    }
    return 1;
  }

  const state = deriveVerificationState({
    changeId,
    tasks: tasks.map((task) => ({
      id: task.id,
      done: task.done,
      requirements: task.requirements,
    })),
    items: parseVerificationItems(tasksText),
  });
  if (options.json) {
    writeJsonState(io, state);
  } else {
    io.out(`${renderHumanState(state)}\n`);
  }
  return 0;
}
