import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readConfiguredChecks } from '../core/config.js';
import { readCheckDecisions, evaluateCheckRegistration, readPackageScripts } from '../core/check-registration.js';
import {
  changeVerificationRelativeFile,
  hasChangeVerificationDeclaration,
  parseChangeVerificationItems,
  readAcceptanceSources,
  readChangeVerificationDeclaration,
  validateChangeVerificationDeclarationText,
} from '../core/change-verification.js';
import {
  collectWorkspaceInputs,
  computeInputFingerprint,
  readExecutionRecords,
  readObservationRecords,
} from '../core/evidence.js';
import { makeIssue, type ValidationIssue } from '../core/issues.js';
import {
  assessMigration,
  hasVerificationItemsSection,
  type MigrationState,
} from '../core/migration.js';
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
  type ReviewSummaryState,
  type VerificationState,
} from '../core/verification-state.js';
import { readArchivedRequirementIds, snapshotSpecDirectory } from '../spec-tree.js';
import { readReviewHistory } from './review-history.js';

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
  /** 验证项声明来自任务清单还是变更级 verification.md；没有声明时为 null。 */
  readonly declaration: {
    readonly source: 'tasks' | 'verification';
    readonly file: string;
  } | null;
}

/**
 * 读取一个活跃变更的任务清单与验证项声明，并复用 validate 的校验规则。
 * 同时供只读状态与真实执行使用，避免两个入口对“哪些验证项有效”产生分歧。
 * 没有任务清单的变更使用变更级 `verification.md`；任务清单存在时仍以任务清单的
 * 「## 验证项」区为准，两者同时声明会被拒绝，避免出现两份会漂移的来源。
 */
export function loadVerificationContext(
  cwd: string,
  changeId: string,
  options: { readonly reportRequirementSourceIssues?: boolean } = {},
): VerificationContext {
  const manifest = readTaskManifest(cwd, changeId);
  if (manifest.text === null && manifest.issues.length > 0) {
    return {
      tasks: [],
      items: [],
      issues: manifest.issues,
      tasksText: null,
      declaration: null,
    };
  }
  const tasksText = manifest.text;
  const tasks = tasksText === null ? [] : parseTasks(tasksText);
  const requirementIds = readRequirementIds(cwd, changeId);
  const declarationRead = readChangeVerificationDeclaration(cwd, changeId);
  const issues: ValidationIssue[] = [
    ...(options.reportRequirementSourceIssues === false ? [] : requirementIds.issues),
    ...declarationRead.issues,
  ];
  const taskEnvironments = Object.fromEntries(tasks.map((task) => [task.id, task.environment]));
  if (tasksText !== null) {
    issues.push(
      ...validateTasksText(tasksText, {
        file: `acu/changes/${changeId}/tasks.md`,
        changeId,
        activeRequirements: requirementIds.active,
        removedRequirements: requirementIds.removed,
      }),
    );
  }
  const tasksDeclareVerification = tasksText !== null && hasVerificationItemsSection(tasksText);
  const verificationText = declarationRead.text;
  const useTasksDeclaration = tasksDeclareVerification;
  const useChangeDeclaration = verificationText !== null && !tasksDeclareVerification;
  if (tasksDeclareVerification && verificationText !== null) {
    issues.push(
      makeIssue({
        code: 'verification.duplicate-declaration',
        file: changeVerificationRelativeFile(changeId),
        changeId,
        message: `本变更同时在 tasks.md 与 ${changeVerificationRelativeFile(changeId)} 声明验证项；一个变更只能保留一份验证项声明，请移除其中一份，避免两处验证项漂移。`,
      }),
    );
  }
  if (useChangeDeclaration) {
    const taskless = tasks.length === 0;
    issues.push(
      ...validateChangeVerificationDeclarationText(verificationText, {
        file: changeVerificationRelativeFile(changeId),
        changeId,
        activeRequirements: requirementIds.active,
        removedRequirements: requirementIds.removed,
        knownTasks: tasks.map((task) => task.id),
        taskEnvironments,
        taskless,
        acceptanceSources: readAcceptanceSources(cwd, changeId),
      }),
    );
  }
  let items: VerificationItem[];
  if (useTasksDeclaration && tasksText !== null) {
    items = parseVerificationItems(tasksText);
  } else if (useChangeDeclaration && verificationText !== null) {
    items = parseChangeVerificationItems(verificationText, { taskless: tasks.length === 0 });
  } else {
    items = [];
  }
  return {
    tasks,
    items,
    issues,
    tasksText,
    declaration: useTasksDeclaration
      ? { source: 'tasks', file: `acu/changes/${changeId}/tasks.md` }
      : useChangeDeclaration
        ? { source: 'verification', file: changeVerificationRelativeFile(changeId) }
        : null,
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
    hasVerificationDeclaration: context.declaration !== null,
  });
  const review = readReviewSummary(cwd, changeId, {
    ...baseState,
    migration,
    review: {
      exists: false,
      valid: false,
      verdict: null,
      round: null,
      legacyFormat: false,
      history: [],
    },
  });
  return {
    state: { ...baseState, migration, review },
    issues: [],
  };
}

/** 用同一份已验证的状态校验 review.md，并输出结论/轮次/历史引用的只读摘要。 */
function readReviewSummary(
  cwd: string,
  changeId: string,
  verificationState: VerificationState,
): ReviewSummaryState {
  const relativeFile = `acu/changes/${changeId}/review.md`;
  const history = readReviewHistory(cwd, changeId);
  const historyReferences = history.entries.map((entry) => ({
    round: entry.round,
    file: entry.file,
  }));
  let text: string | null = null;
  try {
    const path = join(cwd, 'acu', 'changes', changeId, 'review.md');
    if (existsSync(path) && statSync(path).isFile()) {
      text = readFileSync(path, 'utf8');
    }
  } catch {
    text = null;
  }
  if (text === null) {
    return {
      exists: existsSync(join(cwd, 'acu', 'changes', changeId, 'review.md')),
      valid: false,
      verdict: null,
      round: null,
      legacyFormat: false,
      history: historyReferences,
    };
  }
  const inspection = inspectReviewText(text, {
    file: relativeFile,
    changeId,
    checks: readConfiguredChecksFromProject(cwd),
    verificationState,
    history: history.entries,
  });
  return {
    exists: true,
    valid: history.issues.length === 0 && inspection.issues.length === 0,
    verdict: inspection.report.verdict,
    round: inspection.report.round,
    legacyFormat: !inspection.report.historyFormat,
    history: historyReferences,
  };
}

/**
 * 只读计算一个变更是否需要迁移及缺少的具体产物；只有出现旧格式痕迹时才计算完整验证状态。
 * 新格式变更直接返回不需要迁移，避免把普通的“尚未运行/证据过期”误报成迁移。
 */
export function loadMigrationState(cwd: string, changeId: string): MigrationState {
  const tasksText = readTaskManifest(cwd, changeId).text;
  const legacyReview = activeReviewIsLegacy(cwd, changeId);
  const declaration = readChangeVerificationDeclaration(cwd, changeId);
  const preliminary = assessMigration({
    tasksText,
    legacyReview,
    hasVerificationDeclaration:
      (tasksText !== null && hasVerificationItemsSection(tasksText)) ||
      (declaration.text !== null && hasChangeVerificationDeclaration(declaration.text)),
  });
  if (!preliminary.required) {
    return preliminary;
  }
  const loaded = loadVerificationState(cwd, changeId);
  return loaded.state?.migration ?? preliminary;
}
