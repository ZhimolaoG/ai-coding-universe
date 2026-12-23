import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
  statSync,
  writeFileSync, type Dirent,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { readConfiguredChecks, type ConfiguredCheck } from '../core/config.js';
import { makeIssue, type ValidationIssue } from '../core/issues.js';
import {
  planSpecMerge,
  type DeltaDocument,
  type MainSpecDocument,
  type PlannedSpecWrite,
} from '../core/main-spec.js';
import { scanMarkdown } from '../core/markdown.js';
import { isValidChangeId, parseProposalText } from '../core/proposal.js';
import { inspectReviewText } from '../core/review.js';
import { isValidCapabilityName, mainSpecRelativePath } from '../core/spec-delta.js';
import { parseTasks } from '../core/tasks.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { reasonOf, usageError } from '../usage.js';

interface ArchiveOptions {
  readonly json: boolean;
  readonly changeId: string;
}

type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

interface DocumentsResult {
  readonly documents: readonly MainSpecDocument[];
  readonly issues: readonly ValidationIssue[];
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

function formatIssue(issue: ValidationIssue): string {
  const location = issue.line === undefined ? issue.file : `${issue.file}:${issue.line}`;
  const scope = issue.changeId === undefined ? '' : `[变更 ${issue.changeId}] `;
  return `  ${scope}${location} [${issue.code}] ${issue.message}`;
}

function formatIssues(issues: readonly ValidationIssue[]): string {
  return issues.map((issue) => `${formatIssue(issue)}\n`).join('');
}

function isRealDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function sortedEntries(entries: readonly Dirent[]): Dirent[] {
  return [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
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

/**
 * 读取 acu/specs/<capability>/spec.md。目录结构不合法时返回问题，绝不继续合并。
 * 文本语法、编号唯一性与目标存在性由 core 的 planSpecMerge 统一校验。
 */
function readMainSpecDocuments(cwd: string): DocumentsResult {
  const specsDirectory = join(cwd, 'acu', 'specs');
  if (!existsSync(specsDirectory)) {
    return { documents: [], issues: [] };
  }
  if (!isRealDirectory(specsDirectory)) {
    return {
      documents: [],
      issues: [
        makeIssue({
          code: 'spec.unreadable',
          file: 'acu/specs',
          message: '无法读取 acu/specs：它必须是存放主规格的目录。',
        }),
      ],
    };
  }
  const issues: ValidationIssue[] = [];
  const documents: MainSpecDocument[] = [];
  let entries: Dirent[];
  try {
    entries = readdirSync(specsDirectory, { withFileTypes: true });
  } catch {
    return {
      documents: [],
      issues: [
        makeIssue({
          code: 'spec.unreadable',
          file: 'acu/specs',
          message: '无法读取 acu/specs：它必须是可读的目录。',
        }),
      ],
    };
  }
  for (const entry of sortedEntries(entries)) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const capabilityPath = `acu/specs/${entry.name}`;
    if (!entry.isDirectory()) {
      issues.push(
        makeIssue({
          code: 'spec.invalid-main-path',
          file: capabilityPath,
          message: `acu/specs/ 下只能包含 <capability>/spec.md 形式的主规格；发现文件「${capabilityPath}」。`,
        }),
      );
      continue;
    }
    if (!isValidCapabilityName(entry.name)) {
      issues.push(
        makeIssue({
          code: 'spec.invalid-capability',
          file: capabilityPath,
          message: `能力目录名「${entry.name}」不合法：能力名必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
        }),
      );
      continue;
    }
    let inner: Dirent[];
    try {
      inner = readdirSync(join(specsDirectory, entry.name), { withFileTypes: true });
    } catch {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file: mainSpecRelativePath(entry.name),
          message: `无法读取主规格目录 ${capabilityPath}/：它必须是可读的目录。`,
        }),
      );
      continue;
    }
    let specEntry: Dirent | undefined;
    for (const child of sortedEntries(inner)) {
      if (child.name.startsWith('.')) {
        continue;
      }
      if (child.name === 'spec.md') {
        specEntry = child;
        continue;
      }
      issues.push(
        makeIssue({
          code: 'spec.invalid-main-path',
          file: `${capabilityPath}/${child.name}`,
          message: `主规格目录中只能有 spec.md；发现「${capabilityPath}/${child.name}」。`,
        }),
      );
    }
    const file = mainSpecRelativePath(entry.name);
    if (specEntry === undefined) {
      issues.push(
        makeIssue({
          code: 'spec.missing-main-file',
          file,
          message: `能力目录 ${capabilityPath}/ 缺少 spec.md；主规格必须位于 ${file}。`,
        }),
      );
      continue;
    }
    if (!specEntry.isFile()) {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file,
          message: `无法读取主规格 ${file}：它必须是可读的普通文件。`,
        }),
      );
      continue;
    }
    const text = readRegularText(join(specsDirectory, entry.name, 'spec.md'));
    if (text === null) {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file,
          message: `无法读取主规格 ${file}：它必须是可读的普通文件。`,
        }),
      );
      continue;
    }
    documents.push({ capability: entry.name, file, text });
  }
  return { documents, issues };
}

/** 读取 acu/changes/<id>/specs/<capability>/spec.md；没有 specs 目录视为无规范增量。 */
function readDeltaDocuments(cwd: string, changeId: string): DocumentsResult {
  const specsDirectory = join(cwd, 'acu', 'changes', changeId, 'specs');
  if (!existsSync(specsDirectory)) {
    return { documents: [], issues: [] };
  }
  const issues: ValidationIssue[] = [];
  const documents: DeltaDocument[] = [];
  if (!isRealDirectory(specsDirectory)) {
    return {
      documents: [],
      issues: [
        makeIssue({
          code: 'spec.invalid-delta-path',
          file: `acu/changes/${changeId}/specs`,
          changeId,
          message: '规范增量必须位于 acu/changes/<change-id>/specs/<capability>/spec.md；acu/changes/<change-id>/specs 必须是目录。',
        }),
      ],
    };
  }
  let entries: Dirent[];
  try {
    entries = readdirSync(specsDirectory, { withFileTypes: true });
  } catch {
    return {
      documents: [],
      issues: [
        makeIssue({
          code: 'spec.unreadable',
          file: `acu/changes/${changeId}/specs`,
          changeId,
          message: `无法读取 acu/changes/${changeId}/specs：它必须是可读的目录。`,
        }),
      ],
    };
  }
  for (const entry of sortedEntries(entries)) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const capabilityPath = `acu/changes/${changeId}/specs/${entry.name}`;
    if (!entry.isDirectory()) {
      issues.push(
        makeIssue({
          code: 'spec.invalid-delta-path',
          file: capabilityPath,
          changeId,
          message: `规范增量必须位于 acu/changes/<change-id>/specs/<capability>/spec.md；发现不合法路径「${capabilityPath}」。`,
        }),
      );
      continue;
    }
    if (!isValidCapabilityName(entry.name)) {
      issues.push(
        makeIssue({
          code: 'spec.invalid-capability',
          file: capabilityPath,
          changeId,
          message: `能力目录名「${entry.name}」不合法：能力名必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
        }),
      );
      continue;
    }
    let inner: Dirent[];
    try {
      inner = readdirSync(join(specsDirectory, entry.name), { withFileTypes: true });
    } catch {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file: `${capabilityPath}/spec.md`,
          changeId,
          message: `无法读取能力目录 ${capabilityPath}/：它必须是可读的目录。`,
        }),
      );
      continue;
    }
    let specEntry: Dirent | undefined;
    for (const child of sortedEntries(inner)) {
      if (child.name.startsWith('.')) {
        continue;
      }
      if (child.name === 'spec.md') {
        specEntry = child;
        continue;
      }
      issues.push(
        makeIssue({
          code: 'spec.invalid-delta-path',
          file: `${capabilityPath}/${child.name}`,
          changeId,
          message: `规范增量只能是 acu/changes/<change-id>/specs/<capability>/spec.md；发现不合法路径「${capabilityPath}/${child.name}」。`,
        }),
      );
    }
    const file = `${capabilityPath}/spec.md`;
    if (specEntry === undefined) {
      issues.push(
        makeIssue({
          code: 'spec.missing-delta-file',
          file,
          changeId,
          message: `能力目录 ${capabilityPath}/ 缺少 spec.md；规范增量必须位于 ${file}。`,
        }),
      );
      continue;
    }
    if (!specEntry.isFile()) {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file,
          changeId,
          message: `无法读取规范增量 ${file}：它必须是可读的普通文件。`,
        }),
      );
      continue;
    }
    const text = readRegularText(join(specsDirectory, entry.name, 'spec.md'));
    if (text === null) {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file,
          changeId,
          message: `无法读取规范增量 ${file}：它必须是可读的普通文件。`,
        }),
      );
      continue;
    }
    documents.push({ capability: entry.name, file, text });
  }
  return { documents, issues };
}

const UNCHECKED_TASK_PATTERN = /^\s*[-*+]\s+\[\s\]/u;

interface AppliedWrite {
  readonly target: string;
  readonly originalBytes: Buffer | null;
}

/**
 * 把内存中已算好的主规格写入磁盘，再移动变更目录。
 * 任一写入或移动失败都恢复已改动的主规格并清理新建的空目录；返回失败原因。
 */
function applyArchive(
  cwd: string,
  changeId: string,
  writes: readonly PlannedSpecWrite[],
): { readonly ok: true } | { readonly ok: false; readonly message: string } {
  const applied: AppliedWrite[] = [];
  const createdDirectories: string[] = [];

  const mkdirTracked = (directory: string): void => {
    const missing: string[] = [];
    let current = directory;
    while (!existsSync(current)) {
      missing.push(current);
      const parent = dirname(current);
      if (parent === current) {
        break;
      }
      current = parent;
    }
    mkdirSync(directory, { recursive: true });
    for (const created of [...missing].reverse()) {
      createdDirectories.push(created);
    }
  };

  const rollbackFiles = (): string[] => {
    const failures: string[] = [];
    for (const entry of [...applied].reverse()) {
      try {
        if (entry.originalBytes === null) {
          rmSync(entry.target, { force: true });
        } else {
          const temporary = `${entry.target}.acu-restore-${process.pid}.tmp`;
          writeFileSync(temporary, entry.originalBytes);
          renameSync(temporary, entry.target);
        }
      } catch (error) {
        failures.push(`${entry.target}：${reasonOf(error)}`);
      }
    }
    return failures;
  };

  const rollbackDirectories = (): void => {
    for (const directory of [...createdDirectories].reverse()) {
      try {
        rmdirSync(directory);
      } catch {
        // 只清理本次新建且仍为空的目录；非空目录留给用户检查。
      }
    }
  };

  try {
    for (const write of writes) {
      const target = join(cwd, ...write.file.split('/'));
      const directory = dirname(target);
      mkdirTracked(directory);
      const originalBytes = existsSync(target) ? readFileSync(target) : null;
      const temporary = join(directory, `.spec.md.acu-archive-${process.pid}.tmp`);
      try {
        writeFileSync(temporary, write.text, 'utf8');
        renameSync(temporary, target);
      } catch (error) {
        rmSync(temporary, { force: true });
        throw error;
      }
      applied.push({ target, originalBytes });
    }

    const sourceDirectory = join(cwd, 'acu', 'changes', changeId);
    const archiveDirectory = join(cwd, 'acu', 'archive');
    const destination = join(archiveDirectory, changeId);
    mkdirTracked(archiveDirectory);
    if (existsSync(destination)) {
      throw new Error(`归档目标已存在：acu/archive/${changeId}`);
    }
    renameSync(sourceDirectory, destination);
    return { ok: true };
  } catch (error) {
    const rollbackFailures = rollbackFiles();
    rollbackDirectories();
    const rollbackNote =
      rollbackFailures.length === 0
        ? '本次已写入的主规格改动已全部恢复原样。'
        : `回滚未完全成功，请人工检查：${rollbackFailures.join('；')}。`;
    return {
      ok: false,
      message: `归档写入失败：${reasonOf(error)}。${rollbackNote}`,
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
  const inspection = inspectReviewText(reviewText, {
    file: reviewFile,
    changeId,
    checks: readChecks(cwd),
  });
  if (inspection.issues.length > 0) {
    return reject(
      'archive.review-invalid',
      `审核报告不合格，不能归档（${reviewFile}）：`,
      inspection.issues,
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
  const requiresTasks = flow.includes('任务清单');

  // ── 任务清单：流程要求时必须存在；存在时全部任务必须已完成 ──────────
  const tasksFile = `${relativeChange}/tasks.md`;
  const tasksText = readRegularText(join(changeDirectory, 'tasks.md'));
  if (tasksText === null) {
    if (existsSync(join(changeDirectory, 'tasks.md'))) {
      return reject(
        'archive.tasks-unreadable',
        `无法读取任务清单 ${tasksFile}：它必须是可读的普通文件，不能归档。`,
      );
    }
    if (requiresTasks) {
      return reject(
        'archive.missing-tasks',
        `适用流程包含「任务清单」，但缺少 ${tasksFile}；请先运行 /acu-tasks 拆分任务、实现并勾选全部任务后再归档。`,
      );
    }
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
    if (requiresTasks && tasks.length === 0) {
      return reject(
        'archive.tasks-empty',
        `适用流程包含「任务清单」，但 ${tasksFile} 中没有任何任务；请先运行 /acu-tasks 拆分任务并完成全部任务后再归档。`,
      );
    }
  }

  // ── 主规格与规范增量：读取后在内存中完成全部合并校验 ────────────────
  const mainDocs = readMainSpecDocuments(cwd);
  const deltaDocs = readDeltaDocuments(cwd, changeId);
  if (mainDocs.issues.length > 0 || deltaDocs.issues.length > 0) {
    return reject(
      'archive.invalid-spec-paths',
      '主规格或规范增量的目录结构不合法，不能安全合并；未修改任何文件：',
      [...mainDocs.issues, ...deltaDocs.issues],
    );
  }
  const plan = planSpecMerge({
    changeId,
    mainSpecs: mainDocs.documents,
    deltas: deltaDocs.documents,
  });
  if (plan.issues.length > 0) {
    return reject(
      'archive.merge-invalid',
      '规范增量合并校验失败，不能归档；未修改任何文件：',
      plan.issues,
    );
  }

  // 写入前再次确认归档目标不存在，避免覆盖历史记录。
  if (existsSync(archivedDirectory)) {
    return reject(
      'archive.target-exists',
      `归档目标已存在：${relativeArchive}；为避免覆盖历史记录，本次归档已取消，未修改任何文件。`,
    );
  }

  const applied = applyArchive(cwd, changeId, plan.writes);
  if (!applied.ok) {
    return reject('archive.write-failed', applied.message);
  }

  const mergedCapabilities = plan.writes.map((write) => write.capability);
  if (options.json) {
    io.out(
      `${JSON.stringify(
        {
          version: 1,
          ok: true,
          changeId,
          archivedTo: relativeArchive,
          capabilities: mergedCapabilities,
          mainSpecs: plan.writes.map((write) => write.file),
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }

  const summaryLines = [`归档成功：${changeId}`];
  if (plan.writes.length > 0) {
    summaryLines.push(
      `已合并 ${mergedCapabilities.length} 个能力的规范增量到主规格：${mergedCapabilities.join('、')}。`,
    );
    summaryLines.push(`更新的主规格：${plan.writes.map((write) => write.file).join('、')}。`);
  } else {
    summaryLines.push('没有需要写入的主规格变化（无规范增量或增量为空）。');
  }
  summaryLines.push(`变更目录已移动到：${relativeArchive}`);
  io.out(`${summaryLines.join('\n')}\n`);
  return 0;
}
