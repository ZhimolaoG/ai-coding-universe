import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';
import { readConfiguredChecks, type ConfiguredCheck } from '../core/config.js';
import { inspectDiagnosisText } from '../core/diagnosis.js';
import type { ValidationIssue } from '../core/issues.js';
import { scanMarkdown } from '../core/markdown.js';
import { isBugfixFlow, isValidChangeId, parseProposalText } from '../core/proposal.js';
import { inspectReviewText } from '../core/review.js';
import { specRelativeFile, validateSpecText } from '../core/spec.js';
import { parseTasks } from '../core/tasks.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { readSpecFile } from '../spec-tree.js';
import { reasonOf, usageError } from '../usage.js';
import { formatIssues, type ParseResult } from './options.js';
import { readReviewHistory } from './review-history.js';
import { loadMigrationState, loadVerificationState } from './verification-context.js';

interface ArchiveOptions {
  readonly json: boolean;
  readonly changeId: string;
}

const ARCHIVE_USAGE = '用法：acu archive <change-id> [--json]';

function parseArchiveArgs(argv: readonly string[]): ParseResult<ArchiveOptions> {
  let json = false;
  let changeId: string | undefined;
  for (const argument of argv) {
    if (argument === '--json') {
      json = true;
    } else if (argument.startsWith('-')) {
      return { ok: false, message: `未知选项：${argument}。${ARCHIVE_USAGE}。` };
    } else if (changeId === undefined) {
      changeId = argument;
    } else {
      return { ok: false, message: `archive 只接受一个 <change-id>；多余的参数：${argument}。${ARCHIVE_USAGE}。` };
    }
  }
  if (changeId === undefined) {
    return { ok: false, message: `缺少 <change-id>。${ARCHIVE_USAGE}。` };
  }
  if (!isValidChangeId(changeId)) {
    return {
      ok: false,
      message: `无效的变更 ID「${changeId}」：必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。${ARCHIVE_USAGE}。`,
    };
  }
  return { ok: true, value: { json, changeId } };
}

function isRealDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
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

/** 只读取 acu/config.yaml 中合法的检查命令，供审核报告证据校验使用；读不到时视为未配置。 */
function readChecks(cwd: string): readonly ConfiguredCheck[] {
  const text = readRegularText(join(cwd, 'acu', 'config.yaml'));
  return text === null ? [] : readConfiguredChecks(text);
}

const UNCHECKED_TASK_PATTERN = /^\s*[-*+]\s+\[\s\]/u;

/**
 * 归档只把完整变更目录原样移动到 acu/archive/<change-id>/。
 * 没有主规格写入，也不合并、不改写或删除任何变更产物。
 */
function moveToArchive(
  cwd: string,
  changeId: string,
): { readonly ok: true } | { readonly ok: false; readonly message: string } {
  const sourceDirectory = join(cwd, 'acu', 'changes', changeId);
  const archiveDirectory = join(cwd, 'acu', 'archive');
  const destination = join(archiveDirectory, changeId);
  let createdArchiveDirectory = false;
  try {
    if (!existsSync(archiveDirectory)) {
      mkdirSync(archiveDirectory, { recursive: true });
      createdArchiveDirectory = true;
    }
    if (existsSync(destination)) {
      throw new Error(`归档目标已存在：acu/archive/${changeId}`);
    }
    renameSync(sourceDirectory, destination);
    return { ok: true };
  } catch (error) {
    if (createdArchiveDirectory) {
      try {
        rmdirSync(archiveDirectory);
      } catch {
        // 只清理本次新建且仍为空的归档目录；非空目录留给用户检查。
      }
    }
    return {
      ok: false,
      message: `归档移动失败：${reasonOf(error)}。原变更目录保持不变，归档没有合并或写入任何规范。`,
    };
  }
}

export function runArchive(argv: readonly string[], io: CliIo, runtime: CliRuntime): number {
  const parsed = parseArchiveArgs(argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message, `${ARCHIVE_USAGE}；运行 acu --help 查看用法。`);
  }
  const options = parsed.value;
  const { changeId } = options;
  const cwd = runtime.cwd;

  const reject = (
    code: string,
    message: string,
    issues: readonly ValidationIssue[] = [],
  ): number => {
    if (options.json) {
      io.out(
        `${JSON.stringify(
          {
            version: 1,
            ok: false,
            code,
            message,
            ...(issues.length === 0 ? {} : { issues }),
          },
          null,
          2,
        )}\n`,
      );
    } else {
      io.err(`${message}\n`);
      if (issues.length > 0) {
        io.err(formatIssues(issues));
      }
    }
    return 1;
  };

  const changeDirectory = join(cwd, 'acu', 'changes', changeId);
  const archivedDirectory = join(cwd, 'acu', 'archive', changeId);
  const relativeChange = `acu/changes/${changeId}`;
  const relativeArchive = `acu/archive/${changeId}`;

  if (!existsSync(changeDirectory)) {
    const archivedNote = existsSync(archivedDirectory)
      ? `该变更已归档在 ${relativeArchive}，不属于活跃变更。`
      : '请检查变更 ID 与 acu/changes/ 目录。';
    return reject(
      'archive.change-not-found',
      `未找到活跃变更「${changeId}」：${relativeChange} 不存在。${archivedNote}`,
    );
  }
  if (!isRealDirectory(changeDirectory)) {
    return reject(
      'archive.change-not-directory',
      `无法归档「${changeId}」：${relativeChange} 不是目录，未修改任何文件。`,
    );
  }
  if (existsSync(archivedDirectory)) {
    return reject(
      'archive.target-exists',
      `归档目标已存在：${relativeArchive}；为避免覆盖历史记录，本次归档已取消，未修改任何文件。`,
    );
  }

  // 旧活跃变更缺少新验证模型产物时先要求迁移；归档不得移动或改写旧产物来绕过补录。
  const migration = loadMigrationState(cwd, changeId);
  if (migration.required) {
    return reject(
      'archive.migration-required',
      `需要迁移：旧活跃变更「${changeId}」缺少新验证模型所需产物，不能归档。${migration.gaps
        .map((gap) => gap.message)
        .join(' ')} 旧任务勾选、旧文字通过、旧自动检查与旧报告不会升级为当前工具证据。`,
    );
  }

  // ── 审核报告：必须存在、结构合法且结论为通过 ──────────────────────
  const reviewFile = `${relativeChange}/review.md`;
  const reviewText = readRegularText(join(changeDirectory, 'review.md'));
  if (reviewText === null) {
    return reject(
      'archive.missing-review',
      existsSync(join(changeDirectory, 'review.md'))
        ? `无法读取审核报告 ${reviewFile}：它必须是可读的普通文件，不能归档。`
        : `缺少审核报告 ${reviewFile}；必须先通过 /acu-review 并在 review.md 写出「- 结论：通过」，才能归档。`,
    );
  }
  const reviewHistory = readReviewHistory(cwd, changeId);
  const inspection = inspectReviewText(reviewText, {
    file: reviewFile,
    changeId,
    checks: readChecks(cwd),
    history: reviewHistory.entries,
  });
  if (reviewHistory.issues.length > 0 || inspection.issues.length > 0) {
    return reject(
      'archive.review-invalid',
      `审核报告不合格，不能归档（${reviewFile}）：`,
      [...reviewHistory.issues, ...inspection.issues],
    );
  }
  if (inspection.report.verdict !== '通过') {
    return reject(
      'archive.review-not-passed',
      `审核结论不是「通过」（当前为「${inspection.report.verdict ?? '缺失'}」），不能归档；只有 review.md 的结论为「通过」且阻塞项为「无」时才可归档。请修复阻塞项并复审，更新 review.md 后再归档。`,
    );
  }

  // ── 提案：读取适用流程，判断是否要求任务清单 ──────────────────────
  const proposalFile = `${relativeChange}/proposal.md`;
  const proposalText = readRegularText(join(changeDirectory, 'proposal.md'));
  if (proposalText === null) {
    return reject(
      'archive.missing-proposal',
      existsSync(join(changeDirectory, 'proposal.md'))
        ? `无法读取变更提案 ${proposalFile}：它必须是可读的普通文件，不能归档。`
        : `缺少变更提案 ${proposalFile}，无法确认适用流程是否包含任务清单，不能归档。`,
    );
  }
  const flow = parseProposalText(proposalText).fields['适用流程']?.trim() ?? '';
  if (flow.length === 0) {
    return reject(
      'archive.missing-flow',
      `变更提案 ${proposalFile} 缺少「适用流程」字段，无法确认是否要求任务清单，不能归档。`,
    );
  }
  // ── 缺陷修复：诊断记录必须完整且已修复，才能进入审核后的归档 ──────────
  if (isBugfixFlow(flow)) {
    const diagnosisFile = `${relativeChange}/diagnosis.md`;
    const diagnosisText = readRegularText(join(changeDirectory, 'diagnosis.md'));
    if (diagnosisText === null) {
      return reject(
        'archive.missing-diagnosis',
        existsSync(join(changeDirectory, 'diagnosis.md'))
          ? `无法读取诊断记录 ${diagnosisFile}：它必须是可读的普通文件，不能归档。`
          : `缺少诊断记录 ${diagnosisFile}；缺陷修复流程必须先运行 /acu-bugfix 记录可重跑的反馈回路、根因与修复证据。`,
      );
    }
    const inspection = inspectDiagnosisText(diagnosisText, {
      file: diagnosisFile,
      changeId,
    });
    if (inspection.issues.length > 0) {
      return reject(
        'archive.diagnosis-invalid',
        `诊断记录不合格，不能归档（${diagnosisFile}）：`,
        inspection.issues,
      );
    }
    if (inspection.report.status !== '已修复') {
      return reject(
        'archive.bugfix-not-fixed',
        `缺陷修复状态不是「已修复」（当前为「${inspection.report.status ?? '缺失'}」），不能归档；请先运行 /acu-bugfix 完成修复与回归验证。`,
      );
    }
  }

  // ── 任务清单：每次变更都必须有，且全部任务必须已完成 ────────────────
  const tasksFile = `${relativeChange}/tasks.md`;
  const tasksText = readRegularText(join(changeDirectory, 'tasks.md'));
  if (tasksText === null) {
    if (existsSync(join(changeDirectory, 'tasks.md'))) {
      return reject(
        'archive.tasks-unreadable',
        `无法读取任务清单 ${tasksFile}：它必须是可读的普通文件，不能归档。`,
      );
    }
    return reject(
      'archive.missing-tasks',
      `每次变更都必须有任务清单，但缺少 ${tasksFile}；请先运行 /acu-tasks 引用本次行为契约拆分任务、实现并勾选全部任务后再归档。`,
    );
  } else {
    const tasks = parseTasks(tasksText);
    const undone = tasks.filter((task) => !task.done);
    const taskScan = scanMarkdown(tasksText);
    const uncheckedLines = taskScan.lines.filter(
      (line, index) => taskScan.fenced[index] !== true && UNCHECKED_TASK_PATTERN.test(line),
    ).length;
    if (undone.length > 0 || uncheckedLines > 0) {
      const detail =
        undone.length > 0
          ? `未完成任务：${undone.map((task) => task.id).join('、')}`
          : `任务清单中仍有 ${uncheckedLines} 个未勾选的复选框`;
      return reject(
        'archive.tasks-incomplete',
        `任务尚未全部完成，不能归档：${detail}。请继续 /acu-implement 完成并验证全部任务，更新 tasks.md 后再归档。`,
      );
    }
    if (tasks.length === 0) {
      return reject(
        'archive.tasks-empty',
        `${tasksFile} 中没有任何任务；请先运行 /acu-tasks 拆分任务并完成全部任务后再归档。`,
      );
    }
  }

  // ── 行为契约：本次变更必须有一份合法、独立的 spec.md ─────────────────
  const specFile = specRelativeFile(changeId);
  const spec = readSpecFile(cwd, changeId);
  const specIssues: ValidationIssue[] =
    spec.text === null
      ? [...spec.issues]
      : [...spec.issues, ...validateSpecText(spec.text, { file: specFile, changeId })];
  if (specIssues.length > 0 || spec.text === null) {
    return reject(
      'archive.spec-invalid',
      `行为契约不合格，不能归档；未修改任何变更文件（${specFile}）：`,
      specIssues,
    );
  }

  // 写入前再次核对最新审核与当前验证状态：证据、配置或输入在审核后变化，
  // 或必需验证项缺失/未运行/失败/过期/仍有未决登记时，停止归档且不写任何文件。
  const loadedVerification = loadVerificationState(cwd, changeId);
  if (loadedVerification.state === null) {
    return reject(
      'archive.verification-invalid',
      `无法计算变更「${changeId}」的当前验证状态，不能归档；请先修复下列任务、验证项、证据或检查登记问题：`,
      loadedVerification.issues,
    );
  }
  const finalInspection = inspectReviewText(reviewText, {
    file: reviewFile,
    changeId,
    checks: readChecks(cwd),
    verificationState: loadedVerification.state,
    history: reviewHistory.entries,
  });
  if (finalInspection.issues.length > 0) {
    return reject(
      'archive.verification-blocked',
      `当前验证状态与审核报告不一致，不能归档（保证 latest review 仍对应当前证据与配置）：`,
      finalInspection.issues,
    );
  }

  // 写入前再次确认归档目标不存在，避免覆盖历史记录。
  if (existsSync(archivedDirectory)) {
    return reject(
      'archive.target-exists',
      `归档目标已存在：${relativeArchive}；为避免覆盖历史记录，本次归档已取消，未修改任何文件。`,
    );
  }

  const applied = moveToArchive(cwd, changeId);
  if (!applied.ok) {
    return reject('archive.move-failed', applied.message);
  }

  if (options.json) {
    io.out(
      `${JSON.stringify(
        {
          version: 1,
          ok: true,
          changeId,
          archivedTo: relativeArchive,
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }

  const summaryLines = [`归档成功：${changeId}`];
  summaryLines.push(`已保留独立行为契约：${specFile}（未合并、未改写）。`);
  summaryLines.push(`变更目录已移动到：${relativeArchive}`);
  io.out(`${summaryLines.join('\n')}\n`);
  return 0;
}
