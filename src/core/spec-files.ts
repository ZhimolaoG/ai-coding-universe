import { makeIssue, type ValidationIssue } from './issues.js';
import { isValidChangeId } from './proposal.js';
import { parseRequirementBlocks } from './requirement.js';
import { isValidSlug } from './slug.js';
import {
  mainSpecRelativePath,
  parseSpecDelta,
  validateMainSpecText,
  validateSpecDeltaTargets,
  validateSpecDeltaText,
  type MainSpecSummary,
  type SpecDelta,
} from './spec-delta.js';

/**
 * 规范目录的只读快照：命令层只负责读目录与文件文本，
 * 目录/文件形状、路径合法性与编号唯一性的判断全部由本模块的纯函数完成。
 */

export type SpecTreeEntryKind = 'file' | 'directory' | 'other';

/** 一个目录项或文件项；目录带已列出的子项，普通文件带已读出的文本。 */
export interface SpecTreeEntry {
  readonly name: string;
  readonly kind: SpecTreeEntryKind;
  /** 目录项：已读取的直接子项；null 表示该目录无法列出。 */
  readonly children?: readonly SpecTreeEntry[] | null;
  /** 普通文件项：已读取的 UTF-8 文本；null 表示该文件无法读取。 */
  readonly text?: string | null;
}

export type SpecDirectorySnapshot =
  | { readonly state: 'missing' }
  | { readonly state: 'not-directory' }
  | { readonly state: 'unreadable' }
  | { readonly state: 'directory'; readonly entries: readonly SpecTreeEntry[] };

/** 一份已读取到内存的主规格文本（路径为相对项目根目录的 POSIX 路径）。 */
export interface MainSpecDocument {
  readonly capability: string;
  readonly file: string;
  readonly text: string;
}

/** 一份已读取到内存的规范增量文本。 */
export interface DeltaDocument {
  readonly capability: string;
  readonly file: string;
  readonly text: string;
  readonly changeId?: string;
}

export interface MainSpecTreeInspection {
  readonly documents: readonly MainSpecDocument[];
  readonly issues: readonly ValidationIssue[];
}

export interface DeltaTreeInspection {
  readonly documents: readonly DeltaDocument[];
  readonly issues: readonly ValidationIssue[];
}

function sortedByName<T extends { readonly name: string }>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * 校验 acu/specs 的目录形状并取出全部主规格文档。
 * 规则：只有 <capability>/spec.md；能力目录名必须合法；隐藏项被忽略。
 */
export function inspectMainSpecTree(snapshot: SpecDirectorySnapshot): MainSpecTreeInspection {
  const documents: MainSpecDocument[] = [];
  const issues: ValidationIssue[] = [];
  const push = (code: string, file: string, message: string): void => {
    issues.push(makeIssue({ code, file, message }));
  };
  if (snapshot.state === 'missing') {
    return { documents, issues };
  }
  if (snapshot.state === 'not-directory') {
    push('spec.unreadable', 'acu/specs', '无法读取 acu/specs：它必须是存放主规格的目录。');
    return { documents, issues };
  }
  if (snapshot.state === 'unreadable') {
    push('spec.unreadable', 'acu/specs', '无法读取 acu/specs：它必须是可读的目录。');
    return { documents, issues };
  }

  for (const entry of sortedByName(snapshot.entries)) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const capabilityPath = `acu/specs/${entry.name}`;
    if (entry.kind !== 'directory') {
      push(
        'spec.invalid-main-path',
        capabilityPath,
        `acu/specs/ 下只能包含 <capability>/spec.md 形式的主规格；发现文件「${capabilityPath}」。`,
      );
      continue;
    }
    if (!isValidSlug(entry.name)) {
      push(
        'spec.invalid-capability',
        capabilityPath,
        `能力目录名「${entry.name}」不合法：能力名必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
      );
      continue;
    }
    const file = mainSpecRelativePath(entry.name);
    if (entry.children == null) {
      push(
        'spec.unreadable',
        file,
        `无法读取主规格目录 ${capabilityPath}/：它必须是可读的目录。`,
      );
      continue;
    }
    let specEntry: SpecTreeEntry | undefined;
    for (const child of sortedByName(entry.children)) {
      if (child.name.startsWith('.')) {
        continue;
      }
      if (child.name === 'spec.md') {
        specEntry = child;
        continue;
      }
      push(
        'spec.invalid-main-path',
        `${capabilityPath}/${child.name}`,
        `主规格目录中只能有 spec.md；发现「${capabilityPath}/${child.name}」。`,
      );
    }
    if (specEntry === undefined) {
      push(
        'spec.missing-main-file',
        file,
        `能力目录 ${capabilityPath}/ 缺少 spec.md；主规格必须位于 ${file}。`,
      );
      continue;
    }
    if (specEntry.kind !== 'file' || specEntry.text == null) {
      push('spec.unreadable', file, `无法读取主规格 ${file}：它必须是可读的普通文件。`);
      continue;
    }
    documents.push({ capability: entry.name, file, text: specEntry.text });
  }
  return { documents, issues };
}

/**
 * 校验 acu/changes/<change-id>/specs 的目录形状并取出全部规范增量文档。
 * 缺失 specs 目录视为该变更还没有规范增量。
 */
export function inspectDeltaSpecTree(
  changeId: string,
  snapshot: SpecDirectorySnapshot,
): DeltaTreeInspection {
  const documents: DeltaDocument[] = [];
  const issues: ValidationIssue[] = [];
  const push = (code: string, file: string, message: string, withChange = true): void => {
    issues.push(
      makeIssue({
        code,
        file,
        message,
        ...(withChange ? { changeId } : {}),
      }),
    );
  };
  if (snapshot.state === 'missing') {
    return { documents, issues };
  }
  const specsPath = `acu/changes/${changeId}/specs`;
  if (!isValidChangeId(changeId)) {
    push(
      'spec.invalid-change-id',
      specsPath,
      `规范增量所在的变更目录名「${changeId}」不合法：变更 ID 必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
    );
    return { documents, issues };
  }
  if (snapshot.state === 'not-directory') {
    push(
      'spec.invalid-delta-path',
      specsPath,
      '规范增量必须位于 acu/changes/<change-id>/specs/<capability>/spec.md；acu/changes/<change-id>/specs 必须是目录。',
    );
    return { documents, issues };
  }
  if (snapshot.state === 'unreadable') {
    push('spec.unreadable', specsPath, `无法读取 ${specsPath}：它必须是可读的目录。`);
    return { documents, issues };
  }

  for (const entry of sortedByName(snapshot.entries)) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const capabilityPath = `${specsPath}/${entry.name}`;
    if (entry.kind !== 'directory') {
      push(
        'spec.invalid-delta-path',
        capabilityPath,
        `规范增量必须位于 acu/changes/<change-id>/specs/<capability>/spec.md；发现不合法路径「${capabilityPath}」。`,
      );
      continue;
    }
    if (!isValidSlug(entry.name)) {
      push(
        'spec.invalid-capability',
        capabilityPath,
        `能力目录名「${entry.name}」不合法：能力名必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
      );
      continue;
    }
    const directoryPath = `${capabilityPath}/`;
    if (entry.children == null) {
      push(
        'spec.unreadable',
        capabilityPath,
        `无法读取能力目录 ${directoryPath}：它必须是可读的目录。`,
      );
      continue;
    }
    let specEntry: SpecTreeEntry | undefined;
    for (const child of sortedByName(entry.children)) {
      if (child.name.startsWith('.')) {
        continue;
      }
      if (child.name === 'spec.md') {
        specEntry = child;
        continue;
      }
      push(
        'spec.invalid-delta-path',
        `${capabilityPath}/${child.name}`,
        `规范增量只能是 acu/changes/<change-id>/specs/<capability>/spec.md；发现不合法路径「${capabilityPath}/${child.name}」。`,
      );
    }
    const file = `${capabilityPath}/spec.md`;
    if (specEntry === undefined) {
      push(
        'spec.missing-delta-file',
        file,
        `能力目录 ${directoryPath} 缺少 spec.md；规范增量必须位于 ${file}。`,
      );
      continue;
    }
    if (specEntry.kind !== 'file' || specEntry.text == null) {
      push('spec.unreadable', file, `无法读取规范增量 ${file}：它必须是可读的普通文件。`);
      continue;
    }
    documents.push({ capability: entry.name, file, text: specEntry.text, changeId });
  }
  return { documents, issues };
}

/** 校验全部主规格的语法与跨主规格编号唯一性，并返回目标校验需要的摘要。 */
export function validateMainSpecDocuments(
  documents: readonly MainSpecDocument[],
): { readonly issues: readonly ValidationIssue[]; readonly summaries: readonly MainSpecSummary[] } {
  const issues: ValidationIssue[] = [];
  const summaries: MainSpecSummary[] = [];
  const locations = new Map<string, Array<{ readonly file: string; readonly line: number }>>();

  for (const document of documents) {
    issues.push(...validateMainSpecText(document.text, { file: document.file }));
    const blocks = parseRequirementBlocks(document.text);
    summaries.push({
      capability: document.capability,
      file: document.file,
      ids: [...new Set(blocks.map((block) => block.id))],
    });
    for (const block of blocks) {
      const list = locations.get(block.id) ?? [];
      if (!list.some((location) => location.file === document.file)) {
        list.push({ file: document.file, line: block.line });
      }
      locations.set(block.id, list);
    }
  }

  for (const [id, list] of locations) {
    if (list.length <= 1) {
      continue;
    }
    const files = list
      .map((location) => location.file)
      .sort()
      .join('、');
    for (const location of list) {
      issues.push(
        makeIssue({
          code: 'spec.duplicate-requirement-id',
          file: location.file,
          line: location.line,
          message: `需求编号 ${id} 在多个主规格中重复出现：${files}；需求编号必须在全仓库唯一。`,
        }),
      );
    }
  }
  return { issues, summaries };
}

export interface RequirementOccurrence {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly changeId?: string;
}

/** 已解析的规范增量及其需求编号摘要。 */
export interface AnalyzedDeltaDocument {
  readonly document: DeltaDocument;
  readonly delta: SpecDelta;
  /** 新增与修改操作涉及的编号（任务清单必须覆盖它们）。 */
  readonly activeRequirementIds: readonly string[];
  /** 删除操作涉及的编号（任务清单不得再引用它们）。 */
  readonly removedRequirementIds: readonly string[];
}

export interface DeltaDocumentsOptions {
  readonly mainSpecs: readonly MainSpecSummary[];
  /** 已归档历史中使用过的需求编号；新增需求不得复用。 */
  readonly archivedIds?: readonly string[];
  /** 文档未自带 changeId 时使用的变更 ID（归档合并只有一个变更）。 */
  readonly defaultChangeId?: string;
  /** 只为这些变更报告文本与目标问题；缺省为全部。不影响跨文件重复检测。 */
  readonly reportIssuesFor?: readonly string[];
  /** 只为这些变更报告跨文件重复编号问题；缺省为全部。 */
  readonly reportDuplicatesFor?: readonly string[];
  /** 跨增量重复编号问题的说明；缺省使用“多个活跃变更”的措辞。 */
  readonly duplicateMessage?: (id: string, files: string) => string;
}

export interface DeltaDocumentsAnalysis {
  readonly issues: readonly ValidationIssue[];
  readonly documents: readonly AnalyzedDeltaDocument[];
}

/**
 * 校验一组规范增量：语法、对主规格的目标存在性、归档历史编号复用与跨文件编号唯一性。
 * 纯函数：只接收已读出的文档与主规格摘要。
 */
export function analyzeDeltaDocuments(
  documents: readonly DeltaDocument[],
  options: DeltaDocumentsOptions,
): DeltaDocumentsAnalysis {
  const issues: ValidationIssue[] = [];
  const analyzed: AnalyzedDeltaDocument[] = [];
  const occurrences: RequirementOccurrence[] = [];
  const reportsText = (changeId: string | undefined): boolean =>
    options.reportIssuesFor === undefined ||
    (changeId !== undefined && options.reportIssuesFor.includes(changeId));

  for (const document of documents) {
    const changeId = document.changeId ?? options.defaultChangeId;
    const context =
      changeId === undefined
        ? { file: document.file }
        : { file: document.file, changeId };
    if (reportsText(changeId)) {
      issues.push(...validateSpecDeltaText(document.text, context));
    }
    const delta = parseSpecDelta(document.text);
    const mainSpec = options.mainSpecs.find((spec) => spec.capability === document.capability) ?? null;
    if (reportsText(changeId)) {
      issues.push(
        ...validateSpecDeltaTargets(delta, {
          ...context,
          capability: document.capability,
          mainSpec,
          allMainSpecs: options.mainSpecs,
          ...(options.archivedIds === undefined ? {} : { archivedIds: options.archivedIds }),
        }),
      );
    }
    const active = new Set<string>();
    for (const block of [...delta.added, ...delta.modified]) {
      active.add(block.id);
    }
    const removed = new Set<string>();
    for (const block of delta.removed) {
      removed.add(block.id);
    }
    analyzed.push({
      document,
      delta,
      activeRequirementIds: [...active],
      removedRequirementIds: [...removed],
    });
    for (const block of [...delta.added, ...delta.modified, ...delta.removed]) {
      occurrences.push({
        id: block.id,
        file: document.file,
        line: block.line,
        ...(changeId === undefined ? {} : { changeId }),
      });
    }
  }

  // 跨文件唯一性：同一编号出现在多个增量文件中即重复；按文件保留首次出现位置。
  const byId = new Map<string, Map<string, RequirementOccurrence>>();
  for (const occurrence of occurrences) {
    const byFile = byId.get(occurrence.id) ?? new Map<string, RequirementOccurrence>();
    if (!byFile.has(occurrence.file)) {
      byFile.set(occurrence.file, occurrence);
    }
    byId.set(occurrence.id, byFile);
  }
  const message =
    options.duplicateMessage ??
    ((id: string, files: string) =>
      `需求编号 ${id} 在多个活跃变更的规范增量中重复出现：${files}；同一编号在同一时间只能被一个变更操作。`);
  for (const [id, byFile] of byId) {
    if (byFile.size <= 1) {
      continue;
    }
    const files = [...byFile.keys()].sort().join('、');
    for (const occurrence of byFile.values()) {
      if (
        options.reportDuplicatesFor !== undefined &&
        (occurrence.changeId === undefined ||
          !options.reportDuplicatesFor.includes(occurrence.changeId))
      ) {
        continue;
      }
      issues.push(
        makeIssue({
          code: 'spec.duplicate-requirement-id',
          file: occurrence.file,
          line: occurrence.line,
          ...(occurrence.changeId === undefined ? {} : { changeId: occurrence.changeId }),
          message: message(id, files),
        }),
      );
    }
  }

  return { issues, documents: analyzed };
}

/** 按变更汇总任务清单校验需要的“应覆盖/已删除”需求编号。 */
export function requirementIdsByChange(
  documents: readonly AnalyzedDeltaDocument[],
): ReadonlyMap<string, { readonly active: readonly string[]; readonly removed: readonly string[] }> {
  const active = new Map<string, Set<string>>();
  const removed = new Map<string, Set<string>>();
  for (const entry of documents) {
    const changeId = entry.document.changeId;
    if (changeId === undefined) {
      continue;
    }
    const activeSet = active.get(changeId) ?? new Set<string>();
    const removedSet = removed.get(changeId) ?? new Set<string>();
    for (const id of entry.activeRequirementIds) {
      activeSet.add(id);
    }
    for (const id of entry.removedRequirementIds) {
      removedSet.add(id);
    }
    active.set(changeId, activeSet);
    removed.set(changeId, removedSet);
  }
  const result = new Map<
    string,
    { readonly active: readonly string[]; readonly removed: readonly string[] }
  >();
  for (const changeId of new Set([...active.keys(), ...removed.keys()])) {
    result.set(changeId, {
      active: [...(active.get(changeId) ?? [])],
      removed: [...(removed.get(changeId) ?? [])],
    });
  }
  return result;
}

/**
 * 从已归档的规范增量文档中收集历史上出现过的全部需求编号。
 * 不论该编号当时是新增、修改还是删除，都算已使用过，不得再新增复用。
 */
export function collectArchivedRequirementIds(
  documents: readonly { readonly text: string }[],
): readonly string[] {
  const ids = new Set<string>();
  for (const document of documents) {
    for (const block of parseRequirementBlocks(document.text)) {
      ids.add(block.id);
    }
  }
  return [...ids].sort();
}
