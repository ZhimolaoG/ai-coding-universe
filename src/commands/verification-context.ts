import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { makeIssue, type ValidationIssue } from '../core/issues.js';
import {
  analyzeDeltaDocuments,
  inspectDeltaSpecTree,
  inspectMainSpecTree,
  requirementIdsByChange,
  validateMainSpecDocuments,
} from '../core/spec-files.js';
import { parseTasks, validateTasksText, type TaskItem } from '../core/tasks.js';
import { parseVerificationItems, type VerificationItem } from '../core/verification.js';
import { readArchivedRequirementIds, snapshotSpecDirectory } from '../spec-tree.js';

/** 列出 acu/changes/ 下的直接子目录名（活跃变更 ID），按名称排序。 */
export function listActiveChangeIds(cwd: string): string[] {
  let names: string[];
  try {
    names = readdirSync(join(cwd, 'acu', 'changes'), { withFileTypes: true })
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

export interface VerificationContext {
  readonly tasks: readonly TaskItem[];
  readonly items: readonly VerificationItem[];
  readonly issues: readonly ValidationIssue[];
  /** tasks.md 存在且可读时为它的文本；不存在时为 null。 */
  readonly tasksText: string | null;
}

/**
 * 读取一个活跃变更的任务清单与验证项声明，并复用 validate 的校验规则。
 * 同时供只读状态与真实执行使用，避免两个入口对“哪些验证项有效”产生分歧。
 */
export function loadVerificationContext(cwd: string, changeId: string): VerificationContext {
  const manifest = readTaskManifest(cwd, changeId);
  if (manifest.text === null) {
    return { tasks: [], items: [], issues: manifest.issues, tasksText: null };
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
    return { tasks, items: parseVerificationItems(tasksText), issues, tasksText };
  }
  return {
    tasks,
    items: parseVerificationItems(tasksText),
    issues: [],
    tasksText,
  };
}
