import { makeIssue, type ValidationIssue } from './issues.js';
import { scanMarkdown } from './markdown.js';
import {
  collectRequirementBlocks,
  inspectRequirement,
  requirementBlockEndIndex,
  type RequirementBlock,
} from './requirement.js';

const SPEC_HEADING_SUFFIX = ' 行为契约';

/** 行为契约只允许形如「# <标题> 行为契约」的一级标题。 */
function isValidSpecHeading(text: string): boolean {
  // Markdown 扫描已经去掉标题两侧空白；能匹配后缀的标题必然已有非空标题文字。
  return text.endsWith(SPEC_HEADING_SUFFIX);
}

/** 解析后的行为契约：文件标题与本变更新开的全部需求。 */
export interface BehaviorSpec {
  readonly heading: string | null;
  readonly requirements: readonly RequirementBlock[];
}

export interface SpecTextContext {
  readonly file: string;
  readonly changeId: string;
}

/** 变更内唯一的需求契约路径。 */
export function specRelativeFile(changeId: string): string {
  return `acu/changes/${changeId}/spec.md`;
}

function issueFor(
  context: SpecTextContext,
  code: string,
  message: string,
  line: number,
): ValidationIssue {
  return makeIssue({
    code,
    file: context.file,
    message,
    line,
    changeId: context.changeId,
  });
}

/**
 * 读取行为契约中格式合法的需求块。这里只解析，不判断标题、规范用语与验收场景；
 * 结构问题由 validateSpecText 统一报告。
 */
export function parseSpecText(text: string): BehaviorSpec {
  const scan = scanMarkdown(text);
  const heading = scan.headings.find((entry) => entry.level === 1)?.text ?? null;
  return {
    heading,
    requirements: collectRequirementBlocks(scan, 0, scan.lines.length),
  };
}

/**
 * 校验一份独立的、变更级的行为契约：只有一个「# <标题> 行为契约」一级标题，
 * 至少一条需求，需求块之外不承载操作小节或散文。需求编号只在本契约内唯一。
 */
export function validateSpecText(text: string, context: SpecTextContext): ValidationIssue[] {
  const scan = scanMarkdown(text);
  const issues: ValidationIssue[] = [];
  const push = (code: string, message: string, line: number): void => {
    issues.push(issueFor(context, code, message, line));
  };

  const h1s = scan.headings.filter((heading) => heading.level === 1);
  if (h1s.length === 0) {
    push('spec.missing-heading', '行为契约缺少一级标题；应为「# <变更标题> 行为契约」。', 1);
  } else {
    const first = h1s[0]!;
    if (!isValidSpecHeading(first.text)) {
      push(
        'spec.invalid-heading',
        `行为契约的一级标题必须形如「# <变更标题> 行为契约」（当前为「# ${first.text}」）。`,
        first.line,
      );
    }
    for (const extra of h1s.slice(1)) {
      push('spec.invalid-heading', '行为契约只能有一个一级标题。', extra.line);
    }
  }

  const firstById = new Map<string, number>();
  const allowedHeadingIndexes = new Set<number>();

  for (const heading of scan.headings) {
    if (heading.level === 1) {
      allowedHeadingIndexes.add(heading.index);
      continue;
    }
    if (heading.level === 2) {
      allowedHeadingIndexes.add(heading.index);
      push(
        'spec.invalid-section',
        `行为契约不包含二级小节「## ${heading.text}」；本次变更的全部需求直接写在三级需求块中，不写新增、修改或删除操作。`,
        heading.line,
      );
      continue;
    }
    if (heading.level !== 3) {
      continue;
    }

    const inspection = inspectRequirement(scan, heading, {
      file: context.file,
      changeId: context.changeId,
    });
    issues.push(...inspection.issues);
    if (inspection.id === null) {
      continue;
    }
    const previousLine = firstById.get(inspection.id);
    if (previousLine !== undefined) {
      push(
        'spec.duplicate-requirement-id',
        `需求编号 ${inspection.id} 在本行为契约中重复出现（第 ${previousLine} 行与第 ${heading.line} 行）；同一需求编号在本次变更中只能出现一次。`,
        heading.line,
      );
    } else {
      firstById.set(inspection.id, heading.line);
    }
  }

  if (firstById.size === 0) {
    push(
      'spec.missing-requirement',
      '行为契约至少需要一条需求：请写成「### REQ-<AREA>-<NNN> <标题>」，并用「#### 验收场景」给出可验证结果。',
      1,
    );
  }

  const strayIndex = scan.lines.findIndex((line, index) => {
    if (line.trim().length === 0) return false;
    if (allowedHeadingIndexes.has(index)) return false;
    if (
      scan.headings.some(
        (heading) =>
          heading.level === 3 &&
          index >= heading.index &&
          index < requirementBlockEndIndex(scan, heading),
      )
    ) {
      return false;
    }
    return true;
  });
  if (strayIndex >= 0) {
    push(
      'spec.content-outside-section',
      '行为契约在需求块之外只能有一级标题、需求标题与空行；这行内容无法归入任何 `### REQ-...` 需求块。',
      strayIndex + 1,
    );
  }

  return issues.sort((a, b) => (a.line as number) - (b.line as number));
}

/** 从行为契约文本中取出需求编号（保持出现顺序并去重）。 */
export function specRequirementIds(text: string): string[] {
  return [...new Set(parseSpecText(text).requirements.map((block) => block.id))];
}
