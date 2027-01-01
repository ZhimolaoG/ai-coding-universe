import { makeIssue, type ValidationIssue } from './issues.js';
import {
  scanMarkdown,
  sectionEndIndex,
  type MarkdownHeading,
  type MarkdownScan,
} from './markdown.js';

/** 需求编号：REQ-<AREA>-<NNN>，AREA 以大写字母开头，NNN 恰好三位数字。 */
export const REQUIREMENT_ID_PATTERN = /^REQ-[A-Z][A-Z0-9]*-\d{3}$/u;
/** 写在用户可见错误与模板中的编号格式说明。 */
export const REQUIREMENT_ID_FORMAT = 'REQ-<AREA>-<NNN>';
/** 规范用语：需求正文至少包含其中之一。 */
export const NORMATIVE_WORDS = ['必须', '应该', '可以'] as const;
/** 验收场景小节标题（四级标题）。 */
export const ACCEPTANCE_HEADING = '验收场景';

const REQUIREMENT_HEADING_FORMAT = '### REQ-<AREA>-<NNN> <标题>';
const LIST_ITEM_PATTERN = /^\s*(?:[-*+]|\d+[.)])\s+(.+?)\s*$/u;

/** 一个需求块：标题行、起止行号、正文与完整原文。 */
export interface RequirementBlock {
  readonly id: string;
  /** 编号之后的标题；删除操作允许只有编号，此时为空字符串。 */
  readonly title: string;
  /** 标题行的 1 起始行号。 */
  readonly line: number;
  /** 需求块最后一行的 1 起始行号（含）。 */
  readonly endLine: number;
  /** 标题行之后直到块结束的正文（去掉末尾空行）。 */
  readonly body: string;
  /** 完整原文（标题行 + 正文，去掉末尾空行）。 */
  readonly text: string;
}

/** 一个需求 ID 出现的位置；需求编号只在本次变更的行为契约内解释。 */
export interface RequirementLocation {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly title: string;
  readonly capability?: string;
  readonly changeId?: string;
}

export interface AcceptanceScenario {
  readonly text: string;
  readonly line: number;
}

export interface RequirementHeadingParts {
  /** 标题的第一个词；不合法时也保留原样用于报错。 */
  readonly idCandidate: string;
  /** 合法的需求编号；不合法时为 null。 */
  readonly id: string | null;
  readonly title: string;
}

export function isValidRequirementId(value: string): boolean {
  return REQUIREMENT_ID_PATTERN.test(value);
}

/** 把三级标题文字拆成编号候选与标题。这里只解析，不判断合法性。 */
export function parseRequirementHeading(headingText: string): RequirementHeadingParts {
  const match = /^(\S+)(?:\s+(.+))?$/u.exec(headingText.trim());
  const idCandidate = match?.[1] ?? '';
  const title = (match?.[2] ?? '').trim();
  return {
    idCandidate,
    id: isValidRequirementId(idCandidate) ? idCandidate : null,
    title,
  };
}

/** 需求块结束于下一个一、二或三级标题（或文件结束）；返回结束行的 0 起始下标（不含）。 */
export function requirementBlockEndIndex(scan: MarkdownScan, heading: MarkdownHeading): number {
  return sectionEndIndex(scan, { ...heading, level: 3 });
}

function trimTrailingBlankLines(lines: readonly string[]): string[] {
  const result = [...lines];
  while (result.length > 0 && (result[result.length - 1] ?? '').trim() === '') {
    result.pop();
  }
  return result;
}

function makeBlock(
  scan: MarkdownScan,
  heading: MarkdownHeading,
  id: string,
  title: string,
  endIndex: number,
): RequirementBlock {
  const titleLine = scan.lines[heading.index] ?? '';
  const bodyLines = trimTrailingBlankLines(scan.lines.slice(heading.index + 1, endIndex));
  return {
    id,
    title,
    line: heading.line,
    endLine: endIndex,
    body: bodyLines.join('\n'),
    text: [titleLine, ...bodyLines].join('\n'),
  };
}

/** 解析文本中所有格式合法的需求块（按出现顺序）。不校验块内是否满足语义规则。 */
export function parseRequirementBlocks(text: string): RequirementBlock[] {
  const scan = scanMarkdown(text);
  return collectRequirementBlocks(scan, 0, scan.lines.length);
}

/** 把某个三级标题读成一个需求块；编号不合法时返回 null。 */
export function readRequirementBlock(
  scan: MarkdownScan,
  heading: MarkdownHeading,
): RequirementBlock | null {
  if (heading.level !== 3) {
    return null;
  }
  const parts = parseRequirementHeading(heading.text);
  if (parts.id === null) {
    return null;
  }
  return makeBlock(scan, heading, parts.id, parts.title, requirementBlockEndIndex(scan, heading));
}

/** 在给定的行区间 [start,end) 内按出现顺序收集格式合法的需求块。 */
export function collectRequirementBlocks(
  scan: MarkdownScan,
  start: number,
  end: number,
): RequirementBlock[] {
  const blocks: RequirementBlock[] = [];
  for (const heading of scan.headings) {
    if (heading.level !== 3 || heading.index < start || heading.index >= end) {
      continue;
    }
    const parts = parseRequirementHeading(heading.text);
    if (parts.id === null) {
      continue;
    }
    const endIndex = requirementBlockEndIndex(scan, heading);
    blocks.push(makeBlock(scan, heading, parts.id, parts.title, endIndex));
  }
  return blocks;
}

interface AcceptanceScan {
  readonly hasSection: boolean;
  readonly firstSectionLine?: number;
  readonly scenarios: AcceptanceScenario[];
}

/** 在需求块范围内查找 `#### 验收场景` 小节及其验收列表项。 */
export function collectAcceptanceScenarios(
  scan: MarkdownScan,
  blockHeading: MarkdownHeading,
  endIndex: number,
): AcceptanceScan {
  const acceptanceHeadings = scan.headings.filter(
    (heading) =>
      heading.index > blockHeading.index &&
      heading.index < endIndex &&
      heading.level === 4 &&
      heading.text === ACCEPTANCE_HEADING,
  );
  const scenarios: AcceptanceScenario[] = [];
  for (const heading of acceptanceHeadings) {
    const sectionEnd = sectionEndIndex(scan, heading, endIndex);
    for (let index = heading.index + 1; index < sectionEnd; index += 1) {
      if (scan.fenced[index] === true) {
        continue;
      }
      const match = LIST_ITEM_PATTERN.exec(scan.lines[index] ?? '');
      const text = match?.[1];
      if (text === undefined) {
        continue;
      }
      if (text.includes('假如') && text.includes('那么')) {
        scenarios.push({ text, line: index + 1 });
      }
    }
  }
  const first = acceptanceHeadings[0];
  return {
    hasSection: first !== undefined,
    ...(first === undefined ? {} : { firstSectionLine: first.line }),
    scenarios,
  };
}

/** 需求块在语义上的要求；删除操作可关闭标题、规范用语与验收场景检查。 */
export interface RequirementRules {
  readonly file: string;
  readonly changeId?: string;
  /** 默认 true：标题必须写在编号之后。 */
  readonly requireTitle?: boolean;
  /** 默认 true：正文至少包含 必须/应该/可以 之一。 */
  readonly requireNormativeWord?: boolean;
  /** 默认 true：必须有含“假如”与“那么”的验收场景列表项。 */
  readonly requireAcceptanceScenario?: boolean;
}

export interface RequirementInspection {
  readonly id: string | null;
  readonly title: string;
  readonly block: RequirementBlock | null;
  readonly endIndex: number;
  readonly issues: readonly ValidationIssue[];
}

/** 校验一个三级标题对应的需求块，返回编号、解析结果与全部问题。 */
export function inspectRequirement(
  scan: MarkdownScan,
  heading: MarkdownHeading,
  rules: RequirementRules,
): RequirementInspection {
  const parts = parseRequirementHeading(heading.text);
  const endIndex = requirementBlockEndIndex(scan, heading);
  const issue = (
    code: string,
    message: string,
    line: number = heading.line,
  ): ValidationIssue =>
    makeIssue({
      code,
      file: rules.file,
      line,
      message,
      ...(rules.changeId === undefined ? {} : { changeId: rules.changeId }),
    });

  if (parts.id === null) {
    const issueList = [
      issue(
        'spec.invalid-requirement-id',
        `需求标题的编号「${parts.idCandidate}」不合法；需求必须以「${REQUIREMENT_HEADING_FORMAT}」开头，编号格式为 ${REQUIREMENT_ID_FORMAT}（AREA 以大写字母开头，只含大写字母与数字；NNN 为三位数字）。`,
      ),
    ];
    return { id: null, title: parts.title, block: null, endIndex, issues: issueList };
  }

  const id = parts.id;
  const issues: ValidationIssue[] = [];
  if (parts.title.length === 0 && rules.requireTitle !== false) {
    issues.push(
      issue('spec.missing-requirement-title', `需求 ${id} 缺少标题；请写成「### ${id} <标题>」。`),
    );
  }

  const block = makeBlock(scan, heading, id, parts.title, endIndex);

  // 规范用语只约束“陈述正文”：`#### 验收场景` 及其后的场景/补充说明不算正文。
  const firstAcceptanceHeading = scan.headings.find(
    (candidate) =>
      candidate.index > heading.index &&
      candidate.index < endIndex &&
      candidate.level === 4 &&
      candidate.text === ACCEPTANCE_HEADING,
  );
  const declarativeBody = scan.lines
    .slice(heading.index + 1, firstAcceptanceHeading?.index ?? endIndex)
    .join('\n');
  if (rules.requireNormativeWord !== false && !hasNormativeWord(declarativeBody)) {
    issues.push(
      issue(
        'spec.missing-normative-word',
        `需求 ${id} 的正文缺少规范用语：必须使用「必须」「应该」或「可以」描述外部可观察行为。`,
      ),
    );
  }

  if (rules.requireAcceptanceScenario !== false) {
    const acceptance = collectAcceptanceScenarios(scan, heading, endIndex);
    if (!acceptance.hasSection) {
      issues.push(
        issue(
          'spec.missing-acceptance-scenario',
          `需求 ${id} 缺少验收场景：需要「#### 验收场景」小节，且至少一个列表项同时包含「假如」与「那么」。`,
        ),
      );
    } else if (acceptance.scenarios.length === 0) {
      issues.push(
        issue(
          'spec.missing-acceptance-scenario',
          `需求 ${id} 的「#### 验收场景」不合格：至少需要一个同时包含「假如」与「那么」的列表项（例如「假如……，当……，那么……」）。`,
          acceptance.firstSectionLine ?? heading.line,
        ),
      );
    }
  }

  return { id, title: parts.title, block, endIndex, issues };
}

function hasNormativeWord(text: string): boolean {
  return NORMATIVE_WORDS.some((word) => text.includes(word));
}
