import { CHECK_KEYS, type ConfiguredCheck, type CheckKey } from './checks.js';
import { makeIssue, type ValidationIssue } from './issues.js';
import { scanMarkdown, sectionEndIndex } from './markdown.js';
import type {
  VerificationEvidenceState,
  VerificationItemState,
  VerificationItemStatus,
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
const RESULT_EVIDENCE_PATTERN =
  /(?:通过|成功|失败|不通过|未通过|退出码|exit\s*code|exit\s+\d+|\bPASS\b|\bFAIL\b|✓|✗|✅|❌|超时)/iu;
const ACCEPTANCE_ID_PATTERN = /REQ-[A-Z][A-Z0-9]*-\d{3}/u;
const CHECK_TEXT_KEYWORDS = ['测试', '类型检查', '构建'] as const;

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

const FAILURE_MARKERS = ['失败', '未通过', '不通过', '超时'] as const;
const SUCCESS_MARKERS = ['通过', '成功'] as const;

/** 把“无”及其标点/强调变体归一化；其它文本保持原样。 */
function normalizeNone(value: string): string {
  return value
    .replace(EM_OR_CODE_MARKERS, '')
    .trim()
    .replace(/[。.！!]+$/u, '')
    .trim();
}

function isNoneText(value: string): boolean {
  return normalizeNone(value) === '无';
}

function normalizeVerdict(raw: string): ReviewVerdict | null {
  const value = normalizeNone(raw);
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

type LineOutcome = 'pass' | 'fail' | 'none';

/** 以最早出现的结果标记判断一行的检查结果；同时出现时保守地视为失败。 */
function lineOutcome(line: string): LineOutcome {
  const candidates: Array<{ readonly index: number; readonly outcome: 'pass' | 'fail' }> = [];
  const add = (marker: string, outcome: 'pass' | 'fail'): void => {
    let from = 0;
    for (;;) {
      const index = line.indexOf(marker, from);
      if (index < 0) {
        break;
      }
      candidates.push({ index, outcome });
      from = index + Math.max(1, marker.length);
    }
  };
  for (const marker of FAILURE_MARKERS) {
    add(marker, 'fail');
  }
  for (const marker of SUCCESS_MARKERS) {
    add(marker, 'pass');
  }
  for (const match of line.matchAll(/\b(?:PASS|FAIL)\b/giu)) {
    candidates.push({
      index: match.index,
      outcome: (match[0] ?? '').toUpperCase() === 'PASS' ? 'pass' : 'fail',
    });
  }
  for (const match of line.matchAll(/退出码\s*[:：]?\s*(-?\d+)/gu)) {
    candidates.push({ index: match.index, outcome: match[1] === '0' ? 'pass' : 'fail' });
  }
  for (const match of line.matchAll(/exit\s+code\s*[:：]?\s*(-?\d+)/giu)) {
    candidates.push({ index: match.index, outcome: match[1] === '0' ? 'pass' : 'fail' });
  }
  for (const match of line.matchAll(/\b(?:✓|✗|✅|❌)\b/gu)) {
    candidates.push({ index: match.index, outcome: match[0] === '✓' || match[0] === '✅' ? 'pass' : 'fail' });
  }
  if (candidates.length === 0) {
    return 'none';
  }
  candidates.sort((a, b) => a.index - b.index || (a.outcome === 'fail' ? -1 : 1));
  return candidates[0]?.outcome ?? 'none';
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
  if (autoSection !== undefined && autoSection.content.length > 0) {
    const endIndex = autoSection.endIndex;
    const configured = context.checks ?? [];
    const configuredCommands = configured.map((check) => check.command);
    const entries = collectEvidenceEntries(scan, autoSection.headingIndex + 1, endIndex);
    const entryOutcome = (entry: EvidenceEntry): LineOutcome => {
      let sawPass = false;
      for (const line of entry.lines) {
        const outcome = lineOutcome(line.text);
        if (outcome === 'fail') {
          return 'fail';
        }
        if (outcome === 'pass') {
          sawPass = true;
        }
      }
      return sawPass ? 'pass' : 'none';
    };
    const mentionsKey = (text: string, key: CheckKey): boolean => {
      switch (key) {
        case 'test':
          return /\btest\b/iu.test(text) || text.includes('测试');
        case 'typecheck':
          return /\btypecheck\b/iu.test(text) || text.includes('类型检查');
        case 'lint':
          return /\blint\b/iu.test(text);
        case 'build':
          return /\bbuild\b/iu.test(text) || text.includes('构建');
      }
    };

    // 没有传入配置上下文时（例如只做纯结构解析）不判断“命令是否齐全”，
    // 但仍会检查“失败却写通过”的自相矛盾证据。
    if (context.checks !== undefined) {
      for (const check of configured) {
        const mentionsCommand = (entry: EvidenceEntry): EvidenceLine | undefined =>
          entry.lines.find((line) => line.text.includes(check.command));
        const candidates = entries.filter((entry) => mentionsCommand(entry) !== undefined);
        if (candidates.length === 0) {
          issue(
            'review.missing-check-evidence',
            `「## 已配置检查」没有记录已配置的检查命令「${check.command}」（acu/config.yaml 的 checks.${check.key}）；必须实际运行并记录命令与结果。`,
            autoSection.line,
          );
          continue;
        }
        const firstCandidate = candidates[0];
        if (firstCandidate === undefined) {
          continue;
        }
        const withEvidence = candidates.find((entry) => RESULT_EVIDENCE_PATTERN.test(entry.text));
        if (withEvidence === undefined) {
          const commandLine = mentionsCommand(firstCandidate);
          issue(
            'review.missing-check-evidence',
            `「## 已配置检查」记录了已配置的检查命令「${check.command}」（checks.${check.key}），但没有写出结果证据（例如「通过（退出码 0）」或「失败（退出码 1）」）；未运行不能算检查证据。`,
            (commandLine?.index ?? firstCandidate.start) + 1,
          );
        }
      }

      // 未配置的检查项可以省略，也可以注明“未配置”；但不得为它们编造通过结果。
      for (const entry of entries) {
        if (entryOutcome(entry) !== 'pass') {
          continue;
        }
        for (const key of CHECK_KEYS) {
          if (configured.some((check) => check.key === key)) {
            continue;
          }
          const mentioned = entry.lines.find((line) => mentionsKey(line.text, key));
          if (mentioned === undefined) {
            continue;
          }
          issue(
            'review.unconfigured-check-result',
            `「## 已配置检查」记录了未配置的检查「${key}」（checks.${key}）的通过结果；acu/config.yaml 没有配置该命令。未配置但真实运行的验证应写在「## 补充验证」并引用真实执行记录，不得把未配置命令写进「## 已配置检查」或编造通过结果。`,
            mentioned.index + 1,
          );
        }
      }
    }

    for (const entry of entries) {
      if (verdict !== '通过') {
        continue;
      }
      const looksLikeCheck = entry.lines.some(
        (line) =>
          configuredCommands.some((command) => line.text.includes(command)) ||
          CHECK_KEYS.some((keyword) => new RegExp(`\\b${keyword}\\b`, 'iu').test(line.text)) ||
          CHECK_TEXT_KEYWORDS.some((keyword) => line.text.includes(keyword)),
      );
      if (!looksLikeCheck) {
        continue;
      }
      const failed = entry.lines.find((line) => lineOutcome(line.text) === 'fail');
      if (failed !== undefined) {
        issue(
          'review.passed-with-failed-check',
          '「## 已配置检查」记录了失败的检查结果，但审核结论为「通过」；已配置检查失败时结论必须为「阻塞」，修复并复审后才能改为通过。',
          failed.index + 1,
        );
      }
    }
  }

  // ── 补充验证：真实运行但未登记为已配置检查的验证 ─────────────────────
  const verificationState = context.verificationState;
  const recordsById = new Map<string, VerificationEvidenceState>(
    (verificationState?.evidence ?? []).map((record) => [record.id, record]),
  );
  const supplementarySection = sectionInfo.get('补充验证');
  if (supplementarySection !== undefined && supplementarySection.content.length > 0) {
    const entries = collectEvidenceEntries(
      scan,
      supplementarySection.headingIndex + 1,
      supplementarySection.endIndex,
    );
    for (const entry of entries) {
      if (isNoneText(entry.text)) {
        continue;
      }
      let sawPass = false;
      let sawFail = false;
      for (const line of entry.lines) {
        const outcome = lineOutcome(line.text);
        if (outcome === 'fail') {
          sawFail = true;
        } else if (outcome === 'pass') {
          sawPass = true;
        }
      }
      if (!sawPass && !sawFail) {
        continue;
      }
      if (sawFail && verdict === '通过') {
        issue(
          'review.passed-with-failed-check',
          '「## 补充验证」记录了失败的验证结果，但审核结论为「通过」；必需验证失败时结论必须为「阻塞」，修复并重新取得当前证据、复审后才能改为通过。',
          entry.start + 1,
        );
      }
      if (verificationState === undefined) {
        continue;
      }
      const referenced = findEvidenceIds(entry.text)
        .map((id) => recordsById.get(id))
        .filter((record): record is VerificationEvidenceState => record !== undefined);
      const valid = referenced.some(
        (record) =>
          record.kind === 'execution-record' &&
          record.applicable &&
          record.current &&
          ((sawPass && record.outcome === 'passed') ||
            (!sawPass && sawFail && record.outcome === 'failed')) &&
          entry.text.includes(record.command),
      );
      if (!valid) {
        const hasCurrentRecord = referenced.some(
          (record) => record.applicable && record.current,
        );
        issue(
          hasCurrentRecord
            ? 'review.supplementary-evidence-mismatch'
            : 'review.supplementary-evidence-missing',
          hasCurrentRecord
            ? '「## 补充验证」的结果与引用的执行记录不一致：必须引用当前适用、结果相符的执行记录，并写出该记录的真实命令；不能用别的命令或手写的“通过”冒充。'
            : '「## 补充验证」写了验证结果，但没有引用由 acu verify 产生且当前适用的执行记录（例如「执行记录 E1」）；手写的“通过”没有对应记录，不能作为工具执行的验证证据。',
          entry.start + 1,
        );
      }
    }
  }

  // ── 验证证据：逐项核对当前状态与实际记录 ──────────────────────────────
  const evidenceSection = sectionInfo.get('验证证据');
  if (
    verificationState !== undefined &&
    evidenceSection !== undefined &&
    evidenceSection.content.length > 0
  ) {
    const entries = collectEvidenceEntries(
      scan,
      evidenceSection.headingIndex + 1,
      evidenceSection.endIndex,
    );
    const segmentsById = new Map<string, VerificationEvidenceSegment[]>();
    for (const entry of entries) {
      for (const segment of splitVerificationEvidenceSegments(entry)) {
        const existing = segmentsById.get(segment.id) ?? [];
        existing.push(segment);
        segmentsById.set(segment.id, existing);
      }
    }
    const itemsById = new Map<string, VerificationItemState>(
      verificationState.verificationItems.map((item) => [item.id, item]),
    );
    for (const item of verificationState.verificationItems) {
      const segments = segmentsById.get(item.id) ?? [];
      if (segments.length === 0) {
        issue(
          'review.missing-verification-item',
          `「## 验证证据」没有逐项记录验证项 ${item.id} 的当前状态与实际证据；每项都必须写出当前状态，并在当前通过或失败时引用对应的当前证据记录编号（执行记录 E# 或观察记录 O#）。`,
          evidenceSection.line,
        );
        continue;
      }
      const segment =
        segments.find((candidate) => reportedVerificationStatus(candidate.text) !== null) ??
        segments[0]!;
      const reported = reportedVerificationStatus(segment.text);
      if (reported !== item.status) {
        issue(
          'review.verification-status-mismatch',
          `「## 验证证据」把验证项 ${item.id} 写为「${
            reported === null ? '未写当前状态' : VERIFICATION_STATUS_LABELS[reported]
          }」，但 ACU 当前计算的真实状态是「${VERIFICATION_STATUS_LABELS[item.status]}」；审核必须逐项引用真实验证状态，不能手写通过。`,
          segment.line,
        );
      }
      const evidenceIds = findEvidenceIds(segment.text);
      for (const id of evidenceIds) {
        if (!recordsById.has(id)) {
          issue(
            'review.unknown-evidence',
            `「## 验证证据」中验证项 ${item.id} 引用了不存在的证据记录 ${id}；必须引用 acu verify 产生的执行记录或 acu observe 产生的观察记录。`,
            segment.line,
          );
        }
      }
      if (
        (item.status === 'passed' || item.status === 'failed') &&
        item.currentEvidence !== null &&
        !evidenceIds.includes(item.currentEvidence)
      ) {
        issue(
          'review.verification-evidence-mismatch',
          `验证项 ${item.id} 当前${item.status === 'passed' ? '通过' : '失败'}的真实证据是当前证据记录 ${item.currentEvidence}，但「## 验证证据」没有引用它；旧记录、未运行或手写的“通过”不能作为当前证据。`,
          segment.line,
        );
      }
    }
    for (const [id, segments] of segmentsById) {
      if (!itemsById.has(id)) {
        issue(
          'review.unknown-verification-item',
          `「## 验证证据」引用了未在任务清单中声明的验证项 ${id}；审核只能引用已声明的验证项。`,
          segments[0]!.line,
        );
      }
    }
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
  if (
    verificationState !== undefined &&
    externalSectionInfo !== undefined &&
    externalSectionInfo.content.length > 0
  ) {
    const entries = collectEvidenceEntries(
      scan,
      externalSectionInfo.headingIndex + 1,
      externalSectionInfo.endIndex,
    );
    const segmentsById = new Map<string, VerificationEvidenceSegment[]>();
    for (const entry of entries) {
      for (const segment of splitVerificationEvidenceSegments(entry)) {
        const existing = segmentsById.get(segment.id) ?? [];
        existing.push(segment);
        segmentsById.set(segment.id, existing);
      }
    }
    const itemsById = new Map<string, VerificationItemState>(
      verificationState.verificationItems.map((item) => [item.id, item]),
    );
    for (const item of externalItems) {
      const segments = segmentsById.get(item.id) ?? [];
      if (segments.length === 0) {
        issue(
          'review.missing-external-acceptance',
          `「## ${EXTERNAL_ACCEPTANCE_SECTION}」没有记录外部或观察类验证项 ${item.id} 的当前状态与环境前提；必须逐项单独核对，不能只在「## 验证证据」带过。`,
          externalSectionInfo.line,
        );
        continue;
      }
      const segment =
        segments.find((candidate) => reportedVerificationStatus(candidate.text) !== null) ??
        segments[0]!;
      const reported = reportedVerificationStatus(segment.text);
      if (reported !== item.status) {
        issue(
          'review.external-status-mismatch',
          `「## ${EXTERNAL_ACCEPTANCE_SECTION}」把验证项 ${item.id} 写为「${
            reported === null ? '未写当前状态' : VERIFICATION_STATUS_LABELS[reported]
          }」，但 ACU 当前计算的真实状态是「${VERIFICATION_STATUS_LABELS[item.status]}」；外部或观察验收不能手写通过，也不能用风险接受代替。`,
          segment.line,
        );
      }
      const evidenceIds = findEvidenceIds(segment.text);
      for (const id of evidenceIds) {
        if (!recordsById.has(id)) {
          issue(
            'review.unknown-evidence',
            `「## ${EXTERNAL_ACCEPTANCE_SECTION}」中验证项 ${item.id} 引用了不存在的证据记录 ${id}；必须引用 acu verify 或 acu observe 实际产生的记录。`,
            segment.line,
          );
        }
      }
      if (item.currentEvidence !== null && !evidenceIds.includes(item.currentEvidence)) {
        issue(
          'review.external-evidence-mismatch',
          `验证项 ${item.id} 的当前证据记录是 ${item.currentEvidence}，但「## ${EXTERNAL_ACCEPTANCE_SECTION}」没有引用它；外部或观察验收必须引用当前适用的证据。`,
          segment.line,
        );
      }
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
    }
    for (const [id, segments] of segmentsById) {
      if (!itemsById.has(id)) {
        issue(
          'review.unknown-verification-item',
          `「## ${EXTERNAL_ACCEPTANCE_SECTION}」引用了未在任务清单中声明的验证项 ${id}；审核只能引用已声明的验证项。`,
          segments[0]!.line,
        );
      }
    }
  }

  if (verificationState !== undefined && verdict === '通过') {
    if (verificationState.verificationBlocks.length > 0) {
      for (const block of verificationState.verificationBlocks) {
        issue(
          'review.verification-blocked',
          `验证阻断 [${block.code}]：${block.message} 必需验证没有全部成立，审核结论不得为「通过」；本流程不提供有条件通过。`,
          evidenceSection?.line ?? verdictLine ?? 1,
        );
      }
    } else if (!verificationState.currentlyVerified) {
      issue(
        'review.verification-blocked',
        '当前验证没有通过：并非全部必需验证项都取得了当前适用的验证证据，审核结论不得为「通过」。',
        evidenceSection?.line ?? verdictLine ?? 1,
      );
    }
  }

  // ── 规范轴必须有验收依据 ──────────────────────────────────────────────
  const specSection = sectionInfo.get('规范轴');
  if (specSection !== undefined && specSection.content.length > 0) {
    const content = specSection.content;
    const hasBasis =
      ACCEPTANCE_ID_PATTERN.test(content) ||
      content.includes('验收场景') ||
      content.includes('预期结果') ||
      content.includes('诊断记录');
    if (!hasBasis) {
      issue(
        'review.missing-acceptance-basis',
        '「## 规范轴」没有写明验收依据（规范增量中的需求编号与验收场景、小改动流程中提案的预期结果，或缺陷修复流程中提案的预期结果与诊断记录）；无法证明逐条核对过验收依据。',
        specSection.line,
      );
    }
  }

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

interface EvidenceLine {
  readonly index: number;
  readonly text: string;
}

/** 一条检查或验证证据：列表项或段落及其续行，围栏代码块整体属于所在证据。 */
interface EvidenceEntry {
  readonly start: number;
  readonly lines: readonly EvidenceLine[];
  readonly text: string;
}

/**
 * 把证据章节正文切成条目：空行（围栏之外）与下一个列表项分隔条目；
 * 缩进续行与围栏代码块（含围栏内的空行与看起来像列表项的行）都属于所在条目。
 */
function collectEvidenceEntries(
  scan: ReturnType<typeof scanMarkdown>,
  start: number,
  end: number,
): EvidenceEntry[] {
  const entries: EvidenceEntry[] = [];
  let index = start;
  while (index < end) {
    const first = scan.lines[index] ?? '';
    if (scan.fenced[index] !== true && first.trim().length === 0) {
      index += 1;
      continue;
    }
    const entryStart = index;
    const entryIndent = (/^\s*/u.exec(first)?.[0].length ?? 0);
    const entryLines: EvidenceLine[] = [];
    while (index < end) {
      const line = scan.lines[index] ?? '';
      const fenced = scan.fenced[index] === true;
      if (!fenced && line.trim().length === 0) {
        break;
      }
      if (index > entryStart && !fenced && LIST_ITEM_PATTERN.test(line)) {
        const indent = /^\s*/u.exec(line)?.[0].length ?? 0;
        if (indent <= entryIndent) {
          break;
        }
      }
      entryLines.push({ index, text: line });
      index += 1;
    }
    entries.push({
      start: entryStart,
      lines: entryLines,
      text: entryLines.map((line) => line.text).join('\n'),
    });
  }
  return entries;
}

const VERIFICATION_STATUS_LABELS: Readonly<Record<VerificationItemStatus, string>> = {
  'not-run': '未运行',
  passed: '当前通过',
  failed: '失败',
  stale: '证据过期',
};

interface VerificationEvidenceSegment {
  readonly id: string;
  readonly text: string;
  readonly line: number;
}

/** 找出文本中以 V 开头的稳定验证项编号及其起始位置。 */
function findVerificationIds(text: string): Array<{ readonly id: string; readonly start: number }> {
  const found: Array<{ readonly id: string; readonly start: number }> = [];
  const pattern = /(^|[^A-Za-z0-9_])(V[1-9]\d*)(?![0-9A-Za-z_])/gu;
  for (const match of text.matchAll(pattern)) {
    const id = match[2];
    if (id === undefined) {
      continue;
    }
    found.push({ id, start: (match.index ?? 0) + (match[1]?.length ?? 0) });
  }
  return found;
}

/** 找出文本中以 E 开头的执行记录编号或以 O 开头的观察记录编号。 */
function findEvidenceIds(text: string): string[] {
  const found: string[] = [];
  const pattern = /(^|[^A-Za-z0-9_])([EO][1-9]\d*)(?![0-9A-Za-z_])/gu;
  for (const match of text.matchAll(pattern)) {
    if (match[2] !== undefined) {
      found.push(match[2]);
    }
  }
  return [...new Set(found)];
}

/**
 * 把一段证据条目按出现的验证项编号切成多个片段。每条列表项通常只写一项；
 * 同一段里并排写多项时也能分别核对各自的状态与证据。
 */
function splitVerificationEvidenceSegments(entry: EvidenceEntry): VerificationEvidenceSegment[] {
  const matches = findVerificationIds(entry.text);
  return matches.map((match, index) => {
    const end = matches[index + 1]?.start ?? entry.text.length;
    const text = entry.text.slice(match.start, end);
    const newlines = entry.text.slice(0, match.start).split('\n').length - 1;
    return { id: match.id, text, line: entry.start + newlines + 1 };
  });
}

/** 读取审核报告里为某个验证项写下的状态标签；无法识别时为 null。 */
function reportedVerificationStatus(text: string): VerificationItemStatus | null {
  // 只看状态所在的短句，忽略括号内的退出码/记录说明，避免“通过（退出码 0）”之外的
  // 解释文字（例如证据描述）干扰状态判断；也支持把状态写在验证项下一行的写法。
  const cleaned = text.replace(/[（(][^）)]*[）)]/gu, '');
  for (const clause of cleaned.split(/[；;\n]/u)) {
    if (clause.includes('未运行')) {
      return 'not-run';
    }
    if (clause.includes('过期')) {
      return 'stale';
    }
    if (clause.includes('失败') || clause.includes('未通过') || clause.includes('不通过')) {
      return 'failed';
    }
    if (clause.includes('当前通过') || clause.includes('通过')) {
      return 'passed';
    }
  }
  return null;
}

/** 根据当前 review.md 的路径推导第 N 轮历史文件应放的位置。 */
function historyPathFor(reviewFile: string, round: number): string {
  const separator = reviewFile.lastIndexOf('/');
  const directory = separator < 0 ? '' : reviewFile.slice(0, separator);
  const name = `${REVIEW_HISTORY_DIRECTORY}/${reviewHistoryFileName(round)}`;
  return directory.length === 0 ? name : `${directory}/${name}`;
}

interface RoundRelationshipInput {
  readonly round: number;
  readonly report: ReviewReport;
  readonly file: string;
  readonly previous?: ReviewReport;
  readonly previousFile?: string;
  readonly earlierIds: ReadonlySet<string>;
  readonly push: (
    code: string,
    message: string,
    file: string,
    line?: number,
  ) => void;
}

/**
 * 核对一轮报告与之前各轮的关系：旧阻塞逐项关闭核对、已关闭/未关闭与当前阻塞项一致、
 * 新问题使用新编号、同一问题回归沿用原编号。单份报告自身的结构问题由 inspectOneRound 报告。
 */
function checkRoundRelationship(input: RoundRelationshipInput): void {
  const { round, report, file, previous, previousFile, earlierIds, push } = input;
  const currentIds = new Set(
    report.blockerItems.flatMap((item) => (item.id === null ? [] : [item.id])),
  );
  // 升级前的历史报告没有稳定阻塞编号，只能作为当时的完整快照保留，
  // 不能反写成带 B# 的新格式。新报告从不变量重新核对当前问题；
  // 从这份旧快照之后产生的阻塞才开始纳入稳定编号与逐项关闭核对。
  const previousItems =
    previous !== undefined && !previous.historyFormat ? [] : (previous?.blockerItems ?? []);
  const previousIds = new Set(
    previousItems.flatMap((item) => (item.id === null ? [] : [item.id])),
  );

  const closureById = new Map<string, ReviewBlockerClosure>();
  for (const closure of report.closureChecks) {
    if (!closureById.has(closure.id)) {
      closureById.set(closure.id, closure);
    }
  }

  for (const closure of report.closureChecks) {
    if (previousIds.has(closure.id)) {
      continue;
    }
    const available = [...previousIds].sort();
    push(
      'review.invalid-blocker-reference',
      previous === undefined
        ? `「## ${REVIEW_CLOSURE_SECTION}」引用了 ${closure.id}，但这是第 ${round} 轮的首轮审核，没有上一轮阻塞项可核对；首轮只写「无」，不得引用不存在的旧阻塞。`
        : `「## ${REVIEW_CLOSURE_SECTION}」引用了 ${closure.id}，但它不在上一轮（第 ${round - 1} 轮）的阻塞项中；上一轮的阻塞编号是 ${
            available.length === 0 ? '（无）' : available.join('、')
          }。不得引用不存在的旧项，也不能给上一轮漏掉的问题补造编号。`,
      file,
      closure.line,
    );
  }

  if (previous !== undefined) {
    for (const item of previousItems) {
      if (item.id === null) {
        push(
          'review.previous-blocker-unidentified',
          `上一轮（第 ${round - 1} 轮）的阻塞项「${item.text.slice(0, 30)}」没有稳定编号，无法逐项核对是否关闭。必须保留上一轮完整报告原文，并恢复当时已带稳定编号（B1、B2……）的报告版本补齐历史；不得删除旧项或改写旧结论。`,
          previousFile ?? file,
          item.line,
        );
        continue;
      }
      const closure = closureById.get(item.id);
      if (closure === undefined) {
        push(
          'review.missing-blocker-closure',
          `上一轮阻塞 ${item.id} 没有出现在「## ${REVIEW_CLOSURE_SECTION}」；必须逐项写明是「已关闭」还是「未关闭」并给出对应证据，遗漏、只写「已处理」或含糊省略都不能通过。`,
          file,
          report.closureLine ?? report.roundLine ?? report.verdictLine ?? 1,
        );
        continue;
      }
      if (closure.status === 'open' && !currentIds.has(item.id)) {
        push(
          'review.unresolved-blocker-omitted',
          `旧阻塞 ${item.id} 在关闭核对中标记为「未关闭」，但当前「## 阻塞项」没有保留它；未关闭的问题必须继续作为当前阻塞项，不能靠从当前列表删除来消除。`,
          file,
          closure.line,
        );
      }
      if (closure.status === 'closed' && currentIds.has(item.id)) {
        push(
          'review.closed-blocker-still-listed',
          `旧阻塞 ${item.id} 在关闭核对中标记为「已关闭」，却又出现在当前「## 阻塞项」；两者相互矛盾，请按实际证据写清已关闭还是仍未关闭。`,
          file,
          closure.line,
        );
      }
    }
  }

  let maximumEarlier = 0;
  for (const id of earlierIds) {
    const number = Number.parseInt(id.slice(1), 10);
    if (Number.isFinite(number) && number > maximumEarlier) {
      maximumEarlier = number;
    }
  }
  for (const blocker of report.blockerItems) {
    if (blocker.id === null || earlierIds.has(blocker.id)) {
      continue;
    }
    const number = Number.parseInt(blocker.id.slice(1), 10);
    if (number <= maximumEarlier) {
      push(
        'review.blocker-id-allocation',
        `阻塞项 ${blocker.id} 从未被使用过，却小于或等于历史最高编号 B${maximumEarlier}；新问题必须分配全新的更大编号（从 B${
          maximumEarlier + 1
        } 起），同一问题回归才沿用原编号。`,
        file,
        blocker.line,
      );
    }
  }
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
