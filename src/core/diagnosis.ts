import { makeIssue, type ValidationIssue } from './issues.js';
import { scanMarkdown, sectionEndIndex } from './markdown.js';

/** 缺陷诊断的四个状态；只有「已修复」允许进入审核。 */
export const DIAGNOSIS_STATUSES = ['进行中', '已定位', '已修复', '受阻'] as const;
export type DiagnosisStatus = (typeof DIAGNOSIS_STATUSES)[number];

/** 诊断记录必须包含的二级章节。 */
export const DIAGNOSIS_SECTIONS = [
  '症状与期望',
  '反馈回路',
  '复现与最小化',
  '假设与证据',
  '根因',
  '修复与回归保护',
  '验证',
  '清理',
] as const;
export type DiagnosisSectionName = (typeof DIAGNOSIS_SECTIONS)[number];

export interface DiagnosisReport {
  /** 一级标题；缺少时为空字符串。 */
  readonly title: string;
  /** 标题之后声明的状态；缺少或非法时为 null。 */
  readonly status: DiagnosisStatus | null;
  readonly statusLine?: number;
  readonly sections: Readonly<Partial<Record<DiagnosisSectionName, string>>>;
}

export interface DiagnosisInspection {
  readonly report: DiagnosisReport;
  readonly issues: readonly ValidationIssue[];
}

export interface DiagnosisValidationContext {
  readonly file: string;
  readonly changeId?: string;
}

const STATUS_LINE_PATTERN = /^\s*[-*]\s*(?:\*\*)?状态(?:\*\*)?\s*[：:]\s*(.+?)\s*$/u;
const FAILURE_EVIDENCE_PATTERN =
  /(?:失败|未通过|不通过|红|退出码\s*[1-9]\d*|\bFAIL\b|❌)/iu;
const SUCCESS_EVIDENCE_PATTERN =
  /(?:通过|成功|绿|退出码\s*0\b|\bPASS\b|✅)/iu;

function normalizeStatus(value: string): DiagnosisStatus | null {
  const normalized = value
    .replace(/\*\*|__|`/gu, '')
    .trim()
    .replace(/[。.！!]+$/u, '')
    .trim();
  return (DIAGNOSIS_STATUSES as readonly string[]).includes(normalized)
    ? (normalized as DiagnosisStatus)
    : null;
}

/** 解析诊断记录的结构与状态；不做语义校验，也不读写文件。 */
export function parseDiagnosisText(text: string): DiagnosisReport {
  const scan = scanMarkdown(text);
  const lines = scan.lines;

  let firstContentIndex = 0;
  while (firstContentIndex < lines.length && (lines[firstContentIndex] ?? '').trim() === '') {
    firstContentIndex += 1;
  }
  const titleHeading = scan.headings.find(
    (heading) => heading.index === firstContentIndex && heading.level === 1,
  );

  let status: DiagnosisStatus | null = null;
  let statusLine: number | undefined;
  const firstLevelTwo = scan.headings.find((heading) => heading.level === 2);
  const headerEnd = firstLevelTwo?.index ?? lines.length;
  for (let index = 0; index < headerEnd; index += 1) {
    if (scan.fenced[index] === true) {
      continue;
    }
    const match = STATUS_LINE_PATTERN.exec(lines[index] ?? '');
    if (match?.[1] === undefined) {
      continue;
    }
    const parsed = normalizeStatus(match[1]);
    if (status === null && parsed !== null) {
      status = parsed;
      statusLine = index + 1;
    }
  }

  const sections: Partial<Record<DiagnosisSectionName, string>> = {};
  for (const name of DIAGNOSIS_SECTIONS) {
    const heading = scan.headings.find((candidate) => candidate.level === 2 && candidate.text === name);
    if (heading === undefined) {
      continue;
    }
    const end = sectionEndIndex(scan, heading);
    sections[name] = lines.slice(heading.index + 1, end).join('\n').trim();
  }

  return {
    title: titleHeading?.text ?? '',
    status,
    ...(statusLine === undefined ? {} : { statusLine }),
    sections,
  };
}

/** 解析并校验一份缺陷诊断记录；所有问题一次性返回，不抛异常。 */
export function inspectDiagnosisText(
  text: string,
  context: DiagnosisValidationContext,
): DiagnosisInspection {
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

  let firstContentIndex = 0;
  while (firstContentIndex < lines.length && (lines[firstContentIndex] ?? '').trim() === '') {
    firstContentIndex += 1;
  }
  const titleHeading = scan.headings.find(
    (heading) => heading.index === firstContentIndex && heading.level === 1,
  );
  if (titleHeading === undefined) {
    issue(
      'diagnosis.missing-title',
      '缺陷诊断记录必须以一级标题开头（例如「# 缺陷诊断：<change-id>」）；标题之前不能有正文。',
      1,
    );
  } else {
    const expectedTitle =
      context.changeId === undefined ? null : `缺陷诊断：${context.changeId}`;
    if (
      !titleHeading.text.startsWith('缺陷诊断：') ||
      (expectedTitle !== null && titleHeading.text !== expectedTitle)
    ) {
      issue(
        'diagnosis.invalid-title',
        expectedTitle === null
          ? '缺陷诊断记录的一级标题应为「# 缺陷诊断：<change-id>」。'
          : `缺陷诊断记录的一级标题应为「# ${expectedTitle}」，且与变更 ID 一致。`,
        titleHeading.line,
      );
    }
  }

  // 状态行必须位于第一个二级标题之前，且只能有一行。
  const firstLevelTwo = scan.headings.find((heading) => heading.level === 2);
  const headerEnd = firstLevelTwo?.index ?? lines.length;
  const statusCandidates: Array<{ readonly index: number; readonly raw: string }> = [];
  for (let index = 0; index < headerEnd; index += 1) {
    if (scan.fenced[index] === true) {
      continue;
    }
    const match = STATUS_LINE_PATTERN.exec(lines[index] ?? '');
    if (match?.[1] !== undefined) {
      statusCandidates.push({ index, raw: match[1] });
    }
  }

  let status: DiagnosisStatus | null = null;
  const primary = statusCandidates[0];
  if (primary === undefined) {
    issue(
      'diagnosis.missing-status',
      '缺陷诊断记录缺少状态行；必须在第一个二级标题之前写「- 状态：进行中」「已定位」「已修复」或「受阻」。',
      titleHeading?.line ?? 1,
    );
  } else {
    status = normalizeStatus(primary.raw);
    if (status === null) {
      issue(
        'diagnosis.invalid-status',
        `缺陷诊断状态「${primary.raw.trim()}」不合法；状态只能是「进行中」「已定位」「已修复」或「受阻」。`,
        primary.index + 1,
      );
    }
    for (const candidate of statusCandidates.slice(1)) {
      issue(
        'diagnosis.duplicate-status',
        '缺陷诊断记录只能有一个状态行；请只保留一个「- 状态：…」。',
        candidate.index + 1,
      );
    }
  }

  const sections: Partial<Record<DiagnosisSectionName, string>> = {};
  for (const name of DIAGNOSIS_SECTIONS) {
    const heading = scan.headings.find((candidate) => candidate.level === 2 && candidate.text === name);
    if (heading === undefined) {
      issue(
        'diagnosis.missing-section',
        `缺陷诊断记录缺少必需章节「## ${name}」。`,
        1,
      );
      continue;
    }
    const end = sectionEndIndex(scan, heading);
    const content = lines.slice(heading.index + 1, end).join('\n').trim();
    sections[name] = content;
    if (content.length === 0) {
      issue(
        'diagnosis.empty-section',
        `缺陷诊断记录的「## ${name}」章节为空；每个必需章节都必须写出发现、证据或「无」。`,
        heading.line,
      );
    }
  }

  const section = (name: DiagnosisSectionName): string => sections[name] ?? '';

  if (status === '已修复') {
    const loop = section('反馈回路');
    if (!/`[^`\n]+`/u.test(loop)) {
      issue(
        'diagnosis.missing-repro-command',
        '状态为「已修复」时，「## 反馈回路」必须写出至少一条用反引号标记的可重跑命令。',
      );
    }
    const protection = section('修复与回归保护');
    if (!/回归/u.test(protection)) {
      issue(
        'diagnosis.missing-regression',
        '状态为「已修复」时，「## 修复与回归保护」必须写明保留的回归测试或回归保护。',
      );
    }
    const verification = section('验证');
    if (
      !FAILURE_EVIDENCE_PATTERN.test(verification) ||
      !SUCCESS_EVIDENCE_PATTERN.test(verification)
    ) {
      issue(
        'diagnosis.incomplete-verification',
        '状态为「已修复」时，「## 验证」必须同时记录修复前的失败证据与修复后的通过证据。',
      );
    }
  }

  return {
    report: {
      title: titleHeading?.text ?? '',
      status,
      ...(primary === undefined ? {} : { statusLine: primary.index + 1 }),
      sections,
    },
    issues,
  };
}

/** 校验缺陷诊断记录文本，返回全部问题。 */
export function validateDiagnosisText(
  text: string,
  context: DiagnosisValidationContext,
): ValidationIssue[] {
  return [...inspectDiagnosisText(text, context).issues];
}
