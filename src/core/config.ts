/*!
 * 本文件使用的 YAML 解析能力来自 yaml（https://github.com/eemeli/yaml）。
 * ISC License — Copyright 2018-2025 Eemeli Aro <eemeli@gmail.com>。
 */
import { isDeepStrictEqual } from 'node:util';
import { LineCounter, parseDocument, type Document } from 'yaml';
import { CHECK_KEYS, type CheckKey, type ConfiguredCheck } from './checks.js';
import type { ValidationIssue } from './issues.js';

export { CHECK_KEYS, type CheckKey, type ConfiguredCheck };

/**
 * 配置校验问题与提案校验问题使用同一形状：稳定错误码、文件相对路径、
 * 可得时的行号与中文说明。保留原名 ConfigIssue 以兼容既有调用方。
 */
export type ConfigIssue = ValidationIssue;

/**
 * 读取配置文本中合法的检查命令（test/typecheck/lint/build）。
 * 配置语法错误、缺少 checks 或某项不是非空字符串时忽略该项，由配置校验另行报错。
 */
export function readConfiguredChecks(text: string): ConfiguredCheck[] {
  let value: unknown;
  try {
    const doc = parseDocument(text, { prettyErrors: false, uniqueKeys: true });
    if (doc.errors.length > 0) {
      return [];
    }
    value = doc.toJS();
  } catch {
    return [];
  }
  if (!isRecord(value) || !isRecord(value.checks)) {
    return [];
  }
  const checks: ConfiguredCheck[] = [];
  for (const key of CHECK_KEYS) {
    const command = value.checks[key];
    if (typeof command === 'string' && command.trim().length > 0) {
      checks.push({ key, command: command.trim() });
    }
  }
  return checks;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function preview(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function makeIssue(
  code: string,
  file: string,
  message: string,
  line?: number,
): ConfigIssue {
  return line === undefined ? { code, file, message } : { code, file, line, message };
}

/** 在已解析的 YAML 文档里，按字段路径找到对应节点所在的行号（1 开始）。 */
function lineAtPath(
  doc: Document.Parsed,
  lineCounter: LineCounter,
  path: readonly (string | number)[],
): number | undefined {
  try {
    const node: unknown = doc.getIn([...path], true);
    if (typeof node !== 'object' || node === null || !('range' in node)) {
      return undefined;
    }
    const range = (node as { range?: unknown }).range;
    if (Array.isArray(range) && typeof range[0] === 'number') {
      return lineCounter.linePos(range[0]).line;
    }
  } catch {
    // 行号是尽力提供的定位信息，解析失败时省略。
  }
  return undefined;
}

/**
 * 校验 acu/config.yaml 的文本内容（票据 02 只覆盖项目配置的基本结构）。
 * 所有问题一次性收集，返回稳定错误码与中文说明；不向调用方抛出 YAML 英文异常。
 */
export function validateConfigText(text: string, file = 'acu/config.yaml'): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const lineCounter = new LineCounter();

  let doc: Document.Parsed;
  try {
    doc = parseDocument(text, { lineCounter, prettyErrors: false, uniqueKeys: true });
  } catch {
    issues.push(makeIssue('config.syntax', file, 'acu/config.yaml 不是合法的 YAML，请检查缩进、引号与括号。'));
    return issues;
  }

  if (doc.errors.length > 0) {
    const seenLines = new Set<number>();
    for (const error of doc.errors) {
      let line: number | undefined;
      try {
        line = lineCounter.linePos(error.pos[0]).line;
      } catch {
        line = undefined;
      }
      if (line !== undefined) {
        if (seenLines.has(line)) {
          continue;
        }
        seenLines.add(line);
      }
      issues.push(
        makeIssue(
          'config.syntax',
          file,
          'acu/config.yaml 不是合法的 YAML，请检查缩进、引号、冒号与括号是否配对。',
          line,
        ),
      );
    }
    return issues;
  }

  const value: unknown = doc.toJS();
  if (!isRecord(value)) {
    issues.push(makeIssue('config.invalid-type', file, 'acu/config.yaml 顶层必须是映射（键值对）。'));
    return issues;
  }

  const add = (
    code: string,
    message: string,
    path: readonly (string | number)[],
  ): void => {
    issues.push(makeIssue(code, file, message, lineAtPath(doc, lineCounter, path)));
  };

  // version：必须是整数 1，不能是字符串或其它数值。
  if (!hasOwn(value, 'version') || value.version === null) {
    add('config.missing-field', '缺少必填字段 version（必须为整数 1）。', ['version']);
  } else if (typeof value.version !== 'number' || !Number.isInteger(value.version) || value.version !== 1) {
    add('config.invalid-version', `version 必须为整数 1（当前值为 ${preview(value.version)}）。`, [
      'version',
    ]);
  }

  // language：非空字符串。
  if (!hasOwn(value, 'language') || value.language === null) {
    add('config.missing-field', '缺少必填字段 language（非空字符串，例如 zh-CN）。', ['language']);
  } else if (typeof value.language !== 'string' || value.language.trim().length === 0) {
    add('config.invalid-value', 'language 必须是非空字符串（例如 zh-CN）。', ['language']);
  }

  // project：映射，且 name 与 summary 均为非空字符串。
  if (!hasOwn(value, 'project') || value.project === null) {
    add('config.missing-field', '缺少必填字段 project（包含 name 与 summary 的映射）。', ['project']);
  } else if (!isRecord(value.project)) {
    add('config.invalid-type', 'project 必须是包含 name 与 summary 的映射。', ['project']);
  } else {
    const project = value.project;
    if (!hasOwn(project, 'name') || project.name === null) {
      add('config.missing-field', '缺少必填字段 project.name（非空字符串）。', ['project', 'name']);
    } else if (typeof project.name !== 'string' || project.name.trim().length === 0) {
      add('config.invalid-value', 'project.name 必须是非空字符串。', ['project', 'name']);
    }
    if (!hasOwn(project, 'summary') || project.summary === null) {
      add('config.missing-field', '缺少必填字段 project.summary（非空字符串）。', ['project', 'summary']);
    } else if (typeof project.summary !== 'string' || project.summary.trim().length === 0) {
      add('config.invalid-value', 'project.summary 必须是非空字符串。', ['project', 'summary']);
    }
  }

  // checks：可选映射；已知的四个检查命令存在时必须是非空字符串。
  if (hasOwn(value, 'checks')) {
    if (!isRecord(value.checks)) {
      add(
        'config.invalid-type',
        'checks 必须是映射（键值对），可包含 test、typecheck、lint、build。',
        ['checks'],
      );
    } else {
      const checks = value.checks;
      for (const key of CHECK_KEYS) {
        if (!hasOwn(checks, key)) {
          continue;
        }
        const command = checks[key];
        if (typeof command !== 'string' || command.trim().length === 0) {
          add(
            'config.invalid-value',
            `checks.${key} 必须是非空字符串；没有该命令时请省略这个键。`,
            ['checks', key],
          );
        }
      }
    }
  }

  // conventions：可选字符串数组。
  if (hasOwn(value, 'conventions')) {
    if (!Array.isArray(value.conventions)) {
      add('config.invalid-type', 'conventions 必须是字符串数组。', ['conventions']);
    } else {
      const conventions = value.conventions;
      for (let index = 0; index < conventions.length; index += 1) {
        const item: unknown = conventions[index];
        if (typeof item !== 'string') {
          add(
            'config.invalid-value',
            `conventions[${index}] 必须是字符串。`,
            ['conventions', index],
          );
        }
      }
    }
  }

  return issues;
}

export type ConfigUpdateResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly issues: readonly ConfigIssue[] };

/**
 * 把一条已确认的检查命令写入配置文本，只设置 checks.<key>。
 * 保留其它键、顺序与注释；写入前验证原配置，写入后再次验证且核对没有其它语义变化。
 */
export function applyConfiguredCheck(
  text: string,
  key: CheckKey,
  command: string,
): ConfigUpdateResult {
  const beforeIssues = validateConfigText(text);
  if (beforeIssues.length > 0) {
    return { ok: false, issues: beforeIssues };
  }
  let doc: Document.Parsed;
  try {
    doc = parseDocument(text, { prettyErrors: false, uniqueKeys: true });
  } catch {
    return {
      ok: false,
      issues: [
        makeIssue('config.syntax', 'acu/config.yaml', 'acu/config.yaml 不是可解析的 YAML，无法登记检查。'),
      ],
    };
  }
  const before = doc.toJS() as Record<string, unknown>;
  const expected: unknown = JSON.parse(JSON.stringify(before));
  if (!isRecord(expected)) {
    return {
      ok: false,
      issues: [makeIssue('config.invalid-type', 'acu/config.yaml', 'acu/config.yaml 顶层必须是映射。')],
    };
  }
  const expectedChecks = isRecord(expected.checks) ? expected.checks : {};
  expectedChecks[key] = command;
  expected.checks = expectedChecks;
  doc.setIn(['checks', key], command);
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  let updated = doc.toString().replace(/\r?\n/gu, newline);
  const originalEnding = /(?:\r?\n)+$/u.exec(text)?.[0] ?? '';
  const generatedEnding = /(?:\r?\n)+$/u.exec(updated)?.[0] ?? '';
  updated = `${updated.slice(0, updated.length - generatedEnding.length)}${originalEnding}`;
  const afterIssues = validateConfigText(updated);
  if (afterIssues.length > 0) {
    return { ok: false, issues: afterIssues };
  }
  let after: unknown;
  try {
    after = parseDocument(updated, { prettyErrors: false, uniqueKeys: true }).toJS();
  } catch {
    after = undefined;
  }
  if (!isDeepStrictEqual(after, expected)) {
    return {
      ok: false,
      issues: [
        makeIssue(
          'registration.unexpected-config-change',
          'acu/config.yaml',
          '登记检查只允许修改目标 checks 键；本次生成会改变其它配置，已拒绝写入。',
        ),
      ],
    };
  }
  return { ok: true, text: updated };
}
