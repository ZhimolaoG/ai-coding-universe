import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ValidationIssue } from '../core/issues.js';
import { isValidChangeId } from '../core/proposal.js';
import { inspectReviewText } from '../core/review.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { usageError } from '../usage.js';
import { formatIssues, parseJsonChangeArgs } from './options.js';
import {
  readReviewHistory,
  reviewHistoryRelativePath,
} from './review-history.js';
import { listActiveChangeIds } from './verification-context.js';

const REVIEW_ARCHIVE_USAGE = 'acu review-archive --change <change-id> [--json]';

/**
 * 开始新一轮审核前，把当前 review.md 原样移入 review-history/NNN.md。
 * 只新建历史文件、从不覆盖已有历史；成功后当前 review.md 空缺，等待审核阶段撰写新一轮。
 */
export function runReviewArchive(
  argv: readonly string[],
  io: CliIo,
  runtime: CliRuntime,
): number {
  const parsed = parseJsonChangeArgs('review-archive', argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message, `用法：${REVIEW_ARCHIVE_USAGE}。`);
  }
  const options = parsed.value;
  if (options.changeId === undefined) {
    return usageError(
      io,
      'review-archive 需要 --change <change-id>，用于指定要归档上一轮审核报告的活跃变更。',
      `用法：${REVIEW_ARCHIVE_USAGE}。运行 acu --help 查看用法。`,
    );
  }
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

  if (!isValidChangeId(changeId)) {
    return reject(
      'change.invalid-id',
      `无效的变更 ID「${changeId}」：必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
    );
  }
  if (!listActiveChangeIds(cwd).includes(changeId)) {
    return reject(
      'change.not-found',
      `未找到活跃变更「${changeId}」。请检查 acu/changes/ 下的变更目录；已归档的变更不在审核历史范围内。`,
    );
  }

  const reviewFile = `acu/changes/${changeId}/review.md`;
  const reviewPath = join(cwd, 'acu', 'changes', changeId, 'review.md');
  if (!existsSync(reviewPath)) {
    return reject(
      'review-archive.missing-review',
      `没有可归档的当前审核报告 ${reviewFile}；请先由 /acu-review 撰写并校验本轮报告，再开始新一轮。`,
    );
  }
  let isFile = false;
  try {
    isFile = statSync(reviewPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return reject(
      'review-archive.review-unreadable',
      `无法读取 ${reviewFile}：当前审核报告必须是可读的普通文件，未修改任何文件。`,
    );
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(reviewPath);
  } catch {
    return reject(
      'review-archive.review-unreadable',
      `无法读取 ${reviewFile}：当前审核报告必须是可读的普通文件，未修改任何文件。`,
    );
  }
  const text = bytes.toString('utf8');

  const history = readReviewHistory(cwd, changeId);
  if (history.issues.length > 0) {
    return reject(
      'review-archive.history-invalid',
      `审核历史目录不能安全读取，未归档当前报告：`,
      history.issues,
    );
  }
  // 归档前只核对报告自身结构、阻塞编号与已归档轮次的关系；
  // 不按“当前”验证证据重验旧结论——旧报告冻结的是当时的证据快照。
  const inspection = inspectReviewText(text, {
    file: reviewFile,
    changeId,
    history: history.entries,
  });
  if (inspection.issues.length > 0) {
    return reject(
      'review-archive.invalid-report',
      `当前审核报告不合格，不能归档为历史（${reviewFile}）：`,
      inspection.issues,
    );
  }
  const report = inspection.report;
  if (report.historyFormat && report.blockerItems.some((item) => item.id === null)) {
    return reject(
      'review-archive.blockers-unidentified',
      `当前审核报告的阻塞项缺少稳定编号，无法在下一轮逐项核对关闭情况；请先在当前 review.md 中为每条阻塞项写上「B1：」「B2：」这样的稳定编号与轮次（当前报告尚未归档，可以补齐），再归档；不得改写已经归档的历史报告。`,
    );
  }
  const round = report.round ?? 1;
  const highestHistory = history.entries.at(-1)?.round ?? 0;
  if (round !== highestHistory + 1) {
    return reject(
      'review-archive.round-invalid',
      `当前报告轮次（第 ${round} 轮）与已归档历史（最高第 ${highestHistory} 轮）不连续；只有下一轮（第 ${
        highestHistory + 1
      } 轮）报告可以归档。请先补齐缺失历史或恢复正确轮次，未修改任何文件。`,
    );
  }

  const archivedFile = reviewHistoryRelativePath(changeId, round);
  const target = join(cwd, ...archivedFile.split('/'));
  if (existsSync(target)) {
    return reject(
      'review-archive.target-exists',
      `第 ${round} 轮审核历史已存在：${archivedFile}；为保留不可变历史，本次归档已取消，未修改任何文件。`,
    );
  }
  try {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes, { flag: 'wx' });
  } catch {
    return reject(
      'review-archive.write-failed',
      `无法写入审核历史 ${archivedFile}；本次未修改当前 review.md，历史也没有被覆盖。`,
    );
  }
  try {
    rmSync(reviewPath);
  } catch {
    try {
      rmSync(target, { force: true });
    } catch {
      // 回滚失败时仍报告原因；历史副本与当前报告同时存在等待人工检查。
    }
    return reject(
      'review-archive.write-failed',
      `已写入 ${archivedFile}，但无法移除当前 review.md；为避免两个最新版本，已尝试回滚历史副本，请检查文件状态后重试。`,
    );
  }

  if (options.json) {
    io.out(
      `${JSON.stringify(
        {
          version: 1,
          ok: true,
          changeId,
          archivedRound: round,
          archivedFile,
          nextRound: round + 1,
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }
  io.out(
    [
      `已归档第 ${round} 轮审核报告：${archivedFile}`,
      `请先在 ${reviewFile} 撰写第 ${round + 1} 轮报告（写「- 轮次：${round + 1}」），在「## 旧阻塞关闭核对」逐项写上一轮每个阻塞已关闭或未关闭及证据，最后运行 acu validate --change ${changeId}。`,
      '',
    ].join('\n'),
  );
  return 0;
}
