import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { makeIssue, type ValidationIssue } from '../core/issues.js';
import {
  REVIEW_HISTORY_DIRECTORY,
  reviewHistoryFileName,
  type ReviewHistoryRound,
} from '../core/review.js';

export interface ReviewHistorySnapshot {
  readonly entries: readonly ReviewHistoryRound[];
  readonly issues: readonly ValidationIssue[];
}

/** 变更的审核历史目录（绝对路径）。 */
export function reviewHistoryDirectory(cwd: string, changeId: string): string {
  return join(cwd, 'acu', 'changes', changeId, REVIEW_HISTORY_DIRECTORY);
}

/** 第 N 轮历史报告相对仓库根目录的路径。 */
export function reviewHistoryRelativePath(changeId: string, round: number): string {
  return `acu/changes/${changeId}/${REVIEW_HISTORY_DIRECTORY}/${reviewHistoryFileName(round)}`;
}

/**
 * 只读读取某个变更的全部历史审核轮次，按轮次排序。目录不存在视为尚无历史。
 * 文件名决定轮次；每个文件必须命名为 001.md、002.md……（至少三位，无多余前导零）。
 */
export function readReviewHistory(cwd: string, changeId: string): ReviewHistorySnapshot {
  const directory = reviewHistoryDirectory(cwd, changeId);
  const relativeDirectory = `acu/changes/${changeId}/${REVIEW_HISTORY_DIRECTORY}`;
  if (!existsSync(directory)) {
    return { entries: [], issues: [] };
  }
  const issues: ValidationIssue[] = [];
  let names: string[];
  try {
    if (!statSync(directory).isDirectory()) {
      throw new Error('not a directory');
    }
    names = readdirSync(directory, { withFileTypes: true })
      .map((entry) => {
        if (!entry.isFile()) {
          issues.push(
            makeIssue({
              code: 'review.history-unreadable',
              file: `${relativeDirectory}/${entry.name}`,
              changeId,
              message: `审核历史 ${relativeDirectory}/${entry.name} 必须是保存旧报告原文的普通文件；不能是目录或其它类型。`,
            }),
          );
          return null;
        }
        return entry.name;
      })
      .filter((name): name is string => name !== null)
      .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  } catch {
    return {
      entries: [],
      issues: [
        makeIssue({
          code: 'review.history-unreadable',
          file: relativeDirectory,
          changeId,
          message: `无法读取审核历史目录 ${relativeDirectory}；旧审核报告必须保存在可读的普通目录中。`,
        }),
      ],
    };
  }

  const entries: ReviewHistoryRound[] = [];
  for (const name of names) {
    const file = `${relativeDirectory}/${name}`;
    const match = /^([0-9]+)\.md$/u.exec(name);
    if (match?.[1] === undefined) {
      issues.push(
        makeIssue({
          code: 'review.history-invalid',
          file,
          changeId,
          message: `审核历史文件名「${name}」不合法；每份旧报告必须命名为 001.md、002.md……（文件名即轮次号，至少补零到三位）。`,
        }),
      );
      continue;
    }
    const round = Number.parseInt(match[1], 10);
    if (round < 1 || reviewHistoryFileName(round) !== name) {
      issues.push(
        makeIssue({
          code: 'review.history-invalid',
          file,
          changeId,
          message: `审核历史文件名「${name}」不合法；轮次必须是从 1 开始的正整数，并规范地补零到至少三位（001.md、002.md……）。`,
        }),
      );
      continue;
    }
    let text: string;
    try {
      text = readFileSync(join(directory, name), 'utf8');
    } catch {
      issues.push(
        makeIssue({
          code: 'review.history-unreadable',
          file,
          changeId,
          message: `无法读取历史审核报告 ${file}；旧报告必须保留为可读的完整原文。`,
        }),
      );
      continue;
    }
    entries.push({ round, file, text });
  }
  entries.sort((left, right) => left.round - right.round);
  return { entries, issues };
}
