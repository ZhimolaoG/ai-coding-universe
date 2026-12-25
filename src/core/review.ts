import { CHECK_KEYS, type ConfiguredCheck, type CheckKey } from './checks.js';
import { makeIssue, type ValidationIssue } from './issues.js';
import { scanMarkdown, sectionEndIndex } from './markdown.js';

/** 审核报告必须包含的二级章节（design 4.5）。 */
export const REVIEW_SECTIONS = ['规范轴', '质量轴', '自动检查', '阻塞项', '建议项'] as const;
export type ReviewSectionName = (typeof REVIEW_SECTIONS)[number];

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

  // ── 五个必需二级章节 ──────────────────────────────────────────────────
  const sectionInfo = new Map<ReviewSectionName, { headingIndex: number; line: number; content: string }>();
  for (const name of REVIEW_SECTIONS) {
    const heading = scan.headings.find((candidate) => candidate.level === 2 && candidate.text === name);
    if (heading === undefined) {
      issue(
        'review.missing-section',
        `审核报告缺少必需章节「## ${name}」；必须包含「## 规范轴」「## 质量轴」「## 自动检查」「## 阻塞项」「## 建议项」。`,
        1,
      );
      continue;
    }
    const endIndex = sectionEndIndex(scan, heading);
    const content = lines.slice(heading.index + 1, endIndex).join('\n').trim();
    sectionInfo.set(name, { headingIndex: heading.index, line: heading.line, content });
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
        '审核结论为「阻塞」，但「## 阻塞项」为空或只写了「无」；阻塞结论必须列出至少一个具体的阻塞项。若阻塞已全部修复，请复审并更新自动检查证据后再改为通过。',
        blockersSection.line,
      );
    }
  }

  // ── 自动检查证据 ──────────────────────────────────────────────────────
  const autoSection = sectionInfo.get('自动检查');
  if (autoSection !== undefined && autoSection.content.length > 0) {
    const endIndex = sectionEndIndex(scan, {
      index: autoSection.headingIndex,
      line: autoSection.line,
      level: 2,
      text: '自动检查',
    });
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
            `「## 自动检查」没有记录已配置的检查命令「${check.command}」（acu/config.yaml 的 checks.${check.key}）；必须实际运行并记录命令与结果。`,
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
            `「## 自动检查」记录了已配置的检查命令「${check.command}」（checks.${check.key}），但没有写出结果证据（例如「通过（退出码 0）」或「失败（退出码 1）」）；未运行不能算检查证据。`,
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
            `「## 自动检查」记录了未配置的检查「${key}」（checks.${key}）的通过结果；acu/config.yaml 没有配置该命令，不得为未提供的检查编造通过结果。`,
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
          '「## 自动检查」记录了失败的检查结果，但审核结论为「通过」；自动检查失败时结论必须为「阻塞」，修复并复审后才能改为通过。',
          failed.index + 1,
        );
      }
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

/** 一条自动检查证据：列表项或段落及其续行，围栏代码块整体属于所在证据。 */
interface EvidenceEntry {
  readonly start: number;
  readonly lines: readonly EvidenceLine[];
  readonly text: string;
}

/**
 * 把「## 自动检查」正文切成证据条目：空行（围栏之外）与下一个列表项分隔条目；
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
