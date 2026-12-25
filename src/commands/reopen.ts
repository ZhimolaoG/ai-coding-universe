import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ValidationIssue } from '../core/issues.js';
import { isValidChangeId } from '../core/proposal.js';
import {
  collectReopenTasks,
  markTasksIncomplete,
  nextReopenId,
  readReopenRecords,
  reopensFile,
  reopensRelativeFile,
  writeReopenRecords,
  type ReopenRecord,
} from '../core/reopen.js';
import { inspectReviewText } from '../core/review.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { usageError } from '../usage.js';
import { formatIssues, parseCommandArgs } from './options.js';
import { readReviewHistory } from './review-history.js';
import {
  listActiveChangeIds,
  loadVerificationContext,
  loadVerificationState,
  readConfiguredChecksFromProject,
} from './verification-context.js';

const REOPEN_USAGE =
  'acu reopen --change <change-id> --task <T#> --reason <text> [--json]';

/**
 * 实现阶段依据当前最新审核重开不实任务：
 * 只接受最新 review.md 中带「不实任务：T#；关联验证项：V#」的阻塞项授权，
 * 重开目标任务及依赖它且已完成的全部后续任务，追加原因/审核/受影响任务记录。
 * 不修改审核报告或旧证据，不新增任务，也不接受仅证据过期的阻塞作为重开依据。
 */
export function runReopen(
  argv: readonly string[],
  io: CliIo,
  runtime: CliRuntime,
): number {
  const parsed = parseCommandArgs(argv, {
    command: 'reopen',
    flags: ['json'],
    values: [
      {
        name: 'change',
        missingValue: '--change 需要一个变更 ID，例如 --change add-login。',
        duplicateMessage: '--change 只能指定一次。',
      },
      {
        name: 'task',
        missingValue: '--task 需要一个任务编号，例如 --task T2。',
        duplicateMessage: '--task 只能指定一次。',
      },
      {
        name: 'reason',
        missingValue: '--reason 需要说明重开原因，例如 --reason "审核 B1 证明 T2 未完成"。',
        duplicateMessage: '--reason 只能指定一次。',
      },
    ],
  });
  if (!parsed.ok) {
    return usageError(io, parsed.message, `用法：${REOPEN_USAGE}。`);
  }
  const json = parsed.value.flags.includes('json');
  const changeId = parsed.value.values.get('change')?.[0];
  const taskId = parsed.value.values.get('task')?.[0];
  const reason = parsed.value.values.get('reason')?.[0];
  if (changeId === undefined || taskId === undefined || reason === undefined) {
    const missing =
      changeId === undefined
        ? 'reopen 需要 --change <change-id>。'
        : taskId === undefined
          ? 'reopen 需要 --task <T#>，取自最新审核阻塞项的「不实任务：」。'
          : 'reopen 需要 --reason <text>，记录为什么依据最新审核重开。';
    return usageError(io, missing, `用法：${REOPEN_USAGE}。运行 acu --help 查看用法。`);
  }
  if (!/^T[1-9]\d*$/u.test(taskId)) {
    return usageError(
      io,
      `无效的任务编号「${taskId}」：任务编号必须是 T 后接不带前导零的正整数（T1、T2……）。`,
      `用法：${REOPEN_USAGE}。`,
    );
  }
  if (reason.trim().length === 0) {
    return usageError(io, 'reopen 的 --reason 不能为空。', `用法：${REOPEN_USAGE}。`);
  }
  if (!isValidChangeId(changeId)) {
    return usageError(
      io,
      `无效的变更 ID「${changeId}」：必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
      `用法：${REOPEN_USAGE}。`,
    );
  }

  const cwd = runtime.cwd;
  const reject = (
    code: string,
    message: string,
    issues: readonly ValidationIssue[] = [],
  ): number => {
    if (json) {
      io.out(
        `${JSON.stringify(
          {
            version: 1,
            ok: false,
            code,
            message,
            changeId,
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

  if (!listActiveChangeIds(cwd).includes(changeId)) {
    return reject(
      'change.not-found',
      `未找到活跃变更「${changeId}」。请检查 acu/changes/ 下的变更目录；已归档的变更不能重开任务。`,
    );
  }

  const context = loadVerificationContext(cwd, changeId);
  if (context.issues.length > 0) {
    return reject('reopen.invalid-tasks', '任务清单或验证项不合法，未重开任何任务：', context.issues);
  }
  if (context.tasksText === null) {
    return reject(
      'reopen.tasks-missing',
      `变更 ${changeId} 没有任务清单 acu/changes/${changeId}/tasks.md；没有可重开的任务。`,
    );
  }
  const targetTask = context.tasks.find((task) => task.id === taskId);
  if (targetTask === undefined) {
    return reject(
      'reopen.task-not-found',
      `任务 ${taskId} 不在当前任务清单中；不能重开、重排或新增任务。`,
    );
  }

  const reviewFile = `acu/changes/${changeId}/review.md`;
  const reviewPath = join(cwd, 'acu', 'changes', changeId, 'review.md');
  let reviewIsFile = false;
  try {
    reviewIsFile = statSync(reviewPath).isFile();
  } catch {
    reviewIsFile = false;
  }
  if (!existsSync(reviewPath) || !reviewIsFile) {
    return reject(
      'reopen.review-missing',
      `没有可依据的最新审核报告 ${reviewFile}；重开已勾选任务必须由当前最新 review.md 中的「不实任务：」阻塞项授权，请先由 /acu-review 撰写并校验本轮报告。`,
    );
  }
  let reviewText: string;
  try {
    reviewText = readFileSync(reviewPath, 'utf8');
  } catch {
    return reject(
      'reopen.review-unreadable',
      `无法读取最新审核报告 ${reviewFile}；未重开任何任务。`,
    );
  }

  const history = readReviewHistory(cwd, changeId);
  if (history.issues.length > 0) {
    return reject(
      'reopen.review-history-invalid',
      '审核历史目录不能安全读取，未重开任何任务：',
      history.issues,
    );
  }
  const loadedState = loadVerificationState(cwd, changeId);
  if (loadedState.state === null) {
    return reject('reopen.invalid-state', '当前验证状态无法可靠计算，未重开任何任务：', loadedState.issues);
  }
  let inspection;
  try {
    inspection = inspectReviewText(reviewText, {
      file: reviewFile,
      changeId,
      checks: readConfiguredChecksFromProject(cwd),
      verificationState: loadedState.state,
      history: history.entries,
    });
  } catch {
    return reject(
      'reopen.review-unreadable',
      `无法读取最新审核报告 ${reviewFile}；未重开任何任务。`,
    );
  }
  if (inspection.issues.length > 0) {
    return reject(
      'reopen.review-invalid',
      `最新审核报告 ${reviewFile} 不合格，不能作为重开依据：`,
      inspection.issues,
    );
  }
  const report = inspection.report;
  const authorizing = report.blockerItems.filter((item) => item.falseTasks.includes(taskId));
  if (authorizing.length === 0) {
    return reject(
      'reopen.task-not-challenged',
      `最新审核（第 ${report.round ?? 1} 轮）没有任何阻塞项把任务 ${taskId} 写成「不实任务：${taskId}」；仅验证证据过期时只能重新运行验证，不能取消任务完成。审核未质疑的任务也不能重开。`,
    );
  }
  if (authorizing.some((item) => item.id === null)) {
    return reject(
      'reopen.review-blockers-unidentified',
      '最新审核中质疑任务的阻塞项缺少稳定阻塞编号 B#，无法在重开记录中关联审核；请先在最新 review.md 中补齐稳定编号并校验，不得改写已归档旧报告。',
    );
  }
  if (!targetTask.done) {
    return reject(
      'reopen.task-not-completed',
      `任务 ${taskId} 当前已是未完成（[ ]）；重开只取消已完成任务的完成状态，不重复写入记录。`,
    );
  }

  const reopenedTasks = collectReopenTasks(context.tasks, taskId);
  if (reopenedTasks === null || !reopenedTasks.includes(taskId)) {
    return reject('reopen.task-not-found', `任务 ${taskId} 不在当前任务清单中；未重开任何任务。`);
  }
  const saved = readReopenRecords(cwd, changeId);
  if (saved.issues.length > 0) {
    return reject('reopen.invalid-records', '已有重开记录不合法，未重开任何任务：', saved.issues);
  }
  const record: ReopenRecord = {
    version: 1,
    id: nextReopenId(saved.records),
    targetTask: taskId,
    reopenedTasks,
    reason: reason.trim(),
    reviewRound: report.round ?? 1,
    reviewBlockers: authorizing.flatMap((item) => (item.id === null ? [] : [item.id])),
    reopenedAt: new Date().toISOString(),
  };
  const updatedTasks = markTasksIncomplete(context.tasksText, reopenedTasks);
  const tasksPath = join(cwd, 'acu', 'changes', changeId, 'tasks.md');
  const tasksFile = `acu/changes/${changeId}/tasks.md`;
  const reopensPath = reopensFile(cwd, changeId);
  let originalReopens: string | null = null;
  try {
    originalReopens = existsSync(reopensPath) ? readFileSync(reopensPath, 'utf8') : null;
  } catch {
    originalReopens = null;
  }
  try {
    writeFileSync(tasksPath, updatedTasks, 'utf8');
  } catch {
    return reject(
      'reopen.write-failed',
      `无法写入更新后的任务清单 ${tasksFile}；未取消任何任务的完成状态，也未写入重开记录。`,
    );
  }
  try {
    writeReopenRecords(cwd, changeId, [...saved.records, record]);
  } catch {
    try {
      writeFileSync(tasksPath, context.tasksText, 'utf8');
    } catch {
      // 回滚是失败路径上的尽力而为；下方仍报告写入失败，不声称重开已生效。
    }
    try {
      if (originalReopens === null) {
        rmSync(reopensPath, { force: true });
      } else {
        writeFileSync(reopensPath, originalReopens, 'utf8');
      }
    } catch {
      // 忽略回滚中的二次错误。
    }
    return reject(
      'reopen.write-failed',
      `无法写入重开记录 ${reopensRelativeFile(changeId)}；已尝试恢复任务清单原状，重开未生效。`,
    );
  }

  if (json) {
    io.out(`${JSON.stringify({ version: 1, ok: true, changeId, record }, null, 2)}\n`);
    return 0;
  }
  const lines = [
    `已依据最新审核第 ${record.reviewRound} 轮（${record.reviewBlockers.join('、')}）重开任务：${record.reopenedTasks.join('、')}`,
    `直接质疑的任务：${record.targetTask}`,
    `重开原因：${record.reason}`,
    `重开记录：${record.id}（${reopensRelativeFile(changeId)}）`,
    '旧证据、旧审核与旧审核历史保持原样；未新增任何任务。需要新的修复工作时，请回到 /acu-tasks 由用户确认增加回归任务。',
  ];
  io.out(`${lines.join('\n')}\n`);
  return 0;
}
