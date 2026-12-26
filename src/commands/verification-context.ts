import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readConfiguredChecks } from '../core/config.js';
import { readCheckDecisions, evaluateCheckRegistration, readPackageScripts } from '../core/check-registration.js';
import {
  collectWorkspaceInputs,
  computeInputFingerprint,
  readExecutionRecords,
  readObservationRecords,
} from '../core/evidence.js';
import { makeIssue, type ValidationIssue } from '../core/issues.js';
import { assessMigration, type MigrationState } from '../core/migration.js';
import { inspectReviewText } from '../core/review.js';
import {
  analyzeDeltaDocuments,
  inspectDeltaSpecTree,
  inspectMainSpecTree,
  requirementIdsByChange,
  validateMainSpecDocuments,
} from '../core/spec-files.js';
import { parseTasks, validateTasksText, type TaskItem } from '../core/tasks.js';
import { parseVerificationItems, type VerificationItem } from '../core/verification.js';
import {
  deriveVerificationState,
  type VerificationState,
} from '../core/verification-state.js';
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

/** 读取 acu/config.yaml 中合法的检查命令；缺失、不可读或不合法时视为没有可用检查。 */
export function readConfiguredChecksFromProject(cwd: string) {
  try {
    const path = join(cwd, 'acu', 'config.yaml');
    if (!existsSync(path) || !statSync(path).isFile()) {
      return [];
    }
    return readConfiguredChecks(readFileSync(path, 'utf8'));
  } catch {
    return [];
  }
}

export interface LoadedVerificationState {
  /** 验证项、执行记录、检查登记决定或工作输入不合法时为 null。 */
  readonly state: VerificationState | null;
  readonly issues: readonly ValidationIssue[];
}

/** 读取当前审核是否仍是旧格式；缺失、不可读或无法解析时不算旧格式。 */
function activeReviewIsLegacy(cwd: string, changeId: string): boolean {
  const reviewPath = join(cwd, 'acu', 'changes', changeId, 'review.md');
  try {
    if (!statSync(reviewPath).isFile()) {
      return false;
    }
    const text = readFileSync(reviewPath, 'utf8');
    const inspection = inspectReviewText(text, {
      file: `acu/changes/${changeId}/review.md`,
      changeId,
    });
    return !inspection.report.historyFormat;
  } catch {
    return false;
  }
}

/**
 * 只读地计算一个活跃变更的完整验证状态。`acu verification`、`acu validate`、
 * `acu archive` 与状态推断都调用这里，避免各自从 Markdown 或任务复选框重算第二份真相。
 * 失败时不写入任何文件，并返回可定位的问题。
 */
export function loadVerificationState(cwd: string, changeId: string): LoadedVerificationState {
  const context = loadVerificationContext(cwd, changeId);
  if (context.issues.length > 0) {
    return { state: null, issues: context.issues };
  }
  const evidence = readExecutionRecords(cwd, changeId);
  const observations = readObservationRecords(cwd, changeId);
  const decisions = readCheckDecisions(cwd, changeId);
  const issues = [...evidence.issues, ...observations.issues, ...decisions.issues];
  if (issues.length > 0) {
    return { state: null, issues };
  }

  const inputFingerprints: Record<string, string> = {};
  if (context.items.length > 0) {
    const inputs = collectWorkspaceInputs(cwd);
    for (const item of context.items) {
      inputFingerprints[item.id] = computeInputFingerprint(item, inputs);
    }
  }
  const checkRegistration = evaluateCheckRegistration({
    items: context.items,
    configuredChecks: readConfiguredChecksFromProject(cwd),
    packageScripts: readPackageScripts(cwd),
    decisions: decisions.decisions,
  });
  const baseState = deriveVerificationState({
    changeId,
    tasks: context.tasks.map((task) => ({
      id: task.id,
      done: task.done,
      requirements: task.requirements,
    })),
    items: context.items,
    evidence: [...evidence.records, ...observations.records],
    inputFingerprints,
    checkRegistration,
  });
  const migration = assessMigration({
    tasksText: context.tasksText,
    legacyReview: activeReviewIsLegacy(cwd, changeId),
    verificationState: baseState,
  });
  return {
    state: { ...baseState, migration },
    issues: [],
  };
}

/**
 * 只读计算一个变更是否需要迁移及缺少的具体产物；只有出现旧格式痕迹时才计算完整验证状态。
 * 新格式变更直接返回不需要迁移，避免把普通的“尚未运行/证据过期”误报成迁移。
 */
export function loadMigrationState(cwd: string, changeId: string): MigrationState {
  const tasksText = readTaskManifest(cwd, changeId).text;
  const legacyReview = activeReviewIsLegacy(cwd, changeId);
  const preliminary = assessMigration({ tasksText, legacyReview });
  if (!preliminary.required) {
    return preliminary;
  }
  const loaded = loadVerificationState(cwd, changeId);
  return loaded.state?.migration ?? preliminary;
}
