import { existsSync, readFileSync, readdirSync, statSync, type Dirent } from 'node:fs';
import { join } from 'node:path';
import type { ValidationIssue } from './core/issues.js';
import { specRelativeFile } from './core/spec.js';

/**
 * 行为契约的只读 I/O 适配。路径、文件形状与内容规则由 core 判断；
 * 这里只负责把磁盘事实读成文本并报告缺失、不可读或旧布局。
 */

function isRegularFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function readRegularText(path: string): string | null {
  try {
    return isRegularFile(path) ? readFileSync(path, 'utf8') : null;
  } catch {
    return null;
  }
}

/** 旧的按能力拆分布局：acu/changes/<id>/specs/<capability>/spec.md。 */
function hasLegacySpecDelta(cwd: string, changeId: string): boolean {
  const specsDirectory = join(cwd, 'acu', 'changes', changeId, 'specs');
  let entries: Dirent[];
  try {
    entries = readdirSync(specsDirectory, { withFileTypes: true });
  } catch {
    return false;
  }
  return entries.some(
    (entry) =>
      entry.isDirectory() &&
      !entry.name.startsWith('.') &&
      isRegularFile(join(specsDirectory, entry.name, 'spec.md')),
  );
}

export interface SpecFileRead {
  readonly text: string | null;
  readonly issues: readonly ValidationIssue[];
}

/**
 * 读取一个活跃变更唯一的 `spec.md`。文件不存在时区分“还没写”与“仍是旧布局”；
 * 旧布局只报告迁移要求，不自动改写任何历史或活跃产物。
 */
export function readSpecFile(
  cwd: string,
  changeId: string,
  options: { readonly allowMissing?: boolean } = {},
): SpecFileRead {
  const file = specRelativeFile(changeId);
  const path = join(cwd, 'acu', 'changes', changeId, 'spec.md');
  const legacy = hasLegacySpecDelta(cwd, changeId);
  const issues: ValidationIssue[] = [];

  if (!existsSync(path)) {
    if (legacy) {
      issues.push({
        code: 'spec.legacy-layout',
        file: `acu/changes/${changeId}/specs`,
        changeId,
        message: `旧规范增量布局不再受支持：行为契约必须位于 ${file}。请把本次仍有效的需求整理为独立的「# <变更标题> 行为契约」，删除操作小节，不用合并任何旧规格，也不改写归档历史。`,
      });
    } else if (options.allowMissing !== true) {
      issues.push({
        code: 'spec.missing',
        file,
        changeId,
        message: `活跃变更 ${changeId} 缺少行为契约 ${file}；请先运行 /acu-spec 编写本次变更的独立需求与验收场景。`,
      });
    }
    return { text: null, issues };
  }

  if (!isRegularFile(path)) {
    issues.push({
      code: 'spec.unreadable',
      file,
      changeId,
      message: `无法读取行为契约 ${file}：它必须是可读的普通文件。`,
    });
    return { text: null, issues };
  }
  const text = readRegularText(path);
  if (text === null) {
    issues.push({
      code: 'spec.unreadable',
      file,
      changeId,
      message: `无法读取行为契约 ${file}：它必须是可读的普通文件。`,
    });
  }
  if (legacy) {
    issues.push({
      code: 'spec.legacy-layout',
      file: `acu/changes/${changeId}/specs`,
      changeId,
      message: `变更 ${changeId} 同时保留旧规范增量目录 acu/changes/${changeId}/specs；每次变更只能有一份独立的 ${file}。请确认迁移后移除旧文件，不把旧增量合并进新契约。`,
    });
  }
  return { text, issues };
}

/** 状态推断只读判断：当前变更是否已有可读的独立行为契约。 */
export function hasSpecFile(cwd: string, changeId: string): boolean {
  return readRegularText(join(cwd, 'acu', 'changes', changeId, 'spec.md')) !== null;
}
