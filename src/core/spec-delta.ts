import { makeIssue, type ValidationIssue } from './issues.js';
import { scanMarkdown } from './markdown.js';
import { isValidSlug } from './slug.js';

import {
  parseRequirementHeading,
  readRequirementBlock,
  inspectRequirement,
  requirementBlockEndIndex,
  type RequirementBlock,
} from './requirement.js';

/** 规范增量唯一允许的三个二级小节。 */
export const SPEC_DELTA_SECTIONS = ['新增需求', '修改需求', '删除需求'] as const;
export type SpecDeltaSection = (typeof SPEC_DELTA_SECTIONS)[number];

/** parseSpecDelta 的结果：三类操作与文件一级标题。 */
export interface SpecDelta {
  readonly heading: string | null;
  readonly added: readonly RequirementBlock[];
  readonly modified: readonly RequirementBlock[];
  readonly removed: readonly RequirementBlock[];
}

/** 能力目录名：与变更 ID 共用同一条小写 kebab-case 规则。 */
export function isValidCapabilityName(value: string): boolean {
  return isValidSlug(value);
}

export interface SpecTextContext {
  readonly file: string;
  readonly changeId?: string;
}

function isSpecDeltaSection(text: string): text is SpecDeltaSection {
  return (SPEC_DELTA_SECTIONS as readonly string[]).includes(text);
}

function issueFor(
  context: SpecTextContext,
  code: string,
  message: string,
  line?: number,
): ValidationIssue {
  return makeIssue({
    code,
    file: context.file,
    message,
    ...(line === undefined ? {} : { line }),
    ...(context.changeId === undefined ? {} : { changeId: context.changeId }),
  });
}

/**
 * 把规范增量文本解析为三类操作。只收集格式合法的需求块；结构问题由
 * validateSpecDeltaText 报告。后续归档合并直接使用这一结果。
 */
export function parseSpecDelta(text: string): SpecDelta {
  const scan = scanMarkdown(text);
  let heading: string | null = null;
  let section: SpecDeltaSection | null = null;
  const added: RequirementBlock[] = [];
  const modified: RequirementBlock[] = [];
  const removed: RequirementBlock[] = [];

  for (const entry of scan.headings) {
    if (entry.level === 1) {
      heading ??= entry.text;
      section = null;
    } else if (entry.level === 2) {
      section = isSpecDeltaSection(entry.text) ? entry.text : null;
    } else if (entry.level === 3 && section !== null) {
      const block = readRequirementBlock(scan, entry);
      if (block === null) {
        continue;
      }
      if (section === '新增需求') {
        added.push(block);
      } else if (section === '修改需求') {
        modified.push(block);
      } else {
        removed.push(block);
      }
    }
  }

  return { heading, added, modified, removed };
}

const DELTA_HEADING_PATTERN = /^.+?\s+规范增量$/u;

/** 校验规范增量文本的结构、需求块与文件内编号唯一性。 */
export function validateSpecDeltaText(text: string, context: SpecTextContext): ValidationIssue[] {
  const scan = scanMarkdown(text);
  const issues: ValidationIssue[] = [];
  const push = (code: string, message: string, line?: number): void => {
    issues.push(issueFor(context, code, message, line));
  };

  // 一级标题：必须有且只有一个，形如「# <能力中文名> 规范增量」。
  const h1s = scan.headings.filter((heading) => heading.level === 1);
  if (h1s.length === 0) {
    push('spec.missing-heading', '规范增量缺少一级标题；应为「# <能力中文名> 规范增量」。', 1);
  } else {
    const first = h1s[0];
    if (first !== undefined && !DELTA_HEADING_PATTERN.test(first.text)) {
      push(
        'spec.invalid-heading',
        `规范增量的一级标题必须形如「# <能力中文名> 规范增量」（当前为「# ${first.text}」）。`,
        first.line,
      );
    }
    for (const extra of h1s.slice(1)) {
      push('spec.invalid-heading', '规范增量只能有一个一级标题。', extra.line);
    }
  }

  let section: SpecDeltaSection | null = null;
  const sectionFirstLine = new Map<SpecDeltaSection, number>();
  const firstById = new Map<string, number>();
  /** 所有三级标题块覆盖的行下标范围，用于判断小节之外的内容。 */
  const blockRanges: Array<{ start: number; end: number }> = [];
  /** 非法二级小节覆盖的范围：内部内容只报告非法小节，不再重复报告零散内容。 */
  const invalidSectionRanges: Array<{ start: number; end: number }> = [];
  const invalidSectionHeadings = new Set<number>();

  for (const heading of scan.headings) {
    if (heading.level === 1) {
      section = null;
    } else if (heading.level === 2) {
      if (isSpecDeltaSection(heading.text)) {
        const previousLine = sectionFirstLine.get(heading.text);
        if (previousLine !== undefined) {
          push(
            'spec.duplicate-section',
            `规范增量中「## ${heading.text}」小节重复出现（首次在第 ${previousLine} 行）；每个操作小节只能出现一次。`,
            heading.line,
          );
        } else {
          sectionFirstLine.set(heading.text, heading.line);
        }
        section = heading.text;
      } else {
        push(
          'spec.invalid-section',
          `规范增量只允许「## 新增需求」「## 修改需求」「## 删除需求」三节；发现不合法的小节「## ${heading.text}」。`,
          heading.line,
        );
        section = null;
        invalidSectionHeadings.add(heading.index);
        const next = scan.headings.find(
          (candidate) =>
            candidate.index > heading.index && candidate.level <= 2,
        );
        invalidSectionRanges.push({
          start: heading.index,
          end: next === undefined ? scan.lines.length : next.index,
        });
      }
    } else if (heading.level === 3) {
      const endIndex = requirementBlockEndIndex(scan, heading);
      blockRanges.push({ start: heading.index, end: endIndex });
      const parts = parseRequirementHeading(heading.text);
      if (parts.id !== null) {
        const previousLine = firstById.get(parts.id);
        if (previousLine !== undefined) {
          push(
            'spec.duplicate-requirement-id',
            `需求编号 ${parts.id} 在本增量中重复出现（第 ${previousLine} 行与第 ${heading.line} 行，包括跨节重复操作）；同一编号在同一增量中只能出现一次。`,
            heading.line,
          );
        } else {
          firstById.set(parts.id, heading.line);
        }
      }

      if (section === null) {
        if (parts.id === null) {
          issues.push(
            ...inspectRequirement(scan, heading, {
              file: context.file,
              ...(context.changeId === undefined ? {} : { changeId: context.changeId }),
              requireTitle: false,
              requireNormativeWord: false,
              requireAcceptanceScenario: false,
            }).issues,
          );
        } else {
          push(
            'spec.requirement-outside-section',
            `需求 ${parts.id} 必须位于「## 新增需求」「## 修改需求」或「## 删除需求」小节内。`,
            heading.line,
          );
        }
        continue;
      }

      // 删除操作只需要编号：正文（若有）被忽略，不检查标题、规范用语与验收场景。
      const rules =
        section === '删除需求'
          ? {
              file: context.file,
              ...(context.changeId === undefined ? {} : { changeId: context.changeId }),
              requireTitle: false,
              requireNormativeWord: false,
              requireAcceptanceScenario: false,
            }
          : {
              file: context.file,
              ...(context.changeId === undefined ? {} : { changeId: context.changeId }),
            };
      issues.push(...inspectRequirement(scan, heading, rules).issues);
    }
  }

  // 小节之外的内容：只允许一级标题、合法的二级操作小节标题与空行。
  const inRange = (index: number, ranges: ReadonlyArray<{ start: number; end: number }>): boolean =>
    ranges.some((range) => index >= range.start && index < range.end);
  const allowedHeadingIndexes = new Set<number>();
  for (const heading of scan.headings) {
    if (
      heading.level === 1 ||
      (heading.level === 2 && isSpecDeltaSection(heading.text)) ||
      invalidSectionHeadings.has(heading.index)
    ) {
      allowedHeadingIndexes.add(heading.index);
    }
  }
  let reportedStrayContent = false;
  for (let index = 0; index < scan.lines.length && !reportedStrayContent; index += 1) {
    if ((scan.lines[index] ?? '').trim().length === 0) {
      continue;
    }
    if (allowedHeadingIndexes.has(index)) {
      continue;
    }
    if (inRange(index, blockRanges)) {
      continue;
    }
    if (inRange(index, invalidSectionRanges)) {
      continue;
    }
    push(
      'spec.content-outside-section',
      '规范增量在操作小节之外只能有一级标题与空行；这行内容无法归入「新增需求」「修改需求」或「删除需求」小节。',
      index + 1,
    );
    reportedStrayContent = true;
  }

  return sortByLine(issues);
}

/** 主规格基本语法：一个一级标题，需求块语法与语义规则，文件内编号唯一。 */
export function validateMainSpecText(text: string, context: SpecTextContext): ValidationIssue[] {
  const scan = scanMarkdown(text);
  const issues: ValidationIssue[] = [];
  const push = (code: string, message: string, line?: number): void => {
    issues.push(issueFor(context, code, message, line));
  };

  const h1s = scan.headings.filter((heading) => heading.level === 1);
  if (h1s.length === 0) {
    push('spec.missing-main-heading', '主规格缺少一级标题（例如「# 登录」）。', 1);
  } else {
    for (const extra of h1s.slice(1)) {
      push('spec.invalid-main-heading', '主规格只能有一个一级标题。', extra.line);
    }
  }

  for (const heading of scan.headings) {
    if (heading.level === 2) {
      push(
        'spec.invalid-main-section',
        `主规格不应包含二级小节「## ${heading.text}」；主规格只由一级标题与需求块组成，合并时不会保留增量操作小节。`,
        heading.line,
      );
    }
  }

  const firstById = new Map<string, number>();
  const blockRanges: Array<{ start: number; end: number }> = [];
  const headingIndexes = new Set<number>();
  for (const heading of scan.headings) {
    if (heading.level <= 3) {
      headingIndexes.add(heading.index);
    }
    if (heading.level !== 3) {
      continue;
    }
    blockRanges.push({ start: heading.index, end: requirementBlockEndIndex(scan, heading) });
    const inspection = inspectRequirement(scan, heading, { file: context.file });
    issues.push(...inspection.issues);
    if (inspection.id !== null) {
      const previousLine = firstById.get(inspection.id);
      if (previousLine !== undefined) {
        push(
          'spec.duplicate-requirement-id',
          `需求编号 ${inspection.id} 在主规格中重复出现（第 ${previousLine} 行与第 ${heading.line} 行）；同一编号在全仓库中只能定义一次。`,
          heading.line,
        );
      } else {
        firstById.set(inspection.id, heading.line);
      }
    }
  }

  // 需求块之外只允许一级标题、空行以及已被报错的二级小节标题行；
  // 其它内容（散文、列表、孤立的 H4–H6 等）在合并时会被丢弃，必须明确拒绝。
  for (let index = 0; index < scan.lines.length; index += 1) {
    const line = scan.lines[index] ?? '';
    if (line.trim().length === 0) {
      continue;
    }
    if (headingIndexes.has(index)) {
      // 一级、二级与三级标题各有自己的规则；孤立在需求块之外的 H4–H6 不算合法内容。
      continue;
    }
    if (blockRanges.some((range) => index >= range.start && index < range.end)) {
      continue;
    }
    push(
      'spec.main-content-outside-requirement',
      '主规格在需求块之外只能有一级标题与空行；这行内容无法归入任何 `### REQ-...` 需求块，合并时会被丢弃。',
      index + 1,
    );
    break;
  }

  return sortByLine(issues);
}

/** 供目标存在性校验与跨文件唯一性检查使用的主规格摘要。 */
export interface MainSpecSummary {
  readonly capability: string;
  readonly file: string;
  readonly ids: readonly string[];
}

export function mainSpecRelativePath(capability: string): string {
  return `acu/specs/${capability}/spec.md`;
}

export interface SpecTargetsContext {
  readonly file: string;
  readonly changeId?: string;
  readonly capability: string;
  /** 对应能力的主规格；不存在时为 null（允许以新增需求创建新能力）。 */
  readonly mainSpec: MainSpecSummary | null;
  readonly allMainSpecs: readonly MainSpecSummary[];
  /** 已归档历史中出现过的全部需求编号；新增需求的编号不得复用它们。 */
  readonly archivedIds?: readonly string[];
}

/** 校验增量操作与主规格的对应关系：新增不得已存在，修改/删除必须存在于对应主规格。 */
export function validateSpecDeltaTargets(
  delta: SpecDelta,
  context: SpecTargetsContext,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const push = (code: string, message: string, line: number): void => {
    issues.push(issueFor(context, code, message, line));
  };
  const mainIds = new Set(context.mainSpec?.ids ?? []);
  const correspondingFile = context.mainSpec?.file ?? mainSpecRelativePath(context.capability);

  for (const block of delta.added) {
    const existing = context.allMainSpecs.find((spec) => spec.ids.includes(block.id));
    if (existing !== undefined) {
      const sameCapability = existing.capability === context.capability;
      push(
        'spec.added-already-exists',
        sameCapability
          ? `新增需求 ${block.id} 已存在于主规格 ${existing.file}；新增需求的编号不得已存在，如需修改请放到「## 修改需求」。`
          : `新增需求 ${block.id} 已存在于主规格 ${existing.file}；需求编号必须在全仓库唯一，不能新增已存在的编号。`,
        block.line,
      );
    }
    if (context.archivedIds?.includes(block.id)) {
      push(
        'spec.reused-requirement-id',
        `新增需求 ${block.id} 的编号已在归档历史中使用过（acu/archive/）；需求编号不得被复用，即使旧需求已被删除，也必须改用新编号。`,
        block.line,
      );
    }
  }

  for (const block of delta.modified) {
    if (context.mainSpec === null) {
      push(
        'spec.modified-target-missing',
        `修改需求 ${block.id} 找不到对应主规格 ${correspondingFile}；只有新能力的「## 新增需求」可以创建主规格，修改必须指向已存在的编号。`,
        block.line,
      );
    } else if (!mainIds.has(block.id)) {
      push(
        'spec.modified-target-missing',
        `修改需求 ${block.id} 在对应主规格 ${context.mainSpec.file} 中不存在；修改必须给出完整替换全文并保留原编号。`,
        block.line,
      );
    }
  }

  for (const block of delta.removed) {
    if (context.mainSpec === null) {
      push(
        'spec.removed-target-missing',
        `删除需求 ${block.id} 找不到对应主规格 ${correspondingFile}；只能删除已存在于主规格中的需求。`,
        block.line,
      );
    } else if (!mainIds.has(block.id)) {
      push(
        'spec.removed-target-missing',
        `删除需求 ${block.id} 在对应主规格 ${context.mainSpec.file} 中不存在；只能删除已存在的编号。`,
        block.line,
      );
    }
  }

  return issues;
}

function sortByLine(issues: readonly ValidationIssue[]): ValidationIssue[] {
  return [...issues].sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
}
