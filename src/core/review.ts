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
}

export interface ReviewInspection {
  readonly report: ReviewReport;
  readonly issues: readonly ValidationIssue[];
}

const VERDICT_LINE_PATTERN = /^\s*[-*]\s*(?:\*\*)?结论(?:\*\*)?\s*[：:]\s*(.+?)\s*$/u;
const LIST_ITEM_PATTERN = /^\s*(?:[-*+]|\d+[.)])\s+(.+?)\s*$/u;
const EM_OR_CODE_MARKERS = /\*\*|__|`/gu;
const RESULT_EVIDENCE_PATTERN =
  /(?:通过|成功|失败|不通过|未通过|退出码|exit\s*code|exit\s+\d+|\bPASS\b|\bFAIL\b|✓|✗|✅|❌|超时)/iu;
const ACCEPTANCE_ID_PATTERN = /REQ-[A-Z][A-Z0-9]*-\d{3}/u;
const CHECK_TEXT_KEYWORDS = ['测试', '类型检查', '构建'] as const;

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
export function inspectReviewText(text: string, context: ReviewValidationContext): ReviewInspection {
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
