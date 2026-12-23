import { makeIssue, type ValidationIssue } from './issues.js';
import { scanMarkdown } from './markdown.js';
import { parseRequirementBlocks, type RequirementBlock } from './requirement.js';
import {
  mainSpecRelativePath,
  parseSpecDelta,
  validateMainSpecText,
  validateSpecDeltaTargets,
  validateSpecDeltaText,
  type MainSpecSummary,
  type SpecDelta,
} from './spec-delta.js';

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
}

/** 归档合并时，一份需要写入的主规格：原内容（新能力为 null）与合并后的全文。 */
export interface PlannedSpecWrite {
  readonly capability: string;
  readonly file: string;
  readonly originalText: string | null;
  readonly text: string;
}

/** 归档合并的纯计算结果：任何问题存在时 writes 必为空。 */
export interface SpecMergePlan {
  readonly issues: readonly ValidationIssue[];
  readonly writes: readonly PlannedSpecWrite[];
  /** 本次增量涉及的能力（按能力名排序），供归档摘要列出。 */
  readonly capabilities: readonly string[];
}

export interface SpecMergeInput {
  readonly changeId?: string;
  readonly mainSpecs: readonly MainSpecDocument[];
  readonly deltas: readonly DeltaDocument[];
}

const DELTA_HEADING_SUFFIX_PATTERN = /\s+规范增量$/u;

/** 把规范增量的一级标题转成新主规格标题：去掉末尾的「 规范增量」。 */
export function mainSpecTitleFromDelta(deltaHeading: string): string {
  return deltaHeading.replace(DELTA_HEADING_SUFFIX_PATTERN, '').trim();
}

/** 把一级标题与需求块序列化为主规格：只有一个一级标题与按顺序排列的需求块。 */
export function serializeMainSpec(title: string, blocks: readonly RequirementBlock[]): string {
  const lines = [`# ${title}`, ''];
  for (const block of blocks) {
    lines.push(block.text, '');
  }
  while (lines.length > 0 && (lines[lines.length - 1] ?? '') === '') {
    lines.pop();
  }
  return `${lines.join('\n')}\n`;
}

/**
 * 把一份已通过目标校验的增量应用到主规格文本。
 * 修改原位整块替换并保留编号；删除移除对应块；新增按增量顺序追加。
 * 新能力的主规格标题取自增量标题去掉「 规范增量」；已有主规格保留原标题。
 */
export function applyDeltaToMainSpec(
  existingText: string | null,
  delta: SpecDelta,
): string {
  const scan = existingText === null ? null : scanMarkdown(existingText);
  const title =
    scan === null
      ? mainSpecTitleFromDelta(delta.heading ?? '')
      : (scan.headings.find((heading) => heading.level === 1)?.text ?? '');

  let blocks = existingText === null ? [] : parseRequirementBlocks(existingText);
  for (const block of delta.modified) {
    const index = blocks.findIndex((candidate) => candidate.id === block.id);
    if (index >= 0) {
      blocks = [...blocks.slice(0, index), block, ...blocks.slice(index + 1)];
    }
  }
  for (const block of delta.removed) {
    blocks = blocks.filter((candidate) => candidate.id !== block.id);
  }
  blocks = [...blocks, ...delta.added];

  return serializeMainSpec(title, blocks);
}

function hasOperations(delta: SpecDelta): boolean {
  return delta.added.length + delta.modified.length + delta.removed.length > 0;
}

/**
 * 在内存中完成归档合并的全部校验与计算：
 * 1. 校验每份主规格的语法与跨主规格的编号唯一性；
 * 2. 校验每份增量的语法、对对应主规格的新增/修改/删除目标与跨文件编号唯一性；
 * 3. 逐能力合并出最终主规格并再次校验其语法。
 * 只有完全没有任何问题时才返回需要写入的主规格。
 */
export function planSpecMerge(input: SpecMergeInput): SpecMergePlan {
  const issues: ValidationIssue[] = [];
  const changeId = input.changeId;
  const withChange = (issue: ValidationIssue): ValidationIssue =>
    changeId === undefined || issue.changeId !== undefined ? issue : { ...issue, changeId };

  // ── 主规格：基本语法与编号唯一性 ────────────────────────────────────
  const summaries: MainSpecSummary[] = [];
  const mainById = new Map<string, MainSpecDocument>();
  const mainLocations = new Map<string, Array<{ file: string; line: number }>>();
  for (const document of input.mainSpecs) {
    mainById.set(document.capability, document);
    issues.push(...validateMainSpecText(document.text, { file: document.file }));
    const blocks = parseRequirementBlocks(document.text);
    summaries.push({
      capability: document.capability,
      file: document.file,
      ids: [...new Set(blocks.map((block) => block.id))],
    });
    for (const block of blocks) {
      const locations = mainLocations.get(block.id) ?? [];
      if (!locations.some((location) => location.file === document.file)) {
        locations.push({ file: document.file, line: block.line });
      }
      mainLocations.set(block.id, locations);
    }
  }
  for (const [id, locations] of mainLocations) {
    if (locations.length <= 1) {
      continue;
    }
    const files = locations
      .map((location) => location.file)
      .sort()
      .join('、');
    for (const location of locations) {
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

  // ── 增量：语法、目标与跨能力编号唯一性 ──────────────────────────────
  const parsedDeltas = new Map<DeltaDocument, SpecDelta>();
  const deltaLocations = new Map<
    string,
    Array<{ file: string; line: number; changeId?: string }>
  >();
  for (const document of input.deltas) {
    const context = changeId === undefined
      ? { file: document.file }
      : { file: document.file, changeId };
    issues.push(...validateSpecDeltaText(document.text, context).map(withChange));
    const delta = parseSpecDelta(document.text);
    parsedDeltas.set(document, delta);
    const mainSpec = summaries.find((summary) => summary.capability === document.capability) ?? null;
    issues.push(
      ...validateSpecDeltaTargets(delta, {
        ...context,
        capability: document.capability,
        mainSpec,
        allMainSpecs: summaries,
      }).map(withChange),
    );
    for (const block of [...delta.added, ...delta.modified, ...delta.removed]) {
      const locations = deltaLocations.get(block.id) ?? [];
      if (!locations.some((location) => location.file === document.file)) {
        locations.push({ file: document.file, line: block.line });
      }
      deltaLocations.set(block.id, locations);
    }
  }
  for (const [id, locations] of deltaLocations) {
    if (locations.length <= 1) {
      continue;
    }
    const files = locations
      .map((location) => location.file)
      .sort()
      .join('、');
    for (const location of locations) {
      issues.push(
        withChange(
          makeIssue({
            code: 'spec.duplicate-requirement-id',
            file: location.file,
            line: location.line,
            message: `需求编号 ${id} 在多个规范增量文件中重复出现：${files}；同一编号在同一变更中只能被一个能力操作。`,
          }),
        ),
      );
    }
  }

  const capabilities = [...new Set(input.deltas.map((document) => document.capability))].sort();
  if (issues.length > 0) {
    return { issues, writes: [], capabilities };
  }

  // ── 在内存中合并并再次校验主规格语法 ────────────────────────────────
  const writes: PlannedSpecWrite[] = [];
  for (const document of input.deltas) {
    const delta = parsedDeltas.get(document);
    if (delta === undefined) {
      continue;
    }
    const existing = mainById.get(document.capability) ?? null;
    if (existing === null && delta.added.length === 0) {
      // 没有新增需求的“新能力”不会凭空创建空主规格。
      continue;
    }
    if (existing !== null && !hasOperations(delta)) {
      continue;
    }
    const text = applyDeltaToMainSpec(existing?.text ?? null, delta);
    const file = existing?.file ?? mainSpecRelativePath(document.capability);
    const outputIssues = validateMainSpecText(text, { file });
    if (outputIssues.length > 0) {
      issues.push(...outputIssues);
      continue;
    }
    const originalText = existing?.text ?? null;
    if (originalText !== null && originalText === text) {
      continue;
    }
    writes.push({
      capability: document.capability,
      file,
      originalText,
      text,
    });
  }

  if (issues.length > 0) {
    return { issues, writes: [], capabilities };
  }
  return { issues, writes, capabilities };
}
