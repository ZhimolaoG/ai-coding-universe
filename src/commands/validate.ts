import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  readConfiguredChecks,
  validateConfigText,
  type ConfigIssue,
  type ConfiguredCheck,
} from '../core/config.js';
import { inspectDiagnosisText } from '../core/diagnosis.js';
import { readCheckDecisions } from '../core/check-registration.js';
import { readReopenRecords } from '../core/reopen.js';
import { makeIssue, type ValidationIssue } from '../core/issues.js';
import {
  isBugfixFlow,
  isValidChangeId,
  parseProposalText,
  validateProposalText,
} from '../core/proposal.js';
import {
  analyzeDeltaDocuments,
  inspectDeltaSpecTree,
  inspectMainSpecTree,
  validateMainSpecDocuments,
  type DeltaDocument,
} from '../core/spec-files.js';
import type { TaskItem } from '../core/tasks.js';
import { validateReviewText } from '../core/review.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { readArchivedRequirementIds, snapshotSpecDirectory } from '../spec-tree.js';
import { usageError } from '../usage.js';
import { formatIssue, parseJsonChangeArgs } from './options.js';
import { readReviewHistory } from './review-history.js';
import {
  loadMigrationState,
  loadVerificationContext,
  loadVerificationState,
  type VerificationContext,
} from './verification-context.js';
import type { VerificationState } from '../core/verification-state.js';

const CONFIG_FILE = 'acu/config.yaml';

interface ConfigState {
  readonly issues: ConfigIssue[];
  readonly checks: readonly ConfiguredCheck[];
}

/** 读取 acu/config.yaml 的校验问题与已配置的检查命令（供审核报告证据校验使用）。 */
function readConfigState(cwd: string): ConfigState {
  const configPath = join(cwd, 'acu', 'config.yaml');
  if (!existsSync(configPath)) {
    return {
      issues: [
        {
          code: 'config.missing',
          file: CONFIG_FILE,
          message: '未找到 ACU 项目配置 acu/config.yaml；请先在 Agent 中运行 /acu-init 生成。',
        },
      ],
      checks: [],
    };
  }

  let isFile = false;
  try {
    isFile = statSync(configPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return {
      issues: [
        {
          code: 'config.unreadable',
          file: CONFIG_FILE,
          message: '无法读取 acu/config.yaml：它必须是可读的普通文件。',
        },
      ],
      checks: [],
    };
  }

  try {
    const text = readFileSync(configPath, 'utf8');
    return {
      issues: validateConfigText(text, CONFIG_FILE),
      checks: readConfiguredChecks(text),
    };
  } catch {
    return {
      issues: [
        {
          code: 'config.unreadable',
          file: CONFIG_FILE,
          message: '无法读取 acu/config.yaml：它必须是可读的普通文件。',
        },
      ],
      checks: [],
    };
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

/** 读取提案声明的适用流程；无法读取时返回 null。 */
function readProposalFlow(cwd: string, changeId: string): string | null {
  const proposalPath = join(cwd, 'acu', 'changes', changeId, 'proposal.md');
  try {
    if (!statSync(proposalPath).isFile()) {
      return null;
    }
    return parseProposalText(readFileSync(proposalPath, 'utf8')).fields['适用流程']?.trim() ?? null;
  } catch {
    return null;
  }
}

/** 读取并校验 diagnosis.md；缺陷修复流程要求它存在，其它流程存在时才校验。 */
function readDiagnosisIssues(
  cwd: string,
  changeId: string,
  required: boolean,
): ValidationIssue[] {
  const file = `acu/changes/${changeId}/diagnosis.md`;
  const diagnosisPath = join(cwd, 'acu', 'changes', changeId, 'diagnosis.md');

  if (!existsSync(diagnosisPath)) {
    return required
      ? [
          {
            code: 'diagnosis.missing',
            file,
            message: `缺陷修复变更 ${changeId} 缺少诊断记录 ${file}；请运行 /acu-bugfix 建立反馈回路并记录定位与修复证据。`,
            changeId,
          },
        ]
      : [];
  }

  let isFile = false;
  try {
    isFile = statSync(diagnosisPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return [
      {
        code: 'diagnosis.unreadable',
        file,
        message: `无法读取 ${file}：诊断记录必须是可读的普通文件。`,
        changeId,
      },
    ];
  }

  let text: string;
  try {
    text = readFileSync(diagnosisPath, 'utf8');
  } catch {
    return [
      {
        code: 'diagnosis.unreadable',
        file,
        message: `无法读取 ${file}：诊断记录必须是可读的普通文件。`,
        changeId,
      },
    ];
  }
  return [...inspectDiagnosisText(text, { file, changeId }).issues];
}

function issueKey(issue: ValidationIssue): string {
  return `${issue.code}|${issue.file}|${issue.line ?? ''}|${issue.message}`;
}

function appendUniqueIssues(target: ValidationIssue[], incoming: readonly ValidationIssue[]): void {
  const seen = new Set(target.map(issueKey));
  for (const issue of incoming) {
    const key = issueKey(issue);
    if (!seen.has(key)) {
      seen.add(key);
      target.push(issue);
    }
  }
}

/**
 * 任务完成必须曾经取得过可接受的通过证据：失败记录、未确认的观察或工具执行
 * 不能支撑 `需要用户确认` 的验证项；完成后输入变化导致证据过期仍保留完成事实。
 */
function completionEvidenceIssues(
  changeId: string,
  state: VerificationState,
  tasks: readonly TaskItem[],
): ValidationIssue[] {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const itemById = new Map(state.verificationItems.map((item) => [item.id, item]));
  const issues: ValidationIssue[] = [];
  for (const task of state.taskCompletion.tasks) {
    if (!task.completed) {
      continue;
    }
    for (const itemId of task.verificationItems) {
      const item = itemById.get(itemId);
      if (item === undefined || item.hasAcceptedSuccess) {
        continue;
      }
      const rawTask = taskById.get(task.id);
      issues.push(
        makeIssue({
          code: 'task.completed-without-verification-evidence',
          file: `acu/changes/${changeId}/tasks.md`,
          ...(rawTask === undefined ? {} : { line: rawTask.line }),
          changeId,
          message: `任务 ${task.id} 已勾选完成，但关联的验证项 ${itemId} 从未取得可接受的通过证据；${
            item.requiresUserConfirmation
              ? '该验证项需要用户明确确认的观察证据，工具执行记录或未经确认的观察不算成功。'
              : '失败记录、未运行或未引用真实成功记录都不算成功；执行记录与观察证据必须符合该验证项声明的证据方式。'
          }请先真实执行或观察取得当前通过证据，或取消勾选该任务。`,
        }),
      );
    }
  }
  return issues;
}

/** 读取一个活跃变更的 review.md 并校验；文件不存在时视为尚未进入审核阶段。 */
function readReviewIssues(
  cwd: string,
  changeId: string,
  checks: readonly ConfiguredCheck[],
  verificationState?: VerificationState,
): ValidationIssue[] {
  const file = `acu/changes/${changeId}/review.md`;
  const reviewPath = join(cwd, 'acu', 'changes', changeId, 'review.md');
  if (!existsSync(reviewPath)) {
    return [];
  }
  let isFile = false;
  try {
    isFile = statSync(reviewPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return [
      makeIssue({
        code: 'review.unreadable',
        file,
        changeId,
        message: `无法读取 ${file}：审核报告必须是可读的普通文件。`,
      }),
    ];
  }
  let text: string;
  try {
    text = readFileSync(reviewPath, 'utf8');
  } catch {
    return [
      makeIssue({
        code: 'review.unreadable',
        file,
        changeId,
        message: `无法读取 ${file}：审核报告必须是可读的普通文件。`,
      }),
    ];
  }
  const history = readReviewHistory(cwd, changeId);
  return [
    ...history.issues,
    ...validateReviewText(text, {
      file,
      changeId,
      checks,
      ...(verificationState === undefined ? {} : { verificationState }),
      history: history.entries,
    }),
  ];
}

export function runValidate(argv: readonly string[], io: CliIo, runtime: CliRuntime): number {
  const parsed = parseJsonChangeArgs('validate', argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message);
  }
  const options = parsed.value;
  const cwd = runtime.cwd;
  const configState = readConfigState(cwd);
  const issues: ValidationIssue[] = [...configState.issues];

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
    const flow = readProposalFlow(cwd, id);
    issues.push(...readDiagnosisIssues(cwd, id, flow !== null && isBugfixFlow(flow)));
  }

  // 第三阶段：主规格基本语法与所有活跃变更的规范增量。main spec 与 config 一样
  // 属于全仓库状态，始终校验；增量问题只报告 --change 选中的变更（未指定则全部）。
  const specIssues: ValidationIssue[] = [];
  const mainTree = inspectMainSpecTree(snapshotSpecDirectory(join(cwd, 'acu', 'specs')));
  specIssues.push(...mainTree.issues);
  const mainValidation = validateMainSpecDocuments(mainTree.documents);
  specIssues.push(...mainValidation.issues);

  const deltaDocuments: DeltaDocument[] = [];
  const deltaPathIssues = new Map<string, readonly ValidationIssue[]>();
  for (const id of activeIds) {
    const inspection = inspectDeltaSpecTree(
      id,
      snapshotSpecDirectory(join(cwd, 'acu', 'changes', id, 'specs')),
    );
    deltaPathIssues.set(id, inspection.issues);
    deltaDocuments.push(...inspection.documents);
  }
  for (const id of targetIds) {
    specIssues.push(...(deltaPathIssues.get(id) ?? []));
  }
  const deltaAnalysis = analyzeDeltaDocuments(deltaDocuments, {
    mainSpecs: mainValidation.summaries,
    archivedIds: readArchivedRequirementIds(cwd),
    reportIssuesFor: targetIds,
    reportDuplicatesFor: targetIds,
  });
  specIssues.push(...deltaAnalysis.issues);
  issues.push(...specIssues);

  // 第四阶段：任务清单与变更级验证项声明复用同一个加载/校验入口；缺少 tasks.md
  // 时仍可走 verification.md，二者都没有时由验证状态报告缺少验证项而不是静态放过。
  const contexts = new Map<string, VerificationContext>();
  for (const id of targetIds) {
    const context = loadVerificationContext(cwd, id, {
      reportRequirementSourceIssues: false,
    });
    contexts.set(id, context);
    issues.push(...context.issues);
  }

  // 检查登记决定只校验已存在的文件；没有用户决定是正常状态，绝不据此要求登记。
  for (const id of targetIds) {
    issues.push(...readCheckDecisions(cwd, id).issues);
    // 重开记录只校验已存在的文件；它不新增任务、不删除旧证据或旧审核。
    issues.push(...readReopenRecords(cwd, id).issues);
  }

  // 统一验证状态：所有活跃变更都计算一次，用于任务完成的成功证据核对、
  // 审核校验与迁移；失败时补齐前面阶段没有报告过的证据/登记问题（不重复输出）。
  const verificationStates = new Map<string, VerificationState | null>();
  for (const id of targetIds) {
    const loaded = loadVerificationState(cwd, id);
    verificationStates.set(id, loaded.state);
    if (loaded.state === null) {
      appendUniqueIssues(issues, loaded.issues);
      continue;
    }
    issues.push(
      ...completionEvidenceIssues(id, loaded.state, contexts.get(id)?.tasks ?? []),
    );
  }

  // 第五阶段：审核报告只在文件存在时校验；缺少 review.md 是尚未进入审核阶段的正常状态。
  for (const id of targetIds) {
    const verificationState = verificationStates.get(id) ?? undefined;
    issues.push(
      ...readReviewIssues(
        cwd,
        id,
        configState.checks,
        verificationState ?? undefined,
      ),
    );
  }

  // 旧活跃变更的迁移核对：不为迁移改写任何产物，只阻止其静默进入下一受控阶段。
  for (const id of targetIds) {
    const migration = loadMigrationState(cwd, id);
    if (!migration.required) {
      continue;
    }
    const file = migration.gaps.some((gap) => gap.artifact === 'verification-items')
      ? `acu/changes/${id}/tasks.md`
      : migration.gaps.some((gap) => gap.artifact === 'review')
        ? `acu/changes/${id}/review.md`
        : `acu/changes/${id}/tasks.md`;
    issues.push(
      makeIssue({
        code: 'migration.required',
        file,
        line: 1,
        changeId: id,
        message: `需要迁移：旧活跃变更「${id}」缺少新验证模型所需产物。${migration.gaps
          .map((gap) => gap.message)
          .join(' ')} 旧任务勾选、旧文字通过、旧自动检查与旧报告不会升级为当前工具证据；请由用户确认后回到相应阶段补录、重验并重新审核。`,
      }),
    );
  }

  if (options.json) {
    io.out(`${JSON.stringify({ version: 1, ok: issues.length === 0, issues }, null, 2)}\n`);
    return issues.length === 0 ? 0 : 1;
  }

  if (issues.length === 0) {
    const changeNote =
      targetIds.length === 0
        ? '未发现活跃变更。'
        : `${targetIds.length} 个活跃变更的提案、已存在的诊断记录、规范增量、任务清单、检查登记决定、重开记录与审核报告合法。`;
    io.out(`校验通过：acu/config.yaml 结构合法；${changeNote}\n`);
    return 0;
  }

  io.err(`校验失败：发现 ${issues.length} 个问题。\n`);
  for (const issue of issues) {
    io.err(`${formatIssue(issue)}\n`);
  }
  return 1;
}
