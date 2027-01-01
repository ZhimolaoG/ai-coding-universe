import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { makeIssue, type ValidationIssue } from './issues.js';
import { scanMarkdown, sectionEndIndex } from './markdown.js';
import {
  parseVerificationItems,
  validateVerificationItemsText,
  VERIFICATION_SECTION_HEADING,
  type AcceptanceSources,
  type VerificationItem,
  type VerificationValidationContext,
} from './verification.js';

/**
 * 兼容旧活跃变更的变更级验证项声明文件。新变更每次都要求 spec.md 与 tasks.md，
 * 验证项统一声明在 tasks.md 的「## 验证项」区；本文件仅为读取旧产物保留。
 */
export const CHANGE_VERIFICATION_FILE = 'verification.md';

export function changeVerificationRelativeFile(changeId: string): string {
  return `acu/changes/${changeId}/${CHANGE_VERIFICATION_FILE}`;
}

export function changeVerificationFile(cwd: string, changeId: string): string {
  return join(cwd, 'acu', 'changes', changeId, CHANGE_VERIFICATION_FILE);
}

/** 只检查是否存在「## 验证项」二级标题；不判断条目是否合法。 */
export function hasChangeVerificationDeclaration(text: string): boolean {
  const scan = scanMarkdown(text);
  return scan.headings.some(
    (heading) => heading.level === 2 && heading.text === VERIFICATION_SECTION_HEADING,
  );
}

/** 解析变更级验证项；没有任务清单时允许把「关联任务：无」「对应需求：无」解析为空。 */
export function parseChangeVerificationItems(
  text: string,
  options: { readonly taskless: boolean },
): VerificationItem[] {
  return parseVerificationItems(text, { allowNoTasks: options.taskless });
}

/**
 * 校验变更级验证项声明文件。必须包含「## 验证项」区；其余结构、引用与
 * 证据方式规则与任务清单中的验证项完全一致，并额外要求无任务清单时逐项写验收依据。
 */
export function validateChangeVerificationDeclarationText(
  text: string,
  context: VerificationValidationContext,
): ValidationIssue[] {
  const scan = scanMarkdown(text);
  const issues: ValidationIssue[] = [];
  const hasSection = scan.headings.some(
    (heading) => heading.level === 2 && heading.text === VERIFICATION_SECTION_HEADING,
  );
  if (!hasSection) {
    issues.push(
      makeIssue({
        code: 'verification.missing-section',
        file: context.file,
        message: `${context.file} 必须包含「## 验证项」区，并用「### V<N> <标题>」逐项声明验证项；没有验证项声明时不能通过验证。`,
        ...(context.changeId === undefined ? {} : { changeId: context.changeId }),
      }),
    );
  }
  issues.push(...validateVerificationItemsText(text, context));
  return issues;
}

/** 读取普通文本；不存在、不是普通文件或读取失败时返回 null。 */
function readRegularText(path: string): string | null {
  try {
    if (!statSync(path).isFile()) {
      return null;
    }
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/** 从提案的「## 预期结果」区与 diagnosis.md 原文中提取验收依据来源。 */
export function readAcceptanceSources(cwd: string, changeId: string): AcceptanceSources {
  const changeDirectory = join(cwd, 'acu', 'changes', changeId);
  const proposal = readRegularText(join(changeDirectory, 'proposal.md'));
  let proposalExpectedResults: string | null = null;
  if (proposal !== null) {
    const scan = scanMarkdown(proposal);
    const heading = scan.headings.find(
      (candidate) => candidate.level === 2 && candidate.text.includes('预期结果'),
    );
    if (heading !== undefined) {
      const end = sectionEndIndex(scan, heading);
      const content = scan.lines
        .slice(heading.index + 1, end)
        .join('\n')
        .trim();
      if (content.length > 0) {
        proposalExpectedResults = content;
      }
    }
  }
  return {
    proposalExpectedResults,
    diagnosisText: readRegularText(join(changeDirectory, 'diagnosis.md')),
  };
}

export interface ChangeVerificationReadResult {
  readonly text: string | null;
  readonly issues: readonly ValidationIssue[];
}

/** 只读读取变更级验证项声明；文件不存在时视为没有声明。 */
export function readChangeVerificationDeclaration(
  cwd: string,
  changeId: string,
): ChangeVerificationReadResult {
  const path = changeVerificationFile(cwd, changeId);
  const file = changeVerificationRelativeFile(changeId);
  if (!existsSync(path)) {
    return { text: null, issues: [] };
  }
  let isFile = false;
  try {
    isFile = statSync(path).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return {
      text: null,
      issues: [
        makeIssue({
          code: 'verification.unreadable',
          file,
          changeId,
          message: `无法读取 ${file}：变更级验证项声明必须是可读的普通文件。`,
        }),
      ],
    };
  }
  try {
    return { text: readFileSync(path, 'utf8'), issues: [] };
  } catch {
    return {
      text: null,
      issues: [
        makeIssue({
          code: 'verification.unreadable',
          file,
          changeId,
          message: `无法读取 ${file}：变更级验证项声明必须是可读的普通文件。`,
        }),
      ],
    };
  }
}
