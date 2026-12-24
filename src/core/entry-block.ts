import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SKILLS_ROOT } from '../paths.js';

/** 受管入口指引区块的起止标记；正文其余内容逐字节保持。 */
export const START_MARKER = '<!-- acu-workflow:start -->';
export const END_MARKER = '<!-- acu-workflow:end -->';

/** 模板里代表“当前已安装入口技能清单”的占位符。 */
export const ENTRY_SKILLS_PLACEHOLDER = '{{ENTRY_SKILLS}}';

/** 与 /acu-init 共用的受管区块模板（包内 skills/ 目录随 npm 包发布）。 */
export const ENTRY_BLOCK_TEMPLATE_PATH = join(
  SKILLS_ROOT,
  'acu-init',
  'references',
  'entry-block-template.md',
);

/** 已存在但损坏或重复的受管区块标记，拒绝覆盖用户文件。 */
export class ManagedBlockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ManagedBlockError';
  }
}

/** 受管区块模板缺失、格式错误或占位符不合法。 */
export class EntryBlockTemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EntryBlockTemplateError';
  }
}

/**
 * 从共享模板的 ```markdown 代码块里取出受管区块正文。
 * 模板必须恰有一个代码块、恰好一对起止标记且区块以标记开头结尾，并恰有一个技能占位符。
 */
export function parseEntryBlockTemplate(template: string): string {
  const lines = template.replace(/\r\n/g, '\n').split('\n');
  const blocks: string[][] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    if (current === null) {
      if (/^```markdown\s*$/u.test(line)) {
        current = [];
      }
      continue;
    }
    if (/^```\s*$/u.test(line)) {
      blocks.push(current);
      current = null;
      continue;
    }
    current.push(line);
  }
  if (current !== null) {
    throw new EntryBlockTemplateError('受管区块模板的 ```markdown 代码块没有闭合。');
  }
  const [blockLines] = blocks;
  if (blocks.length !== 1 || blockLines === undefined) {
    throw new EntryBlockTemplateError(
      `受管区块模板必须恰好包含一个 \`\`\`markdown 代码块，实际找到 ${blocks.length} 个。`,
    );
  }
  const block = blockLines.join('\n');
  if (
    countOccurrences(block, START_MARKER) !== 1 ||
    countOccurrences(block, END_MARKER) !== 1 ||
    !block.startsWith(`${START_MARKER}\n`) ||
    !block.endsWith(`\n${END_MARKER}`)
  ) {
    throw new EntryBlockTemplateError(
      '受管区块模板必须以唯一的开始标记开头、以唯一的结束标记结尾，且区块内不能重复标记。',
    );
  }
  if (countOccurrences(block, ENTRY_SKILLS_PLACEHOLDER) !== 1) {
    throw new EntryBlockTemplateError(
      `受管区块模板必须恰好包含一个 ${ENTRY_SKILLS_PLACEHOLDER} 占位符。`,
    );
  }
  return block;
}

/**
 * 生成当前包版本的受管区块，包含起止标记。
 * 正文来自与 /acu-init 共用的模板；技能清单来自传入的已安装技能（包内动态扫描）。
 */
export function renderEntryBlock(
  skillNames: readonly string[],
  templatePath: string = ENTRY_BLOCK_TEMPLATE_PATH,
): string {
  let template: string;
  try {
    template = readFileSync(templatePath, 'utf8');
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new EntryBlockTemplateError(`无法读取受管区块模板 ${templatePath}：${reason}`);
  }
  const block = parseEntryBlockTemplate(template);
  const entrySkills = skillNames.map((name) => `\`/${name}\``).join('、');
  return block.replace(ENTRY_SKILLS_PLACEHOLDER, () => entrySkills);
}

function countOccurrences(text: string, needle: string): number {
  let count = 0;
  let index = text.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = text.indexOf(needle, index + needle.length);
  }
  return count;
}

function appendBlock(text: string, block: string): string {
  if (text.length === 0) {
    return `${block}\n`;
  }
  let separator: string;
  if (text.endsWith('\n\n')) {
    separator = '';
  } else if (text.endsWith('\n')) {
    separator = '\n';
  } else {
    separator = '\n\n';
  }
  return `${text}${separator}${block}\n`;
}

/**
 * 在文本中插入或替换受管区块：
 * - 没有标记：在末尾追加，原有字节（含换行风格）保持不动；
 * - 恰好一对标记：只替换标记之间的区块；
 * - 标记缺失一半、重复或顺序颠倒：抛出 ManagedBlockError，绝不猜测修改。
 */
export function upsertManagedBlock(text: string, block: string): string {
  const startCount = countOccurrences(text, START_MARKER);
  const endCount = countOccurrences(text, END_MARKER);

  if (startCount === 0 && endCount === 0) {
    return appendBlock(text, block);
  }
  if (startCount !== 1 || endCount !== 1) {
    throw new ManagedBlockError('ACU 受管区块的起止标记不完整或重复，请手工修复后再重试。');
  }
  const start = text.indexOf(START_MARKER);
  const end = text.indexOf(END_MARKER);
  if (end < start) {
    throw new ManagedBlockError('ACU 受管区块的结束标记出现在开始标记之前，请手工修复后再重试。');
  }
  return text.slice(0, start) + block + text.slice(end + END_MARKER.length);
}
