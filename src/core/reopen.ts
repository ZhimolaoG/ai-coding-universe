import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeIssue, type ValidationIssue } from './issues.js';
import { parseTasks, type TaskItem } from './tasks.js';

/** 重开记录文件的格式版本。 */
export const REOPEN_RECORD_VERSION = 1 as const;

/** 变更目录下保存重开记录的文件名。 */
export const REOPEN_FILE = 'reopens.json';

/** 重开记录编号：R 后接不带前导零的正整数。 */
export const REOPEN_ID_PATTERN = /^R[1-9]\d*$/u;

/** 被审核质疑的任务编号：T 后接不带前导零的正整数。 */
export const REOPEN_TASK_ID_PATTERN = /^T[1-9]\d*$/u;

/** 阻塞项稳定编号：B 后接不带前导零的正整数。 */
export const REOPEN_BLOCKER_ID_PATTERN = /^B[1-9]\d*$/u;

/**
 * 一条由实现阶段写入的重开记录：依据哪一轮最新审核的哪些阻塞项、以什么原因，
 * 把哪些已完成任务重开为未完成。旧证据、旧审核与旧记录都保持原样。
 */
export interface ReopenRecord {
  readonly version: typeof REOPEN_RECORD_VERSION;
  /** R1、R2……，唯一且只追加。 */
  readonly id: string;
  /** 最新审核直接质疑的不实任务。 */
  readonly targetTask: string;
  /** 被取消完成的任务：目标任务与依赖它且原已完成的全部后续任务。 */
  readonly reopenedTasks: readonly string[];
  /** 实现阶段记录的重开原因。 */
  readonly reason: string;
  /** 作为重开依据的审核轮次（当前最新 review.md 的轮次）。 */
  readonly reviewRound: number;
  /** 该轮审核中质疑目标任务的阻塞项稳定编号。 */
  readonly reviewBlockers: readonly string[];
  /** 重开时间（ISO 8601）。 */
  readonly reopenedAt: string;
}

export interface ReopenReadResult {
  readonly records: readonly ReopenRecord[];
  readonly issues: readonly ValidationIssue[];
}

/** 重开记录文件相对仓库根目录的路径。 */
export function reopensRelativeFile(changeId: string): string {
  return `acu/changes/${changeId}/${REOPEN_FILE}`;
}

/** 重开记录文件的绝对路径。 */
export function reopensFile(cwd: string, changeId: string): string {
  return join(cwd, 'acu', 'changes', changeId, REOPEN_FILE);
}

export function nextReopenId(records: readonly ReopenRecord[]): string {
  let maximum = 0;
  for (const record of records) {
    const number = Number.parseInt(/^R([1-9]\d*)$/u.exec(record.id)?.[1] ?? '', 10);
    if (Number.isFinite(number) && number > maximum) {
      maximum = number;
    }
  }
  return `R${maximum + 1}`;
}

/**
 * 计算一次重开影响的任务：直接目标，以及依赖图中所有（含间接）依赖目标的已完成任务。
 * 前置依赖不会被重开；不依赖目标的已完成任务保持完成。结果按任务清单顺序返回。
 */
export function collectReopenTasks(tasks: readonly TaskItem[], targetId: string): string[] | null {
  const target = tasks.find((task) => task.id === targetId);
  if (target === undefined) {
    return null;
  }
  const dependents = new Map<string, string[]>();
  for (const task of tasks) {
    for (const dependency of task.dependencies) {
      const existing = dependents.get(dependency) ?? [];
      existing.push(task.id);
      dependents.set(dependency, existing);
    }
  }
  const reached = new Set<string>([targetId]);
  const queue: string[] = [targetId];
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === undefined) {
      break;
    }
    for (const dependent of dependents.get(id) ?? []) {
      if (!reached.has(dependent)) {
        reached.add(dependent);
        queue.push(dependent);
      }
    }
  }
  return tasks
    .filter((task) => reached.has(task.id) && (task.id === targetId || task.done))
    .map((task) => task.id);
}

/**
 * 只把指定任务行的复选框从 [x]/[X] 改成 [ ]，保留其它内容、顺序与换行符。
 * 不新增、删除、重排或重新编号任务；非任务行与其它复选框不受影响。
 */
export function markTasksIncomplete(text: string, taskIds: readonly string[]): string {
  const wanted = new Set(taskIds);
  const lineNumbers = new Set(
    parseTasks(text)
      .filter((task) => wanted.has(task.id))
      .map((task) => task.line),
  );
  const pieces = text.split(/(\r?\n)/u);
  let lineNumber = 1;
  for (let index = 0; index < pieces.length; index += 2) {
    if (lineNumbers.has(lineNumber)) {
      pieces[index] = (pieces[index] ?? '').replace(
        /^(\s*[-*+]\s+\[)[xX](\])/u,
        '$1 $2',
      );
    }
    lineNumber += 1;
  }
  return pieces.join('');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function invalidRecordReason(entry: unknown): string | null {
  if (!isRecord(entry)) {
    return '记录必须是对象';
  }
  if (entry.version !== REOPEN_RECORD_VERSION) {
    return '不支持的版本';
  }
  if (typeof entry.id !== 'string' || !REOPEN_ID_PATTERN.test(entry.id)) {
    return '记录 ID 必须是 R 后接正整数';
  }
  if (typeof entry.targetTask !== 'string' || !REOPEN_TASK_ID_PATTERN.test(entry.targetTask)) {
    return 'targetTask 必须是 T 后接正整数';
  }
  if (!isStringArray(entry.reopenedTasks) || entry.reopenedTasks.length === 0) {
    return 'reopenedTasks 必须是非空任务编号数组';
  }
  if (new Set(entry.reopenedTasks).size !== entry.reopenedTasks.length) {
    return 'reopenedTasks 不得重复';
  }
  if (!entry.reopenedTasks.every((id) => REOPEN_TASK_ID_PATTERN.test(id))) {
    return 'reopenedTasks 的每一项必须是 T 后接正整数';
  }
  if (!entry.reopenedTasks.includes(entry.targetTask)) {
    return 'reopenedTasks 必须包含目标任务 targetTask';
  }
  if (typeof entry.reason !== 'string' || entry.reason.trim().length === 0) {
    return 'reason 必须是非空原因';
  }
  if (
    typeof entry.reviewRound !== 'number' ||
    !Number.isInteger(entry.reviewRound) ||
    entry.reviewRound < 1
  ) {
    return 'reviewRound 必须是大于 0 的整数';
  }
  if (!isStringArray(entry.reviewBlockers) || entry.reviewBlockers.length === 0) {
    return 'reviewBlockers 必须是非空阻塞项编号数组';
  }
  if (new Set(entry.reviewBlockers).size !== entry.reviewBlockers.length) {
    return 'reviewBlockers 不得重复';
  }
  if (!entry.reviewBlockers.every((id) => REOPEN_BLOCKER_ID_PATTERN.test(id))) {
    return 'reviewBlockers 的每一项必须是 B 后接正整数';
  }
  if (
    typeof entry.reopenedAt !== 'string' ||
    entry.reopenedAt.trim().length === 0 ||
    !Number.isFinite(Date.parse(entry.reopenedAt))
  ) {
    return 'reopenedAt 必须是 ISO 8601 时间';
  }
  return null;
}

/**
 * 只读读取某个变更的全部重开记录。文件不存在表示尚无重开。
 * 任何结构错误都以可定位的问题返回，不能把损坏的记录当作合法历史。
 */
export function readReopenRecords(cwd: string, changeId: string): ReopenReadResult {
  const path = reopensFile(cwd, changeId);
  const file = reopensRelativeFile(changeId);
  if (!existsSync(path)) {
    return { records: [], issues: [] };
  }
  const invalid = (reason: string, line?: number): ReopenReadResult => ({
    records: [],
    issues: [
      makeIssue({
        code: 'reopen.invalid-records',
        file,
        changeId,
        message: `重开记录文件 ${file} 不合法（${reason}）；不能用它作为任务重开的依据。`,
        ...(line === undefined ? {} : { line }),
      }),
    ],
  });
  let isFile = false;
  try {
    isFile = statSync(path).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return {
      records: [],
      issues: [
        makeIssue({
          code: 'reopen.unreadable',
          file,
          changeId,
          message: `无法读取 ${file}：重开记录必须是可读的普通文件。`,
        }),
      ],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return invalid('不是可读取的 JSON');
  }
  if (!isRecord(parsed)) {
    return invalid('顶层必须是对象');
  }
  if (parsed.version !== REOPEN_RECORD_VERSION) {
    return invalid('不支持的版本');
  }
  if (parsed.changeId !== changeId) {
    return invalid('changeId 与变更目录不一致');
  }
  if (!Array.isArray(parsed.records)) {
    return invalid('records 必须是数组');
  }
  const seen = new Set<string>();
  const records: ReopenRecord[] = [];
  for (const entry of parsed.records) {
    const id = isRecord(entry) && typeof entry.id === 'string' ? entry.id : undefined;
    const reason = invalidRecordReason(entry);
    if (reason !== null) {
      return invalid(id === undefined ? reason : `记录 ${id}：${reason}`);
    }
    const record = entry as unknown as ReopenRecord;
    if (seen.has(record.id)) {
      return invalid(`记录 ID ${record.id} 重复`);
    }
    seen.add(record.id);
    records.push(record);
  }
  return { records, issues: [] };
}

/** 追加并保存全部重开记录；旧记录原样保留，由命令层在核对最新审核后调用。 */
export function writeReopenRecords(
  cwd: string,
  changeId: string,
  records: readonly ReopenRecord[],
): void {
  const path = reopensFile(cwd, changeId);
  mkdirSync(join(cwd, 'acu', 'changes', changeId), { recursive: true });
  writeFileSync(
    path,
    `${JSON.stringify({ version: REOPEN_RECORD_VERSION, changeId, records }, null, 2)}\n`,
    'utf8',
  );
}
