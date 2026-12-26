import { CHECK_KEYS, type CheckKey, type ConfiguredCheck } from './checks.js';
import { scanMarkdown } from './markdown.js';
import type {
  VerificationEvidenceState,
  VerificationItemState,
  VerificationItemStatus,
  VerificationState,
} from './verification-state.js';

/** 审核报告里的一个二级章节位置与正文。 */
export interface ReviewSectionInfo {
  readonly headingIndex: number;
  readonly line: number;
  readonly endIndex: number;
  readonly content: string;
}

export type ReviewIssueSink = (
  code: string,
  message: string,
  line?: number,
) => void;

type Scan = ReturnType<typeof scanMarkdown>;

const EM_OR_CODE_MARKERS = /\*\*|__|`/gu;

/** 把“无”及其标点/强调变体归一化；其它文本保持原样。 */
export function normalizeNone(value: string): string {
  return value
    .replace(EM_OR_CODE_MARKERS, '')
    .trim()
    .replace(/[。.！!]+$/u, '')
    .trim();
}

export function isNoneText(value: string): boolean {
  return normalizeNone(value) === '无';
}

const FAILURE_MARKERS = ['失败', '未通过', '不通过', '超时'] as const;
const SUCCESS_MARKERS = ['通过', '成功'] as const;

export type LineOutcome = 'pass' | 'fail' | 'none';

/** 以最早出现的结果标记判断一行的检查结果；同时出现时保守地视为失败。 */
export function lineOutcome(line: string): LineOutcome {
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

export interface EvidenceLine {
  readonly index: number;
  readonly text: string;
}

/** 一条检查或验证证据：列表项或段落及其续行，围栏代码块整体属于所在证据。 */
export interface EvidenceEntry {
  readonly start: number;
  readonly lines: readonly EvidenceLine[];
  readonly text: string;
}

const LIST_ITEM_PATTERN = /^\s*(?:[-*+]|\d+[.)])\s+(.+?)\s*$/u;

/**
 * 把证据章节正文切成条目：空行（围栏之外）与下一个列表项分隔条目；
 * 缩进续行与围栏代码块（含围栏内的空行与看起来像列表项的行）都属于所在条目。
 */
export function collectEvidenceEntries(
  scan: Scan,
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

export { VERIFICATION_STATUS_LABELS };

export interface VerificationEvidenceSegment {
  readonly id: string;
  readonly text: string;
  readonly line: number;
}

/** 找出文本中以 V 开头的稳定验证项编号及其起始位置。 */
export function findVerificationIds(
  text: string,
): Array<{ readonly id: string; readonly start: number }> {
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
export function findEvidenceIds(text: string): string[] {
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
export function splitVerificationEvidenceSegments(
  entry: EvidenceEntry,
): VerificationEvidenceSegment[] {
  const matches = findVerificationIds(entry.text);
  return matches.map((match, index) => {
    const end = matches[index + 1]?.start ?? entry.text.length;
    const text = entry.text.slice(match.start, end);
    const newlines = entry.text.slice(0, match.start).split('\n').length - 1;
    return { id: match.id, text, line: entry.start + newlines + 1 };
  });
}

/** 读取审核报告里为某个验证项写下的状态标签；无法识别时为 null。 */
export function reportedVerificationStatus(text: string): VerificationItemStatus | null {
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

export const RESULT_EVIDENCE_PATTERN =
  /(?:通过|成功|失败|不通过|未通过|退出码|exit\s*code|exit\s+\d+|\bPASS\b|\bFAIL\b|✓|✗|✅|❌|超时)/iu;
export const CHECK_TEXT_KEYWORDS = ['测试', '类型检查', '构建'] as const;
export const ACCEPTANCE_ID_PATTERN = /REQ-[A-Z][A-Z0-9]*-\d{3}/u;

function mentionsCheckKey(text: string, key: CheckKey): boolean {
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
}

/** `## 已配置检查`：是否真的运行了配置命令、是否为未配置检查编造通过结果。 */
export function validateConfiguredCheckSection(input: {
  readonly scan: Scan;
  readonly section: ReviewSectionInfo;
  readonly checks?: readonly ConfiguredCheck[];
  readonly verdict: '通过' | '阻塞' | null;
  readonly issue: ReviewIssueSink;
}): void {
  const { scan, section, checks, verdict, issue } = input;
  if (section.content.length === 0) {
    return;
  }
  const endIndex = section.endIndex;
  const configured = checks ?? [];
  const configuredCommands = configured.map((check) => check.command);
  const entries = collectEvidenceEntries(scan, section.headingIndex + 1, endIndex);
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

  // 没有传入配置上下文时（例如只做纯结构解析）不判断“命令是否齐全”，
  // 但仍会检查“失败却写通过”的自相矛盾证据。
  if (checks !== undefined) {
    for (const check of configured) {
      const mentionsCommand = (entry: EvidenceEntry): EvidenceLine | undefined =>
        entry.lines.find((line) => line.text.includes(check.command));
      const candidates = entries.filter((entry) => mentionsCommand(entry) !== undefined);
      if (candidates.length === 0) {
        issue(
          'review.missing-check-evidence',
          `「## 已配置检查」没有记录已配置的检查命令「${check.command}」（acu/config.yaml 的 checks.${check.key}）；必须实际运行并记录命令与结果。`,
          section.line,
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
        const mentioned = entry.lines.find((line) => mentionsCheckKey(line.text, key));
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
        CHECK_KEYS.some((key) => new RegExp(`\\b${key}\\b`, 'iu').test(line.text)) ||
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

/** `## 补充验证`：真实执行但未登记为已配置检查的验证必须引用当前执行记录。 */
export function validateSupplementarySection(input: {
  readonly scan: Scan;
  readonly section: ReviewSectionInfo;
  readonly verdict: '通过' | '阻塞' | null;
  readonly verificationState?: VerificationState;
  readonly issue: ReviewIssueSink;
}): void {
  const { scan, section, verdict, verificationState, issue } = input;
  if (section.content.length === 0) {
    return;
  }
  const recordsById = new Map<string, VerificationEvidenceState>(
    (verificationState?.evidence ?? []).map((record) => [record.id, record]),
  );
  const entries = collectEvidenceEntries(scan, section.headingIndex + 1, section.endIndex);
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

export interface VerificationEvidenceSectionInput {
  readonly scan: Scan;
  readonly section: ReviewSectionInfo;
  readonly sectionLabel: string;
  readonly items: readonly VerificationItemState[];
  readonly allItems: readonly VerificationItemState[];
  readonly recordsById: ReadonlyMap<string, VerificationEvidenceState>;
  readonly issue: ReviewIssueSink;
  readonly codes: {
    readonly missing: string;
    readonly statusMismatch: string;
    readonly evidenceMismatch: string;
  };
  readonly missingMessage: (item: VerificationItemState) => string;
  readonly statusMismatchMessage: (
    item: VerificationItemState,
    reported: VerificationItemStatus | null,
  ) => string;
  readonly evidenceMismatchMessage: (item: VerificationItemState) => string;
  readonly afterItem?: (
    item: VerificationItemState,
    segment: VerificationEvidenceSegment,
  ) => void;
  readonly unknownItemMessage: (id: string) => string;
}

/**
 * 「## 验证证据」与「## 外部与观察验收」共用的核对机制：
 * 逐项找片段、核对报告写的状态与 ACU 计算的真实状态、检查引用的记录编号与当前证据。
 * 两个章节只在错误码和提示文案上不同，其它规则完全走这一份实现。
 */
export function validateVerificationEvidenceSection(
  input: VerificationEvidenceSectionInput,
): void {
  const { scan, section, sectionLabel, items, allItems, recordsById, issue, codes } = input;
  if (section.content.length === 0) {
    return;
  }
  const entries = collectEvidenceEntries(scan, section.headingIndex + 1, section.endIndex);
  const segmentsById = new Map<string, VerificationEvidenceSegment[]>();
  for (const entry of entries) {
    for (const segment of splitVerificationEvidenceSegments(entry)) {
      const existing = segmentsById.get(segment.id) ?? [];
      existing.push(segment);
      segmentsById.set(segment.id, existing);
    }
  }
  const knownIds = new Set(allItems.map((item) => item.id));
  for (const item of items) {
    const segments = segmentsById.get(item.id) ?? [];
    if (segments.length === 0) {
      issue(codes.missing, input.missingMessage(item), section.line);
      continue;
    }
    const segment =
      segments.find((candidate) => reportedVerificationStatus(candidate.text) !== null) ??
      segments[0]!;
    const reported = reportedVerificationStatus(segment.text);
    if (reported !== item.status) {
      issue(codes.statusMismatch, input.statusMismatchMessage(item, reported), segment.line);
    }
    const evidenceIds = findEvidenceIds(segment.text);
    for (const id of evidenceIds) {
      if (!recordsById.has(id)) {
        issue(
          'review.unknown-evidence',
          `「## ${sectionLabel}」中验证项 ${item.id} 引用了不存在的证据记录 ${id}；必须引用 acu verify 产生的执行记录或 acu observe 产生的观察记录。`,
          segment.line,
        );
      }
    }
    if (item.currentEvidence !== null && !evidenceIds.includes(item.currentEvidence)) {
      issue(codes.evidenceMismatch, input.evidenceMismatchMessage(item), segment.line);
    }
    input.afterItem?.(item, segment);
  }
  for (const [id, segments] of segmentsById) {
    if (!knownIds.has(id)) {
      issue('review.unknown-verification-item', input.unknownItemMessage(id), segments[0]!.line);
    }
  }
}

/** 结论为通过时，验证状态必须真的成立；不接受有条件通过。 */
export function validateVerdictAgainstVerification(input: {
  readonly verificationState?: VerificationState;
  readonly verdict: '通过' | '阻塞' | null;
  readonly issue: ReviewIssueSink;
  readonly fallbackLine: number;
  readonly evidenceSectionLine?: number;
}): void {
  const { verificationState, verdict, issue, fallbackLine, evidenceSectionLine } = input;
  if (verificationState === undefined || verdict !== '通过') {
    return;
  }
  if (verificationState.verificationBlocks.length > 0) {
    for (const block of verificationState.verificationBlocks) {
      issue(
        'review.verification-blocked',
        `验证阻断 [${block.code}]：${block.message} 必需验证没有全部成立，审核结论不得为「通过」；本流程不提供有条件通过。`,
        evidenceSectionLine ?? fallbackLine,
      );
    }
  } else if (!verificationState.currentlyVerified) {
    issue(
      'review.verification-blocked',
      '当前验证没有通过：并非全部必需验证项都取得了当前适用的验证证据，审核结论不得为「通过」。',
      evidenceSectionLine ?? fallbackLine,
    );
  }
}

/** `## 规范轴` 必须写出可核对的验收依据。 */
export function validateSpecBasisSection(input: {
  readonly section: ReviewSectionInfo | undefined;
  readonly issue: ReviewIssueSink;
}): void {
  const { section, issue } = input;
  if (section === undefined || section.content.length === 0) {
    return;
  }
  const content = section.content;
  const hasBasis =
    ACCEPTANCE_ID_PATTERN.test(content) ||
    content.includes('验收场景') ||
    content.includes('预期结果') ||
    content.includes('诊断记录');
  if (!hasBasis) {
    issue(
      'review.missing-acceptance-basis',
      '「## 规范轴」没有写明验收依据（规范增量中的需求编号与验收场景、小改动流程中提案的预期结果，或缺陷修复流程中提案的预期结果与诊断记录）；无法证明逐条核对过验收依据。',
      section.line,
    );
  }
}
