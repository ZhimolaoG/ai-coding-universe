import { existsSync, readFileSync, readdirSync, statSync, type Dirent } from 'node:fs';
import { join } from 'node:path';
import type { DeltaDocument, SpecDirectorySnapshot, SpecTreeEntry } from './core/spec-files.js';
import {
  collectArchivedRequirementIds,
  inspectDeltaSpecTree,
} from './core/spec-files.js';

/**
 * 命令层共用的只读 I/O 适配：把目录与文件文本读成快照交给 core 纯函数判断。
 * 这里不做任何路径合法性、文件形状或编号规则判断。
 */

function readEntry(directory: string, entry: Dirent): SpecTreeEntry {
  if (entry.isDirectory()) {
    let children: SpecTreeEntry[] | null;
    try {
      const innerDirectory = join(directory, entry.name);
      children = readdirSync(innerDirectory, { withFileTypes: true }).map((child) =>
        readEntry(innerDirectory, child),
      );
    } catch {
      children = null;
    }
    return { name: entry.name, kind: 'directory', children };
  }
  if (entry.isFile()) {
    let text: string | null;
    try {
      text = readFileSync(join(directory, entry.name), 'utf8');
    } catch {
      text = null;
    }
    return { name: entry.name, kind: 'file', text };
  }
  return { name: entry.name, kind: 'other' };
}

/** 读取一个目录的只读快照；不存在、不是目录或无法列出分别对应不同状态。 */
export function snapshotSpecDirectory(directory: string): SpecDirectorySnapshot {
  if (!existsSync(directory)) {
    return { state: 'missing' };
  }
  let isDirectory = false;
  try {
    isDirectory = statSync(directory).isDirectory();
  } catch {
    isDirectory = false;
  }
  if (!isDirectory) {
    return { state: 'not-directory' };
  }
  let entries: SpecTreeEntry[];
  try {
    entries = readdirSync(directory, { withFileTypes: true }).map((entry) =>
      readEntry(directory, entry),
    );
  } catch {
    return { state: 'unreadable' };
  }
  return { state: 'directory', entries };
}

/**
 * 读取 acu/archive/ 中全部已归档变更的规范增量，收集历史使用过的需求编号。
 * 读不到的目录按“没有历史”处理；归档历史只用于禁止复用编号，不报告旧产物的格式问题。
 */
export function readArchivedRequirementIds(cwd: string): readonly string[] {
  const archiveRoot = join(cwd, 'acu', 'archive');
  let entries: Dirent[];
  try {
    entries = readdirSync(archiveRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  const documents: DeltaDocument[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) {
      continue;
    }
    const inspection = inspectDeltaSpecTree(
      entry.name,
      snapshotSpecDirectory(join(archiveRoot, entry.name, 'specs')),
    );
    documents.push(...inspection.documents);
  }
  return collectArchivedRequirementIds(documents);
}
