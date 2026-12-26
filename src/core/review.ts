import type { ConfiguredCheck } from './checks.js';
import { makeIssue, type ValidationIssue } from './issues.js';
import { scanMarkdown, sectionEndIndex } from './markdown.js';
import {
  VERIFICATION_STATUS_LABELS,
  isNoneText,
  validateConfiguredCheckSection,
  validateSpecBasisSection,
  validateSupplementarySection,
  validateVerdictAgainstVerification,
  validateVerificationEvidenceSection,
} from './review-evidence.js';
import { checkRoundRelationship } from './review-rounds.js';
import type {
  VerificationEvidenceState,
  VerificationState,
} from './verification-state.js';

/** 审核报告必须包含的二级章节（design 4.5）。 */
export const REVIEW_SECTIONS = [
  '规范轴',
  '质量轴',
  '已配置检查',
  '补充验证',
  '验证证据',
  '阻塞项',
  '建议项',
] as const;
export type ReviewSectionName = (typeof REVIEW_SECTIONS)[number];

/** 有外部或观察类验证项时必须单独核对的章节。 */
export const EXTERNAL_ACCEPTANCE_SECTION = '外部与观察验收';
const EXTERNAL_ACCEPTANCE_ALIASES = [
  EXTERNAL_ACCEPTANCE_SECTION,
  '外部验收与观察证据',
  '外部和观察验收',
] as const;

/**
 * 兼容旧报告的章节别名：已配置检查、补充验证与验证证据必须分开呈现，
 * 解析时接受历史名称，但模板与新报告只使用规范名称。
 */
const REVIEW_SECTION_ALIASES: Readonly<Record<ReviewSectionName, readonly string[]>> = {
  规范轴: ['规范轴'],
  质量轴: ['质量轴'],
  已配置检查: ['已配置检查', '已配置的检查', '已配置自动检查', '自动检查'],
  补充验证: ['补充验证', '本次补充验证'],
  验证证据: ['验证证据', '验证证据状态', '验证项证据', '证据状态', '验证项状态', '验证项当前状态'],
  阻塞项: ['阻塞项'],
  建议项: ['建议项'],
};

/** 审核结论只允许两种取值。 */
export const REVIEW_VERDICTS = ['通过', '阻塞'] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

/** 历史轮次保存目录名；位于 acu/changes/<change-id>/ 下。 */
export const REVIEW_HISTORY_DIRECTORY = 'review-history';

/** 复审时逐项核对上一轮阻塞项的章节名。 */
export const REVIEW_CLOSURE_SECTION = '旧阻塞关闭核对';
const REVIEW_CLOSURE_ALIASES = [REVIEW_CLOSURE_SECTION, '上一轮阻塞关闭核对'] as const;

/** 阻塞项稳定编号：B 后接不带前导零的正整数。 */
export const BLOCKER_ID_PATTERN = /^B[1-9]\d*$/u;

/** 历史轮次文件名：轮次号至少补零到三位，例如第 1 轮为 001.md。 */
export function reviewHistoryFileName(round: number): string {
  return `${String(round).padStart(3, '0')}.md`;
}

/** 一条已归档的历史轮次：文件名给出轮次，正文是当时完整报告的原文。 */
export interface ReviewHistoryRound {
  readonly round: number;
  /** 相对仓库根目录的路径，例如 acu/changes/add-login/review-history/001.md。 */
  readonly file: string;
  readonly text: string;
}

/** 解析后的阻塞项：稳定编号、描述与其所在行。旧格式报告可能没有编号。 */
export interface ReviewBlocker {
  readonly id: string | null;
  readonly description: string;
  readonly text: string;
  readonly line: number;
  /**
   * 阻塞项用「不实任务：T#」明确质疑的已勾选任务；没有该字段时为空。
   * 只有这里的任务才授权实现阶段重开；仅写验证项证据过期不会进入这个列表。
   */
  readonly falseTasks: readonly string[];
  /** 阻塞项用「关联验证项：V#」引用的验证项；没有该字段时为空。 */
  readonly verificationItems: readonly string[];
}

export type ReviewClosureStatus = 'closed' | 'open';

/** 一条旧阻塞关闭核对：明确写出已关闭或未关闭，并给出对应证据。 */
export interface ReviewBlockerClosure {
  readonly id: string;
  readonly status: ReviewClosureStatus;
  readonly evidence: string;
  readonly text: string;
  readonly line: number;
}

/**
 * 解析后的审核报告：供 `acu validate` 的校验与后续归档/提交闸门复用。
 * 只做结构解析；语义一致性由 `validateReviewText` 报告。
 */
export interface ReviewReport {
  /** 报告一级标题文字（去掉开头的 #）；缺少一级标题时为空字符串。 */
  readonly title: string;
  /** 解析到的结论；缺少或取值非法时为 null。 */
  readonly verdict: ReviewVerdict | null;
  /** 结论行的 1 起始行号。 */
  readonly verdictLine?: number;
  /** 五个必需章节的正文（已去掉首尾空白）；缺失的章节不出现在映射中。 */
  readonly sections: Readonly<Partial<Record<ReviewSectionName, string>>>;
  /** 阻塞项条目。章节写“无”时为空数组。 */
  readonly blockers: readonly string[];
  /** 建议项条目。章节写“无”时为空数组。 */
  readonly suggestions: readonly string[];
  /** 阻塞项章节是否明确写为“无”。 */
  readonly blockersDeclaredNone: boolean;
  /** 建议项章节是否明确写为“无”。 */
  readonly suggestionsDeclaredNone: boolean;
  /** 声明或由历史文件名确定的轮次；旧格式报告没有声明时为 null（由调用方按第 1 轮处理）。 */
  readonly round: number | null;
  /** 轮次声明行的 1 起始行号。 */
  readonly roundLine?: number;
  /** 是否采用带轮次、稳定阻塞编号与关闭核对的新格式。 */
  readonly historyFormat: boolean;
  /** 是否包含「## 旧阻塞关闭核对」章节。 */
  readonly closureSectionPresent: boolean;
  /** 「## 旧阻塞关闭核对」标题的 1 起始行号。 */
  readonly closureLine?: number;
  /** 逐条解析后的阻塞项（含旧格式无编号条目）。 */
  readonly blockerItems: readonly ReviewBlocker[];
  /** 逐条解析后的旧阻塞关闭核对。 */
  readonly closureChecks: readonly ReviewBlockerClosure[];
}

export interface ReviewValidationContext {
  readonly file: string;
  readonly changeId?: string;
  /** acu/config.yaml 中实际配置的检查命令；缺省视为没有配置。 */
  readonly checks?: readonly ConfiguredCheck[];
  /**
   * 由 ACU 统一计算的当前验证状态。传入时审核校验按验证项与真实证据判定：
   * 缺失、未运行、失败、过期或未决登记都会阻止「通过」。省略时只做结构校验。
   */
  readonly verificationState?: VerificationState;
  /**
   * 已归档的历史轮次（按轮次读取，可乱序）。传入时校验当前报告与历史的关系：
   * 轮次连续、旧阻塞逐项核对、稳定编号的分配与回归。省略时只校验当前报告自身格式。
   */
  readonly history?: readonly ReviewHistoryRound[];
}

export interface ReviewInspection {
  readonly report: ReviewReport;
  readonly issues: readonly ValidationIssue[];
}

const VERDICT_LINE_PATTERN = /^\s*[-*]\s*(?:\*\*)?结论(?:\*\*)?\s*[：:]\s*(.+?)\s*$/u;
const ROUND_LINE_PATTERN = /^\s*[-*]\s*(?:\*\*)?轮次(?:\*\*)?\s*[：:]\s*(.+?)\s*$/u;
const LIST_ITEM_PATTERN = /^\s*(?:[-*+]|\d+[.)])\s+(.+?)\s*$/u;
const EM_OR_CODE_MARKERS = /\*\*|__|`/gu;

const BLOCKER_PREFIX_PATTERN =
  /^(?:\*\*)?(B[1-9]\d*)(?:\*\*)?\s*(?:[：:、.．)）]\s*|\s+)(.+)$/u;
const BLOCKER_ID_LIKE_PATTERN = /^(?:\*\*)?B\d/u;
const CLOSURE_PREFIX_PATTERN = /^(?:\*\*)?(B[1-9]\d*)(?:\*\*)?\s*[：:、.．)）]\s*(.*)$/u;
const CLOSURE_STATUS_PATTERN = /^(?:状态\s*[：:]\s*)?(已关闭|未关闭)\s*(.*)$/u;
const CLOSURE_EVIDENCE_PATTERN = /证据\s*[：:]\s*(.+)$/u;
const BLOCKER_REFERENCE_SEPARATOR = /[\s、,，]+/u;
const TASK_REFERENCE_ID_PATTERN = /^T[1-9]\d*$/u;
const VERIFICATION_REFERENCE_ID_PATTERN = /^V[1-9]\d*$/u;

/** 读取阻塞项里同名引用字段的所有取值（如「不实任务：T1、T2」），去重并保持顺序。 */
function blockerReferenceIds(text: string, label: string): string[] {
  const pattern = new RegExp(`${label}\\s*[：:]\\s*([^；;。\\n]+)`, 'gu');
  const ids: string[] = [];
  for (const match of text.matchAll(pattern)) {
    for (const part of (match[1] ?? '').split(BLOCKER_REFERENCE_SEPARATOR)) {
      const id = part.trim();
      if (id.length > 0 && !ids.includes(id)) {
        ids.push(id);
      }
    }
  }
  return ids;
}

/** 只写这些词（或只有标点变化）不算给出了关闭依据。 */
const VAGUE_EVIDENCE_WORDS = new Set([
  '已处理',
  '已处理完毕',
  '处理完毕',
  '处理完成',
  '已修复',
  '修复完成',
  '已解决',
  '已关闭',
  '已核对',
  '已确认',
  '已复审',
  '已通过',
  '完成',
  '无',
  '是',
  'done',
  'fixed',
  'ok',
  'pass',
]);

/**
 * 关闭核对至少要有可核对的具体依据：文件/命令/测试位置、执行记录或需求编号、
 * 结果与退出码、提交号等。单写“已处理”或空泛描述不通过。
 */
const CONCRETE_EVIDENCE_PATTERN =
  /`[^`]+`|[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+|[A-Za-z0-9_-]+\.[A-Za-z0-9]+(?::\d+)?|\b(?:E|V|T|B)[1-9]\d*\b|REQ-[A-Z][A-Z0-9]*-\d{3}|退出码\s*[-：:]?\s*-?\d+|exit\s*code|\b(?:PASS|FAIL)\b|[0-9a-f]{7,40}/u;

function hasSubstantiveClosureEvidence(raw: string): boolean {
  const evidence = raw.replace(EM_OR_CODE_MARKERS, '').trim().replace(/[。；;，,！!.\s]+$/u, '').trim();
  if (evidence.length === 0) {
    return false;
  }
  const compact = evidence.replace(/[\s。；;，,、！!：:（）()]/gu, '');
  if (compact.length < 4 || VAGUE_EVIDENCE_WORDS.has(compact)) {
    return false;
  }
  return CONCRETE_EVIDENCE_PATTERN.test(evidence);
}

function normalizeVerdict(raw: string): ReviewVerdict | null {
  const value = raw
    .replace(EM_OR_CODE_MARKERS, '')
    .trim()
    .replace(/[。.！!]+$/u, '')
    .trim();
  return value === '通过' || value === '阻塞' ? value : null;
}

interface ParsedEntries {
  readonly entries: string[];
  /** 章节是否明确写为“无”（包括只含一个列表项 `- 无` 的写法）。 */
  readonly declaredNone: boolean;
}

/** 解析列表项（含续行）；没有列表项时退回按非空行切分。 */
function parseEntries(content: string): ParsedEntries {
  const trimmed = content.trim();
  if (trimmed.length === 0) {
    return { entries: [], declaredNone: false };
  }
  if (isNoneText(trimmed)) {
    return { entries: [], declaredNone: true };
  }
  const lines = trimmed.split(/\r?\n/u);
  const entries: string[] = [];
  let sawList = false;
  let currentIsList = false;
  for (const line of lines) {
    const match = LIST_ITEM_PATTERN.exec(line);
    if (match?.[1] !== undefined) {
      sawList = true;
      currentIsList = true;
      entries.push(match[1].trim());
      continue;
    }
    if (currentIsList && /^\s+\S/u.test(line) && entries.length > 0) {
      // 缩进续行并入上一条列表项。
      entries[entries.length - 1] = `${entries[entries.length - 1] ?? ''} ${line.trim()}`.trim();
      continue;
    }
    currentIsList = false;
  }
  const result = sawList
    ? entries
    : lines.map((line) => line.trim()).filter((line) => line.length > 0);
  if (result.length === 1 && isNoneText(result[0] ?? '')) {
    return { entries: [], declaredNone: true };
  }
  return { entries: result, declaredNone: false };
}

interface SectionRange {
  readonly line: number;
  readonly endIndex: number;
}

/** 找出解析后的条目在原文中的 1 起始行号；找不到时退回章节标题行。 */
function findEntryLine(
  scan: ReturnType<typeof scanMarkdown>,
  section: SectionRange | undefined,
  entryText: string,
): number {
  if (section === undefined) {
    return 1;
  }
  const firstLine = (entryText.split('\n')[0] ?? '').trim();
  if (firstLine.length > 0) {
    for (let index = section.line; index < section.endIndex; index += 1) {
      if ((scan.lines[index] ?? '').includes(firstLine)) {
        return index + 1;
      }
    }
  }
  return section.line;
}

/** 解析带稳定编号的阻塞项；旧格式没有编号的条目 id 为 null，由整份报告的格式决定是否报错。 */
function parseBlockerEntry(text: string, line: number): ReviewBlocker {
  const trimmed = text.trim();
  const match = BLOCKER_PREFIX_PATTERN.exec(trimmed);
  const falseTasks = blockerReferenceIds(trimmed, '不实任务');
  const verificationItems = blockerReferenceIds(trimmed, '关联验证项');
  if (match?.[1] !== undefined) {
    return {
      id: match[1],
      description: (match[2] ?? '').trim(),
      text: trimmed,
      line,
      falseTasks,
      verificationItems,
    };
  }
  return { id: null, description: trimmed, text: trimmed, line, falseTasks, verificationItems };
}

/**
 * 解析并校验一份审核报告。所有问题一次性收集，带稳定错误码、文件与行号；
 * 不修改任何文件，也不调用模型。
 */
function inspectOneRound(
  text: string,
  context: ReviewValidationContext,
  options: { readonly expectedRound?: number } = {},
): ReviewInspection {
  const scan = scanMarkdown(text);
  const lines = scan.lines;
  const issues: ValidationIssue[] = [];
  const issue = (code: string, message: string, line?: number): void => {
    issues.push(
      makeIssue({
        code,
        file: context.file,
        message,
        ...(line === undefined ? {} : { line }),
        ...(context.changeId === undefined ? {} : { changeId: context.changeId }),
      }),
    );
  };

  // ── 轮次声明：位于一级标题与二级章节之间，旧格式报告可以不写 ──────────────
  const firstSectionIndex =
    scan.headings.find((heading) => heading.level === 2)?.index ?? lines.length;
  const roundCandidates: Array<{ readonly index: number; readonly raw: string }> = [];
  for (let index = 0; index < firstSectionIndex; index += 1) {
    if (scan.fenced[index] === true) {
      continue;
    }
    const match = ROUND_LINE_PATTERN.exec(lines[index] ?? '');
    if (match?.[1] !== undefined) {
      roundCandidates.push({ index, raw: match[1] });
    }
  }
  let round: number | null = null;
  let roundLine: number | undefined;
  const primaryRound = roundCandidates[0];
  if (primaryRound !== undefined) {
    const raw = primaryRound.raw.trim();
    if (!/^[1-9]\d*$/u.test(raw)) {
      issue(
        'review.invalid-round',
        `审核轮次「${raw}」不合法；轮次必须是大于 0 的整数，例如「- 轮次：1」。`,
        primaryRound.index + 1,
      );
    } else {
      round = Number.parseInt(raw, 10);
      roundLine = primaryRound.index + 1;
      if (
        options.expectedRound !== undefined &&
        round !== options.expectedRound
      ) {
        issue(
          'review.history-round-mismatch',
          `历史报告文件声明的轮次是第 ${options.expectedRound} 轮，但正文写的轮次是第 ${round} 轮；历史文件必须保留当时的完整原文，不能改写轮次或结论。`,
          primaryRound.index + 1,
        );
      }
    }
    for (const duplicate of roundCandidates.slice(1)) {
      issue(
        'review.duplicate-round',
        '审核报告只能声明一个轮次；请只保留标题与结论附近的一行「- 轮次：<正整数>」。',
        duplicate.index + 1,
      );
    }
  }
  const effectiveRound = round ?? options.expectedRound ?? null;

  // 升级前的报告没有轮次、关闭核对与稳定阻塞编号，也没有后来新增的
  // 「补充验证」「验证证据」章节。旧格式必须继续可读、可原样归档，
  // 但不能因缺少新章节被当成新格式报告去重写；新格式报告仍按下方的必需章节规则校验。
  const legacyFormat =
    round === null &&
    scan.headings.every(
      (candidate) =>
        candidate.level !== 2 ||
        !(REVIEW_CLOSURE_ALIASES as readonly string[]).includes(candidate.text.trim()),
    ) &&
    !scan.lines.some((line) => /^\s*(?:[-*+]|\d+[.)])\s+(?:\*\*)?B[1-9]\d*(?:\*\*)?(?:\s|[：:、.．)）])/u.test(line));

  // ── 一级标题：第一个非空行 ────────────────────────────────────────────
  let firstContentIndex = 0;
  while (firstContentIndex < lines.length && (lines[firstContentIndex] ?? '').trim() === '') {
    firstContentIndex += 1;
  }
  const titleHeading = scan.headings.find(
    (heading) => heading.index === firstContentIndex && heading.level === 1,
  );
  if (titleHeading === undefined) {
    issue(
      'review.missing-title',
      '审核报告必须以一级标题开头（例如「# 审核报告：<change-id>」）；标题之前不能有正文，且标题必须位于第一行（可前置空行）。',
      1,
    );
  }

  // ── 结论行：一级标题之后的第一行非空内容 ──────────────────────────────
  const verdictCandidates: Array<{ readonly index: number; readonly raw: string }> = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (scan.fenced[index] === true) {
      continue;
    }
    const match = VERDICT_LINE_PATTERN.exec(lines[index] ?? '');
    if (match?.[1] !== undefined) {
      verdictCandidates.push({ index, raw: match[1] });
    }
  }

  let verdict: ReviewVerdict | null = null;
  let verdictLine: number | undefined;
  const primary = verdictCandidates[0];

  if (primary !== undefined) {
    const parsed = normalizeVerdict(primary.raw);
    if (parsed === null) {
      issue(
        'review.invalid-verdict',
        `审核结论「${primary.raw.trim()}」不合法；结论只能是「通过」或「阻塞」，例如「- 结论：通过」。`,
        primary.index + 1,
      );
    } else {
      verdict = parsed;
      verdictLine = primary.index + 1;
    }

    if (titleHeading !== undefined) {
      let expectedIndex = titleHeading.index + 1;
      while (expectedIndex < lines.length && (lines[expectedIndex] ?? '').trim() === '') {
        expectedIndex += 1;
      }
      if (primary.index !== expectedIndex) {
        issue(
          'review.verdict-position',
          '结论行必须紧跟在报告一级标题之后（中间只允许空行）；请把「- 结论：通过」或「- 结论：阻塞」移到标题下第一行。',
          primary.index + 1,
        );
      }
    }

    for (const candidate of verdictCandidates.slice(1)) {
      issue(
        'review.duplicate-verdict',
        '审核报告只能有一个结论行；请只保留标题后的一行「- 结论：通过」或「- 结论：阻塞」。',
        candidate.index + 1,
      );
    }
  } else {
    issue(
      'review.missing-verdict',
      '审核报告缺少结论行；必须在一级标题之后立即写「- 结论：通过」或「- 结论：阻塞」。',
      titleHeading?.line ?? 1,
    );
  }

  // ── 必需二级章节：已配置检查、补充验证与验证证据必须分开 ──────────────
  const sectionInfo = new Map<
    ReviewSectionName,
    { headingIndex: number; line: number; endIndex: number; content: string }
  >();
  for (const name of REVIEW_SECTIONS) {
    const matchingHeadings = scan.headings.filter(
      (candidate) =>
        candidate.level === 2 &&
        REVIEW_SECTION_ALIASES[name].includes(candidate.text.trim()),
    );
    const heading = matchingHeadings[0];
    if (heading === undefined) {
      if (legacyFormat && (name === '补充验证' || name === '验证证据')) {
        continue;
      }
      issue(
        'review.missing-section',
        `审核报告缺少必需章节「## ${name}」；必须包含「## 规范轴」「## 质量轴」「## 已配置检查」「## 补充验证」「## 验证证据」「## 阻塞项」「## 建议项」，把项目已配置检查、本次补充验证与验证项当前证据状态分开写出。`,
        1,
      );
      continue;
    }
    const endIndex = sectionEndIndex(scan, heading);
    const content = lines.slice(heading.index + 1, endIndex).join('\n').trim();
    sectionInfo.set(name, { headingIndex: heading.index, line: heading.line, endIndex, content });
    for (const duplicate of matchingHeadings.slice(1)) {
      issue(
        'review.duplicate-section',
        `审核报告的「## ${name}」章节重复出现；每个必需章节只能出现一次。`,
        duplicate.line,
      );
    }
    if (content.length === 0) {
      issue(
        'review.empty-section',
        `审核报告的「## ${name}」章节为空；每个必需章节都必须写出结论、证据或「无」。`,
        heading.line,
      );
    }
  }

  // ── 旧阻塞关闭核对：新格式报告的必需章节，旧格式首轮报告可以省略 ──────────
  const closureHeading = scan.headings.find(
    (candidate) =>
      candidate.level === 2 &&
      (REVIEW_CLOSURE_ALIASES as readonly string[]).includes(candidate.text.trim()),
  );
  let closureSection:
    | { headingIndex: number; line: number; endIndex: number; content: string }
    | undefined;
  let closureContent: string | undefined;
  if (closureHeading !== undefined) {
    const matchingClosures = scan.headings.filter(
      (candidate) =>
        candidate.level === 2 &&
        (REVIEW_CLOSURE_ALIASES as readonly string[]).includes(candidate.text.trim()),
    );
    const endIndex = sectionEndIndex(scan, closureHeading);
    closureContent = lines.slice(closureHeading.index + 1, endIndex).join('\n').trim();
    closureSection = {
      headingIndex: closureHeading.index,
      line: closureHeading.line,
      endIndex,
      content: closureContent,
    };
    for (const duplicate of matchingClosures.slice(1)) {
      issue(
        'review.duplicate-section',
        `审核报告的「## ${REVIEW_CLOSURE_SECTION}」章节重复出现；该章节只能出现一次。`,
        duplicate.line,
      );
    }
    if (closureContent.length === 0) {
      issue(
        'review.empty-section',
        `审核报告的「## ${REVIEW_CLOSURE_SECTION}」章节为空；首轮写「无」，复审时逐项写上一轮阻塞是「已关闭」还是「未关闭」及对应证据。`,
        closureHeading.line,
      );
    }
  }

  const sectionContent = (name: ReviewSectionName): string | undefined =>
    sectionInfo.get(name)?.content;

  const blockersContent = sectionContent('阻塞项');
  const suggestionsContent = sectionContent('建议项');
  const parsedBlockers =
    blockersContent === undefined ? { entries: [], declaredNone: false } : parseEntries(blockersContent);
  const parsedSuggestions =
    suggestionsContent === undefined
      ? { entries: [], declaredNone: false }
      : parseEntries(suggestionsContent);
  const blockersDeclaredNone = parsedBlockers.declaredNone;
  const suggestionsDeclaredNone = parsedSuggestions.declaredNone;
  const blockers = parsedBlockers.entries;
  const suggestions = parsedSuggestions.entries;

  // ── 阻塞项稳定编号与旧阻塞关闭核对 ────────────────────────────────────
  const blockerItems: ReviewBlocker[] = blockers.map((entryText) => {
    const line = findEntryLine(scan, sectionInfo.get('阻塞项'), entryText);
    return parseBlockerEntry(entryText, line);
  });
  const historyFormat =
    round !== null ||
    closureHeading !== undefined ||
    blockerItems.some(
      (item) => item.id !== null || BLOCKER_ID_LIKE_PATTERN.test(item.text.trim()),
    );

  if (historyFormat && effectiveRound === null) {
    issue(
      'review.missing-round',
      '新格式审核报告必须声明轮次；请在结论行之后写「- 轮次：<正整数>」（首轮为 1，每开始新一轮递增 1）。',
      titleHeading?.line ?? 1,
    );
  }
  if (historyFormat && closureHeading === undefined) {
    issue(
      'review.missing-closure-section',
      `新格式审核报告缺少「## ${REVIEW_CLOSURE_SECTION}」；首轮写「无」，复审时逐项写上一轮每个阻塞是「已关闭」还是「未关闭」及对应证据。`,
      verdictLine ?? titleHeading?.line ?? 1,
    );
  }
  if (historyFormat) {
    for (const item of blockerItems) {
      if (item.id !== null) {
        continue;
      }
      if (BLOCKER_ID_LIKE_PATTERN.test(item.text.trim())) {
        issue(
          'review.invalid-blocker-id',
          `阻塞项编号不合法：「${item.text.slice(0, 30)}」；编号必须是 B 后接不带前导零的正整数（B1、B2……），并用「：」或句点与描述分隔。`,
          item.line,
        );
      } else {
        issue(
          'review.missing-blocker-id',
          `阻塞项缺少稳定编号：「${item.text.slice(0, 30)}」；每条阻塞项必须以「B1：」「B2：」这样的稳定编号开头，修复后复审沿用原编号。`,
          item.line,
        );
      }
    }
    const seenBlockerIds = new Set<string>();
    for (const item of blockerItems) {
      if (item.id === null) {
        continue;
      }
      if (seenBlockerIds.has(item.id)) {
        issue(
          'review.duplicate-blocker-id',
          `阻塞项编号 ${item.id} 在同一份报告中重复出现；每条阻塞项只能使用唯一编号。`,
          item.line,
        );
      }
      seenBlockerIds.add(item.id);
    }
  }

  // ── 阻塞项的任务与验证项引用：只报告关联，不修改任务或验证项 ──────────
  const referenceState = context.verificationState;
  const knownReferenceTasks = new Set(
    (referenceState?.taskCompletion.tasks ?? []).map((task) => task.id),
  );
  const knownReferenceItems = new Map(
    (referenceState?.verificationItems ?? []).map((item) => [item.id, item]),
  );
  for (const item of blockerItems) {
    for (const taskId of item.falseTasks) {
      if (!TASK_REFERENCE_ID_PATTERN.test(taskId)) {
        issue(
          'review.invalid-false-task-reference',
          `阻塞项引用的不实任务编号「${taskId}」不合法；必须在阻塞项中写「不实任务：T1」「不实任务：T1、T2」这样的任务编号。`,
          item.line,
        );
      } else if (referenceState !== undefined && !knownReferenceTasks.has(taskId)) {
        issue(
          'review.unknown-task-reference',
          `阻塞项引用的不实任务 ${taskId} 不在当前任务清单中；只能引用已存在的任务编号。`,
          item.line,
        );
      }
    }
    for (const verificationId of item.verificationItems) {
      if (!VERIFICATION_REFERENCE_ID_PATTERN.test(verificationId)) {
        issue(
          'review.invalid-verification-reference',
          `阻塞项引用的验证项编号「${verificationId}」不合法；必须在阻塞项中写「关联验证项：V1」「关联验证项：V1、V2」这样的验证项编号。`,
          item.line,
        );
      } else if (referenceState !== undefined && !knownReferenceItems.has(verificationId)) {
        issue(
          'review.unknown-verification-reference',
          `阻塞项引用的验证项 ${verificationId} 未在任务清单中声明；只能引用「## 验证项」中的稳定编号。`,
          item.line,
        );
      }
    }
    if (item.falseTasks.length === 0) {
      continue;
    }
    if (item.verificationItems.length === 0) {
      issue(
        'review.false-task-without-verification',
        `阻塞项${item.id === null ? '' : ` ${item.id}`} 声称任务不实，却没有在同一阻塞项中写「关联验证项：V#」；审核只报告问题，必须同时写明被质疑任务与对应验证项，供实现阶段依据最新审核重开。`,
        item.line,
      );
      continue;
    }
    if (referenceState === undefined) {
      continue;
    }
    for (const taskId of item.falseTasks) {
      if (!TASK_REFERENCE_ID_PATTERN.test(taskId) || !knownReferenceTasks.has(taskId)) {
        continue;
      }
      const linked = item.verificationItems.some((verificationId) =>
        knownReferenceItems.get(verificationId)?.tasks.includes(taskId),
      );
      if (!linked) {
        issue(
          'review.false-task-verification-mismatch',
          `阻塞项把任务 ${taskId} 标为不实，但所列的关联验证项（${item.verificationItems.join(
            '、',
          )}）都没有关联任务 ${taskId}；请在「关联验证项：」中引用与 ${taskId} 相关的验证项。`,
          item.line,
        );
      }
    }
  }

  const parsedClosures =
    closureContent === undefined
      ? { entries: [], declaredNone: false }
      : parseEntries(closureContent);
  const closureChecks: ReviewBlockerClosure[] = [];
  const seenClosureIds = new Set<string>();
  for (const entryText of parsedClosures.entries) {
    const line = findEntryLine(scan, closureSection, entryText);
    const text = entryText.trim();
    const prefix = CLOSURE_PREFIX_PATTERN.exec(text);
    if (prefix?.[1] === undefined) {
      if (
        BLOCKER_ID_LIKE_PATTERN.test(text) ||
        text.includes('已关闭') ||
        text.includes('未关闭')
      ) {
        issue(
          'review.invalid-blocker-closure',
          `旧阻塞关闭核对条目无法识别：「${text.slice(0, 40)}」；每项必须以「B<编号>：已关闭」或「B<编号>：未关闭」开头，并写「证据：<具体依据>」。`,
          line,
        );
      }
      continue;
    }
    const id = prefix[1];
    const rest = prefix[2] ?? '';
    const statusMatch = CLOSURE_STATUS_PATTERN.exec(rest);
    if (statusMatch?.[1] === undefined) {
      issue(
        'review.invalid-blocker-closure',
        `旧阻塞 ${id} 的关闭核对缺少明确状态；必须写「${id}：已关闭。证据：……」或「${id}：未关闭。证据：……」，不能含糊省略。`,
        line,
      );
      continue;
    }
    const status: ReviewClosureStatus = statusMatch[1] === '已关闭' ? 'closed' : 'open';
    const remainder = statusMatch[2] ?? '';
    const evidenceMatch = CLOSURE_EVIDENCE_PATTERN.exec(remainder);
    const evidence = evidenceMatch?.[1]?.trim() ?? '';
    if (evidence.length === 0 || !hasSubstantiveClosureEvidence(evidence)) {
      issue(
        'review.blocker-closure-evidence-missing',
        `旧阻塞 ${id} 的关闭核对缺少可核对的具体证据；必须写「证据：<文件:行号、测试/命令与结果、执行记录编号或提交号等>」，只写“已处理”“已修复”或空泛描述不算依据。`,
        line,
      );
    }
    if (seenClosureIds.has(id)) {
      issue(
        'review.duplicate-blocker-closure',
        `旧阻塞 ${id} 的关闭核对重复出现；每个上一轮阻塞只能核对一次。`,
        line,
      );
      continue;
    }
    seenClosureIds.add(id);
    closureChecks.push({ id, status, evidence, text, line });
  }

  // ── 结论与阻塞项的一致性 ──────────────────────────────────────────────
  const blockersSection = sectionInfo.get('阻塞项');
  if (verdict === '通过' && blockersSection !== undefined && blockersContent !== undefined) {
    if (blockers.length > 0 || (!blockersDeclaredNone && blockersContent.trim().length > 0)) {
      issue(
        'review.pass-with-blockers',
        '审核结论为「通过」，但「## 阻塞项」不是「无」；只有阻塞项为零时才允许写通过。请修复阻塞项并复审，不得只删除阻塞项描述或改写结论。',
        blockersSection.line,
      );
    }
  }
  if (verdict === '阻塞' && blockersSection !== undefined) {
    if (blockersContent !== undefined && blockers.length === 0) {
      issue(
        'review.blocked-without-blockers',
        '审核结论为「阻塞」，但「## 阻塞项」为空或只写了「无」；阻塞结论必须列出至少一个具体的阻塞项。若阻塞已全部修复，请复审并更新验证证据后再改为通过。',
        blockersSection.line,
      );
    }
  }

  // ── 已配置检查证据 ────────────────────────────────────────────────────
  const autoSection = sectionInfo.get('已配置检查');
  if (autoSection !== undefined) {
    validateConfiguredCheckSection({
      scan,
      section: autoSection,
      ...(context.checks === undefined ? {} : { checks: context.checks }),
      verdict,
      issue,
    });
  }

  // ── 补充验证：真实运行但未登记为已配置检查的验证 ─────────────────────
  const verificationState = context.verificationState;
  const recordsById = new Map<string, VerificationEvidenceState>(
    (verificationState?.evidence ?? []).map((record) => [record.id, record]),
  );
  const supplementarySection = sectionInfo.get('补充验证');
  if (supplementarySection !== undefined) {
    validateSupplementarySection({
      scan,
      section: supplementarySection,
      verdict,
      ...(verificationState === undefined ? {} : { verificationState }),
      issue,
    });
  }

  // ── 验证证据：逐项核对当前状态与实际记录 ──────────────────────────────
  const evidenceSection = sectionInfo.get('验证证据');
  if (verificationState !== undefined && evidenceSection !== undefined) {
    validateVerificationEvidenceSection({
      scan,
      section: evidenceSection,
      sectionLabel: '验证证据',
      items: verificationState.verificationItems,
      allItems: verificationState.verificationItems,
      recordsById,
      issue,
      codes: {
        missing: 'review.missing-verification-item',
        statusMismatch: 'review.verification-status-mismatch',
        evidenceMismatch: 'review.verification-evidence-mismatch',
      },
      missingMessage: (item) =>
        `「## 验证证据」没有逐项记录验证项 ${item.id} 的当前状态与实际证据；每项都必须写出当前状态，并在当前通过或失败时引用对应的当前证据记录编号（执行记录 E# 或观察记录 O#）。`,
      statusMismatchMessage: (item, reported) =>
        `「## 验证证据」把验证项 ${item.id} 写为「${
          reported === null ? '未写当前状态' : VERIFICATION_STATUS_LABELS[reported]
        }」，但 ACU 当前计算的真实状态是「${VERIFICATION_STATUS_LABELS[item.status]}」；审核必须逐项引用真实验证状态，不能手写通过。`,
      evidenceMismatchMessage: (item) =>
        `验证项 ${item.id} 当前${item.status === 'passed' ? '通过' : '失败'}的真实证据是当前证据记录 ${item.currentEvidence}，但「## 验证证据」没有引用它；旧记录、未运行或手写的“通过”不能作为当前证据。`,
      unknownItemMessage: (id) =>
        `「## 验证证据」引用了未在任务清单中声明的验证项 ${id}；审核只能引用已声明的验证项。`,
    });
  }

  // ── 外部与观察验收：单独核对环境前提、观察者与当前证据 ──────────────────
  const externalItems = (verificationState?.verificationItems ?? []).filter(
    (item) =>
      item.environment === 'external' ||
      item.requiredEvidence.includes('observation-evidence'),
  );
  const externalHeadings = scan.headings.filter(
    (candidate) =>
      candidate.level === 2 &&
      (EXTERNAL_ACCEPTANCE_ALIASES as readonly string[]).includes(candidate.text.trim()),
  );
  const externalHeading = externalHeadings[0];
  let externalSectionInfo:
    | { headingIndex: number; line: number; endIndex: number; content: string }
    | undefined;
  if (externalHeading === undefined) {
    if (externalItems.length > 0) {
      issue(
        'review.missing-section',
        `审核报告缺少必需章节「## ${EXTERNAL_ACCEPTANCE_SECTION}」：本次变更包含外部或观察类验证项，必须单独核对外部环境前提、观察者与当前观察或执行证据。`,
        1,
      );
    }
  } else {
    const endIndex = sectionEndIndex(scan, externalHeading);
    const content = lines.slice(externalHeading.index + 1, endIndex).join('\n').trim();
    externalSectionInfo = {
      headingIndex: externalHeading.index,
      line: externalHeading.line,
      endIndex,
      content,
    };
    for (const duplicate of externalHeadings.slice(1)) {
      issue(
        'review.duplicate-section',
        `审核报告的「## ${EXTERNAL_ACCEPTANCE_SECTION}」章节重复出现；每个必需章节只能出现一次。`,
        duplicate.line,
      );
    }
    if (content.length === 0) {
      issue(
        'review.empty-section',
        `审核报告的「## ${EXTERNAL_ACCEPTANCE_SECTION}」章节为空；没有此类验证项时写「无」，有则逐项写出环境前提状态、观察者与当前证据。`,
        externalHeading.line,
      );
    }
  }
  if (verificationState !== undefined && externalSectionInfo !== undefined) {
    validateVerificationEvidenceSection({
      scan,
      section: externalSectionInfo,
      sectionLabel: EXTERNAL_ACCEPTANCE_SECTION,
      items: externalItems,
      allItems: verificationState.verificationItems,
      recordsById,
      issue,
      codes: {
        missing: 'review.missing-external-acceptance',
        statusMismatch: 'review.external-status-mismatch',
        evidenceMismatch: 'review.external-evidence-mismatch',
      },
      missingMessage: (item) =>
        `「## ${EXTERNAL_ACCEPTANCE_SECTION}」没有记录外部或观察类验证项 ${item.id} 的当前状态与环境前提；必须逐项单独核对，不能只在「## 验证证据」带过。`,
      statusMismatchMessage: (item, reported) =>
        `「## ${EXTERNAL_ACCEPTANCE_SECTION}」把验证项 ${item.id} 写为「${
          reported === null ? '未写当前状态' : VERIFICATION_STATUS_LABELS[reported]
        }」，但 ACU 当前计算的真实状态是「${VERIFICATION_STATUS_LABELS[item.status]}」；外部或观察验收不能手写通过，也不能用风险接受代替。`,
      evidenceMismatchMessage: (item) =>
        `验证项 ${item.id} 的当前证据记录是 ${item.currentEvidence}，但「## ${EXTERNAL_ACCEPTANCE_SECTION}」没有引用它；外部或观察验收必须引用当前适用的证据。`,
      unknownItemMessage: (id) =>
        `「## ${EXTERNAL_ACCEPTANCE_SECTION}」引用了未在任务清单中声明的验证项 ${id}；审核只能引用已声明的验证项。`,
      afterItem: (item, segment) => {
        const currentRecord =
          item.currentEvidence === null ? undefined : recordsById.get(item.currentEvidence);
        if (currentRecord?.kind === 'observation-evidence') {
          const observerLabel = currentRecord.observer === 'agent' ? '代理' : '用户';
          if (!segment.text.includes(observerLabel)) {
            issue(
              'review.observation-observer-mismatch',
              `验证项 ${item.id} 的当前观察记录 ${currentRecord.id} 的观察者是「${observerLabel}观察」，但「## ${EXTERNAL_ACCEPTANCE_SECTION}」没有如实标明观察者；不得把代理观察记成用户观察，或用代理观察代替用户确认。`,
              segment.line,
            );
          }
        }
        if (item.prerequisiteStatus === 'missing') {
          for (const name of item.prerequisites.flatMap((entry) => entry.missing)) {
            if (!segment.text.includes(name)) {
              issue(
                'review.external-prerequisite-gap',
                `「## ${EXTERNAL_ACCEPTANCE_SECTION}」没有说明验证项 ${item.id} 缺失的外部前提：环境变量 ${name} 未设置。审核必须展示具体的环境缺口。`,
                segment.line,
              );
            }
          }
        }
      },
    });
  }

  validateVerdictAgainstVerification({
    ...(verificationState === undefined ? {} : { verificationState }),
    verdict,
    issue,
    fallbackLine: verdictLine ?? 1,
    ...(evidenceSection === undefined ? {} : { evidenceSectionLine: evidenceSection.line }),
  });

  // ── 规范轴必须有验收依据 ──────────────────────────────────────────────
  validateSpecBasisSection({ section: sectionInfo.get('规范轴'), issue });

  const report: ReviewReport = {
    title: titleHeading?.text ?? '',
    verdict,
    ...(verdictLine === undefined ? {} : { verdictLine }),
    sections: Object.fromEntries(
      [...sectionInfo.entries()].map(([name, info]) => [name, info.content]),
    ),
    blockers,
    suggestions,
    blockersDeclaredNone,
    suggestionsDeclaredNone,
    round: effectiveRound,
    ...(roundLine === undefined ? {} : { roundLine }),
    historyFormat,
    closureSectionPresent: closureHeading !== undefined,
    ...(closureHeading === undefined ? {} : { closureLine: closureHeading.line }),
    blockerItems,
    closureChecks,
  };
  return { report, issues };
}

/** 根据当前 review.md 的路径推导第 N 轮历史文件应放的位置。 */
function historyPathFor(reviewFile: string, round: number): string {
  const separator = reviewFile.lastIndexOf('/');
  const directory = separator < 0 ? '' : reviewFile.slice(0, separator);
  const name = `${REVIEW_HISTORY_DIRECTORY}/${reviewHistoryFileName(round)}`;
  return directory.length === 0 ? name : `${directory}/${name}`;
}

/**
 * 解析并校验一份审核报告；传入 `context.history` 时同时验证它与已归档历史轮次的关系。
 * 所有问题一次性收集，带稳定错误码、文件与行号；只读，不修改任何文件。
 */
export function inspectReviewText(
  text: string,
  context: ReviewValidationContext,
): ReviewInspection {
  const current = inspectOneRound(text, context);
  const issues: ValidationIssue[] = [...current.issues];
  if (context.history === undefined) {
    return { report: current.report, issues };
  }
  const push = (code: string, message: string, file: string, line?: number): void => {
    issues.push(
      makeIssue({
        code,
        file,
        message,
        ...(line === undefined ? {} : { line }),
        ...(context.changeId === undefined ? {} : { changeId: context.changeId }),
      }),
    );
  };

  const parsedRounds = new Map<number, { report: ReviewReport; file: string }>();
  const sortedHistory = [...context.history].sort((left, right) => left.round - right.round);
  for (const entry of sortedHistory) {
    if (!Number.isInteger(entry.round) || entry.round < 1) {
      push(
        'review.history-invalid',
        `历史审核报告 ${entry.file} 的轮次编号不合法；历史文件必须按第 1、2、3……轮命名且正文保留当时报告。`,
        entry.file,
        1,
      );
      continue;
    }
    if (parsedRounds.has(entry.round)) {
      push(
        'review.history-invalid',
        `第 ${entry.round} 轮审核历史出现了多份报告；每个轮次只能保留一份完整原文，不能用多份互相矛盾的旧报告。`,
        entry.file,
        1,
      );
      continue;
    }
    const inspected = inspectOneRound(
      entry.text,
      {
        file: entry.file,
        ...(context.changeId === undefined ? {} : { changeId: context.changeId }),
      },
      { expectedRound: entry.round },
    );
    issues.push(...inspected.issues);
    parsedRounds.set(entry.round, { report: inspected.report, file: entry.file });
  }

  let currentRound: number | null = current.report.round;
  if (currentRound === null) {
    if (context.history.length === 0) {
      currentRound = 1;
    } else {
      const existing = [...parsedRounds.keys()];
      const highest = existing.length === 0 ? 0 : Math.max(...existing);
      if (!issues.some((issue) => issue.code === 'review.missing-round' && issue.file === context.file)) {
        push(
          'review.missing-round',
          `已存在第 ${existing.join('、')} 轮历史审核报告，当前 review.md 必须写「- 轮次：${
            highest + 1
          }」继续新一轮；不得把复审写回旧轮次或删除旧历史。`,
          context.file,
          current.report.roundLine ?? 1,
        );
      }
      return { report: current.report, issues };
    }
  }

  for (const [round, info] of parsedRounds) {
    if (round >= currentRound) {
      push(
        'review.history-ahead',
        `当前 review.md 声称是第 ${currentRound} 轮，但历史中已经存在第 ${round} 轮报告；只有最新一轮可以是当前报告，请把新复审写成第 ${
          Math.max(...parsedRounds.keys()) + 1
        } 轮，而不是把旧报告改回当前。`,
        info.file,
        1,
      );
    }
  }
  for (let round = 1; round < currentRound; round += 1) {
    if (parsedRounds.has(round)) {
      continue;
    }
    push(
      'review.history-missing',
      `第 ${round} 轮审核历史缺失：当前报告是第 ${currentRound} 轮，必须保留上一轮完整报告。请把第 ${round} 轮审核报告完整原文补齐到 ${historyPathFor(
        context.file,
        round,
      )}（先归档、再撰写；不能删除旧阻塞项或改写轮次/旧结论让校验通过）。`,
      context.file,
      current.report.roundLine ?? current.report.verdictLine ?? 1,
    );
  }

  const earlierIds = new Set<string>();
  for (let round = 1; round <= currentRound; round += 1) {
    const info =
      round === currentRound
        ? { report: current.report, file: context.file }
        : parsedRounds.get(round);
    if (info === undefined) {
      continue;
    }
    const previousInfo = round === 1 ? undefined : parsedRounds.get(round - 1);
    if (round === 1 || previousInfo !== undefined) {
      checkRoundRelationship({
        round,
        report: info.report,
        file: info.file,
        ...(previousInfo === undefined
          ? {}
          : { previous: previousInfo.report, previousFile: previousInfo.file }),
        earlierIds,
        closureSection: REVIEW_CLOSURE_SECTION,
        push,
      });
    }
    for (const blocker of info.report.blockerItems) {
      if (blocker.id !== null) {
        earlierIds.add(blocker.id);
      }
    }
  }
  return { report: current.report, issues };
}

/** 校验审核报告文本，返回全部问题；不抛出异常。 */
export function validateReviewText(
  text: string,
  context: ReviewValidationContext,
): ValidationIssue[] {
  return [...inspectReviewText(text, context).issues];
}

/** 解析审核报告文本（不做语义校验）；供后续归档与提交闸门读取结论与阻塞项。 */
export function parseReviewText(text: string): ReviewReport {
  return inspectReviewText(text, { file: 'review.md' }).report;
}
