/** 受管入口指引区块的起止标记；正文其余内容逐字节保持。 */
export const START_MARKER = '<!-- acu-workflow:start -->';
export const END_MARKER = '<!-- acu-workflow:end -->';

/** 已存在但损坏或重复的受管区块标记，拒绝覆盖用户文件。 */
export class ManagedBlockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ManagedBlockError';
  }
}

/** 生成当前包版本的受管区块，包含起止标记；技能清单来自包内动态扫描。 */
export function renderEntryBlock(skillNames: readonly string[]): string {
  const entrySkills = skillNames.map((name) => `\`/${name}\``).join('、');
  const lines = [
    START_MARKER,
    '## ACU 工作流',
    '',
    '本项目使用 AI Coding Universe（ACU）中文工作流，状态保存在 `acu/`：',
    '',
    '- 项目配置：`acu/config.yaml`；项目原则：`acu/constitution.md`。',
    '- 主规格：`acu/specs/<能力>/spec.md`；活跃变更：`acu/changes/<change-id>/`；归档：`acu/archive/<change-id>/`。',
    '- 领域术语：`acu/GLOSSARY.md`；架构决定：`acu/adr/`。',
    '- Agent 约定：`acu/agents/work-items.md`（工作项约定）、`acu/agents/domain.md`（领域文档读取规则）。',
    '',
    `本包提供的入口技能：${entrySkills}。`,
    '',
    '只在用户显式调用对应的 `/acu-*` 入口技能时进入阶段；每个阶段结束都要展示摘要、等待用户确认，不要自动进入下一阶段。',
    '需要校验或查看状态时运行 `acu validate`、`acu status`；没有本地 `acu` 时使用 `npx --yes ai-coding-universe <子命令>`。',
    END_MARKER,
  ];
  return lines.join('\n');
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
