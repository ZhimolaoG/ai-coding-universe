import type { ValidationIssue } from './issues.js';

/** 变更 ID：英文小写 kebab-case（仅小写字母、数字与单个连字符）。 */
export const CHANGE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_CHANGE_ID_LENGTH = 64;

export function isValidChangeId(value: string): boolean {
  return (
    value.length > 0 && value.length <= MAX_CHANGE_ID_LENGTH && CHANGE_ID_PATTERN.test(value)
  );
}

/** 提案允许的三档规模（design 4.1）。 */
export const PROPOSAL_SIZES = ['小', '中', '大'] as const;
export type ProposalSize = (typeof PROPOSAL_SIZES)[number];

/** 提案头部的字段标签；`跳过原因` 只在跳过需要同意的阶段时必填。 */
export const PROPOSAL_FIELDS = [
  '变更 ID',
  '规模',
  '适用流程',
  '跳过阶段',
  '跳过原因',
  '基线提交',
] as const;
export type ProposalField = (typeof PROPOSAL_FIELDS)[number];

export const REQUIRED_PROPOSAL_FIELDS = [
  '变更 ID',
  '规模',
  '适用流程',
  '跳过阶段',
  '基线提交',
] as const satisfies readonly ProposalField[];

/** 提案正文必须包含的章节（按标题中出现的词判断，标题可带前后修饰语）。 */
export const REQUIRED_PROPOSAL_SECTIONS = ['背景', '目标', '预期结果', '范围', '约束'] as const;

/** 可识别的流程阶段；`原型` 本来就是可选阶段，跳过它不需要理由。 */
export const PROPOSAL_STAGES = [
  '需求讨论',
  '原型',
  '规范设计',
  '任务清单',
  '实现',
  '审核',
  '提交',
] as const;

export const OPTIONAL_PROPOSAL_STAGES: readonly string[] = ['原型'];
export const NON_SKIPPABLE_PROPOSAL_STAGES: readonly string[] = ['需求讨论'];

/** 解析后的提案头信息：字段原文（未去掉括号注记）与所在行号（1 起始）。 */
export interface ParsedProposal {
  readonly title: string | null;
  readonly fields: Readonly<Partial<Record<ProposalField, string>>>;
  readonly fieldLines: Readonly<Partial<Record<ProposalField, number>>>;
}

const FIELD_LINE_PATTERN =
  /^\s*[-*]\s*(变更 ID|规模|适用流程|跳过阶段|跳过原因|基线提交)\s*[：:]\s*(.*?)\s*$/u;
const HEADING_PATTERN = /^(#{2,6})\s+(.+?)\s*#*\s*$/u;
const LEVEL_TWO_HEADING_PATTERN = /^##\s/u;
const TRAILING_ANNOTATION_PATTERN = /\s*[（(][^（）()]*[）)]\s*$/u;

/**
 * 从提案 Markdown 中解析开头的字段与一级标题。字段位于第一个二级标题之前，
 * 一行一个，冒号可使用全角或半角。这里只做解析，不判断合法性。
 */
export function parseProposalText(text: string): ParsedProposal {
  const lines = text.split(/\r?\n/u);
  const firstSectionIndex = lines.findIndex((line) => LEVEL_TWO_HEADING_PATTERN.test(line));
  const headerEnd = firstSectionIndex === -1 ? lines.length : firstSectionIndex;

  let title: string | null = null;
  for (const line of lines.slice(0, headerEnd)) {
    const match = /^#\s+(.+?)\s*#*\s*$/u.exec(line);
    if (match?.[1] !== undefined) {
      title = match[1];
      break;
    }
  }

  const fields: Partial<Record<ProposalField, string>> = {};
  const fieldLines: Partial<Record<ProposalField, number>> = {};
  for (let index = 0; index < headerEnd; index += 1) {
    const line = lines[index] ?? '';
    const match = FIELD_LINE_PATTERN.exec(line);
    const label = match?.[1] as ProposalField | undefined;
    if (label === undefined || fieldLines[label] !== undefined) {
      continue;
    }
    fields[label] = match?.[2] ?? '';
    fieldLines[label] = index + 1;
  }

  return { title, fields, fieldLines };
}

/** 去掉字段值末尾的括号注记，例如“无（当前目录尚未初始化 Git）”。 */
function withoutAnnotation(value: string): string {
  return value.replace(TRAILING_ANNOTATION_PATTERN, '').trim();
}

interface SectionHeading {
  readonly index: number;
  readonly level: number;
  readonly text: string;
}

function collectHeadings(lines: readonly string[]): SectionHeading[] {
  const headings: SectionHeading[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match = HEADING_PATTERN.exec(lines[index] ?? '');
    if (match?.[1] === undefined || match[2] === undefined) {
      continue;
    }
    headings.push({ index, level: match[1].length, text: match[2] });
  }
  return headings;
}

/** 判断章节标题是否对应某个必需章节；`非目标` 不算作 `目标`。 */
function headingMatches(text: string, keyword: string): boolean {
  if (keyword === '目标') {
    return text.includes('目标') && !text.includes('非目标');
  }
  return text.includes(keyword);
}

/** 校验提案文本，返回全部问题；不读写文件、不抛异常。 */
export interface ProposalContext {
  readonly file?: string;
  /** 活跃变更目录名，应为提案声明的变更 ID。 */
  readonly directoryId?: string;
  /** 所有活跃变更目录名（含自身），用于判断重复。 */
  readonly activeIds?: readonly string[];
  /** 所有归档变更目录名，用于判断重复。 */
  readonly archiveIds?: readonly string[];
}

export function validateProposalText(
  text: string,
  context: ProposalContext = {},
): ValidationIssue[] {
  const file = context.file ?? 'proposal.md';
  const issues: ValidationIssue[] = [];
  const add = (code: string, message: string, line?: number): void => {
    issues.push(line === undefined ? { code, file, message } : { code, file, line, message });
  };

  const parsed = parseProposalText(text);
  const fieldLine = (field: ProposalField): number | undefined => parsed.fieldLines[field];
  const rawValue = (field: ProposalField): string | undefined => parsed.fields[field];

  for (const field of REQUIRED_PROPOSAL_FIELDS) {
    const raw = rawValue(field);
    if (raw === undefined || raw.trim().length === 0) {
      add('proposal.missing-field', `缺少必填字段「${field}」。`, fieldLine(field));
    }
  }

  // 变更 ID：格式、目录一致性与活跃/归档唯一性。
  const declaredId = rawValue('变更 ID')?.trim();
  if (declaredId !== undefined && declaredId.length > 0) {
    if (!isValidChangeId(declaredId)) {
      add(
        'proposal.invalid-change-id',
        `变更 ID 必须是小写 kebab-case（仅小写字母、数字与连字符，例如 add-login），最长 64 个字符（当前值为「${declaredId}」）。`,
        fieldLine('变更 ID'),
      );
    }
  }
  const directoryId = context.directoryId;
  if (directoryId !== undefined && !isValidChangeId(directoryId)) {
    add(
      'proposal.invalid-change-id',
      `变更目录名「${directoryId}」不是合法的小写 kebab-case 变更 ID（仅小写字母、数字与连字符，最长 64 个字符）。`,
      1,
    );
  }
  if (
    declaredId !== undefined &&
    declaredId.length > 0 &&
    isValidChangeId(declaredId) &&
    directoryId !== undefined &&
    declaredId !== directoryId
  ) {
    add(
      'proposal.change-id-mismatch',
      `提案中的变更 ID「${declaredId}」与所在目录名「${directoryId}」不一致；目录名是变更的稳定标识。`,
      fieldLine('变更 ID'),
    );
  }
  const duplicateIds = new Set<string>();
  for (const candidate of [declaredId, directoryId]) {
    if (candidate === undefined || !isValidChangeId(candidate) || duplicateIds.has(candidate)) {
      continue;
    }
    const archived = (context.archiveIds ?? []).includes(candidate);
    const otherActive = (context.activeIds ?? []).some(
      (id) => id === candidate && id !== directoryId,
    );
    if (!archived && !otherActive) {
      continue;
    }
    duplicateIds.add(candidate);
    const where = archived
      ? `已存在于 acu/archive/${candidate}`
      : `已存在于另一个活跃变更 acu/changes/${candidate}`;
    add(
      'proposal.change-id-duplicate',
      `变更 ID「${candidate}」${where}；活跃与归档中的变更 ID 必须唯一。`,
      fieldLine('变更 ID') ?? 1,
    );
  }

  // 规模只能是 小/中/大。
  const sizeValue = rawValue('规模');
  if (sizeValue !== undefined && sizeValue.trim().length > 0) {
    const size = withoutAnnotation(sizeValue);
    if (!(PROPOSAL_SIZES as readonly string[]).includes(size)) {
      add(
        'proposal.invalid-size',
        `规模只能是小、中、大（当前值为「${size}」）。`,
        fieldLine('规模'),
      );
    }
  }

  // 跳过阶段：只允许可识别阶段；除可选的原型外，跳过必须写明原因。
  const skipValue = rawValue('跳过阶段');
  if (skipValue !== undefined && skipValue.trim().length > 0) {
    const rawSkip = skipValue.trim();
    let skipped: string[] = [];
    if (withoutAnnotation(rawSkip) !== '无') {
      const entries = rawSkip
        .split(/[\s、,，;；]+/u)
        .map((token) => token.trim())
        .filter((token) => token.length > 0)
        .map((token) => {
          const annotation = /[（(]([^（）()]*)[）)]\s*$/u.exec(token)?.[1]?.trim() ?? '';
          return { stage: withoutAnnotation(token), annotation };
        })
        .filter((entry) => entry.stage.length > 0);
      skipped = [...new Set(entries.map((entry) => entry.stage))];
      // 也接受把简短原因写进括号，例如“规范设计（原因：只改文案）”。
      const inlineReasons = new Set<string>();
      for (const entry of entries) {
        const text = entry.annotation.replace(/^(?:原因|理由)\s*[：:]\s*/u, '').trim();
        const isOnlyConsent = /^(?:已|经)?(?:用户)?(?:明确)?同意[。.!！]?$/u.test(text);
        if (text.length > 0 && !isOnlyConsent) {
          inlineReasons.add(entry.stage);
        }
      }
      if (skipped.length === 0) {
        add(
          'proposal.invalid-skip-stage',
          '跳过阶段必须是「无」，或用顿号分隔的可识别阶段名（原型、规范设计、任务清单、实现、审核、提交）。',
          fieldLine('跳过阶段'),
        );
      }
      for (const stage of skipped) {
        if (NON_SKIPPABLE_PROPOSAL_STAGES.includes(stage)) {
          add(
            'proposal.invalid-skip-stage',
            `「${stage}」是每个变更的必经阶段，不能跳过。`,
            fieldLine('跳过阶段'),
          );
        } else if (!(PROPOSAL_STAGES as readonly string[]).includes(stage)) {
          add(
            'proposal.invalid-skip-stage',
            `跳过阶段中的「${stage}」不是可识别的阶段；可跳过阶段：原型、规范设计、任务清单、实现、审核、提交。`,
            fieldLine('跳过阶段'),
          );
        }
      }
      const needReason = skipped.filter(
        (stage) =>
          !OPTIONAL_PROPOSAL_STAGES.includes(stage) &&
          (PROPOSAL_STAGES as readonly string[]).includes(stage),
      );
      if (needReason.length > 0) {
        const reasonRaw = rawValue('跳过原因')?.trim();
        const reason = reasonRaw === undefined ? '' : withoutAnnotation(reasonRaw);
        const hasSeparateReason = reason.length > 0 && reason !== '无';
        const missingReason = needReason.filter((stage) => !inlineReasons.has(stage));
        if (!hasSeparateReason && missingReason.length > 0) {
          add(
            'proposal.missing-skip-reason',
            `跳过阶段「${missingReason.join('、')}」必须在「跳过原因」中写明原因，并已得到用户明确同意。`,
            fieldLine('跳过阶段') ?? fieldLine('跳过原因') ?? 1,
          );
        }
      }
    }
  }

  // 基线提交：Git SHA（7–40 位十六进制）或“无”。
  const baselineValue = rawValue('基线提交');
  if (baselineValue !== undefined && baselineValue.trim().length > 0) {
    const baseline = withoutAnnotation(baselineValue);
    const isNone = baseline === '无' || baseline.startsWith('无');
    if (!isNone && !/^[0-9a-f]{7,40}$/iu.test(baseline)) {
      add(
        'proposal.invalid-baseline',
        '基线提交必须是 Git 提交 SHA（7–40 位十六进制）或「无」（可加括号说明原因）。',
        fieldLine('基线提交'),
      );
    }
  }

  // 必需章节：存在且正文非空。
  const lines = text.split(/\r?\n/u);
  const headings = collectHeadings(lines);
  for (const keyword of REQUIRED_PROPOSAL_SECTIONS) {
    const heading = headings.find((candidate) => headingMatches(candidate.text, keyword));
    if (heading === undefined) {
      add(
        'proposal.missing-section',
        `缺少必需章节「${keyword}」（请添加标题中包含「${keyword}」的二级标题，例如「## ${keyword}」）。`,
      );
      continue;
    }
    const next = headings.find(
      (candidate) => candidate.index > heading.index && candidate.level <= heading.level,
    );
    const end = next === undefined ? lines.length : next.index;
    const content = lines
      .slice(heading.index + 1, end)
      .join('\n')
      .trim();
    if (content.length === 0) {
      add(
        'proposal.empty-section',
        keyword === '预期结果'
          ? '「预期结果」章节不能为空，至少要写出可验证的验收要点。'
          : `章节「${heading.text}」不能为空。`,
        heading.index + 1,
      );
    }
  }

  return issues;
}
